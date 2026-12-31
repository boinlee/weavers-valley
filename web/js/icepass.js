// Generated ice formations share the lake's lighting and colour samples.
// The widths and heights below are game-space choices, not surveyed objects.
import * as THREE from 'three';

const {clamp,smoothstep,lerp}=THREE.MathUtils;
const V=THREE.Vector3,C=THREE.Color;

// Split the aligned skyline into three strips. Keep only normalised
// relief and the six-level light measurements, never a camera pose or
// a geometric observation for an area outside the source frame.
export function iceRelief(source,retainLayers=false){
  const w=source.winter,angles=source.ridge?.angles;
  if(!source.vertical || !Array.isArray(angles) || angles.length<18 ||
     !Array.isArray(w?.frames) || w.frames.length!==3 || new Set(w.frames).size!==3 ||
     w.frames.some((id,i)=>!Number.isInteger(id) || id!==source.frames?.[i]) || w.levels!==6 ||
     typeof w.light!=='string' || w.light.length!==8*angles.length ||
     !angles.every((a,i)=>Number.isFinite(a?.[0]) && Number.isFinite(a[1]) && (!i || a[0]>angles[i-1][0])))return;
  let mix;
  try{mix=atob(w.light);}catch{return;}
  if(mix.length!==6*angles.length)return;
  let supported=0;
  for(let i=0;i<mix.length;i++)if(mix.charCodeAt(i))supported++;
  if(supported<2*angles.length)return;
  const profiles=[];
  for(let j=0;j<3;j++){
    const start=Math.floor(j*angles.length/3),end=Math.floor((j+1)*angles.length/3);
    const slopes=angles.slice(start,end).map(a=>a[1]);
    const mean=slopes.reduce((a,b)=>a+b,0)/slopes.length;
    const spread=Math.max(.022,...slopes.map(s=>Math.abs(s-mean)));
    const profile=slopes.map((value,k)=>{
      const levels=retainLayers?[]:null;
      let n=0,light=0;
      for(let l=0;l<6;l++){
        const byte=mix.charCodeAt(6*(start+k)+l);
        if(levels)levels.push(byte?(byte-1)/254:null);
        if(byte){light+=(byte-1)/254;n++;}
      }
      const sample={rise:(value-mean)/spread,lit:n ? light/n : .5};
      if(levels)sample.levels=levels;
      return sample;
    });
    profiles.push(profile);
  }
  return profiles;
}

// The upper silhouette and the snow bank were registered independently.
// Only pair identical bearings, never interpolate across an occluded strip.
// Their angular separation describes relief, not height in metres.
export function iceSections(source,profiles){
  const bank=source.winter?.bank;
  if(!profiles || !Array.isArray(bank) || bank.length<10 || source.ridge?.views!==3 ||
     !bank.every((s,i)=>Number.isFinite(s?.[0]) && Number.isFinite(s[1]) &&
       (!i || s[0]>bank[i-1][0])))return;
  const low=new Map(bank),sectors=[];
  let offset=0;
  for(const profile of profiles){
    const angles=[],gaps=[];
    for(let i=0;i<profile.length;i++){
      const [bearing,rise]=source.ridge.angles[offset++];
      const bottom=low.get(bearing);
      const gap=bottom>0 && bottom<rise?Math.atan(rise)-Math.atan(bottom):null;
      if(gap!=null)angles.push(gap);
      if(sectors.length===1)gaps.push(gap);
    }
    if(angles.length<3)return;
    angles.sort((a,b)=>a-b);
    const mid=angles.length>>1;
    const angle=(angles[mid]+angles[(angles.length-1)>>1])/2;
    // Retain individual matches for the central outcrop. A hole is
    // unknown, not an observed zero-width bank.
    sectors.push({count:angles.length,angle,strength:clamp(angle/.105,0,1),...(gaps.length?{gaps}:{})});
  }
  const pairs=sectors.reduce((n,s)=>n+s.count,0);
  if(pairs<10)return;
  return {sectors,pairs};
}

