// Walk out through an actual generated slot, then look back along the path.
// Render the same posed frame with and without the companion. Shadows,
// terrain, exposure and the screen reticle stay independent of this probe.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,state,snap,errors})=>{
  const {walk,turn}=await phone(p,state,snap);
  const go=(x,z)=>walk(x,z,true);
  for(const [x,z] of [[-.4,2.43],[15,2.44],[31.4,2.46],[50.9,2.48],[57.52,2.47],
      [57.48,-10],[57.55,-16.5],[57.46,-21.49]])await go(x,z);
  const {x,entry,back,z}=await p.evaluate(()=>{
    const t=valley.S.photo.trail,l=t.active.terrain.paths.hoodoo;
    const o=t.slots.get(t.index).group.position.clone().sub(t.zero);
    return {entry:l.nose+o.z,back:l.back+o.z,x:l.left+o.x,z:o.z-4.58};
  });
  await go(x,entry);await go(x,z+1.52);await p.locator('#bView').tap();
  const shots={};
  async function sample(name){
    const frame=await p.evaluate(name=>{
      const {S,THREE:T,app:{renderer,camera},walker}=valley,t=S.photo.trail,h=t.companion;
      const w=240,b=Math.round(w/camera.aspect),target=new T.WebGLRenderTarget(w,b,{stencilBuffer:true});
      target.texture.colorSpace=T.SRGBColorSpace;
      const last=renderer.getRenderTarget(),shadow=renderer.shadowMap,{autoUpdate,needsUpdate}=shadow;
      const {value,range}=h.sight;
      const read=(v,r)=>{
        h.sight.value=v;h.sight.range=r;
        renderer.setRenderTarget(target);renderer.render(t.scene,camera);
        const pixels=new Uint8Array(w*b*4);
        renderer.readRenderTargetPixels(target,0,0,w,b,pixels);
        return pixels;
      };
      try{
        shadow.autoUpdate=shadow.needsUpdate=false;
        const off=read(0,0),full=read(1,0),live=read(value,range);
        let n=0,m=0,total=0,cover=0,path=0,center=0,delta=0;
        for(let i=0;i<w*b;i++){
          const u=(i%w+.5)/w-.5,v=1-(Math.floor(i/w)+.5)/b;
          const trail=Math.abs(u)<.15 && v>.42 && v<.86;
          const aim=Math.abs(u)<.08 && Math.abs(v-.5)<.09;
          if(trail)n++;if(aim)m++;
          const d=4*i,diff=buf=>Math.max(Math.abs(off[d]-buf[d]),Math.abs(off[d+1]-buf[d+1]),Math.abs(off[d+2]-buf[d+2]));
          const a=diff(full),c=diff(live);
          if(a<7)continue;
          total++;cover+=Math.min(1,c/a);
          if(trail)path+=Math.min(1,c/a);
          if(aim)center+=Math.min(1,c/a);
          delta+=Math.abs(a-c);
        }
        const lens=camera.getWorldPosition(new T.Vector3()),q=new T.Vector3();
        let nearest=Infinity;
        for(const {m} of h.contacts)for(let j=0;j<m.geometry.attributes.position.count;j++)
          nearest=Math.min(nearest,m.getVertexPosition(j,q).applyMatrix4(m.matrixWorld).distanceTo(lens));
        const eye=h.eyes.anchors.map(i=>h.feet.mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(h.feet.mesh.matrixWorld).project(camera).toArray().slice(0,2));
        const rel=o=>o.clone().sub(walker.pos).toArray();
        return {name,raw:total/(w*b),live:cover/(w*b),path:path/n,center:center/m,delta,
          eye,nearest,value,range,third:S.third,root:h.o.position.distanceTo(lens),size:h.size,
          actor:rel(h.o.position)};
      }finally{
        Object.assign(h.sight,{value,range});Object.assign(shadow,{autoUpdate,needsUpdate});
        renderer.setRenderTarget(last);target.dispose();
      }
    },name);
    shots[name]=frame;console.log('lens',JSON.stringify(frame));await snap(name);
    return frame;
  }
  await go(x,z);await turn(Math.PI/2);await sample('side');await turn(-Math.PI/2);
  await go(x,back);await sample('ahead');await turn(Math.PI);await sample('rear');
  await p.waitForTimeout(650);await sample('rest');
  await turn(-.48);await sample('oblique');await turn(.96);await sample('opposite');
  await turn(-.48);await sample('again');
  // Measure straight back down the lane separately from a deliberate
  // look at the animal. A clear trail must not require fading the mesh.
  for(const view of [shots.rear,shots.rest,shots.again]){
    assert(!view.third && view.value===1 && view.delta===0);
    assert(view.raw<.17 && view.path<.14 && view.center<.05);
  }
  const start=await state();
  const edge=p.locator('#edge');
  if(!process.env.WIDE){
    await edge.waitFor({state:'visible',timeout:1500});
    assert(await edge.isEnabled());
    assert.match(await edge.getAttribute('aria-label'),/동행.+바라보기/);
    await edge.tap({timeout:2000});
  }else await p.keyboard.press('f');
  await p.waitForFunction(()=>valley.S.photo.trail.faceHome==null && valley.S.photo.trail.facePitch==null);
  await p.waitForTimeout(260);
  const focused=await sample('focused'),end=await state();
  console.log('aim',{turn:end.yaw-start.yaw,drift:Math.hypot(start.x-end.x,start.z-end.z),hidden:await edge.isHidden()});
  assert(Math.abs(end.yaw-start.yaw)>.2);
  assert(Math.hypot(start.x-end.x,start.z-end.z)<.02);
  assert(focused.live>.045 && focused.delta===0);
  assert(focused.eye.some(([x,y])=>Math.abs(x)<.73 && Math.abs(y)<.7));
  assert(await edge.isHidden());
  await turn(start.yaw-end.yaw);
  // A real swipe takes precedence, even midway through the button turn.
  await p.keyboard.press('f');await p.waitForTimeout(40);
  const cdp=await p.context().newCDPSession(p);
  const touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:372}]:[]});
  const x0=p.viewportSize().width-51;
  await touch('touchStart',x0);await touch('touchMove',x0-32);await touch('touchEnd');
  await p.waitForTimeout(120);
  assert(await p.evaluate(()=>valley.S.photo.trail.faceHome==null && valley.S.photo.trail.facePitch==null));
  const cancel=await state();await p.waitForTimeout(240);
  assert(Math.abs(cancel.yaw-(await state()).yaw)<.003);
  await turn(start.yaw-cancel.yaw);
  await p.locator('#bView').tap();await p.waitForTimeout(620);await sample('third');
  assert(shots.third.third);
  assert(Math.hypot(shots.third.actor[0]-shots.again.actor[0],
    shots.third.actor[2]-shots.again.actor[2])<.06);
  assert.deepEqual(errors,[]);
},async p=>{
  await p.setViewportSize(process.env.WIDE?{width:1180,height:740}:{width:390,height:844});
  await limitFrames(p,30);
},require('./mesh_escort.cjs')).catch(e=>{console.error(e);process.exitCode=1;});
