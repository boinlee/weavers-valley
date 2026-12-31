// All pairings must close just as well after a reorder. Compare support
// heights to the indexed render triangles, then test actual waypost faces.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  const stats=await p.evaluate(async()=>{
    const {S,THREE}=valley,t=S.photo.trail,Vector=THREE.Vector3;
    const {Terrain,SPAN,HALF,joinGround}=await import('./js/terrain.js');
    const {saddlePath}=await import('./js/highlands.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const m={probes:0,hits:0,blocked:0,steep:0,rays:0,err:0,places:0,seams:0,
      posts:0,front:0,rear:0,shaft:0,height:0,normal:0,color:0,along:0,holes:0};
    const ray=new THREE.Ray(new Vector(),new Vector(0,-1,0)),q=new Vector(),r=new Vector();
    const grounds=[];
    for(const stop of t.stops){
      const data=await (await fetch('/api/worlds/'+stop.id+'/world.json')).json();
      const g=new Terrain(data.landscape,t.vision,data.fps);
      grounds.push(g);g.connectSides(true);m.places++;
      const geo=g.surface.geometry;
      const floor=new MeshBVH(geo,{indirect:true});
      const probe=(x,z)=>{
        m.probes++;
        const y=g.at(x,z);
        if(g.collision.resolve(q.set(x,y,z),walkerShape))m.blocked++;
        if(m.probes%5===0){
          m.rays++;ray.origin.set(x,y+1,z);
          const hit=floor.raycastFirst(ray,THREE.FrontSide,0,2);
          if(!hit)m.holes++;
          else m.err=Math.max(m.err,Math.abs(hit.point.y-y));
        }
        return y;
      };
      for(const mark of g.landmarks.filter(o=>o.kind==='waypost')){
        const {x,y,z}=mark;
        m.posts++;
        for(const sign of [-1,1]){
          const point=q.set(x+sign*.8,y+1.48,z+.48);
          const hit=g.collision.blocked(point,r.set(x,y+1.48,z+.48));
          if(hit && Math.abs(hit.distance-.69)<.001)m[sign<0?'front':'rear']++;
          if(g.collision.resolve(q.set(x+sign*.22,y,z),walkerShape))m.shaft++;
        }
      }
      for(const sign of [-1,1]){
        for(const dz of [-.52,-.27,0,.27,.52]){
          let prev;
          for(let j=0;j<=190;j++){
            const x=sign*(19.48+j*.05),y=probe(x,saddlePath(x)+dz);
            if(j)m.steep=Math.max(m.steep,Math.abs(y-prev)/.05);
            prev=y;
          }
        }
        for(let j=0;j<=480;j++){
          const z=-HALF+.05*j;
          probe(sign*(SPAN/2-.1),z);
          if(g.collision.resolve(q.set(sign*(SPAN/2-.025),g.at(sign*(SPAN/2-.025),z),z),
            {height:1.9,radius:.77,step:.09}))m.hits++;
        }
      }
    }
    for(let i=0;i<grounds.length;i++)joinGround(grounds[i],grounds[(i+1)%grounds.length]);
    for(const a of grounds)for(const b of grounds){
      const left=a.surface.geometry.attributes,right=b.surface.geometry.attributes;
      const n=a.normalFront.length/3;
      for(let j=0;j<97;j++){
        const z=j/4-HALF;
        m.seams++;
        m.height=Math.max(m.height,Math.abs(a.at(SPAN/2,z)-b.at(-SPAN/2,z)));
        const l=j*n+(n-1)/2+SPAN*2,h=j*n+(n-1)/2-SPAN*2;
        for(const name of ['color','normal']){
          const d=q.fromBufferAttribute(left[name],l).distanceTo(r.fromBufferAttribute(right[name],h));
          m[name]=Math.max(m[name],d);
        }
      }
      for(let j=-116;j<=116;j++)m.along=Math.max(m.along,Math.abs(a.at(j/4,HALF)-b.at(j/4,-HALF)));
    }
    grounds.forEach(g=>g.dispose());
    return m;
  });
  console.log(JSON.stringify(stats),errors);
  assert.equal(stats.places,5);assert.equal(stats.seams,2425);
  assert(stats.steep<.61 && stats.err<1e-5 && stats.along<1e-5);
  assert(stats.height<1e-5 && stats.normal<1e-5 && stats.color<1e-5);
  assert.equal(stats.blocked+stats.hits+stats.holes,0);
  assert(stats.posts===10 && stats.front===10 && stats.rear===10 && stats.shaft===20);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
