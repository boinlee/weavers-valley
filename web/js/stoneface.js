// Profiles below describe relative relief on the screen, not a metric
// reconstruction behind the camera. Keep only the supported cross sections.
import * as THREE from 'three';
import {rockSection} from './causeway.js';
import {iceRelief} from './icepass.js';

const {clamp,lerp,smoothstep:smooth}=THREE.MathUtils;
const C=THREE.Color;
const mid=a=>{
  a.sort((x,y)=>x-y);
  return (a[a.length>>1]+a[(a.length-1)>>1])*.5;
};

// Use a continuous part of a transverse strip, independently for near
// and far ground. A hole between them must never become a measured slope.
function strip(points,near){
  if(points.length<36)return;
  const z=points.map(p=>p[1]),first=Math.min(...z),span=Math.max(...z)-first;
  if(span<9)return;
  const bins=new Map();
  for(const p of points){
    const t=(p[1]-first)/span;
    if(near?t<=.57:t>=.39)continue;
    const column=Math.floor(p[0]/3);
    if(!bins.has(column))bins.set(column,[]);
    bins.get(column).push(p);
  }
  let run=[],best=[];
  for(const [k,rows] of [...bins].sort(([a],[b])=>a-b)){
    if(rows.length<3 || new Set(rows.map(q=>q[1])).size<2)continue;
    if(run.at(-1)?.k!==k-1)run=[];
    const median=j=>mid(rows.map(q=>q[j]));
    const light=(median(3)*.21+median(4)*.72+median(5)*.07)/255;
    run.push({k,y:median(2),n:rows.length,light});
    if(run.length>best.length)best=run;
  }
  const count=best.reduce((n,q)=>n+q.n,0);
  if(best.length<4 || count<24)return;
  const h=best.map(q=>q.y),y=mid(h),range=Math.max(...h)-Math.min(...h);
  const knots=best.map((q,i)=>[i/(best.length-1),clamp((q.y-y)/Math.max(135,range*.71),-1,1),
    clamp(q.n/18-.5,-1,1),q.light]);
  return {kind:'strip',count,relief:Math.min(1,range/485),knots};
}

function valid(plan){
  const {kind,count,relief,knots}=plan??{};
  return ['strip','ledge','snow'].includes(kind) && Number.isInteger(count) && count<=1980 &&
    Number.isFinite(relief) && relief>=0 && relief<=1 && Array.isArray(knots) &&
    knots.length>=4 && knots.length<=96 && count>=knots.length && knots[0]?.[0]===0 &&
    knots.at(-1)?.[0]===1 && knots.every((k,i)=>Array.isArray(k) && k.length===4 &&
      k.every(Number.isFinite) && (!i || k[0]>knots[i-1][0]) && Math.abs(k[1])<=1 &&
      Math.abs(k[2])<=1 && k[3]>=0 && k[3]<=1);
}

export function stoneFaces(data,cells){
  if(data.generated){
    const plans=data.generated.stoneFaces;
    return [-1,1].map((_,i)=>valid(plans?.[i])?plans[i]:undefined);
  }
  if(!cells.length)return [];
  const section=rockSection(data);
  const ice=data.ridge?.views===3 && iceRelief(data);
  return [-1,1].map(sign=>{
    if(section){
      const {paired,aspect,setback,knots}=section;
      // The front and cap support a height and setback at each matched
      // column. The opposite spur uses the profile in the other order.
      const plan={kind:'ledge',count:paired,relief:clamp(aspect*3.4,0,1),
        knots:knots.map(k=>[k.t,clamp((k.rise-1)*2.6,-1,1),clamp((k.cut-1)*.75,-1,1),setback/1.35])};
      if(valid(plan))return plan;
    }
    if(ice){
      const part=ice[sign<0?0:2],n=part.length;
      const start=sign<0?0:data.ridge.angles.length-n;
      const bearings=data.ridge.angles.slice(start).map(a=>a[0]);
      const x=bearings[0],width=bearings[n-1]-x;
      const plan={kind:'snow',count:n,relief:.67,knots:part.map((p,i)=>
        [(bearings[i]-x)/width,p.rise,2*p.lit-1,p.lit])};
      if(valid(plan))return plan;
    }
    return strip(cells,sign>0);
  });
}

const mix=(a,b,t)=>a.map((v,i)=>lerp(v,b[i],t));
function atKnot(knots,t){
  let j=1;
  while(j+1<knots.length && knots[j][0]<t)j++;
  const a=knots[j-1],b=knots[j];
  return mix(a,b,clamp((t-a[0])/(b[0]-a[0]),0,1));
}

