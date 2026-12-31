// Circle back into the guide and swivel in place. Compare the two opacity
// profiles on the same animated pose, before applying the traveler's stencil.
// Keep the shadow map frozen, and also check the normal composited image.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,snap,errors,turn,move})=>{
  await p.evaluate(()=>{
    const {S,walker,app:{renderer,camera},THREE:T}=valley,t=S.photo.trail,h=t.companion;
    const body=S.photo.traveler.root,shadow=renderer.shadowMap,materials=new Set();
    h.o.traverse(o=>{
      if(o.isMesh)for(const m of [].concat(o.material))if(m.stencilWrite)materials.add(m);
    });
    const stats=window.nearPass={samples:0,before:0,after:0,worstBefore:0,worstAfter:0,masked:0,player:0};
    const width=214,height=Math.round(width/camera.aspect);
    const rt=new T.WebGLRenderTarget(width,height,{stencilBuffer:true});
    rt.texture.colorSpace=T.SRGBColorSpace;
    const buffers=Array.from({length:5},()=>new Uint8Array(width*height*4));
    const eye=new T.Vector3(),delta=new T.Vector3();
    const draw=k=>{
      renderer.setRenderTarget(rt);renderer.render(t.scene,camera);
      renderer.readRenderTargetPixels(rt,0,0,width,height,buffers[k]);
    };
    const diff=(a,b,i)=>Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
    let when=0;
    function tick(now){
      if(t!==S.photo?.trail || stats.done){rt.dispose();return;}
      requestAnimationFrame(tick);
      if(!S.third || !body.visible || !h.o.visible || now<when)return;
      camera.getWorldPosition(eye).sub(walker.pos);eye.y=0;eye.normalize();
      delta.copy(h.o.position).sub(walker.pos);
      const along=delta.dot(eye),side=delta.x*eye.z-delta.z*eye.x;
      if(along<.01 || Math.abs(side)>1.9 || along>5.2)return;
      when=now+80;
      const last=renderer.getRenderTarget(),{autoUpdate,needsUpdate}=shadow;
      const {value,walker:marker}=h.sight,scale=marker.w;
      try{
        shadow.autoUpdate=shadow.needsUpdate=false;
        h.sight.value=0;draw(0);
        body.visible=false;draw(1);body.visible=true;
        h.sight.value=value;
        for(const m of materials)m.stencilWrite=false;
        marker.w=0;draw(2);marker.w=scale;draw(3);
        for(const m of materials)m.stencilWrite=true;
        draw(4);
        const [avatar,scene,prior,live,mask]=buffers;
        let n=0,before=0,after=0,masked=0;
        for(let i=0;i<avatar.length;i+=4){
          if(diff(avatar,scene,i)<22)continue;
          n++;
          if(diff(prior,avatar,i)>19)before++;
          if(diff(live,avatar,i)>19)after++;
          if(diff(mask,avatar,i)>19)masked++;
        }
        if(n<80)return;
        stats.samples++;stats.player+=n;stats.masked+=masked;
        stats.before+=before;stats.after+=after;
        stats.worstBefore=Math.max(stats.worstBefore,before/n);
        stats.worstAfter=Math.max(stats.worstAfter,after/n);
      }finally{
        body.visible=true;h.sight.value=value;marker.w=scale;
        for(const m of materials)m.stencilWrite=true;
        Object.assign(shadow,{autoUpdate,needsUpdate});
        renderer.setRenderTarget(last);
      }
    }
    requestAnimationFrame(tick);
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.49);await move('d','x',7.92);await turn(Math.PI);await snap('turn');
    await move('d','x',-.55);await turn(-Math.PI);await snap('return');
    await move('s','z',8.1);await turn(Math.PI);await snap('south');
    await move('s','z',-.58);await turn(-Math.PI);await snap('north');
    await turn(2*Math.PI);await snap('again');
    await move('s','z',2.49);await move('a','x',-7.83);await turn(-Math.PI);
    await move('a','x',-.56);await turn(Math.PI);await snap('home');
  }finally{await p.keyboard.up('Shift');}
  const [m,r]=await p.evaluate(()=>{nearPass.done=true;return [nearPass,run];});
  console.log('near pass',JSON.stringify(m));
  console.log('camera',JSON.stringify(r));
  assert(m.samples>=12 && m.before>50);
  assert(m.after<m.before*.6 && m.masked<m.player*.015);
  assert.equal(r.hidden+r.waiting+r.armSkips+r.blocked+r.lowBlocked,0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30),require('./mesh_escort.cjs')).catch(e=>{console.error(e);process.exitCode=1;});
