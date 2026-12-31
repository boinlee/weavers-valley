// Use the actual recovered meadow survey, including the compatibility
// overlay of old saves, and probe both shoulders of each new branch.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','tree',async({p,errors})=>{
  const result=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,d=t.base.info.landscape;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const m={frames:d.frames,tracks:d.tracks,tiles:0,exits:[0,0],probes:0,blocked:0,rays:0,error:0,grade:0,
      seams:0,trees:0,contacts:0,joints:0,first:[],types:{},height:Infinity,stale:0};
    const plan=(source,r=1,c=0)=>extension({...t.base,info:{...t.base.info,landscape:source}},r,c).create().info.landscape;
    const clean=plan(d).generated.district;
    if(!clean.bank)throw Error('No tree bank from saved video');
    m.gaps=clean.h.row.gaps;m.bow=clean.h.row.bow;m.opening=clean.h.row.opening;
    for(const change of [q=>q.grove[1].checks[0].points=0,q=>q.grove[1].checks[1].foot[0]=q.grove[3].u,
        q=>q.grove[3].checks[1].foot=null,q=>q.grove[0].checks[1].errorPx=32,
        q=>q.grove[1].x=NaN,q=>q.frames.reverse(),q=>q.grove.forEach(t=>t.checks[1].foot[0]*=-1)]){
      const copy=structuredClone(d);change(copy);
      if(plan(copy).generated.district?.bank)throw Error('Stale row accepted');
      m.stale++;
    }
    const shift=structuredClone(d);shift.grove[2].z+=.36;
    if(JSON.stringify(plan(shift).generated.district.bank)===JSON.stringify(clean.bank))
      throw Error('Row depth had no effect');
    const q=new T.Vector3(),ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0));
    for(const [r,c] of [[1,0],[2,0],[3,0],[4,0],[0,-1],[-1,0],[-1,1],[1,-1],[2,3],[-2,-3],[0,1],[4,2]]){
      const data=plan(d,r,c),g=new Terrain(data,t.vision);
      const lane=g.paths.district,{climb,plan:site}=lane,{crest,turn}=site.bank;
      const floor=new MeshBVH(g.surface.geometry,{indirect:true});
      try{
        m.tiles++;m.exits[+(turn>0)]++;m.types[site.title]=(m.types[site.title]||0)+1;
        if(data.frames.length || g.landmarks.some(t=>t.observed) || g.pathReport.unresolved.length)
          throw Error('Invalid generated terrain');
        if(JSON.stringify(plan(d,r,c).generated.district.bank)!==JSON.stringify(site.bank))
          throw Error('Row moved on revisit');
        const last=climb.at(-1);
        if(climb[0]!==lane.lines[0].at(-1) || last.x!==(turn<0?g.paths.trunk(last.z):g.paths.side(site.side,last.z)))
          throw Error('Path ends away from a junction');
        m.joints+=2;
        m.height=Math.min(m.height,g.at(crest.x,crest.z)-g.at(last.x,last.z));
        for(let j=0;j<=232;j++)for(const sign of [-1,1])
          m.seams=Math.max(m.seams,Math.abs(g.at(-29+j/4,12*sign)-t.base.terrain.at(-29+j/4,-12*sign)));
        for(const tree of g.landmarks.filter(l=>l.bank)){
          if(tree.observed || tree.y!==g.at(tree.x,tree.z))throw Error('Ungrounded tree');
          m.trees++;
          for(const sign of [-1,1]){
            for(let j=0;j<=20;j++){
              const x=tree.x+sign*(.8-j*.04);
              if(g.collision.occupied(q.set(x,g.at(x,tree.z),tree.z),walkerShape)){m.contacts++;break;}
            }
          }
        }
        for(const line of [...lane.lines,climb]){
          for(let i=1;i<line.length;i++){
            const a=line[i-1],b=line[i],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
            const n=Math.ceil(len/.064);
            for(const shift of [-.33,0,.33]){
              let prev;
              for(let j=0;j<=n;j++){
                const x=a.x+dx*j/n+shift*dz/len,z=a.z+dz*j/n-shift*dx/len,y=g.at(x,z);
                if(j)m.grade=Math.max(m.grade,Math.abs(y-prev)*n/len);
                m.probes++;prev=y;
                if(g.collision.occupied(q.set(x,y,z),walkerShape)){
                  if(m.first.length<5)m.first.push([r,c,x,z]);m.blocked++;
                }
                if(m.probes%4)continue;
                ray.origin.set(x,8,z);
                const hit=floor.raycastFirst(ray,T.FrontSide,0,14);
                if(!hit)throw Error('Missing uphill triangles');
                m.rays++;m.error=Math.max(m.error,Math.abs(hit.point.y-y));
              }
            }
          }
        }
      }finally{g.dispose();}
    }
    return m;
  });
  console.log('grove',JSON.stringify(result),errors);
  assert.equal(result.tiles,12);assert.equal(result.trees,60);
  assert.equal(result.contacts,2*result.trees);
  assert(result.exits.every(n=>n>0) && result.grade<.84 && result.height>.48);
  assert(result.error<1e-5 && result.seams<1e-5);
  assert.equal(result.blocked,0);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
