// Compare camera positions within one frozen pose. Each trial uses the
// same skin, light, visibility and shadow map. Nothing is read back from
// the player in the normal render loop.
async function framing(p){
  return p.evaluate(()=>{
    const {S,walker,THREE:T,app:{renderer,camera}}=valley;
    const t=S.photo.trail,h=t.companion,body=S.photo.traveler;
    const pos=walker.pos,side=new T.Vector3(Math.cos(S.yaw),0,-Math.sin(S.yaw));
    const forward=new T.Vector3(side.z,0,-side.x);
    const prior=renderer.getRenderTarget(),shadow=renderer.shadowMap,auto=shadow.autoUpdate,dirty=shadow.needsUpdate;
    const alpha=h.sight.value,sign=body.shoulder,w=156,b=338;
    const target=new T.WebGLRenderTarget(w,b,{stencilBuffer:true});
    target.texture.colorSpace=T.SRGBColorSpace;
    const rig=camera.clone(false);
    camera.getWorldPosition(rig.position);camera.getWorldQuaternion(rig.quaternion);
    const eye=rig.position.clone(),lateral=eye.clone().sub(pos).dot(side);
    const delta=h.o.position.clone().sub(pos);
    const metrics={third:S.third,sign,mix:t.pairMix,armMix:t.shoulderMix,side:lateral,x:delta.dot(side),ahead:delta.dot(forward),y:delta.y,
      yaw:S.yaw,turn:h.turn,arm:t.cameraEase,elevation:t.elevation,size:h.size,alpha,views:[]};
    const read=value=>{
      h.sight.value=value;
      const image=new Uint8Array(4*w*b);
      renderer.setRenderTarget(target);renderer.render(t.scene,rig);
      renderer.readRenderTargetPixels(target,0,0,w,b,image);
      return image;
    };
    const scan=(label,x,zoom=1)=>{
      rig.position.copy(eye).addScaledVector(side,x-lateral);
      rig.zoom=camera.zoom*zoom;rig.updateProjectionMatrix();
      rig.updateMatrixWorld(true);
      const ref=read(0),full=read(alpha);
      const feet=pos.clone().project(rig),head=pos.clone().add(new T.Vector3(0,1.5,0)).project(rig);
      let hit=0,centre=0,all=0,sx=0,sy=0;
      for(let y=0;y<b;y++)for(let i=0;i<w;i++){
        const j=4*(y*w+i);
        const pet=Math.max(...[0,1,2].map(k=>Math.abs(full[j+k]-ref[j+k])))>14;
        if(pet){all++;sx+=i;sy+=y;}
        if(Math.abs(i-w/2)<w*.15 && y>b*.18 && y<b*.54){
          centre++;if(pet)hit++;
        }
      }
      metrics.views.push([label,hit/centre,all/(w*b),sx/(all||1)/w,sy/(all||1)/b,
        head.x,feet.x,feet.y]);
    };
    try{
      shadow.autoUpdate=shadow.needsUpdate=false;
      scan('live',lateral);
      if(S.third){
        scan('ordinary',sign*(-eye.clone().sub(pos).dot(forward))*.30/2.24);
        scan('inside',sign*.14);
        scan('outside',sign*.62);
        scan('wide',lateral,.86);
      }
      return metrics;
    }finally{
      h.sight.value=alpha;renderer.setRenderTarget(prior);target.dispose();
      shadow.autoUpdate=auto;shadow.needsUpdate=dirty;
    }
  });
}
module.exports={framing};
