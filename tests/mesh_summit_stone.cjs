// Compare the displayed outcrop, solid collision mesh, distant copy and
// map on both sides of the hill. Only generated tiles receive this stone.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,errors})=>{
  const stats=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {summitStone}=await import('./js/summitstone.js');
    const {distantStructures}=await import('./js/structures.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const {walkerShape}=await import('./js/pathcheck.js');
    const tri=new T.Triangle(),ray=new T.Ray(),q=new T.Vector3();
    const out=[];
    for(const stop of t.stops){
      const {info,sky}=await stop.prepare(undefined,'mesh');sky.dispose();
      const src=info.landscape;
      if(!['dune','snow'].includes(src.biome))continue;
      const terrain=new Terrain(src,t.vision),origin={id:stop.id,info,terrain};
      const m={biome:src.biome,sites:0,faces:0,edges:0,crossed:0,far:0,views:0,err:0,blocked:0,
        wide:0,travel:0,feet:0,hits:0,missing:0,foreground:0,moved:0,shading:0,contacts:0,bad:[]};
      if(terrain.landmarks.some(c=>c.summit))throw Error('Changed departure tile');
      try{
        for(let row=-6;row<6;row++){
          const col=3*(row%3)-2*row;
          const d=extension(origin,row,col).create().info.landscape,g=new Terrain(d,t.vision);
          const {rock:c,lines}=g.paths.lookout;
          if(!c.summit || c.observed!==false)throw Error('Missing generation label');
          const {source,ranges}=g.structures;
          const r=ranges.find(s=>s.kind==='rock' && Math.hypot(s.x-c.x,s.z-c.z)<.6);
          const far=distantStructures(g,0,0,{},0),geo=new T.BufferGeometry();
          try{
            const start=ranges.slice(0,ranges.indexOf(r)).reduce((a,b)=>a+b.count,0);
            for(const name of ['position','color']){
              const a=far.geometry.attributes[name].array,b=source.attributes[name].array;
              for(let i=0;i<3*r.count;i++){
                if(a[3*start+i]!==b[3*r.start+i] || !Number.isFinite(b[3*r.start+i]))throw Error('Wrong distant surface');
              }
            }
            const pos=new T.BufferAttribute(source.attributes.position.array.slice(3*r.start,3*(r.start+r.count)),3);
            geo.setAttribute('position',pos);m.far+=r.count;
            const walls=new MeshBVH(source,{indirect:true});
            const bvh=new MeshBVH(geo,{indirect:true}),edges=new Map(),plan=new Set();
            for(let i=0;i<pos.count;i+=3){
              const points=[tri.a,tri.b,tri.c].map((v,j)=>{
                v.fromBufferAttribute(pos,i+j);
                if(v.y<g.at(v.x,v.z)-.1)m.feet++;
                plan.add([v.x,v.z].join());return v.toArray().join();
              });
              if(tri.getArea()<1e-8)throw Error('Degenerate face');
              m.faces++;
              for(let j=0;j<3;j++){
                const a=points[j],b=points[(j+1)%3],key=a<b?a+' '+b:b+' '+a;
                const e=edges.get(key)??{n:0,d:0};
                e.n++;e.d+=a<b?1:-1;edges.set(key,e);
              }
            }
            for(const {x,z} of [...c.foot,...c.rim])
              if(!plan.has([Math.fround(x),Math.fround(z)].join()))throw Error('Wrong map outline');
            for(const e of edges.values())if(e.n!==2 || e.d)throw Error('Open or reversed edge');
            m.edges+=edges.size;
            bvh.bvhcast(bvh,new T.Matrix4(),{intersectsTriangles(a,b,i,j){
              if(i>=j)return false;
              if([a.a,a.b,a.c].some(v=>v.equals(b.a)||v.equals(b.b)||v.equals(b.c)))return false;
              if(a.intersectsTriangle(b)){
                m.crossed++;
                if(m.bad.length<3)m.bad.push([row,i,j]);
              }
              return false;
            }});
            const y=g.at(c.x,c.z);
            for(let i=0;i<32;i++){
              const dx=Math.cos(i*Math.PI/16),dz=Math.sin(i*Math.PI/16);
              for(const h of [.36,.58]){
                ray.origin.set(c.x+1.64*dx,y+h*c.height,c.z+1.64*dz);
                ray.direction.set(-dx,0,-dz);
                const stone=bvh.raycastFirst(ray,T.FrontSide,0,1.64);
                const shown=walls.raycastFirst(ray,T.FrontSide,0,1.64);
                const solid=g.collision.blocked(ray.origin,ray.at(1.64,q));
                m.views++;
                if(!shown || !solid || !stone){m.missing++;continue;}
                m.err=Math.max(m.err,Math.abs(shown.distance-solid.distance));
                // A loose stone can sit on the line of sight. Check it
                // above, then test the original target from just outside.
                if(stone.distance-shown.distance>1e-5){
                  m.foreground++;
                  const from=ray.at(stone.distance-.004,new T.Vector3());
                  const hit=g.collision.blocked(from,q);
                  if(!hit)m.missing++;
                  else m.err=Math.max(m.err,Math.abs(hit.distance-.004));
                }
              }
              for(let j=0;j<30;j++){
                const u=1.6-j*.05,x=c.x+u*dx,z=c.z+u*dz;
                if(g.collision.occupied(q.set(x,g.at(x,z),z),walkerShape)){m.contacts++;break;}
              }
            }
            const large={radius:.77,height:2.82,step:.055};
            for(const line of lines)for(let i=1;i<line.length;i++){
              const a=line[i-1],b=line[i],n=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.045);
              for(let j=0;j<=n;j++){
                const x=a.x+(b.x-a.x)*j/n,z=a.z+(b.z-a.z)*j/n;
                q.set(x,g.at(x,z),z);m.travel++;
                if(g.collision.occupied(q,walkerShape))m.blocked++;
                if(g.collision.occupied(q,large))m.wide++;
              }
            }
            if(!m.sites){
              const profile=d.generated.hoodoo,flat=structuredClone(profile),plain=structuredClone(profile);
              if(flat.snow){
                const gaps=flat.banks.sectors[1].gaps;
                m.hits=gaps.filter(x=>x!=null).length;
                if(gaps.length!==flat.snow[1].length || m.hits!==flat.banks.sectors[1].count)throw Error('Mismatched bearings');
                flat.banks.sectors[1].gaps=gaps.map(()=>null);
                for(const s of plain.snow[1])delete s.levels;
              }else{
                m.hits=flat.stone.knots.length;
                for(const s of flat.stone.knots)s.cut=1;
                for(const s of plain.stone.knots)delete s.colors;
              }
              const make=h=>summitStone({...c},h,d.seed,g.at,[]);
              const base=make(profile),repaint=make(plain),reshaped=make(flat);
              for(let j=0;j<pos.array.length;j++){
                const a=base.attributes.position.array[j];
                if(a!==pos.array[j] || a!==repaint.attributes.position.array[j])throw Error('Unexpected displacement');
                if(Math.abs(a-reshaped.attributes.position.array[j])>.001)m.moved++;
                if(Math.abs(base.attributes.color.array[j]-repaint.attributes.color.array[j])>.001)m.shading++;
              }
              for(const item of [base,repaint,reshaped])item.dispose();
            }
            m.sites++;
          }finally{far.geometry.dispose();far.material.dispose();geo.dispose();g.dispose();}
        }
      }finally{terrain.dispose();}
      out.push(m);
    }
    return out;
  });
  console.log('summit',JSON.stringify(stats));
  assert.equal(stats.length,2);
  for(const m of stats){
    assert.equal(m.blocked+m.wide+m.crossed+m.missing,0);
    assert(m.sites===12 && m.hits>=3 && m.err<1e-5 && m.contacts===32*m.sites);
    assert(m.moved>50 && m.shading>50 && m.feet>0);
  }
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
