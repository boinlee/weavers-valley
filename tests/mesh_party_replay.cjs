// Feed actual goal, position and time sequences into the live companion
// controller on the same generated neighbours, including both seams.
const {play}=require('./mesh_play.cjs');
const fs=require('node:fs'),assert=require('node:assert/strict');
const args=process.argv.slice(2),walks=[];
for(let i=0;i<args.length;i+=2){
  const {size,frames,start,rig}=JSON.parse(fs.readFileSync(args[i+1]));
  walks.push({id:args[i],name:require('node:path').basename(args[i+1]),size,frames,start,rig});
}
assert(walks.length);
play(walks[0].id,'pass',async({p,errors})=>{
  const results=await p.evaluate(async({walks,save})=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain,SPAN,LENGTH}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {Companion}=await import('./js/companion.js');
    const out=[];
    for(const id of new Set(walks.map(r=>r.id))){
      const stop=t.stops.find(o=>o.id===id);
      const {sky,info}=await stop.prepare(undefined,'mesh');sky.dispose();
      const base={info,id,terrain:new Terrain(info.landscape,t.vision,info.fps)};
      const columns=new Map();
      try{
        for(const col of [0,1]){
          const slots=new Map();columns.set(col,slots);
          for(const row of [0,1,2]){
            const cell=col||row?extension(base,row,col).create():base;
            cell.terrain??=new Terrain(cell.info.landscape,t.vision);
            cell.terrain.connectSides(true);
            slots.set(row,{row,col,cell,group:{position:new V(col*SPAN,0,-row*LENGTH)}});
          }
        }
        const trail=Object.assign(Object.create(t),{columns,slots:columns.get(0),zero:new V(),active:base,
          photo:{traveler:{shoulder:info.actor.track[0][0]<-.12?-1:1}}});
        for(const {size,frames,start,name,rig} of walks.filter(w=>w.id===id)){
          const c=new Companion(trail,size),pos=new V().fromArray(start),a=new V(),b=new V(),q=new V();
          // Use the recorded dimensions even when a different actor is now loaded.
          if(rig){
            c.sweep=new T.Sphere(new V(),rig.sweep);
            c.sweepHeight=rig.height;c.headRoom=rig.room;
          }
          const m={name,frames:0,caught:0,blocked:0,contacts:0,far:0,peak:0,hill:0,pass:0,
            near:0,rock:10,min:20,whole:0,travel:0,excess:0,separation:10,err:[],plans:0,ms:0};
          const plan=c.plan,log=[];
          c.plan=function(...args){m.plans++;return plan.apply(this,args);};
          const begin=performance.now();
          let joined=false;
          for(const [x,y,z,u,v,w,dt,stop] of frames){
            a.set(x,y,z);b.set(u,v,w);
            const pace=T.MathUtils.clamp(1.45*size,2.35,3.8);
            const speed=T.MathUtils.lerp(pace,5.25,T.MathUtils.smoothstep(pos.distanceTo(b),1.1,4.3));
            const move=c.advance(pos,b,dt,speed,stop,a);
            const slot=trail.slotAt(pos.x,pos.z),g=slot.cell.terrain;
            const d=Math.hypot(pos.x-x,pos.z-z),gap=d-c.clearance;
            const l=Math.hypot(move.x,move.z);
            m.excess=Math.max(m.excess,l-dt*5.25);
            if(d<4.5)joined=true;
            if(joined)m.whole=Math.max(m.whole,d);
            if(g.hoodoos || trail.slotAt(x,z)?.cell.terrain.hoodoos){
              m.caught++;
              if(d>m.peak){m.where=[m.frames,x,z,pos.x,pos.z];m.peak=d;}
              if(d>5.5)m.far++;
              m.travel+=l;
            }
            q.copy(pos).sub(slot.group.position);q.y=g.at(q.x,q.z);
            if(g.hoodoos){
              if(q.z>3)m.hill++;
              const rock=g.paths.lookout.rock,side=Math.hypot(q.x-rock.x,q.z-rock.z)-rock.r;
              if(side<m.rock){m.rock=side;m.bank=[rock.x,rock.z,rock.r,rock.height,q.x,q.z,m.frames];}
              const neck=(g.hoodoos[0].z+g.hoodoos[1].z)/2;
              if(Math.abs(q.x-g.paths.hoodoo.left)<1.2 && Math.abs(q.z-neck)<1)m.pass++;
              const hit=g.collision.bvh.closestPointToPoint(q.clone().setY(q.y+size*.55),{},0,2);
              if(hit){
                m.separation=Math.min(m.separation,hit.distance);
                if(hit.distance<c.body.radius+.18)m.near++;
              }
            }
            const collision=g.collision.occupied(q,c.body);
            if(collision)m.blocked++;
            if(gap<-.002)m.contacts++;
            if((collision || gap<-.002) && m.err.length<4)m.err.push([m.frames,x,z,pos.x,pos.z,gap]);
            m.min=Math.min(m.min,gap);m.frames++;
            if(save)log.push([pos.x,pos.z,c.goal?.x,c.goal?.z,c.points.length,c.clearance]);
          }
          m.ms=Math.round(performance.now()-begin);out.push({m,log});
        }
      }finally{for(const rows of columns.values())for(const {cell} of rows.values())cell.terrain.dispose();}
    }
    return out;
  },{walks,save:!!process.env.DUMP});
  for(const {m,log} of results){
    console.log('replay',JSON.stringify(m));
    if(log.length)fs.writeFileSync(process.env.DUMP+'-'+m.name,JSON.stringify({...walks.find(w=>w.name===m.name),trail:log}));
  }
  for(const {m} of results){
    assert(m.caught>100 && m.hill>20 && m.excess<.025);
    assert.equal(m.blocked+m.contacts,0);assert(m.peak<3.5 && m.pass>0);
  }
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
