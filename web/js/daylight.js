// A reading belongs to one place. Only the small lighting parameters travel
// with the camera. The grass and timber stay attached to their own triangles.
import * as THREE from 'three';

// The near and simplified branches must agree where the two overlap.
export const forestDensity='min(.0205,.78*fogDensity)';
// A single haze law on either side of the high-detail cutoff. Preserve
// close contrast and avoid bleaching the silhouette on a bright pass.
function pathFog(density){
  return `
    #if defined(USE_FOG) && defined(FOG_EXP2)
      float pathDepth=${density}*vFogDepth;
      gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-pathDepth*pathDepth));
    #else
      #include <fog_fragment>
    #endif
  `;
}
export const structureFog=forest=>pathFog(forest?forestDensity:'min(.024,fogDensity)');
// A single atmosphere can cover four biomes at a junction. Reuse the
// valley's bilinear woodland weight on both resolutions of the ground.
// Trees and free-standing structures retain their own contrast.
export const groundFog=pathFog(`mix(fogDensity,${forestDensity},walkWoodland)`);
const {lerp,smoothstep}=THREE.MathUtils;
const C=THREE.Color, V=THREE.Vector3;
const rgb=a=>new C().setRGB(...a.map(x=>x/255),THREE.SRGBColorSpace);
const defaults={
  sun:new C(0xffe2b7),power:2.32,offset:new V(-9,16,8),
  ambient:new C(0xfff6e7),bounce:new C(0xbba58f),fill:1.72,
  fog:new C(0xdcd8c9),density:.048,sky:new THREE.Vector4(0,0,0,0)
};

const validColour=a=>Array.isArray(a) && a.length===3 &&
  a.every(c=>Number.isFinite(c) && c>=0 && c<=255);

function winterLight(d){
  const sky=rgb(d.sky),cloud=rgb(d.cloud),snow=rgb(d.snow),water=rgb(d.ice);
  return {
    sky:new THREE.Vector4(sky.r,sky.g,sky.b,2),
    fog:snow.clone().lerp(cloud,.5),density:.036,
    sun:new C(0xfff8f3),power:2.2,offset:new V(-9,16,8),
    ambient:new C(0xffffff).lerp(sky,.31),bounce:snow.clone(),fill:1.84,
    // The key light and surface specular are applied again at render time.
    water:water.multiply(new C(.63,.835,.912)),snow
  };
}

export function daylight(data){
  const w=data.winter;
  if(data.biome==='snow' && data.vertical && Array.isArray(w?.frames) && w.frames.length===3 &&
     w.frames.every((id,i)=>id===data.frames?.[i]) &&
     [w.sky,w.cloud,w.ice,w.snow,w.sun,w.shade].every(validColour))return winterLight(w);
  const d=data.daylight;
  if(data.biome!=='garden' || !Array.isArray(d?.frames) || d.frames.length!==3 ||
     !d.frames.every((id,i)=>id===data.frames?.[i]) || ![-1,0,1].includes(d.side) ||
     ![d.sky,d.horizon,d.lawn,d.verge].every(validColour))return defaults;
  const air=rgb(d.sky),horizon=rgb(d.horizon);
  // Sky warmth determines how low and amber the inferred key can be.
  // The absolute sun angle and the area outside the film are synthetic.
  const warmth=smoothstep(d.horizon[0]-d.horizon[2],4,52);
  const contrast=smoothstep(d.sky[1]-d.lawn[1],52,144);
  // The sampled turf already includes the colour of the evening sun.
  // Compensate for the red light before applying it to the triangles.
  const balance=new C(lerp(1,.48,warmth),.88,lerp(1,.64,warmth));
  const turf=rgb(d.lawn).multiply(balance),verge=rgb(d.verge).multiply(balance);
  return {
    sky:new THREE.Vector4(air.r,air.g,air.b,1),
    fog:horizon.clone().lerp(new C(0xb99eae),.36*warmth),
    density:lerp(.042,.021,contrast),
    sun:defaults.sun.clone().lerp(new C(0xffb26d),warmth),
    power:lerp(2.3,2.52,warmth),
    offset:new V(d.side?d.side*13:-9,lerp(16,8.4,warmth),lerp(8,-6.5,warmth)),
    ambient:new C(0xfff9f2).lerp(new C(0xdde6ff),warmth*.86),
    bounce:new C(0xcca590).lerp(new C(0xd5b9d8),warmth),
    fill:lerp(1.72,2.46,contrast),
    turf,verge
  };
}

