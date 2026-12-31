// Reproduce a run from the rear of the tracked ice fence to its eastern
// end. The camera faces the far bank while the traveler runs sideways.
// Use fresh controllers on the live terrain, without moving the player.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','wire',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain,h=S.photo.hero;
    const {Companion}=await import('./js/companion.js');
    const {size}=h,origin=t.zero;
    const m={runs:0,peak:0,reverse:0,blocked:0,contact:0};
    for(const fps of [15,30,60])for(const z of [-4.8,-4.95,-5.05,-5.15,-5.3]){
      for(const trail of [-8.95,-9.35]){
        const c=new Companion(t,size);
        c.sweep=h.guide.sweep.clone();c.sweepHeight=h.guide.sweepHeight;c.headRoom=h.guide.headRoom;
        const pos=origin.clone().add(new T.Vector3(1.8,0,trail));
        const q=new T.Vector3(),player=q.clone(),goal=q.clone(),dt=1/fps;
        let reverse=0;
        for(let i=0;i<2.62*fps;i++){
          const x=Math.min(8.9,.92+i*3.848*dt);
          player.set(x,g.at(x,z),z).add(origin);
          goal.set(x+.45*size,0,z-1.9*size).add(origin);
          const speed=T.MathUtils.lerp(1.45*size,5.25,T.MathUtils.smoothstep(pos.distanceTo(goal),1.1,4.3));
          const move=c.advance(pos,goal,dt,speed,.05*size,player);
          const gap=Math.hypot(pos.x-player.x,pos.z-player.z);
          m.peak=Math.max(m.peak,gap);
          if(x>4.5 && move.x<0)reverse-=move.x;
          if(gap<c.clearance-.002)m.contact++;
          q.copy(pos).sub(origin);q.y=g.at(q.x,q.z);
          if(g.collision.occupied(q,c.body))m.blocked++;
        }
        m.runs++;m.reverse=Math.max(m.reverse,reverse);
      }
    }
    return m;
  });
  console.log('fence end',JSON.stringify(m));
  assert.equal(m.runs,30);assert(m.peak<5 && m.reverse<.5);
  assert.equal(m.blocked+m.contact,0);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
