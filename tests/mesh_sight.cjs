// Render one pose four ways, toggling both objects independently to
// distinguish pixels hidden by the selected blocker from scenery.
async function measureSight(p,kind){
  await p.evaluate(({kind,baseline})=>{
    const {THREE,S,app}=valley,t=S.photo.trail,{camera,renderer}=app;
    const w=280,h=176,rt=new THREE.WebGLRenderTarget(w,h,{stencilBuffer:true});
    rt.samples=4;rt.texture.colorSpace=THREE.SRGBColorSpace;
    const images=Array.from({length:4},()=>new Uint8Array(w*h*4));
    const avatar=S.photo.traveler.root;
    const results=window.sight={samples:0,blocked:0,severe:0,max:0,total:0,lost:0};
    if(kind==='actor' && baseline){
      S.photo.hero.o.traverse(o=>{
        if(o.isMesh)for(const m of [].concat(o.material))m.stencilWrite=false;
      });
    }
    let stamp=0;
    function sample(now){
      if(t!==S.photo?.trail || results.done){rt.dispose();return;}
      requestAnimationFrame(sample);
      if(now-stamp<(kind==="actor"?80:145)||!avatar.visible)return;
      stamp=now;
      const meshes=[];
      if(kind==='actor'){
        meshes.push(S.photo.hero.o);
      }else t.scene.traverse(o=>{
        if(o.isInstancedMesh && (o.geometry.type==='CylinderGeometry' ||
          o.geometry.type==='IcosahedronGeometry' && o.geometry.parameters.detail===1))meshes.push(o);
      });
      if(!meshes.length)throw new Error('Missing occluding geometry');
      const visible=meshes.map(m=>m.visible);
      const map=renderer.shadowMap,auto=map.autoUpdate,old=renderer.getRenderTarget();
      map.autoUpdate=false;renderer.setRenderTarget(rt);
      try{
        for(let i=0;i<4;i++){
          meshes.forEach((m,j)=>m.visible=i<2 && visible[j]);
          avatar.visible=i%2===0;
          renderer.setRenderTarget(rt);renderer.render(t.scene,camera);
          // Read the resolved colour texture, not the multisampled draw buffer.
          renderer.setRenderTarget(old);
          renderer.readRenderTargetPixels(rt,0,0,w,h,images[i]);
        }
      }finally{
        avatar.visible=true;meshes.forEach((m,j)=>m.visible=visible[j]);
        renderer.setRenderTarget(old);map.autoUpdate=auto;
      }
      const diff=(a,b,i)=>Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
      let n=0,lost=0;
      for(let i=0;i<images[0].length;i+=4){
        if(diff(images[2],images[3],i)<35)continue;
        n++;
        if(diff(images[0],images[1],i)<5)lost++;
      }
      if(n<60)return;
      results.total+=n;results.lost+=lost;results.samples++;
      if(lost/n>.04)results.blocked++;
      if(lost/n>.24)results.severe++;
      if(lost/n>results.max){
        results.max=lost/n;
        results.where=valley.walker.pos.clone().sub(t.zero).toArray();
        results.yaw=S.yaw;
      }
    }
    requestAnimationFrame(sample);
  },{kind,baseline:!!process.env.BASELINE});
}
module.exports={measureSight};
