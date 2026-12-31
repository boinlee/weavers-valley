// Re-enter the lowland cross path from either flank, facing across
// the direction of motion. Exercise both the fitted curve and a straight
// player input, with the companion starting ahead of or behind the player.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain,h=S.photo.hero,o=t.zero,P=g.paths;
    const {walkerShape}=await import('./js/pathcheck.js');
    const {Companion}=await import('./js/companion.js');
    const {size}=h;
    const m={size,tries:0,runs:0,frames:0,contact:0,solid:0,far:0,worst:0,peak:0,extra:0,away:0,back:0,travel:0,fail:[]};
    for(const hz of [15,30,60])for(const dir of [-1,1])for(const look of [-1,1])
    for(const lead of [-1,1])for(const shift of [-.22,0,.22])for(const bend of [0,1]){
      const dt=1/hz,c=new Companion(t,size),V=T.Vector3;
      c.sweep=h.guide.sweep?.clone();c.sweepHeight=h.guide.sweepHeight;c.headRoom=h.guide.headRoom;
      const start=dir<0?P.right:P.left;
      const center=P.trunk(P.cross(0));
      const track=u=>(bend?P.cross(u):P.heights.flank(u).lanes[0].z)+shift;
      const x=start+dir*.42,z=track(x);
      const at=(x,z)=>new V(x,g.at(x,z),z);
      const pos=at(x+lead*dir*1.95,z);
      m.tries++;
      if(g.collision.occupied(pos,c.margin))continue;
      const n=Math.ceil(Math.abs(center-x)*hz/3.848);
      const route=Array.from({length:n+1},(_,i)=>{
        const u=x+(center-x)*i/n;
        return at(u,track(u));
      });
      if(route.some(p=>g.collision.occupied(p,walkerShape)))continue;
      m.runs++;pos.add(o);
      const q=new V(),goal=new V(),prev=new V();
      let peak=0,away=0,travel=0,back=0;
      c.last=route[0].clone().add(o);c.last.x-=dir*3.848*dt;
      for(const a of route){
        const player=a.add(o);
        goal.copy(player);goal.y=h.path[0].y;
        goal.x-=look*.45*size;goal.z+=look*Math.max(1.5,size*1.9);
        const speed=T.MathUtils.lerp(T.MathUtils.clamp(1.45*size,2.35,3.8),5.25,T.MathUtils.smoothstep(pos.distanceTo(goal),1.1,4.3));
        prev.copy(pos);
        c.advance(pos,goal,dt,speed,.05*size,player);
        const gap=Math.hypot(pos.x-player.x,pos.z-player.z);
        peak=Math.max(peak,gap);
        if(gap<c.clearance-.002)m.contact++;
        q.copy(pos).sub(o);q.y=g.at(q.x,q.z);
        if(g.collision.occupied(q,c.body))m.solid++;
        const dx=pos.x-prev.x,dz=pos.z-prev.z;
        m.extra=Math.max(m.extra,Math.hypot(dx,dz)-dt*5.25);
        travel+=Math.hypot(dx,dz);back+=Math.max(0,-dx*dir);
        away=Math.max(away,Math.abs(pos.z-player.z));
        m.frames++;
      }
      m.travel+=travel;m.away=Math.max(away,m.away);m.back+=back;
      if(peak>5)m.far++;
      if(peak>m.peak){m.peak=peak;m.worst=[hz,dir,look,lead,shift,bend];}
      if(peak>5 && m.fail.length<4)m.fail.push([hz,dir,look,lead,shift,bend,+peak.toFixed(3)]);
    }
    return m;
  });
  console.log('cross',JSON.stringify(m));
  assert(m.runs>=120 && m.frames>9000);
  assert.equal(m.contact+m.solid+m.far,0);
  assert(m.extra<.0002 && m.away<2);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
