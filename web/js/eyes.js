// Preserve a small tracked marking even when the pupil and the outline
// were averaged into the same vertices. Bind to the skin, not the screen.
import {BufferAttribute,Color,Vector3} from 'three';
import {graph} from './mesh-edges.js';

const srgb=Float32Array.from({length:256},(_,i)=>i<1?0:255*(1.055*(i/255)**(1/2.4)-.055));
function surfaces(geometry){
  const {color,position,normal}=geometry.attributes;
  if(!geometry.index || !position || !normal || !color?.normalized || color.itemSize!==4 ||
    !(color.array instanceof Uint8Array) || color.count!==position.count ||
    normal.count!==position.count || color.count<500 || color.count>150000 ||
    geometry.index.count>900000 || color.isInterleavedBufferAttribute)return;
  const n=color.count,c=color.array,white=new Uint8Array(n);
  let low=Infinity,high=-Infinity;
  const body=new Vector3(),q=new Vector3();
  for(let i=0;i<n;i++){
    q.fromBufferAttribute(position,i);body.add(q);
    low=Math.min(low,q.y);high=Math.max(high,q.y);
  }
  const height=high-low;
  body.divideScalar(n);
  let count=0;
  for(let i=0;i<n;i++){
    if(position.getY(i)<low+.58*height)continue;
    const r=srgb[c[4*i]],g=srgb[c[4*i+1]],b=srgb[c[4*i+2]],min=Math.min(r,g,b);
    if(min>155 && Math.max(r,g,b)-min<45){white[i]=1;count++;}
  }
  if(count<80 || count>n*.13)return;
  const {start,edges}=graph(n,geometry.index.array);
  const patches=[];
  for(let i=0;i<n;i++){
    if(white[i]!==1)continue;
    const ids=[i];white[i]=2;
    const rim=new Set();
    for(let k=0;k<ids.length;k++){
      const j=ids[k];
      for(let u=start[j];u<start[j+1];u++){
        const b=edges[u];
        if(white[b]===1){white[b]=2;ids.push(b);}
        else if(!white[b])rim.add(b);
      }
    }
    if(ids.length<Math.max(40,n*.0015) || ids.length>n*.014 || rim.size<12)continue;
    // A bright patch of fur has a light surround. Both eye whites need
    // their own continuous dark rim before either one can be detailed.
    let dark=0,sum=0;
    for(const j of rim){
      const l=.213*srgb[c[4*j]]+.715*srgb[c[4*j+1]]+.072*srgb[c[4*j+2]];
      if(l<100)dark++;
      sum+=l;
    }
    if(dark<rim.size*.45 || sum/rim.size>105)continue;
    const center=new Vector3(),out=new Vector3();
    for(const j of ids){
      center.add(q.fromBufferAttribute(position,j));out.add(q.fromBufferAttribute(normal,j));
    }
    if(out.length()<ids.length*.55)continue;
    patches.push({ids,rim,center:center.divideScalar(ids.length),out:out.normalize()});
  }
  if(patches.length!==2)return;
  const [a,b]=patches,axis=b.center.clone().sub(a.center),gap=axis.length();
  if(gap<height*.07 || gap>height*.27 || Math.abs(axis.y)>.52*gap ||
     Math.abs(a.ids.length-b.ids.length)>.42*Math.max(a.ids.length,b.ids.length))return;
  axis.normalize();
  if(a.out.dot(axis)>-.56 || b.out.dot(axis)<.56)return;
  const up=new Vector3(0,1,0).addScaledVector(axis,-axis.y).normalize();
  const forward=new Vector3().crossVectors(axis,up);
  if(forward.dot(a.center.clone().sub(body))<0)forward.negate();
  const data=new Int16Array(3*n);
  for(const patch of patches){
    const {ids,center,out}=patch;
    const u=new Vector3().crossVectors(up,out).normalize();
    if(u.dot(forward)<0)u.negate();
    const v=new Vector3().crossVectors(u,out);
    if(v.dot(up)>0)v.negate();
    // Estimate each eyelid's tilt and radii in its own tangent plane.
    // Carry the UVs a few edges past the boundary so that a blink can
    // cover the original white edge without a jagged ring of light.
    let xx=0,xy=0,yy=0,nearest=Infinity;
    for(const j of ids){
      q.fromBufferAttribute(position,j).sub(center);
      const d=q.lengthSq();
      if(d<nearest){nearest=d;patch.anchor=j;}
      const x=u.dot(q),y=v.dot(q);
      xx+=x*x;xy+=x*y;yy+=y*y;
    }
    const tilt=Math.max(-.55,Math.min(.55,xy/xx));
    const w=2*Math.sqrt(xx/ids.length),h=2*Math.sqrt((yy-2*tilt*xy+tilt*tilt*xx)/ids.length);
    if(!(Math.min(w,h)>gap*.075 && Math.max(w,h)<gap*.45 && w/h>.58 && w/h<2.55))return;
    // A well-preserved dark pupil already has an internal boundary.
    // Do not cover it with a second pupil inferred from the other side.
    for(const j of patch.rim){
      q.fromBufferAttribute(position,j).sub(center);
      const x=u.dot(q),y=v.dot(q)-x*tilt;
      if((x/w)**2+(y/h)**2<.48**2 && Math.max(c[4*j],c[4*j+1],c[4*j+2])<37)return;
    }
    const region=new Set(ids);
    let edge=ids;
    for(let k=0;k<3;k++){
      const next=[];
      for(const j of edge)for(let t=start[j];t<start[j+1];t++){
        const b=edges[t];
        if(!region.has(b)){next.push(b);region.add(b);}
      }
      edge=next;
    }
    for(const j of region){
      q.fromBufferAttribute(position,j).sub(center);
      const x=u.dot(q);
      // Normalised shorts are enough for these two small patches.
      data[3*j]=Math.round(8191*Math.max(-4,Math.min(4,x/w)));
      data[3*j+1]=Math.round(8191*Math.max(-4,Math.min(4,(v.dot(q)-x*tilt)/h)));
      data[3*j+2]=32767;
    }
  }
  return {data,counts:patches.map(p=>p.ids.length),anchors:patches.map(p=>p.anchor)};
}

