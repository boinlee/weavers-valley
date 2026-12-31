// A running player can overtake the guide on the inside of the split
// boulder. Reproduce the failing side offsets from the dune turn.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Companion}=await import('./js/companion.js');
    const {traverseX}=await import('./js/ridgeway.js');
    const g=t.active.terrain,o=t.zero;
    const m={spawn:0,obstructed:[],swapped:[],runs:0,frames:0,bad:0,wrong:0,hit:0,blocked:0,max:0,min:10,first:[]};
    for(const sign of [-1,1])for(const dir of [-1,1])for(const fps of [15,30,60])
    for(const start of [1.44,1.68,1.99,2.2])for(const offset of [-.37,.08,.33,.52]){
      const dt=1/fps,z=dir<0?2.18:-6.27,size=t.active.hero.size;
      const x=sign*(traverseX-.06),a=new V(),b=new V();
      const c=new Companion(t,size),q=new V(sign*(traverseX+offset),0,z+dir*start).add(o),local=new V();
      local.copy(q).sub(o);local.y=g.at(local.x,local.z);
      if(g.collision.occupied(local,c.body)){
        if(m.obstructed.length<5)m.obstructed.push([sign,dir,fps,start,offset]);
        m.spawn++;
        continue;
      }
      let fault=false,wrong=false;
      for(let j=0;j<=fps*1.78;j++){
        a.set(x,0,z+3.848*dir*j/fps).add(o);a.y=t.heightAt(a.x,a.z);
        b.set(a.x-.45*size*dir,o.y,a.z+dir*Math.max(1.5,size*1.9));
        const pace=T.MathUtils.clamp(size*1.45,2.35,3.8);
        const speed=T.MathUtils.lerp(pace,5.25,T.MathUtils.smoothstep(q.distanceTo(b),1.1,4.3));
        c.advance(q,b,dt,speed,.05*size,a);
        const d=Math.hypot(q.x-a.x,q.z-a.z),room=d-c.clearance;
        if(room<-.002){
          if(!fault&&m.first.length<4)m.first.push([sign,dir,fps,start,offset,a.z-o.z,room]);
          m.hit++;fault=true;
        }
        if((q.z-a.z)*dir<0)wrong=true;
        local.copy(q).sub(o);local.y=g.at(local.x,local.z);
        if(g.collision.occupied(local,c.body))m.blocked++;
        m.min=Math.min(m.min,room);m.max=Math.max(m.max,d);m.frames++;
      }
      if(wrong){m.wrong++;if(m.swapped.length<6)m.swapped.push([sign,dir,fps,start,offset]);}
      if(fault)m.bad++;m.runs++;
    }
    return m;
  });
  console.log('passage',JSON.stringify(m),errors);
  assert.equal(m.runs+m.spawn,192);assert(m.runs>140);
  assert.equal(m.blocked+m.hit+m.wrong,0);assert(m.max<5);assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
