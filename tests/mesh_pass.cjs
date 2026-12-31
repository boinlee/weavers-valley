// Headed walk from the fitted ice through the gap beyond the cairn.
// Track the actual support foot and camera while travelling in world X.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const sign=process.env.WEST?-1:1;
play('db4d96dfd79d','ridge',async({p,state,move,turn,tilt,snap,errors})=>{
  const initial=await p.evaluate(sign=>{
    const {walker,S,THREE}=valley,t=S.photo.trail,home=t.active;
    const report=window.saddleCheck={frames:0,walked:0,step:0,ground:0,slip:0,shoe:0,sink:0,
      gap:0,missing:0,origin:0,columns:0,slots:0,cells:0,swaps:[],weight:0,guide:0,followMissing:0,
      followers:0,frameDelay:0,light:0,unready:0};
    let prev=walker.pos.clone(),last=null,at=t.active,oldLight=t.lightColumn;
    const soles=[],v=new THREE.Vector3();
    window.passTrail=t;
    function tick(now){
      if(S.photo?.trail!==t)return;
      const m=report,p=walker.pos;
      m.frames++;
      m.step=Math.max(m.step,p.distanceTo(prev));
      m.walked+=p.distanceTo(prev);prev.copy(p);
      m.light=Math.max(m.light,Math.abs(t.lightColumn-oldLight));oldLight=t.lightColumn;
      m.columns=Math.max(m.columns,t.columns.size);
      m.slots=Math.max(m.slots,[...t.allSlots()].length);m.cells=Math.max(m.cells,t.cells.size);
      m.ground=Math.max(m.ground,Math.abs(t.heightAt(p.x,p.z)-p.y));
      if(t.slotAt(p.x,p.z)?.cell!==t.active)m.missing++;
      if(t.slots.get(t.index).group.position.distanceTo(walker.free.center)>.0001)m.origin++;
      for(const {col,row,group,cell} of t.allSlots()){
        if(Math.abs(group.position.x-t.zero.x-col*58)+Math.abs(group.position.z-t.zero.z+row*24)>.00001 ||
           !group.parent || t.stop(row,col).id!==cell.id)m.origin++;
      }
      if(at!==t.active){
        at=t.active;
        m.swaps.push([t.column,t.index,at.id,+(p.x-t.zero.x).toFixed(3),+(p.z-t.zero.z).toFixed(3)]);
      }
      if(S.third)for(const [i,l] of S.photo.traveler.legs.entries()){
        if(l.lifting){soles[i]=null;continue;}
        const foot=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(soles[i])m.slip=Math.max(m.slip,soles[i].distanceTo(foot));
        soles[i]=foot;m.shoe++;
        m.gap=Math.max(m.gap,Math.abs(t.heightAt(foot.x,foot.z)-foot.y));
        const pos=l.foot.geometry.attributes.position;
        for(let j=0;j<pos.count;j++){
          if(l.rest.getY(j)>-.45)continue;
          v.fromBufferAttribute(pos,j).applyMatrix4(l.foot.matrixWorld);
          m.sink=Math.max(m.sink,t.heightAt(v.x,v.z)-v.y);
        }
      }
      if(home.hero.follow){
        const c=home.hero.pos;
        if(last)m.guide=Math.max(m.guide,c.distanceTo(last));
        last=c.clone();
        if(!t.slotAt(c.x,c.z)||!home.hero.o.visible)m.followMissing++;
        if(t.slotAt(c.x,c.z)?.col===sign)m.followers++;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {next:t.stop(0,sign).id,home:t.active.id};
  },sign);
  async function shot(name,map=false){
    await p.waitForTimeout(115);
    await snap(name);
    const r=await p.evaluate(()=>{
      const t=valley.S.photo.trail;
      return {col:t.column,row:t.index,where:t.active.id,light:t.lightColumn,
        x:valley.walker.pos.x-t.zero.x,adj:[...t.columns.keys()],
        hint:document.querySelector('#routeNo').innerText,name:document.querySelector('#rName').innerText};
    });
    console.log(name,r);
    if(map){await p.keyboard.press('m');await p.waitForTimeout(230);await snap(name+'-map');await p.keyboard.press('m');}
    return r;
  }
  const yaw=-sign*Math.PI/2;
  try{
    if(process.env.FOLLOW)await p.keyboard.press('e');
    await p.keyboard.down('Shift');
    await move('s','z',2.34);
    await move(sign>0?'d':'a','x',sign*8.5);await turn(yaw);
    await move('w','x',sign*19.65);await shot('crest',true);
    await move('w','x',sign*26.4);const gate=await shot('gate',true);
    await move('w','x',sign*29.38);const other=await shot('across',true);
    assert.equal(other.where,initial.next);
    await move('w','x',sign*37.8);
    await shot('descent');
    await move('w','x',sign*49.36);await shot('foot',true);
    if(process.env.DEEP){
      await move('w','x',sign*57.25);await shot('center',true);
      await p.keyboard.press('i');await snap('info');await p.keyboard.press('i');
    }
    await turn(Math.PI);await shot('turn');
    await move('w','x',sign*38.3);
    await move('w','x',sign*30.08);await shot('return');
    await move('w','x',sign*24.25);await shot('back');
    await move('w','x',sign*15.9);
    await move('w','x',sign*.8);await turn(-Math.PI-yaw);await shot('home',true);
    assert.equal((await p.evaluate(()=>valley.S.photo.id)),initial.home);
    assert(gate.hint.includes(sign>0?'동쪽':'서쪽'));
  }finally{
    await p.keyboard.up('Shift');
    const [m,r]=await p.evaluate(()=>[saddleCheck,run]);
    console.log('pass',JSON.stringify(m),'walk',JSON.stringify(r),'errors',errors);
  }
  const [m,r]=await p.evaluate(()=>[saddleCheck,run]);
  assert.equal(m.swaps.length,2);assert.equal(m.columns,2);
  assert(m.slots<=6 && m.cells<=6 && m.light<=.051);
  assert(m.ground<1e-5 && m.slip<1e-4 && m.gap<1e-4 && m.sink<1e-4);
  assert.equal(m.origin+m.missing+r.hidden+r.blocked+r.waiting+r.armSkips+r.lowBlocked,0);
  if(process.env.FOLLOW)assert(m.followers>30 && m.guide<.55 && !m.followMissing);
  assert.deepEqual(errors,[]);
  await p.keyboard.press('h');await p.waitForSelector('#title');
  assert(await p.evaluate(()=>passTrail.closed && !passTrail.columns.size && !passTrail.cells.size));
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
