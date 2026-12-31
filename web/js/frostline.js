// The edge between blue ice and a sunlit bank is measured separately
// from the upper skyline. Reconstruct two rings of different radius.
// Their ranges, and all slopes behind the recorded view, are inferred.
import * as THREE from 'three';

const {smoothstep,lerp,clamp}=THREE.MathUtils;
const rgb=a=>new THREE.Color().setRGB(...a.map(c=>c/255),THREE.SRGBColorSpace);

export function frostline(data){
  const d=data.winter,angles=data.ridge.angles;
  if(!Array.isArray(d?.frames) || d.frames.length!==3 ||
      !d.frames.every((id,i)=>id===data.frames?.[i]) || !data.vertical || data.biome!=='snow' || d.levels!==6 || !(d.step>0 && d.step<.1) ||
      !Array.isArray(d.bank) || d.bank.length<10 || d.bank.length>angles.length ||
      !d.bank.every(([a,s],i)=>Number.isFinite(a) && s>.01 && s<.55 && (!i || a>d.bank[i-1][0])) ||
      ![d.shade,d.sun,d.snow,d.cloud].every(c=>Array.isArray(c)&&c.length===3&&c.every(Number.isFinite)) ||
      typeof d.light!=='string' || d.light.length!==4*Math.ceil(angles.length*d.levels/3))return;
  let samples;
  try{samples=atob(d.light);}catch{return;}
  if(samples.length!==angles.length*d.levels)return;
  const shade=rgb(d.shade).multiply(new THREE.Color(.84,.93,.95));
  const sun=rgb(d.sun).multiplyScalar(1.045),snow=rgb(d.snow),air=rgb(d.cloud);
  const bank=d.bank;
  // Preserve every supported knot. In a gap, use the generated profile
  // instead of drawing a straight ledge across a missing part of the film.
  function edge(a,fallback){
    let i=0;
    while(i<bank.length && bank[i][0]<a)i++;
    const [u,b]=bank[Math.max(i-1,0)],[v,c]=bank[Math.min(i,bank.length-1)];
    const dist=Math.min(Math.abs(a-u),Math.abs(a-v));
    const weight=1-smoothstep(dist,.012,.098);
    return lerp(fallback,lerp(b,c,u===v ? 0:(a-u)/(v-u)),weight);
  }
  function exposure(a,slope){
    let sum=0,total=0;
    for(let i=0;i<angles.length;i++){
      const [bearing,crest]=angles[i],delta=Math.abs(bearing-a);
      if(delta>.026)continue;
      const row=(crest-slope)/(d.step*Math.cos(bearing))-.66;
      if(row< -1.35 || row>d.levels+.75)continue;
      const v=clamp(row,0,d.levels-1);
      for(let j=Math.floor(v);j<=Math.ceil(v);j++){
        const code=samples.charCodeAt(i*d.levels+j);
        if(!code)continue;
        const w=(1-Math.abs(j-v))*(1-smoothstep(delta,.001,.021));
        sum+=w*(code-1)/254;total+=w;
      }
    }
    return total>.001 ? [sum/total,smoothstep(total,0,.5)] : null;
  }
  function finish(point,h,near,normal,lit,reading,colour=new THREE.Color()){
    const ledge=smoothstep(normal.y,.13,.79);
    const fold=clamp(.42+.52*lit+.19*ledge,0,1);
    if(near){
      colour.copy(snow).lerp(shade,.23*(1-fold)).lerp(air,.22*ledge);
      const seam=Math.sin(3.2*point.y+.49*point.x+.24*point.z);
      const shelf=Math.sin(5.8*point.y+.39*point.x+seam);
      const stone=smoothstep(shelf,.5,1)*(1-ledge);
      colour.multiplyScalar(.89+.18*fold-.17*stone+.034*seam);
    }else{
      const amount=reading?lerp(fold,smoothstep(reading[0],.21,.81),reading[1]):fold;
      colour.copy(shade).lerp(sun,amount).multiplyScalar(.95+.09*fold);
    }
    return colour.lerp(air,.88*(1-smoothstep(h,.21,.68)));
  }
  return {edge,bank,exposure,finish};
}

// Build the rim beyond the high path from closed rock shapes. The cut
// faces, windward snow and exposed seams share the collision vertices.
export function winterCrag(seed,readings){
  const g=new THREE.DodecahedronGeometry(1,2),p=g.attributes.position;
  const phase=seed%521*.069;
  const seam=(x,y,z)=>11*y+1.5*x+2.2*z+phase+.45*Math.sin(6*x-3*z);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const bed=seam(x,y,z);
    const split=Math.sin(5*x-2*z+phase)+.43*Math.cos(7*z+phase);
    const k=.94+.072*Math.cos(bed)+.068*split;
    const top=y>.52?.52+.55*(y-.52):y;
    p.setXYZ(i,x*k+.12*y*Math.sin(phase),top+.087*split,z*k+.12*x*y);
  }
  g.computeVertexNormals();
  const n=g.attributes.normal,tint=new Float32Array(p.count*3);
  const ice=rgb(readings.shade),snow=rgb(readings.snow);
  const dark=ice.clone().multiply(new THREE.Color(.34,.39,.44));
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const slope=n.getY(i);
    const ledge=smoothstep(slope+.3*y,.24,.71);
    const line=Math.cos(seam(x,y,z));
    const tone=dark.clone().lerp(ice,.13+.11*line).lerp(snow,ledge);
    tone.multiplyScalar(.91+.07*line+.055*Math.sin(16*y+x+phase));
    tone.toArray(tint,3*i);
  }
  g.setAttribute('color',new THREE.BufferAttribute(tint,3));
  return g;
}