function valid(t,n){
  const numbers=(v,len,min,max)=>Array.isArray(v) && v.length===len &&
    v.every(x=>Number.isFinite(x) && x>=min && x<=max);
  return t?.v===1 && t.frames===n && n>=5 && n<=64 && Number.isInteger(t.support) &&
    t.support>=Math.max(4,.32*n) && t.support<=n && numbers(t.open,n,0,1) &&
    numbers(t.gaze,2,-1,1) && numbers(t.ink,3,0,110) && Number.isFinite(t.radius) &&
    t.radius>0 && t.radius<.6;
}

export function fitEyes(root,actor){
  if(!actor.mesh || !actor.splats || !(actor.shade || actor.meshFoot) || !actor.track?.length)return;
  const meshes=[];
  root.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o);});
  if(meshes.length!==1)return;
  const {geometry,material}=meshes[0];
  if(!material?.isMeshStandardMaterial || material.map || !material.vertexColors)return;
  const film=actor.filmEyes;
  if(film && !valid(film,actor.track?.length))return;
  const pair=surfaces(geometry);
  if(!pair)return;
  geometry.setAttribute('eyePatch',new BufferAttribute(pair.data,3,true));
  // A legacy mesh has no sampled expression. Estimate a stationary
  // pupil only on the paired, empty patches. Never invent a blink.
  const [x,y]=film?.gaze??[.49,.33];
  const [r,g,b]=film?.ink??[54,33,28];
  const ink={value:new Color().setRGB(r/255,g/255,b/255).convertSRGBToLinear()};
  const gaze={value:new Vector3(.61*x,.59*y,film?Math.min(.49,.32+.62*film.radius):.43)};
  const lid={value:1};
  eyeShader(material,lid,gaze,ink);
  root.userData.eyes={counts:pair.counts,frames:film?.frames??0,support:film?.support??0};
  return {lid,open:film?.open,tilt:film?.tilt,rest:0,anchors:pair.anchors};
}

export function poseEyes(eyes,time,span,dt=0,resting=false){
  if(!eyes?.open || !(span>0))return;
  const track=eyes.open;
  const f=1-Math.abs(1-time/span%2),k=f*(track.length-1),i=Math.floor(k);
  const open=track[i]+((track[i+1]??track[i])-track[i])*(k-i);
  // A pause can freeze a walking pose halfway through a blink. Let the
  // eyelids reopen independently without restarting the leg cycle.
  eyes.rest=Math.min(1,Math.max(0,eyes.rest+dt*(resting?6:-5)));
  eyes.lid.value=open+(1-open)*eyes.rest;
}

// Share the actor program even when no eye surface was measured. Zero
// coverage keeps the original vertex colours, with no synthetic gaze.
export function plainEyes(mesh,zeros){
  const n=mesh.geometry.attributes.position.count;
  mesh.geometry.setAttribute('eyePatch',new BufferAttribute(new Int16Array(zeros,0,n*3),3,true));
  eyeShader(mesh.material,{value:1},{value:new Vector3()},{value:new Color()});
}

function eyeShader(material,lid,gaze,ink){
  const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'-fitted-eyes';
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    Object.assign(shader.uniforms,{lidOpen:lid,pupil:gaze,irisInk:ink});
    shader.vertexShader='attribute vec3 eyePatch; varying vec3 eyeUV;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n eyeUV=eyePatch*vec3(4.,4.,1.);');
    shader.fragmentShader='varying vec3 eyeUV; uniform vec3 pupil,irisInk; uniform float lidOpen;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        if(eyeUV.z>0.01){
          vec2 uv=eyeUV.xy/max(.001,eyeUV.z);
          float outer=length(uv);
          vec2 d=uv-pupil.xy;
          float shade=1.-smoothstep(pupil.z-.023,pupil.z+.023,length(d));
          vec3 iris=irisInk*(.5+.8*smoothstep(-.2,.35,d.y));
          iris+=vec3(.91,.87,.82)*(1.-smoothstep(.062,.113,length(d+vec2(.094,.126))));
          iris+=vec3(.25)*(1.-smoothstep(.025,.054,length(d-vec2(.127,.09))));
          vec3 white=mix(diffuseColor.rgb,vec3(.92,.88,.83),.56+.37*smoothstep(.55,.96,outer));
          white*=1.-.16*smoothstep(.69,1.02,outer);
          float arch=uv.y-.105*uv.x*uv.x;
          vec3 shut=mix(irisInk*.24,irisInk*1.85,smoothstep(.021,.094,abs(arch)));
          float open=smoothstep(-.034,.034,1.25*lidOpen-abs(arch)-.04);
          vec3 face=mix(shut,mix(white,iris,shade),open);
          vec3 rim=mix(irisInk*.56,irisInk*1.95,smoothstep(1.,1.18,outer));
          vec3 detail=mix(face,rim,smoothstep(.98,1.03,outer));
          float weight=smoothstep(.05,.87,eyeUV.z)*(1.-smoothstep(1.24,1.53,outer));
          diffuseColor.rgb=mix(diffuseColor.rgb,detail,weight);
        }`);
  };
  material.needsUpdate=true;
}
