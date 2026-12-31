// A turn in the slot between the rocks must not send the companion on
// a loop around the player. Use both real neighbours, with no extra wall.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('e0124fb3fdbd','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain,SPAN}=await import('./js/terrain.js');
    const {Companion}=await import('./js/companion.js');
    const slots=new Map([[0,{cell:t.base,group:{position:new V()}}]]);
    const trail=Object.assign(Object.create(t),{zero:new V(),columns:new Map([[0,slots]]),slots});
    const m={runs:0,frames:0,wrong:0,contact:0,blocked:0,far:0,flips:0,first:[]};
    for(const sign of [-1,1]){
      const {info}=await t.stop(0,sign).prepare(undefined,'mesh');
      const terrain=new Terrain(info.landscape,t.vision);
      const other={cell:{info,terrain},group:{position:new V(sign*SPAN,0,0)}};
      trail.columns.set(sign,new Map([[0,other]]));
      try{
        for(const fps of [15,30,60])for(const inset of [.21,.26,.33]){
          const dt=1/fps,x=sign*(SPAN/2-inset),size=t.active.hero.size;
          const c=new Companion(trail,size),pos=new V(x,0,-6.38),a=new V(),b=new V(),q=new V();
          let over=false;
          function tick(z,yaw){
            a.set(x,trail.heightAt(x,z),z);
            const d=Math.max(1.5,size*1.9),h=.45*size;
            b.set(x-d*Math.sin(yaw)+h*Math.cos(yaw),0,z-d*Math.cos(yaw)-h*Math.sin(yaw));
            const base=T.MathUtils.clamp(size*1.45,2.35,3.8);
            const speed=T.MathUtils.lerp(base,5.25,T.MathUtils.smoothstep(pos.distanceTo(b),1.1,4.3));
            c.advance(pos,b,dt,speed,.05*size,a);
            const slot=trail.slotAt(pos.x,pos.z),g=slot.cell.terrain;
            q.copy(pos).sub(slot.group.position);q.y=g.at(q.x,q.z);
            if(g.collision.occupied(q,c.body))m.blocked++;
            const gap=Math.hypot(pos.x-x,pos.z-z);
            if(gap<c.clearance-.002)m.contact++;
            if(pos.z>z)m.wrong++;
            if(over!==(slot===other)){
              over=!over;m.flips++;
              if(m.first.length<4)m.first.push([sign,fps,inset,z,pos.x,pos.z]);
            }
            m.far=Math.max(m.far,gap);m.frames++;
          }
          const move=(start,end)=>{for(let i=1;i<=fps;i++)tick(start+(end-start)*i/fps,Math.PI);};
          move(-4.9,-2.58);
          for(const dir of [-1,1])for(let i=1;i<=fps;i++){
            tick(-2.58,Math.PI+sign*Math.PI/2*(dir<0?i/fps:1-i/fps));
          }
          move(-2.58,-.21);
          move(-.21,2.31);
          // Walk past the last rock to where the next pair comes into
          // view. Keep the same column in the open part of the notch.
          move(2.31,4.56);
          move(4.56,6.81);
          move(6.81,9.06);
          m.runs++;
        }
      }finally{terrain.dispose();trail.columns.delete(sign);}
    }
    return m;
  });
  console.log('order',JSON.stringify(m));
  assert.equal(m.runs,18);
  assert.equal(m.blocked+m.contact+m.flips+m.wrong,0);
  assert(m.far<5);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
