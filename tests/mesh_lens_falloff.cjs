// Compare the same pose four times. Isolate the guide by removing only
// its colour pass, with the shadow map and the walker's stencil kept.
const assert=require('node:assert/strict');
async function watchLens(p){
  await p.evaluate(()=>{
    const {S,app:{renderer,camera},THREE:T}=valley,t=S.photo.trail,h=t.companion;
    const w=240,b=Math.round(w/camera.aspect);
    const target=new T.WebGLRenderTarget(w,b,{stencilBuffer:true});
    target.texture.colorSpace=T.SRGBColorSpace;
    const stats=window.lensTest={frames:0,pixels:0,restored:0,soft:0,loss:0,prior:0};
    const draw=(value,range)=>{
      Object.assign(h.sight,{value,range});
      renderer.setRenderTarget(target);renderer.render(t.scene,camera);
      const pixels=new Uint8Array(w*b*4);
      renderer.readRenderTargetPixels(target,0,0,w,b,pixels);
      return pixels;
    };
    let when=0;
    function tick(time){
      if(S.photo?.trail!==t||stats.done||stats.frames>=18){target.dispose();return;}
      requestAnimationFrame(tick);
      const {value,range}=h.sight;
      if(!S.third||!h.o.visible||!range||value>.88||time<when)return;
      when=time+110;
      const map=renderer.shadowMap,{autoUpdate,needsUpdate}=map,last=renderer.getRenderTarget();
      try{
        map.autoUpdate=map.needsUpdate=false;
        const ref=draw(0,0),solid=draw(1,0),all=draw(value,0),live=draw(value,range);
        for(let i=0;i<ref.length;i+=4){
          const loss=a=>Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-solid[i+k])));
          if(loss(ref)<25 || loss(all)<6)continue;
          stats.pixels++;stats.prior+=loss(all);stats.loss+=loss(live);
          if(loss(live)<=2)stats.restored++;
          if(loss(live)>=.8*loss(all))stats.soft++;
        }
        stats.frames++;
      }finally{
        Object.assign(h.sight,{value,range});Object.assign(map,{autoUpdate,needsUpdate});
        renderer.setRenderTarget(last);
      }
    }
    requestAnimationFrame(tick);
  });
  return async()=>{
    const m=await p.evaluate(()=>{lensTest.done=true;return lensTest;});
    console.log('lens pixels',JSON.stringify(m));
    assert(m.frames && m.pixels>500 && m.loss<m.prior && m.restored>0 && m.soft>0);
  };
}
module.exports={watchLens};
