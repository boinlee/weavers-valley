// Independent of the walk, probe generated terrain for every locally
// available source. Cover opposite quadrants and all three landmarks.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  const result=await p.evaluate(async()=>{
    const {S,THREE}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {daylight}=await import('./js/daylight.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const out={n:0,probes:0,blocked:0,closed:[],seam:0,wrong:0,arch:0,fixtures:0,lost:0,examples:[]};
    const p=new THREE.Vector3();
    for(const stop of t.stops){
      const info=await (await fetch('/api/worlds/'+stop.id+'/world.json')).json();
      const base={info,id:stop.id,terrain:{light:daylight(info.landscape)}},seeds=new Set();
      for(const [row,col] of [[0,1],[0,-1],[-1,-1],[1,1],[1,0],[-1,0],[2,3],[-2,-3]]){
        const desc=extension(base,row,col).create().info.landscape;
        if(seeds.has(desc.seed))out.wrong++;
        seeds.add(desc.seed);
        const g=new Terrain(desc,t.vision);out.n++;
        if(g.pathReport.unresolved.length)out.closed.push([stop.id,row,col,g.pathReport.unresolved]);
        if(desc.tracks || desc.survey.length || g.landmarks.some(m=>m.observed))out.wrong++;
        const check=(x,z)=>{
          out.probes++;
          const y=g.at(x,z);
          if(!Number.isFinite(y))out.lost++;
          if(g.collision.resolve(p.set(x,y,z),walkerShape)){
            out.blocked++;
            if(out.examples.length<10)out.examples.push([stop.id,row,col,x,z]);
          }
        };
        for(let i=0;i<=580;i++){
          const x=-29+i*.1;
          check(x,2.46);
        }
        for(let i=0;i<=240;i++){
          const z=-12+i*.1;
          check(-.46,z);
          out.seam=Math.max(out.seam,Math.abs(g.at(29,z)-t.base.terrain.at(-29,z)));
        }
        const arch=g.landmarks.find(m=>m.kind==='arch');
        if(arch){
          out.arch++;
          for(let i=0;i<=100;i++)for(const d of [-.36,0,.36])check(arch.x+d,2.5-i*.1);
          for(let i=0;i<=55;i++)check(arch.x-i*.09,-7.45);
          for(const foot of arch.feet){
            // Approach from open ground. A capsule entirely inside a
            // closed post has no triangle within its radius.
            for(const sign of [-1,1]){
              for(let j=0;j<=32;j++){
                const z=foot.z+sign*(1.6-j*.05);
                if(g.collision.resolve(p.set(foot.x,g.at(foot.x,z),z),walkerShape)){
                  out.fixtures++;break;
                }
              }
            }
          }
        }
        g.dispose();
      }
    }
    return out;
  });
  console.log(JSON.stringify(result),errors);
  assert(result.n>=8 && result.fixtures===4*result.arch && result.arch>0);
  assert.equal(result.blocked+result.lost+result.wrong+result.closed.length,0);
  assert(result.seam<1e-6);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
