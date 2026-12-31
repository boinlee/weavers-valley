// Survey the two approaches and the return path behind each sign.
// The actor probes include the largest companion allowed by the guide.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  const stats=await p.evaluate(async baseline=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain,HALF,SPAN,joinGround}=await import('./js/terrain.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const {extension}=await import('./js/extension.js');
    const {saddlePath}=await import('./js/highlands.js');
    const {ridgeBands,ridgeTurn}=await import('./js/ridgeway.js');
    const gset=[],m={places:0,tests:0,blocked:0,animal:0,straight:0,samples:0,error:0,
      seam:0,grade:0,extensions:0,extra:0,copied:0,turns:0,run:0,wrong:0,generated:0,marks:0,trace:[],rays:0,faces:0,edges:0,closed:0,stale:0,changes:0,branch:0,first:[]};
    try{
      const at=new V(),ray=new T.Ray(new V(),new V(0,-1,0)),body={radius:.77,height:2.71,step:.09};
      for(const {id} of t.stops){
        const d=(await (await fetch('/api/worlds/'+id+'/world.json')).json()).landscape;
        const g=new Terrain(d,t.vision);
        g.connectSides(true);gset.push(g);m.places++;
        const bv=new MeshBVH(g.surface.geometry,{indirect:true});
        const probe=(x,z,center)=>{
          const y=g.at(x,z);at.set(x,y,z);
          m.tests++;
          if(g.collision.occupied(at,walkerShape)){
            m.blocked++;if(m.first.length<3)m.first.push([id,x,z]);
          }
          if(center){
            m.straight++;
            if(g.collision.occupied(at,body))m.animal++;
            ray.origin.set(x,y+1,z);
            const face=bv.raycastFirst(ray,T.FrontSide,0,2);
            if(!face)throw Error('Missing slope at '+[id,x,z]);
            m.samples++;m.error=Math.max(m.error,Math.abs(face.point.y-y));
          }
          return y;
        };
        const bands=ridgeBands(d);
        if(bands){
          for(const change of [r=>r.frames.pop(),r=>r.frames.fill(0),r=>r.tracks=0,
              r=>r.survey.forEach(q=>q[6]=0),r=>r.survey.forEach(q=>q[1]=-4),
              r=>r.survey.forEach(q=>q[2]=NaN),r=>r.survey.forEach(q=>q[3]=556),
              r=>r.survey=Array(80).fill(r.survey[0])]){
            const copy=structuredClone(d);change(copy);
            if(ridgeBands(copy))throw Error('Bad evidence admitted');
            m.stale++;
          }
          const gen={generated:{ridgeBands:bands}};
          if(ridgeBands(gen)!==bands)throw Error('Lost aggregate');
          for(const change of [r=>r.bands.pop(),r=>r.bands[1].color[0]=256,
              r=>r.bands[0].n=-2,r=>r.range+=.1,r=>r.bands[2].y=NaN,r=>r.count++]){
            const broken=structuredClone(gen);change(broken.generated.ridgeBands);
            if(ridgeBands(broken))throw Error('Malformed inherited bands');
            m.generated++;
          }
          const copy=structuredClone(d);
          for(const q of copy.survey)if(q[6]===1 && q[1]<-18)q[2]*=.48;
          if(JSON.stringify(bands)===JSON.stringify(ridgeBands(copy)))throw Error('Ignored height evidence');
          m.changes++;
        }
        m.trace.push([id,bands?.count??0,bands?.range??0]);
        // Check derived terrain separately, including older sources
        // with too few cells. Don't transfer original landmarks or hits.
        if(!baseline){
          const base={id,info:{landscape:d,title:id},terrain:g};
          const added=extension(base,1,2).create().info.landscape;
          const repeated=extension(base,1,2).create().info.landscape;
          if(added.survey.length || added.frames.length || added.tracks || added.posts.length ||
             JSON.stringify(ridgeBands(added))!==JSON.stringify(bands))m.copied++;
          const other=new Terrain(added,t.vision);
          try{
            other.connectSides(true);
            if(added.seed!==repeated.seed || other.landmarks.some(o=>o.observed))throw Error('Bad extension');
            for(const side of other.paths.heights.sides){
              if(JSON.stringify(side.ridgeway.profile)!==JSON.stringify(bands))throw Error('Lost bands');
              for(let j=0;j<=200;j++){
                const u=19.75+j*9.25/200,x=u*side.sign,z=side.ridgeway.back(u);
                if(other.collision.occupied(at.set(x,other.at(x,z),z),body))throw Error('Generated side path blocked '+[id,x,z]);
                m.extra++;
              }
            }
            m.extensions++;
          }finally{other.dispose();}

        }
        const source=g.structures.source.attributes.position;
        for(const range of g.structures.ranges.filter(item=>item.kind==='ridgeStone')){
          const edges=new Map(),a=new V(),b=new V(),c=new V();
          for(let j=range.start;j<range.start+range.count;j+=3){
            const pts=[a,b,c].map((v,k)=>v.fromBufferAttribute(source,j+k).toArray().join(','));
            if(b.sub(a).cross(c.sub(a)).lengthSq()<1e-15)throw Error('Collapsed face');
            for(let k=0;k<3;k++){
              const u=pts[k],v=pts[(k+1)%3],key=u<v?u+' '+v:v+' '+u;
              const pair=edges.get(key)||[0,0];pair[0]++;pair[1]+=u<v?1:-1;edges.set(key,pair);
            }
            m.faces++;
          }
          if([...edges.values()].some(([n,s])=>n!==2||s!==0))throw Error('Open or inverted edge');
          m.edges+=edges.size;m.closed++;
        }
        for(const mark of g.landmarks.filter(o=>o.kind==='ridgeStone')){
          if(mark.observed || mark.count!==(bands?.count??0))throw Error('Wrong attribution');
          m.marks++;
          for(const start of [24.34,24.68,25.02,28.47,28.72,28.98]){
            for(let j=0;j<=30;j++){
              const x=mark.sign*start,z=-5.25+.21*j,dir=Math.sign(mark.x-x);
              const bend=ridgeTurn(g,x,z,dir,saddlePath);
              if(!bend || ridgeTurn(g,x,z,-dir,saddlePath))throw Error('Wrong detour');
              m.turns++;
              const n=Math.ceil(bend.distance/.057);
              for(let k=0;k<=n;k++){
                const u=x+(bend.x-x)*k/n,v=z+(bend.z-z)*k/n;
                if(g.collision.occupied(at.set(u,g.at(u,v),v),walkerShape))m.wrong++;
                m.run++;
              }
            }
          }
          for(let j=0;j<24;j++){
            const u=Math.sin(j*Math.PI/12),v=Math.cos(j*Math.PI/12);
            const a=new V(mark.x+u*2.5,mark.y+mark.height*.43,mark.z+v*2.5);
            const b=new V(mark.x,a.y,mark.z);
            const hit=g.collision.blocked(a,b);
            if(!hit || hit.distance>2.15)throw Error('Missing face at '+[id,j,mark.sign]);
            m.rays++;
          }
        }
        for(const side of g.paths.heights.sides){
          const {sign}=side;
          // Also count the original, untuned straight-line approach
          // used to establish the baseline.
          for(const shift of [-.34,0,.34]){
            for(let i=0;i<=169;i++){
              const x=sign*(19.75+9.25*i/169),z=-6.5+shift;
              if(g.collision.occupied(at.set(x,g.at(x,z),z),walkerShape))m.branch++;
            }
          }
          for(const offset of [-.34,0,.34]){
            const step=(a,b,along)=>{
              let prev;
              const n=Math.ceil((b-a)/.055);
              for(let i=0;i<=n;i++){
                const s=a+(b-a)*i/n;
                const x=sign*(along?s:24.68+offset),z=along?(side.ridgeway?.back(s)??-6.5)+offset:s;
                const y=probe(x,z,!offset);
                if(i)m.grade=Math.max(m.grade,Math.abs(y-prev)*n/(b-a));
                prev=y;
              }
            };
            step(19.75,SPAN/2,true);step(-HALF,HALF,false);
          }
        }
      }
      for(const a of gset)for(const b of gset){
        joinGround(a,b);
        for(let i=-48;i<=48;i++){
          const z=i/4;
          m.seam=Math.max(m.seam,Math.abs(a.at(SPAN/2,z)-b.at(-SPAN/2,z)));
        }
        for(let i=-116;i<=116;i++){
          const x=i/4;
          m.seam=Math.max(m.seam,Math.abs(a.at(x,-HALF)-b.at(x,HALF)));
        }
      }
    }finally{for(const g of gset)g.dispose();}
    return m;
  },!!process.env.BEFORE);
  console.log('stones',JSON.stringify(stats),errors);
  assert.equal(stats.places,5);assert.deepEqual(errors,[]);
  if(process.env.BEFORE){
    assert.equal(stats.marks,0);
    assert(stats.samples===6080 && stats.tests===18240);
    return;
  }
  assert.equal(stats.blocked+stats.animal,0);
  assert(stats.extensions===5 && stats.extra===2010 && !stats.copied);
  assert(stats.turns===1860 && stats.wrong===0 && stats.generated>=18);
  assert(stats.closed===10 && stats.marks===10 && stats.rays===240);
  assert(stats.changes>=3 && stats.stale>=24 && stats.branch===0);
  assert(stats.error<1e-5 && stats.grade<.78 && stats.seam<1e-5);
},async p=>{
  if(process.env.BEFORE)for(const file of ['terrain','highlands','walkmap','companion','main','landscape','extension']){
    await p.route('**/js/'+file+'.js*',r=>r.fulfill({path:process.env.BEFORE+'/'+file+'.js',contentType:'application/javascript'}));
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
