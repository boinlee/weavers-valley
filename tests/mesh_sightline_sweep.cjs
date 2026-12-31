// Diagnostic only. Sample hypothetical eyes in a copy of the live terrain,
// without changing the viewer, character animation, camera or collision.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('e0124fb3fdbd','pass',async({p,errors})=>{
  const report=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail,h=S.photo.hero,slot=t.slots.get(t.index);
    const {findView}=await import('./js/sightline.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const q=new T.Vector3(),v=new T.Vector3(),ray=new T.Ray(),offset=slot.group.position;
    const from=new T.Vector3(),eye=new T.Vector3(),scene=Object.assign(Object.create(t),{walker:{pos:from},localEye:eye});
    const targets=[],ground=slot.cell.terrain;
    // Choose a separate sample from the rendered, skinned pose.
    for(const {m} of h.contacts){
      const count=m.geometry.attributes.position.count;
      for(let i=0;i<71;i++){
        const k=Math.floor((i+.23)*count/71);
        targets.push(m.getVertexPosition(k,new T.Vector3()).applyMatrix4(m.matrixWorld));
      }
    }
    const gates=[...t.allSlots()];
    const ratio=a=>{
      let n=0;
      next:for(const target of targets){
        const len=a.distanceTo(target);
        for(const {cell,group} of gates){
          const c=cell.terrain.collision;
          if(c.blocked(q.subVectors(a,group.position),v.subVectors(target,group.position)))continue next;
          ray.origin.copy(q);ray.direction.subVectors(v,q).normalize();
          if(cell.terrain.building?.mover.bvh.raycastFirst(ray,T.DoubleSide,0,len))continue next;
        }
        for(let j=.055;j<len;j+=.055){
          q.lerpVectors(a,target,j/len);
          if(t.heightAt(q.x,q.z)>q.y)continue next;
        }
        n++;
      }
      return n/targets.length;
    };
    const m={id:S.photo.id,tests:0,plans:0,already:0,missing:0,absent:[],before:0,after:0,min:1,collisions:0,
      steps:0,miss:0,worse:0,low:[],ms:[]};
    // A triangle shell can contain an empty pocket larger than the
    // capsule. Count it separately when no sampled path from spawn
    // reaches it. Check every connecting edge as well as its endpoints.
    const key=(i,j)=>i+1024*j;
    const seen=new Set(),todo=[];
    const angle=[[1,0],[0,1],[-1,0],[0,-1]];
    const pitch=.265;
    function visit(i,j,x,z){
      const k=key(i,j);
      if(seen.has(k) || Math.abs(i)>54 || Math.abs(j)>44)return;
      const d=Math.hypot(i*pitch-x,j*pitch-z),n=Math.max(1,Math.ceil(d/.066));
      for(let a=1;a<=n;a++){
        const u=x+(i*pitch-x)*a/n,v=z+(j*pitch-z)*a/n;
        if(ground.collision.occupied(q.set(u,ground.at(u,v),v),walkerShape))return;
      }
      seen.add(k);todo.push([i,j]);
    }
    const spawn=valley.walker.pos.clone().sub(offset);
    visit(Math.round(spawn.x/pitch),Math.round(spawn.z/pitch),spawn.x,spawn.z);
    for(let n=0;n<todo.length;n++){
      const [i,j]=todo[n];
      for(const [u,v] of angle)visit(i+u,j+v,i*pitch,j*pitch);
    }
    m.reached=seen.size;m.bends=[];
    m.isolated=0;
    m.sealed=[];
    // Sample both sides of the long rail and building and both hills.
    for(let i=-24;i<=24;i++)for(let j=-21;j<=15;j++){
      const x=i*.53,z=j*.53;
      q.set(x,ground.at(x,z),z);
      if(ground.collision.occupied(q,walkerShape))continue;
      from.copy(q).add(offset);
      if(from.distanceTo(h.o.position)<1.2*h.size || from.distanceTo(h.o.position)>16)continue;
      eye.copy(from);eye.y+=L.eye;
      if(!seen.has(key(i*2,j*2))){
        m.isolated++;
        const test=findView(scene,h,L.eye,false);
        if(test===null)m.sealed.push([i,j]);
        continue;
      }
      m.tests++;
      const began=performance.now(),route=findView(scene,h,L.eye,false);
      if(route===undefined){m.already++;continue;}
      m.ms.push(performance.now()-began);
      if(!route){m.absent.push([+x.toFixed(2),+z.toFixed(2),ground.collision.occupied(q,{...walkerShape,radius:.332})]);m.missing++;continue;}
      m.plans++;
      const before=ratio(eye);
      if(route.next)m.bends.push([x,z,route.to.clone().sub(offset).toArray(),route.next.clone().sub(offset).toArray()]);
      let start=from;
      for(const dest of [route.to,route.next].filter(Boolean)){
        const n=Math.ceil(dest.distanceTo(start)/.032);
        for(let i=1;i<=n;i++){
          v.lerpVectors(start,dest,i/n);
          const slot=t.slotAt(v.x,v.z);
          if(!slot)throw Error('Unloaded route');
          const g=slot.cell.terrain;
          v.sub(slot.group.position);v.y=g.at(v.x,v.z);
          if(g.collision.occupied(v,walkerShape))m.collisions++;
          m.steps++;
        }
        start=dest;
      }
      eye.copy(route.next??route.to);eye.y+=L.eye;
      const after=ratio(eye);m.before+=before;m.after+=after;
      m.min=Math.min(after,m.min);
      if(after<.45){
        m.miss++;
        if(m.low.length<5)m.low.push([x,z,before,after,route.to.clone().sub(offset).toArray()]);
      }
      if(after<=before)m.worse++;
    }
    const times=m.ms.sort((a,b)=>a-b);
    m.ms=[.5,.95,.99,1].map(t=>times[Math.floor((times.length-1)*t)]);
    m.before/=m.plans||1;m.after/=m.plans||1;
    return m;
  });
  console.log('observations',JSON.stringify(report));
  assert(report.reached>3200 && report.tests>650 && report.plans>0);
  assert.equal(report.collisions+report.worse,0);assert.deepEqual(errors,[]);
},p=>limitFrames(p,15)).catch(e=>{console.error(e);process.exitCode=1;});
