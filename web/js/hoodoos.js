// Wind-carved pillars beyond the original image. Share a normalised
// profile with the surveyed ledge or skyline, never its world position.
import * as THREE from 'three';
const {clamp,lerp,smoothstep}=THREE.MathUtils;
const {Color,Vector3}=THREE;
const rgb=a=>new Color().setRGB(...a.map(v=>v/255),THREE.SRGBColorSpace);
const centre=4.32,back=-9.48;

function sample(profile,t){
  const knots=profile.knots;
  const j=clamp(knots.findIndex(k=>k.t>=t),1,knots.length-1),a=knots[j-1],b=knots[j];
  const f=clamp((t-a.t)/(b.t-a.t),0,1);
  return [lerp(a.rise,b.rise,f)-1,lerp(a.cut,b.cut,f)-1];
}

// A closed mesh including the undercut, cap and buried foot. All
// bands use identical angular stations, even around the back edge.
function pillar(mark,data,profile,phase,bank){
  const {x,z,y,height:h,r,ice}=mark;
  const face=ice?(data.climate?.water||new Color(0x56869d)).clone().lerp(new Color(0x819eb3),.48)
    :rgb(data.generated.sandstone.face);
  const foot=ice?face.clone().multiplyScalar(.68):rgb(data.generated.sandstone.foot);
  const top=ice?(data.climate?.snow||new Color(0xe7f5ff)).clone():rgb(data.generated.sandstone.cap);
  const stripe=face.clone().lerp(top,ice?.38:.28);
  const shade=face.clone().multiplyScalar(.61);
  const n=20,verts=[],colors=[];
  // Relative height, width and colour. A thick basal band and thin
  // horizontal lips survive the erosion underneath the crown.
  const levels=[
    [-.27,1.13,foot],[.035,1.11,foot],[.13,.97,face],[.23,.84,face],
    [.27,.91,stripe],[.30,.88,face],[.44,.71,face],[.49,.75,stripe],
    [.56,.64,face],[.67,.58,shade],[.711,.65,shade],[.75,1.17,shade],
    [.79,1.49,face],[.845,1.6,stripe],[.89,1.56,face],[.941,1.42,top],[.983,1.06,top],[1,.57,top]
  ];
  const section=Array.from({length:n},(_,i)=>{
    const a=2*Math.PI*i/n,cs=Math.cos(a),sn=Math.sin(a);
    // Sweep a measured section around each flank. Add a deterministic
    // lee-side notch so the hidden face is distinct from the front.
    const t=clamp(.5+.5*Math.cos(a+phase),0,1);
    let rise,cut,depth,levels,wall,lid;
    if(ice){
      const q=profile[Math.round(t*(profile.length-1))];
      rise=.46*q.rise;cut=1.7*(q.lit-.5);levels=q.levels;
      // The angle between skyline and bank only changes relative cap
      // thickness. Heights and positions outside the film are invented.
      depth=bank?clamp((bank.strength-.5)*1.8+.32*q.rise,-1,1):0;
    }else{
      [rise,cut]=sample(profile,t);
      depth=clamp(.92*(profile.setback-.72)+.62*cut-.24*rise,-1,1);
      const nearest=profile.knots.reduce((a,b)=>Math.abs(a.t-t)<=Math.abs(b.t-t)?a:b);
      if(nearest.colors){
        wall=rgb(nearest.colors.slice(0,3));lid=rgb(nearest.colors.slice(3));
      }
    }
    const lee=.5-.5*sn,fold=.067*Math.sin(3*a+phase)+.042*Math.cos(7*a-phase);
    return {cs,sn,depth,levels,wall,lid,relief:fold+.076*cut-.12*lee**6,
      tilt:.082*rise+.031*Math.sin(a+phase)+.015*Math.sin(5*a-phase),
      light:.93+.10*Math.cos(5*a+phase)+.06*cut};
  });
  const lean=.11*Math.sin(phase),wind=.22*Math.cos(phase);
  const rings=levels.map(([u,width,c])=>section.map(f=>{
    // Keep the foot and crest fixed. Thicker sections extend down
    // the outside of the lip and widen the shoulder below the snow.
    const band=smoothstep(u,.44,.67)*(1-smoothstep(u,.76,1));
    const radius=r*width*(1+f.relief*(.58+.42*u)+.052*band*f.depth);
    const level=u+f.tilt*(.42+.58*u)-.053*band*f.depth;
    let tint=c;
    if(f.levels){
      const light=f.levels[clamp(Math.floor((1-u)*7),0,5)];
      if(light!=null && u>.13){
        const sun=smoothstep(u,.32,.94)*.16+.16;
        tint=c.clone().multiplyScalar(1+(light-.5)*sun).lerp(top,.18*light);
      }
    }else if(f.wall){
      const material=f.wall.clone().lerp(f.lid,smoothstep(u,.79,.96));
      tint=c.clone().lerp(material,(u<.67?.34:.5)*smoothstep(u,.035,.23));
    }
    return {p:new Vector3(x+lean*u+f.cs*radius,y+h*level,z+wind*u+.84*f.sn*radius),c:tint};
  }));
  // Map the outer rim separately from the part blocking ground travel.
  const outline=level=>rings[levels.findIndex(([u])=>u===level)].map(({p:{x,z}})=>({x,z}));
  mark.rim=outline(.845);
  mark.foot=outline(.035);
  function face3(a,b,c,light){
    for(const v of [a,b,c]){
      verts.push(v.p.x,v.p.y,v.p.z);
      colors.push(v.c.r*light,v.c.g*light,v.c.b*light);
    }
  }
  const bottom={p:new Vector3(x,y-h*.31,z),c:foot},cap={p:new Vector3(x+lean,y+h*1.02,z+wind),c:top};
  for(let i=0;i<n;i++){
    const j=(i+1)%n,gain=section[i].light;
    for(let k=1;k<rings.length;k++){
      const a=rings[k-1],b=rings[k];
      face3(a[i],b[i],a[j],gain);face3(a[j],b[i],b[j],gain);
    }
    face3(bottom,rings[0][i],rings[0][j],.74);
    face3(cap,rings.at(-1)[j],rings.at(-1)[i],gain);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(verts.length/3*2),2));
  g.computeVertexNormals();g.computeBoundingBox();
  if(!ice)g.userData.sandstone=true;
  return g;
}

