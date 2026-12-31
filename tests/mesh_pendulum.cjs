// Walk into a suspended seat, let it bear against the stationary capsule,
// then step away and observe the free return. Never set the seat's pose.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('e0124fb3fdbd','swing',async({p,layout,state,move,turn,snap,errors})=>{
  const seat=layout.swing.seats[0];
  await p.evaluate(async()=>{
    const {S,walker,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const {walkerShape:body}=await import('./js/pathcheck.js');
    const a=g.swings[0],b=g.swings[1],coll=g.collision,up=new THREE.Vector3(0,1,0);
    const origin=a.at.clone(),q=new THREE.Vector3(),other=b.at.clone();
    const results=window.seatWalk={frames:0,active:0,overlap:0,mismatch:0,miss:0,drift:0,screen:0,
      away:0,back:0,other:0,rest:0,errors:[],hits:[],phase:'walk',stopped:0};
    const prev=new THREE.Vector3();
    const limit=t.boomLimit;
    if(a) t.boomLimit=function(pos,arm,h){
      const k=limit.call(t,pos,arm,h);
      if(k<.99 && results.hits.length<6){
        const u=pos.clone().sub(t.zero),v=u.clone().add(arm);v.y+=h;
        const frame={at:u.toArray(),arm:arm.toArray(),h,k,angle:a.angle,seat:a.at.toArray(),phase:results.phase};
        for(const y of [1.02,.46]){
          const p=u.clone();p.y+=y;
          const hit=coll.blocked(p,v);
          if(hit)frame[y]=hit.point.toArray();
        }
        results.hits.push(frame);
      }
      return k;
    };
    function tick(){
      if(results.done||t!==S.photo.trail)return;
      requestAnimationFrame(tick);
      const pos=walker.pos.clone().sub(t.zero);
      results.frames++;
      const screen=walker.pos.clone().addScaledVector(up,.89).project(valley.app.camera);
      results.screen=Math.max(results.screen,Math.abs(screen.x),Math.abs(screen.y));
      if(results.phase==='standing'){
        if(results.stopped)results.drift=Math.max(results.drift,prev.distanceTo(pos));
        else prev.copy(pos);
        results.stopped++;
      }
      if(Math.abs(a.angle)>.001)results.active++;
      if(coll.overlaps(pos,a.mover,body.radius-.0001,body.height,body.step))results.overlap++;
      const test=q.copy(a.arm).applyQuaternion(a.model.quaternion).add(a.model.position);
      results.mismatch=Math.max(results.mismatch,test.distanceTo(a.at),a.model.quaternion.angleTo(a.mover.pivot.quaternion));
      const diff=q.copy(a.at).sub(origin).dot(a.tangent);
      results.away=Math.max(results.away,-diff);
      results.back=Math.max(results.back,diff);
      results.other=Math.max(results.other,b.at.distanceTo(other));
      results.rest=a.at.distanceTo(origin);
      const start=a.at.clone().addScaledVector(up,.16),end=a.at.clone().addScaledVector(up,-.16);
      const hit=coll.blocked(start,end);
      if(!hit||hit.distance>.14||hit.distance<.07)results.miss++;
    }
    requestAnimationFrame(tick);
  });
  const phase=async v=>p.evaluate(v=>window.seatWalk.phase=v,v);
  let report;
  try{
    await p.keyboard.down('Shift');
    // Stop on the outer half of the board. At running speed a 15 Hz
    // frame can carry the player between both seats in a compact frame.
    await move('w','z',seat.z+1.1);
    await p.keyboard.up('Shift');
    await move('w','z',seat.z+.24);
    await p.keyboard.down('Shift');
    await p.keyboard.down('d');
    try{
      await p.waitForFunction(()=>window.seatWalk.away>.025,null,{timeout:5200});
      await p.waitForTimeout(128);
    }finally{await p.keyboard.up('d');}
    await p.waitForTimeout(450);await phase('standing');await snap('contact');
    await p.waitForTimeout(920);await snap('resting');
    await phase('release');
    await move('a','x',seat.x-1.95);
    await p.keyboard.up('Shift');
    await turn(-1.44);await snap('release');
    await p.waitForTimeout(4200);await snap('restored');
  }finally{
    await p.keyboard.up('Shift');
    report=await p.evaluate(()=>{seatWalk.done=true;return {test:seatWalk,path:run};});
    console.log(JSON.stringify(report,(k,v)=>typeof v==='number'?+v.toFixed(6):v));
  }
  const {test:m,path}=report;
  assert.deepEqual(errors,[]);
  assert(m.active>20 && m.away>.08 && m.back>.015 && m.rest<.015);
  assert(m.other<.0001 && m.stopped>5 && m.drift<.002);
  assert.equal(m.overlap+m.miss,0);assert(m.screen<.8);
  assert(m.mismatch<.00001);
  assert.equal(path.hidden+path.blocked+path.lowBlocked+path.armSkips,0);
},async p=>{
  if(process.env.PORTRAIT)await p.setViewportSize({width:390,height:844});
  await limitFrames(p,15);
}).catch(e=>{console.error(e);process.exitCode=1;});
