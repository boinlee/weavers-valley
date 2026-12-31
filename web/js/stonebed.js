// Match the raised, walkable shelf to the three cameras. Keep the same
// ground triangles for rendering, grounding, picking and the chase camera.
import * as THREE from 'three';
import {floorTriangle,fitContacts} from './groundfit.js';

export function bedProfile(item,bed=item?.relief?.bed){
  const r=item?.relief,c=r?.camera;
  const array=(a,n)=>Array.isArray(a) && a.length===n && a.every(Number.isFinite);
  if(!bed || !c || c.basis || !array(bed.frames,3) || !array(r.frames,3) || new Set(r.frames).size!==3 || !r.frames.every((f,i)=>f===bed.frames[i]) ||
     !Array.isArray(r.flanks) || !r.flanks.some(e=>e?.side===bed.side) || ![0,1].includes(bed.side) ||
     !array(bed.box,4) || !array(item.box,4) || !item.profile?.length || !Array.isArray(bed.rows) || bed.rows.length<5 || bed.rows.length>16 ||
     !Number.isInteger(bed.breaks) || !Number.isInteger(bed.support) || !(bed.breaks>=9 && bed.support>=35 && c.fx>0 && c.fy>0))return;
  const [u,v,width,height]=bed.box,d0=2-item.profile.at(bed.side?-1:0)[1];
  if(u<0 || u+width>c.width || v<0 || v+height>c.height ||
     (bed.side?u<item.box[0]+item.box[2]:u+width>item.box[0]))return;
  const points=[];
  let previous=-1;
  for(const row of bed.rows){
    if(!array(row,11))return;
    const [col,y,a,b,n,...colors]=row,d=.5*(a+b);
    if(!Number.isInteger(n) || col<=previous || col<u || col>=u+width || y<v || y>=v+height || n<1 ||
       Math.abs(a-b)>.0301*d0 || d<1.037*d0 || d>1.185*d0 || !colors.every(t=>t>=0 && t<=255))return;
    const point={x:(col-c.width/2)*d/c.fx,y:c.eye-(y-c.height/2)*d/c.fy,z:2-d,
      col,row:y,high:colors.slice(0,3),low:colors.slice(3),n};
    if(!(point.y>-.41 && point.y<1 && Math.abs(point.x)<8.5 && point.z> -10.8 && point.z< -1))return;
    points.push(point);previous=col;
  }
  const first=points[0],last=points.at(-1);
  if(last.x-first.x<.33 || last.x-first.x>2.8)return;
  return points;
}

export function seatBed(data,heights,fixed,{N,res,width,half}){
  if(data.biome!=='dune' || data.deck || data.courtyard)return;
  const source=data.outcrops?.find(o=>o.relief?.bed);
  const points=bedProfile(source);
  // Keep the shared boundary and the neighbours used by curvature
  // constraints out of the fit, even in an old or truncated save.
  if(!points || !source.relief.frames.every((v,i)=>data.frames?.[i]===v) ||
     points.some(p=>Math.abs(p.z)>half-6.5/res))return;
  const triAt=(x,z)=>floorTriangle((x+width)*res,(z+half)*res,N);
  const locks=new Set();
  const lock=(x,z)=>triAt(x,z).forEach(([k])=>locks.add(k));
  for(const o of data.outcrops){
    for(const [x,z] of o.profile)lock(x,z);
    for(const end of o.relief?.flanks??[])lock(end.anchor[0]+end.offsets[0],end.anchor[1]);
  }
  for(const p of data.rail?.anchors??[])if(p.contact)lock(p.x,p.z);
  const taps=[],area=new Set();
  for(const p of points){
    const tri=triAt(p.x,p.z);
    p.before=tri.reduce((h,[k,a])=>h+heights[k]*a,0);
    if(p.y-p.before>.38 || p.before-p.y>.18)return;
    taps.push({h:p.y,tri,weight:Math.min(1,p.n/25)});
    const i=Math.round((p.x+width)*res),j=Math.round((p.z+half)*res);
    for(let u=-4;u<=4;u++)for(let v=-4;v<=4;v++){
      const k=i+u+N*(j+v);
      if(!locks.has(k) && !fixed[k] && u*u+v*v<=16)area.add(k);
    }
  }
  if(!points.some(p=>p.y-p.before>.065))return;
  const prior=new Map(Array.from(area,k=>[k,heights[k]]));
  // Project onto a bounded slope and curvature after each fitting pass.
  // The camera-facing foot, nearby fence posts and original ground under
  // the neighbouring solid are hard constraints.
  const limits=[];
  for(const k of area)for(const d of [1,N]){
    for(const sign of [-1,1]){
      const j=k+d*sign;
      if(sign===1 || !area.has(j))limits.push([[k,j],[1,-1],.338/res]);
    }
    for(const j of [k-d,k,k+d]){
      if(j!==k && area.has(j))continue;
      limits.push([[j-d,j,j+d],[1,-2,1],.085]);
    }
  }
  const rules=limits.map(([ids,c,limit])=>{
    const norm=ids.reduce((s,i,j)=>s+(area.has(i)?c[j]**2:0),0);
    const movable=ids.map((i,j)=>area.has(i)?c[j]/norm:0);
    const initial=Math.abs(ids.reduce((s,i,j)=>s+c[j]*heights[i],0));
    return {ids,c,movable,limit:Math.max(limit,initial)};
  });
  const oldPins=new Map();
  for(const {tri} of taps)for(const [k] of tri)if(!area.has(k))oldPins.set(k,heights[k]);
  for(let iter=0;iter<44;iter++){
    if(iter<26){
      for(const [i,y] of prior)heights[i]+=.017*(y-heights[i]);
      fitContacts(heights,taps,.56,.08);
      for(const [i,y] of oldPins)heights[i]=y;
    }
    for(const {ids,c,movable,limit} of rules){
      let s=0;
      for(let i=0;i<ids.length;i++)s+=c[i]*heights[ids[i]];
      if(Math.abs(s)<=limit)continue;
      const fix=s-Math.sign(s)*limit;
      for(let i=0;i<ids.length;i++)heights[ids[i]]-=movable[i]*fix;
    }
  }
  const x=points.reduce((s,p)=>s+p.x,0)/points.length;
  const z=points.reduce((s,p)=>s+p.z,0)/points.length;
  return {kind:'stoneBed',x,z,points,source};
}