// Reserve the broad companion's swept capsule along the path. The top is
// round, so an overhang can project above it. A supporting line that clears
// all three projected vertices also clears the entire face between them.
const passRadius=.77+.04,passHeight=2.82;
const tangents=[0,.25,.5,.75,1,1.35,1.85,2.6,4,7].map(slope=>
  ({slope,offset:passRadius*Math.hypot(1,slope)}));
function fitPassage(mark,geometry,at,side){
  const pos=geometry.attributes.position,{min,max}=geometry.boundingBox;
  let floor=-Infinity;
  for(let z=min.z-.82;z<=max.z+.88;z+=.06)floor=Math.max(floor,at(centre,z));
  const shoulder=floor+passHeight-.77;
  let shift=0;
  for(let round=0;round<4;round++){
    const base=at(mark.x+side*shift,mark.z)-mark.y;
    let needed=shift;
    for(let j=0;j<pos.count;j+=3){
      const ax=side*(pos.getX(j)-centre),bx=side*(pos.getX(j+1)-centre),cx=side*(pos.getX(j+2)-centre);
      if(Math.min(ax,bx,cx)+needed>=passRadius)continue;
      const lift=base-shoulder;
      const ay=pos.getY(j)+lift,by=pos.getY(j+1)+lift,cy=pos.getY(j+2)+lift;
      if(Math.min(ay,by,cy)>=passRadius)continue;
      let gap=Infinity;
      for(const {slope:k,offset} of tangents){
        gap=Math.min(gap,offset-Math.min(ax+k*ay,bx+k*by,cx+k*cy));
        if(gap<=needed)break;
      }
      needed=Math.max(needed,gap);
    }
    if(needed<=shift+.001)break;
    shift=needed+.002;
  }
  if(!shift)return;
  const dx=side*shift,y=at(mark.x+dx,mark.z);
  geometry.translate(dx,y-mark.y,0);
  mark.x+=dx;mark.y=y;
  for(const outline of [mark.rim,mark.foot])for(const p of outline)p.x+=dx;
}

