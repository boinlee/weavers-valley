// A passing landmark must keep its opening, colour and location from
// both sides of the streaming boundary. Keep just the relevant triangles
// from the collision build, independently of the walker and its BVH.
import * as THREE from 'three';
import {applyFinish} from './grain.js';
import {applyStone} from './sandstone.js';
import {groundFog,structureFog} from './daylight.js';

// Record contiguous ranges of the original parts before merging. All the
// triangles in one structure get the same distant fade, including both
// piers, the crown and the underside. No faces are added across openings.
export function structureRanges(parts,groups){
  const offsets=[0];
  for(const g of parts)offsets.push(offsets.at(-1)+g.attributes.position.count);
  const result=[];
  for(const {first,end,kind} of groups){
    const start=offsets[first],count=offsets[end]-start;
    if(!count)continue;
    const box=new THREE.Box3();
    for(let j=first;j<end;j++){
      const g=parts[j];
      if(!g.boundingBox)g.computeBoundingBox();
      box.union(g.boundingBox);
    }
    const {x,z}=box.getCenter(new THREE.Vector3());
    result.push({kind,start,count,x,z,box});
  }
  return result;
}

function snapshot({source,ranges,hut,leaves}){
  const g=new THREE.BufferGeometry(),n=ranges.reduce((s,r)=>s+r.count,0);
  const anchors=new Int16Array(2*n);
  let at=0;
  for(const {x,z,count} of ranges){
    const u=Math.round(100*x),v=Math.round(100*z);
    for(let i=0;i<count;i++){anchors[at++]=u;anchors[at++]=v;}
  }
  g.setAttribute('bearing',new THREE.BufferAttribute(anchors,2));
  for(const [key,attr] of Object.entries(source.attributes)){
    if(key==='uv' && !source.attributes.woodLane)continue;
    const {array,itemSize:k,normalized}=attr;
    const out=new array.constructor(n*k);
    let offset=0;
    for(const {start,count,kind,leaf} of ranges){
      // Missing grain or rock weights on the house remain zero.
      const part=kind==='shed'?hut:kind==='gate'?leaves[leaf]:source;
      const data=part.attributes[key]?.array;
      if(data)out.set(data.subarray(k*start,k*(start+count)),offset);
      offset+=count*k;
    }
    g.setAttribute(key,new THREE.BufferAttribute(out,k,normalized));
  }
  g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}

// Follow the same diagonals as the walkable surface with one point per
// half metre. Copy colour and orientation after the paths have been painted.
// Omit skirts and extra board geometry. Deck height is queried separately.
function hills(terrain){
  const {SPAN,LENGTH}=terrain.structures.grid;
  const g=new THREE.BufferGeometry(),cols=2*SPAN+1,rows=2*LENGTH+1;
  const indices=new Uint16Array((cols-1)*(rows-1)*6);
  for(const name of ['position','normal','color'])
    g.setAttribute(name,new THREE.BufferAttribute(new Float32Array(cols*rows*3),3));
  updateSlopes(terrain,g);
  let idx=0;
  for(let j=0;j<rows-1;j++)for(let i=0;i<cols-1;i++){
    const k=j*cols+i;
    indices[idx++]=k;indices[idx++]=k+cols;indices[idx++]=k+1;
    indices[idx++]=k+1;indices[idx++]=k+cols;indices[idx++]=k+cols+1;
  }
  g.setIndex(new THREE.BufferAttribute(indices,1));
  g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}

