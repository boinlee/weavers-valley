// Re-render the same pose with each body independently hidden. The
// traveler's depth stencil also counts as cover. Keep shadows constant.
async function readView(p,name){
  const r=await p.evaluate(name=>{
    const {S,app:{renderer,camera},THREE:T,walker}=valley,t=S.photo.trail,
      h=t.companion||S.photo.hero,root=S.photo.traveler.root;
    const w=camera.aspect<1?208:410,b=Math.round(w/camera.aspect);
    const target=new T.WebGLRenderTarget(w,b,{stencilBuffer:true});
    target.texture.colorSpace=T.SRGBColorSpace;
    const last=renderer.getRenderTarget(),shadow=renderer.shadowMap,{autoUpdate,needsUpdate}=shadow;
    const {value,range}=h.sight,visible=root.visible;
    function render(show,avatar){
      root.visible=avatar;h.sight.value=show;
      const a=new Uint8Array(w*b*4);
      renderer.setRenderTarget(target);renderer.render(t.scene,camera);
      renderer.readRenderTargetPixels(target,0,0,w,b,a);
      return a;
    }
    try{
      shadow.autoUpdate=shadow.needsUpdate=false;
      const clear=render(0,false),alone=render(value,false);
      const base=visible?render(0,true):clear,both=visible?render(value,true):alone;
      const hit=(a,b,i)=>Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>=10;
      let figure=0,seen=0,lost=0,path=0,n=0,reticle=0,centre=0,upper=0,covered=0;
      let lo=b,hi=0;
      for(let j=0;j<w*b;j++)if(hit(clear,alone,j*4)){
        const y=Math.floor(j/w);lo=Math.min(lo,y);hi=Math.max(hi,y);
      }
      for(let j=0;j<w*b;j++){
        const x=(j%w+.5)/w,y=(Math.floor(j/w)+.5)/b;
        const pet=hit(clear,alone,j*4),live=hit(base,both,j*4);
        if(live)seen++;
        if(pet){
          figure++;if(!live)lost++;
          if(Math.floor(j/w)>=lo+.64*(hi-lo)){upper++;if(!live)covered++;}
        }
        if(Math.abs(x-.5)<.15 && y>.18 && y<.54){n++;if(live)path++;}
        if(Math.abs(x-.5)<.08 && Math.abs(y-.5)<.09){reticle++;if(live)centre++;}
      }
      const q=h.o.position.clone().sub(walker.pos);
      const pos=h.pos.clone().sub(t.zero);
      const anchors=h.eyes?.anchors??[];
      const eyes=anchors.map(i=>{
        const v=h.feet.mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(h.feet.mesh.matrixWorld);
        const lens=camera.getWorldPosition(new T.Vector3()),ray=new T.Raycaster(lens,v.clone().sub(lens).normalize(),0,lens.distanceTo(v));
        const behind=visible && ray.intersectObject(S.photo.traveler.body,true).length>0;
        v.project(camera);
        return [v.x,v.y,behind];
      });
      const ext=[Infinity,-Infinity,Infinity,-Infinity];
      for(const {m} of h.contacts){
        const v=new T.Vector3();
        for(let i=0;i<m.geometry.attributes.position.count;i++){
          m.getVertexPosition(i,v).applyMatrix4(m.matrixWorld).project(camera);
          ext[0]=Math.min(ext[0],v.x);ext[1]=Math.max(ext[1],v.x);
          ext[2]=Math.min(ext[2],v.y);ext[3]=Math.max(ext[3],v.y);
        }
      }
      return {name,third:S.third,ext,zoom:camera.zoom,figure,seen,lost,upper,covered,path:path/n,aim:centre/reticle,fill:seen/(w*b),
        alpha:value,range,eyes,side:S.photo.traveler.shoulder,pos:[pos.x,pos.z],offset:q.toArray(),size:h.size,yaw:S.yaw,pitch:S.pitch};
    }finally{
      root.visible=visible;h.sight.value=value;
      Object.assign(shadow,{autoUpdate,needsUpdate});
      renderer.setRenderTarget(last);target.dispose();
    }
  },name);
  console.log('view',JSON.stringify(r));
  return r;
}
module.exports={readView};