export function hoodoos(data,at,solid,landmarks){
  const profile=data.generated.hoodoo;
  const ice=!!profile.snow,phase=(data.seed%1439)*Math.PI*2/1439;
  return [-1,1].map((side,index)=>{
    const a=phase+side*1.96,x=centre+side*1.96,z=-4.58+.48*Math.sin(a);
    const height=3.71+.34*Math.cos(a)+.41*index+(ice?.25:profile.stone.aspect);
    const r=.86+.055*Math.sin(phase+side);
    const mark={kind:'rock',hoodoo:true,ice,x,z,y:at(x,z),r,height,observed:false};
    const g=pillar(mark,data,ice?profile.snow[2*index]:profile.stone,a,profile.banks?.sectors[2*index]);
    fitPassage(mark,g,at,side);
    const pos=g.attributes.position;
    let radius=0;
    for(let j=0;j<pos.count;j++)radius=Math.max(radius,Math.hypot(pos.getX(j)-mark.x,pos.getZ(j)-z));
    mark.cameraRadius=radius+.04;
    // The camera fits the actual shaft instead of a cylinder around the crown.
    solid.push(g);landmarks.push(mark);
    return mark;
  });
}

// Join both low roads to the central passage. Its approaches use the
// fitted roads so neither end appears to stop short of a bend.
export function hoodooPath(paths){
  const nose=paths.cross(centre),west=paths.trunk(back),east=paths.side(1,back);
  const lines=[[{x:centre,z:nose},{x:centre,z:back}],[{x:west,z:back},{x:east,z:back}]];
  return {lines,back,nose,left:centre,right:centre,distance(x,z){
    return Math.min(Math.hypot(x-centre,Math.max(0,z-nose,back-z)),
      Math.hypot(z-back,Math.max(0,west-x,x-east)));
  }};
}

// Borrow the middle strip of the skyline (the two outer ones shape
// the pillars) or the ledge's matched top and face. Use relative relief
// only. The viewing hill, the fork and its height in metres are invented.
export function lookout(profile,seed,paths){
  const {smoothstep:smooth}=THREE.MathUtils;
  const samples=profile.snow?profile.snow[1].map(s=>[s.rise,2*s.lit-1]):
    Array.from({length:9},(_,j)=>sample(profile.stone,j/8));
  if(seed&1)samples.reverse();
  const n=samples.length-1;
  const skew=clamp(samples.at(-1)[0]-samples[0][0],-1,1);
  const phase=(seed%743)*Math.PI*2/743;
  const mid=samples[n>>1];
  const crest={x:4.13+.31*skew+.18*Math.sin(phase),z:8.57+.15*mid[1]};
  function height(x,z){
    const dx=x-crest.x;
    if(Math.abs(dx)>=4.28 || z<=2.94 || z>=11.52)return 0;
    const t=n*(.5+dx/8.56),i=Math.min(n-1,Math.floor(t));
    const rise=lerp(samples[i][0],samples[i+1][0],t-i);
    const recess=lerp(samples[i][1],samples[i+1][1],t-i);
    const peak=crest.z+.23*(recess-mid[1])+.09*Math.cos(dx*2+phase);
    const flank=1-smooth(Math.abs(dx),.18,4.28);
    return (1.39+.34*rise+.13*Math.sin(phase))*flank*
      smooth(z,2.94,peak)*(1-smooth(z,peak,11.52));
  }
  // The two approaches pass either side of the existing boulder, then
  // share a descent into the northbound trail from the neighbouring arch.
  const fork=sign=>{
    const x=4.04+sign*2.68;
    return [{x,z:paths.cross(x)},{x:x+.12*skew,z:5.82},
      {x:x-sign*.28,z:7.65+.09*skew*sign},{x:lerp(x,crest.x,.51),z:crest.z-.16},crest];
  };
  const exit=[crest,{x:crest.x-1.17,z:9.86},{x:1.54,z:10.53},{x:paths.trunk(10.79),z:10.79}];
  const lines=[fork(-1),fork(1),exit];
  const segments=lines.flatMap(line=>line.slice(1).map((b,i)=>{
    const a=line[i],dx=b.x-a.x,dz=b.z-a.z;
    return {x:a.x,z:a.z,dx,dz,inv:1/(dx*dx+dz*dz)};
  }));
  function distance(x,z){
    if(z<.94 || x< -2 || x>8.4)return Infinity;
    let d=Infinity;
    for(const s of segments){
      const u=x-s.x,v=z-s.z,t=clamp((s.dx*u+s.dz*v)*s.inv,0,1);
      d=Math.min(d,(u-t*s.dx)**2+(v-t*s.dz)**2);
    }
    return Math.sqrt(d);
  }
  return {crest,lines,height,distance};
}

