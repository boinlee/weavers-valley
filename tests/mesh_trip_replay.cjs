// Replay complete touch trips recorded by GUIDE_TRACE in mesh_notch.
// Vary the line on the two approaches without moving the rock meshes.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const logs=process.argv.slice(2).map(file=>JSON.parse(require('node:fs').readFileSync(file,'utf8')));
assert(logs.length);
play('ef6178930ef9','pass',async({p,errors})=>{
  const report=await p.evaluate(async logs=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Companion}=await import('./js/companion.js');
    const {Terrain,SPAN,HALF}=await import('./js/terrain.js');
    const {smoothstep,clamp,lerp}=T.MathUtils;
    const grounds=new Map(),columns=new Map();
    for(const col of [-1,0,1]){
      const rows=new Map();
      for(const row of [-1,0,1]){
        const {id}=t.stop(row,col);
        if(!grounds.has(id)){
          const info=await (await fetch('/api/worlds/'+id+'/world.json')).json();
          const terrain=new Terrain(info.landscape,t.vision,info.fps);
          terrain.connectSides(true);grounds.set(id,{info,terrain});
        }
        rows.set(row,{col,row,cell:grounds.get(id),group:{position:new V(SPAN*col,0,-2*HALF*row)}});
      }
      columns.set(col,rows);
    }
    const trail=Object.assign(Object.create(t),{zero:new V(),columns,slots:columns.get(0)});
    const m={runs:0,frames:0,contact:0,solid:0,far:0,step:0,excess:0,min:1,failed:[]};
    try{
      for(const [i,log] of logs.entries())for(let j=-10;j<=10;j++){
        const q=new V(...log.start),a=new V(),b=new V(),v=new V(),c=new Companion(trail,log.size);
        let hits=0,min=10,point;
        for(const [x,y,z,u,h,w,dt,stop] of log.frames){
          const shift=j*.02*(1-smoothstep(Math.abs(x),25,28.5))*smoothstep(Math.abs(x),.7,2.35);
          a.set(x,y,z+shift);b.set(u,h,w+shift);
          const speed=lerp(clamp(1.45*log.size,2.35,3.8),5.25,smoothstep(q.distanceTo(b),1.1,4.3));
          const move=c.advance(q,b,dt,speed,stop,a);
          const d=Math.hypot(x-q.x,a.z-q.z),gap=d-c.clearance;
          if(gap<min){
            min=gap;point=[x,a.z,q.x,q.z,min].map(k=>+k.toFixed(3));
          }
          if(gap<-.002)hits++;
          const slot=trail.slotAt(q.x,q.z),g=slot.cell.terrain;
          v.copy(q).sub(slot.group.position);v.y=g.at(v.x,v.z);
          if(g.collision.occupied(v,c.body))m.solid++;
          m.excess=Math.max(m.excess,Math.hypot(move.x,move.z)-5.25*dt);
          m.far=Math.max(m.far,d);m.step=Math.max(m.step,Math.hypot(move.x,move.z));m.frames++;
        }
        if(hits)m.failed.push([i,j,hits,...point]);
        m.min=Math.min(m.min,min);m.contact+=hits;m.runs++;
      }
    }finally{for(const {terrain} of grounds.values())terrain.dispose();}
    return m;
  },logs);
  console.log('trips',JSON.stringify(report),errors);
  assert.equal(report.contact+report.solid,0);
  assert(report.far<10 && report.excess<.001);assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
