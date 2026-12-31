// A single mipmapped texel stores four independent local contrast samples.
// Reuse the same texture on both faces of a fence and in adjacent places.
// No source images, remote requests, or new collision faces are needed.
import * as THREE from 'three';

const atlases=new WeakMap();
function decode(record){
  if(atlases.has(record))return atlases.get(record);
  const {patches,size,style}=record;
  if(!Array.isArray(size) || !Array.isArray(patches) || patches.length<2 || patches.length>4)return;
  const [w,h]=size;
  if(!(style==='grove'?w===12 && h===24:style==='timber' && w===32 && h===48))return;
  const bytes=new Uint8Array(4*w*h),colors=[],keys=[];
  for(const q of patches){
    if(!q || !Number.isInteger(q.key) || keys.includes(q.key) || !Array.isArray(q.rgb) ||
       q.rgb.length!==3 || !q.rgb.every(v=>Number.isInteger(v) && v>=0 && v<=255) ||
       !(q.agreement>=.26 && q.agreement<=1 && q.energy>=1.2) ||
       typeof q.values!=='string' || q.values.length!==w*h*4/3)return;
    let binary;
    try{binary=atob(q.values);}catch{return;}
    if(binary.length!==w*h)return;
    for(let i=0;i<binary.length;i++)bytes[i*4+keys.length]=binary.charCodeAt(i);
    colors.push(new THREE.Vector3(...q.rgb));keys.push(q.key);
  }
  const mean=new THREE.Vector3();
  colors.forEach(c=>mean.add(c));mean.divideScalar(colors.length);
  const tones=colors.map(c=>c.sub(mean).multiplyScalar(.0022).clampScalar(-.11,.11).addScalar(1));
  for(let j=keys.length;j<4;j++){
    for(let i=0;i<w*h;i++)bytes[i*4+j]=bytes[i*4+j%keys.length];
    tones.push(tones[j%keys.length]);
  }
  const texture=new THREE.DataTexture(bytes,w,h);
  texture.name=style==='grove'?'Tracked bark':'Rectified boards';
  texture.wrapS=texture.wrapT=THREE.MirroredRepeatWrapping;
  texture.generateMipmaps=true;
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.anisotropy=2;
  texture.needsUpdate=true;
  const atlas={texture,keys,tones,record,style,owners:0};
  atlases.set(record,atlas);
  return atlas;
}

export function grainFor(data){
  const group=data.generated?.district?.h;
  const h=group??data.habitat,record=group?.grain??data.grain;
  if(!record || h?.style!==record.style || !Array.isArray(record.frames) ||
     record.frames.length!==3 || new Set(record.frames).size!==3 ||
     !record.frames.every((n,i)=>Number.isInteger(n) && n===h.frames?.[i] &&
        (group || n===data.frames?.[i])))return;
  return decode(record);
}

// Unroll the four long faces around the longest local axis before
// transforming the box. The two end cuts use their own planar coordinates.
export function mapBeam(g,w,h,d,phase){
  const length=Math.max(w,h,d);
  if(length<.44)return;
  const a=length===h?1:length===d?2:0,b=(a+1)%3,c=(a+2)%3;
  const {position:p,normal:n,uv}=g.attributes;
  const shift=phase%1;
  for(let i=0;i<p.count;i++){
    const t=p.getComponent(i,a),x=p.getComponent(i,b),y=p.getComponent(i,c);
    const nx=n.getComponent(i,b),ny=n.getComponent(i,c);
    const u=nx ? y*nx+(nx>0?0:2) : -x*ny+(ny>0?1:3);
    if(nx || ny)uv.setXY(i,u+.5+shift,t*length*1.07+shift);
    else uv.setXY(i,x+.5,y+.5);
  }
  g.userData.grain=1+Math.floor(Math.abs(phase*7))%4;
}

