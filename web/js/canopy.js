// Between the walking mesh and the distant hills, reuse the actual trees.
// A record contains the rooted trunk and the main clumps of its crown.
// It owns no meshes, materials, colliders, sampled frames or loaded cells.
import * as THREE from 'three';
import {distantStructures,updateSlopes} from './structures.js';
import {forestDensity} from './daylight.js';

const {abs,max,round}=Math;
const stride=10;
export function treeSurvey(trees,decor,bough){
  return (x,y,z,r,tip,bark)=>{
    const first=decor.get(bough)?.length??0;
    return ()=>{
      const parts=decor.get(bough),c=new THREE.Color(bark);
      // The stem runs from the centre of the foot to the fork. A negative
      // radius distinguishes it from the ellipsoids in the same draw.
      const out=[x,y,z,-r,tip.y-y,tip.x-x,tip.z-z,c.r,c.g,c.b];
      for(let i=first;i<parts.length;i++){
        const [matrix,col]=parts[i],m=matrix.elements;
        // Skip only tiny individual leaves, never a whole crown.
        if(m[5]<.095)continue;
        const w=Math.hypot(m[0],m[2]),d=Math.hypot(m[8],m[10]);
        out.push(m[12],m[13],m[14],w,m[5],d,Math.atan2(m[8],m[10]),col.r,col.g,col.b);
      }
      if(out.length>stride)trees.push(new Float32Array(out));
    };
  };
}

// Twenty faces per leaf clump. The two rings double as a tapered shaft.
function shape(){
  const v=[0,-1,0,0,1,0],faces=[];
  for(let j=0;j<2;j++)for(let i=0;i<5;i++){
    const a=(2*i+j)*Math.PI/5;
    v.push(.89443*Math.cos(a),j?.44721:-.44721,.89443*Math.sin(a));
  }
  for(let i=0;i<5;i++){
    const a=i+2,b=2+(i+1)%5;
    faces.push(0,a,b,a,a+5,b,b,a+5,b+5,1,b+5,a+5);
  }
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));
  g.setIndex(faces);
  return g;
}

const vertexShader=`
  attribute vec3 site;
  attribute vec4 form;
  attribute vec3 tone;
  uniform float planted;
  uniform vec2 focus,centre;
  uniform float age;
  varying vec3 color,point;
  varying float coverage;
  void main(){
    vec3 v=position;
    if(form.x<0.){
      // Extend below the foot through the coarser ground approximation.
      float h=v.y<0.?-1.6:form.y+.22;
      v.xz=v.xz*(-form.x)*(v.y<0.?1.14:.83)+form.zw*step(0.,h);
      v.y=h;
    }else{
      float a=sin(form.w),b=cos(form.w);
      v*=form.xyz*1.045;
      v.xz=mat2(b,-a,a,b)*v.xz;
    }
    point=site+v;
    point.xz+=centre;
    vec2 dist=abs(point.xz-focus);
    float d=max(dist.x,dist.y);
    coverage=smoothstep(0.,.88,age-planted)*smoothstep(20.3,22.2,d)*(1.-smoothstep(33.,44.,d));
    color=tone;
    vec4 eye=modelViewMatrix*vec4(site+v,1.);
    // Give the full-resolution surface priority at the cross-fade, while
    // preserving parallax and depth ordering inside this stand.
    eye.xyz*=1.+.58/max(1.,length(eye.xyz));
    vec2 anchor=abs(site.xz+centre-focus);
    float root=max(anchor.x,anchor.y);
    gl_Position=root<16. || root>48. ? vec4(2.,2.,2.,1.) : projectionMatrix*eye;
  }`;

const fragmentShader=`
  uniform vec3 sunDirection,mist,beam,ambient;
  uniform float fogDensity,woodland;
  varying vec3 color,point;
  varying float coverage;
  void main(){
    if(coverage<.004)discard;
    vec3 n=normalize(cross(dFdx(point),dFdy(point)));
    float sun=max(dot(n,sunDirection),0.);
    vec3 surface=color*(ambient*(.87+.13*n.y)+beam*sun);
    float r=max(0.,1./gl_FragCoord.w-.58);
    // Match the light and aerial perspective on the detailed trees.
    float fog=1.-exp(-pow(mix(fogDensity,${forestDensity},woodland)*r,2.));
    gl_FragColor=vec4(surface,coverage);
    #include <colorspace_fragment>
    gl_FragColor.rgb=mix(gl_FragColor.rgb,linearToOutputTexel(vec4(mist,1.)).rgb,fog);
  }`;

// Decimate the actual height triangles at the valley grid spacing. A
// compact copy can outlive the walking mesh without retaining its BVH.
function floor(terrain,span,length,step){
  const data=[];
  for(let z=-length/2;z<=length/2;z+=step)for(let x=-span/2+step/2;x<span/2;x+=step){
    let shade=0;
    for(const tree of terrain.treeSurvey){
      const d=(tree[0]-x)**2+(tree[2]-z)**2;
      if(d<7)shade=max(shade,1-d/7);
    }
    data.push(x,z,terrain.at(x,z),shade);
  }
  return new Float32Array(data);
}

function within(mesh,dx,dz,near,far){
  const {min:a,max:b}=mesh.geometry.boundingBox;
  return max(a.x-dx,a.z-dz,dx-b.x,dz-b.z)<far &&
    max(dx-a.x,dz-a.z,b.x-dx,b.z-dz)>near;
}

