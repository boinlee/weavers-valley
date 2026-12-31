// Cross a region revealed in the other two frames, visit the rear of the
// measured outcrop, then continue over the east ridge with the overlay live.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');

play('ef6178930ef9','outcrop',async({p,errors,state,layout,move,turn,tilt,snap})=>{
  const details=await p.evaluate(()=>{
    const {walker,S,THREE}=valley,t=S.photo.trail;
    const g=t.active.terrain,data=t.active.info.landscape,stats=data.reveal;
    const report=window.probes={touch:0,air:0,slip:0,drift:0,distance:0,stale:0,tags:[0,0,0,0,0],cells:[0,0,0,0,0],layers:0};
    const known=new Map();
    for(const [i,j,mm,r,green,b,tag] of data.survey){
      const k=128*j+i;
      if(known.has(k)||!Number.isFinite(g.at(i/3,j/3)))throw Error('invalid ground');
      known.set(k,tag);report.cells[tag]++;
    }
    const feet=[],prev=walker.pos.clone();
    function sample(){
      if(S.photo?.trail!==t)return;
      report.distance+=prev.distanceTo(walker.pos);prev.copy(walker.pos);
      const q=walker.pos.clone().sub(t.zero);
      if(t.index===0){
        const tag=known.get(Math.round(q.z*3)*128+Math.round(q.x*3));
        if(tag!=null)report.tags[tag]++;
      }
      const active=t.scene.children.filter(c=>c.name==='Ground sample coverage');
      report.layers=Math.max(report.layers,active.length);
      if(active.length>t.slots.size)report.stale++;
      if(S.third){
        let on=false;
        for(const [i,leg] of S.photo.traveler.legs.entries()){
          if(leg.lifting){feet[i]=null;continue;}
          on=true;
          const point=leg.foot.localToWorld(new THREE.Vector3(0,-1,0));
          if(feet[i])report.slip=Math.max(report.slip,feet[i].distanceTo(point));else report.touch++;
          report.drift=Math.max(report.drift,Math.abs(t.heightAt(point.x,point.z)-point.y));feet[i]=point;
        }
        if(!on)report.air++;
      }else feet.length=0;
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    return {stats,cells:report.cells};
  });
  console.log(details);
  assert.equal(details.stats.outside,details.cells[2]);assert.equal(details.stats.covered,details.cells[3]);
  assert.equal(details.stats.checked,details.cells[4]);assert(details.stats.chroma && details.cells[2]>15);
  const layers=()=>p.evaluate(()=>{const t=valley.S.photo.trail;
    return t.scene.children.filter(c=>c.name==='Ground sample coverage').map(c=>[...t.slots.values()].some(s=>
      c.geometry===s.cell.terrain.surface.geometry&&c.position.equals(s.group.position)));});
  const verify=async()=>{
    await p.waitForTimeout(200);assert.deepEqual(await layers(),[true,true,true]);
  };
  await p.keyboard.press('i');await snap('notes');
  assert.match(await p.locator('#surveyNote').innerText(),/기준 화면 밖/);
  await p.locator('#bSurveyMap').tap();await verify();await snap('overview');
  for(let i=0;i<3;i++){
    await p.locator('#bGround').tap();assert.deepEqual(await layers(),[]);
    await p.locator('#bGround').tap();await verify();
  }
  const o=layout.outcrop,{x,z,width,depth}=o,near=z+depth*.5+1.34,far=z-depth*.5-1.54;
  try{
    await move('w','z',-4.26);await snap('covered');
    console.log('covered',await state(),await p.locator('#groundHere').innerText());
    await move('d','x',2.91);await move('s','z',-2.43);await tilt(-.34);await snap('outside');
    console.log('outside',await state(),await p.locator('#groundHere').innerText());
    await tilt(.34);await move('w','z',near);await move('d','x',x-.08);
    const start=await state();
    await move('a','x',x-width*.5-1.15);await move('w','z',far);await move('d','x',x-.09);
    await turn(Math.PI);await p.keyboard.press('v');await tilt(-.55);await snap('rear');
    await tilt(.55);await p.keyboard.press('v');await turn(-Math.PI);
    await move('d','x',x+width*.5+1.25);await move('s','z',near-.09);await move('a','x',x+.08);
    const lap=(await state()).lap-start.lap;console.log('lap',lap);assert(Math.abs(Math.abs(lap)-1)<.045);
    await p.keyboard.down('Shift');await move('d','x',8.7);await snap('flank');
    await move('w','z',-7.5);
    await move('d','x',19.55);await turn(Math.PI/2);await snap('hill');await turn(-Math.PI/2);
    await move('w','z',-21.5);assert.equal((await state()).index,1);
    await verify();await snap('next');
    await turn(Math.PI);await move('w','z',2.36);await verify();assert.equal((await state()).index,0);
    await move('d','x',-.59);await turn(-Math.PI);await snap('home');
    await p.keyboard.press('Escape');assert.deepEqual(await layers(),[]);
  }finally{
    await p.keyboard.up('Shift');
    console.log(JSON.stringify(await p.evaluate(()=>[window.probes,window.run])),errors);
  }
  const [r,m]=await p.evaluate(()=>[window.probes,window.run]);
  assert(r.tags.slice(2).every(n=>n>0)&&r.touch>100&&r.slip<.0001&&r.drift<.0001);
  assert(m.high-m.low>3.5 && m.ids.length===3 && m.ids[2]===m.start);
  assert.equal(r.stale+r.air+m.hidden+m.waiting+m.blocked+m.lowBlocked+m.skip+m.armSkips,0);
  assert.deepEqual(errors,[]);
  console.log('Side-view ground, traversal, overlay ownership and contact checks passed');
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
