// Load through Studio so older worlds use the same supplemental survey
// as actual walking. Cast against the individual buffer before merging.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {ridgeSurvey,ridgeStone}=await import('./js/ridgeway.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const m={plans:[],types:{},ground:0,side:0,sky:0,error:0,air:0,reverse:0,wall:0,
      open:0,faces:0,invalid:0,changed:0,clones:0,generated:0};
    const ray=new T.Ray(),p=new V(),q=new V(),r=new V();
    for(const stop of t.stops){
      const prepared=await stop.prepare(undefined,'mesh');
      const source=prepared.info.landscape;
      const g=new Terrain(source,t.vision),survey=ridgeSurvey(source);
      const base={id:stop.id,info:prepared.info,terrain:g};
      try{
        const record=survey.faces.map(f=>f && [f.kind,f.count,f.knots.length]);
        m.plans.push([stop.id,record]);
        for(const change of [d=>d.frames.pop(),d=>d.frames.fill(1),d=>d.tracks=0]){
          const d=structuredClone(source);change(d);
          if(ridgeSurvey(d).faces.some(Boolean))throw Error('Profile without frame support');
          m.invalid++;
        }
        const one=extension(base,1,2).create().info.landscape;
        if(one.frames.length || one.survey.length || one.outcrops?.length || one.tracks ||
            JSON.stringify(ridgeSurvey(one))!==JSON.stringify(survey))throw Error('Wrong inheritance');
        for(const [i,plan] of survey.faces.entries()){
          if(!plan)continue;
          for(const change of [a=>a.kind='none',a=>a.knots[1][0]=0,a=>a.knots[2][2]=NaN,
              a=>a.knots[0][3]=1.5,a=>a.count=1,a=>a.relief=Infinity]){
            const d=structuredClone(one);change(d.generated.stoneFaces[i]);
            if(ridgeSurvey(d).faces[i])throw Error('Invalid generated profile');
            m.invalid++;
          }
        }
        const adjacent=new Terrain(one,t.vision);
        try{
          for(const terrain of [g,adjacent])for(const side of terrain.paths.heights.sides){
            const {face,sign}=side;
            if(!face)continue;
            const make=s=>ridgeStone(s,terrain.paths.phase,(x,z)=>terrain.at(x,z),[],new T.Color(0x89735f),source.biome==='snow');
            const {geometry,mark}=make(side);
            const actual=terrain.landmarks.find(o=>o.kind==='ridgeStone' && o.sign===sign);
            if(mark.observed || JSON.stringify(actual.spine)!==JSON.stringify(mark.spine))throw Error('Drift');
            const positions=geometry.attributes.position;
            const alt=structuredClone(face);
            for(const k of alt.knots)k[1]=k[1]>.2?-.47:.67;
            const revised=make({...side,face:alt});
            if(revised.geometry.attributes.position.array.every((v,i)=>positions.array[i]===v))
              throw Error('Geometry ignored relief');
            m.changed++;revised.geometry.dispose();
            if(terrain===adjacent)m.generated++;
            else m.types[face.kind]=(m.types[face.kind]||0)+1;
            const edges=new Map();
            for(let j=0;j<positions.count;j+=3){
              const points=[p,q,r].map((v,k)=>v.fromBufferAttribute(positions,j+k).toArray().join(','));
              const area=q.sub(p).cross(r.sub(p)).lengthSq();
              if(!(area>1e-15))throw Error('Degenerate triangle');
              for(let k=0;k<3;k++){
                const x=points[k],y=points[(k+1)%3],key=x<y?x+' '+y:y+' '+x;
                const a=edges.get(key)||[0,0];a[0]++;a[1]+=x<y?1:-1;edges.set(key,a);
              }
              m.faces++;
            }
            m.open+=[...edges.values()].filter(a=>a[0]!==2 || a[1]!==0).length;
            const tree=new MeshBVH(geometry,{indirect:true});
            const {spine}=mark;
            for(let i=1;i<spine.length;i++)for(const k of [.21,.49,.78]){
              const a=spine[i-1],b=spine[i];
              const x=a.x+(b.x-a.x)*k,z=a.z+(b.z-a.z)*k,y=a.y+(b.y-a.y)*k;
              const floor=terrain.at(x,z);
              ray.origin.set(x,y+2,z);ray.direction.set(0,-1,0);
              const top=tree.raycastFirst(ray,T.FrontSide,0,3);
              if(!top)throw Error('No top surface');
              m.error=Math.max(m.error,Math.abs(top.point.y-y));m.sky++;
              ray.origin.set(x,floor-2,z);ray.direction.y=1;
              const bottom=tree.raycastFirst(ray,T.FrontSide,0,4);
              if(!bottom || bottom.point.y>floor-.03 || top.point.y<=floor)m.air++;
              m.ground++;
              for(const sign of [-1,1]){
                ray.origin.set(x+sign*1.8,floor+(y-floor)*.46,z);
                ray.direction.set(-sign,0,0);
                const hit=tree.raycastFirst(ray,T.DoubleSide,0,1.8);
                if(!hit)m.wall++;
                else if(hit.face.normal.x*sign<=0)m.reverse++;
                m.side++;
              }
            }
            geometry.dispose();
          }
        }finally{adjacent.dispose();}
      }finally{g.dispose();prepared.sky.dispose();}
    }
    return m;
  });
  console.log('profiles',JSON.stringify(m),errors);
  assert(m.types.strip>=4 && m.types.snow===2 && m.types.ledge===2);
  assert(m.error<1e-5 && m.ground===m.sky && m.side===2*m.sky);
  assert(m.invalid>=63 && m.changed===2*m.generated && m.generated>=8);
  assert.equal(m.open+m.air+m.wall+m.reverse,0);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
