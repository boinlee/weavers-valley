// Geometry audit on the five-place copy. Body tests use the same capsule as
// the game. The floor comparison rays use the rendered triangle mesh.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','ridge',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE}=valley,t=S.photo.trail,V=THREE.Vector3;
    const {Terrain,LIMIT,HALF,joinGround}=await import('./js/terrain.js');
    const {stoneArch}=await import('./js/highlands.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const m={places:0,paths:0,samples:0,blocked:0,unresolved:0,grade:0,peak:0,
      floor:0,rays:0,limit:LIMIT,seam:0,seamCount:0,normal:0,arches:[],bypass:0,stacks:0};
    const grounds=[],q=new V(),ray=new THREE.Ray(new V(),new V(0,-1,0));
    for(const stop of t.stops){
      // Legacy saves recover their ridge from the verified three views
      // in Studio. Audit exactly the geometry seen when entering on foot.
      const {id,info,sky}=await stop.prepare(undefined,'mesh');
      const data=info.landscape;
      sky.dispose();
      const g=new Terrain(data,null);
      grounds.push(g);m.places++;m.unresolved+=g.pathReport.unresolved.length;
      m.stacks+=g.landmarks.filter(o=>o.kind==='cairn').length;
      // An independent BVH on the render geometry catches disagreement
      // between the triangle diagonals, interpolation and grid transforms.
      const floor=new MeshBVH(g.surface.geometry,{indirect:true});
      function probe(x,z){
        const y=g.at(x,z);
        m.samples++;
        if(g.collision.resolve(q.set(x,y,z),walkerShape))m.blocked++;
        if(m.samples%11===0){
          ray.origin.set(x,y+2,z);
          const hit=floor.raycastFirst(ray,THREE.FrontSide,0,4);
          if(!hit)throw Error('no walking surface at '+[id,x,z]);
          m.rays++;m.floor=Math.max(m.floor,Math.abs(hit.point.y-y));
        }
        m.peak=Math.max(m.peak,y);return y;
      }
      function inspect(from,to,center,across){
        const n=Math.ceil((to-from)/.077);
        m.paths++;
        for(const d of [0,-.24,.24]){
          let prev;
          for(let j=0;j<=n;j++){
            const a=from+(to-from)*j/n,b=center(a)+d;
            const x=across?a:b,z=across?b:a;
            const y=probe(x,z);
            if(j)m.grade=Math.max(m.grade,Math.abs(y-prev.y)/Math.hypot(x-prev.x,z-prev.z));
            prev={x,y,z};
          }
        }
      }
      for(const side of g.paths.heights.sides){
        inspect(-HALF,HALF,side.center,false);
        for(const l of side.lanes)inspect(l.from,l.to,l.center,true);
        if(!side.arch)continue;
        const {geometry,mark}=stoneArch(side,g.at,data,[]);
        const {x,y,z,feet}=mark;
        const a={id,faces:mark.faces,bad:0,hits:0,blocks:0};
        const pos=geometry.attributes.position,edges=new Map();
        for(let i=0;i<pos.count;i+=3){
          const v=[0,1,2].map(j=>q.fromBufferAttribute(pos,i+j).toArray().join(','));
          for(let j=0;j<3;j++){
            const u=v[j],w=v[(j+1)%3],k=u<w?u+' '+w:w+' '+u;
            const record=edges.get(k)||{count:0,dir:0};
            record.count++;record.dir+=u<w?1:-1;edges.set(k,record);
          }
        }
        for(const {count,dir} of edges.values())if(count!==2||dir!==0)a.bad++;
        const check=(p,d)=>g.collision.bvh.raycastFirst(new THREE.Ray(p,d),THREE.FrontSide,0,6);
        a.crown=check(new V(x,y+1.3,z),new V(0,1,0))?.distance;
        a.clear=!check(new V(x,y+1.3,z-3),new V(0,0,1));
        for(const f of feet)for(const s of [-1,1]){
          const origin=new V(f.x,y+1.2,f.z+s*3);
          const hit=check(origin,new V(0,0,-s));
          if(hit && hit.distance>1 && hit.distance<2.65)a.hits++;
          if(hit && g.collision.resolve(q.set(hit.point.x,g.at(hit.point.x,hit.point.z),hit.point.z+s*.1),walkerShape))a.blocks++;
        }
        for(let j=0;j<91;j++){
          const u=side.sign*(LIMIT-.42),v=z-2.25+.05*j;
          if(g.collision.resolve(q.set(u,g.at(u,v),v),walkerShape))m.bypass++;
        }
        geometry.dispose();
        m.arches.push(a);
      }
    }
    for(const [i,a] of grounds.entries()){
      const b=grounds[(i+1)%grounds.length];
      joinGround(a,b);
      const n=a.surface.geometry.attributes.normal,r=b.surface.geometry.attributes.normal;
      const width=a.normalFront.length/3; // Extra deck vertices follow the last row.
      for(let j=0;j<width;j++){
        m.normal=Math.max(m.normal,q.fromBufferAttribute(n,j).distanceTo(new V().fromBufferAttribute(r,2*HALF*4*width+j)));
      }
      for(let j=-LIMIT*4;j<=LIMIT*4;j++){
        m.seamCount++;
        m.seam=Math.max(m.seam,Math.abs(a.at(j/4,-HALF)-b.at(j/4,HALF)));
      }
    }
    grounds.forEach(g=>g.dispose());
    return m;
  });
  console.log(JSON.stringify(m),errors);
  assert.deepEqual(errors,[]);
  assert(m.places===5 && m.paths===30 && m.stacks===10 && m.arches.length===2);
  assert(m.floor<1e-5 && m.seam<1e-6 && m.normal<1e-6);
  assert(m.grade<.85 && m.peak>4 && m.limit>=24);
  assert.equal(m.unresolved+m.blocked+m.bypass,0);
  for(const a of m.arches){
    assert(a.clear && a.crown>1.5 && a.crown<3.3 && a.hits===4 && a.blocks===4);
    assert.equal(a.bad,0);
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
