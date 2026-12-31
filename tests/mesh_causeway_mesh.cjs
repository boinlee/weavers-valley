// Verify both traversable surfaces of the same solid, its evidence,
// and the mesh the browser streams before entering it.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','outcrop',async({p,errors})=>{
  const stats=await p.evaluate(async()=>{
    const {THREE:T,S}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {distantStructures}=await import('./js/structures.js');
    const {rockSection,bridgeDeck}=await import('./js/causeway.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const q=new T.Vector3(),v=new T.Vector3(),w=new T.Vector3();
    const d=t.base.info.landscape,section=rockSection(d);
    if(!section)throw Error('Missing multi-view measurements');
    const r={pairs:section.paired,roots:section.roots,areas:0,triangles:0,edges:0,far:0,
      deck:0,lower:0,probes:0,grade:0,blocked:0,barriers:0,headroom:Infinity,error:0,seam:0,first:[]};
    for(const fn of [a=>a.frames.pop(),a=>a.frames.fill(0),a=>a.outcrops[0].relief.feet.fill(0),
      a=>a.outcrops[0].relief.hits.fill(0),a=>a.outcrops[0].relief.frames=a.frames.slice().reverse(),
      a=>a.outcrops[0].relief.cap.forEach(c=>{if(c)c[6]=0;})]){
      const copy=structuredClone(d);fn(copy);
      const base={...t.base,info:{...t.base.info,landscape:copy}};
      if(rockSection(copy) || extension(base,1,0).create().info.landscape.generated.crossing)
        throw Error('Stale, unpaired or interpolated evidence accepted');
    }
    const changed=structuredClone(d);
    for(const c of changed.outcrops[0].relief.cap)if(c?.[6])c[1]+=.065;
    if(rockSection(changed)?.aspect===section.aspect)throw Error('Cap height ignored');
    for(const [row,col] of [[0,2],[0,-1],[-1,1],[1,0],[1,-3],[-2,3],[3,2],[-3,-1]]){
      const make=()=>extension(t.base,row,col).create().info.landscape;
      const g=new Terrain(make(),t.vision);
      try{
        const plan=g.crossing;
        if(!plan || !g.paths.bridge || g.pathReport.unresolved.length ||
           !g.landmarks.some(m=>m.kind==='crossing' && m.observed===false))throw Error('Missing crossing or path');
        if(JSON.stringify(plan)!==JSON.stringify(make().generated.crossing))throw Error('Plan changed on return');
        const {x,z,lane,span}=plan;
        r.areas++;
        for(let i=0;i<=232;i++)for(const side of [-1,1]){
          const a=-29+i/4,b=a*12/29;
          r.seam=Math.max(r.seam,Math.abs(g.at(a,12*side)-t.base.terrain.at(a,-12*side)),
            Math.abs(g.at(29*side,b)-t.base.terrain.at(-29*side,b)));
        }
        const {source,ranges}=g.structures,part=ranges.find(f=>f.kind==='formation');
        const offset=ranges.slice(0,ranges.indexOf(part)).reduce((n,f)=>n+f.count,0);
        const far=distantStructures(g,0,0,{},0);
        try{
          for(const key of ['position','color','sandstone']){
            const a=source.attributes[key],b=far.geometry.attributes[key],k=a.itemSize;
            for(let i=0;i<k*part.count;i++){
              const val=a.array[part.start*k+i];
              if(!Number.isFinite(val) || val!==b.array[offset*k+i] || (key==='sandstone' && val!==255))
                throw Error('Distant surface mismatch '+key);
            }
          }
          r.far+=part.count;
        }finally{far.geometry.dispose();far.material.dispose();}
        const edges=new Map(),attr=source.attributes.position;
        for(let i=part.start;i<part.start+part.count;i+=3){
          const pts=[q,v,w].map((p,j)=>p.fromBufferAttribute(attr,i+j).toArray().join(','));
          if(v.sub(q).cross(w.sub(q)).lengthSq()<1e-14)throw Error('Degenerate face');
          for(let j=0;j<3;j++){
            const a=pts[j],b=pts[(j+1)%3],k=a<b?a+' '+b:b+' '+a;
            const pair=edges.get(k)||[0,0];
            pair[0]++;pair[1]+=a<b?1:-1;edges.set(k,pair);
          }
          r.triangles++;
        }
        for(const [n,sign] of edges.values())if(n!==2 || sign)throw Error('Open or inverted edge');
        r.edges+=edges.size;
        const trace=(x1,z1,x2,z2,upper)=>{
          const length=Math.hypot(x2-x1,z2-z1),n=Math.ceil(length/.054);
          let y=g.at(x1,z1);
          for(let i=0;i<=n;i++){
            const u=x1+(x2-x1)*i/n,h=z1+(z2-z1)*i/n,prev=y;
            const low=g.at(u,h);y=g.support(u,h,prev);
            r.grade=Math.max(r.grade,Math.abs(y-prev)*n/length);
            if(!Number.isFinite(y) || Math.abs(y-prev)>.09)throw Error('Floor jump');
            if(g.collision.occupied(q.set(u,y,h),walkerShape)){
              r.blocked++;
              if(r.first.length<5)r.first.push([row,col,u,h,y]);
            }
            r.probes++;
            if(!upper){
              if(y!==low)throw Error('Teleported to deck');
              r.lower++;
            }else if(Math.abs(h-z)<span-.15){
              const hit=g.collision.floor(u,y+.1,h,.22);
              if(!hit || hit.n.y<.6 || y<=low)throw Error('Missing support on deck');
              r.error=Math.max(r.error,Math.abs(y-hit.y));r.deck++;
            }
          }
        };
        for(const sign of [-1,1]){
          for(const shift of [-.44,0,.44]){
            trace(x+shift,z-sign*6.55,x+shift,z+sign*6.55,true);
            trace(x-sign*4.58,z+shift,x+sign*4.58,z+shift,false);
          }
          trace(x-sign*4.58,z-span-.31,x+sign*4.58,z-span-.31,false);
          if(!g.collision.occupied(q.set(x+sign*(lane-.1),bridgeDeck(plan,x,z),z),walkerShape) ||
             !g.collision.occupied(q.set(x,g.at(x,z),z+sign*1.7),walkerShape))throw Error('Missing rail or pier');
          r.barriers+=2;
        }
        for(const u of [-.88,0,.88])for(const h of [-.67,0,.67]){
          const low=g.at(x+u,z+h),top=bridgeDeck(plan,x+u,z+h);
          const hit=g.collision.blocked(q.set(x+u,low+.01,z+h),v.set(x+u,top+.1,z+h));
          if(!hit || hit.face.normal.y>-.6 || hit.point.y>=top-.25)throw Error('Missing soffit');
          r.headroom=Math.min(r.headroom,hit.point.y-low);
        }
      }finally{g.dispose();}
    }
    return r;
  });
  console.log('crossing',JSON.stringify(stats),errors);
  assert.equal(stats.areas,8);assert.equal(stats.blocked,0);
  assert(stats.headroom>2.2 && stats.seam<1e-5 && stats.error<1e-5 && stats.grade<1);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
