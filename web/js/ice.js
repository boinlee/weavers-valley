// Local relief from two vertical displacements. The walking surface and its
// collision samples share these vertices. Do not extend a fit over the pass.
import * as THREE from 'three';
import { iceFoot } from './froststone.js';
import { lakeShader } from './lakeview.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const {lerp,smoothstep,clamp}=THREE.MathUtils;
const V=THREE.Vector3,C=THREE.Color;

export function fitIce(data,y,fixed,{N,rows,res,width,half}){
  const patch=new Map(),targets=[];
  function add(x,z,level,color,root){
    const u=(x+width)*res,v=(z+half)*res;
    const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=j*N+i;
    if(i<5 || i>=N-5 || j<5 || j>=rows-5)return;
    const weights=a+b<=1 ? [[k,1-a-b],[k+1,a],[k+N,b]] :
      [[k+1,1-b],[k+N,1-a],[k+N+1,a+b-1]];
    if(weights.some(([n])=>fixed[n]))return;
    targets.push({level,weights,root});
    for(let r=j-4;r<=j+4;r++)for(let c=i-4;c<=i+4;c++){
      const n=r*N+c,d=Math.hypot(c-u,r-v)/res;
      if(fixed[n] || d>=.94)continue;
      const s=patch.get(n)??{w:0,h:0,alpha:0,rgb:new C(0)};
      const alpha=1-smoothstep(d,.19,.94);
      const w=alpha/(.04+d*d);
      s.h+=w*level;s.w+=w;
      s.rgb.add(color.clone().multiplyScalar(w));
      s.alpha=Math.max(s.alpha,alpha);
      patch.set(n,s);
    }
  }
  for(const [i,j,mm,r,g,b,code] of data.survey)if(code===4)
    add(i/3,j/3,mm/1000,new C().setRGB(r/255,g/255,b/255,THREE.SRGBColorSpace),false);
  // Pin the lower edge to the actual walking triangles. The dark top of
  // a stone is neither a floor sample nor a colour sample of the snow.
  for(const stone of data.frostStones||[]){
    const p=iceFoot(stone,data.vertical.camera);
    add(p.x,p.z,p.y,new C(0xe3ecee),true);
  }
  for(const p of data.accents)if(p.pixels)
    add(p.x,p.z,p.root,new C(0xf2f5e9),true);
  for(const [k,s] of patch){
    y[k]=lerp(y[k],s.h/s.w,s.alpha);
    s.rgb.multiplyScalar(1/s.w);
  }
  // The last constraint pins the stem to its supporting triangle. Nearby
  // snow is blended before this solve to avoid narrow spikes under a foot.
  for(let n=0;n<6;n++)for(const {weights,level,root} of targets){
    let gap=level,norm=0;
    for(const [k,w] of weights){gap-=w*y[k];norm+=w*w;}
    for(const [k,w] of weights)y[k]+=(root?1:.76)*gap*w/norm;
  }
  return patch;
}

