// Approach the last generated span from both sides, then follow the row
// back to the opening. Drive the walker through the touch controls only.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const {boardMask}=require('./mesh_board_mask.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','wire',async({p,state,snap,errors})=>{
  const {walk,turn}=await phone(p,state,snap);
  await require('./mesh_arch_view.cjs').watch(p);
  const c=await p.context().newCDPSession(p);
  const stick=(type,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:85,y}]:[]});
  const {a,b,first}=await p.evaluate(()=>{
    const {S,THREE:T,walker}=valley,t=S.photo.trail,g=t.active.terrain;
    const row=g.landmarks.find(m=>m.oblique && m.a.x<0),span=row.spans.at(-1);
    if(span.observed || row.b.pixel || row.b.contact)throw Error('Expected a generated end');
    const {a,b}=span.footprint;
    const centre=new T.Vector3((a.x+b.x)/2,0,(a.z+b.z)/2);
    const inv=t.slots.get(t.index).group.matrixWorld.clone().invert();
    const last=[],m=window.endWalk={angle:0,frames:0,shoe:0,hits:0,gap:0,slip:0,near:0,checks:0};
    let angle;
    function tick(){
      if(m.done)return;
      const q=walker.pos.clone().sub(t.zero);
      const a=Math.atan2(q.z-centre.z,q.x-centre.x);
      if(angle!=null)m.angle+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle));
      angle=a;m.frames++;
      const close=Math.hypot(q.x-centre.x,q.z-centre.z)<1.65;
      if(close)m.near++;
      for(const [i,l] of S.photo.traveler.legs.entries()){
        if(close){
          const mat=new T.Matrix4().multiplyMatrices(inv,l.foot.matrixWorld);
          if(g.collision.bvh.intersectsGeometry(l.foot.geometry,mat))m.hits++;
          m.checks++;
        }
        if(l.lifting){last[i]=null;continue;}
        const v=l.foot.localToWorld(new T.Vector3(0,-1,0));
        if(last[i])m.slip=Math.max(m.slip,v.distanceTo(last[i]));
        last[i]=v;m.shoe++;m.gap=Math.max(m.gap,Math.abs(v.y-t.heightAt(v.x,v.z)));
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {a,b,first:{x:row.a.x,z:row.a.z}};
  });
  const len=Math.hypot(b.x-a.x,b.z-a.z),u=(b.x-a.x)/len,v=(b.z-a.z)/len;
  const yaw=Math.atan2(v,-u),x=(a.x+b.x)/2,z=(a.z+b.z)/2;
  const go=(along,off)=>walk(x+u*along+v*off,z+v*along-u*off);
  const home=await state();
  const inspect=async(sign,name)=>{
    await go(0,1.18*sign);
    const bearing=yaw+(sign>0?0:Math.PI);
    await turn(bearing-(await state()).yaw);
    await stick('touchStart',556);
    try{await stick('touchMove',496);await p.waitForTimeout(930);}
    finally{await stick('touchEnd');}
    await p.waitForTimeout(560);
    const q=await state(),gap=sign*((q.x-x)*v-(q.z-z)*u);
    await snap(name);const pose=await boardMask(p);
    console.log('contact',name,gap,JSON.stringify(pose));
    assert(gap>.25 && gap<.51);
    await turn(sign*Math.PI);await snap(name+'-away');
    const away=await boardMask(p);
    console.log('pose',name,JSON.stringify(away));
    assert(pose.down<30 && away.down<55);
    assert(away.pixels[4]-away.hidden[4]>0 && away.occlusion<.05);
    await go(0,1.18*sign);
  };
  await inspect(1,'front');
  await go(len*.5+.95,1);await go(len*.5+1.08,-.98);await snap('outside');
  await inspect(-1,'rear');
  await walk(first.x-v*1.14,first.z+u*1.14);
  await walk(-.29,first.z-1.28);await snap('opening');
  await walk(-.29,first.z+1.18);await walk(home.x,home.z);
  const [m,r,view]=await p.evaluate(()=>{endWalk.done=pierView.done=true;return [endWalk,run,pierView]});
  console.log('lap',JSON.stringify(m),'turn',m.angle/(Math.PI*2));
  console.log('camera',JSON.stringify(r));console.log('view',JSON.stringify(view));
  assert(Math.abs(Math.abs(m.angle)-Math.PI*2)<.09);
  assert(m.near>50 && m.shoe>150 && m.gap<.0001 && m.slip<.0001);
  assert.equal(m.hits+r.waiting+r.blocked+r.lowBlocked+r.armSkips+r.hidden+view.crop,0);
  assert.deepEqual(errors,[]);
},async p=>{
  await p.setViewportSize({width:390,height:844});await limitFrames(p,15);
}).catch(e=>{console.error(e);process.exitCode=1;});
