// Render the real, already assembled meshes once from the estimated camera.
// Keep the walking camera, actor mixer, terrain window and player untouched.
import * as THREE from 'three';
import { propView } from './propview.js';

// Draw a paired observation in image coordinates and at the same X/Z
// on the final walking triangles. In 3D the existing depth buffer hides
// samples behind the actor, props and the foreground bank.
function groundSamples(cell,source,camera){
  const g=cell.terrain,{unit,originZ}=g.courtyard;
  const {width,height,fx,fy,pitch,eye}=cell.info.landscape.courtyard.camera;
  const points=[],gradients=[],radius=Math.max(4.5,width*.0056);
  source.width=width;source.height=height;
  const ctx=source.getContext('2d');
  ctx.fillStyle='#76edb2';ctx.strokeStyle='#153a3e';ctx.lineWidth=radius*.32;
  for(const [u,v,raw] of g.evidence.rays){
    const d=raw*unit/10000;
    const x=(u-width*.5)*d/(fx*(Math.cos(pitch)-Math.sin(pitch)*(v-height*.5)/fy));
    const z=originZ-d;
    const y=g.at(x,z);
    points.push(x,y,z);
    // A flat screen sprite cuts into the ground on its lower half. Give
    // its fragments the depth of a horizontal patch through the sample,
    // preserving the projected centre even on the nearest boards.
    const drop=.028+eye*unit-y;
    gradients.push(camera.near*camera.far/(camera.far-camera.near)*Math.cos(pitch)/(fy*Math.max(.1,drop)));
    ctx.beginPath();ctx.arc(u,v,radius*.83,0,Math.PI*2);ctx.fill();ctx.stroke();
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute('gradient',new THREE.Float32BufferAttribute(gradients,1));
  const material=new THREE.ShaderMaterial({
    depthWrite:false,toneMapped:false,uniforms:{diameter:{value:2*radius}},
    vertexShader:`
      uniform float diameter;
      attribute float gradient;
      varying float depthStep;
      void main(){
        depthStep=gradient;
        gl_PointSize=diameter;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform float diameter;
      varying float depthStep;
      void main(){
        float r=length(gl_PointCoord-.5);
        if(r>.5)discard;
        gl_FragDepth=gl_FragCoord.z+depthStep*((.5-gl_PointCoord.y)*diameter-1.);
        gl_FragColor=vec4(mix(vec3(.181,.847,.445),vec3(.0075,.042,.048),smoothstep(.31,.36,r)),1.);
        #include <colorspace_fragment>
      }`
  });
  const cloud=new THREE.Points(geometry,material);
  cloud.renderOrder=170;
  return cloud;
}

// The same camera model that levelled the walking surface also projects
// the fitted front. The unseen rear is never used for camera registration.
export function referenceSite(cell){
  const data=cell?.info?.landscape;
  if(cell?.terrain.courtyard && data?.courtyard?.camera)return data.courtyard;
  const moving=cell?.film?.src && cell.terrain?.extras?.find(item=>
    item.profile && item.source.tracking.profile.rect?.length===4 &&
    item.source.tracking.profile.time?.length===item.frames.length);
  return data?.outcrops?.find(item=>item.relief?.camera &&
    cell.terrain.landmarks.some(mark=>mark.kind==='outcrop' && mark.box===item.box))?.relief ??
    (data?.rail?.camera ? data.rail :
      (cell?.terrain?.sprigs?.length || cell?.terrain?.landmarks.some(m=>m.kind==='frostStone')) ? data.vertical : moving ? {moving,camera:cell.terrain.board?.camera} : null);
}

function postGroups(cell){
  const groups={west:[],east:[]};
  if(cell.info.landscape.rail?.camera){
    for(const line of cell.terrain.landmarks)if(line.oblique)
      for(const p of line.posts)if(p.contact)groups[p.x<0?'west':'east'].push(p);
  }
  return groups;
}

// Source coordinates and reprojected mesh coordinates are intentionally
// drawn separately. No guide is drawn beyond the observed boundary.
function frostMarks(source,output,crop,stone,camera,origin){
  function stroke(canvas,points){
    const c=canvas.getContext('2d');
    c.save();c.beginPath();c.lineJoin='round';
    for(const [x,y] of points)c.lineTo(canvas.width*x,canvas.height*y);
    c.strokeStyle='#132532';c.lineWidth=canvas.width*.008;c.stroke();
    c.strokeStyle='#ffdd62';c.lineWidth=canvas.width*.004;c.stroke();c.restore();
  }
  stroke(source,stone.profile.map(([u,v])=>[(u-crop.x)/crop.w,(v-crop.y)/crop.h]));
  const v=new THREE.Vector3();
  stroke(output,stone.ridge.map(p=>{
    v.fromArray(p).add(origin).project(camera);
    return [(1+v.x)*.5,(1-v.y)*.5];
  }));
}

function detailCrop(site,cell,posts,sprig){
  const {width:w,height:h}=site.camera;
  let x,y,dx,dy;
  if(sprig){
    const xs=sprig.pixels.map(q=>q[0]),ys=sprig.pixels.map(q=>q[1]);
    x=Math.min(...xs);y=Math.min(...ys);
    dx=Math.max(...xs)-x;dy=Math.max(...ys)-y;
  }else if(posts){
    const ends=posts.map(p=>p.pixel);
    x=Math.min(...ends.map(p=>p[0]));y=Math.min(...ends.map(p=>p[1]));
    dx=Math.max(...ends.map(p=>p[0]))-x;
    dy=Math.max(...posts.map(p=>Math.max(...p.contact.rows)))-y;
  }else [x,y,dx,dy]=cell.info.landscape.outcrops.find(o=>o.relief===site).box;
  const bed=!sprig && !posts && cell.terrain.landmarks.find(m=>m.kind==='stoneBed' && m.source.relief===site);
  if(bed){
    const start=x;
    x=Math.min(x,...bed.points.map(p=>p.col));
    dx=Math.max(start+dx,...bed.points.map(p=>p.col))-x;
  }
  const r=Math.min(1,Math.max(dx*(bed?1.36:1.7)/w,dy*(sprig?1.65:posts?1.3:2.8)/h,.18));
  return {x:THREE.MathUtils.clamp(x+dx*.5-w*r*.5,0,w*(1-r)),
    y:THREE.MathUtils.clamp(y+dy*.5-h*r*.5,0,h*(1-r)),w:w*r,h:h*r};
}

// These are registration marks, not decorations in the world. Project
// the true mesh bases separately from the image-space observations.
function postMarks(posts,crop,source,output,camera,origin){
  const mark=(canvas,x,y)=>{
    const ctx=canvas.getContext('2d'),r=canvas.width*.007;
    ctx.beginPath();ctx.arc(canvas.width*x,canvas.height*y,r,0,Math.PI*2);
    ctx.fillStyle='#76edb2';ctx.strokeStyle='#112b38';ctx.lineWidth=r*.36;ctx.fill();ctx.stroke();
  };
  for(const p of posts){
    const row=p.contact.rows.slice().sort((a,b)=>a-b)[1];
    mark(source,(p.contact.u-crop.x)/crop.w,(row-crop.y)/crop.h);
    const q=new THREE.Vector3(p.x,p.y,p.z).add(origin).project(camera);
    mark(output,(q.x+1)*.5,(1-q.y)*.5);
  }
}

// Only draw sections supported by the original fit. Reproject the
// estimated contacts onto the source, and the seated ones onto the mesh.
function rockMarks(source,output,site,mark,camera,origin,crop,check){
  // In the photograph, never bridge missing rows. On the right, draw
  // the actual vertices of the front wall, including the small bevel.
  function guide(canvas,points,sourceRows){
    const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    g.save();g.lineCap='round';g.lineJoin='round';g.beginPath();
    for(const [i,[x,y]] of points.entries()){
      const gap=!i || (sourceRows && (y-points[i-1][1])*crop.h>1.01);
      const u=x*w,v=y*h;
      if(gap){g.moveTo(u,v);g.lineTo(u,v+.01);}
      else g.lineTo(u,v);
    }
    g.lineWidth=w*.007;g.strokeStyle='#082633';g.stroke();
    g.lineWidth=w*.0037;g.strokeStyle='#69dcff';g.stroke();g.restore();
  }
  const q=new THREE.Vector3();
  function dot(canvas,x,y,z,top){
    q.set(x,y,z).add(origin).project(camera);
    const ctx=canvas.getContext('2d'),r=canvas.width*(innerWidth<=480 ? .0072 : .0058);
    ctx.save();ctx.translate((q.x+1)*canvas.width/2,(1-q.y)*canvas.height/2);
    ctx.beginPath();
    if(top){ctx.rotate(Math.PI/4);ctx.rect(-r*.84,-r*.84,r*1.68,r*1.68);}
    else ctx.arc(0,0,r,0,2*Math.PI);
    ctx.fillStyle=top?'#ffdd62':'#76edb2';ctx.fill();
    ctx.strokeStyle='#182b39';ctx.lineWidth=r*.36;ctx.stroke();ctx.restore();
  }
  for(const [i,p] of mark.rim.entries()){
    if(p.flank){
      const points=check?check.traces.find(t=>t.side===p.flank.side).points:p.flank.trace;
      guide(source,points.map(([u,v])=>[(u-crop.x)/crop.w,(v-crop.y)/crop.h]),true);
      guide(output,p.edge.map(([x,y,z])=>{
        q.set(x,y,z).add(origin).project(camera);
        return [(q.x+1)*.5,(1-q.y)*.5];
      }),false);
    }
    if(p.foot){
      dot(source,p.x,site.base[i],p.z,false);dot(output,p.x,p.y,p.z,false);
    }
    if(p.cap?.[6]>0){
      for(const canvas of [source,output])dot(canvas,p.cap[0],p.cap[1],p.cap[2],true);
    }
  }
}

// Compare the estimated crest to the final walking surface. On other
// frames the source diamonds are reprojected, not new measurements.
function bedMarks(bed,source,output,camera,origin){
  const q=new THREE.Vector3();
  for(const canvas of [source,output]){
    const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    g.save();
    for(const p of bed.points){
      q.set(p.x,canvas===source?p.y:p.ground,p.z).add(origin).project(camera);
      g.save();g.translate((q.x+1)*w/2,(1-q.y)*h/2);g.rotate(Math.PI/4);
      g.fillStyle='#ff9087';g.strokeStyle='#3f2430';g.lineWidth=w*.002;
      const a=w*.005;
      g.fillRect(-a,-a,2*a,2*a);g.strokeRect(-a,-a,2*a,2*a);g.restore();
    }
    g.restore();
  }
}

// Derive one set from the film angles and the other from the final
// triangle buffer. Only the angle can be verified in this view.
function ridgeMarks(mesh,model,source,output,camera){
  const pos=mesh.geometry.attributes.position,q=new THREE.Vector3();
  const {width:w,height:h,fx,fy}=model;
  const mark=(canvas,x,y,near)=>{
    const c=canvas.getContext('2d');
    c.beginPath();c.arc(x,y,w*.0041,0,Math.PI*2);
    c.fillStyle=near?'#ffdd62':'#76edb2';c.fill();
    c.lineWidth=1.5;c.strokeStyle='#112b38';c.stroke();
  };
  for(const [a,s,index,near] of mesh.geometry.userData.crests){
    mark(source,w/2+fx*Math.tan(a),h/2-fy*s/Math.cos(a),near);
    q.fromBufferAttribute(pos,index).applyMatrix4(mesh.matrixWorld).project(camera);
    mark(output,w*(1+q.x)/2,h*(1-q.y)/2,near);
  }
}

// Only mark short stretches with two-view evidence on the mesh. The
// original image is left unobstructed so the fit can be judged directly.
function highlightWires(canvas,wires,camera,origin){
  const ctx=canvas.getContext('2d'),v=new THREE.Vector3();
  ctx.save();
  ctx.beginPath();
  for(const {a,b,sag,bands} of wires){
    for(let j=0;j<9;j++){
      if(!(bands & (1<<j)))continue;
      for(let n=0;n<=3;n++){
        const t=.09+.82*(4*j+n)/35;
        v.lerpVectors(a,b,t);v.y-=4*sag*t*(1-t);
        v.add(origin).project(camera);
        const x=canvas.width*(1+v.x)*.5,y=canvas.height*(1-v.y)*.5;
        if(n===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
      }
    }
  }
  ctx.lineCap='round';
  ctx.strokeStyle='#402608c4';ctx.lineWidth=6;ctx.stroke();
  ctx.strokeStyle='#ffdd62';ctx.lineWidth=3.4;ctx.stroke();
  ctx.restore();
}

// These two small crops are optional. Load only after the comparison
// opens, without blocking the reference view or the walk itself.
async function ledgeViews(cell,site,signal){
  const response=await fetch('api/worlds/'+encodeURIComponent(cell.id)+'/rock-views.json',{signal});
  if(!response.ok)return;
  const data=await response.json(),land=cell.info.landscape;
  const {views,frames,sides,box}=data;
  const original=land.outcrops.find(o=>o.relief===site);
  // Serialized field order may change when a job is saved again.
  const same=(a,b)=>a===b || !!(a && b && typeof a==='object' && typeof b==='object' &&
    Array.isArray(a)===Array.isArray(b) && Object.keys(a).length===Object.keys(b).length &&
    Object.keys(a).every(k=>Object.hasOwn(b,k) && same(a[k],b[k])));
  const numbers=(a,n)=>Array.isArray(a) && a.length===n && a.every(Number.isFinite);
  if(land.seed!==data.seed || !same(site.frames,frames) || !same(box,original.box) ||
     !same(sides,site.flanks) || !Array.isArray(views) || views.length!==2)return;
  const {width:w,height:h}=site.camera;
  const images=await Promise.all(views.map(async(v,i)=>{
    if(v.frame!==frames[i+1] || !numbers(v.centre,3) || Math.hypot(...v.centre)>12 ||
       !Array.isArray(v.rotation) || v.rotation.length!==3 || !v.rotation.every(a=>numbers(a,3)) ||
       !Array.isArray(v.traces) || v.traces.length!==sides.length ||
       !sides.every((p,j)=>v.traces[j]?.side===p.side && Array.isArray(v.traces[j].points) &&
        v.traces[j].points.length===p.views[i+1][1] &&
        v.traces[j].points.every(a=>numbers(a,2) && a[0]>=0 && a[0]<w && a[1]>=0 && a[1]<h)))return;
    const {x,y,w:dx,h:dy}=v.crop??{};
    if(![x,y,dx,dy].every(Number.isInteger) || x<0 || y<0 || dx<8 || dy<8 ||
       x+dx>w || y+dy>h || typeof v.jpeg!=='string' || v.jpeg.length>900000)return;
    const image=new Image();
    image.src='data:image/jpeg;base64,'+v.jpeg;
    await image.decode();
    if(image.naturalWidth===dx && image.naturalHeight===dy)return {...v,image,colour:data.colour};
  }));
  if(images.every(Boolean))return images.sort((a,b)=>a.frame-b.frame);
}

export function referenceView(trail,output,source=null,crop=null,hideActors=false,check=null){
  const {renderer,active,scene,photo,sky}=trail;
  const site=referenceSite(active);
  const {width:w,height:h,fx,fy,eye,pitch=0,basis}=site.camera;
  const court=active.terrain.courtyard;
  const camera=new THREE.PerspectiveCamera(2*Math.atan(.5*h/fy)*180/Math.PI,w*fy/(h*fx),.025,160);
  camera.position.copy(trail.slots.get(trail.index).group.position);
  camera.position.y+=court ? .028+eye*court.unit : eye;
  camera.position.z+=court ? court.originZ : (site.camera.originZ??2);
  if(check){
    // Camera coordinates use image-down and forward. The orientation
    // from stereo maps world to camera, hence its transpose here.
    const [x,y,z]=check.centre,[a,b,c]=check.rotation;
    camera.position.add(new THREE.Vector3(x,-y,-z));
    camera.setRotationFromMatrix(new THREE.Matrix4().set(
       a[0],-b[0],-c[0],0,
      -a[1], b[1], c[1],0,
      -a[2], b[2], c[2],0,0,0,0,1));
  }else if(basis){
    // Convert camera-down/forward axes into Three's up/backward axes.
    const [a,b,c]=basis;
    camera.setRotationFromMatrix(new THREE.Matrix4().set(
       a[0],-a[1],-a[2],0,
      -b[0], b[1], b[2],0,
      -c[0], c[1], c[2],0,0,0,0,1));
  }else camera.rotation.x=-pitch;
  if(crop){
    camera.setViewOffset(w,h,crop.x,crop.y,crop.w,crop.h);
    camera.aspect=w*fy/(h*fx);
    camera.updateProjectionMatrix();
  }
  const target=new THREE.WebGLRenderTarget(w,h,{samples:2});
  target.texture.colorSpace=THREE.SRGBColorSpace;
  const prior=renderer.getRenderTarget(),centre=sky.position.clone();
  // A moving foreground subject can cover the post we want to inspect.
  // Hide visible actors only while rendering this offscreen detail.
  const hidden=[photo.traveler.root];
  if(hideActors)for(const cell of trail.cells.values()){
    if(cell.hero?.o.visible)hidden.push(cell.hero.o);
  }
  const shown=hidden.filter(o=>o.visible);
  // Show the observed fence even if the walker opened the passage.
  // Only pose the rendered instance. Never move its collision pivot.
  const group=trail.slots.get(trail.index).group;
  const doors=(active.terrain.gates??[]).flatMap(g=>g.leaves.map(({index})=>{
    const mesh=group.children[index];
    return {mesh,x:mesh.position.x};
  }));
  const pixels=new Uint8Array(w*h*4);
  const samples=source && groundSamples(active,source,camera);
  try{
    if(samples){
      samples.position.copy(trail.slots.get(trail.index).group.position);
      scene.add(samples);
    }
    for(const o of shown)o.visible=false;
    for(const {mesh} of doors)mesh.position.x=0;
    trail.illuminate(trail.index,camera.position);
    sky.position.copy(camera.position);
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.readRenderTargetPixels(target,0,0,w,h,pixels);
  }finally{
    if(samples){
      samples.removeFromParent();samples.geometry.dispose();samples.material.dispose();
    }
    renderer.setRenderTarget(prior);
    target.dispose();
    trail.illuminate(trail.lightPosition,trail.walker.pos,trail.lightColumn);
    sky.position.copy(centre);
    for(const {mesh,x} of doors)mesh.position.x=x;
    for(const o of shown)o.visible=true;
  }
  output.width=w;output.height=h;
  const ctx=output.getContext('2d'),frame=ctx.createImageData(w,h);
  for(let j=0;j<h;j++)frame.data.set(pixels.subarray(j*w*4,(j+1)*w*4),(h-1-j)*w*4);
  ctx.putImageData(frame,0,0);
  return camera;
}

export function setupComparison(dialog,locate){
  const view=dialog.querySelector('#compareView'),output=view.querySelector('canvas');
  const original=view.querySelector('img'),range=view.querySelector('input');
  const choices=dialog.querySelector('#compareChoices'),message=dialog.querySelector('#compareMessage');
  const credit=dialog.querySelector('#compareCredit');
  const ground=dialog.querySelector('#compareGround'),pixels=dialog.querySelector('#comparePixels');
  // Reading and restoring both layers should not switch the browser
  // between GPU and CPU sampling in the middle of a comparison.
  for(const canvas of [pixels,output])canvas.getContext('2d',{willReadFrequently:true});
  const title=dialog.querySelector('#compareTitle'),areas=dialog.querySelector('#compareAreas');
  const clues=dialog.querySelector('#compareWires'),stone=dialog.querySelector('#compareStone');
  const picker=dialog.querySelector('#stonePicker'),number=picker.querySelector('output');
  const prev=picker.querySelector('#stonePrev'),next=picker.querySelector('#stoneNext');
  const pin=picker.querySelector('#stoneLocate');
  const options=areas.querySelectorAll('[data-area]');
  const modes=choices.querySelectorAll('[data-split]');
  const help='선을 밀어 왼쪽 원본과 오른쪽 3D를 비교하세요. 노란 선은 영상 속 주인공의 윤곽이에요.';
  let generation=0,disposeProp,request;
  function split(value){
    range.value=value;
    const n=range.valueAsNumber;
    view.style.setProperty('--split',n+'%');
    view.querySelector('i').hidden=n===0 || n===100;
    range.setAttribute('aria-valuetext','원본 '+n+'%, 3D '+(100-n)+'%');
    for(const b of modes)b.setAttribute('aria-pressed',String(+b.dataset.split===n));
  }
  range.oninput=()=>split(range.value);
  for(const b of modes)b.onclick=()=>split(b.dataset.split);
  dialog.querySelector('#compareClose').onclick=()=>dialog.close();
  dialog.onclose=()=>{
    generation++;request?.abort();request=null;
    disposeProp?.();disposeProp=null;
    original.removeAttribute('src');original.hidden=false;
    areas.hidden=picker.hidden=true;
    prev.onclick=next.onclick=pin.onclick=null;
    for(const button of options){
      button.onclick=null;button.hidden=true;button.setAttribute('aria-pressed','false');
    }
    output.width=output.height=1;
    pixels.width=pixels.height=1;pixels.hidden=true;
    stone.onclick=null;stone.hidden=true;stone.setAttribute('aria-pressed','false');
    clues.onclick=null;clues.hidden=true;clues.setAttribute('aria-pressed','false');
    ground.onclick=null;ground.hidden=true;ground.setAttribute('aria-pressed','false');
    view.hidden=choices.hidden=true;
  };
  return async function show(trail){
    const cell=trail.active,session=++generation,site=referenceSite(cell);
    const rock=!!site?.hits,groups=postGroups(cell);
    const fence=groups.west.length || groups.east.length;
    const plant=cell.terrain.sprigs?.[0];
    const stones=cell.terrain.landmarks.filter(m=>m.kind==='frostStone')
      .sort((a,b)=>b.anchor.z-a.anchor.z);
    const panes=cell.terrain.building?.mark.panes && site?.window?.panes;
    const canShowGround=!(rock || fence) && !!cell.terrain.evidence.rays?.length;
    const ridge=trail.slots.get(trail.index).ridge;
    const crests=ridge?.geometry.userData.crests;
    title.textContent=rock || fence || plant || stones.length?'영상과 3D 비교':'추정한 촬영 위치에서 본 마당';
    view.hidden=choices.hidden=true;
    message.textContent='촬영 위치에 맞추고 있어요.';
    credit.textContent=cell.film?.credit||'';
    dialog.showModal();
    try{
      if(site?.moving){
        disposeProp=propView(trail,site.moving,dialog,split,referenceView);
        return;
      }
      original.src='api/worlds/'+encodeURIComponent(cell.id)+'/picked.jpg';
      await original.decode();
      if(session!==generation || !dialog.open)return;
      if(trail.active!==cell){dialog.close();return;}
      let selected,index=0,shot=0,views=[];
      function pickerFor(frost,rockView){
        const film=rockView && views.length>0;
        picker.hidden=!frost && !film;
        if(picker.hidden)return;
        const count=film?views.length+1:stones.length;
        const label=film?'촬영 시점':'돌';
        picker.setAttribute('aria-label',film?'촬영 시점 선택':'눈밭 돌 선택');
        prev.setAttribute('aria-label','이전 '+label);
        next.setAttribute('aria-label','다음 '+label);
        number.textContent=(film?'시점 '+(shot+1):index+1)+' / '+count;
        prev.hidden=next.hidden=count<2;
        pin.hidden=film || !locate;
      }
      // Stay in the same comparison mode when inspecting the next stone.
      // Only the crop and the projected guides need a fresh render.
      function cycle(dir){
        const marked=stone.getAttribute('aria-pressed')==='true',value=range.valueAsNumber;
        if(selected==='rock'){
          shot=(shot+dir+views.length+1)%(views.length+1);
          draw('rock');split(value);
        }else{
          index=(index+dir+stones.length)%stones.length;
          draw('frost');
        }
        if(marked && !stone.hidden)stone.click();
        if(value===0 || value===100)split(value);
      }
      prev.onclick=()=>cycle(-1);next.onclick=()=>cycle(1);
      pin.onclick=()=>{
        if(trail.active!==cell || !dialog.open || selected!=='frost')return;
        dialog.close();locate(cell,stones[index],index+1);
      };
      function draw(area){
        const wasOffset=selected==='window' || selected==='frost',frame=area==='window';
        const frost=area==='frost' && stones[index];
        const ledge=area==='rock',check=ledge && shot?views[shot-1]:null;
        pickerFor(frost,ledge);
        selected=area;
        ground.hidden=!canShowGround || frame || !!frost;
        ground.setAttribute('aria-pressed','false');
        const posts=groups[area],detail=area!=='full',peaks=area==='peaks';
        const sprig=area==='sprig'?plant.mark:null;
        let crop;
        if(frame){
          // The frame is near the image boundary. Put the split over the
          // central bar even when centring the crop would leave the film.
          const {width:w,height:h}=site.camera;
          const [left,right]=panes.rays[0],u=(left[1]+right[0])/2;
          const top=Math.min(left[4],right[4]),bottom=Math.max(left[5],right[5]);
          const r=Math.min(1,Math.max(.15,1.62*(bottom-top)/h,2*Math.abs(right[1]-left[0])/w));
          const x=THREE.MathUtils.clamp(u-w*r/2,0,w*(1-r));
          const y=THREE.MathUtils.clamp((top+bottom-h*r)/2,0,h*(1-r));
          crop={x,y,w:w*r,h:h*r};
          split(Math.round(100*(u-x)/crop.w));
        }else if(frost){
          const {width:w,height:h}=site.camera;
          const profile=frost.profile,a=profile[0][0],b=profile.at(-1)[0];
          const top=Math.min(...profile.map(p=>p[1]));
          const bottom=frost.foot;
          const r=Math.min(1,Math.max(.043,(b-a)*2.4/w,(bottom-top)*2.15/h));
          const x=THREE.MathUtils.clamp((a+b-w*r)/2,0,w*(1-r));
          const y=THREE.MathUtils.clamp((top+bottom-h*r)/2,0,h*(1-r));
          crop={x,y,w:w*r,h:h*r};
          split(Math.round(100*((a+b)/2-x)/crop.w));
        }else{
          if(wasOffset)split(50);
          crop=check?check.crop:peaks?{x:0,y:0,w:site.camera.width,h:site.camera.height}:detail?detailCrop(site,cell,posts,sprig):null;
        }
        // Restore the unbent shape for this render only. The walker
        // may currently be standing among the stalks.
        let camera;
        const undo=sprig && plant.restPose();
        try{camera=referenceView(trail,output,null,crop,!!(posts||sprig||peaks||frost||check),check);}
        finally{if(undo)undo();}
        if(crop){
          const {width:w,height:h}=site.camera;
          const kx=original.naturalWidth/w,ky=original.naturalHeight/h;
          pixels.width=w;pixels.height=h;
          if(check)pixels.getContext('2d').drawImage(check.image,0,0,w,h);
          else pixels.getContext('2d').drawImage(original,crop.x*kx,crop.y*ky,crop.w*kx,crop.h*ky,0,0,w,h);
        }
        original.hidden=detail;
        pixels.hidden=!detail;
        const origin=trail.slots.get(trail.index).group.position;
        const wires=posts?cell.terrain.landmarks.filter(m=>m.oblique && (m.a.x<0)===(area==='west'))
          .flatMap(m=>m.spans.flatMap(s=>s.wires.filter(w=>w.bands))):[];
        clues.hidden=!wires.length;
        clues.setAttribute('aria-pressed','false');
        clues.onclick=null;
        if(peaks)ridgeMarks(ridge,site.camera,pixels,output,camera);
        if(posts)postMarks(posts,crop,pixels,output,camera,origin);
        for(const b of options)b.setAttribute('aria-pressed',String(b.dataset.area===area));
        const subject=frost?'눈밭 돌':frame?'창틀':peaks?'두 능선':sprig?'붉은 열매':posts?(area==='west'?'왼쪽 울타리':'오른쪽 울타리'):detail?'낮은 바위':site===cell.info.landscape.courtyard?'마당':'전체 장면';
        title.textContent=frost || (ledge && site.flanks)?subject:'촬영 위치에서 본 '+subject;
        output.setAttribute('aria-label','영상의 시점에서 본 3D '+subject);
        message.textContent=frame?'세 화면에서 두 창의 안쪽 경계와 창살 기울기를 맞췄어요. 창살 두께와 벽 뒤 공간은 추정했어요.':
          peaks?`민트색은 먼 능선 ${cell.info.landscape.ridge.angles.length}곳, 금색은 앞쪽 눈비탈 ${cell.info.landscape.winter.bank.length}곳이에요. 산까지의 거리는 추정했어요.`:
          frost?'세 화면에서 찾은 윗선이에요. '+(frost.clipped?'화면 밖 부분과 뒷면은 새로 만들었어요.':'두께와 뒷면은 새로 만들었어요.'):
          sprig?`세 화면에서 열매 ${sprig.tips.length}개를 찾았어요. 앞뒤 간격은 추정했고 줄기와 잎은 새로 만들었어요.`:
          posts?.some(p=>p.postFrames)?
            '민트색 점은 밑동 '+posts.length+'곳이에요. 화면을 벗어나는 기둥은 중간 프레임 두 장과 대조했어요.':
          posts?'기둥이 보이도록 3D에서 주인공을 숨겼어요. 민트색 점은 세 화면에서 확인한 밑동 '+posts.length+'곳이에요.':
          ledge && site.flanks?((check && !check.colour?'흑백 ':'')+'영상 '+(check?.frame??site.frames[0])+
            '번 프레임에 맞춘 3D예요. 바위 단서를 켜서 옆선을 비교하세요.'):
          detail?'왼쪽은 영상, 오른쪽은 3D예요. 앞면과 모래가 만나는 선을 맞추고 가려진 곳과 뒷면은 새로 만들었어요.':help;
        const entry=area==='rock' && cell.info.landscape.outcrops?.find(o=>o.relief===site);
        const mark=entry && cell.terrain.landmarks.find(m=>m.kind==='outcrop' && m.box===entry.box);
        const bed=entry && cell.terrain.landmarks.find(m=>m.kind==='stoneBed' && m.source===entry);
        const upper=mark && mark.rim.filter(p=>p.cap?.[6]>0).length;
        const bases=mark && mark.rim.filter(p=>p.foot).length;
        stone.hidden=!frost && !(upper && bases);
        stone.setAttribute('aria-pressed','false');stone.onclick=null;
        if(!stone.hidden){
          const hint=message.textContent,canvases=[pixels,output];
          let clean;
          stone.onclick=()=>{
            if(clean){
              canvases.forEach((c,i)=>c.getContext('2d').putImageData(clean[i],0,0));
              clean=null;message.textContent=hint;
            }else{
              clean=canvases.map(c=>c.getContext('2d').getImageData(0,0,c.width,c.height));
              if(frost){
                frostMarks(pixels,output,crop,frost,camera,origin);
                message.textContent='왼쪽 금색 선은 영상 속 돌의 윗선, 오른쪽은 같은 시점에서 본 3D 돌의 윗선이에요.';
              }else{
                rockMarks(pixels,output,site,mark,camera,origin,crop,check);
                if(bed)bedMarks(bed,pixels,output,camera,origin);
                message.textContent=bed?
                  (check?.frame??site.frames[0])+'번 · 분홍은 낮은 지형의 추정 높이와 3D 지면이에요. 하늘색은 옆선, 금색은 윗면, 민트색은 밑동이에요.':
                  site.flanks?
                  (check?.frame??site.frames[0])+'번 · 하늘색은 바위 옆선, 금색은 윗면, 민트색은 밑동이에요. 뒷면은 새로 만들었어요.':
                  `영상에서 추정한 윗면 ${upper}곳은 금색 마름모, 밑동 ${bases}곳은 민트색 점이에요. 뒷면은 새로 만들었어요.`;
              }
            }
            stone.setAttribute('aria-pressed',String(!!clean));
          };
        }
        if(wires.length){
          // Toggling evidence should never re-render the sky, resample
          // the source, or allocate another WebGL render target.
          const ctx=output.getContext('2d'),hint=message.textContent;
          let clean;
          clues.onclick=()=>{
            if(clean){
              ctx.putImageData(clean,0,0);
              clean=null;message.textContent=hint;
            }else{
              clean=ctx.getImageData(0,0,output.width,output.height);
              highlightWires(output,wires,camera,origin);
              const count=wires.length,views=wires.every(w=>w.views===7)?'세 화면':'두 화면 이상';
              message.textContent=`금색은 ${views}에서 확인한 철사 ${count}구간, 민트색은 기둥 밑동이에요.`;
              if(range.valueAsNumber>65)split(50);
            }
            clues.setAttribute('aria-pressed',String(!!clean));
          };
        }
      }
      areas.hidden=!stones.length && !rock && !fence && !plant && !crests && !panes;
      for(const b of options){
        const area=b.dataset.area;
        b.hidden=area==='frost'?!stones.length:area==='window'?!panes:area==='peaks'?!crests:area==='rock'?!rock:area==='sprig'?!plant:area!=='full' && !groups[area]?.length;
        b.onclick=()=>draw(selected===area?'full':area);
      }
      draw(rock?'rock':fence?(groups.east.length?'east':'west'):plant?'sprig':'full');
      split(50);
      ground.onclick=()=>{
        const show=pixels.hidden;
        referenceView(trail,output,show?pixels:null);
        pixels.hidden=!show;ground.setAttribute('aria-pressed',String(show));
        message.textContent=show?'민트색 점은 영상에서 추적한 바닥과 3D의 같은 자리예요. 가려진 점은 3D에서 보이지 않아요.':help;
      };
      view.hidden=choices.hidden=false;
      range.focus({preventScroll:true});
      if(rock && site.flanks?.length){
        request=new AbortController();
        ledgeViews(cell,site,request.signal).then(images=>{
          if(!images || session!==generation || !dialog.open || trail.active!==cell)return;
          views=images;
          if(selected==='rock')pickerFor(false,true);
        }).catch(()=>{}); // Missing crops leave the first view fully usable.
      }
    }catch(e){
      if(session===generation && dialog.open){
        message.textContent='비교 화면을 열 수 없어요. 닫고 산책을 계속할 수 있어요.';
        console.warn('Reference view unavailable',e);
      }
    }
  };
}
