// Confirm the new silhouettes are generated, closed on both sides and
// occupy the same space in the distant view, near view and collision BVH.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {distantStructures}=await import('./js/structures.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const q=new T.Vector3(),ray=new T.Ray(),tri=new T.Triangle();
    const large={radius:.77,height:2.71,step:.09};
    const m={sites:0,rocks:0,faces:0,edges:0,far:0,views:0,failed:0,contacts:0,rangeError:0,
      samples:0,blocked:0,wide:0,grade:0,first:[],source:[],repeat:0,changed:0};
    function inspect(g,d){
      const path=g.paths.hoodoo;
      if(!path || g.hoodoos.length!==2 || g.hoodoos.some(a=>a.observed || a.ice!==(d.biome==='snow')))
        throw Error('Missing or mislabelled rocks');
      const {source,ranges}=g.structures,r=ranges.find(a=>a.kind==='formation');
      const far=distantStructures(g,0,0,{},0);
      const start=ranges.slice(0,ranges.indexOf(r)).reduce((a,b)=>a+b.count,0);
      for(const key of ['position','color']){
        const a=far.geometry.attributes[key].array,b=source.attributes[key].array;
        for(let i=0;i<r.count*3;i++)if(a[start*3+i]!==b[r.start*3+i] || !Number.isFinite(b[r.start*3+i]))
          throw Error('Missing or changed '+key);
      }
      m.far+=r.count;
      far.geometry.dispose();far.material.dispose();
      const geom=new T.BufferGeometry(),arr=source.attributes.position.array.slice(3*r.start,3*(r.start+r.count));
      const pos=new T.BufferAttribute(arr,3);
      geom.setAttribute('position',pos);
      const edges=new Map(),bvh=new MeshBVH(geom,{indirect:true});
      for(let i=0;i<r.count;i+=3){
        const pts=[tri.a,tri.b,tri.c].map((v,j)=>v.fromBufferAttribute(pos,i+j).toArray().join(','));
        if(!(tri.getArea()>1e-8))throw Error('Collapsed triangle');
        m.faces++;
        for(let j=0;j<3;j++){
          const a=pts[j],b=pts[(j+1)%3],id=a<b?a+' '+b:b+' '+a;
          const e=edges.get(id)||{n:0,dir:0};
          e.n++;e.dir+=a<b?1:-1;edges.set(id,e);
        }
      }
      m.edges+=edges.size;
      for(const e of edges.values())if(e.n!==2 || e.dir)throw Error('Open or reversed edge');
      for(const c of g.hoodoos){
        m.rocks++;
        for(let i=0;i<16;i++){
          const angle=i*Math.PI/8,dx=Math.cos(angle),dz=Math.sin(angle);
          for(let j=0;j<30;j++){
            const dist=1.55-j*.05,x=c.x+dist*dx,z=c.z+dist*dz;
            if(g.collision.resolve(q.set(x,g.at(x,z),z),walkerShape)){m.contacts++;break;}
          }
          const hits=[];
          for(const y of [.25,.61,.85]){
            ray.origin.set(c.x+1.86*dx,c.y+c.height*y,c.z+1.86*dz);
            ray.direction.set(-dx,0,-dz);
            const eye=bvh.raycastFirst(ray,T.FrontSide,0,1.86);
            const body=g.collision.blocked(ray.origin,ray.at(1.86,q));
            m.views++;
            if(!eye || !body)m.failed++;
            else m.rangeError=Math.max(m.rangeError,Math.abs(body.distance-eye.distance));
            hits.push(eye?.distance);
          }
          if(!(hits[1]>hits[2]+.12))throw Error('Missing undercut '+hits);
        }
      }
      for(const [a,b] of path.lines){
        const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),n=Math.ceil(len/.065);
        for(const offset of [-.25,0,.25]){
          let last;
          for(let i=0;i<=n;i++){
            const x=a.x+dx*i/n-offset*dz/len,z=a.z+dz*i/n+offset*dx/len,y=g.at(x,z);
            if(i)m.grade=Math.max(m.grade,Math.abs(last-y)*n/len);
            last=y;
            m.samples++;
            if(!Number.isFinite(y) || g.collision.occupied(q.set(x,y,z),walkerShape)){
              if(m.first.length<4)m.first.push([d.biome,d.generated.row,d.generated.col,x,z]);
              m.blocked++;
            }
            if(!offset && g.collision.occupied(q,large))m.wide++;
          }
        }
      }
      geom.dispose();
      return arr;
    }
    for(const stop of t.stops){
      const {info,sky}=await stop.prepare(undefined,'mesh');
      sky.dispose();
      const src=info.landscape;
      if(!['dune','snow'].includes(src.biome))continue;
      const terrain=new Terrain(src,t.vision,info.fps);
      try{
        const base={id:stop.id,info,terrain};
        const stale={...base,info:{...info,landscape:{...src,frames:[]}}};
        if(extension(stale,1,1).create().info.landscape.generated.hoodoo)throw Error('Unverified evidence');
        m.source.push([src.biome,src.frames]);
        for(const [row,col] of [[1,1],[-1,-1],[0,3],[3,0],[-3,0],[0,-3]]){
          const make=()=>extension(base,row,col).create().info.landscape;
          const d=make(),g=new Terrain(d,t.vision);
          try{
            if(d.frames.length || d.tracks || d.survey.length)throw Error('Duplicated survey');
            const arr=inspect(g,d);
            m.sites++;
            if(row===1){
              const {hoodoos}=await import('./js/hoodoos.js');
              for(const vary of [false,true]){
                const data=make(),profile=data.generated.hoodoo,parts=[];
                if(vary){
                  if(profile.snow)profile.snow=profile.snow.map(s=>s.map(()=>({rise:0,lit:.5})));
                  else profile.stone={...profile.stone,knots:profile.stone.knots.map(k=>({...k,rise:1,cut:1}))};
                }
                hoodoos(data,g.at,parts,[]);
                let j=0;
                for(const part of parts){
                  for(const v of part.attributes.position.array){
                    if(v!==arr[j++]){
                      if(!vary)throw Error('Shape changed on return');
                      m.changed++;
                    }
                  }
                  part.dispose();
                }
                if(!vary)m.repeat+=j;
              }
            }
          }finally{g.dispose();}
        }
      }finally{terrain.dispose();}
    }
    return m;
  });
  console.log(JSON.stringify(m),errors);
  assert.equal(m.sites,12);assert.equal(m.rocks,24);
  assert.equal(m.faces,720*m.rocks);assert.equal(m.edges,1.5*m.faces);
  assert.equal(m.far,3*m.faces);assert.equal(m.repeat,2*4320*3);assert(m.changed>1000);
  assert.equal(m.contacts,m.rocks*16);assert.equal(m.views,m.rocks*48);
  assert.equal(m.failed+m.wide+m.blocked,0);
  assert(m.grade<.85 && m.rangeError<1e-5);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
