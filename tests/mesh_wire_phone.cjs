// Walk through the opening on a phone, turn against both sides of a
// measured support and come back around the generated end of the row.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const {boardMask}=require('./mesh_board_mask.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','wire',async({p,state,snap,errors})=>{
  const {walk,turn}=await phone(p,state,snap);
  await require('./mesh_arch_view.cjs').watch(p);
  const {x,z,normal}=await p.evaluate(()=>{
    const g=valley.S.photo.trail.active.terrain;
    const row=g.landmarks.find(q=>q.oblique && q.a.x<0);
    const post=row.posts.find(q=>q.postFrames);
    const a=row.posts[row.posts.indexOf(post)-1];
    return {x:post.x,z:post.z,normal:Math.atan2(post.z-a.z,a.x-post.x)};
  });
  const c=await p.context().newCDPSession(p);
  const stick=(type,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:85,y}]:[]});
  const view=async label=>{
    await snap(label);
    const m=await boardMask(p);
    console.log('pose',label,JSON.stringify(m));
    assert(m.pixels[0]>500 && m.occlusion<.05,label);
    assert(m.bounds[0]>0 && m.bounds[2]<1 && m.bounds[3]<.96,label);
    assert(m.down<60,label);
    return m;
  };
  const press=async(side,label)=>{
    const yaw=normal+(side>0 ? 0 : Math.PI),nx=Math.sin(yaw),nz=Math.cos(yaw);
    const ax=x+1.36*nx,az=z+1.36*nz;
    await walk(ax,az);await turn(yaw);
    await stick('touchStart',556);
    try{
      await stick('touchMove',496);await p.waitForTimeout(1080);
    }finally{await stick('touchEnd');}
    await p.waitForTimeout(720);
    const q=await state(),gap=(q.x-x)*nx+(q.z-z)*nz;
    console.log('contact',label,gap);
    assert(gap>.28 && gap<.53);
    const m=await view(label);
    assert(m.down<30 && m.pixels[4]>0);
    await turn(side*Math.PI);
    const away=await view(label+'-away');
    assert(away.pixels[4]-away.hidden[4]>70 && away.down<54,label);
    await p.locator('#bView').tap();
    await p.waitForFunction(()=>!valley.S.third);
    await p.waitForTimeout(500);await snap(label+'-eye');
    const eye=await p.evaluate(()=>[valley.app.camera.rotation.x,valley.S.pitch,valley.app.camera.zoom,valley.app.camera.filmOffset]);
    console.log('eye',label,eye);assert(Math.abs(eye[0]-eye[1])<1e-5);
    assert.deepEqual(eye.slice(2),[1,0]);
    await p.locator('#bView').tap();await p.waitForFunction(()=>valley.S.third);
    await p.waitForTimeout(480);await turn(-side*Math.PI);
    const back=await view(label+'-again');
    assert(Math.abs(back.down-m.down)<5);
    await walk(ax,az);await turn(-yaw);
  };
  await walk(-1.03,-.92);await press(1,'front');
  await walk(-.32,-1.48);await walk(-.32,-5.11);await snap('gate');
  // The filmed actor can walk between the third-person eye and the
  // backpack without being invited along. Freeze each pose for all passes.
  const passes=[];
  for(let i=0;i<18;i++){
    passes.push(await p.evaluate(()=>{
      const {S,app:{renderer,camera},THREE:T}=valley,t=S.photo.trail,h=t.active.hero;
      const {value,range}=h.sight,w=156,b=338;
      const target=new T.WebGLRenderTarget(w,b,{stencilBuffer:true});
      target.texture.colorSpace=T.SRGBColorSpace;
      const prior=renderer.getRenderTarget(),map=renderer.shadowMap,{autoUpdate,needsUpdate}=map;
      const draw=(alpha,size)=>{
        h.sight.value=alpha;h.sight.range=size;
        renderer.setRenderTarget(target);renderer.render(t.scene,camera);
        const bytes=new Uint8Array(w*b*4);
        renderer.readRenderTargetPixels(target,0,0,w,b,bytes);
        return bytes;
      };
      try{
        map.autoUpdate=map.needsUpdate=false;
        const absent=draw(0,0),solid=draw(1,0),live=draw(value,range);
        let pixels=0,base=0,now=0;
        for(let y=0;y<b;y++)for(let x=0;x<w;x++){
          if(y/b<.15 || y/b>.74 || x/w<.08 || x/w>.85)continue;
          const k=(x+w*y)*4;
          const diff=a=>Math.max(...[0,1,2].map(c=>Math.abs(a[k+c]-absent[k+c])));
          const old=diff(solid);
          if(old<14)continue;
          pixels++;base+=old;now+=diff(live);
        }
        return {pixels,ratio:now/Math.max(base,1),value,range,follow:!!h.follow};
      }finally{
        Object.assign(h.sight,{value,range});Object.assign(map,{autoUpdate,needsUpdate});
        renderer.setRenderTarget(prior);target.dispose();
      }
    }));
    if(passes.at(-1).pixels>4500 && passes.at(-1).ratio<.8)break;
    await p.waitForTimeout(125);
  }
  console.log('gate',JSON.stringify(passes));
  assert(passes.every(m=>!m.follow));
  await snap('gate-after');
  await walk(-3.45,-5.11);await press(-1,'rear');
  await walk(-5.26,-3.49);await walk(-5.26,1.38);await snap('end');
  await walk(-.37,1.38);await walk(-.37,2.01);
  const [r,v]=await p.evaluate(()=>{pierView.done=true;return [run,pierView];});
  console.log('view',JSON.stringify(v));console.log('camera',JSON.stringify(r));
  assert.equal(r.armSkips+r.hidden+r.blocked+r.lowBlocked+r.waiting+v.crop,0);
  assert.deepEqual(errors,[]);
},async p=>{
  await p.setViewportSize({width:390,height:844});await limitFrames(p,15);
}).catch(e=>{console.error(e);process.exitCode=1;});
