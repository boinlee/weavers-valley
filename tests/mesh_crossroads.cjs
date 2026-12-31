// At the intersection of four surfaces trace a loop around the corner,
// then visit the same diagonal tile by the other ordering of the axes.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const pair=!!process.env.PAIR,solo=!!process.env.SOLO;
play('db4d96dfd79d','ridge',async({p,move,turn,snap,errors,state})=>{
  await p.evaluate(()=>{
    const {S,walker,THREE}=valley,t=S.photo.trail;
    window.savedGrid=t;
    const m=window.corner={frames:0,quad:0,swaps:[],wrong:0,high:0,missing:0,light:0,angle:0,
      density:0,slots:0,arms:0,dimensions:0,places:t.stops.length,slip:0,gap:0,feet:0,maxStep:0,groups:0};
    let last=walker.pos.clone(),lamp=t.sun.position.clone().sub(last),fog=t.scene.fog.density;
    let previous=t.slots.get(0),col=0,row=0,started=false;
    const soles=[];
    function tick(){
      if(S.photo?.trail!==t)return;
      const p=walker.pos,local=p.clone().sub(t.zero),current=t.slotAt(p.x,p.z);
      m.frames++;m.maxStep=Math.max(m.maxStep,last.distanceTo(p));
      m.high=Math.max(m.high,Math.abs(t.heightAt(p.x,p.z)-p.y));
      const axis=t.sun.position.clone().sub(p);
      if(started){
        m.angle=Math.max(m.angle,lamp.angleTo(axis));
        m.density=Math.max(m.density,Math.abs(fog-t.scene.fog.density));
      }
      lamp=axis;fog=t.scene.fog.density;last=p.clone();started=true;
      if(!current || current.cell!==t.active || !current.group.parent)m.missing++;
      if(previous!==current){
        m.swaps.push([t.column,t.index,t.active.id,+local.x.toFixed(2),+local.z.toFixed(2)]);
        previous=current;
      }
      const all=[...t.allSlots()];
      if(new Set(all.map(s=>s.group)).size!==all.length)m.groups++;
      m.slots=Math.max(m.slots,all.length);
      for(const slot of all){
        if(slot.col*58!==slot.group.position.x-t.zero.x || Math.abs(slot.row*24+slot.group.position.z-t.zero.z)>1e-6)m.dimensions++;
        if(slot.ridge && slot.ridge.visible && !slot.ridge.position.equals(slot.group.position))m.wrong++;
      }
      m.light=Math.max(m.light,Math.abs(col-t.lightColumn),Math.abs(row-t.lightPosition));
      col=t.lightColumn;row=t.lightPosition;
      if(local.x>27.5 && Math.abs(local.z+12)<1.5){
        m.quad++;
        if(!t.columns.get(0)?.has(1)||!t.columns.get(1)?.has(1))m.wrong++;
      }
      // A boot has no contact while the entire character is absent in
      // first person. Begin a fresh interval when it is rendered again.
      if(!S.third)soles.length=0;
      if(S.third)for(const [i,l] of S.photo.traveler.legs.entries()){
        if(l.lifting){soles[i]=null;continue;}
        const foot=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(soles[i] && soles[i].distanceTo(foot)>m.slip){
          m.slip=soles[i].distanceTo(foot);
          if(m.slip>.0001)m.worst=[m.frames,i,t.column,t.index,...local.toArray()];
        }
        soles[i]=foot;m.feet++;
        m.gap=Math.max(m.gap,Math.abs(t.heightAt(foot.x,foot.z)-foot.y));
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const at=async(name,column,row)=>{
    const entry=await p.evaluate(()=>{const t=valley.S.photo.trail;
      return [t.column,t.index,t.active.id,t.lightColumn,t.lightPosition,location.hash];});
    console.log(name,entry);
    assert.deepEqual(entry.slice(0,2),[column,row]);
    assert(entry[5].includes(entry[2].split('@')[0]));await snap(name);
    return entry[2];
  };
  try{
    await p.keyboard.down('Shift');
    await move('s','z',2.34);await move('d','x',12.5);
    await move('d','x',24.54);await move('w','z',-11.24);
    await move('d','x',28.38);
    await p.keyboard.press('m');await p.waitForTimeout(180);
    await at('sw',0,0);
    await move('d','x',29.62);await at('se',1,0);
    await move('w','z',-12.57);const top=await at('ne',1,1);
    await move('a','x',28.44);await at('nw',0,1);
    await move('s','z',-11.25);await at('origin',0,0);
    await move('w','z',-12.54);await move('d','x',29.57);
    assert.equal(await at('alternate',1,1),top);
    await p.keyboard.press('m');await p.keyboard.press('v');
    await turn(Math.PI);await snap('look-back');await turn(-Math.PI);
    await p.keyboard.press('v');
    await move('s','z',-11.27);await move('a','x',24.83);
    await move('s','z',2.34);await move('a','x',11.85);await move('a','x',.82);
    await at('return',0,0);
  }finally{
    await p.keyboard.up('Shift');
    console.log('stats',JSON.stringify(await p.evaluate(()=>[corner,run])),errors);
  }
  const [m,r]=await p.evaluate(()=>[corner,run]);
  assert(m.slip<.0001 && m.gap<.0001 && m.high<.0001 && m.quad>24);
  assert(m.slots===6 && m.swaps.length===8 && m.light<=.051 && m.angle<.18);
  assert.equal(m.missing+m.groups+m.dimensions+m.wrong+r.armSkips+r.blocked+r.lowBlocked+r.waiting+r.hidden,0);
  assert.equal(m.places,solo?1:pair?2:5);
  if(solo)assert.equal(new Set(m.swaps.map(a=>a[2])).size,4);
  assert.deepEqual(errors,[]);
  await p.keyboard.press('h');await p.waitForSelector('#title');
  assert(await p.evaluate(()=>savedGrid.closed && !savedGrid.columns.size && !savedGrid.cells.size));
},async p=>{
  await limitFrames(p,30);
  if(pair)await p.route('**/api/worlds',async route=>{
    const response=await route.fetch(),all=await response.json();
    await route.fulfill({response,json:all.filter(w=>['db4d96dfd79d','c7b5a7ea79df'].includes(w.id))});
  });
}).catch(e=>{console.error(e);process.exitCode=1;});
