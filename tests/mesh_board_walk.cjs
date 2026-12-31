// Walk through the narrow gap in both directions, then across bevels and
// over a streaming boundary. All navigation uses keys and touch turns.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('c7b5a7ea79df','swing',async({p,move,state,turn,snap,tilt,errors})=>{
  const at=await state();
  const initial=await p.evaluate(async()=>{
    const {S,walker,THREE}=valley,t=S.photo.trail,g=t.active.terrain,r=S.photo.traveler;
    const {MeshBVH}=await import('three-mesh-bvh');
    const surface=new MeshBVH(g.surface.geometry,{indirect:true}),ray=new THREE.Ray(
      new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    const bowl=g.landmarks.find(o=>o.kind==='bowl'),obj=g.extras[0],prev=[];
    const x0=walker.pos.x-t.zero.x,v=new THREE.Vector3(),q=new THREE.Vector3();
    let last;
    const m=window.contactCheck={samples:0,slide:0,gap:0,sink:0,ray:0,drift:0,passes:0,bowl:1,
      contact:1,skips:0,models:0,across:0,rows:0};
    function tick(){
      if(S.photo?.trail!==t || m.done)return;
      requestAnimationFrame(tick);
      const pos=walker.pos.clone().sub(t.zero),z=pos.z;
      if(z>=-3.8 && z< -1.15){
        if(last!==undefined && (z-obj.z)*(last-obj.z)<0)m.passes++;
        m.drift=Math.max(m.drift,Math.abs(pos.x-x0));
        if(g.collision.overlaps(pos,obj.mover,.267))m.skips++;
      }
      last=z;
      const third=S.third;
      for(const [i,leg] of r.legs.entries()){
        if(!third||leg.lifting){prev[i]=null;continue;}
        const end=leg.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(prev[i])m.slide=Math.max(m.slide,prev[i].distanceTo(end));
        prev[i]=end;
        m.samples++;
        m.gap=Math.max(m.gap,Math.abs(end.y-t.heightAt(end.x,end.z)));
        if(z< -7 || z>2)continue;
        q.copy(end).sub(t.zero);
        ray.origin.copy(q);ray.origin.y+=.4;
        const hit=surface.raycastFirst(ray,THREE.DoubleSide,0,.8);
        if(!hit)throw Error('Foot has no surface underneath');
        m.ray=Math.max(m.ray,Math.abs(hit.point.y-q.y));
        m.rows++;
        if(q.y<.08995 && q.z>-.45 && q.z<1.75)m.across++;
        const mesh=leg.foot.geometry.attributes.position;
        for(let k=0;k<mesh.count;k++){
          if(leg.rest.getY(k)>-.45)continue;
          v.fromBufferAttribute(mesh,k).applyMatrix4(leg.foot.matrixWorld);
          m.sink=Math.max(m.sink,t.heightAt(v.x,v.z)-v.y);
          if(Math.abs(z+2.4)>.95)continue;
          v.sub(t.zero);m.bowl=Math.min(m.bowl,Math.hypot(v.x-bowl.x,v.z-bowl.z)-bowl.r);
          const nearest=obj.mover.bvh.closestPointToPoint(v.sub(obj.model.position));
          m.contact=Math.min(m.contact,nearest.distance);m.models++;
        }
      }
    }
    requestAnimationFrame(tick);return x0;
  });
  try{
    await move('w','z',-3.58);await turn(Math.PI);await tilt(-.26);await snap('between');
    await tilt(.26);await move('w','z',.87);await turn(-Math.PI);
    await move('a','x',-3.95);await turn(-Math.PI/2);await tilt(-.29);await snap('across');
    await tilt(.29);await turn(Math.PI/2);await move('d','x',1.85);
    await move('a','x',initial+.089);
    await p.keyboard.press('v');await tilt(-.46);await move('w','z',-1.22);await snap('eyes');
    await tilt(.46);await p.keyboard.down('Shift');await move('w','z',-17.3);
    assert.equal((await state()).index,1);await turn(Math.PI);
    await p.keyboard.press('v');await move('w','z',.83);await p.keyboard.up('Shift');await turn(-Math.PI);
    await snap('return');
  }finally{
    await p.keyboard.up('Shift');
    console.log(JSON.stringify(await p.evaluate(()=>{contactCheck.done=true;return [contactCheck,run];})),errors);
  }
  const [m,run]=await p.evaluate(()=>[contactCheck,window.run]);
  assert.equal((await state()).index,0);assert(at.x>-.72 && at.x<-.5);
  assert(m.gap<.0001 && m.slide<.0001 && m.sink<.0001 && m.ray<.0001);
  assert(m.passes===4 && m.drift<.17 && m.contact>.04 && m.bowl>.04 && m.models>100);
  assert.equal(m.skips+run.waiting+run.hidden+run.blocked+run.lowBlocked+run.skip,0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
