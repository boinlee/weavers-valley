// Generated slopes outside the video survey. Both branches use the same
// local x/z system and terrain triangles as the lowland paths.
import * as THREE from 'three';
import {ridgeSurvey,ridgeway,traverseX} from './ridgeway.js';
const {smoothstep:smooth,lerp,clamp}=THREE.MathUtils;
export const summit=19.75, saddle=29;
export const passZ=2.5;

// The two ends of every connecting path meet at the same height, grade
// and bearing. No slope under a walker is refitted when a neighbour loads.
// The north/south footpath is shared by both slopes. The middle two
// triangles are level across the track. Its width and depth repeat at
// the next row, including where a fourth neighbour has not loaded yet.
export function notchTrack(u,z){
  const edge=Math.abs(saddle-u);
  if(edge>=1.32)return 0;
  const a=z*Math.PI/12;
  const width=.96+.15*Math.cos(5*a)+.085*Math.sin(12*a)+.058*Math.sin(17*a);
  return 1-smooth(edge,.28,width);
}
export function saddleHeight(z,u=saddle){
  const a=z*Math.PI/12;
  const grade=3.61+.24*Math.cos(2*a)-.19*Math.sin(a)+.095*Math.sin(4*a);
  const tread=notchTrack(u,z);
  return tread ? grade-tread*(.11+.028*Math.sin(3*a)+.017*Math.cos(8*a)) : grade;
}
export function saddlePath(x){
  const t=clamp((Math.abs(x)-summit)/(saddle-summit),0,1);
  return passZ-.39*Math.sin(Math.PI*t)**2;
}

// The climb behind the cairn is new terrain. The measured depth strip
// supplies the curvature and relative relief, not a world-space position.
function backShelf(rows,center){
  if(!rows)return;
  const samples=rows.map(r=>r.mm);
  const lo=Math.min(...samples),span=Math.max(...samples)-lo;
  const from=Math.abs(center(8.2)),to=traverseX;
  const at=u=>clamp((u-from)/(to-from),0,1)*(rows.length-1);
  const rel=u=>{
    const t=at(u),i=Math.min(rows.length-2,Math.floor(t));
    return (lerp(samples[i],samples[i+1],smooth(t-i,0,1))-lo-.5*span)/Math.max(150,span);
  };
  const path=u=>8.23+.88*rel(u);
  const height=.61+Math.min(.46,span*.0013);
  const rise=(u,z)=>{
    if(z<5.05 || z>11.52 || u<=from || u>=to)return 0;
    const section=smooth(u,from,from+2.18)*(1-smooth(u,to-2.04,to));
    return section*(height+.19*rel(u))*(1-smooth(Math.abs(z-path(u)),.49,2.72));
  };
  const distance=(u,z)=>Math.hypot(z-path(u),Math.max(0,from-u,u-to));
  return {from,to,path,at,distance,rise,rows,count:rows.reduce((a,b)=>a+b.n,0)};
}