// Sample the finished ground, after grade limiting. Each line runs from
// its lower junction to the crest, including the trail from the south.
export function lookoutRoutes(hill,at){
  const routes=hill.lines.map((points,index)=>{
    const way=index===2?[...points].reverse():points;
    const line=[];
    for(let k=1;k<way.length;k++){
      const a=way[k-1],b=way[k],n=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)*6);
      for(let i=k===1?0:1;i<=n;i++){
        const x=lerp(a.x,b.x,i/n),z=lerp(a.z,b.z,i/n),y=at(x,z),p=line.at(-1);
        line.push({x,y,z,arc:p?p.arc+Math.hypot(x-p.x,y-p.y,z-p.z):0});
      }
    }
    return line;
  });
  // At the shared crest the nearest point belongs to all three paths.
  // Compare their outgoing directions a short distance down each fork.
  const branches=routes.map((line,k)=>{
    const a=line.at(-1),b=line.findLast(p=>a.arc-p.arc>=2.65)??line[0];
    const length=Math.hypot(b.x-a.x,b.z-a.z);
    return {line,dx:(b.x-a.x)/length,dz:(b.z-a.z)/length,label:['서쪽','동쪽','남쪽'][k]+' 내리막'};
  });
  function exit(x,z,dx,dz,last){
    if(Math.hypot(x-hill.crest.x,z-hill.crest.z)>=.77)return;
    let pick,best=-Infinity;
    for(const arm of branches){
      // Keep a small dead band around the bisector when looking north.
      const score=(arm.dx*dx+arm.dz*dz)/(Math.hypot(dx,dz)||1);
      const rank=score+(last?.branch && last.line===arm.line ? .15 : 0);
      if(rank>best){pick=arm;best=rank;}
    }
    const {line,label}=pick;
    // Start on the chosen branch, never draw a diagonal through the rock.
    let i=line.length-1,d=Infinity;
    for(let j=i;j>=0 && line.at(-1).arc-line[j].arc<1.33;j--){
      const p=line[j],gap=Math.hypot(x-p.x,z-p.z);
      if(gap<d){i=j;d=gap;}
    }
    const next=hint(line,i,-1,x,z);
    return {...next,distance:next.distance+d,label,branch:true};
  }
  function guide(x,z,dx,dz,last){
    if(z<2 || z>11.3 || Math.hypot(hill.crest.x-x,hill.crest.z-z)<.77 || hill.distance(x,z)>.78)return;
    let line,i,near=Infinity;
    for(const route of routes)for(let j=0;j<route.length;j++){
      const p=route[j],d=(x-p.x)**2+(z-p.z)**2;
      if(d<near){near=d;i=j;line=route;}
    }
    const a=line[Math.max(0,i-4)],b=line[Math.min(i+4,line.length-1)];
    const u=b.x-a.x,v=b.z-a.z,along=(u*dx+v*dz)/(Math.hypot(u,v)*Math.hypot(dx,dz));
    // Glancing across the trail keeps the previous destination. A real
    // reversal updates the guide without tracing a line through the rock.
    const step=Math.abs(along)>.36?Math.sign(along):last?.line===line?last.step:0;
    if(!step)return;
    return hint(line,i,step,x,z);
  }
  function hint(line,i,step,x,z){
    const end=step>0?line.length-1:0,distance=Math.abs(line[end].arc-line[i].arc);
    if(distance<.68)return;
    let j=i;
    while(j!==end && Math.abs(line[j].arc-line[i].arc)<1.68)j+=step;
    const next=line[j];
    return {x:next.x,z:next.z,line,i,step,end,distance,angle:Math.atan2(next.z-z,next.x-x)*180/Math.PI,
      label:step>0?'오르막':'내리막',destination:step>0?'버섯바위 전망대':line===routes[2]?'남쪽 고갯길':'버섯바위 입구'};
  }
  return {exit,guide};
}
