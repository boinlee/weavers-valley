// Lower-resolution ground behind the streamed walking meshes. Coordinates
// are relative to the journey origin, never the camera or the current tile.
// The visible relief and the scatter stay put when the window moves.
import * as THREE from 'three';
import {Canopy} from './canopy.js';
import {sandstone} from './sandstone.js';
import {saddle,saddleHeight} from './highlands.js';

const {sin,cos,abs}=Math,{smoothstep,lerp}=THREE.MathUtils;
const C=THREE.Color,V=THREE.Vector3;
const step=2,half=48,n=2*half+1,shift=4;

const rgb=c=>new C().setRGB(...c.map(v=>v/255),THREE.SRGBColorSpace);

// Keep the outer terrain in the same valley as the playable passes. Beyond
// the nearest saddle there is no measured height. Shape those hills from
// broad folds, with smaller ledges and clustered vegetation on their flanks.
function sample(x,z,phase){
  const local=abs(x-Math.round(x/(2*saddle))*2*saddle);
  const shoulder=smoothstep(local,10.8,19.7);
  const bank=lerp(.16+.28*sin(.37*x+.21*z),4.27+.24*cos(.5*z),shoulder);
  const edge=lerp(bank,saddleHeight(z,local),smoothstep(local,21,28));
  const long=sin(.074*x+.096*z+phase)+.64*cos(.117*x-.047*z-phase);
  const fold=sin(.23*x+.162*z-phase)+.72*sin(.261*z-.18*x+2*phase);
  const rough=.29*sin(x*.64+z*.74)+.18*cos(z*1.28-x*.33);
  const y=3.45+2.15*long+.93*fold+rough+.67*edge;
  return [x,y,z,edge,.51+.28*fold+.17*sin(.51*z+.3*x+phase)+rough*.37];
}

// Shift rows in-place. Only the newly exposed strips need elevation samples.
// An arbitrary jump (e.g. opening the reference camera) can also refill it.
function refresh(data,dx,dz,cx,cz,phase){
  const first=dz<0?n-1:0,inc=dz<0?-1:1;
  for(let j=first;j>=0 && j<n;j+=inc){
    const from=Math.max(0,-dx),to=Math.min(n,n-dx),old=j+dz;
    const overlap=old>=0 && old<n && to>from;
    if(overlap)data.copyWithin(5*(j*n+from),5*(old*n+from+dx),5*(old*n+to+dx));
    for(let i=0;i<n;i++){
      if(overlap && i>=from && i<to)continue;
      const x=(cx+i-half)*step,z=(cz+j-half)*step;
      data.set(sample(x,z,phase),5*(j*n+i));
    }
  }
}

const palettes=new WeakMap();
function palette(cell){
  if(palettes.has(cell))return palettes.get(cell);
  const data=cell.info.landscape,light=cell.terrain.light;
  const rocky=!!data.ridge,winter=data.biome==='snow',dry=data.biome==='dune';
  const garden=data.biome==='garden';
  const ground=new C(winter?0xaccbdb:dry?0xbc8056:garden?0x95854b:0xa6b75c);
  ground.lerp(light.verge??rgb(data.ground),garden?.24:.32);
  const wood=new C(garden?0x3c5229:0x396439);
  const leaf=data.grove?.[0]?.tint??data.generated?.district?.h?.trees?.[0]?.tint;
  if(leaf)wood.lerp(rgb(leaf),.26);
  const cap=new C(winter?0xe3f4ff:dry?0xeab888:garden?0xf9ba85:0xe3d994);
  const rock=sandstone(data);
  if(rock){ground.lerp(rgb(rock.face),.32);cap.lerp(rgb(rock.cap),.4);}
  const p={ground,wood,cap,ridge:+rocky,trees:winter||dry?0:1};
  palettes.set(cell,p);
  return p;
}

