// Replay the descent after circling the two passes in the swing yard.
// SLOPE_TRACE captures the player's touch motion, before correction of
// the companion target. Keep the measured video actor's true body size.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const logs=process.argv.slice(2).map(f=>JSON.parse(require('node:fs').readFileSync(f,'utf8')));
assert(logs.length,'Pass a return leg from mesh_ridgeway.cjs');
play('c7b5a7ea79df','pass',async({p,errors})=>{
  const m=await p.evaluate(async logs=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Companion}=await import('./js/companion.js');
    const slot={cell:t.base,group:{position:new V()},row:0,col:0};
    const slots=new Map([[0,slot]]),g=t.base.terrain;
    const trail=Object.assign(Object.create(t),{zero:new V(),columns:new Map([[0,slots]]),slots});
    const m={runs:0,frames:0,contacts:0,solid:0,max:0,maxStep:0,min:1,errors:[],actual:[],lost:0};
    for(const [i,log] of logs.entries()){
      for(const shift of [0,-.04,.04,-.08,.08,-.12,.12,-.16,.16,-.2,.2]){
        const q=new V(...log.start),a=new V(),b=new V(),prev=new V(),local=new V();
        const c=new Companion(trail,log.size);
        let hit=0,min=9,point;
        for(const [x,y,z,u,v,w,dt,stop] of log.frames){
          prev.copy(q);a.set(x,y,z+shift);b.set(u,v,w+shift);
          const pace=T.MathUtils.clamp(1.45*log.size,2.35,3.8);
          const speed=T.MathUtils.lerp(pace,5.25,T.MathUtils.smoothstep(q.distanceTo(b),1.1,4.3));
          c.advance(q,b,dt,speed,stop,a);
          const d=Math.hypot(x-q.x,a.z-q.z);
          const gap=d-c.clearance;
          if(gap<min){
            min=gap;point=[x,a.z,q.x,q.z,c.velocity.x,c.velocity.z].map(k=>+k.toFixed(3));
          }
          if(gap<-.002)hit++;
          local.copy(q);local.y=g.at(q.x,q.z);
          if(g.collision.occupied(local,c.body))m.solid++;
          m.maxStep=Math.max(m.maxStep,prev.distanceTo(q));
          m.max=Math.max(m.max,d);m.frames++;
        }
        if(hit)m.errors.push({i,shift,hit,min,point});
        if(!shift)m.actual.push(hit);
        m.contacts+=hit;m.min=Math.min(m.min,min);m.runs++;
        if(Math.abs(q.x)>7.5)m.lost++;
      }
    }
    return m;
  },logs);
  console.log('descent',JSON.stringify(m),errors);
  assert.equal(m.solid+m.lost+m.contacts,0);
  assert(m.max<9 && m.maxStep<.48 && m.frames>100*logs.length);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
