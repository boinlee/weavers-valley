// A partial window and two rail heights can be seen in the film. The volume
// beyond the crop, doorway, roof, back braces and hinges are inferred.
import * as THREE from 'three';
import {paintBoard} from './yardgate.js';
import {mapBeam,finishSolids} from './grain.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const {clamp,lerp}=THREE.MathUtils;
const C=THREE.Color,V=THREE.Vector3;
const sampled=a=>new C().setRGB(...a.map(v=>v/255),THREE.SRGBColorSpace);

// Use the very same similarity as the prop contacts. Keep the source
// survey intact for worlds in which the layout cannot be registered.
export function yardGround(data,court,deck,swing,cycle,shed){
  const source=court && data.courtyard.ground;
  if(!source?.lawn?.length || !source.boards)return null;
  const scale=court.unit/10000, cells=new Map();
  const store=(i,j,mm,rgb,code,n,ray)=>{
    if(Math.abs(i)>32 || Math.abs(j)>32)return;
    const key=j*128+i;
    if(!cells.has(key) || cells.get(key).n<n)cells.set(key,{n,row:[i,j,mm,...rgb,code],ray});
  };
  for(const [k,[u,d,h,r,g,b,n]] of source.lawn.entries()){
    const i=Math.round(u*scale*3),j=Math.round((court.originZ-d*scale)*3);
    const x=i/3,z=j/3,y=.028+h*scale;
    if(!Number.isFinite(x+y+z) || Math.abs(y)>.55 || n<3 || z>=deck.start-.2 || z<court.fenceZ+.3)continue;
    // These pads are constrained by wheels, walls or the feet of the
    // frame. Do not advertise a lawn height we cannot honour there.
    if(swing.distance(x,z)<.48 || cycle?.distance(x,z)<.48 || shed?.distance(x,z)<.5)continue;
    store(i,j,Math.round(y*1000),[r,g,b],4,n,source.rays?.[k]);
  }
  const grass=cells.size;
  if(grass<10)return null;
  for(const [k,[u,d,n]] of source.boards.entries()){
    const i=Math.round(u*scale*3),j=Math.round((court.originZ-d*scale)*3);
    if(deck.distance(i/3,j/3)>0 || n<3)continue;
    store(i,j,Math.round(deck.y*1000),data.deck.rgb,5,n,source.rays?.[k+source.lawn.length]);
  }
  const survey=Array.from(cells.values(),c=>c.row);
  const rays=Array.from(cells.values(),c=>c.ray).filter(Boolean);
  return {survey,grass,boards:survey.length-grass,rays};
}