// A tapered trunk and a rounded, uneven crown share a rooted instance.
// Alternate ring angles so individual facets catch different amounts of light.
function treeShape(){
  const points=[],index=[],rings=[];
  function trunkOrCrown(sides,rows,bark){
    let prev;
    rows.forEach(([y,r],row)=>{
      const first=rings.length;
      for(let i=0;i<sides;i++){
        const a=(i+.4*(row%2))*2*Math.PI/sides;
        const size=r*(1+.15*sin(4.1*a+.8*row));
        points.push(cos(a)*size,y+r*.13*sin(3*a+row),sin(a)*size*.86);
        rings.push(bark);
        if(prev===undefined)continue;
        const j=(i+1)%sides;
        if(rows[row-1][1])index.push(prev+i,first+i,prev+j);
        if(r)index.push(prev+j,first+i,first+j);
      }
      prev=first;
    });
  }
  trunkOrCrown(4,[[-.24,.099],[1.42,.055]],1);
  trunkOrCrown(7,[[.87,0],[1.12,.74],[1.66,.93],[2.04,.62],[2.29,0]],0);
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setAttribute('bark',new THREE.Float32BufferAttribute(rings,1));
  g.setIndex(index);
  return g;
}

const vertexShader=`
  uniform vec2 focus;
  uniform float trees,ridge;
  attribute vec4 fitted;
  uniform float age;
  varying vec3 vPoint;
  varying float vBush,occupied;
  #ifdef WOODS
    attribute float bark;
    varying float vBark,vDistant;
    attribute vec4 cluster;
    attribute vec2 shade;
  #else
    attribute vec2 band;
    attribute float canopy;
    varying float shadeAtRoot;
  #endif
  void main(){
    #ifdef WOODS
      vec3 site=cluster.xyz;
      vec2 base=shade;
    #else
      vec3 site=position;
      vec2 base=band;
    #endif
    vec2 delta=abs(site.xz-focus);
    float square=max(delta.x,delta.y);
    // The streaming mask is square. Join it below the real triangles
    // before opening out to rounded ranges in the distance.
    float field=smoothstep(23.,52.,square);
    site.y=mix(base.x-.24,site.y,field);
    site.y-=7.*(1.-smoothstep(15.,22.5,square));
    site.y+=2.45*smoothstep(49.,72.,length(delta))-ridge*field*3.55;
    float known=fitted.z*smoothstep(0.,.88,age-fitted.w)*
      smoothstep(17.,22.5,square)*(1.-smoothstep(42.,51.,square));
    occupied=known;
    site.y=mix(site.y,fitted.x-.43,known);
    vBush=base.y;
    // Keep invented background clumps outside the belt where a tree
    // from the real walking mesh could be mistaken for a different one.
    float distant=trees*smoothstep(38.,52.,square);
    #ifdef WOODS
      // Fade each stand in place. Scaling it down would make the trees
      // shrink into the ground as the walker gets closer.
      vDistant=distant;
      float size=cluster.w;
      float phase=site.x*12.07+site.z*5.19;
      float a=sin(phase),b=cos(phase);
      vec3 limb=position;
      limb.x+=.1*a*limb.y;
      limb.xz=mat2(a,b,-b,a)*limb.xz;
      limb.y*=.93+.21*b;
      site+=limb*size;
      vBark=bark;
    #else
      shadeAtRoot=canopy*distant+.78*known*fitted.y;
    #endif
    vPoint=site;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(site,1.);
  }`;