// A soft shoot yields when a walker brushes it. The red tips are measured;
// the flexible stalks, leaves and the reverse of each fruit are generated.
export function winterSprig(entry,at){
  const {x,z,tips}=entry,y=at(x,z);
  const parts=[],up=new V(0,1,0),tips3=[],shoots=[];
  let vertices=0;
  const leaf=new THREE.SphereGeometry(1,7,5),berry=new THREE.IcosahedronGeometry(1,2);
  function add(shape,point,axis,w,h,d,color){
    const g=shape.index?shape.toNonIndexed():shape.clone();
    g.deleteAttribute('uv');
    g.scale(w,h,d).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,axis)).translate(...point);
    const pos=g.attributes.position,colors=new Float32Array(3*pos.count);
    vertices+=pos.count;
    for(let i=0;i<pos.count;i++){
      const gain=clamp(.96+.21*(pos.getY(i)-point.y)/h,.71,1.28);
      colors[3*i]=color.r*gain;colors[3*i+1]=color.g*gain;colors[3*i+2]=color.b*gain;
    }
    g.setAttribute('color',new THREE.BufferAttribute(colors,3));parts.push(g);
  }
  for(const [i,[dx,dy,r,rgb,dz]] of tips.entries()){
    const from=vertices;
    const end=new V(dx,dy,dz),start=new V(dx*.065,-.009,dz*.06);
    tips3.push(end);
    const stem=new THREE.CubicBezierCurve3(start,new V(dx*.09,dy*.59,dz*.35),
      new V(dx*.9,dy*.69+.045,dz*.92),end);
    const tube=new THREE.TubeGeometry(stem,10,.0062,6,false);
    add(tube,new V(),up,1,1,1,new C(i%2?0xaaad42:0xc7b948));tube.dispose();
    const root=stem.getPoint(.21),dir=new V(dx*.9,.12,dz+.054*Math.sin(i*3.1)).normalize();
    add(leaf,root.addScaledVector(dir,.047),dir,.012,.06,.007,new C(0xb2bd48));
    const tone=new C().setRGB(...rgb.map(c=>c/255),THREE.SRGBColorSpace);
    add(berry,end,up,r,r*1.04,r,tone.lerp(new C(0xcc1e29),.29));
    const axis=stem.getTangent(1);
    add(leaf,end.clone().addScaledVector(axis,-r*.87),axis,r*.59,r*.2,r*.59,new C(0x858329));
    shoots.push({from,to:vertices,start,end,r});
  }
  leaf.dispose();berry.dispose();
  const geometry=mergeGeometries(parts);parts.forEach(g=>g.dispose());
  const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.48}));
  mesh.name='Winter sprig';mesh.position.set(x,y,z);
  mesh.castShadow=mesh.receiveShadow=true;
  const rest=geometry.attributes.position.array.slice(),normals=geometry.attributes.normal.array.slice();
  const position=geometry.attributes.position,normal=geometry.attributes.normal;
  position.setUsage(THREE.DynamicDrawUsage);normal.setUsage(THREE.DynamicDrawUsage);
  const mark={kind:'sprig',observed:true,x,y,z,tips:tips3,pixels:entry.pixels};
  const offset=new V(),speed=new V(),target=new V(),direction=new V(),axis=new V();
  const q=new THREE.Quaternion(),v=new V();
  // Pin each stalk slightly below its root. Rotate the entire shoot so
  // that its fruit cannot stretch, and test the landing height as it tips.
  function pose(){
    const amount=offset.length();
    if(amount<1e-6){
      position.array.set(rest);normal.array.set(normals);
    }else{
      direction.copy(offset).divideScalar(amount);
      axis.crossVectors(up,direction);
      for(const {from,to,start,end,r} of shoots){
        let angle=Math.min(.96,amount*2.9);
        const h=end.y-start.y,reach=(end.x-start.x)*direction.x+(end.z-start.z)*direction.z;
        for(let iter=0;iter<3;iter++){
          q.setFromAxisAngle(axis,angle);
          v.copy(end).sub(start).applyQuaternion(q).add(start);
          const floor=at(x+v.x,z+v.z)-y+1.12*r;
          if(v.y>=floor)break;
          const limit=Math.acos(clamp((floor-start.y)/Math.hypot(h,reach),-1,1))-Math.atan2(reach,h);
          angle=clamp(limit-.018,0,angle);
        }
        q.setFromAxisAngle(axis,angle);
        for(let i=from;i<to;i++){
          v.fromArray(rest,3*i).sub(start).applyQuaternion(q).add(start);
          position.setXYZ(i,v.x,v.y,v.z);
          v.fromArray(normals,3*i).applyQuaternion(q);
          normal.setXYZ(i,v.x,v.y,v.z);
        }
      }
    }
    position.needsUpdate=normal.needsUpdate=true;
  }
  function bend(local,dt){
    const dx=x-local.x,dz=z-local.z,d=Math.hypot(dx,dz);
    if(d>.64 && !offset.lengthSq() && !speed.lengthSq())return;
    const strength=1-smoothstep(d,.13,.64);
    // Maintain the incoming side while the foot is over the root.
    // Reversing the force at the centre would whip it through the leg.
    if(!target.lengthSq() || d>.49 || (d>.20 && target.x*dx+target.z*dz>0))
      target.set(dx,0,dz);
    target.normalize().multiplyScalar(.30*strength);
    const steps=Math.max(1,Math.ceil(dt*100)),h=dt/steps;
    for(let i=0;i<steps;i++){
      speed.addScaledVector(target,500*h).addScaledVector(offset,-500*h).multiplyScalar(Math.exp(-31*h));
      offset.addScaledVector(speed,h);
    }
    if(d>.64 && offset.lengthSq()+speed.lengthSq()<1e-7){
      offset.setScalar(0);speed.setScalar(0);
    }
    pose();
  }
  geometry.computeBoundingSphere();geometry.boundingSphere.radius+=.4;
  function restPose(){
    if(!offset.lengthSq())return;
    const p=geometry.attributes.position,n=geometry.attributes.normal;
    const before=p.array.slice(),normal=n.array.slice();
    p.array.set(rest);n.array.set(normals);p.needsUpdate=n.needsUpdate=true;
    return ()=>{
      p.array.set(before);n.array.set(normal);p.needsUpdate=n.needsUpdate=true;
    };
  }
  return {mesh,mark,bend,restPose};
}