export function shedLayout(data,court,swing,cycle){
  const w=data.window;
  if(!w?.checks || w.checks.length<3 || !w.span || !data.panels)return null;
  const side=w.side<0?-1:1,half=1.08,depth=1.07;
  // With no reliable parallax place the room outside the contour path.
  let height=2.25,x=side*10.76,z=2-clamp(height/w.span,7.1,9.38);
  let sill=height*clamp(w.sill,.32,.52),lintel=height*clamp(w.lintel,.78,.92);
  let level,opening,panes;
  const wall=court && data.courtyard.window;
  if(wall?.side===side && wall.depths?.length===3){
    const {unit,originZ}=court;
    const [front,mid,back]=wall.depths.map(d=>originZ-unit*d);
    const edge=wall.x*unit,low=wall.sill*unit,high=wall.lintel*unit;
    // Only the inward wall was measured. Complete the volume outwards,
    // leaving the rear passage, both shoulders and the side path clear.
    const cx=edge+side*half,cz=back-.26+depth,floor=.028+wall.rise*unit;
    const clear=obstacle=>!obstacle || obstacle.distance(cx,cz)>Math.hypot(half,depth)+.85;
    if(side*edge>3.55 && side*edge<5.2 && cz-depth> -10.5 && cz+depth< -4.35 &&
       mid-back>.24 && front-mid>.24 && front<cz+depth-.24 &&
       low>.67 && low<1.23 && high>1.86 && high<2.64 && Math.abs(floor)<.46 &&
       clear(swing) && clear(cycle)){
      x=cx;z=cz;level=floor;sill=low;lintel=high;height=Math.max(2.25,high+.2);
      opening={front:front-z,mid:mid-z,back:back-z};
      const fit=wall.panes;
      if(Array.isArray(fit?.edges) && fit.edges.length===4 && fit.edges.every(Number.isFinite) &&
         Array.isArray(fit.rays) && fit.rays.length===3 && fit.rays.every(view=>
           Array.isArray(view) && view.length===2 && view.every(row=>
             Array.isArray(row) && row.length===6 && row.every(Number.isFinite))) &&
         fit.shifts?.length===2){
        const edges=fit.edges.map(p=>originZ-unit*p-z);
        const [u,v,w,q]=edges,thickness=fit.thickness*unit;
        const bottom=fit.bottom*unit,top=fit.top*unit;
        // Never move the room, fence or lane for a bad optional fit.
        if(u<depth-.18 && q> -depth+.18 && u-v>.17 && w-q>.17 &&
           v-w>.02 && v-w<.17 && thickness>.026 && thickness<.13 &&
           Math.abs(u-opening.front)<.19 && Math.abs(q-opening.back)<.19 &&
           Math.abs((v+w)/2-opening.mid)<.11 && bottom>.72 && top<height-.14 &&
           bottom<1.42 && top-bottom>.55 && bottom>sill-.04 && top<lintel+.04){
          const extent=Math.min(.105,thickness*1.64)-.023;
          const tilt=Number.isFinite(fit.tilt) && Math.abs(fit.tilt)*(top-bottom)<2*extent ? fit.tilt : 0;
          panes={edges,thickness,bottom,top,tilt};
          // Keep the original survey marks inside the solid jambs.
          opening.front=Math.max(opening.front,u+thickness*.25);
          opening.mid=(v+w)/2;
          opening.back=Math.min(opening.back,q-thickness*.25);
        }
      }
    }
  }
  const distance=(a,b)=>Math.max(Math.abs(a-x)-half,Math.abs(b-z)-depth);
  const apron=(a,b)=>Math.max(Math.abs(a-x)-.65,Math.abs(b-(z+depth+1.68))-1.92);
  const clearance=(a,b)=>Math.min(distance(a,b),apron(a,b));
  return {x,z,half,depth,height,side,distance,clearance,sill,lintel,level,opening,panes,trim:w.trim};
}

