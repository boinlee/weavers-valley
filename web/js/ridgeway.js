// The pass is invented. Only relative height changes and colour bands
// travel from the tracked part of the film to its off-screen slopes.
import * as THREE from 'three';
import {facetedStone,stoneFaces} from './stoneface.js';
const {smoothstep:smooth,clamp,lerp}=THREE.MathUtils;
const C=THREE.Color;
const median=values=>{
  values.sort((a,b)=>a-b);
  return (values[values.length>>1]+values[(values.length-1)>>1])*.5;
};

// Keep distinct survey cells with image support in all selected frames.
// Depth is the original camera's Z, in thirds of a game metre. The median
// in a slice is more stable than its single highest blade of grass.
function trackedCells(data){
  if(data.generated)return [];
  if(!Array.isArray(data.frames) || data.frames.length!==3 || new Set(data.frames).size!==3 ||
     !data.frames.every(n=>Number.isInteger(n) && n>=0) || !Number.isSafeInteger(data.tracks) || data.tracks<32 || !Array.isArray(data.survey))return [];
  const cells=new Map();
  for(const q of data.survey){
    if(!Array.isArray(q) || q.length!==7 || q[6]!==1 || !q.every(Number.isFinite) ||
       !Number.isInteger(q[0]) || !Number.isInteger(q[1]) || Math.abs(q[0])>27 || q[1]<-29 || q[1]>6 ||
       Math.abs(q[2])>660 || q.slice(3,6).some(c=>c<0||c>255))continue;
    cells.set(q[0]+q[1]*128,q);
  }
  return [...cells.values()];
}
export function ridgeSurvey(data){
  const points=trackedCells(data);
  const shelves=[-1,1].map((sign,i)=>data.generated ?
    validShelf(data.generated.shelves?.[i]) : shelfSurvey(points,sign));
  return {bands:ridgeBands(data,points),faces:stoneFaces(data,points),shelves};
}
// Ground at the left and right edges of a film can have very different
// grades. Keep a contiguous run on one side. Missing depth rows break
// the run rather than joining distant ground to the foreground.
function shelfSurvey(points,sign){
  const bins=new Map();
  for(const q of points){
    if(q[0]*sign<=0)continue;
    const k=Math.floor(q[1]/2);
    if(!bins.has(k))bins.set(k,[]);
    bins.get(k).push(q);
  }
  let run=[],best=[];
  for(const [k,rows] of [...bins].sort(([i],[j])=>i-j)){
    if(rows.length<3 || new Set(rows.map(q=>q[0])).size<2)continue;
    if(run.at(-1)?.k!==k-1)run=[];
    const middle=i=>median(rows.map(q=>q[i]));
    run.push({k,n:rows.length,mm:middle(2),color:[3,4,5].map(middle)});
    if(run.length>best.length)best=run;
  }
  return validShelf(best);
}
function validShelf(rows){
  if(Array.isArray(rows) && rows.length>=4 && rows.length<=19 &&
     rows.every((q,i)=>Number.isInteger(q?.k) && q.k>=-15 && q.k<=3 && (!i || q.k===rows[i-1].k+1) &&
      Number.isInteger(q.n) && q.n>=3 && q.n<=54 && Number.isFinite(q.mm) && Math.abs(q.mm)<=660 &&
      Array.isArray(q.color) && q.color.length===3 && q.color.every(v=>Number.isFinite(v)&&v>=0&&v<=255)) &&
     rows.reduce((n,q)=>n+q.n,0)>=16)return rows;
}
export function ridgeBands(data,points=trackedCells(data)){
  if(data.generated){
    // A generated tile only inherits a compact summary from its source.
    // Never interpret it as another set of observed points.
    const saved=data.generated.ridgeBands,b=saved?.bands;
    if(!Array.isArray(b) || b.length!==5 || !b.every(q=>Number.isInteger(q?.n) && q.n>=3 &&
        Number.isFinite(q.y) && Math.abs(q.y)<=.66 && Array.isArray(q.color) && q.color.length===3 &&
        q.color.every(c=>Number.isFinite(c) && c>=0 && c<=255)))return;
    const heights=b.map(q=>q.y),range=Math.max(...heights)-Math.min(...heights);
    if(saved.count>=36 && saved.count<=1980 && b.reduce((s,q)=>s+q.n,0)===saved.count &&
        Number.isFinite(saved.range) && Math.abs(range-saved.range)<1e-6)return saved;
    return;
  }
  if(points.length<36)return;
  const pts=points.slice().sort((a,b)=>a[1]-b[1]);
  const start=pts[0][1],span=pts.at(-1)[1]-start;
  if(span<9 || Math.max(...pts.map(q=>q[0]))-Math.min(...pts.map(q=>q[0]))<6)return;
  const slices=Array.from({length:5},()=>[]);
  for(const q of pts)slices[Math.min(4,Math.floor(5*(q[1]-start)/span))].push(q);
  if(slices.some(s=>s.length<3))return;
  const bands=slices.map(slice=>{
    const middle=k=>median(slice.map(q=>q[k]));
    return {y:middle(2)/1000,color:[3,4,5].map(middle),n:slice.length};
  });
  const heights=bands.map(b=>b.y),range=Math.max(...heights)-Math.min(...heights);
  return {count:pts.length,bands,range};
}