export function lightScene(trail,a,b,t,p,c=a,d=b,crossing=0){
  const {sun,fill,scene,sky}=trail;
  const uniforms=sky.material.uniforms;
  // If an active route is replaced while its sky is still decoding,
  // keep a valid sampler even after the former neighbour is gone.
  uniforms.a.value=a.r.sky??trail.base.r.sky;
  uniforms.b.value=b.r.sky??uniforms.a.value;
  uniforms.yard.value.set(+(a.terrain.biome==='garden'),+(b.terrain.biome==='garden'));
  uniforms.ridge.value.set(+!!a.info.landscape.ridge,+!!b.info.landscape.ridge);
  uniforms.blend.value=t;
  uniforms.crossing.value=crossing;
  if(crossing){
    uniforms.sideA.value=c.r.sky??uniforms.a.value;
    uniforms.sideB.value=d.r.sky??uniforms.b.value;
    uniforms.sideYard.value.set(+(c.terrain.biome==='garden'),+(d.terrain.biome==='garden'));
    uniforms.sideRidge.value.set(+!!c.info.landscape.ridge,+!!d.info.landscape.ridge);
    uniforms.airC.value=c.terrain.light.sky;uniforms.airD.value=d.terrain.light.sky;
    uniforms.lowC.value=c.terrain.light.fog;uniforms.lowD.value=d.terrain.light.fog;
  }else{
    // Release references when leaving a saddle. The GPU should not
    // re-upload an evicted panorama just to fill an unused sampler.
    uniforms.sideA.value=uniforms.a.value;uniforms.sideB.value=uniforms.b.value;
  }
  const l=a.terrain.light,r=b.terrain.light;
  uniforms.airA.value=l.sky;uniforms.airB.value=r.sky;
  uniforms.lowA.value=l.fog;uniforms.lowB.value=r.fog;
  scene.fog.color.lerpColors(l.fog,r.fog,t);
  scene.fog.density=lerp(l.density,r.density,t);
  fill.color.lerpColors(l.ambient,r.ambient,t);
  fill.groundColor.lerpColors(l.bounce,r.bounce,t);
  fill.intensity=lerp(l.fill,r.fill,t);
  sun.color.lerpColors(l.sun,r.sun,t);
  sun.intensity=lerp(l.power,r.power,t);
  sun.position.lerpVectors(l.offset,r.offset,t);
  if(crossing){
    const m=c.terrain.light,n=d.terrain.light;
    const color=trail.blendColor??=new C(),vector=trail.blendVector??=new V();
    scene.fog.color.lerp(color.lerpColors(m.fog,n.fog,t),crossing);
    scene.fog.density=lerp(scene.fog.density,lerp(m.density,n.density,t),crossing);
    fill.color.lerp(color.lerpColors(m.ambient,n.ambient,t),crossing);
    fill.groundColor.lerp(color.lerpColors(m.bounce,n.bounce,t),crossing);
    fill.intensity=lerp(fill.intensity,lerp(m.fill,n.fill,t),crossing);
    sun.color.lerp(color.lerpColors(m.sun,n.sun,t),crossing);
    sun.intensity=lerp(sun.intensity,lerp(m.power,n.power,t),crossing);
    sun.position.lerp(vector.lerpVectors(m.offset,n.offset,t),crossing);
  }
  sun.position.add(p);
  sun.target.position.copy(p);
}