// A roof over a small room would entirely cover the avatar. In third
// person only, cut a view through the intervening wall/roof. First person,
// player collisions and shadow casting always see the complete mesh.
function cutaway(vision,mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.89})){
  if(!vision)return mat;
  mat.alphaToCoverage=true;
  mat.onBeforeCompile=shader=>{
    shader.uniforms.walkFocus=vision.player;
    shader.vertexShader='varying vec3 yardPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      yardPoint=(modelMatrix*vec4(position,1.)).xyz;`);
    shader.fragmentShader='uniform vec4 walkFocus; varying vec3 yardPoint;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      #include <opaque_fragment>
      if(walkFocus.w>.6){
        vec3 view=walkFocus.xyz-cameraPosition;
        vec3 ray=yardPoint-cameraPosition;
        float len=max(.001,length(view));
        vec3 axis=view/len;
        float along=dot(ray,axis);
        float gap=length(ray-axis*along);
        float width=mix(.48,1.08,clamp(along/len,0.,1.));
        // In a top-down view the traveler occupies a small projected
        // disc. Preserve nearby eaves outside that disc.
        width=mix(width,.08+.61*clamp(along/len,0.,1.),smoothstep(.65,.94,-axis.y));
        float edge=max(gap-width,along-len+.06);
        // At raised camera angles an intact wall on the far side of
        // the player can be nearer to the lens than their shoes.
        // Clip only the camera-facing side, relaxing at steep pitch.
        float reach=length(view.xz);
        float behind=dot(yardPoint.xz-walkFocus.xz,view.xz)/max(.001,reach);
        edge=max(edge,behind-mix(.94,.2,smoothstep(.38,1.9,reach)));
        float cover=smoothstep(-.075,.09,edge);
        if(cover<.01)discard;
        gl_FragColor.a=cover;
      }`);
  };
  return mat;
}

export function makeShed(layout,at,vision,grain){
  const {x,z,height:h,half:a,depth:d,sill,lintel}=layout;
  const inner=-layout.side,y=at(x,z);
  const trim=sampled(layout.trim).lerp(new C(0xffbf61),.41);
  const siding=trim.clone().lerp(new C(0x6e392b),.8);
  const timber=new C(0x77402c),metal=new C(0x384443);
  const pieces=[],cube=new THREE.BoxGeometry(),q=new THREE.Quaternion();
  const v=new V(),s=new V(),matrix=new THREE.Matrix4();
  function box(u,b,t,w,k,l,color,roll=0){
    const geo=cube.toNonIndexed();
    // Wooden panels and braces use the registered deck samples. The
    // roof, metal hardware and picture keep their own untextured finish.
    if(grain?.style==='timber' && color?.isColor)mapBeam(geo,w,k,l,u*3.57+t*5.23+b*1.7);
    q.setFromAxisAngle(new V(0,0,1),roll);
    matrix.compose(v.set(x+u,y+b,z+t),q,s.set(w,k,l));
    geo.applyMatrix4(matrix);
    const colors=new Float32Array(geo.attributes.position.count*3);
    const tint=new C(color);
    for(let i=0;i<colors.length;i+=3)tint.toArray(colors,i);
    geo.setAttribute('color',new THREE.BufferAttribute(colors,3));
    pieces.push(geo);
  }
  const panel=(u,b,t,w,k,l,i)=>box(u,b,t,w,k,l,siding.clone().multiplyScalar(.89+.12*Math.sin(i*6.96)));
  const door=.6,{front,mid,back}=layout.opening??{front:.65,mid:0,back:-.65};
  const {panes}=layout;
  const jamb=panes ? Math.min(.105,panes.thickness*1.64) : 0;
  const start=panes ? panes.edges[0]+jamb : front;
  const end=panes ? panes.edges[3]-jamb : back;
  const lower=panes ? panes.bottom-.145 : sill;
  const upper=panes ? panes.top+.145 : lintel;
  // Leave the window apertures empty all the way through the wall. Both
  // the player capsule and the camera can see the openings in the BVH.
  for(let j=0;j<14;j++){
    const p=(j+.5)/14*2-1;
    panel(a*p,h*.5-.025,-d,2*a/14+.0005,h+.05,.078,j);
    panel(-inner*a,h*.5-.025,d*p,.078,h+.05,2*d/14+.0005,j+4);
    // Clip boards to the two measured jambs. Snapping to a board centre
    // would leave splinters floating in the opening or gaps by the posts.
    const lo=d*(2*j/14-1),hi=d*(2*(j+1)/14-1);
    const strip=(u,v,b,t)=>{
      if(v-u>.0001)panel(inner*a,(b+t)/2,(u+v)/2,.078,t-b,v-u+.0005,j+3);
    };
    strip(lo,Math.min(end,hi),-.05,h);
    strip(Math.max(start,lo),hi,-.05,h);
    strip(Math.max(lo,end),Math.min(hi,start),-.05,lower);
    strip(Math.max(lo,end),Math.min(hi,start),upper,h);
    if(Math.abs(p*a)>door+.005)panel(a*p,h*.5-.025,d,2*a/14+.0005,h+.05,.078,j+2);
  }
  for(const i of [-1,1]){
    for(const j of [-1,1])box(a*i,h*.5,d*j,.135,h+.18,.135,trim);
    box(door*i,1.03,d,.112,2.12,.15,trim);
    box(0,2.132,i*d,2*a+.18,.225,.165,trim);
    box(-inner*a,.14,i*d*.9,.115,.28,.18,timber);
    if(!panes)box(inner*a,(sill+lintel)/2,i<0?back:front,.142,lintel-sill+.14,.102,trim);
    box(0,h*.37,-d-i*.068,2*a,.11,.067,timber);
    box(0,i<0?h*.9:h*.75,-d-i*.068,2*a,.11,.067,timber);
  }
  if(h>2.25)box(0,(h+2.22)/2,d,2*door+.08,h-2.22,.078,siding);
  if(panes){
    // The returns, chamfers and solid centre bar are part of the same
    // mesh and BVH as the siding. No plane spans either opening.
    const {edges:[u,v,w,q],top,bottom,thickness}=panes;
    const rail=(vertical,b,t,width,length,tint)=>{
      const i=thickness*.5,j=width*.5,bevel=Math.min(.007,i*.29,j*.28);
      const outline=new THREE.Shape();
      outline.moveTo(-i+bevel,-j);
      for(const [x,y] of [[i-bevel,-j],[i,-j+bevel],[i,j-bevel],[i-bevel,j],
        [-i+bevel,j],[-i,j-bevel],[-i,-j+bevel]])outline.lineTo(x,y);
      outline.closePath();
      const geo=new THREE.ExtrudeGeometry(outline,{depth:length,bevelEnabled:false});
      geo.translate(0,0,-length*.5);
      if(vertical)geo.rotateX(-Math.PI/2);
      if(grain?.style==='timber'){
        // Unroll the long faces before leaning the bar. Its fibres
        // stay parallel to the cut, including from inside the room.
        const {position:p,normal:n,uv}=geo.attributes;
        for(let k=0;k<p.count;k++){
          const along=vertical?p.getY(k):p.getZ(k);
          const across=vertical?p.getZ(k):p.getY(k);
          const u=Math.abs(n.getX(k))>.5 ? across/width : p.getX(k)/thickness;
          uv.setXY(k,u+.5,along*1.07+b+t);
        }
        geo.userData.grain=1+Math.floor(Math.abs(7*t+3*b))%4;
      }
      geo.translate(x+inner*a,y+b,z+t);
      if(vertical && panes.tilt){
        // Keep the outer edge flush with the siding. Only the two
        // reveals and the centre bar follow the measured lean.
        const pos=geo.attributes.position;
        for(let k=0;k<pos.count;k++){
          const depth=pos.getZ(k)-z;
          const weight=clamp(Math.min(start-depth,depth-end)/jamb,0,1);
          pos.setZ(k,z+depth-weight*(pos.getY(k)-y-b)*panes.tilt);
        }
        geo.computeVertexNormals();
      }
      const colors=new Float32Array(geo.attributes.position.count*3);
      for(let k=0;k<colors.length;k+=3)tint.toArray(colors,k);
      geo.setAttribute('color',new THREE.BufferAttribute(colors,3));
      pieces.push(geo);
    };
    for(const [lo,hi] of [[u,start],[w,v],[end,q]])
      rail(true,(top+bottom)/2,(lo+hi)/2,hi-lo,top-bottom,trim);
    for(const [lo,hi] of [[lower,bottom],[top,upper]]){
      rail(false,(lo+hi)/2,(start+end)/2,hi-lo,start-end,trim);
      for(const side of [-1,1]){
        const finish=trim.clone().lerp(timber,.35);
        box(inner*a+side*(thickness/2+.009),(lo+hi)/2,(start+end)/2,.018,.032,start-end,finish);
      }
    }
  }else{
    for(const b of [sill,lintel])box(inner*a,b,(back+front)/2,.178,.108,front-back+.2,trim);
    box(inner*a,(sill+lintel)/2,mid,.112,lintel-sill,.067,trim);
  }
  box(-inner*a,.16,0,.15,.15,2*d+.17,timber);
  // Gabled back and front, fascia, raised seams and projecting eaves.
  const slope=.48,rise=a*slope,pitch=Math.atan(slope),ridge=h+rise;
  for(const i of [-1,1]){
    for(let j=0;j<6;j++){
      const width=2*a*(1-(j+.4)/6);
      box(0,h+(j+.5)*rise/6,i*d,width,rise/6+.004,.078,siding);
    }
    const length=(a+.185)/Math.cos(pitch);
    const u=i*(a+.185)*.5,b=ridge-(a+.185)*slope*.5;
    box(u,b,0,length,.099,2*d+.47,0x426258,-i*pitch);
    for(let j=0;j<9;j++)box(u,b+.052,(d+.185)*(j/4-1),length,.028,.046,0x608275,-i*pitch);
    for(const j of [-1,1])box(u,b-.038,j*(d+.225),length+.06,.135,.061,trim,-i*pitch);
    box(i*(a+.15),h-.105,0,.085,.112,2*d+.48,0x28423e);
    // Distinct bracing at the back. Pegs sit just proud of the brace.
    box(i*a*.47,h*.56,-d-.114,1.27,.071,.065,trim,i*.71);
    for(const k of [0,.9])box(i*a*k,h*(.37+k*.4),-d-.154,.041,.041,.02,metal);
  }
  box(0,ridge+.046,0,.127,.092,2*d+.58,0x30423f);
  box(0,h-.1,0,.11,.13,d*2,timber);
  // Recess a glazed print between the back rails. There is no second
  // video download. The picture is the first usable frame of this shot.
  const mount=1.492;
  box(0,mount,-d+.06,1.192,.759,.052,0xffe2a9);
  for(const i of [-1,1]){
    box(0,mount+i*.378,-d+.078,1.235,.052,.067,0x78432a);
    box(i*.594,mount,-d+.078,.047,.76,.067,0x78432a);
    box(i*.54,mount+.315,-d+.096,.018,.018,.015,0xb0823e);
  }
  cube.dispose();
  const geo=mergeGeometries(pieces);
  const mesh=new THREE.Mesh(geo,cutaway(vision));
  finishSolids(mesh,pieces,grain);
  for(const p of pieces)p.dispose();
  mesh.castShadow=mesh.receiveShadow=true;mesh.name='Garden hut · open doorway and side window';
  const mark={kind:'shed',x,y,z,half:a,depth:d,height:h,ridge,door,inner,sill,lintel,
    registered:!!layout.opening,opening:{front,mid,back},
    panes,observed:panes?['window','sidePlane','apertures']:layout.opening?['window','sidePlane']:['window'],
    inferred:layout.opening?['footprint','door','roof','rear','frameThickness']:['placement','door','roof','rear']};
  const paper=cutaway(vision,new THREE.MeshBasicMaterial({toneMapped:false}));
  paper.visible=false;
  const photo=new THREE.Mesh(new THREE.PlaneGeometry(1.058,.594),paper);
  photo.name='Still from this walk';photo.position.set(x,y+mount,z-d+.088);
  function expose(video,time){
    if(paper.map || video.readyState<2 || !video.videoWidth || video.seeking)return;
    const c=document.createElement('canvas');c.width=512;c.height=288;
    const ctx=c.getContext('2d');
    const k=Math.min(c.width/video.videoWidth,c.height/video.videoHeight);
    const width=video.videoWidth*k,height=video.videoHeight*k;
    ctx.fillStyle='#ffe2a9';ctx.fillRect(0,0,c.width,c.height);
    ctx.drawImage(video,(c.width-width)*.5,(c.height-height)*.5,width,height);
    paper.map=new THREE.CanvasTexture(c);
    paper.map.colorSpace=THREE.SRGBColorSpace;
    paper.visible=true;paper.needsUpdate=true;
    mark.photoTime=time;
  }
  return {mesh,mark,photo,expose};
}

export function boardFence(layout,panels,at,{part,rod,plank,pebble},court){
  const fixed=!!court?.projectU;
  const color=sampled(panels.swatch).lerp(new C(0xb19687),fixed ? .12 : .43);
  const frame=color.clone().multiplyScalar(.72),cap=new C(0xd4aa7b),nail=new C(0x493b3c);
  const height=court?.fenceHeight??1.58,levels=court?.levels??panels.rails,spacing=height*clamp(panels.spacing||.12,.091,.146);
  const posts=[],boards=[];
  for(const p of layout){
    const x=p.x,z=p.z,y=at(x,z),prev=posts.at(-1);
    const h=court ? height : height+.02*Math.cos(x*2);
    part(plank,frame,x,y+h*.5,z,.159,h+.21,.169,0,true);
    part(plank,cap,x,y+h+.12,z,.19,.044,.2);
    if(prev){
      const dx=x-prev.x,dz=z-prev.z,len=Math.hypot(dx,dz);
      const side=Math.sign(dx),angle=-Math.atan(dz/dx);
      const count=Math.max(2,Math.round((len-.15)/spacing));
      const width=(len-.15)/count;
      // The top follows the two posts. Each foot independently reaches the
      // actual ground on both sides of the board, even on a steep bank.
      for(let j=0;j<count;j++){
        const t=(.075+width*(j+.5))/len;
        const u=prev.x+t*dx,v=prev.z+t*dz;
        const left=at(u-dx*width/(2*len),v-dz*width/(2*len));
        const right=at(u+dx*width/(2*len),v+dz*width/(2*len));
        const bottom=Math.min(at(u,v),left,right)-.048;
        const top=lerp(prev.y+prev.height,y+h,t)+.019*Math.sin(j*2.3+x);
        const shade=color.clone().multiplyScalar(.91+.14*Math.sin(j*4.17+z));
        // The far end and the hidden back use the local paint palette.
        // Only a board lying in a recovered strip gets its own sample.
        let sample=paintBoard(court,u,shade);
        if(fixed && court.finishes?.length){
          const col=court.projectU(u);
          const near=court.finishes.reduce((a,b)=>Math.abs(a[0]-col)<Math.abs(b[0]-col)?a:b);
          if(Math.abs(near[0]-col)<=Math.abs(court.projectU(u+spacing*.6)-col)){
            sample=near[0];
            shade.lerp(sampled(near.slice(1)),.78);
          }
        }
        part(plank,shade,u,(bottom+top)*.5,v,width-.006,top-bottom,.072,angle,true);
        boards.push({x:u,z:v,top,bottom,width:width-.006,sample});
        for(const level of levels){
          const b=lerp(prev.y+prev.height*level,y+h*level,t);
          part(pebble,nail,u,b,v+(fixed || court?.strips ? .076 : .038),.014,.014,.009);
        }
      }
      for(const level of levels){
        const a=new V(prev.x,prev.y+prev.height*level,prev.z-.077);
        const b=new V(x,y+h*level,z-.077);
        rod(a,b,.088,frame,true,plank);
        if(fixed || court?.strips){
          // Two horizontal ridges are visible from the original camera.
          // Keep the diagonal bracing on the inferred side of the wall.
          part(plank,frame,(a.x+b.x)/2,(a.y+b.y)/2,z+.055,len-.125,.084,.044,angle,true);
        }
      }
      const a=new V(prev.x,prev.y+prev.height*levels[side>0?0:1],prev.z-.153);
      const b=new V(x,y+h*levels[side>0?1:0],z-.153);
      rod(a,b,.063,frame,true,plank);
      for(const p of [a,b])part(pebble,cap,p.x,p.y,p.z-.04,.023,.023,.012);
    }
    posts.push({x,y,z,height:h,seam:p.u});
  }
  return {kind:'fence',a:posts[0],b:posts.at(-1),posts,boards,levels,
    observed:0,tracked:true,source:'panel',inferred:['thickness','braces','opening']};
}
