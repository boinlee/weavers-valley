// Compare a moving prop in isolation or the full yard at the original
// perspective. Seeking the comparison video never advances the live film.
import * as THREE from 'three';
import { applyPropPose } from './terrain.js';

// Keep the lines on the original frame separate from the positions of
// the actual rods. Clip the projected rods to their checked intervals.
function frameEvidence(trail,camera,output,source){
  const {active}=trail,site=active.info.landscape.playground;
  const swing=active.terrain.landmarks.find(o=>o.kind==='swing' && o.registered);
  if(!site || !swing)return;
  const {width:w,height:h}=output;
  const base=trail.slots.get(trail.index).group.position;
  const project=point=>{
    const p=point.clone().add(base).project(camera);
    return [(p.x+1)*w/2,(1-p.y)*h/2];
  };
  const {feet,tops,braces}=swing;
  const order=site.truss.side>0?[0,2,3,1]:[1,3,2,0];
  const rods=order.map((k,i)=>[feet[k],tops[i===1||i===2?1:0]]);
  rods.push(braces[0],tops);
  const raw=source.getContext('2d'),model=output.getContext('2d');
  const saved=[raw,model].map(ctx=>ctx.getImageData(0,0,w,h));
  const mint='#80ffe0',amber='#ffbe56';
  function path(ctx,color,draw){
    ctx.save();ctx.lineCap='round';ctx.beginPath();draw();
    ctx.strokeStyle='#15273dda';ctx.lineWidth=7;ctx.stroke();
    ctx.strokeStyle=color;ctx.lineWidth=3;ctx.stroke();ctx.restore();
  }
  function stroke(ctx,a,b){
    path(ctx,mint,()=>{ctx.moveTo(...a);ctx.lineTo(...b);});
  }
  return show=>{
    if(!show){
      raw.putImageData(saved[0],0,0);model.putImageData(saved[1],0,0);
      return;
    }
    for(const [i,rod] of rods.entries()){
      const q=site.members[i].check.pixel;
      const sample=[q.slice(0,2),q.slice(2)];
      stroke(raw,...sample);
      const [a,b]=rod.map(project),dx=b[0]-a[0],dy=b[1]-a[1];
      const closest=([x,y])=>{
        const t=THREE.MathUtils.clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy),0,1);
        return [a[0]+t*dx,a[1]+t*dy];
      };
      stroke(model,...sample.map(closest));
    }
    for(const [i,q] of feet.entries()){
      path(model,swing.contacts[i]?mint:amber,()=>model.arc(...project(q),8,0,Math.PI*2));
    }
  };
}

