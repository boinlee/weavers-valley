// Compare two depth passes from one pose. Only the board, its lettering
// and the other solid surfaces differ. A boot hidden behind the hood
// doesn't count as an occlusion caused by the environment.
async function boardMask(p){
  return p.evaluate(()=>{
    const {THREE:T,S,walker,app:{camera,renderer}}=valley,t=S.photo.trail;
    const root=S.photo.traveler.root,body=S.photo.traveler.body;
    const base=t.active.terrain.group;
    const w=camera.aspect<1?390:944,h=Math.round(w/camera.aspect);
    const prior=renderer.getRenderTarget(),target=new T.WebGLRenderTarget(w,h);
    const palette=[0,0xff0000,0x00ff00,0x0000ff,0xffff00].map(color=>new T.MeshBasicMaterial({color}));
    const scene=new T.Scene(),walls=new T.Group();
    scene.background=new T.Color(0);scene.add(walls);
    const region=m=>{
      if(m.parent===root)return m.geometry.type==='SphereGeometry'?4:2;
      if(m.parent===body && m.position.y>.635)return 1;
      if(m.parent===body && m.position.z>.135 && m.position.y<.565)return 3;
      return 2;
    };
    const add=(node,parent,idx)=>{
      const mesh=new T.Mesh(node.geometry,palette[idx]);
      mesh.matrixAutoUpdate=false;mesh.matrix.copy(node.matrixWorld);parent.add(mesh);
    };
    root.traverseVisible(m=>{if(m.isMesh && m.material.depthWrite)add(m,scene,region(m));});
    for(const name of ['Rock, fence and trunk surfaces','Pass destinations'])add(base.getObjectByName(name),walls,0);
    const render=visible=>{
      walls.visible=visible;
      renderer.setRenderTarget(target);renderer.render(scene,camera);
      const bytes=new Uint8Array(w*h*4);
      renderer.readRenderTargetPixels(target,0,0,w,h,bytes);
      return bytes;
    };
    try{
      const before=render(false),after=render(true),pixels=[0,0,0,0,0],hidden=[0,0,0,0,0];
      let left=w,right=0,bottom=h,top=0;
      let sx=0,sy=0,sxx=0,syy=0,sxy=0;
      for(let i=0;i<w*h;i++){
        const j=i*4,k=before[j]?(before[j+1]?4:1):before[j+1]?2:before[j+2]?3:0;
        if(!k)continue;
        pixels[k]++;pixels[0]++;
        if(!(after[j]||after[j+1]||after[j+2])){hidden[k]++;hidden[0]++;}
        const x=i%w,y=Math.floor(i/w);
        if(k===1){sx+=x;sy+=y;sxx+=x*x;syy+=y*y;sxy+=x*y;}
        left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);
      }
      const pos=walker.pos.clone().sub(t.zero),eye=t.localEye.clone().sub(walker.pos);
      const r=x=>+x.toFixed(4);
      // Principal axes of the projected hood. The ratio remains stable
      // if a different screen size or a wider field scales both axes.
      const n=Math.max(1,pixels[1]);
      const xx=sxx/n-(sx/n)**2,yy=syy/n-(sy/n)**2,xy=sxy/n-(sx/n)*(sy/n);
      const gap=Math.hypot(xx-yy,2*xy);
      const stretch=Math.sqrt((xx+yy+gap)/Math.max(.001,xx+yy-gap));
      return {pixels,hidden,stretch:r(stretch),occlusion:r(hidden[0]/pixels[0]),bounds:[left/w,1-top/h,right/w,1-bottom/h].map(r),
        eye:eye.toArray().map(r),pos:pos.toArray().map(r),yaw:r(S.yaw),up:r(t.elevation),
        zoom:r(camera.zoom),down:r(Math.asin(-camera.getWorldDirection(new T.Vector3()).y)*180/Math.PI)};
    }finally{
      renderer.setRenderTarget(prior);target.dispose();palette.forEach(m=>m.dispose());
    }
  });
}
module.exports={boardMask};