export function iceShelf(source,profiles,seed){
  const fit=iceSections(source,profiles);
  if(!fit)return;
  const {sectors,pairs}=fit;
  // Rotate the three source sectors as a unit with their surface samples.
  // Stagger and spread the new bases inside the two reserved side trails.
  const phase=(seed%1009)*Math.PI*2/1009;
  const order=[0,1,2].map(i=>(i+seed%3)%3);
  const [west,mid,east]=order.map(i=>sectors[i].strength);
  const centre=4.31+.18*(east-west);
  const columns=order.map((sector,j)=>{
    const {strength}=sectors[sector],i=j-1;
    const gap=2.68+.32*Math.abs(strength-mid);
    const x=Math.min(7.04,centre+i*gap);
    const z=-4.7+((seed&1)?1:-1)*2.9*(strength-.5)+.33*Math.sin(phase+2.28*i);
    return {x,z,sector,strength};
  });
  const back=Math.min(...columns.map(c=>c.z))-1.85;
  const highWest=west>=east;
  const crest={x:centre+(highWest?-.94:.94),z:back-1.37};
  const rise=.42+.65*Math.max(west,mid,east);
  return {columns,crest,highWest,sectors,pairs,rise};
}

// Build the walkable bank in the ground mesh before placing the pillars.
// Taper to the original terrain before the borders, including its tangent.
export function shelfHeight(shelf,x,z){
  if(x<=0 || x>=9.1 || z>=-1 || z<=-11.6)return 0;
  const {crest,rise}=shelf;
  const across=1-smoothstep(Math.abs(x-crest.x),.63,4.56);
  const climb=1-smoothstep(z,crest.z,-1);
  const fall=smoothstep(z,-11.6,crest.z);
  return rise*across*climb*fall*smoothstep(x,0,1.85)*(1-smoothstep(x,7.25,9.1));
}

// Leave two open approaches, both wide enough for a walking capsule.
// Use the same polyline segments for the snow, the map and the route label.
export function icePass(paths,columns,shelf){
  const [west,middle,east]=columns;
  const left=(west.x+middle.x)/2,right=(middle.x+east.x)/2;
  const back=Math.min(...columns.map(c=>c.z))-1.85;
  const nose=Math.max(...columns.map(c=>c.z))+1.85;
  const fork={x:middle.x,z:nose+1.28};
  const lines=[
    [{x:middle.x,z:paths.cross(middle.x)},fork],
    ...[left,right].map(x=>[fork,{x,z:nose},{x,z:back}]),
    [{x:paths.trunk(back),z:back},{x:paths.side(1,back),z:back}]
  ];
  // The steeper half carries a traversable lookout. Join the north
  // path again before the seam rather than ending the trail at the top.
  let climb;
  if(shelf){
    const {crest,highWest}=shelf,from=highWest?left:right;
    const end=-10.63;
    climb=[{x:from,z:back},crest];
    for(let j=1;j<=12;j++){
      const t=j/12;
      climb.push({x:lerp(crest.x,paths.trunk(end),t),z:lerp(crest.z,end,smoothstep(t,0,1))});
    }
    lines.push(climb);
  }
  const segments=lines.flatMap(way=>way.slice(1).map((b,i)=>{
    const a=way[i],dx=b.x-a.x,dz=b.z-a.z;
    return {x:a.x,z:a.z,dx,dz,inv:1/(dx*dx+dz*dz)};
  }));
  return {lines,left,right,back,nose,climb,crest:shelf?.crest,distance(x,z){
    if(x < -3 || x>12 || z<(climb?-12:back-2) || z>4.8)return Infinity;
    let best=Infinity;
    for(const s of segments){
      const u=x-s.x,v=z-s.z,t=clamp((u*s.dx+v*s.dz)*s.inv,0,1);
      best=Math.min(best,(u-t*s.dx)**2+(v-t*s.dz)**2);
    }
    return Math.sqrt(best);
  }};
}

