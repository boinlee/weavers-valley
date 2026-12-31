// A sandstone crossing has two different walkable heights at one XZ.
// Only dimensionless section ratios travel from the measured ledge.
// The arch, ramps, gully and the placement of every stone are invented.
import * as THREE from 'three';
const {smoothstep:smooth,clamp,lerp}=THREE.MathUtils;
const median=a=>{const b=a.slice().sort((x,y)=>x-y);return (b[b.length>>1]+b[(b.length-1)>>1])*.5;};
const rgb=c=>new THREE.Color().setRGB(...c.map(x=>x/255),THREE.SRGBColorSpace);

export function rockSection(data,retainColors=false){
  const ids=data.frames;
  if(data.biome!=='dune' || !Array.isArray(ids) || ids.length!==3 || new Set(ids).size!==3 ||
      !ids.every(Number.isInteger) || !Array.isArray(data.outcrops))return;
  for(const {profile,relief:r} of data.outcrops){
    if(!r || !Array.isArray(profile) || profile.length<6 || profile.length>22 ||
       ![r.base,r.hits,r.feet,r.cap].every(a=>Array.isArray(a) && a.length===profile.length))continue;
    if(r.frames && (!Array.isArray(r.frames) || r.frames.length!==3 || r.frames.some((v,i)=>v!==ids[i])))continue;
    if(!profile.every((p,i)=>Array.isArray(p)&&p.length===9&&p.every(Number.isFinite) &&
       (!i || p[0]>profile[i-1][0])))continue;
    const pairs=[];
    for(const [i,p] of profile.entries()){
      const cap=r.cap[i];
      if(!Number.isInteger(r.hits[i]) || r.hits[i]<8 || !Array.isArray(cap) || cap.length!==7 ||
         !cap.every(Number.isFinite) || !Number.isInteger(cap[6]) || cap[6]<5)continue;
      const retreat=p[1]-cap[2],height=cap[1]-r.base[i];
      if(!Number.isFinite(r.base[i]) || retreat<.015 || retreat>.8 || height<.035 || height>1.25)continue;
      const pair={x:p[0],rise:height,recess:retreat,root:r.feet[i]===1};
      // Retain the face and cap from the same matched column. Never
      // substitute colour from an interpolated gap in the upper ledge.
      if(retainColors){
        const colors=[...p.slice(6,9),...cap.slice(3,6)];
        if(colors.every(v=>v>=0 && v<=255))pair.colors=colors;
      }
      pairs.push(pair);
    }
    const roots=pairs.filter(p=>p.root);
    if(pairs.length<5 || roots.length<4)continue;
    const span=roots.at(-1).x-roots[0].x;
    if(span<.32 || span>5 || span<.5*(profile.at(-1)[0]-profile[0][0]))continue;
    const rise=median(roots.map(p=>p.rise)),cut=median(pairs.map(p=>p.recess));
    // Keep relative spacing, excluding interpolated or unmatched caps.
    const knots=pairs.map(p=>({t:(p.x-pairs[0].x)/(pairs.at(-1).x-pairs[0].x),
      rise:clamp(p.rise/rise,.52,1.58),cut:clamp(p.recess/cut,.33,2.6),
      ...(p.colors?{colors:p.colors}:{})}));
    return {paired:pairs.length,roots:roots.length,aspect:clamp(rise/span,.06,.45),
      setback:clamp(cut/rise,.16,1.35),knots};
  }
}

export function causeway(section,seed){
  const phase=(seed%857)*Math.PI*2/857;
  const x=4.31+.32*Math.sin(phase),z=-4.125,span=6.125;
  const lane=1.19+.39*section.setback;
  const crown=2.79+1.03*section.aspect;
  const rows=[];
  // More samples around the concave reveal keep the passage clear to
  // either side. The floor solver interpolates these same deck vertices.
  const stations=[0,.42,.8,1.08,1.28,1.46,1.58,1.69,1.78,1.84,1.89,1.94,2.1,
    2.38,2.77,3.19,3.61,4.03,4.45,4.87,5.29,5.71,6.125];
  for(const u of [...stations.slice(1).reverse().map(v=>-v),...stations]){
    const d=Math.abs(u),t=(u+span)/(2*span),a=section.knots;
    const j=Math.max(1,a.findIndex(p=>p.t>=t)),f=(t-a[j-1].t)/(a[j].t-a[j-1].t);
    const rise=lerp(a[j-1].rise,a[j].rise,f),cut=lerp(a[j-1].cut,a[j].cut,f);
    const weight=1-smooth(d,4.8,span);
    const y=lerp(crown,.49,Math.max(0,d-1.08)/(span-1.08))+.14*(rise-1)*weight;
    const vault=crown-.45-.12*cut-.16*d*d;
    const bottom=lerp(vault,-1.32,smooth(d,1.65,1.94));
    rows.push({z:z+u,y,bottom,rise,cut,weight});
  }
  return {x,z,span,lane,phase,rows,section};
}

// Blend back to untouched ground before reaching the four seams.
export function gorge(plan,x,z,ground){
  const d=Math.abs(z-plan.z),across=Math.abs(x-plan.x);
  if(d>=7.55 || across>=4.42)return ground;
  const weight=(1-smooth(across,2.46,4.42))*(1-smooth(d,6.46,7.55));
  const bed=lerp(-.79,.52,smooth(d,1.02,5.53));
  return lerp(ground,bed,weight);
}