export function propView(trail,item,dialog,split,referenceView){
  const {renderer,active}=trail;
  const profile=item.source.tracking.profile;
  const pose=dialog.querySelector('#comparePose'),slider=pose.querySelector('input');
  const readout=pose.querySelector('output'),turn=dialog.querySelector('#compareTurn');
  const view=dialog.querySelector('#compareView'),choices=dialog.querySelector('#compareChoices');
  const output=view.querySelector('canvas'),original=view.querySelector('img');
  const source=view.querySelector('#comparePixels'),msg=dialog.querySelector('#compareMessage');
  const layout=dialog.querySelector('#compareBoards'),board=active.terrain.board;
  const title=dialog.querySelector('#compareTitle');
  const video=document.createElement('video');
  const w=800,h=450;
  const model=new THREE.Mesh(item.model.geometry.clone(),item.model.material);
  const scene=new THREE.Scene();
  scene.background=new THREE.Color(0xdbc8ac);
  const light=new THREE.DirectionalLight(0xffe0b3,2.2);
  light.position.set(3,5,2);
  scene.add(new THREE.HemisphereLight(0xf6faff,0xffdfca,2.1),light,model);
  const target=new THREE.WebGLRenderTarget(w,h,{samples:2});
  target.texture.colorSpace=THREE.SRGBColorSpace;
  const rgba=new Uint8Array(w*h*4);
  output.width=source.width=w;output.height=source.height=h;
  const ctx=output.getContext('2d'),image=ctx.createImageData(w,h);
  let camera,crop,index=0,side=0,closed=false,full=false,markFrame;
  const layoutHint=board && '널빤지 이음새 '+board.plane.seams.length+'개로 시점을 맞췄어요. 3D에서 주인공을 잠시 숨겼어요.';
  // Render the actual walking terrain from the inferred deck camera.
  // Use a rest-pose copy for this render only. The live positions,
  // animation clock and collision tree are untouched.
  function whole(){
    const {width,height}=board.camera;
    const [x,y,bw,bh]=item.source.box;
    const [u,v,du,dv]=profile.rect;
    const sx=video.videoWidth*du/bw,sy=video.videoHeight*dv/bh;
    source.width=width;source.height=height;
    source.getContext('2d').drawImage(video,video.videoWidth*u-x*sx,video.videoHeight*v-y*sy,
      width*sx,height*sy,0,0,width,height);
    const live=item.model.geometry;
    try{
      applyPropPose(item,model.geometry,item.frames[0].slice(1));
      item.model.geometry=model.geometry;
      const viewCamera=referenceView(trail,output,null,null,true);
      markFrame=frameEvidence(trail,viewCamera,output,source);
    }finally{item.model.geometry=live;}
    title.textContent='마루와 마당의 배치';
    msg.textContent=layoutHint;
    output.setAttribute('aria-label','마루와 물체가 놓인 3D 마당');
    layout.textContent='움직임 보기';
    pose.hidden=true;turn.hidden=!markFrame;
    if(markFrame){
      turn.textContent='그네 단서';
      turn.setAttribute('aria-pressed','false');
    }
    split(50);
  }
  function draw(){
    if(closed||!camera)return;
    applyPropPose(item,model.geometry,item.frames[index].slice(1));
    model.rotation.y=side*Math.PI/2;
    const prior=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(target);
      renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,w,h,rgba);
    }finally{
      renderer.setRenderTarget(prior);
    }
    for(let j=0;j<h;j++)image.data.set(rgba.subarray(j*w*4,(j+1)*w*4),(h-1-j)*w*4);
    ctx.putImageData(image,0,0);
    readout.value=(index+1)+' / '+item.frames.length;
    slider.setAttribute('aria-valuetext',(index+1)+'번째 자세');
    output.setAttribute('aria-label','3D 물체 '+['앞면','옆면','뒷면'][side]);
    turn.textContent=['옆면 보기','뒷면 보기','앞면 보기'][side];
    msg.textContent=side?'두께와 뒷면은 추정했어요. ‘반씩 보기’를 누르면 같은 순간의 원본도 볼 수 있어요.':
      '왼쪽은 원본 영상, 오른쪽은 같은 순간의 3D예요. 아래에서 자세를 바꿔 보세요.';
  }
  function seek(){
    video.currentTime=active.film.from+profile.time[slider.valueAsNumber]+.002;
  }
  function fail(){
    if(!closed)msg.textContent='이 구간의 영상을 불러오지 못했어요. 닫고 산책을 계속할 수 있어요.';
  }
  dialog.querySelector('#compareTitle').textContent='영상 속 움직임과 3D';
  msg.textContent='영상에서 같은 순간을 찾고 있어요.';
  slider.min=0;slider.max=item.frames.length-1;slider.value=0;
  slider.oninput=seek;
  layout.onclick=()=>{
    full=!full;
    if(full){
      slider.value=0;
      if(!video.seeking && index===0)whole();
      else seek();
    }else{
      output.width=source.width=w;output.height=source.height=h;
      markFrame=null;turn.removeAttribute('aria-pressed');
      turn.hidden=pose.hidden=false;side=0;
      title.textContent='영상 속 움직임과 3D';
      layout.textContent='마루 배치';
      split(50);seek();
    }
  };
  turn.onclick=()=>{
    if(full){
      if(!markFrame)return;
      const on=turn.getAttribute('aria-pressed')!=='true';
      markFrame(on);turn.setAttribute('aria-pressed',String(on));
      msg.textContent=on?'민트색 선은 세 화면에서 확인한 구간이에요. 금색 원은 3D에서 추정한 받침이에요.':layoutHint;
      return;
    }
    side=(side+1)%3;split(side?0:50);draw();
  };
  video.muted=true;video.playsInline=true;video.preload='auto';
  video.onloadedmetadata=()=>{
    const sw=video.videoWidth,sh=video.videoHeight;
    const [x,y,bw,bh]=profile.rect.map((v,k)=>v*(k%2?sh:sw));
    const cy=y+bh/2,cx=x+bw/2;
    const height=Math.min(sh,sw*h/w,Math.max(bh*1.24,bw*1.3*h/w)),width=height*w/h;
    const left=THREE.MathUtils.clamp(cx-width/2,0,sw-width);
    const top=THREE.MathUtils.clamp(cy-height/2,0,sh-height);
    crop=[left,top,width,height];
    const [mx,my,base]=item.source.mesh.uv,px=mx/bw,py=my/bh;
    const zero=y+bh*(1-base);
    camera=new THREE.OrthographicCamera((left-cx)*px,(left+width-cx)*px,
      (zero-top)*py,(zero-top-height)*py,.01,15);
    camera.position.z=6;
    seek();
  };
  video.onerror=fail;
  video.onseeked=()=>{
    if(closed||video.seeking||!camera)return;
    if(Math.abs(video.currentTime-active.film.from-profile.time[slider.valueAsNumber])>.015)return;
    index=slider.valueAsNumber;
    if(full){whole();return;}
    source.getContext('2d').drawImage(video,...crop,0,0,w,h);
    draw();
    if(view.hidden){
      original.hidden=true;
      layout.hidden=!board;
      layout.textContent='마루 배치';
      view.hidden=choices.hidden=source.hidden=turn.hidden=pose.hidden=false;
      split(50);slider.focus({preventScroll:true});
    }
  };
  video.src=active.film.src;
  return ()=>{
    closed=true;
    video.onloadedmetadata=video.onerror=video.onseeked=null;
    video.removeAttribute('src');video.load();
    slider.oninput=turn.onclick=layout.onclick=null;
    markFrame=null;turn.removeAttribute('aria-pressed');
    layout.hidden=true;
    turn.hidden=pose.hidden=true;
    target.dispose();model.geometry.dispose();
  };
}
