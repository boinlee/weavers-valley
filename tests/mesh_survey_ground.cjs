// Compare the actual mesh with a second copy missing just the recovered cells.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');

play('ef6178930ef9','outcrop',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const {Terrain}=await import('./js/terrain.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const data=t.active.info.landscape;
    const baseline=new Terrain({...data,survey:data.survey.filter(c=>![2,3].includes(c[6]))},null);
    const surface=new MeshBVH(g.surface.geometry,{indirect:true});
    const ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    const result={cells:0,changed:0,rays:0,maxGap:0,peakChange:0,meanChange:0,maxGrade:0};
    try{
      for(const [i,j,,,,,code] of data.survey){
        if(code<2)continue;
        const x=i/3,z=j/3,y=g.at(x,z);
        for(const dx of [-.12,0,.12])for(const dz of [-.12,0,.12]){
          ray.origin.set(x+dx,y+2,z+dz);
          const hit=surface.raycastFirst(ray,THREE.FrontSide,0,4);
          if(!hit)throw Error('Missing triangle at '+[i,j]);
          result.rays++;
          const ground=g.at(x+dx,z+dz);
          result.maxGap=Math.max(result.maxGap,Math.abs(hit.point.y-ground));
          if(dx||dz)result.maxGrade=Math.max(result.maxGrade,Math.abs(y-ground)/Math.hypot(dx,dz));
        }
        if(code===4)continue;
        const shift=Math.abs(baseline.at(x,z)-y);
        result.cells++;result.meanChange+=shift;
        if(shift>.001)result.changed++;
        result.peakChange=Math.max(result.peakChange,shift);
      }
    }finally{baseline.dispose();}
    result.meanChange/=result.cells;
    return result;
  });
  console.log(JSON.stringify(m));
  assert(m.cells>10 && m.changed>=m.cells*.8 && m.maxGap<1e-5 && m.maxGrade<.9);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
