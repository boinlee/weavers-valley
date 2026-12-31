// Measure only in the test tab. Project the hood and boots every frame,
// then compare the same pose with and without the player in the image.
const assert=require('node:assert/strict');
async function watch(p){
  await p.evaluate(()=>{
    const {S,THREE:T}=valley,t=S.photo.trail;
    const {traveler}=S.photo,pt=new T.Vector3(),mat=new T.Matrix4(),dir=new T.Vector3();
    const parts=[traveler.hood,...traveler.legs.map(leg=>leg.foot)];
    const out=window.pierView={frames:0,steep:0,crop:0,high:-90,edge:-1};
    function tick(){
      if(t!==S.photo.trail || out.done)return;
      const cam=t.walkCamera,down=Math.asin(-cam.getWorldDirection(dir).y)*180/Math.PI;
      out.frames++;
      out.high=Math.max(out.high,down);
      if(down>=60)out.steep++;
      let edge=-1;
      if(!S.third){requestAnimationFrame(tick);return;}
      for(const foot of parts){
        const positions=foot.geometry.attributes.position;
        mat.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse).multiply(foot.matrixWorld);
        for(let j=0;j<positions.count;j++){
          pt.fromBufferAttribute(positions,j).applyMatrix4(mat);
          edge=Math.max(edge,-pt.y,Math.abs(pt.x));
        }
      }
      if(edge>1){
        out.crop++;
        if(!out.worst || edge>out.edge)out.worst=[valley.S.yaw,t.elevation,down,t.postSlide,cam.zoom,edge];
      }
      out.edge=Math.max(out.edge,edge);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const measure=async name=>{
    if(!['beside','under'].includes(name))return;
    const result=await p.evaluate(key=>{
      const {S,THREE:T,app:{camera,renderer}}=valley,t=S.photo.trail,r=S.photo.traveler.root;
      const w=320,h=Math.round(w/camera.aspect),target=new T.WebGLRenderTarget(w,h,{stencilBuffer:true});
      target.texture.colorSpace=T.SRGBColorSpace;
      const prior=renderer.getRenderTarget(),sun=renderer.shadowMap,auto=sun.autoUpdate,dirty=sun.needsUpdate;
      const read=value=>{
        r.visible=value;renderer.setRenderTarget(target);renderer.render(t.scene,camera);
        const buf=new Uint8Array(w*h*4);renderer.readRenderTargetPixels(target,0,0,w,h,buf);return buf;
      };
      const visible=r.visible;
      try{
        sun.autoUpdate=sun.needsUpdate=false;
        const without=read(false),full=read(true);
        let xmin=w,xmax=0,ymin=h,ymax=0,covered=0,path=0,center=0;
        for(let j=0;j<h;j++)for(let i=0;i<w;i++){
          const k=(j*w+i)*4,y=h-1-j;
          const region=Math.abs(i/w-.5)<.15 && y/h>.18 && y/h<.54;
          if(region)path++;
          if(Math.max(Math.abs(full[k]-without[k]),Math.abs(full[k+1]-without[k+1]),Math.abs(full[k+2]-without[k+2]))>14){
            if(region)center++;
            xmin=Math.min(i,xmin);xmax=Math.max(i,xmax);ymin=Math.min(y,ymin);ymax=Math.max(y,ymax);covered++;
          }
        }
        const frac=x=>+x.toFixed(4);
        const image={area:frac(covered/(w*h)),path:frac(center/path),height:frac((ymax-ymin+1)/h),left:frac(xmin/w),right:frac(xmax/w),top:frac(ymin/h),bottom:frac(ymax/h),zoom:frac(camera.zoom)};
        const down=Math.asin(-camera.getWorldDirection(new T.Vector3()).y)*180/Math.PI;
        return {key,image,down:frac(down)};
      }finally{r.visible=visible;sun.autoUpdate=auto;sun.needsUpdate=dirty;renderer.setRenderTarget(prior);target.dispose();}
    },name);
    console.log('frame',JSON.stringify(result));
    const {down,image}=result;
    assert(down<(name==='beside'?45:55),name);
    assert(image.path<.09 && image.height>.16 && image.height<.41,name);
  };
  const check=async()=>{
    const result=await p.evaluate(()=>{pierView.done=true;return pierView;});
    console.log('view',JSON.stringify(result));
    assert(result.frames>0 && result.steep/result.frames<.055);
    assert.equal(result.crop,0);
  };
  return {measure,check};
}
module.exports={watch};
