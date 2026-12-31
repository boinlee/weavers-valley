// A distant relief mesh fixed to the patch origin. The observed samples
// determine the vertical angles, not depth. Both ranges, the lower slopes
// and the arc outside the camera frustum are generated scenery.
import * as THREE from 'three';
import { frostline } from './frostline.js';

const {lerp,smoothstep}=THREE.MathUtils;
const V=THREE.Vector3,C=THREE.Color;
const tau=2*Math.PI;

export function mountains(data){
  const build=prepareRidge(data);
  let step;
  do{step=build.next();}while(!step.done);
  return step.value;
}

// The starting view and the streaming queue use the same triangle order.
// A snow ridge can exceed 40,000 vertices. Yield between azimuth bands,
// before creating a geometry or material that an abort would need to free.
export function* prepareRidge(data){
  yield 'ridge';
  const {angles,color}=data.ridge;
  const snow=data.biome==='snow',winter=frostline(data);
  const tint=new C().setRGB(...color.map(n=>n/255),THREE.SRGBColorSpace);
  const air=new C(0xdcd8c9), rock=new C(snow?0x6f95a5:0x345580), ice=new C(0xf8fcff);
  const phase=tau*(data.seed%65537)/65537;
  const mean=angles.reduce((a,b)=>a+b[1],0)/angles.length;
  const [lo,first]=angles[0],[hi,last]=angles.at(-1);
  const relief=(a,p)=>.15*Math.cos(5*a+p)+.104*Math.sin(11*a-p)+
    .073*Math.sin(19*a+p)+.042*Math.sin(41*a-2*p)+.021*Math.cos(91*a+p);
  function crest(a){
    if(a<lo || a>hi){
      const edge=a<lo?first:last;
      // All frequencies are integers, closing the unobserved arc at pi.
      return lerp(edge,mean*(1+1.42*relief(a,phase)),smoothstep(a<lo?lo-a:a-hi,0,.26));
    }
    let i=1;
    while(i<angles.length-1 && a>angles[i][0])i++;
    const [l,x]=angles[i-1],[r,y]=angles[i];
    const t=(a-l)/(r-l);
    const gap=smoothstep(r-l,.04,.21);
    return lerp(x,y,t)+gap*Math.sin(Math.PI*t)*mean*relief(a,phase);
  }
  // Include every observed azimuth as a vertex even on a narrow peak.
  // Share the closing column instead of duplicating the two seam samples.
  const directions=angles.map(a=>a[0]);
  if(winter)for(const [a] of winter.bank)if(!directions.includes(a))directions.push(a);
  for(let i=0;i<240;i++){
    const a=tau*i/240-Math.PI;
    if(!directions.some(b=>Math.abs(b-a)<.012))directions.push(a);
  }
  directions.sort((a,b)=>a-b);
  const levels=winter ? [0,.19,.32,.42,.51,.59,.66,.72,.78,.84,.89,.94,.975,1]
    : [0,.26,.46,.62,.76,.88,1];
  const length=2*directions.length*(levels.length-1)*6*3;
  const points=new Float32Array(length),colors=new Float32Array(length),crests=[];
  const light=new V(-.68,.48,.54).normalize(),normal=new V(),edge=new V(),col=new C();
  let offset=0;
  const put=({v,h,reading},near,lit)=>{
    if(winter)winter.finish(v,h,near,normal,lit,reading,col);
    else{
      col.copy(tint).lerp(rock,near?.7:.26);
      if(snow){
        const shelf=smoothstep(normal.y,.24,.9);
        col.lerp(rock,.33).lerp(ice,smoothstep(h,.43,1)*(.23+.75*shelf));
      }
      col.multiplyScalar(.79+.42*lit).lerp(air,lerp(.98,near?.19:.27,smoothstep(v.y,1.2,near?4.8:8)));
    }
    points[offset]=v.x;colors[offset++]=col.r;
    points[offset]=v.y;colors[offset++]=col.g;
    points[offset]=v.z;colors[offset++]=col.b;
  };
  const face=(a,b,c,near)=>{
    normal.subVectors(b.v,a.v).cross(edge.subVectors(c.v,a.v)).normalize();
    const lit=normal.dot(light);
    put(a,near,lit);put(b,near,lit);put(c,near,lit);
  };
  for(const near of [false,true]){
    // Retain the actual top vertex of each supported ray for the
    // comparison tool. Never mark the generated columns between them.
    const observed=winter && new Map(near ? winter.bank : angles);
    const ring=[];
    for(let i=0;i<directions.length;i++){
      if(i%24===0)yield 'ridge-points';
      const a=directions[i];
      const p=near?phase+2.7:phase;
      const wave=relief(a,p);
      const depth=(near?53:85)+4*Math.cos(a*3+p)+2*Math.sin(a*13-p);
      const generated=mean*(.52+.93*wave);
      const slope=near ? winter?.edge(a,generated)??generated : crest(a);
      const summit=1.3+depth*slope;
      const foot=depth-(near?10:18)+wave*5;
      // Let the valleys fan out between the measured summits. Vary both
      // azimuth and radius down the slope to avoid vertical curtain folds.
      const fan=.091*Math.cos(5*a+p)+.028*Math.sin(11*a-p);
      ring.push(levels.map((h,j)=>{
        const middle=4*h*(1-h);
        const b=a+(1-h)*fan*(winter?.55:1);
        const r=lerp(foot,depth,h)+middle*Math.sin(a*31+2*h+p);
        const crags=.11*Math.sin(a*29+2*h+p)+.045*Math.sin(a*66+j);
        const y=lerp(-3,summit,h+middle*crags*(winter?.38:1));
        const reading=winter && !near ? winter.exposure(b,(y-1.3)/r) : null;
        return {h,v:new V(r*Math.sin(b),y,2-r*Math.cos(b)),reading};
      }));
    }
    for(let i=0;i<ring.length;i++){
      if(i%32===0)yield 'ridge-faces';
      const a=ring[i],b=ring[(i+1)%ring.length];
      for(let j=1;j<a.length;j++){
        face(a[j-1],b[j-1],a[j],near);
        if(j===a.length-1 && observed?.has(directions[i])){
          const bearing=directions[i];
          crests.push([bearing,observed.get(bearing),offset/3-1,near]);
        }
        face(b[j-1],b[j],a[j],near);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  if(crests.length)geo.userData.crests=crests;
  geo.setAttribute('position',new THREE.BufferAttribute(points,3));
  geo.setAttribute('color',new THREE.BufferAttribute(colors,3));
  // Draw over the sky and behind every nearby opaque or transparent prop.
  const material=new THREE.MeshBasicMaterial({vertexColors:true,fog:false,
    blending:THREE.CustomBlending,blendSrcAlpha:THREE.OneFactor,
    depthWrite:false,toneMapped:false,side:THREE.FrontSide});
  const mesh=new THREE.Mesh(geo,material);
  mesh.name='Distant ridges';
  return mesh;
}
