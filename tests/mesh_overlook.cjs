// Isolate the near crowns on the current draw. Keep the same depth,
// character, weather and shadow map. Resolve hit instances back to stems.
async function overlook(p){
  return p.evaluate(()=>{
    const {S,THREE:T,app:{renderer,camera}}=valley,t=S.photo.trail;
    const slot=t.slots.get(t.index),g=slot.cell.terrain;
    const canopy=slot.group.children.filter(o=>o.name==='Crown and twigs');
    const records=g.treeSurvey,roots=new Map(),mat=new T.Matrix4();
    const key=(x,y,z)=>[x,y,z].map(k=>k.toFixed(3)).join('/');
    for(const tree of records){
      const x=tree[0],z=tree[2];
      const found=g.landmarks.find(m=>m.kind==='tree' && Math.hypot(m.x-x,m.z-z)<.001);
      const placed=g.woods.find(m=>Math.hypot(m.x-x,m.z-z)<.001);
      const root={x,z,y:tree[1],kind:found?'measured':placed?.generated?'stand':'scatter',rays:0};
      for(let i=10;i<tree.length;i+=10)roots.set(key(...tree.subarray(i,i+3)),root);
    }
    const blocked=new Set(),ray=new T.Raycaster();
    const w=195,h=422,target=new T.WebGLRenderTarget(w,h,{stencilBuffer:true});
    target.texture.colorSpace=T.SRGBColorSpace;
    const prior=renderer.getRenderTarget(),map=renderer.shadowMap,auto=map.autoUpdate,dirty=map.needsUpdate;
    const old=canopy.map(m=>m.visible);
    const read=on=>{
      for(const [i,m] of canopy.entries())m.visible=on && old[i];
      const frame=new Uint8Array(w*h*4);
      renderer.setRenderTarget(target);renderer.render(t.scene,camera);
      renderer.readRenderTargetPixels(target,0,0,w,h,frame);
      return frame;
    };
    try{
      map.autoUpdate=map.needsUpdate=false;
      const full=read(true),clear=read(false);
      let crown=0,centre=0,view=0,hit=0;
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const k=(j*w+i)*4;
        const d=Math.max(...[0,1,2].map(c=>Math.abs(full[k+c]-clear[k+c])));
        if(d>12)crown++;
        if(i>w*.27 && i<w*.73 && j>h*.27 && j<h*.68){
          centre++;
          if(d>12)view++;
        }
      }
      for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
        ray.setFromCamera({x:i*.17,y:j*.15},camera);
        ray.far=16;
        const first=ray.intersectObjects(canopy,false).find(o=>o.object.geometry.type==='IcosahedronGeometry');
        if(!first)continue;
        first.object.getMatrixAt(first.instanceId,mat);
        const a=mat.elements,trunk=roots.get(key(a[12],a[13],a[14]));
        if(!trunk)continue;
        trunk.rays++;blocked.add(trunk);hit++;
      }
      return {all:crown/(w*h),fraction:view/centre,view,centre,hit,trees:[...blocked],
        n:records.length,from:t.localEye.clone().sub(slot.group.position).toArray(),pitch:S.pitch,yaw:S.yaw,third:S.third};
    }finally{
      canopy.forEach((m,i)=>m.visible=old[i]);renderer.setRenderTarget(prior);
      target.dispose();map.autoUpdate=auto;map.needsUpdate=dirty;
    }
  });
}
module.exports={overlook};
