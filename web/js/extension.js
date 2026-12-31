// An address relative to the entry clip gives the same terrain from either
// approach, even after the original geometry has left the streaming window.
import * as THREE from 'three';
import {ridgeSurvey} from './ridgeway.js';
import {sandstone} from './sandstone.js';
import {rockSection,causeway} from './causeway.js';
import {district} from './habitat.js';
import {placeName} from './waypost.js';
import {stoneArch} from './highlands.js';
import {iceRelief,iceSections,iceShelf} from './icepass.js';

function seedAt(seed,row,col){
  let n=(seed+Math.imul(col,0x9e3779b1)+Math.imul(row,0x85ebca77))>>>0;
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)||1;
}

const names={
  snow:['눈꽃 바위문','푸른 얼음기둥','눈 덮인 버섯바위'],
  meadow:['풀꽃 바위문','풀밭 선돌','바람 언덕'],
  garden:['노을 바위문','숲속 선돌','햇살 언덕'],
  dune:['붉은 바위문','모래 기둥','사암 버섯바위']
};

export function extension(base,row,col){
  const source=base.info.landscape,seed=seedAt(source.seed,row,col);
  const kind=((col+2*row-1)%3+3)%3;
  const plan=district(source,seed,row,col,seedAt(source.seed,1,0));
  const sand=sandstone(source);
  const stone=kind===1 && !plan && sand && rockSection(source);
  const title=stone?'사암 돌다리':plan?.title??(names[source.biome]??names.meadow)[kind];
  const id=base.id+'@'+col+','+row;
  return {id,title,generated:true,create(){
    const generated={row,col,kind,source:placeName(base.info),origin:base.id};
    const {bands,faces,shelves}=ridgeSurvey(source);
    if(shelves.some(Boolean))generated.shelves=shelves;
    if(faces.some(Boolean))generated.stoneFaces=faces;
    if(bands)generated.ridgeBands=bands;
    if(kind===2 && !plan){
      const section=sand && rockSection(source,true);
      const snow=source.biome==='snow' && iceRelief(source,true);
      if(section)generated.hoodoo={stone:section};
      else if(snow)generated.hoodoo={snow,banks:iceSections(source,snow)};
    }
    if(plan)generated.district=plan;
    else if(kind===1 && source.biome==='snow' && base.terrain.light?.water){
      const profile=iceRelief(source);
      if(profile){
        generated.iceRelief=profile;
        const shelf=iceShelf(source,profile,seed);
        if(shelf)generated.iceShelf=shelf;
      }
    }
    if(stone)generated.crossing=causeway(stone,seed);
    if(sand)generated.sandstone=sand;
    const {biome,ground,sky,scale}=source;
    // Preserve aggregate characteristics, never clone the camera fit,
    // named objects, tracks or survey points onto an invented location.
    const d={seed,biome,ground,sky,scale,generated,place:title,
      frames:[],tracks:0,survey:[],posts:[],swing:null,climate:base.terrain.light};
    const samples=source.survey.filter(p=>p[6]===1 || p[6]===4);
    if(samples.length){
      const mean=samples.reduce((s,p)=>s+p[2],0)/samples.length;
      const rms=Math.sqrt(samples.reduce((s,p)=>s+(p[2]-mean)**2,0)/samples.length);
      generated.relief=THREE.MathUtils.clamp(.75+rms/880,.75,1.23);
    }
    const angles=source.ridge?.angles;
    if(angles?.length){
      const mean=angles.reduce((s,p)=>s+p[1],0)/angles.length,phase=(seed%997)*.0063;
      d.ridge={color:source.ridge.color,angles:Array.from({length:41},(_,i)=>{
        const a=(i-20)*.067;
        return [a,mean*(1+.24*Math.cos(6*a+phase)+.14*Math.sin(13*a-phase)+.12*Math.cos(19*a+phase*3))];
      })};
    }
    return {id,info:{title,landscape:d}};
  }};
}

// Reserve the central path. Bury each foundation in the actual triangles.
export function formation(data,at,probes,solid,landmarks,part,shape,palette){
  const {kind}=data.generated;
  const x=4.45,z=-4.7,phase=(data.seed%613)/613;
  if(kind===0){
    const arch=stoneArch({center:()=>x},at,data,probes,z);
    solid.push(arch.geometry);landmarks.push(arch.mark);
    return;
  }
  const ice=data.biome==='snow',stone=ice?new THREE.Color(0x79a9c3):palette[3].clone();
  const cap=ice?new THREE.Color(0xeffbff):palette[1].clone();
  for(let i=0;i<(kind===1?3:2);i++){
    const u=x+(i-1)*1.83,v=z+Math.sin(phase*6+2.8*i)*1.04;
    const ground=at(u,v),height=2.34+phase+1.49*(i===1),r=kind===1?.67:.52;
    const top=kind===1?r*.85:1.37;
    part(shape,stone.clone().multiplyScalar(.86+.14*i),u,ground+.39*height,v,
      r,height*.74,r*.88,phase+i,true);
    part(shape,cap,u,ground+height*.86,v,top,.46+.16*phase,top*.9,phase*.75+i,true);
    landmarks.push({kind:'rock',x:u,z:v,r,height,observed:false});
  }
}

// A continuous side path through the opening, rounding the back of the
// western pier to meet the main trail. Share its geometry with the map.
export function archPath(paths){
  const x=3.25,z=-6.32,r=1.2;
  const north=z-r,east=x+r;
  const points=[{x:east,z:paths.cross(east)}];
  for(let i=0;i<=14;i++){
    const a=i*Math.PI/28;
    points.push({x:x+r*Math.cos(a),z:z-r*Math.sin(a)});
  }
  points.push({x:paths.trunk(north),z:north});
  return {points,distance(u,v){
    if(u>=x && v<=z)return Math.abs(Math.hypot(u-x,v-z)-r);
    const leg=Math.hypot(u-east,Math.max(z-v,0,v-points[0].z));
    const back=Math.hypot(v-north,Math.max(points.at(-1).x-u,0,u-x));
    return Math.min(leg,back);
  }};
}
