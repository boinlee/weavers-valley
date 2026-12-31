// Cross the raised bed between the fence and rock on a narrow touchscreen.
// Only touch the screen to move. Ray-test the displayed triangles at each plant.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');

play('ef6178930ef9','outcrop',async({p,state,snap,errors})=>{
  const {walk,turn,pose,show}=await phone(p,state,snap);
  await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain;
    const bed=g.landmarks.find(m=>m.kind==='stoneBed');
    if(!bed)throw Error('Missing low bed');
    const {MeshBVH}=await import('three-mesh-bvh');
    const bvh=new MeshBVH(g.surface.geometry,{indirect:true});
    const origin=t.slots.get(t.index).group.position.clone(),last=[];
    const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0));
    const m=window.soles={gap:0,slide:0,contacts:0,top:0,high:0,miss:0};
    function frame(){
      if(S.photo?.trail!==t)return;
      for(const [i,l] of S.photo.traveler.legs.entries()){
        if(!S.third || l.lifting){last[i]=null;continue;}
        const q=l.foot.localToWorld(new T.Vector3(0,-1,0)).sub(origin);
        if(last[i])m.slide=Math.max(m.slide,q.distanceTo(last[i]));
        last[i]=q;
        ray.origin.copy(q);ray.origin.y+=1;
        const hit=bvh.raycastFirst(ray,T.DoubleSide);
        if(!hit){m.miss++;continue;}
        m.gap=Math.max(m.gap,Math.abs(hit.point.y-q.y));
        m.contacts++;
        if(bed.points.some(a=>Math.hypot(q.x-a.x,q.z-a.z)<.3)){
          m.top++;m.high=Math.max(m.high,q.y);
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
  await walk(1.95,-4.45,true);await walk(2.50,-6.06);await walk(2.64,-7.28);
  await pose('approach');
  await walk(2.805,-7.79);await walk(3.05,-8.075);
  await show('map',/낮은 암반 위/);await pose('top');
  await turn(Math.PI);await pose('reverse');
  await walk(3.8,-8.37);await walk(4.82,-8.19);await walk(5.52,-7.27);
  await walk(5.47,-5.72);await walk(3.8,-5.44);await turn(-Math.PI);await pose('return');
  const {m,r}=await p.evaluate(()=>({m:window.soles,r:window.run}));
  console.log('shoe',JSON.stringify(m),'camera',JSON.stringify(r));
  assert(m.top>10 && m.high>.35 && m.gap<1e-5 && m.slide<1e-5 && !m.miss);
  assert.equal(r.hidden+r.waiting+r.blocked+r.lowBlocked+r.armSkips,0);
  assert.deepEqual(errors,[]);
},async p=>{
  await p.setViewportSize({width:390,height:844});
  await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