// At both seams the path's tangent, finish and position are independent
// of which neighbour is ready. The two internal curves can vary by film.
export const traverseX=24.68;
export function ridgeway(profile,phase,sign){
  const bands=profile?.bands;
  const slope=bands ? bands.at(-1).y-bands[0].y : 0;
  const wave=clamp(.21*Math.sin(phase*2+sign)+sign*slope*.49,-.42,.42);
  const back=u=>-6.5+wave*smooth(u,20.34,24.36)*(1-smooth(u,25,28.55));
  const depth=profile?.range??.1;
  const cut=clamp(.48+.86*depth,.48,.98);
  function height(u,z,y){
    if(u<20.3 || u>=28.5 || z< -9.48 || z> -3.52)return y;
    const weight=smooth(u,20.3,24.24)*(1-smooth(u,25.3,28.5))*
      (1-smooth(Math.abs(z-back(u)),.31,2.54));
    return y-weight*cut;
  }
  function distance(u,z){
    if(u<18.2)return Infinity;
    return Math.min(Math.abs(u-traverseX),Math.hypot(z-back(u),Math.max(0,19.75-u)));
  }
  return {profile,back,cut,height,distance};
}

// Closed rings make the layers legible from the side and from behind.
// Their bases follow the actual walking triangles, not a flat plinth.
export function ridgeStone(side,phase,at,probes,rock,snow){
  const {sign,ridgeway:{profile}}=side;
  const x=sign*(26.7+.087*Math.sin(phase+sign)),z=-2.58+.26*Math.cos(phase+sign);
  if(side.face)return facetedStone(side.face,side,phase,at,probes,rock,x,z,snow);
  const banks=profile?.bands,relief=profile?.range??0;
  const peak=profile?1.92+Math.min(.76,1.63*relief):1.21;
  const base=at(x,z),angle=phase*sign,segments=16;
  // Thin, uneven seams between the broad layers read from a first-person
  // lens too. Shape and shade them directly on the collision mesh.
  const levels=[[-.33,.91],[.04,1],[.18,.98],[.26,.83,.63],[.29,.92,1.12],
    [.36,.914],[.387,.908,.71],[.404,.913,1.07],[.49,.87],[.55,.75,.61],
    [.59,.8,1.07],[.68,.764],[.696,.754,.74],[.712,.771,1.1],[.74,.76],
    [.83,.61,.66],[.86,.65,1.08],[.97,.49],[1,.34]];
  const vertices=[],colors=[],rings=[],outline=[];
  for(const [j,[v,radius,tint]] of levels.entries()){
    const band=banks?.[Math.min(4,Math.floor(Math.max(0,v)*5))];
    const deviation=band?band.y-banks[2].y:0;
    const color=rock.clone();
    if(band)color.lerp(new C().setRGB(...band.color.map(k=>k/255),THREE.SRGBColorSpace),.39);
    color.lerp(new C(snow?0xf4fbff:0xd5b38b),smooth(v,.65,1)*(snow?.92:.64));
    color.multiplyScalar(tint??.97+.082*Math.cos(j*2.24));
    const ring=[];
    for(let i=0;i<segments;i++){
      const a=i*Math.PI*2/segments;
      const exposed=Math.max(0,Math.sin(2*a+angle+.36*v));
      const shelf=.083*exposed*Math.sin(v*19+angle)*smooth(v,.07,.39);
      const wave=1+shelf+.081*Math.sin(3*a+angle+v)+.051*Math.cos(5*a+angle-v*2.9);
      const r=wave*radius;
      const u=x+.79*r*Math.cos(a)+sign*v*(.13+deviation*.17);
      const w=z+1.64*r*Math.sin(a)+v*.26*Math.sin(angle);
      const y=lerp(at(u,w),base,smooth(v,.04,.64))+v*peak+
        smooth(v,0,.27)*(.078*Math.cos(2*a+angle)+.123*Math.sin(a-angle)+.115*deviation);
      const level=j ? Math.max(y,rings[j-1][i].p[1]+.012) : y;
      const streak=.93+.105*Math.sin(a*4+angle)+.08*exposed*Math.sin(j*1.28+a);
      ring.push({p:[u,level,w],c:color.clone().multiplyScalar(streak)});
      if(j===1)outline.push({x:u,z:w});
    }
    rings.push(ring);
  }
  const tri=(a,b,c)=>{for(const q of [a,b,c]){vertices.push(...q.p);q.c.toArray(colors,colors.length);}};
  for(let i=0;i<segments;i++){
    const k=(i+1)%segments;
    for(let j=1;j<rings.length;j++){
      const a=rings[j-1],b=rings[j];
      tri(a[i],b[i],a[k]);tri(a[k],b[i],b[k]);
    }
    const bottom=rings[0],top=rings.at(-1);
    tri({p:[x,base-.71,z],c:rock},bottom[i],bottom[k]);
    tri({p:[x+.13*sign,base+peak+.16,z+.26*Math.sin(angle)],c:top[i].c},top[k],top[i]);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(vertices.length/3*2),2));
  geometry.computeVertexNormals();geometry.computeBoundingBox();
  for(const s of [-1,0,1])probes.push({x,z:z+s*.96,r:s?.72:.94,top:base+peak+(s?-.16:.18)});
  return {geometry,mark:{kind:'ridgeStone',x,y:base,z,sign,outline,observed:false,
    height:peak,count:profile?.count??0}};
}

// When the requested east/west line runs into rock, point to the first
// clear bend on that side of it. A map tap must not jump to the destination.
export function ridgeTurn(terrain,x,z,dx,front){
  const u=Math.abs(x);
  if(!dx || u<23.98 || z< -5.58 || z>1.4)return;
  const sign=Math.sign(x),out=sign===dx;
  const stone=terrain.landmarks.find(m=>m.kind==='ridgeStone' && m.sign===sign);
  if(!stone || (stone.x-x)*dx<=0)return;
  const side=terrain.paths.heights.flank(x);
  const bx=sign*(out?traverseX:28.72),north=side.ridgeway.back(Math.abs(bx));
  const behind=z<stone.z+.66;
  const bz=behind?north:front(bx);
  const distance=Math.hypot(bx-x,bz-z);
  if(distance<.83)return;
  return {x:bx,z:bz,distance,behind,label:behind?'뒷길':'고갯길',angle:Math.atan2(bz-z,bx-x)*180/Math.PI};
}
