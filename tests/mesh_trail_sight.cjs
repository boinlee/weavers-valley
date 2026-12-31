// Re-render a turn with the same animation pose, lighting, geometry and
// shadows. Count pixels covered by the companion and by it alone.
async function trailSight(p) {
  return p.evaluate(()=>{
    const {S,app:{renderer,camera},THREE:T,walker}=valley;
    const t=S.photo.trail,h=t.companion;
    const value=h.sight.value,map=renderer.shadowMap,auto=map.autoUpdate;
    const prior=renderer.getRenderTarget(),w=156,b=338;
    const target=new T.WebGLRenderTarget(w,b,{stencilBuffer:true});
    target.texture.colorSpace=T.SRGBColorSpace;
    const read=a=>{
      h.sight.value=a;
      const pixels=new Uint8Array(w*b*4);
      renderer.setRenderTarget(target);renderer.render(t.scene,camera);
      renderer.readRenderTargetPixels(target,0,0,w,b,pixels);
      return pixels;
    };
    try{
      map.autoUpdate=false;
      const ref=read(0),visible=read(value),solid=value===1?visible:read(1);
      const delta=(arr,i)=>Math.max(Math.abs(ref[i]-arr[i]),Math.abs(ref[i+1]-arr[i+1]),Math.abs(ref[i+2]-arr[i+2]));
      let all=0,cover=0,centre=0,route=0,full=0,us=0,them=0;
      for(let y=0;y<b;y++)for(let x=0;x<w;x++){
        const i=(y*w+x)*4,hit=delta(visible,i)>14,whole=delta(solid,i)>14;
        all++;if(whole)full++;if(hit)cover++;
        if(Math.abs(x-w/2)<w*.15 && y>b*.18 && y<b*.54){
          centre++;if(hit)route++;
          us+=delta(visible,i);them+=delta(solid,i);
        }
      }
      const q=h.pos.clone().sub(walker.pos);
      return {all:cover/all,solid:full/all,path:route/centre,alpha:value,energy:us/Math.max(1,them),
        offset:[q.x,q.z],goal:[h.guide.goal?.x-walker.pos.x,h.guide.goal?.z-walker.pos.z],
        size:h.size,dist:t.localEye.distanceTo(h.o.position),yaw:S.yaw,third:S.third};
    }finally{
      h.sight.value=value;map.autoUpdate=auto;
      renderer.setRenderTarget(prior);target.dispose();
    }
  });
}
module.exports={trailSight};
