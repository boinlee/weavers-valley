// Change the camera heading in the opening and come back through it
// backwards. Both the walker and the long-tailed actor must cross the
// two moving leaves on foot, including from the neighbouring cell.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
process.env.HEAD_CLEARANCE='1';
play('c7b5a7ea79df','swing',async({p,errors,state,move,turn,snap})=>{
  const shape=await p.evaluate(()=>{
    const {S,THREE:T}=valley,h=S.photo.trail.companion,f=h.feet;
    const {attributes:{position},boundingBox}=f.mesh.geometry;
    function probe(reflect,theta,count=2,symmetric=false){
      const p=position.clone();
      const yaw=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),theta);
      for(let i=0;i<p.count;i++){
        const v=new T.Vector3().fromBufferAttribute(position,i);
        v.x*=reflect;
        if(symmetric && (i&1)){v.fromBufferAttribute(position,i-1);v.x*=-1;v.z*=-1;}
        v.applyQuaternion(yaw);
        p.setXYZ(i,v.x,v.y,v.z);
      }
      const rig=Object.create(f);
      rig.heading=undefined;rig.feet=Array(count);
      rig.mesh={geometry:{boundingBox,attributes:{position:p}},quaternion:new T.Quaternion()};
      rig.fitTail(h);
      return rig.heading;
    }
    const a=probe(1,0);
    return [a,probe(-1,0),probe(1,.83),probe(1,0,4)==null,probe(1,0,2,true)==null];
  });
  assert(shape[0]<-1 && shape[0]>-1.3);
  assert(Math.abs(shape[0]+shape[1])<1e-4 && Math.abs(shape[2]-shape[0]-.83)<1e-4);
  assert(shape[3] && shape[4]);
  console.log('axis',shape);
  const z=await p.evaluate(()=>{
    const {S,walker}=valley,t=S.photo.trail,h=t.companion,g=t.active.terrain;
    const gate=g.gates.find(q=>!q.side);
    if(!g.rearLane || !Number.isFinite(h.feet.heading))throw Error('No registered long actor');
    const stats=window.transit={crossings:[],player:[],closed:0,unloaded:0,step:0};
    let prev,sign=1,side=1;
    function tick(){
      if(t.closed || S.photo?.trail!==t)return;
      requestAnimationFrame(tick);
      const q=h.pos.clone().sub(t.zero),w=walker.pos.clone().sub(t.zero);
      if(prev)stats.step=Math.max(stats.step,Math.hypot(q.x-prev.x,q.z-prev.z));
      prev=q;
      if(!t.slotAt(h.pos.x,h.pos.z))stats.unloaded++;
      if(sign*(q.z-gate.z)<-.05){
        sign=-sign;stats.crossings.push([sign,q.x,gate.phase,S.third]);
        if(gate.phase<.999 || q.x<gate.a || q.x>gate.b)stats.closed++;
      }
      if(side*(w.z-gate.z)<-.05){
        side=-side;stats.player.push([side,w.x,gate.phase]);
      }
    }
    requestAnimationFrame(tick);
    return gate.z;
  });
  await p.keyboard.down('Shift');
  try{
    await move('w','z',z+.68);
    await turn(Math.PI);await snap('approach');
    await move('s','z',z-2.7);await p.waitForTimeout(685);
    await snap('far-side');await move('s','z',-19.45);
    assert.equal((await state()).index,1);
    await move('w','z',z-1.28);await turn(-Math.PI);await snap('inbound');
    await p.keyboard.press('v');await move('s','z',z+4.2);
    await p.keyboard.press('v');await move('s','z',1.48);
    await p.waitForTimeout(850);await snap('home');
  }finally{await p.keyboard.up('Shift');}
  const result=await p.evaluate(()=>({trip:transit,walk:run}));
  console.log('transit',JSON.stringify(result));
  const {trip,walk}=result;
  assert.deepEqual(trip.player.map(q=>q[0]),[-1,1]);
  assert.deepEqual(trip.crossings.map(q=>q[0]),[-1,1]);
  assert.equal(trip.closed+trip.unloaded,0);
  assert(trip.step<.72);
  assert.equal(walk.waiting+walk.blocked+walk.hidden,0);
  assert.equal((await state()).index,0);
  const sample=await p.evaluate(()=>window.clearance);
  assert(sample.gate>0 && sample.fence>0 && sample.face.buried===0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30),require('./mesh_escort.cjs')).catch(e=>{console.error(e);process.exitCode=1;});
