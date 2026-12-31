// Two ankle-high stones, one narrow gap. All movement uses real touch
// input. The independent clearance sweep never changes the live player.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,errors,state,snap})=>{
  const {walk,turn}=await phone(p,state,snap);
  const metric=await p.evaluate(async()=>{
    const {walkerShape}=await import('./js/pathcheck.js');
    const {S,THREE:T,walker}=valley,t=S.photo.trail,g=t.active.terrain;
    const slot=t.slots.get(t.index),origin=slot.group.position.clone();
    const inv=slot.group.matrixWorld.clone().invert();
    const [,a,b]=g.landmarks.filter(o=>o.kind==='frostStone');
    const c=a.anchor.clone().lerp(b.anchor,.5),n=b.anchor.clone().sub(a.anchor);n.y=0;n.normalize();
    const u=new T.Vector3(-n.z,0,n.x),body=walkerShape;
    const q=new T.Vector3();
    function at(s,v){
      q.copy(c).addScaledVector(n,s).addScaledVector(u,v);q.y=g.at(q.x,q.z);
      return q;
    }
    const sweep=[];
    let mismatch=0;
    for(let i=-200;i<=200;i++){
      const s=i*.002;
      const blocked=g.collision.occupied(at(s,0),body);
      if(g.collision.resolve(q.clone(),body)!==blocked)mismatch++;
      if(!blocked)sweep.push(i);
    }
    const width=(sweep.at(-1)-sweep[0])*.002;
    const clear=[];
    for(const theta of [-.44,-.22,0,.22,.44]){
      let count=0;
      for(let i=-30;i<=30;i++){
        let blocked=false;
        for(let j=-16;j<=16 && !blocked;j++){
          const v=j*.038;
          blocked=g.collision.occupied(at(i*.01+v*Math.tan(theta),v),body);
        }
        if(!blocked)count++;
      }
      clear.push(count);
    }
    const boots=[],m=window.passage={samples:0,shoe:0,hits:0,skin:0,gap:0,slip:0,maxStep:0,
      leg:0,changed:0,shift:0,near:99,turns:[0,0],passes:[],stuck:0};
    const mat=new T.Matrix4(),pos=new T.Vector3(),hip=new T.Vector3(),v=new T.Vector3();
    let prev=null,lastDir=null;
    function tick(){
      if(m.done)return;
      const r=S.photo.traveler;
      pos.copy(walker.pos).sub(origin);
      const delta=pos.clone().sub(c),s=delta.dot(n),along=delta.dot(u);
      if(m.pass && prev && (along>=0)!==(prev.along>=0)){
        const k=prev.along/(prev.along-along);
        m.passes.push({index:m.pass,offset:prev.s+(s-prev.s)*k});
      }
      prev={s,along};
      const angles=[a,b].map(o=>Math.atan2(pos.z-o.anchor.z,pos.x-o.anchor.x));
      if(lastDir && m.lap){
        const k=m.lap-1,d=angles[k]-lastDir[k];
        m.turns[k]+=Math.atan2(Math.sin(d),Math.cos(d));
      }
      lastDir=angles;
      const near=Math.min(...[a,b].map(o=>Math.hypot(pos.x-o.anchor.x,pos.z-o.anchor.z)));
      m.near=Math.min(m.near,near);
      if(!S.third){boots.length=0;requestAnimationFrame(tick);return;}
      for(const [i,l] of r.legs.entries()){
        const q=l.foot.localToWorld(new T.Vector3(0,-1,0)),old=boots[i];
        if(!l.lifting){
          if(old?.planted)m.slip=Math.max(m.slip,q.distanceTo(old.q));
          m.gap=Math.max(m.gap,Math.abs(q.y-t.heightAt(q.x,q.z)));
        }
        boots[i]={q,planted:!l.lifting};
        if(near>.84)continue;
        m.samples++;
        hip.set(l.side*.08,.307+r.body.position.y,0);
        m.leg=Math.max(m.leg,hip.distanceTo(l.foot.position));
        if(old)m.maxStep=Math.max(m.maxStep,q.distanceTo(old.q));
        mat.multiplyMatrices(inv,l.foot.matrixWorld);
        if(g.collision.bvh.intersectsGeometry(l.foot.geometry,mat))m.hits++;
        m.shoe++;
        if(l.avoidance>0){m.changed++;m.shift=Math.max(m.shift,l.avoidance);}
        if(!l.lifting){
          const p=l.foot.geometry.attributes.position;
          for(let j=0;j<p.count;j++)if(p.getY(j)<-.45){
            v.fromBufferAttribute(p,j).applyMatrix4(mat);
            m.skin=Math.max(m.skin,g.at(v.x,v.z)-v.y);
          }
        }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {c:c.toArray(),u:u.toArray(),n:n.toArray(),width,limits:[sweep[0],sweep.at(-1)],clear,mismatch,
      distance:a.anchor.distanceTo(b.anchor),path:g.pathReport.unresolved};
  });
  console.log('gauge',JSON.stringify(metric));
  if(process.env.SWEEP_ONLY)return;
  const {c,u,n}=metric;
  const go=(a,s,run=false)=>walk(c[0]+a*u[0]+s*n[0],c[2]+a*u[2]+s*n[2],run);
  const log=(pass,lap)=>p.evaluate(([pass,lap])=>Object.assign(passage,{pass,lap}),[pass,lap]);
  const look=async(k,name)=>{
    const q=await state(),dx=q.x-c[0]-k*n[0],dz=q.z-c[2]-k*n[2];
    const yaw=Math.atan2(dx,dz);
    await turn(yaw-q.yaw);await snap(name);await turn(q.yaw-yaw);
  };
  await go(-1.3,-1.35);await go(-1.19,-.15);
  await log(1,2);await go(1.19,.15);await log(0,2);await look(.55,'pair-east');
  await go(1.12,1.15);await go(-.3,1.13);await look(.55,'pair-back');
  await go(-1.15,1.14);await go(-1.19,-.15);await log(0,0);
  await log(2,1);await go(1.12,.46);await log(0,1);
  await go(1.13,-1.24);await go(-1.16,-1.21);await go(-1.19,-.15);
  await log(3,0);await go(1.17,-.23);await log(4,0);await go(-1.14,-.15);
  await log(5,0);await go(1.15,.49);await log(6,0);await go(-1.14,-.16);
  await log(0,0);await snap('pair-west');
  const [m,r]=await p.evaluate(()=>{passage.done=true;return [passage,run];});
  console.log('foot',JSON.stringify(m));console.log('camera',JSON.stringify(r));
  const pass=m.passes.map(o=>+o.offset.toFixed(4));
  console.log('turns',m.turns.map(v=>v/(2*Math.PI)),'passes',pass);
  assert(m.turns.every(a=>Math.abs(Math.abs(a)-2*Math.PI)<.16));
  assert.equal(m.passes.length,6);assert(m.samples>110);
  assert(m.slip<1e-5 && m.gap<1e-5 && m.skin<.0015);
  assert.equal(m.hits+r.lowBlocked+r.blocked+r.hidden+r.armSkips+r.waiting,0);
  assert(metric.width>.60 && metric.clear.every(n=>n>=50));
  assert.equal(metric.mismatch,0);assert.deepEqual(metric.path,[]);assert.deepEqual(errors,[]);
},async p=>{await p.setViewportSize({width:390,height:844});await limitFrames(p,30);})
.catch(e=>{console.error(e);process.exitCode=1;});