export class Canopy{
  constructor(scene,zero,uniforms,step){
    this.scene=scene;this.zero=zero;this.step=step;
    this.tiles=new Map();
    this.uniforms=uniforms;
    Object.assign(uniforms,{age:{value:0},beam:{value:new THREE.Color()},
      ambient:{value:new THREE.Color()},fogDensity:{value:0}});
  }

  sync(trail,span,length){
    // Keep the last crowns behind a traveller after crossing a boundary.
    // Their meshes and miniature height grids are retired beyond the fade.
    for(const [key,t] of this.tiles){
      if(abs(t.x-span*trail.column)<=span+44 && abs(t.z+length*trail.index)<=length+44 &&
         trail.stop(t.row,t.col).id===t.id)continue;
      this.remove(t);this.tiles.delete(key);this.dirty=true;
    }
    for(const {cell,row,col} of trail.allSlots()){
      const key=col+','+row;
      const previous=this.tiles.get(key);
      if(previous){
        // A quick return can reuse the tile left behind on the last crossing.
        cell.terrain.releaseStaged();
        if(previous.land)updateSlopes(cell.terrain,previous.land.geometry);
        continue;
      }
      const {terrain,id}=cell,trees=terrain.treeSurvey;
      const x=col*span,z=-row*length,born=this.uniforms.age.value;
      const solid=terrain.stagedStructures??distantStructures(terrain,x,z,this.uniforms,born);
      if(terrain.stagedStructures){
        terrain.stagedStructures=null;
        solid.placePatch(x,z,born);
      }
      if(!trees?.length && !solid)continue;
      const mesh=trees?.length?this.makeTrees(terrain,trees,x,z,born):null;
      const land=distantStructures(terrain,x,z,this.uniforms,born,true);
      for(const obj of [mesh,solid,land])if(obj){
        obj.position.copy(this.zero);obj.position.x+=x;obj.position.z+=z;
        this.scene.add(obj);
      }
      this.tiles.set(key,{x,z,row,col,id,mesh,solid,land,born,floor:floor(terrain,span,length,this.step)});
      this.dirty=true;
    }
  }

  makeTrees(terrain,trees,x,z,born){
    const g=shape(),parts=new Float32Array(trees.reduce((n,t)=>n+t.length,0));
    let at=0;
    for(const t of trees){parts.set(t,at);at+=t.length;}
    // Bound the displaced vertices, not the tiny template at the origin.
    const box=g.boundingBox=new THREE.Box3(),p=new THREE.Vector3();
    for(let i=0;i<parts.length;i+=stride){
      const x=parts[i],y=parts[i+1],z=parts[i+2],r=parts[i+3],h=parts[i+4];
      const w=r<0?abs(r)*1.2+max(abs(parts[i+5]),abs(parts[i+6])):1.05*max(r,parts[i+5]);
      box.expandByPoint(p.set(x-w,y-(r<0?1.6:1.05*h),z-w));
      box.expandByPoint(p.set(x+w,y+(r<0?h+.22:1.05*h),z+w));
    }
    g.boundingSphere=box.getBoundingSphere(new THREE.Sphere());
    const buffer=new THREE.InstancedInterleavedBuffer(parts,stride);
    for(const [name,n,j] of [['site',3,0],['form',4,3],['tone',3,7]])
      g.setAttribute(name,new THREE.InterleavedBufferAttribute(buffer,n,j));
    g.instanceCount=parts.length/stride;
    const mat=new THREE.ShaderMaterial({vertexShader,fragmentShader,
      uniforms:{...this.uniforms,centre:{value:new THREE.Vector2(x,z)},planted:{value:born},
        woodland:{value:+['garden','meadow'].includes(terrain.biome)}},
      blending:THREE.CustomBlending,blendSrcAlpha:THREE.OneFactor,toneMapped:false});
    const mesh=new THREE.Mesh(g,mat);
    mesh.renderOrder=-63;mesh.name='Approach trees';
    return mesh;
  }

  fit(attr,n,cx,cz){
    const a=attr.array,half=(n-1)/2;
    a.fill(0);
    for(const t of this.tiles.values()){
      const f=t.floor;
      for(let j=0;j<f.length;j+=4){
        const x=round((t.x+f[j])/this.step)-cx+half,z=round((t.z+f[j+1])/this.step)-cz+half;
        if(x<0||x>=n||z<0||z>=n)continue;
        const i=4*(x+z*n);
        // Shared rows already have the same height. Keep the older
        // arrival time so a new neighbour cannot sink this seam.
        if(a[i+2] && a[i+3]<=t.born)continue;
        a[i]=f[j+2];a[i+1]=f[j+3];a[i+2]=1;a[i+3]=t.born;
      }
    }
    attr.needsUpdate=true;this.dirty=false;
  }

  light(trail,dt){
    const u=this.uniforms;
    u.age.value+=dt;
    u.ambient.value.copy(trail.fill.color).multiplyScalar(trail.fill.intensity/Math.PI);
    u.beam.value.copy(trail.sun.color).multiplyScalar(trail.sun.intensity/Math.PI);
    u.fogDensity.value=trail.scene.fog.density;
    for(const {x,z,mesh,solid,land} of this.tiles.values()){
      const dx=u.focus.value.x-x,dz=u.focus.value.y-z;
      if(mesh)mesh.visible=within(mesh,dx,dz,20.3,44);
      if(land)land.visible=within(land,dx,dz,19.9,46);
      if(solid)solid.visible=within(solid,dx,dz,19.9,54);
    }
  }

  remove(t){
    for(const mesh of [t.mesh,t.solid,t.land])if(mesh){
      mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();
    }
  }
  dispose(){
    for(const t of this.tiles.values())this.remove(t);
    this.tiles.clear();
  }
}
