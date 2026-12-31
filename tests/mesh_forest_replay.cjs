// Record touch input with FOREST_TRACE=/path/to/run.json in
// mesh_forest_party.cjs. Replay each walk in a separate copy of the
// navigation state, varying lateral approach by up to 10.6 cm.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const files=process.argv.slice(2);
assert(files.length,'Pass one or more forest walk traces');
const records=files.map(f=>JSON.parse(require('node:fs').readFileSync(f,'utf8')));
play('efe37d174752','tree',async({p,errors})=>{
  const stats=await p.evaluate(async records=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain,LENGTH}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {Companion}=await import('./js/companion.js');
    const slots=new Map([[0,{cell:t.base,group:{position:new V()}}]]);
    const trail=Object.assign(Object.create(t),{zero:new V(),columns:new Map([[0,slots]]),slots});
    const stats={runs:0,frames:0,hit:0,touch:0,max:0,step:0,gates:0,misses:[]};
    try{
      for(let r=1;r<=5;r++){
        const {info}=extension(t.base,r,0).create(),terrain=new Terrain(info.landscape,t.vision);
        slots.set(r,{cell:{terrain,info},group:{position:new V(0,0,-LENGTH*r)}});
      }
      for(const shift of [-.106,-.053,0,.053,.106])for(const log of records){
        const c=new Companion(trail,log.size);
        const pos=new V(...log.start),player=new V(),to=new V(),q=new V(),prev=pos.clone();
        const crosses=new Map();
        stats.runs++;
        for(const [x,y,z,a,b,d,dt,stop] of log.frames){
          player.set(x+shift,y,z);to.set(a+shift,b,d);
          const pace=T.MathUtils.clamp(1.45*log.size,2.35,3.8);
          const limit=T.MathUtils.lerp(pace,5.25,T.MathUtils.smoothstep(pos.distanceTo(to),1.1,4.3));
          c.advance(pos,to,dt,limit,stop,player);
          const slot=trail.slotAt(pos.x,pos.z),g=slot.cell.terrain;
          q.copy(pos).sub(slot.group.position);q.y=g.at(q.x,q.z);
          if(g.collision.occupied(q,c.body))stats.hit++;
          const gap=Math.hypot(pos.x-player.x,pos.z-player.z);
          if(gap<c.clearance-.002)stats.touch++;
          stats.max=Math.max(stats.max,gap);stats.step=Math.max(stats.step,prev.distanceTo(pos));
          for(const {peak,idx} of log.gates){
            const after=pos.z-peak.z,before=prev.z-peak.z;
            if((after<0)===(before<0))continue;
            // The first tree is also circled on the way out. Test the
            // final return crossing, even if an earlier one was clear.
            crosses.set(idx*Math.sign(after-before),prev.x+(pos.x-prev.x)*before/(before-after)-peak.x);
          }
          prev.copy(pos);stats.frames++;
        }
        for(const gate of [-3,-2,-1,1,2,3]){
          if(Math.abs(crosses.get(gate))<.55)stats.gates++;
          else stats.misses.push([stats.runs,gate,crosses.get(gate)]);
        }
      }
    }finally{for(const [i,slot] of slots)if(i)slot.cell.terrain.dispose();}
    return stats;
  },records);
  console.log('replay',JSON.stringify(stats));
  assert.equal(stats.hit+stats.touch+stats.misses.length,0);
  assert.equal(stats.gates,30*records.length);
  assert(stats.max<9 && stats.step<.48);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