// Store snow fraction and confidence instead of projecting a photograph.
// The UVs come from mesh positions in the fitted camera's coordinate system.
export function iceMaterial(mat,vertical,light){
  const mask=vertical?.snow;
  let coverage;
  if(mask){
    const raw=atob(mask.bits),pixels=new Uint8Array(mask.width*mask.height*2);
    for(let i=0;i<pixels.length/2;i++){
      const n=(raw.charCodeAt(i>>1)>>(4*(i&1)))&15;
      if(n){pixels[i*2]=Math.round(255*(n-1)/14);pixels[i*2+1]=255;}
    }
    // Interpolate a short distance across small holes left by stems.
    // A hard confidence edge would leave a second plant painted on the ice.
    // Keep these estimates out of the measured sample count.
    const {width,height}=mask;
    for(let step=0;step<5;step++){
      const prev=pixels.slice();
      for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
        const k=2*(y*width+x);
        if(prev[k+1])continue;
        let sum=0,weight=0;
        for(const j of [k-2,k+2,k-2*width,k+2*width]){
          sum+=prev[j];weight+=prev[j+1];
        }
        if(weight){
          const alpha=Math.round(255*(1-smoothstep(step,0,5)));
          pixels[k]=Math.round(sum*alpha/weight);pixels[k+1]=alpha;
        }
      }
    }
    coverage=new THREE.DataTexture(pixels,mask.width,mask.height,THREE.RGFormat);
    coverage.magFilter=coverage.minFilter=THREE.LinearFilter;
    coverage.needsUpdate=true;
    mat.addEventListener('dispose',()=>coverage.dispose());
  }
  if(coverage && light?.water){
    mat.lake={projection:{value:new THREE.Matrix4()},map:{value:null},gain:{value:0}};
  }
  mat.customProgramCacheKey=()=>mat.lake?'reflective-ice':coverage?'measured-ice':'ice';
  mat.onBeforeCompile=shader=>{
    if(mat.lake)lakeShader(shader,mat.lake);
    shader.vertexShader='varying vec3 localGround;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nlocalGround=position;');
    if(coverage){
      const c=vertical.camera;
      shader.uniforms.snowMask={value:coverage};
      shader.uniforms.lakeBlue={value:light?.water??new C(.144,.41,.53)};
      shader.uniforms.bankWhite={value:light?.snow??new C(.77,.885,.98)};
      shader.uniforms.snowLens={value:new THREE.Vector4(c.fx/c.width,c.fy/(c.height-mask.top),
        (c.height*.5-mask.top)/(c.height-mask.top),c.eye)};
      shader.fragmentShader='uniform vec3 lakeBlue,bankWhite; uniform sampler2D snowMask;\nuniform vec4 snowLens;\n'+shader.fragmentShader;
    }
    shader.fragmentShader='varying vec3 localGround;\n'+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      vec2 ice=localGround.xz;
      float lake=(1.-smoothstep(2.15,4.55,abs(ice.x+.55*sin(.86*ice.y))))*(1.-smoothstep(8.5,12.,abs(ice.y)));
      float veins=sin(ice.y*3.9+sin(ice.x*2.7)+.3*sin(ice.y*11.+ice.x*3.7));
      float grain=.5+.25*sin(ice.y*13.+2.*sin(5.*ice.x+ice.y*3.))+.25*sin(ice.x*19.-ice.y*17.+veins);
      float frost=0.;
      ${coverage?`
        float distToLens=max(.1,2.-ice.y);
        vec2 uvSnow=vec2(.5,snowLens.z)+snowLens.xy*vec2(ice.x,snowLens.w-localGround.y)/distToLens;
        vec2 drift=vec2(sin(ice.y*31.+veins*3.),sin(ice.x*26.+ice.y*18.));
        vec2 support=texture2D(snowMask,uvSnow+drift*vec2(.0017,.004)).rg;
        vec2 edge=smoothstep(vec2(0.),vec2(.045,.09),min(uvSnow,1.-uvSnow));
        float visible=edge.x*edge.y*support.y*(1.-smoothstep(7.9,8.6,distToLens));
        frost=smoothstep(.18,.91,support.x/max(.02,support.y));
        vec3 tint=mix(lakeBlue,bankWhite,frost);
        diffuseColor.rgb=mix(diffuseColor.rgb,tint,.76*visible);
        frost*=visible;
      `:''}
      roughnessFactor=mix(roughnessFactor,.21+.09*grain,lake*(1.-frost));
      diffuseColor.rgb+=lake*(.019*grain+.057*pow(abs(veins),92.))*(1.-frost);
    `);
  };
}