// Each ring closes onto the same corner on the next facet. Abrupt changes
// in section form the exposed ledges below the wind-scoured snow cap.
function pillar(mark,phase,light,profile){
  const {x,z,y,r,height:h}=mark;
  const ice=(light?.water??new C(0x659eb4)).clone().lerp(new C(0x4390bb),.45);
  const deep=ice.clone().multiply(new C(.28,.49,.69));
  const snow=(light?.snow??new C(0xe0ecee)).clone().lerp(new C(0xf0fdff),.49);
  const rim=ice.clone().lerp(new C(0xc1f3fb),.63);
  const verts=[],colors=[],n=15;
  const lean=.25*Math.sin(phase),wind=.23*Math.cos(phase*1.7);
  const rings=[
    [-.34,1.01,deep], [.03,1.02,rim], [.13,.88,ice], [.23,.91,ice],
    [.29,.83,deep], [.31,.85,ice], [.43,.85,ice], [.45,.86,rim],
    [.46,.84,ice], [.7,.76,ice], [.79,.73,rim], [.815,.78,snow],
    [.88,.68,snow], [.96,.30,snow]
  ].map(([t,w,tint])=>Array.from({length:n},(_,i)=>{
    const a=phase+i*2*Math.PI/n+.044*Math.cos(phase+3*i);
    const trace=profile?.[Math.round((.5+.5*Math.cos(a))*(profile.length-1))];
    const notch=trace?.rise??0,exposure=trace?.lit??.5;
    const column=.94+.086*Math.sin(i*2.7+phase)+.075*Math.cos(5*t+i);
    const width=r*w*(column+.075*notch+.066*Math.sin(7*a+phase));
    const tilt=.059*Math.cos(a+.7)+.026*Math.sin(3*a+phase)+.10*notch*(.35+.65*t);
    const edge=.046*Math.sin(2*a-3*t+phase)+.019*Math.sin(8*t+phase);
    const v=new V(x+width*Math.cos(a)+t*lean,y+h*(t+tilt+edge),z+.87*width*Math.sin(a)+wind*t);
    const seam=Math.sin(4*a+phase+1.23*t);
    const c=tint.clone().multiplyScalar(.85+.21*exposure+.10*seam);
    if(t>.04 && t<.8){
      const glint=THREE.MathUtils.smoothstep(seam,.47,1);
      c.lerp(rim,(.07+.4*glint)*(.48+.64*exposure));
    }
    return {v,c};
  }));
  function face(a,b,c,gain){
    for(const knot of [a,b,c]){
      verts.push(knot.v.x,knot.v.y,knot.v.z);
      colors.push(knot.c.r*gain,knot.c.g*gain,knot.c.b*gain);
    }
  }
  for(let i=0;i<n;i++){
    const j=(i+1)%n,bright=.92+.13*Math.sin(3.7*i+phase);
    for(let k=1;k<rings.length;k++){
      const a=rings[k-1],b=rings[k];
      face(a[i],b[i],a[j],bright);face(a[j],b[i],b[j],bright);
    }
    face({v:new V(x,y-.34*h,z),c:deep},rings[0][i],rings[0][j],1);
    face({v:new V(x+lean,y+h,z+wind),c:snow},rings.at(-1)[j],rings.at(-1)[i],1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(verts.length/3*2),2));
  g.computeVertexNormals();g.computeBoundingBox();
  return g;
}

export function iceColumns(data,at,probes,solid,landmarks){
  const phase=(data.seed%1009)*Math.PI*2/1009;
  const columns=[];
  for(const i of [-1,0,1]){
    const site=data.generated.iceShelf?.columns[i+1];
    const x=site?.x??(4.45+i*2.74),z=site?.z??(-4.62+.72*Math.sin(phase+2.28*i));
    const height=(i===0?4.96:2.95)+.49*Math.cos(phase+2.6*i)+i*.36+1.46*((site?.strength??.5)-.5);
    const r=i===0 ? .76 : .63;
    const mark={kind:'rock',ice:true,x,z,y:at(x,z),height,r,observed:false};
    const g=pillar(mark,phase+i*1.8,data.climate,data.generated.iceRelief?.[site?.sector??(i+1)]);
    const box=g.boundingBox,position=g.attributes.position;
    let radius=0;
    for(let j=0;j<position.count;j++){
      const u=position.getX(j)-x,v=position.getZ(j)-z;
      radius=Math.max(radius,u*u+v*v);
    }
    mark.cameraRadius=Math.sqrt(radius)+.042;
    probes.push({x,z,top:box.max.y,r:r+.12});
    columns.push(mark);landmarks.push(mark);solid.push(g);
  }
  return columns;
}