export function highlands(data,phase,shed){
  const slopes=data.ridge?.angles||[];
  const {bands,faces,shelves}=ridgeSurvey(data);
  const sides=[-1,1].map(sign=>{
    const half=slopes.filter(([a])=>a*sign>0);
    const mean=half.length ? half.reduce((v,p)=>v+p[1],0)/half.length : .13;
    // The film only gives a direction to the ridgeline. Use its relief
    // to vary the silhouette, never as a measured depth or elevation.
    const lift=clamp(mean*3.6,.24,.92);
    const arch=!data.generated && !!slopes.length && (data.biome==='snow'?-1:1)===sign;
    const name=sign<0?'left':'right';
    const back=shed?.side===sign ? 7.32 : -7.32;
    const center=z=>sign*(summit+.44*Math.sin(.53*z+phase+sign)*
      (1-smooth(Math.abs(z),8.3,11.7))*(arch?smooth(Math.abs(z+2.25),1.4,4):1));
    const lanes=[
      {name:name+'Rise',z:2.5},
      {name:name+'Return',z:back},
    ];
    const shelf=backShelf(shelves[+(sign>0)],center);
    return {sign,center,lift,arch,lanes,shelf,face:faces[+(sign>0)],ridgeway:ridgeway(bands,phase,sign),name:name+'Crest'};
  });
  const flank=x=>sides[+(x>0)];
  function height(x,z,y,edge){
    const u=Math.abs(x);
    if(u<=11.4)return y;
    const side=flank(x),a=phase+side.sign;
    const bend=.17*Math.cos(z*.66+a)+.13*Math.sin(x*.91-z*.34+a);
    const rise=clamp((u-10.5)/9,0,1);
    const rim=4.02+edge*(side.lift+bend)+.15*Math.cos(z*Math.PI/6);
    const ramp=.24+rise*(rim-.24)+.14*Math.sin(rise*Math.PI*2);
    // Leave a shallow shelf under the lookout and carry the outer bank
    // past the playable boundary until the ground disappears into haze.
    const crest=ramp+(1-smooth(u,17.2,19.55))*(.43+.13*Math.sin(x*.9))*Math.cos(z*Math.PI/6)
      -smooth(u,21.5,28)*(.94+.36*Math.cos(z*Math.PI/4)+.27*Math.sin(x*.66+phase)*edge);
    const bank=lerp(y,crest,smooth(u,11.4,15.65));
    const base=side.ridgeway.height(u,z,lerp(bank,saddleHeight(z,u),smooth(u,24.25,saddle-.5)));
    return side.shelf?base+side.shelf.rise(u,z):base;
  }
  // Reserve the two approaches before scattering generated scenery.
  // Never move an observed object. The collision fitter handles those.
  function spare(x,z,r){
    if(Math.abs(x)<8.6 || Math.abs(x)>18)return {x,z};
    const side=flank(x),margin=r+.94;
    const safe=(u,q)=>side.lanes.every(l=>Math.abs(q-l.z)>margin) &&
      (!shed || shed.clearance(u,q)>r+1.4);
    if(safe(x,z))return {x,z};
    // A wide boulder can have no legal row between the porch and both
    // uphill junctions. Try the outer slope before giving up that rock.
    for(let u=Math.abs(x);u+r<18.7;u+=.42){
      for(let i=1;i<=110;i++){
        for(const d of [1,-1]){
          const v=z+d*.21*i;
          if(Math.abs(v)+r<11.65 && safe(side.sign*u,v))return {x:side.sign*u,z:v};
        }
      }
    }
    return null;
  }
  function distance(x,z,open){
    if(Math.abs(x)<6.2)return Infinity;
    const side=flank(x);
    let d=open(side.name,z)?Math.abs(x-side.center(z)):Infinity;
    if(Math.abs(x)>18.3)d=Math.min(d,Math.hypot(z-saddlePath(x),
      Math.max(0,Math.abs(side.center(passZ))-Math.abs(x))));
    for(const lane of side.lanes){
      if(!lane.center || !open(lane.name,x))continue;
      const u=clamp(x,lane.from,lane.to);
      d=Math.min(d,Math.hypot(u-x,z-lane.center(u)));
    }
    if(side.shelf && z>4 && Math.abs(x)>17)d=Math.min(d,side.shelf.distance(Math.abs(x),z));
    if(side.descent && z>3.2)d=Math.min(d,side.descent.distance(x,z));
    return Math.min(d,side.ridgeway.distance(Math.abs(x),z))+.16;
  }
  return {sides,flank,height,spare,distance};
}

