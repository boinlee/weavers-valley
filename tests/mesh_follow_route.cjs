// Replay recorded touch input against freshly built meshes. Supply a
// world id and a file captured with GUIDE_TRACE in mesh_descent.cjs for
// each run. No actor positions from the recording are used after spawn.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const args=process.argv.slice(2),walks=[];
for(let j=0;j<args.length;j+=2){
  const {start,size,frames}=JSON.parse(fs.readFileSync(args[j+1],'utf8'));
  walks.push({id:args[j],name:require('node:path').basename(args[j+1]),start,size,frames});
}
assert(walks.length,'Expected WORLD_ID GUIDE_TRACE.json pairs');
play(walks[0].id,'pass',async({p,errors})=>{
  const results=await p.evaluate(async({walks,save})=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain,SPAN,LENGTH}=await import('./js/terrain.js');
    const {Companion}=await import('./js/companion.js');
    const cells=[],answer=[];
    try{
      for(const stop of t.stops){
        const {info,sky}=await stop.prepare(undefined,'mesh');sky.dispose();
        const terrain=new Terrain(info.landscape,t.vision,info.fps);
        terrain.connectSides(true);
        cells.push({id:stop.id,info,terrain});
      }
      for(const {id,name,start,size,frames} of walks){
        const offset=cells.findIndex(g=>g.id===id),columns=new Map(),n=cells.length;
        if(offset<0)throw Error('Missing world '+id);
        for(const col of [-1,0,1]){
          const slots=new Map();
          for(const row of [-1,0,1]){
            const cell=cells[(n*2+offset+row+t.stride*col)%n];
            slots.set(row,{col,row,cell,group:{position:new V(col*SPAN,0,-row*LENGTH)}});
          }
          columns.set(col,slots);
        }
        const trail=Object.assign(Object.create(t),{columns,slots:columns.get(0),zero:new V(),active:cells[offset],
          photo:{traveler:{shoulder:cells[offset].info.actor?.track[0][0] < -.12 ? -1 : 1}}});
        const c=new Companion(trail,size),pos=new V().fromArray(start),a=new V(),b=new V(),q=new V();
        const m={name,frames:0,blocked:0,contact:0,far:0,peak:0,max:0,behind:0,bank:0,covered:0,over:0,step:0,
          min:10,excess:0,travel:0,first:[],plans:0,ms:0};
        const log=[];
        let joined=false;
        const plan=c.plan;
        c.plan=function(...args){m.plans++;return plan.apply(this,args);};
        const began=performance.now();
        for(const [x,y,z,u,v,w,dt,stop] of frames){
          a.set(x,y,z);b.set(u,v,w);
          const pace=T.MathUtils.clamp(size*1.45,2.35,3.8);
          const speed=T.MathUtils.lerp(pace,5.25,T.MathUtils.smoothstep(pos.distanceTo(b),1.1,4.3));
          const move=c.advance(pos,b,dt,speed,stop,a);
          const slot=trail.slotAt(pos.x,pos.z),g=slot.cell.terrain;
          q.copy(pos).sub(slot.group.position);q.y=g.at(q.x,q.z);
          if(g.collision.occupied(q,c.body))m.blocked++;
          const dx=pos.x-x,dz=pos.z-z,d=Math.hypot(dx,dz),gap=d-c.clearance;
          if(gap<-.002){
            m.contact++;
            if(m.first.length<3)m.first.push([m.frames,x,z,dx,dz,gap]);
          }
          if(d<4.5)joined=true;
          if(joined && d>m.max){m.max=d;m.peak=m.frames;}
          if(joined && d>5)m.far++;
          m.min=Math.min(gap,m.min);m.frames++;
          const step=Math.hypot(move.x,move.z);m.step=Math.max(step,m.step);m.travel+=step;
          m.excess=Math.max(m.excess,step-5.25*dt);
          const yaw=Math.atan2(w-z,u-x)-Math.atan2(.45*size,Math.max(1.5,1.9*size));
          const along=dx*Math.cos(yaw)+dz*Math.sin(yaw),side=dz*Math.cos(yaw)-dx*Math.sin(yaw);
          const lane=cells[offset].terrain.paths.heights.flank(x).descent;
          if(z>4 && lane?.distance(x,z)<.7){
            m.bank++;
            if(along<0)m.behind++;
            if(along>0 && Math.abs(side)<c.body.radius+.36)m.covered++;
            if(along<0 && Math.abs(side)<c.body.radius+.24)m.over++;
          }
          if(save)log.push([pos.x,pos.z,c.goal?.x,c.goal?.z,c.points.length,gap]);
        }
        m.ms=Math.round(performance.now()-began);
        answer.push({m,log});
      }
    }finally{cells.forEach(o=>o.terrain.dispose());}
    return answer;
  },{walks,save:!!process.env.DUMP});
  for(const [i,{m,log}] of results.entries()){
    console.log('replay',JSON.stringify(m));
    if(log.length)fs.writeFileSync(process.env.DUMP+'-'+m.name,JSON.stringify({...walks[i],trail:log}));
  }
  for(const {m} of results){
    assert(m.frames>100 && m.bank>10 && m.excess<.025 && m.max>0);
    assert.equal(m.contact+m.blocked,0);
    assert(m.max<8);
  }
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
