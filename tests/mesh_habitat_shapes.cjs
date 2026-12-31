// Sweep the real avatar capsule along each new road and both shoulders.
// Independently intersect the rendered ground, posts and tree trunks.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  const result=await p.evaluate(async()=>{
    const {S,THREE}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {daylight}=await import('./js/daylight.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const out={sources:0,tiles:0,paths:0,probes:0,blocked:0,lost:0,invalid:0,grade:0,error:0,
      trunks:0,posts:0,boards:0,gates:0,missed:0,examples:[],types:{}};
    const point=new THREE.Vector3(),ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    for(const stop of t.stops){
      const info=await (await fetch('/api/worlds/'+stop.id+'/world.json')).json();
      const source=info.landscape;
      if(!source.habitat)continue;
      out.sources++;
      const base={info,id:stop.id,terrain:{light:daylight(source)}};
      for(const frames of [[],[0,0,0],[...source.frames].reverse()]){
        const bad={...source,habitat:{...source.habitat,frames}};
        if(extension({...base,info:{...info,landscape:bad}},1,0).create().info.landscape.generated.district)out.invalid++;
      }
      const incomplete={...source,grove:[],panels:null,window:null};
      if(extension({...base,info:{...info,landscape:incomplete}},1,0).create().info.landscape.generated.district)out.invalid++;
      for(let row=-5;row<=5;row++)for(let col=-5;col<=5;col++){
        const name=extension(base,row,col).title;
        if(name===extension(base,row+1,col).title || name===extension(base,row,col+1).title)out.invalid++;
      }
      for(const [row,col] of [[1,0],[2,0],[3,0],[4,0],[0,-1],[-1,0],[-1,1],[1,-1],[2,3],[-2,-3],[0,1],[4,2]]){
        const desc=extension(base,row,col).create().info.landscape;
        const g=new Terrain(desc,t.vision);out.tiles++;
        const lane=g.paths.district,{v,x,z,title,side}=lane.plan;
        const surface=new MeshBVH(g.surface.geometry.clone());
        out.types[title]=(out.types[title]||0)+1;
        if(desc.frames.length || desc.tracks || desc.survey.length || g.landmarks.some(m=>m.observed) ||
          g.pathReport.unresolved.length || lane.lines.length!==(v===1?(g.arbor?4:3):2))out.invalid++;
        function hit(u,q){
          return g.collision.resolve(point.set(u,g.at(u,q),q),walkerShape);
        }
        function probe(u,q){
          const y=g.at(u,q);out.probes++;
          ray.origin.set(u,10,q);
          const floor=surface.raycastFirst(ray,THREE.DoubleSide,0,30);
          if(!floor || !Number.isFinite(y))out.lost++;
          else out.error=Math.max(out.error,Math.abs(y-floor.point.y));
          if(hit(u,q)){
            out.blocked++;
            if(out.examples.length<6)out.examples.push([stop.id,row,col,u,q]);
          }
          return y;
        }
        for(const line of lane.lines){
          out.paths++;
          for(let i=1;i<line.length;i++){
            const a=line[i-1],b=line[i],dx=b.x-a.x,dz=b.z-a.z;
            const length=Math.hypot(dx,dz),n=Math.ceil(length/.08);
            for(const offset of [-.3,0,.3]){
              let prev;
              for(let j=0;j<=n;j++){
                const u=a.x+dx*j/n+offset*dz/length,q=a.z+dz*j/n-offset*dx/length;
                const y=probe(u,q);
                if(j)out.grade=Math.max(out.grade,Math.abs(y-prev)*n/length);
                prev=y;
              }
            }
          }
        }
        const trees=g.landmarks.filter(m=>m.kind==='tree'&&m.generated);
        if(!g.arbor && trees.length<3)out.invalid++;
        for(const pole of g.arbor?.posts??trees){
          if(g.arbor)out.posts++;else out.trunks++;
          for(const dir of [-1,1]){
            let found=false;
            for(let j=0;j<=20;j++)if(hit(pole.x+dir*(.8-j*.04),pole.z)){found=true;break;}
            if(!found)out.missed++;
          }
        }
        if(g.arbor){
          for(const rail of g.arbor.rails){
            out.boards++;
            if(!hit(rail.x+Math.sign(x-rail.x)*.22,(rail.from+rail.to)/2))out.missed++;
          }
          if(v===1){
            out.gates++;
            for(let i=0;i<=32;i++)probe(x+side*i*.085,z+g.arbor.depth*.5);
          }
        }
        surface.geometry.dispose();g.dispose();
      }
    }
    return out;
  });
  console.log(JSON.stringify(result),errors);
  assert(result.sources>=3 && result.trunks && result.posts && result.gates && Object.keys(result.types).length===6);
  assert.equal(result.blocked+result.missed+result.lost+result.invalid,0);
  assert(result.grade<.84 && result.error<1e-5);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