// Sweep a closed, irregular section up the two piers and across the crown.
// Both the concave underside and the back take part in ray and body tests.
export function stoneArch(side,at,data,probes,z=-2.25){
  const x=side.center(z),y=at(x,z),snow=data.biome==='snow';
  const phase=(data.seed%283)*.0222;
  const path=[
    [-2.67,-1.9,1.06],[-2.73,-.36,1.03],[-2.74,.41,.92],[-2.66,.9,.79],
    [-2.72,1.04,.76],[-2.74,1.43,.85],[-2.7,2.14,.76],[-2.63,2.54,.68],
    [-2.61,2.66,.79],[-2.42,3.34,.78],[-1.97,3.86,.8],[-1.38,4.21,.72],
    [-.74,4.36,.65],[-.23,4.44,.6],[.45,4.39,.7],[.99,4.32,.66],
    [1.61,4.08,.8],[2.09,3.8,.81],[2.47,3.18,.72],[2.63,2.61,.76],
    [2.59,2.3,.7],[2.57,2.16,.8],[2.61,1.47,.91],[2.64,1.03,.77],
    [2.58,.74,.9],[2.62,.16,1.06],[2.66,-.44,1.1],[2.61,-1.8,1.08]
  ];
  const verts=[],colors=[],V=THREE.Vector3,C=THREE.Color;
  const sample=data.outcrops?.[0]?.profile;
  const base=new C(snow?0x7294aa:0xb85a34);
  if(sample?.length && !snow){
    const chip=sample[Math.floor(sample.length/2)];
    base.lerp(new C().setRGB(...chip.slice(6,9).map(c=>c/255),THREE.SRGBColorSpace),.35);
  }
  const cap=new C(snow?0xf6ffff:0xf3bf83),shade=new C(snow?0x4a6281:0x633831);
  const layers=path.map(([u,v,r],i)=>{
    const [a,b]=path[Math.max(i-1,0)],[c,d]=path[Math.min(i+1,path.length-1)];
    const len=Math.hypot(c-a,d-b),angle=Math.atan2(d-b,c-a);
    const center=new V(x+u,y+v,z+.14*Math.sin(1.3*u+.81*v+phase));
    const points=[];
    for(let j=0;j<13;j++){
      const t=j*Math.PI*2/13+.048*Math.sin(i+j*7+phase);
      const scale=r*(.975+.074*Math.cos(3*t+.7*v)+.06*Math.sin(5*t+i*.29+phase));
      const h=Math.cos(t)*scale;
      const point=center.clone().add(new V(-(d-b)/len*h,(c-a)/len*h,Math.sin(t)*scale*.86));
      const top=Math.max(0,Math.cos(angle)*Math.cos(t));
      const warm=.5+.5*Math.cos((point.y-y)*6.7+.4*point.x+.52*point.z);
      const col=base.clone().lerp(shade,.23*(1-warm)+.15*(1-Math.sin(t))*.5)
        .lerp(cap,smooth(top,.25,.94)*(snow?.96:.68)).multiplyScalar(.92+.17*warm);
      points.push({point,col});
    }
    return {center,points};
  });
  const triangle=(...corners)=>{
    for(const {point,col} of corners){
      verts.push(point.x,point.y,point.z);colors.push(col.r,col.g,col.b);
    }
  };
  for(let i=0;i<layers.length;i++){
    const {center,points:a}=layers[i],b=layers[i+1]?.points;
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length;
      if(b){triangle(a[j],a[k],b[k]);triangle(a[j],b[k],b[j]);}
      if(!i)triangle({point:center,col:base},a[k],a[j]);
      if(!b)triangle({point:center,col:base},a[j],a[k]);
    }
  }
  const feet=[layers[2].center,layers.at(-3).center];
  for(const p of feet)probes.push({x:p.x,z:p.z,r:.94,top:y+2.64,outerPier:Math.abs(p.x)>Math.abs(x)});
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(verts.length/3*2),2));
  geometry.computeVertexNormals();
  if(data.biome==='dune')geometry.userData.sandstone=true;
  return {geometry,mark:{kind:'arch',x,y,z,feet,observed:false,snow,faces:verts.length/9}};
}
