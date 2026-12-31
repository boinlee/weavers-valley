// A joint near the ankle can also carry skin on the other leg. Instead of
// moving those joints, spread each planted foot's translation along the
// connected surface. Rest distances are computed once, never per pose.
import {BufferAttribute,MeshDepthMaterial,RGBADepthPacking,Vector3} from 'three';
import {graph} from './mesh-edges.js';

const reach=.42,toe=.036,full=65535;
const installed=new WeakMap();
const revisions=new WeakMap(),recent=new Map();

// The Studio server changes the validator whenever a GLB is replaced.
// An unversioned mesh must not inherit another upload's leg assignments.
export function indexLegMeshes(scene,url,tag){
  if(!url || !tag)return;
  let id=0;
  scene.traverse(m=>{
    if(m.isSkinnedMesh)revisions.set(m.geometry,JSON.stringify([url,tag,id++]));
  });
}

// Keep the sole rigid. A nearly linear falloff shares the deformation over
// the leg, with short quadratic shoulders to avoid a crease at either end.
function gain(distance){
  const t=(reach-distance)/(reach-toe),edge=.1;
  if(t<=0)return 0;
  if(t>=1)return 1;
  if(t<edge)return t*t/(2*edge*(1-edge));
  if(t>1-edge)return 1-(1-t)**2/(2*edge*(1-edge));
  return (t-edge/2)/(1-edge);
}

function* legWeights(g,feet,h){
  const p=g.attributes.position,n=p.count;
  yield 'leg-edges';
  const {start,edges}=graph(n,g.index.array);
  const w=new Uint16Array(n*4),d=new Float64Array(n);
  const radius=reach*h,owner=new Uint8Array(n);
  for(const [k,f] of feet.entries())for(const i of f.ids)owner[i]=k+1;

  // Process nearer candidates first. Buckets only order the work, never
  // round a distance. A shorter route can revisit a vertex in this bucket.
  const bins=Array.from({length:64},()=>[]);
  const bucket=r=>Math.min(bins.length-1,Math.floor(r/radius*bins.length));
  for(const [k,foot] of feet.entries()){
    d.fill(radius);
    for(const i of foot.ids){d[i]=0;bins[0].push(i);}
    for(const [b,front] of bins.entries()){
      // Whole buckets preserve the exact order, including revisited toes.
      if(b%8===0)yield 'leg-distance';
      for(const i of front){
        if(bucket(d[i])!==b)continue;
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
        for(let e=start[i];e<start[i+1];e++){
          const j=edges[e];
          if(d[j]<=d[i])continue;
          const dx=x-p.getX(j),dy=y-p.getY(j),dz=z-p.getZ(j);
          const r=d[i]+Math.sqrt(dx*dx+dy*dy+dz*dz);
          if(r>=d[j])continue;
          // A low belly or a fused pair can give one sole a short path
          // to another. Keep the joint solver on these ambiguous rigs.
          if(owner[j] && owner[j]!==k+1)return;
          d[j]=r;
          bins[bucket(r)].push(j);
        }
      }
      front.length=0;
    }
    yield 'leg-gain';
    for(let i=0;i<n;i++)if(d[i]<radius)w[4*i+k]=Math.round(full*gain(d[i]/h));
  }
  yield 'leg-share';
  // The upper legs share some triangles. Leave the unassigned fraction
  // in the original animation and never apply more than one full shift.
  for(let i=0;i<w.length;i+=4){
    const total=w[i]+w[i+1]+w[i+2]+w[i+3];
    if(total>full)for(let j=i;j<i+4;j++)w[j]=Math.floor(w[j]*full/total);
  }
  return new BufferAttribute(w,4,true);
}

// Keep up to four small, immutable buffers. Every new mesh has its own
// GPU attribute, animated offsets and depth material, even on a cache hit.
function* weightsFor(g,feet,h){
  const key=revisions.get(g);
  if(key && recent.has(key)){
    const data=recent.get(key);
    recent.delete(key);recent.set(key,data);
    return data && new BufferAttribute(data,4,true);
  }
  const weights=yield* legWeights(g,feet,h);
  if(key && (!weights || weights.array.byteLength<=1024*1024)){
    recent.set(key,weights?.array);
    if(recent.size>4)recent.delete(recent.keys().next().value);
  }
  return weights;
}

function deform(material,steps){
  const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'-leg-field';
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.legSteps={value:steps};
    shader.vertexShader='attribute vec4 legWeights; uniform vec3 legSteps[4];\n'+
      shader.vertexShader.replace('#include <skinning_vertex>',`
        #include <skinning_vertex>
        transformed+=legWeights.x*legSteps[0]+legWeights.y*legSteps[1]+
                     legWeights.z*legSteps[2]+legWeights.w*legSteps[3];`);
  };
  material.needsUpdate=true;
}

export function* legField(mesh,feet,h){
  if(feet.length!==4 || !mesh.material.isMeshStandardMaterial)return;
  if(installed.has(mesh))return installed.get(mesh);
  if(mesh.customDepthMaterial)return;
  const weights=yield* weightsFor(mesh.geometry,feet,h);
  if(!weights)return;
  const steps=feet.map(()=>new Vector3());
  mesh.geometry.setAttribute('legWeights',weights);

  // Contact, the visible actor and the sun's shadow must all evaluate
  // the very same displacement in mesh space, after source skinning.
  const raw=mesh.getVertexPosition,w=weights.array;
  mesh.getVertexPosition=function(i,target){
    raw.call(this,i,target);
    for(let k=0;k<4;k++)if(w[4*i+k])target.addScaledVector(steps[k],w[4*i+k]/full);
    return target;
  };
  legShader(mesh,steps);
  const field={weights,steps};
  installed.set(mesh,field);
  return field;
}

// Joint-driven feet already move via the skeleton. Keep the surface
// correction zero in both the visible material and the sun's depth pass.
export function plainLegs(mesh,zeros){
  const n=mesh.geometry.attributes.position.count;
  mesh.geometry.setAttribute('legWeights',new BufferAttribute(new Uint16Array(zeros,0,n*4),4,true));
  legShader(mesh,Array.from({length:4},()=>new Vector3()));
}

function legShader(mesh,steps){
  const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking});
  mesh.customDepthMaterial=depth;
  mesh.geometry.addEventListener('dispose',()=>depth.dispose());
  deform(mesh.material,steps);
  deform(depth,steps);
}