// A single byte per vertex selects the measured strip. Untagged faces
// keep their exact original colour and normal in the merged draw.
export function finishSolids(mesh,parts,atlas){
  if(!atlas)return;
  const tags=new Uint8Array(mesh.geometry.attributes.position.count);
  let cursor=0,count=0;
  for(const g of parts){
    const countHere=g.attributes.position.count;
    const id=g.userData.grain;
    if(id){tags.fill(id,cursor,cursor+countHere);count+=countHere;}
    cursor+=countHere;
  }
  if(!count)return;
  mesh.geometry.setAttribute('woodLane',new THREE.BufferAttribute(tags,1));
  applyFinish(mesh.material,atlas);
}

export function finishDeck(material,deck,atlas){
  if(deck && atlas?.style==='timber')applyFinish(material,atlas,deck);
}

export function applyFinish(material,atlas,deck){
  const {texture,tones,keys}=atlas;
  const compile=material.onBeforeCompile,originalKey=material.customProgramCacheKey();
  const amount={value:atlas.style==='grove'?.84:deck?.73:.65};
  material.userData.grain={texture,amount};
  atlas.owners++;
  function release(){
    material.removeEventListener('dispose',release);
    if(--atlas.owners===0){texture.dispose();atlases.delete(atlas.record);}
  }
  material.addEventListener('dispose',release);
  material.customProgramCacheKey=()=>originalKey+(deck?'|grain-deck':'|grain-solids');
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.woodSamples={value:texture};
    shader.uniforms.woodTones={value:tones};
    shader.uniforms.woodStrength=amount;
    const coords=deck?'woodPoint=vec3(position.xz,1.);':'woodPoint=vec3(uv,woodLane);';
    shader.vertexShader='varying vec3 woodPoint;\n'+(deck?'':'attribute float woodLane;\n')+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n'+coords);
    if(deck){
      const {half,start,end,offset=-half,lean=0,pitch}=deck;
      shader.uniforms.woodRect={value:new THREE.Vector4(half,start,end,lean)};
      shader.uniforms.woodGrid={value:new THREE.Vector2(offset,pitch)};
      shader.uniforms.woodKeys={value:new THREE.Vector4(...Array.from({length:4},(_,i)=>keys[i]??-999))};
    }
    shader.fragmentShader='varying vec3 woodPoint; uniform sampler2D woodSamples; uniform vec3 woodTones[4]; uniform float woodStrength;\n'+
      (deck?'uniform vec4 woodRect, woodKeys; uniform vec2 woodGrid;\n':'')+
      shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      {
        vec2 st=woodPoint.xy;
        int layer=int(max(0.,woodPoint.z-1.)+.5);
        float weight=step(.5,woodPoint.z);
        ${deck?`
        float depth=st.y-woodRect.y;
        weight=float(abs(st.x)<woodRect.x && depth>0. && st.y<woodRect.z);
        float across=(st.x-woodGrid.x+depth*woodRect.w)/woodGrid.y;
        float boardId=floor(across);
        layer=int(mod(boardId,4.));
        for(int i=0;i<4;i++)if(woodKeys[i]==boardId)layer=i;
        st=vec2(across,depth*.5+.39*boardId);
        `:''}
        vec4 sampleSet=texture2D(woodSamples,st);
        // Reuse a finer sample from a different strip to interrupt the
        // mirror pattern. The mip chain filters both scales at distance.
        vec4 fibres=texture2D(woodSamples,st*vec2(3.,2.)+vec2(0.,.37));
        float detail=mix(sampleSet[layer],fibres[(layer+1)%4],.22)-.502;
        float fade=1.-smoothstep(.16,.62,max(fwidth(st.x),fwidth(st.y)));
        vec3 pattern=woodTones[layer]*(1.+detail*vec3(1.08,1.,.93));
        diffuseColor.rgb*=mix(vec3(1.),pattern,woodStrength*weight*fade);
      }
    `);
  };
}
