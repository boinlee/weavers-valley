// Exercise the production collision fitter with reproducible obstacle layouts.
// Synthetic boxes live only in a private BVH, never in a saved world.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors})=>{
  const result=await p.evaluate(async()=>{
    const {THREE,S}=valley;
    const {fitPaths,walkerShape}=await import('./js/pathcheck.js');
    const {Collision}=await import('./js/physics.js');
    const yard=S.photo.trail.active.terrain;
    const bowl=yard.landmarks.find(l=>l.kind==='bowl');
    const {at}=yard,tests=[];
    for(const unavoidable of [false,true]){
      const collision=new Collision(),blocks=[];
      function box(x,z,width,depth){
        const mesh=new THREE.Mesh(new THREE.BoxGeometry(width,1.35,depth));
        mesh.position.set(x,at(x,z)+.62,z);blocks.push(mesh);
      }
      if(unavoidable)box(0,-4,8,.4);
      else {
        box(-.5,-4,.31,.88);box(.15,7,.8,1.1);
        box(-8.85,-5,.9,.7);box(8.78,4.9,.54,.54);box(4,2.5,.9,.65);
        // Fence along the left of the first obstacle forces a right turn.
        box(-1.54,-4,.15,4.25);
      }
      collision.setStatic(blocks);
      const paths={trunk:()=>-.5,side:s=>s*8.85,cross:()=>2.5};
      const report=fitPaths(paths,collision,at,12,12.7);
      let hits=0,n=0,seam=0,grade=0;
      const q=new THREE.Vector3();
      for(const sign of [-1,0,1,2]){
        const cross=sign===2,get=cross?paths.cross:sign?z=>paths.side(sign,z):paths.trunk;
        const lo=cross?paths.left:-12,hi=cross?paths.right:12;
        if(!cross){
          for(const z of [-12,-11.96,11.96,12])seam=Math.max(seam,Math.abs(get(z)-(sign?sign*8.85:-.5)));
        }
        for(const side of [-1,-.5,0,.5,1]){
          let prev;
          for(let i=0;i<=480;i++){
            const t=lo+(hi-lo)*i/480,v=get(t)+side*(sign===0?.14:.24);
            const x=cross?t:v,z=cross?v:t,y=at(x,z);
            if(prev)grade=Math.max(grade,Math.abs(prev.y-y)/Math.hypot(prev.x-x,prev.z-z));
            prev={x,y,z};n++;
            if(collision.resolve(q.set(x,y,z),walkerShape))hits++;
          }
        }
      }
      tests.push({n,hits,grade,seam,report,open:paths.open('trunk',-4)});
      for(const m of blocks){m.geometry.dispose();m.material.dispose();}
      collision.geometry.dispose();
    }
    return {tests,bowl:bowl&&[bowl.x,bowl.z],yard:yard.pathReport};
  });
  console.log(JSON.stringify(result));
  const [good,wall]=result.tests;
  assert(result.bowl && result.yard.detours.some(d=>d.name==='trunk'));
  assert.equal(good.hits+good.seam,0);assert(good.open && !wall.open);
  assert.equal(good.report.detours.length,5);assert(good.grade<.85);
  assert.deepEqual(good.report.unresolved,[]);
  assert(wall.hits>0);assert.deepEqual(wall.report.unresolved.map(s=>s.name),['trunk']);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