const fragmentShader=`
  #ifdef WOODS
    varying float vBark,vDistant;
  #else
    varying float shadeAtRoot;
  #endif
  uniform vec2 focus;
  uniform vec3 fieldColour,leaves,highlight,mist,sunDirection;
  uniform float ridge,trees,viewHeight;
  varying vec3 vPoint;
  varying float vBush,occupied;
  void main(){
    vec2 delta=abs(vPoint.xz-focus);
    float r=length(delta);
    if(r>=90. || max(delta.x,delta.y)<14.)discard;
    vec3 normal=normalize(cross(dFdx(vPoint),dFdy(vPoint)));
    float slope=clamp(dot(normal,sunDirection)*.65+.32,0.,1.);
    vec3 col;
    #ifdef WOODS
      col=mix(leaves*.43,leaves*1.6,slope);
      col=mix(col,highlight,.15*smoothstep(.54,1.,slope)*(.5+.5*vBush));
      col=mix(col,vec3(.084,.044,.031),vBark);
    #else
      col=mix(fieldColour,leaves,trees*smoothstep(.15,.88,vBush)*.88);
      col*=.58+.55*slope;
      col=mix(col,highlight,.14*slope);
      // Continue the main footpath to the next rise, under the detailed
      // tiles. Its centre has the same phase on every north/south seam.
      float x=mod(vPoint.x+29.,58.)-29.;
      float road=abs(x+.48+.21*sin(vPoint.z*.52359878));
      float worn=(1.-smoothstep(.52,.96,road))*(1.-smoothstep(25.,42.,r));
      col=mix(col,highlight*.76,.56*worn*(1.-ridge));
      col*=1.-.59*smoothstep(.0,.9,shadeAtRoot);
    #endif
    // Blue scatter on distant slopes, with the measured light at their
    // feet. Retain the existing two surveyed crests where available.
    vec3 air=mix(mist,vec3(.36,.48,.68),.13+.46*smoothstep(22.,74.,r));
    float haze=mix(.072,.95,smoothstep(23.,83.,r));
    col=mix(col,air,haze);
    float elevation=(vPoint.y-viewHeight)/max(r,1.);
    float alpha=1.-smoothstep(77.,90.,r);
    #ifdef WOODS
      alpha*=vDistant;
    #endif
    // A measured skyline only cuts into the invented backdrop. The
    // hills carrying real structures need an opaque footing.
    alpha*=1.-ridge*(1.-occupied)*smoothstep(-.027,.035,elevation);
    if(alpha<=.001)discard;
    gl_FragColor=vec4(col,alpha);
    #include <colorspace_fragment>
  }`;

function material(uniforms,woods){
  return new THREE.ShaderMaterial({
    uniforms,vertexShader,fragmentShader,defines:woods?{WOODS:1}:{},
    blending:THREE.CustomBlending,blendSrcAlpha:THREE.OneFactor,toneMapped:false
  });
}

export class Valley {
  constructor(trail){
    const {zero,photo,scene}=trail;
    this.zero=zero;
    this.phase=(photo.info.landscape.seed%65537)*Math.PI*2/65537;
    const u=this.uniforms={focus:{value:new THREE.Vector2()},sunDirection:{value:new V()},
      fieldColour:{value:new C()},leaves:{value:new C()},highlight:{value:new C()},
      viewHeight:{value:0},mist:{value:scene.fog.color},ridge:{value:0},trees:{value:0}};
    this.canopy=new Canopy(scene,zero,u,step);
    const grid=new THREE.BufferGeometry(),index=[];
    for(let j=0;j<n-1;j++)for(let i=0;i<n-1;i++){
      const k=j*n+i;
      index.push(k,k+n,k+1,k+1,k+n,k+n+1);
    }
    grid.setIndex(index);
    this.buffer=new THREE.InterleavedBuffer(new Float32Array(n*n*5),5).setUsage(THREE.DynamicDrawUsage);
    grid.setAttribute('position',new THREE.InterleavedBufferAttribute(this.buffer,3,0));
    grid.setAttribute('band',new THREE.InterleavedBufferAttribute(this.buffer,2,3));
    grid.setAttribute('fitted',new THREE.BufferAttribute(new Float32Array(n*n*4),4)
      .setUsage(THREE.DynamicDrawUsage));
    grid.setAttribute('canopy',new THREE.BufferAttribute(new Uint8Array(n*n),1,true)
      .setUsage(THREE.DynamicDrawUsage));
    this.land=new THREE.Mesh(grid,material(u,false));
    this.land.name='Valley slopes';this.land.renderOrder=-65;
    const forest=treeShape();
    this.clusters=new THREE.InstancedInterleavedBuffer(new Float32Array((half+1)**2*6),6);
    this.clusters.setUsage(THREE.DynamicDrawUsage);
    forest.setAttribute('cluster',new THREE.InterleavedBufferAttribute(this.clusters,4,0));
    forest.setAttribute('shade',new THREE.InterleavedBufferAttribute(this.clusters,2,4));
    forest.setAttribute('fitted',new THREE.InstancedBufferAttribute(new Float32Array(this.clusters.count*4),4)
      .setUsage(THREE.DynamicDrawUsage));
    this.roots=new Uint16Array(this.clusters.count);
    this.woods=new THREE.Mesh(forest,material(u,true));
    this.woods.name='Valley canopy';this.woods.renderOrder=-64;
    for(const m of [this.land,this.woods]){
      m.position.copy(zero);m.frustumCulled=false;scene.add(m);
    }
    this.aux=new C();
    this.land.onBeforeRender=this.woods.onBeforeRender=(_r,_s,camera)=>{
      u.viewHeight.value=camera.matrixWorld.elements[13]-this.zero.y;
    };
  }