// Sweep a closed section along the pass. Each cross section is a loop
// in a constant-Z plane, with individual feet on the walking triangles.
// Tessellate the ridge at the source knots and in long gaps between them.
export function facetedStone(plan,side,phase,at,probes,rock,x,z,snow){
  const {sign}=side,{kind,knots,relief}=plan;
  const ledge=kind==='ledge',ice=kind==='snow';
  const base=at(x,z),seed=phase*sign,flip=sign<0;
  const length=1.5+.085*Math.cos(seed+2.7*sign)+(ledge?.09:0);
  const height=(ledge?1.56+.51*relief:ice?1.72:1.28+.57*relief)+.1*Math.sin(seed+sign);
  const color=rock.clone();
  if(ice)color.lerp(new C(0x6698b5),.54);
  const cap=new C(snow?0xf5fcff:ledge?0xffd097:0xa9b678);
  const bands=side.ridgeway.profile?.bands;
  if(bands){
    const rgb=c=>new C().setRGB(...c.color.map(k=>k/255),THREE.SRGBColorSpace);
    color.lerp(rgb(bands[1]),snow?.33:.22);
    cap.lerp(rgb(bands[4]),snow?.22:.36);
  }

  // Section loops wind counterclockwise looking from +Z. Stone under
  // the soil closes the shell even where the two sides have different Y.
  const levels=ice ? [[0,1],[.36,.93],[.44,.82],[.47,.88],[.76,.83],[.91,.64],[1,.21]] :
    ledge ? [[0,1],[.17,.95],[.26,.76],[.31,.92],[.54,.94],[.59,.73],[.62,.85],[.81,.78],[.89,.84],[.98,.64],[1,.32]] :
      [[0,1],[.32,.97],[.52,.81],[.58,.85],[.77,.74],[.93,.48],[1,.25]];
  const stations=[];
  for(let i=1;i<knots.length;i++){
    const a=knots[i-1][0],b=knots[i][0],n=Math.ceil((b-a)*13);
    for(let j=0;j<n;j++)stations.push(lerp(a,b,j/n));
  }
  stations.push(1);
  const front=[],rear=[],spine=[],rings=[],vertices=[],colors=[];
  let top=0;
  for(const t of stations){
    const [,rise,cut,lit]=atKnot(knots,flip?1-t:t);
    const v=z+(2*t-1)*length;
    const tip=1-smooth(Math.min(t,1-t),0,.22);
    const sway=.067*Math.sin(t*6.5+seed)+.067*sign*cut;
    const spread=(.704+.043*Math.cos(t*10+seed)+.047*cut)*(1-.52*tip);
    const h=height*(1+.235*rise-.26*tip+.059*Math.sin(7*t+seed));
    const crest=base+h;
    const lean=sign*(.063+.108*cut)*(ledge?1:.72);
    const center=x+sway;
    const crown={x:center+lean,y:crest,z:v};
    spine.push(crown);
    const ring=[];
    for(const dir of [1,-1]){
      const flank=[];
      const edge=center+dir*spread;
      (dir>0?front:rear).push({x:edge,z:v});
      const floor=at(edge,v);
      for(const [j,[f,w]] of levels.entries()){
        const shelf=Math.sin(12*t+seed+dir+2.1*j)*.046*smooth(f,0,.22);
        const u=center+lean*f+dir*spread*(w+shelf);
        const y=f===0?floor-.52:lerp(floor,crest,f)+
          Math.sin(9*t+seed+dir)*.043*smooth(f,0,.38)*(1-smooth(f,.68,.98));
        const face=color.clone().lerp(cap,smooth(f,ledge?.85:.65,1)*(ice?1:.84));
        const shadow=levels[j+1]?.[1]>w?.65:1;
        face.multiplyScalar(shadow*(.76+.38*lit+.08*dir*sign+.09*Math.sin(j*1.7+t*14+seed)));
        flank.push({p:[u,y,v],c:face});
        top=Math.max(top,y-base);
      }
      ring.push(...(dir===1?flank:flank.reverse()));
    }
    rings.push(ring);
  }
  const tri=(a,b,c)=>{
    for(const v of [a,b,c]){vertices.push(...v.p);v.c.toArray(colors,colors.length);}
  };
  const n=rings[0].length;
  for(let j=1;j<rings.length;j++){
    const a=rings[j-1],b=rings[j];
    for(let i=0;i<n;i++){
      const k=(i+1)%n;
      tri(a[i],a[k],b[i]);tri(a[k],b[k],b[i]);
    }
  }
  for(const end of [0,rings.length-1]){
    const rim=rings[end],c=spine[end];
    const core={p:[c.x,lerp(at(c.x,c.z),c.y,.43),c.z],c:color};
    for(let i=0;i<n;i++){
      const k=(i+1)%n;
      if(end)tri(core,rim[i],rim[k]);else tri(core,rim[k],rim[i]);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(vertices.length/3*2),2));
  geometry.computeVertexNormals();geometry.computeBoundingBox();
  for(const j of [-1,0,1]){
    const v=z+j*length*.64;
    const near=spine.filter(p=>Math.abs(p.z-v)<length*.4);
    probes.push({x,z:v,r:j?.77:.89,top:Math.max(...near.map(p=>p.y))+.075});
  }
  const mark={kind:'ridgeStone',x,y:base,z,sign,outline:[...front,...rear.reverse()],spine,
    style:kind,samples:plan.count,observed:false,height:top,count:side.ridgeway.profile?.count??0};
  return {geometry,mark};
}
