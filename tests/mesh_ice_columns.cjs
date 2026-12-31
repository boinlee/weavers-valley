// Test more than the first generated site. The mesh submitted to the
// renderer, the collision triangles and the distant view must agree.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {THREE:T,S}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {distantStructures}=await import('./js/structures.js');
    const {iceRelief,iceColumns,iceShelf}=await import('./js/icepass.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const V=T.Vector3,v=new V(),q=new V(),ray=new T.Ray();
    const source=t.base.info.landscape;
    const profile=iceRelief(source);
    if(!profile || profile.flat().length!==source.ridge.angles.length)throw Error('Incomplete ridge profile');
    const stale={...source,winter:{...source.winter,frames:source.winter.frames.slice().reverse()}};
    const empty={...source,winter:{...source.winter,light:'A'.repeat(source.winter.light.length)}};
    if(iceRelief(stale) || iceRelief(empty) || iceRelief({...source,winter:null}))throw Error('Stale evidence used');
    const bank=source.winter.bank;
    for(const bad of [null,bank.slice(0,10),bank.slice().reverse(),bank.map(([x,y])=>[x+.00001,y]),
      bank.map(([x,y],j)=>[j===0?NaN:x,y]),bank.map(([x])=>[x,.8])]){
      const changed={...source,winter:{...source.winter,bank:bad}};
      if(iceShelf(changed,iceRelief(changed),source.seed))throw Error('Unpaired bearings accepted');
    }
    const stats={sites:[],seam:0,peakMin:Infinity,peakMax:-Infinity,changedGround:0,groundDelta:0,restored:0,far:0,reused:0,changed:0,colour:0,areas:0,columns:0,faces:0,edges:0,unpaired:0,probes:0,blocked:0,lost:0,
      touches:0,views:0,miss:0,rangeError:0,grade:0,first:[],noColour:0};
    for(const [row,col] of [[0,2],[0,-1],[-1,1],[1,0],[1,-3],[-2,3],[3,2],[-3,-1]]){
      const info=extension(t.base,row,col).create().info;
      const g=new Terrain(info.landscape,t.vision);
      try{
        if(!g.paths.ice || g.iceColumns?.length!==3 || g.iceColumns.some(m=>m.observed))throw Error('Invalid formation');
        stats.areas++;
        const {climb,crest,left,right}=g.paths.ice;
        const shelf=info.landscape.generated.iceShelf;
        if(!shelf || !climb || climb[1]!==crest || ![left,right].includes(climb[0].x) ||
           climb.at(-1).x!==g.paths.trunk(climb.at(-1).z))throw Error('Disconnected climb');
        const rise=g.at(crest.x,crest.z)-g.at(climb.at(-1).x,climb.at(-1).z);
        stats.peakMin=Math.min(stats.peakMin,rise);stats.peakMax=Math.max(stats.peakMax,rise);
        stats.sites.push([row,col,climb[0].x===left?'left':'right',+rise.toFixed(3)]);
        if(stats.areas===1){
          stats.profile=shelf.sectors.map(s=>[s.count,s.angle*180/Math.PI]);
          stats.pairs=shelf.pairs;
          // Hold the seed, all six light samples per direction, and the
          // entire skyline fixed. Drop only the second contour.
          const base={...t.base,info:{...t.base.info,landscape:{...source,winter:{...source.winter,bank:[]}}}};
          const less=extension(base,row,col).create().info.landscape;
          if(less.generated.iceShelf || !less.generated.iceRelief)throw Error('Fallback lost its source');
          const other=new Terrain(less,t.vision);
          try{
            if(other.paths.ice.climb)throw Error('Shelf without evidence');
            stats.moved=g.iceColumns.filter((c,i)=>Math.hypot(c.x-other.iceColumns[i].x,c.z-other.iceColumns[i].z)>.01).length;
            const a=g.surface.geometry.attributes.position,b=other.surface.geometry.attributes.position;
            for(let j=0;j<a.count;j++){
              const d=Math.abs(a.getY(j)-b.getY(j));
              if(d>1e-5)stats.changedGround++;
              stats.groundDelta=Math.max(stats.groundDelta,d);
              if(Math.abs(a.getZ(j))>=11.75 || Math.abs(a.getX(j))>28)stats.seam=Math.max(stats.seam,d);
            }
          }finally{other.dispose();}
        }
        const again=extension(t.base,row,col).create().info.landscape;
        if(JSON.stringify(shelf)!==JSON.stringify(again.generated.iceShelf))throw Error('Shelf moved on revisit');
        stats.restored++;
        for(let j=0;j<=232;j++){
          const x=-29+j/4;
          stats.seam=Math.max(stats.seam,Math.abs(g.at(x,-12)-t.base.terrain.at(x,12)));
        }
        const src=g.structures.source,range=g.structures.ranges.find(r=>r.kind==='formation');
        const pos=src.attributes.position,colours=src.attributes.color;
        // Each displayed vertex must keep its position and colour on approach.
        const far=distantStructures(g,0,0,{},0);
        const offset=g.structures.ranges.slice(0,g.structures.ranges.indexOf(range)).reduce((a,r)=>a+r.count,0);
        for(const name of ['position','color']){
          const a=far.geometry.attributes[name].array,b=src.attributes[name].array;
          for(let i=0;i<3*range.count;i++)if(a[3*offset+i]!==b[3*range.start+i])throw Error('Distant '+name+' mismatch');
        }
        stats.far+=range.count;
        far.geometry.dispose();far.material.dispose();
        if(stats.areas===1){
          for(const useProfile of [true,false]){
            const fresh=extension(t.base,row,col).create().info.landscape,parts=[];
            if(!useProfile)delete fresh.generated.iceRelief;
            iceColumns(fresh,g.at,[],parts,[]);
            let at=range.start;
            for(const part of parts){
              const a=part.attributes.position,b=part.attributes.color;
              for(let i=0;i<a.count;i++,at++){
                const moved=a.getY(i)!==pos.getY(at);
                const recoloured=b.getY(i)!==colours.getY(at);
                if(useProfile){
                  if(moved||recoloured)throw Error('Changed on revisit');
                  stats.reused++;
                }else{
                  if(moved)stats.changed++;
                  if(recoloured)stats.colour++;
                }
              }
              part.dispose();
            }
          }
        }
        const edges=new Map(),geom=new T.BufferGeometry();
        geom.setAttribute('position',new T.BufferAttribute(pos.array.slice(3*range.start,3*(range.start+range.count)),3));
        const walls=new MeshBVH(geom,{indirect:true});
        for(let a=range.start;a<range.start+range.count;a+=3){
          const pts=[0,1,2].map(i=>v.fromBufferAttribute(pos,a+i).toArray().join(','));
          if(!Number.isFinite(colours.getX(a))||colours.getY(a)<=0)stats.noColour++;
          stats.faces++;
          for(let i=0;i<3;i++){
            const u=pts[i],w=pts[(i+1)%3],key=u<w?u+' '+w:w+' '+u;
            const record=edges.get(key)||{n:0,dir:0};
            record.n++;record.dir+=u<w?1:-1;edges.set(key,record);
          }
        }
        stats.edges+=edges.size;
        for(const {n,dir} of edges.values())if(n!==2||dir)stats.unpaired++;
        for(const c of g.iceColumns){
          stats.columns++;
          for(let i=0;i<12;i++){
            const angle=Math.PI*i/6,dx=Math.cos(angle),dz=Math.sin(angle);
            let hit=false;
            for(let j=0;j<29;j++){
              const r=1.37-.045*j,x=c.x+r*dx,z=c.z+r*dz;
              if(g.collision.resolve(q.set(x,g.at(x,z),z),walkerShape)){hit=true;break;}
            }
            if(hit)stats.touches++;
            for(const k of [.21,.55,.75]){
              ray.origin.set(c.x+1.35*dx,c.y+c.height*k,c.z+1.35*dz);
              ray.direction.set(-dx,0,-dz);
              const eye=walls.raycastFirst(ray,T.FrontSide,0,1.35);
              const body=g.collision.blocked(ray.origin,ray.at(1.35,q));
              stats.views++;
              if(!eye||!body)stats.miss++;
              else stats.rangeError=Math.max(stats.rangeError,Math.abs(body.distance-eye.distance));
            }
          }
        }
        for(const line of g.paths.ice.lines)for(let k=1;k<line.length;k++){
          const a=line[k-1],b=line[k],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
          const n=Math.ceil(len/.075);
          for(const offset of [-.22,0,.22]){
            let last;
            for(let i=0;i<=n;i++){
              const x=a.x+dx*i/n-offset*dz/len,z=a.z+dz*i/n+offset*dx/len,y=g.at(x,z);
              stats.probes++;
              if(!Number.isFinite(y))stats.lost++;
              if(i)stats.grade=Math.max(stats.grade,Math.abs(y-last)*n/len);
              last=y;
              if(g.collision.occupied(q.set(x,y,z),walkerShape)){
                stats.blocked++;if(stats.first.length<6)stats.first.push([row,col,x,z]);
              }
            }
          }
        }
        geom.dispose();
      }finally{g.dispose();}
    }
    return stats;
  });
  console.log(m,errors);
  assert.equal(m.moved,3);
  assert.equal(m.restored,m.areas);
  assert.equal(new Set(m.sites.map(s=>s[2])).size,2);
  assert(m.changedGround>100 && m.groundDelta>.4 && m.seam<1e-6 && m.peakMin>.4);
  assert(m.far===m.faces*3 && m.reused===m.far/m.areas && m.changed>0 && m.colour>0);
  assert.equal(m.areas,8);assert.equal(m.columns,24);
  assert.equal(m.touches,m.columns*12);assert.equal(m.views,m.columns*36);
  assert.equal(m.miss+m.noColour+m.lost+m.unpaired+m.blocked,0);
  assert(m.rangeError<1e-5 && m.grade<.85);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