export function bridgePath(plan,paths){
  const {x,z,span}=plan,back=z-span-.21;
  const lines=[
    [{x:paths.trunk(z),z},{x:paths.side(1,z),z}],
    [{x,z:paths.cross(x)},{x,z:back}],
    [{x:paths.trunk(back),z:back},{x:paths.side(1,back),z:back}]
  ];
  return {lines,back,distance(u,v){
    if(u< -2 || u>11 || v>4.5 || v< -11.8)return Infinity;
    return Math.min(Math.hypot(u-x,Math.max(0,back-v,v-lines[1][0].z)),
      ...[lines[0],lines[2]].map(([a,b])=>Math.hypot(v-a.z,Math.max(0,a.x-u,u-b.x))));
  }};
}

export function bridgeDeck(plan,x,z){
  if(Math.abs(x-plan.x)>plan.lane+.08 || Math.abs(z-plan.z)>plan.span)return;
  const rows=plan.rows;
  let i=0,j=rows.length-1;
  while(i+1<j){
    const k=(i+j)>>1;
    if(rows[k].z<z)i=k;else j=k;
  }
  const a=rows[i],b=rows[j];
  return lerp(a.y,b.y,(z-a.z)/(b.z-a.z));
}

// Reuse the exact vertices of the lip to keep a clear line between
// the lens and the boots, even on the downhill side of a steep ramp.
function railHeight(plan,row,i,sign){
  return row.weight*(.42+.17*row.rise+.071*Math.sin(i*1.73+plan.phase+sign));
}
export function deckView(plan,x,y,z,dx,dz,reach){
  const {rows,lane}=plan;
  const local=x-plan.x;
  if(Math.abs(local)>lane+.32 || Math.abs(z-plan.z)>plan.span+.94)return 0;
  let pitch=0;
  const check=(distance,top)=>{
    if(distance<=.015 || distance>reach+.35 || top<=y+.054)return;
    const angle=Math.atan2(top-y-.045,distance);
    pitch=Math.max(pitch,angle-Math.asin(.93*Math.cos(angle)/reach));
  };
  // Each ramp interval is planar. The largest required angle occurs
  // at its end or at a side rail. No uniform resampling of the slope.
  if(Math.abs(dz)>.001)for(const row of rows){
    const d=(row.z-z)/dz;
    if(Math.abs(local+d*dx)<=lane+.065)check(d,row.y);
  }
  if(Math.abs(dx)>.001){
    const sign=Math.sign(dx);
    for(const offset of [.062,.17]){
      const d=(sign*(lane+offset)-local)/dx;
      if(d<=0 || d>reach+.35)continue;
      const v=z+dz*d;
      if(v<rows[0].z || v>rows.at(-1).z)continue;
      const i=rows.findIndex(r=>r.z>=v);
      const j=Math.max(1,i),a=rows[j-1],b=rows[j];
      const k=offset<.1?.89:1;
      check(d,lerp(a.y+k*railHeight(plan,a,j-1,sign),b.y+k*railHeight(plan,b,j,sign),(v-a.z)/(b.z-a.z)));
    }
  }
  return pitch;
}

// A continuous, sealed solid. Sweep the parapets, deck, bedded sides,
// recessed feet and soffit together. There is no box closing the vault.
export function stoneCrossing(plan,tones){
  const {x,lane,rows,phase}=plan;
  const face=rgb(tones.face).lerp(new THREE.Color(0xc37854),.42);
  const dark=rgb(tones.foot).multiplyScalar(.71);
  const top=rgb(tones.cap).lerp(new THREE.Color(0xe0ac79),.55);
  const edge=face.clone().lerp(top,.45);
  const sections=rows.map(({z,y,bottom,rise,cut,weight},i)=>{
    const point=(u,h,c,gain=1)=>({p:[x+u,h,z],c:c.clone().multiplyScalar(gain)});
    const side=sign=>{
      const notch=Math.sin(i*1.73+phase+sign);
      const lip=railHeight(plan,rows[i],i,sign);
      const half=lane+.37+.099*weight*cut;
      const border=[
        point(lane*sign,y,edge),
        point((lane+.062)*sign,y+lip*.89,face),
        point((lane+.17)*sign,y+lip,top),
        point(half*sign,y+lip*.84,edge)
      ];
      for(const [t,w,c] of [[.94,.012,face],[.88,-.07,dark],[.82,.026,edge],[.64,.09,face],
        [.60,-.072,dark],[.55,.057,edge],[.39,.10,face],[.18,.065,dark],[.11,.11,face],[0,-.016,dark]]){
        const offset=weight*(w*(.65+.44*cut)+.033*Math.cos(i*1.47+t*5+sign+phase));
        border.push(point((half+offset)*sign,lerp(bottom,y,t),c,1+.09*notch));
      }
      return border;
    };
    return [...side(-1).reverse(),point(0,y,top),...side(1),point(0,bottom,dark)];
  });
  const vertices=[],colors=[];
  const triangle=(a,b,c)=>{for(const v of [a,b,c]){vertices.push(...v.p);v.c.toArray(colors,colors.length);}};
  for(let i=1;i<sections.length;i++){
    const a=sections[i-1],b=sections[i];
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length;
      triangle(a[j],b[j],a[k]);triangle(a[k],b[j],b[k]);
    }
  }
  for(const i of [0,sections.length-1]){
    const a=sections[i],centre={p:[x,-.46,rows[i].z],c:dark};
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length;
      if(i===0)triangle(centre,a[j],a[k]);else triangle(centre,a[k],a[j]);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(vertices.length/3*2),2));
  g.userData.sandstone=true;
  g.computeVertexNormals();g.computeBoundingBox();
  return g;
}