// The sampled ridge is shorter than a metre in many clips. Subdivide
// only the triangles underneath it. Every extra vertex stays on its
// parent plane, so an ankle, a camera ray and the picture agree.
export function bedTriangles(bed,vertices,colors,index){
  if(!bed)return;
  const {points,x,z}=bed;
  const halfX=Math.max(...points.map(q=>Math.abs(q.x-x)))+.48;
  const halfZ=Math.max(...points.map(q=>Math.abs(q.z-z)))+.51;
  const center=k=>Math.abs(vertices[3*k]-x)<halfX && Math.abs(vertices[3*k+2]-z)<halfZ;
  const cache=new Map(),samples=[],count=index.length;
  const divisions=6;
  let end=0;
  const patch=[];
  for(let i=0;i<count;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2];
    if(!center(a) && !center(b) && !center(c)){
      index[end++]=a;index[end++]=b;index[end++]=c;continue;
    }
    const point=(j,k)=>{
      if(!j && !k)return a;
      if(j===divisions)return b;
      if(k===divisions)return c;
      const s=j/divisions,t=k/divisions,r=1-s-t;
      const axis=m=>r*vertices[a*3+m]+s*vertices[b*3+m]+t*vertices[c*3+m];
      const u=axis(0),v=axis(2);
      // Share only the points on a common edge of the parent grid.
      const key=Math.round(1e4*u)+','+Math.round(1e4*v);
      if(cache.has(key))return cache.get(key);
      const id=vertices.length/3;
      vertices.push(u,axis(1),v);colors.push(0,0,0);
      samples.push({a,b,c,r,s,t,id});cache.set(key,id);
      return id;
    };
    for(let j=0;j<divisions;j++)for(let k=0;k<divisions-j;k++){
      const p=point(j+1,k),q=point(j,k+1);
      patch.push(point(j,k),p,q);
      if(j+k<divisions-1)patch.push(p,point(j+1,k+1),q);
    }
  }
  index.length=end;
  for(const i of patch)index.push(i);
  bed.triangles=patch.length/3;
  const tint=color=>new THREE.Color().setRGB(...color.map(c=>c/255),THREE.SRGBColorSpace);
  const stops=points.map(p=>({...p,base:tint(p.low),cap:tint(p.high)}));
  const painted=new Set(patch);
  const sandy=new THREE.Color(),shade=new THREE.Color();
  return color=>{
    for(const {a,b,c,r,s,t,id} of samples){
      const k=3*id;
      for(let j=0;j<3;j++)color.array[k+j]=r*color.array[3*a+j]+s*color.array[3*b+j]+t*color.array[3*c+j];
    }
    for(const k of painted){
      const u=vertices[k*3],v=vertices[k*3+2],y=vertices[k*3+1];
      let d=Infinity,stop;
      for(const p of stops){
        const gap=Math.hypot((u-p.x)*1.08,v-p.z);
        if(gap<d){stop=p;d=gap;}
      }
      const grain=.013*Math.sin(35*u+18*v)+.017*Math.sin(25*v-6*u);
      const boundary=d+grain+.018*Math.cos(14*u+3*v);
      const amount=1-THREE.MathUtils.smoothstep(boundary,.235,.259);
      if(!amount)continue;
      const light=THREE.MathUtils.smoothstep(y-stop.y+.03-.15*grain,-.068,.028);
      const seam=Math.abs(Math.sin(y*39+3*u+.6*v+grain));
      const layer=(seam<.23?.67:seam<.55?.82:1.04)*(1+.055*Math.sin(u*85-v*38));
      sandy.fromBufferAttribute(color,k);
      shade.lerpColors(stop.base,stop.cap,light).multiplyScalar(layer*(.68+.59*light));
      sandy.lerp(shade,amount*.97);
      color.setXYZ(k,sandy.r,sandy.g,sandy.b);
    }
  };
}
