// Run toward the camera through an observed opening, then cut either
// way along the fence. Check the side the companion actually crosses.
// A probe that starts inside another rock or would march the player
// through a solid does not represent a playable approach.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','wire',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain,h=S.photo.hero,o=t.zero;
    const {Companion}=await import('./js/companion.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const gate=g.wireOpening,{u,v,x,z,half}=gate,{size}=h;
    const m={gate,runs:0,walks:0,steps:0,blocked:0,contact:0,peak:0,miss:0,extra:0,failure:[]};
    for(const hz of [15,30,60])for(const dir of [-1,1])for(const turn of [-1,1]){
      for(const shift of [-.85,0,.85]){
        const dt=1/hz,c=new Companion(t,size);
        c.sweep=h.guide.sweep.clone();c.sweepHeight=h.guide.sweepHeight;c.headRoom=h.guide.headRoom;
        const point=(a,b)=>new T.Vector3(x+a*u-b*v*dir,0,z+a*v+b*u*dir);
        const pos=point(shift,-5.8);
        pos.y=g.at(pos.x,pos.z);
        m.runs++;
        if(g.collision.occupied(pos,c.body))continue;
        pos.add(o);
        const player=new T.Vector3(),goal=new T.Vector3(),q=new T.Vector3();
        let crossed=0,peak=0,blocked=0,touch=0,steps=0;
        const route=[];
        for(let i=0;i<Math.ceil(10*hz/3.848);i++){
          const d=i*3.848*dt;
          const p=point(shift+turn*Math.max(0,d-5.65),Math.min(2.45,d-3.2));
          p.y=g.at(p.x,p.z);
          if(g.collision.occupied(p,walkerShape))break;
          route.push(p);
        }
        if(route.length<2*hz)continue;
        m.walks++;
        for(const p of route){
          player.copy(p).add(o);
          goal.copy(player);
          goal.x+=size*dir*(1.9*v+.45*u);
          goal.z+=size*dir*(-1.9*u+.45*v);
          goal.y=o.y;
          const speed=T.MathUtils.lerp(1.45*size,5.25,T.MathUtils.smoothstep(pos.distanceTo(goal),1.1,4.3));
          const move=c.advance(pos,goal,dt,speed,.05*size,player);
          const gap=Math.hypot(pos.x-player.x,pos.z-player.z);
          peak=Math.max(peak,gap);
          if(gap<c.clearance-.002)touch++;
          q.copy(pos).sub(o);q.y=g.at(q.x,q.z);
          if(g.collision.occupied(q,c.body))blocked++;
          const depth=((q.z-z)*u-(q.x-x)*v)*dir;
          if(!crossed && depth>0)crossed=Math.abs((q.x-x)*u+(q.z-z)*v)<half ? 1 : -1;
          m.extra=Math.max(m.extra,Math.hypot(move.x,move.z)-dt*5.25);
          steps++;
        }
        if(crossed!==1||peak>5||blocked||touch)m.failure.push([hz,dir,turn,shift,steps,crossed,+peak.toFixed(2),blocked,touch]);
        if(crossed!==1)m.miss++;
        m.steps+=steps;m.contact+=touch;m.blocked+=blocked;m.peak=Math.max(m.peak,peak);
      }
    }
    return m;
  });
  console.log('gate',JSON.stringify(m));
  assert(m.walks>=30 && m.steps>2000);
  assert(m.extra<1e-5);assert.deepEqual(m.failure,[]);
  assert.equal(m.contact+m.blocked+m.miss,0);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
