// Walkable hill on the *ground mesh*. Compare with the very same seed
// and biome, omitting only the rock profile. Verify both forks, the join
// with the original cross trail and the descent back to the next tile.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,errors})=>{
  const stats=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {lookout}=await import('./js/hoodoos.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const q=new T.Vector3(),groundRay=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0));
    const large={radius:.77,height:2.71,step:.09};
    const m={sites:0,moved:0,delta:0,edge:0,shaped:0,guides:0,exits:0,turns:0,vertical:0,probes:0,wide:0,lost:0,blocked:0,grade:0,
      min:Infinity,max:-Infinity,up:Infinity,end:Infinity,error:0,closed:0,first:[],hills:[]};
    for(const stop of t.stops){
      const {info,sky}=await stop.prepare(undefined,'mesh');sky.dispose();
      if(!['snow','dune'].includes(info.landscape.biome))continue;
      const src=new Terrain(info.landscape,t.vision,info.fps);
      try{
        const base={info,terrain:src,id:stop.id};
        for(const [row,col] of [[1,1],[-1,-1],[0,-3],[0,3],[3,0],[-3,0]]){
          const make=()=>extension(base,row,col).create().info.landscape;
          const d=make(),old=make(),flat=make();
          delete old.generated.hoodoo;
          const profile=flat.generated.hoodoo;
          if(profile.snow)profile.snow[1]=profile.snow[1].map(()=>({rise:0,lit:.5}));
          else profile.stone.knots=profile.stone.knots.map(k=>({...k,rise:1,cut:1}));
          const g=new Terrain(d,t.vision),other=new Terrain(old,t.vision);
          try{
            const {paths,at}=g,h=paths.lookout,a=h.crest;
            if(other.paths.lookout || !h || h.lines.length!==3)throw Error('Invalid branch');
            const b=lookout(profile,d.seed,paths);
            const [west,east,south]=h.lines;
            const end=south.at(-1);
            if(![west,east].every(line=>line.at(-1)===a && line[0].z===paths.cross(line[0].x)) ||
               south[0]!==a || end.x!==paths.trunk(end.z))throw Error('Dangling route');
            const v=g.surface.geometry.attributes.position,u=other.surface.geometry.attributes.position;
            let changed=0;
            for(let i=0;i<v.count;i++){
              const x=v.getX(i),z=v.getZ(i),delta=Math.abs(u.getY(i)-v.getY(i));
              if(z<2.5 || z>11.5 || Math.abs(x)>10)m.edge=Math.max(m.edge,delta);
              if(Math.abs(h.height(x,z)-b.height(x,z))>.002)changed++;
              if(delta>.01)m.moved++;
              m.delta=Math.max(m.delta,delta);
            }
            if(changed>100)m.shaped++;
            const floor=new MeshBVH(g.surface.geometry,{indirect:true});
            const top=at(a.x,a.z);
            m.sites++;
            m.hills.push([d.biome,row,col,...[a.x,a.z,top,top-other.at(a.x,a.z),top-at(end.x,end.z)].map(v=>+v.toFixed(2))]);
            m.min=Math.min(m.min,top);m.max=Math.max(m.max,top);
            m.up=Math.min(m.up,top-other.at(a.x,a.z));
            m.end=Math.min(m.end,top-at(end.x,end.z));
            if(h.guide(a.x,a.z,0,1))throw Error('Route continues past summit');
            // Check each way down independently. At the shared crest a
            // tiny change in heading must not flip between the two forks.
            for(const [key,dx,dz,line] of [['서쪽',-1,0,west],['동쪽',1,0,east],['남쪽',0,1,south]]){
              const hint=h.exit(a.x,a.z,dx,dz);
              if(!hint?.branch || hint.label!==key+' 내리막' || hint.step!==-1 ||
                hint.distance!==hint.line.at(-1).arc)throw Error('Wrong descent '+key);
              const b=line===south?line.at(-1):line[0],p=hint.line[hint.end];
              if(Math.hypot(b.x-p.x,b.z-p.z)>1e-5)throw Error('Wrong lower junction');
              m.exits++;
            }
            let prev;
            const changes=[];
            for(let i=0;i<=720;i++){
              const angle=i*Math.PI/360;
              const hint=h.exit(a.x,a.z,Math.cos(angle),Math.sin(angle),prev);
              if(hint.label!==prev?.label)changes.push(hint.label);
              if(prev && prev.line!==hint.line){
                const back=h.exit(a.x,a.z,Math.cos(angle-.017),Math.sin(angle-.017),hint);
                if(back.line!==hint.line)throw Error('Direction flicker');
              }
              prev=hint;m.turns++;
            }
            if(changes.length!==4 || changes[0]!==changes.at(-1))throw Error('Wrong branches '+changes);
            for(const line of h.lines){
              // Reverse the direction in the middle of the same trail.
              // The two remaining 3D lengths must add up to the whole line.
              const a=line[1],b=line[2],x=(a.x+b.x)/2,z=(a.z+b.z)/2;
              const sign=line===south?-1:1,dx=sign*(b.x-a.x),dz=sign*(b.z-a.z);
              const up=h.guide(x,z,dx,dz),down=h.guide(x,z,-dx,-dz,up);
              const across=h.guide(x,z,dz,-dx,up);
              if(!up || up.line!==down?.line || up.step!==1 || down.step!==-1 ||
                 up.destination!=='버섯바위 전망대' || across?.step!==1 ||
                 down.destination!==(line===south?'남쪽 고갯길':'버섯바위 입구'))throw Error('Direction lost');
              const total=up.line.at(-1).arc;
              const flatDistance=line.slice(1).reduce((n,p,i)=>n+Math.hypot(p.x-line[i].x,p.z-line[i].z),0);
              if(Math.abs(up.distance+down.distance-total)>.0001 || total<=flatDistance)throw Error('Incorrect remaining distance');
              m.vertical=Math.max(m.vertical,total-flatDistance);m.guides+=2;
              for(let k=1;k<line.length;k++){
                const from=line[k-1],to=line[k],dx=to.x-from.x,dz=to.z-from.z,l=Math.hypot(dx,dz),n=Math.ceil(l/.06);
                for(const off of [-.25,0,.25]){
                  let prev;
                  for(let j=0;j<=n;j++){
                    const x=from.x+dx*j/n-off*dz/l,z=from.z+dz*j/n+off*dx/l,y=at(x,z);
                    if(!off && h.distance(x,z)>.00001)m.closed++;
                    if(j)m.grade=Math.max(m.grade,Math.abs(y-prev)*n/l);
                    prev=y;
                    groundRay.origin.set(x,10,z);
                    const hit=floor.raycastFirst(groundRay,T.DoubleSide,0,20);
                    m.probes++;
                    if(!hit || !Number.isFinite(y))m.lost++;
                    else m.error=Math.max(m.error,Math.abs(y-hit.point.y));
                    if(g.collision.occupied(q.set(x,y,z),walkerShape))m.blocked++;
                    if(!off && g.collision.occupied(q,large)){
                      m.wide++;
                      if(m.first.length<5)m.first.push([d.biome,row,col,x,z]);
                    }
                  }
                }
              }
            }
          }finally{g.dispose();other.dispose();}
        }
      }finally{src.dispose();}
    }
    return m;
  });
  console.log(JSON.stringify(stats),errors);
  assert.equal(stats.sites,12);
  assert.equal(stats.shaped,12);assert.equal(stats.guides,72);assert.equal(stats.exits,36);
  assert.equal(stats.blocked+stats.wide+stats.closed+stats.lost,0);
  assert(stats.edge<.0001 && stats.up>.65 && stats.end>.45 && stats.error<.0001 && stats.grade<.75);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