// Neighbours can arrive later than this patch. joinGround repaints two
// border strips without moving any vertices. Match the new colours and
// normals in place without replacing a hill or restarting its arrival.
export function updateSlopes(terrain,g){
  const attrs=terrain.surface.geometry.attributes;
  const revision=terrain.key+':'+attrs.color.version+':'+attrs.normal.version;
  if(revision===g.userData.revision)return;
  const {N,RES,WIDTH,SPAN,LENGTH}=terrain.structures.grid;
  const names=g.userData.revision?['normal','color']:['position','normal','color'];
  for(const name of names){
    const src=attrs[name].array,dest=g.attributes[name],data=dest.array;
    let a=0;
    for(let j=0;j<=2*LENGTH;j++){
      let k=3*RES*(WIDTH-SPAN/2+N*j/2);
      for(let i=0;i<=2*SPAN;i++,k+=3*RES/2){
        // The close mesh cuts holes in the grid for separate deck boards.
        // Those unused vertices have no normals, but the approach mesh
        // draws a continuous floor. Reconstruct its missing normals from
        // the same half-metre samples, also after a seam colour refresh.
        if(name==='normal' && !(src[k] || src[k+1] || src[k+2])){
          const y=g.attributes.position.array,step=3*(2*SPAN+1);
          const dx=y[a+1-(i?3:0)]-y[a+1+(i<2*SPAN?3:0)];
          const dz=y[a+1-(j?step:0)]-y[a+1+(j<2*LENGTH?step:0)];
          const nx=i && i<2*SPAN?dx:2*dx,nz=j && j<2*LENGTH?dz:2*dz;
          const inv=1/Math.hypot(nx,1,nz);
          data[a++]=nx*inv;data[a++]=inv;data[a++]=nz*inv;
          continue;
        }
        data[a++]=src[k];
        data[a++]=name==='position'?terrain.at(src[k],src[k+2])-.025:src[k+1];
        data[a++]=src[k+2];
      }
    }
    dest.needsUpdate=true;
  }
  g.userData.revision=revision;
}

export function distantStructures(terrain,x,z,uniforms,born,ground=false){
  const view=terrain.structures;
  if(!view?.ranges.length)return;
  const {ranges,grain,sand}=view;
  const geometry=ground?hills(terrain):snapshot(view);
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,
    blending:THREE.CustomBlending,blendSrcAlpha:THREE.OneFactor,
    polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
  if(geometry.attributes.woodLane)applyFinish(material,grain);
  if(geometry.attributes.sandstone)applyStone(material,sand);
  const forest=['meadow','garden'].includes(terrain.biome);
  const arrival={value:born},patchCentre={value:new THREE.Vector2(x,z)};
  const previous=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'|approach-'+(ground?'floor':forest);
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    if(ground){
      shader.uniforms.walkWoodland=uniforms.trees;
      shader.fragmentShader='uniform float walkWoodland;\n'+shader.fragmentShader;
    }
    shader.uniforms.walkLocal=uniforms.focus;
    shader.uniforms.elapsedWalk=uniforms.age;
    shader.uniforms.arrival=arrival;
    shader.uniforms.patchCentre=patchCentre;
    shader.vertexShader=`
      uniform vec2 patchCentre,walkLocal;
      ${ground?'':'attribute vec2 bearing;'}
      varying vec2 localDistance;
      varying float endDistance;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec2 centre=patchCentre-walkLocal;
      localDistance=position.xz+centre;
      vec2 d=abs(${ground?'localDistance':'.01*bearing+centre'});
      endDistance=max(d.x,d.y);
    `);
    shader.fragmentShader=`
      uniform float elapsedWalk,arrival;
      varying vec2 localDistance;
      varying float endDistance;
    `+shader.fragmentShader.replace('#include <clipping_planes_fragment>',`
      #include <clipping_planes_fragment>
      float edge=max(abs(localDistance.x),abs(localDistance.y));
      float reach=${ground?'smoothstep(39.,46.,edge)':'smoothstep(34.,43.,endDistance)'};
      float coverage=smoothstep(19.9,20.9,edge)*(1.-reach);
      coverage*=smoothstep(0.,.7,elapsedWalk-arrival);
      if(coverage<=.001)discard;
    `).replace('#include <fog_fragment>',`
      ${ground?groundFog:structureFog(forest)}
      gl_FragColor.a*=coverage;
    `);
  };
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name=ground?'Approach ground':'Distant structures';
  mesh.renderOrder=ground?-64.5:-62;mesh.receiveShadow=true;
  if(!ground){
    mesh.userData.ranges=ranges;
    mesh.placePatch=(x,z,born)=>{patchCentre.value.set(x,z);arrival.value=born;};
  }
  return mesh;
}