  move(x,z){
    this.uniforms.focus.value.set(x,z);
    const cx=Math.round(x/(step*shift))*shift,cz=Math.round(z/(step*shift))*shift;
    const moved=this.cx!==cx || this.cz!==cz;
    if(!moved && !this.canopy.dirty)return;
    if(moved)this.shift(cx,cz);
    const land=this.land.geometry.attributes.fitted,woods=this.woods.geometry.attributes.fitted;
    this.canopy.fit(land,n,cx,cz);
    // The last detailed slope and the first distant trees overlap for
    // several metres. Both must sample exactly the same moving vertex.
    for(let i=0;i<this.woods.geometry.instanceCount;i++)woods.copyAt(i,land,this.roots[i]);
    woods.needsUpdate=true;
  }

  shift(cx,cz){
    const data=this.buffer.array,trees=this.clusters.array;
    refresh(data,cx-(this.cx??cx+n),cz-(this.cz??cz+n),cx,cz,this.phase);
    this.buffer.needsUpdate=true;
    this.cx=cx;this.cz=cz;
    const canopy=this.land.geometry.attributes.canopy;
    canopy.array.fill(0);
    let k=0;
    for(let j=0;j<n-1;j+=2)for(let i=0;i<n-1;i+=2){
      // Choose one actual ground vertex in each 4 m square, so even a
      // sloping or partially simplified hillside still supports its tree.
      const t=sin(6.121*(i+cx)+2.238*(j+cz)+this.phase);
      const a=5*((j+(t>0))*n+i+(abs(t)>.71)),m=data[a+4];
      const x=data[a],z=data[a+2];
      if(m<.52 || abs(x-Math.round(x/(2*saddle))*2*saddle)<2)continue;
      this.roots[k/6]=a/5;
      trees[k++]=x;
      trees[k++]=data[a+1];
      trees[k++]=z;
      trees[k++]=1.2+.55*t+.81*m;
      trees[k++]=data[a+3];trees[k++]=m;
      canopy.array[a/5]=Math.min(255,120+135*m);
    }
    canopy.needsUpdate=true;
    this.woods.geometry.instanceCount=k/6;
    this.clusters.needsUpdate=true;
  }

  update(trail,p,a,b,t,c,d,side,dt=0){
    this.move(p.x-this.zero.x,p.z-this.zero.z);
    this.canopy.light(trail,dt);
    const u=this.uniforms,l=palette(a),r=palette(b),m=palette(c),q=palette(d);
    const blend=(target,name)=>target.value.lerpColors(l[name],r[name],t)
      .lerp(this.aux.lerpColors(m[name],q[name],t),side);
    blend(u.fieldColour,'ground');blend(u.leaves,'wood');blend(u.highlight,'cap');
    u.ridge.value=lerp(lerp(l.ridge,r.ridge,t),lerp(m.ridge,q.ridge,t),side);
    u.trees.value=lerp(lerp(l.trees,r.trees,t),lerp(m.trees,q.trees,t),side);
    this.woods.visible=u.trees.value>.0001;
    u.sunDirection.value.copy(trail.sun.position).sub(p).normalize();
  }

  dispose(){
    this.canopy.dispose();
    for(const m of [this.land,this.woods]){
      m.removeFromParent();m.geometry.dispose();m.material.dispose();
    }
  }
}
