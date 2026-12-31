// One scene, one depth buffer, independent video-derived terrain patches.
// Crossing a patch boundary only changes which neighbours are kept alive.
import * as THREE from 'three';
import { laneOrbit,fitLane } from './yardview.js';
import { advanceGates } from './yardgate.js';
import { traverseX } from './ridgeway.js';
import { extension } from './extension.js';
import {deckView,bridgeDeck} from './causeway.js';
import { skyCoverage } from './sky-image.js';
import {prepareDraw,prepareActorDraw} from './prepare-draw.js';
import {prepareSkies} from './sky-texture.js';
import {ActorStream} from './actor-stream.js';
import { Preparation } from './preparation.js';
import { Terrain, LENGTH, HALF, LIMIT, SPAN, foothills, saddleSkirt, joinGround } from './terrain.js';
import { walkerShape as capsule, entryOffset } from './pathcheck.js';
import { contactRig } from './footing.js';
import { SoleLight } from './solelight.js';
import { SnowTracks } from './snowtracks.js';
import { placeName } from './waypost.js';
import { Companion } from './companion.js';
import {headBalance} from './headbalance.js';
import { companionView, companionPitch, FaceFraming, firstPersonSight } from './companionview.js';
import { Hero } from './studio.js';
import { plainEyes } from './eyes.js';
import { plainLegs } from './legfield.js';
import { LakeView } from './lakeview.js';
import { softenHorizon } from './horizon.js';
import { lightScene } from './daylight.js';
import { mountains } from './ridgeline.js';
import { Valley } from './valley.js';

const V=THREE.Vector3, clamp=THREE.MathUtils.clamp, up=new V(0,1,0);

function skyDome() {
  const material=new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,depthTest:false,
    uniforms:{sideA:{value:null},sideB:{value:null},crossing:{value:0},
      airC:{value:new THREE.Vector4()},airD:{value:new THREE.Vector4()},
      lowC:{value:new THREE.Color()},lowD:{value:new THREE.Color()},
      sideYard:{value:new THREE.Vector2()},sideRidge:{value:new THREE.Vector2()},
      airA:{value:new THREE.Vector4()},airB:{value:new THREE.Vector4()},
      lowA:{value:new THREE.Color()},lowB:{value:new THREE.Color()},a:{value:null},b:{value:null},blend:{value:0},yard:{value:new THREE.Vector2()},ridge:{value:new THREE.Vector2()}},
    vertexShader:`varying vec3 ray;
      void main(){ ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`varying vec3 ray; uniform sampler2D a,b; uniform float blend;
      uniform sampler2D sideA,sideB; uniform float crossing;
      uniform vec2 sideYard,sideRidge; uniform vec4 airC,airD; uniform vec3 lowC,lowD;
      uniform vec2 yard,ridge; uniform vec4 airA,airB; uniform vec3 lowA,lowB,valleySun;
      // A nearby fence in a synthesized backyard can reach well above
      // the centre of the panorama. Keep the upper sky and distant canopy
      // above the mesh horizon, fading into daylight above the treetops.
      vec3 backdrop(sampler2D sky,vec2 p,float garden,float peaks,vec3 d,vec4 light,vec3 low){
        p.y=mix(p.y,.577+.73*(p.y-.5),garden);
        // With physical ridges keep only the upper sky. A painted mountain
        // underneath would otherwise show a second, immobile silhouette.
        p.y=mix(p.y,.657+.686*(p.y-.5),peaks);
        // Map the retained upper rows back to their original latitudes.
        p.y=1.-(1.-p.y)/${skyCoverage};
        vec2 dx=dFdx(p),dy=dFdy(p);
        dx.x-=round(dx.x);dy.x-=round(dy.x);
        vec3 col=textureGrad(sky,p,dx,dy).rgb;
        float seam=1.-smoothstep(.0,.032,min(p.x,1.-p.x));
        if(seam>0.){
          vec2 q=vec2(1.-p.x,p.y);
          col=mix(col,textureGrad(sky,q,dx,dy).rgb,.5*seam);
        }
        vec3 air=mix(vec3(.98,.78,.54),vec3(.22,.49,.79),smoothstep(-.07,.8,d.y));
        float haze=.25+.68*smoothstep(.23,.65,d.y);
        col=mix(col,air,garden*haze);
        vec3 normalSky=mix(vec3(.716,.687,.584),col,smoothstep(-.07,.12+.085*garden,d.y)*.96);
        if(light.w==0.)return normalSky;
        if(light.w>1.5){
          // Above the crest, keep the clouds of the recorded sky while
          // preserving the colour measured in its clear upper strip.
          vec3 polar=mix(low,light.rgb,smoothstep(.10,.285,d.y));
          float cloud=smoothstep(.53,.79,dot(col,vec3(.2126,.7152,.0722)));
          return mix(polar,col,(.19+.44*cloud)*smoothstep(.13,.31,d.y));
        }
        vec3 band=mix(low,light.rgb,smoothstep(.074,.274,d.y));
        band=mix(band,vec3(.24,.401,.65),.61*smoothstep(.24,.92,d.y));
        // A tree painted into a panorama would now hover over the 3D
        // woodland. Keep bright clouds and light the open sky toward
        // the same inferred source that illuminates the nearby boards.
        float clouds=smoothstep(.29,.67,dot(col,vec3(.2126,.7152,.0722)));
        float warm=pow(max(0.,dot(d,valleySun)),5.)*(1.-smoothstep(.18,.7,d.y));
        band+=warm*vec3(.185,.067,.012);
        // A painted tree behind a fading mountain would show through
        // the rock face. Ease it out while the clear sky still blends.
        float range=mix(mix(ridge.x,ridge.y,blend),mix(sideRidge.x,sideRidge.y,blend),crossing);
        float crowns=1.-smoothstep(.04,.36,range);
        return mix(band,col,smoothstep(.04,.24,d.y)*(.064+.32*clouds)*crowns);
      }
      void main(){
        vec3 d=normalize(ray);
        vec2 p=vec2(.5+atan(d.x,-d.z)/6.2831853,.5+asin(d.y)/3.14159265);
        vec3 col=mix(backdrop(a,p,yard.x,ridge.x,d,airA,lowA),backdrop(b,p,yard.y,ridge.y,d,airB,lowB),blend);
        if(crossing>0.){
          vec3 left=backdrop(sideA,p,sideYard.x,sideRidge.x,d,airC,lowC);
          vec3 right=backdrop(sideB,p,sideYard.y,sideRidge.y,d,airD,lowD);
          col=mix(col,mix(left,right,blend),crossing);
        }
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  });
  const sky=new THREE.Mesh(new THREE.SphereGeometry(130,64,36),material);
  sky.renderOrder=-100; sky.frustumCulled=false;
  return sky;
}

// Reserve only the traveler's visible pixels, after testing the real
// ground, fence and rock depths. A later skinned guide can overlap that
// silhouette but cannot cover it or punch a hole into the surrounding view.
function markTraveler(mesh){
  if(!mesh.isMesh || !mesh.material.depthWrite)return;
  mesh.castShadow=true;
  Object.assign(mesh.material,{transparent:false,stencilWrite:true,stencilRef:1,
    stencilFunc:THREE.AlwaysStencilFunc,stencilZPass:THREE.ReplaceStencilOp});
}

function protectTraveler(mesh){
  mesh.renderOrder=140;
  for(const material of [].concat(mesh.material)){
    if(!material.isMeshStandardMaterial)continue;
    Object.assign(material,{stencilWrite:true,stencilRef:1,stencilFunc:THREE.NotEqualStencilFunc});
  }
}

export function meshPlace(sky) {
  const source=sky.isTexture?null:sky;
  return {source, get sky(){return source?source.texture:sky;},
    depth:28, near:13, mesh:true, dispose(){sky.dispose();}};
}

export class Landscape {
  constructor({photo,walker,renderer,stops,arrive,status}) {
    this.mesh=true; this.photo=photo; this.walker=walker; this.renderer=renderer;
    this.arrive=arrive; this.status=status;
    this.zero=walker.free.center.clone(); this.localEye=this.zero.clone();
    this.h=photo.traveler.height; this.index=0; this.count=0;
    this.preparation=new Preparation();
    this.actors=new ActorStream(SPAN,LENGTH);
    this.cells=new Map(); this.slots=new Map(); this.pending=new Map(); this.retry=new Map();
    this.column=0;this.flank=0;this.lightColumn=0;
    this.columns=new Map([[0,this.slots]]);
    this.scene=new THREE.Scene();this.hills=new Map();this.shelves=new Map();
    this.scene.fog=new THREE.FogExp2(0xdcd8c9,.048);
    this.sky=skyDome();
    this.valley=new Valley(this);
    this.sky.material.uniforms.valleySun=this.valley.uniforms.sunDirection;
    const sun=this.sun=new THREE.DirectionalLight(0xffe2b7,2.32);
    sun.castShadow=true; sun.shadow.mapSize.set(1536,1536);
    Object.assign(sun.shadow.camera,{left:-13,right:13,top:13,bottom:-13,near:1,far:65});
    sun.shadow.bias=-.00024; sun.shadow.normalBias=.019;
    this.fill=new THREE.HemisphereLight();
    this.lake=new LakeView();
    this.horizon={value:this.zero.z,x:this.zero.x,woodland:this.valley.uniforms.trees};
    this.lightPosition=0;
    this.scene.add(this.sky,this.fill,sun,sun.target,photo.traveler.root);
    photo.traveler.root.traverse(markTraveler);
    this.vision={player:{value:new THREE.Vector4()},friend:{value:new THREE.Vector4()}};
    this.soleLight=new SoleLight();
    this.snowTracks=new SnowTracks(this.scene);
    this.base=this.active=this.install(photo);
    // Load adjacent ground and sky immediately, but don't let two large
    // neighbour GLBs compete with the first character on a slow network.
    // Release early if the walker is already heading for the boundary.
    if(photo.info.actor && !photo.hero){
      this.firstActor=new Promise(resolve=>{
        const timeout=setTimeout(()=>this.releaseActors?.(),1700);
        this.releaseActors=()=>{
          clearTimeout(timeout);
          this.releaseActors=null;
          resolve();
        };
      });
    }
    walker.free.trail=this;
    walker.free.wall=null;
    this.reorder(stops);
    const p=this.zero.clone();
    // Leave the original subject in the open half of the screen. The
    // shoulder and spawn must mirror together for left-framed actors.
    const view=renderer.domElement,aspect=view.clientWidth/Math.max(view.clientHeight,1);
    const lateral=THREE.MathUtils.lerp(.21,.86,THREE.MathUtils.smoothstep(aspect,.46,.98));
    const startX=entryOffset(this.active.terrain,-lateral*photo.traveler.shoulder);
    p.x+=startX;
    p.z+=1.46;
    // In portrait the original actor can extend beyond the horizontal
    // frustum. Allow for animation before the skin finishes streaming.
    const actor=photo.info.actor;
    if(aspect<1 && actor?.track?.length){
      const {scale,z:originZ,pitch}=this.active.terrain.actorFrame, [x,y,z]=actor.track[0];
      const reach=Math.abs(x*scale-.48*photo.traveler.shoulder-startX)+1.08*actor.scale*scale;
      const distance=1.46+2.24*this.h-(originZ+(z*Math.cos(pitch)-y*Math.sin(pitch))*scale);
      const halfWidth=Math.tan(THREE.MathUtils.degToRad(31))*aspect;
      p.z+=clamp(reach/(.9*halfWidth)-distance,0,4.2);
    }
    p.y=this.heightAt(p.x,p.z);
    this.walker.place(p);
  }

  style(terrain){
    this.soleLight.install(terrain.surface.material);
    if(terrain.crossing)this.soleLight.install(terrain.deckMaterial);
    softenHorizon(terrain.group,this.horizon,['garden','meadow'].includes(terrain.biome),null,terrain.surface);
  }

  async ready(data,fps,signal){
    const terrain=await this.preparation.run(Terrain.prepare(data,this.vision,fps),signal);
    try{
      signal.throwIfAborted();
      this.style(terrain);
      await prepareDraw(this,terrain,signal);
      return terrain;
    }catch(error){
      terrain.dispose();
      throw error;
    }
  }

  install({id,r,info,film,hero},terrain){
    if(!terrain){
      terrain=new Terrain(info.landscape,this.vision,info.fps);
      this.style(terrain);
    }
    const cell={id,r,info,film,hero,terrain,ridge:terrain.stagedRidge};
    terrain.stagedRidge=null;
    this.cells.set(id,cell);
    if(hero)this.attach(cell,hero);
    return cell;
  }

  // A missing attribute supplied as a constant still gives the GPU a
  // different vertex layout on first draw. Share read-only zeros within
  // this walk, with independent attribute objects for geometry disposal.
  neutralSkin(count){
    const bytes=count*8;
    if(!this.blankSkin || this.blankSkin.byteLength<bytes)
      this.blankSkin=new ArrayBuffer(Math.ceil(bytes/32768)*32768);
    return this.blankSkin;
  }

  *fitActor(cell,hero) {
    if(!hero.a.shade && hero.a.meshFoot)hero.a={...hero.a,shade:hero.a.meshFoot};
    hero.sight={value:1,range:0,walker:new THREE.Vector4(0,0,0,0)};
    const meshes=[];
    hero.o.traverse(m=>{if(m.isMesh)meshes.push(m);});
    const skin=meshes.length===1 ? meshes[0] : null;
    const shared=skin?.isSkinnedMesh && hero.a.mesh && hero.a.splats &&
      skin.material?.isMeshStandardMaterial && !skin.material.map && skin.material.vertexColors &&
      skin.geometry.attributes.position.count<=150000;
    if(shared && !skin.geometry.attributes.eyePatch)
      plainEyes(skin,this.neutralSkin(skin.geometry.attributes.position.count));
    softenHorizon(hero.o,this.horizon,['garden','meadow'].includes(cell.terrain.biome),hero.sight);
    const {scale}=cell.terrain.actorFrame;
    hero.o.scale.setScalar(scale);
    hero.size*=scale;
    if(hero.a.shade)hero.guide=new Companion(this,hero.size);
    hero.contacts=[];
    for(const m of meshes){
      m.castShadow=true; m.receiveShadow=true;
      protectTraveler(m);
      if(!m.isSkinnedMesh || !hero.a.shade)continue;
      const positions=m.geometry.getAttribute('position');
      m.geometry.computeBoundingBox();
      hero.feet ??= yield* contactRig(m,hero.a.scale*scale);
      yield 'contact-points';
      const box=m.geometry.boundingBox, bound=THREE.MathUtils.lerp(box.min.y,box.max.y,.21);
      const ids=[];
      for(let j=0;j<positions.count;j++)if(positions.getY(j)<bound)ids.push(j);
      const step=Math.max(1,Math.ceil(ids.length/640));
      const edge=THREE.MathUtils.lerp(box.min.y,box.max.y,.1);
      // The regular contact pass already covers every step-th vertex.
      const underside=ids.filter((i,j)=>j%step!==0 && positions.getY(i)<edge);
      hero.contacts.push({m,indices:ids.filter((_,i)=>i%step===0),underside});
    }
    if(shared && !skin.customDepthMaterial && !skin.geometry.attributes.legWeights)
      plainLegs(skin,this.neutralSkin(skin.geometry.attributes.position.count));
    yield 'head-clearance';
    if(hero.feet && hero.eyes)hero.feet.balance=headBalance(hero.feet.mesh,hero.eyes);
    const {guide,feet}=hero;
    if(guide && feet && (feet.field || cell.terrain.rearLane)){
      guide.fitTurn(feet,hero.a.scale*scale);
      let reach=0;
      if(feet.field && hero.eyes?.anchors){
        feet.fitHeading(hero);
        const p=feet.mesh.geometry.attributes.position;
        reach=Math.max(...hero.eyes.anchors.map(i=>Math.hypot(p.getX(i),p.getZ(i))))*hero.a.scale*scale;
      }else if(cell.terrain.rearLane){
        feet.fitTail(hero);
        if(feet.heading!=null)reach=guide.sweep?.radius??0;
      }
      // Reserve room for the hood when a long muzzle or a raised tail
      // can sweep past the body during a quick change of direction.
      if(reach>guide.body.radius){
        const hood=this.photo.traveler.hood.scale.x*this.photo.traveler.root.scale.x;
        guide.headRoom=Math.max(0,(guide.sweep?.radius??reach)+hood-guide.clearance);
      }
    }
  }

  async prepareHero(cell,actor,signal){
    // Keep the actor detached until both joints and contacts are ready.
    // On entry, prioritize the visible rig over distant ground work.
    const {info,r}=cell,urgent=cell===this.base;
    try{
      const steps=Hero.prepare(actor,info.actor,info,this.zero,r);
      const hero=await this.preparation.run(steps,signal,urgent);
      await this.preparation.run(this.fitActor(cell,hero),signal,urgent);
      await prepareActorDraw(this,hero,signal);
      signal.throwIfAborted();
      return hero;
    }catch(error){
      actor.dispose?.();
      throw error;
    }
  }

  attach(cell,hero,fitted=false) {
    // A direct join can still supply a fully constructed, unfitted actor.
    if(!fitted){
      const steps=this.fitActor(cell,hero);
      while(!steps.next().done){}
    }
    if(cell===this.base)this.releaseActors?.();
    cell.hero=hero;
    this.scene.add(hero.o);
    this.anchor(cell,cell.slot ?? this.index,cell.column ?? this.column);
    cell.terrain.syncProps(hero);
  }

  anchor(cell,slot,column) {
    const hero=cell.hero;
    cell.slot=slot;cell.column=column;
    if(!hero)return;
    const origin=this.zero.clone();
    const {scale:k,z:originZ,pitch}=cell.terrain.actorFrame;
    origin.x+=column*SPAN;
    origin.z+=originZ-LENGTH*slot;
    const a=hero.a;
    const foot=a.shade ? -a.shade.at[1]*a.scale*k : hero.size*.48;
    hero.eye.copy(origin); hero.eye.y+=1.3;
    const basis=cell.info.landscape.floorFrame?.basis;
    const level=basis && new THREE.Matrix3().set(...basis.flat());
    const axis=new V(1,0,0);
    const path=a.track.map(([x,y,z])=>{
      const q=new V(x,-y,-z);
      if(level)q.applyMatrix3(level);
      if(pitch)q.applyAxisAngle(axis,-pitch);
      return q.multiplyScalar(k);
    });
    hero.path=path.map(q=>new V(origin.x+q.x,origin.y+foot+path[0].y-q.y,origin.z-q.z));
    if(!hero.follow && !hero.returning){hero.pos.copy(hero.path[0]);hero.o.position.copy(hero.pos);}
    hero.foot=foot;
  }

  get companion(){
    for(const c of this.cells.values())if(c.hero?.follow)return c.hero;
    return null;
  }

  // Rows run north along the original route. Moving across a saddle
  // skips a different number of clips. Either order around a corner
  // therefore reaches exactly the same patch in world coordinates.
  get connected(){return this.explore || this.stops.length>1;}

  stop(i,column=this.column) {
    const n=this.stops.length;
    if(this.explore ? column!==0 || i!==0 : n>1 && Math.abs(column)>1)
      return extension(this.base,i,column);
    return this.stops[((i+column*this.stride+this.offset)%n+n)%n];
  }

  reorder(stops) {
    // Keep the walk stable when another job completes during a hike.
    if(this.explore || this.active.info.landscape.generated)return;
    const home=stops.find(s=>s.id===this.base.id);
    if(!this.stops && home && (new URLSearchParams(location.search).get('explore')==='1' ||
      stops.length===1 && (!home.route || home.routeSize===1))){
      this.explore=true;
      stops=[home];
    }
    if(!stops.some(s=>s.id===this.active.id))stops=[{id:this.active.id}];
    if(this.stops?.map(x=>x.id).join()===stops.map(x=>x.id).join())return;
    this.dropPreview();
    this.stops=stops;
    this.stride=Math.max(1,Math.floor(stops.length/2));
    this.offset=stops.findIndex(x=>x.id===this.active.id)-this.index-this.column*this.stride;
    if(stops.length<2)this.flank=0;
    this.sync();
  }

  // One extra sky and survey, with no scene nodes, geometry or actor
  // until the walker crosses. An early turn can discard the whole request.
  dropPreview(){
    const next=this.preview;
    if(!next)return;
    this.preview=null;
    next.controller.abort();
    next.ready.then(data=>data?.sky?.dispose());
  }

  previewStop(stop,side,across=0){
    const id=stop.id;
    if(stop.generated || this.cells.has(id)||this.pending.has(id))return;
    const controller=new AbortController();
    // A failed preview must not poison the normal load or its retry clock.
    const ready=stop.prepare(controller.signal,'mesh').catch(()=>null);
    this.preview={id,side,across,controller,ready};
  }

  lookAhead(localZ,vz){
    if(this.closed || this.stops.length<4 || navigator.connection?.saveData){
      if(this.preview)this.dropPreview();
      return;
    }
    const {vx,seconds}=this.actors,side=localZ<0?1:-1;
    const dx=this.walker.pos.x-this.zero.x-this.column*SPAN;
    const across=Math.sign(dx);
    const along=Math.abs(localZ)>=5.5 && side*vz<=-.4 && this.slots.has(this.index+side);
    if(this.preview?.across){
      if(along || this.preview.across!==across || Math.abs(dx)<1.1 || this.flank)this.dropPreview();
    }else if(this.preview && (this.preview.side!==side || Math.abs(localZ)<3))this.dropPreview();
    if(this.preview)return;
    if(along){
      this.previewStop(this.stop(this.index+2*side),side);
      return;
    }
    // On a slow connection give the approaching pass a head start over
    // the other row's panorama. Keep the old six-patch mounting boundary.
    if(seconds<3 || this.flank || Math.abs(dx)<1.85 || across*vx<2.5)return;
    const atPass=localZ+this.actors.vz*(SPAN/2-Math.abs(dx))/Math.abs(vx);
    if(Math.abs(atPass)<HALF)this.previewStop(this.stop(this.index,this.column+across),0,across);
  }

  async load(stop) {
    const id=stop.id;
    if(this.pending.has(id)||this.cells.has(id)||this.closed||performance.now()<(this.retry.get(id)||0))return;
    const saved=this.preview?.id===id?this.preview:null;
    if(saved)this.preview=null;
    const controller=saved?.controller??new AbortController(),signal=controller.signal;
    this.pending.set(id,controller);
    let sky;
    try{
      if(stop.generated){
        const data=stop.create(),d=data.info.landscape;
        const terrain=await this.ready(d,12,signal);
        if(signal.aborted){terrain.dispose();return;}
        // Borrow the persistent entry texture. The base owns its lifetime.
        this.install({...data,r:{...this.base.r,dispose(){}}},terrain);
        this.retry.delete(id);this.sync();
        return;
      }
      let data=saved && await saved.ready;
      if(!data){
        signal.throwIfAborted();
        data=await stop.prepare(signal,'mesh');
      }
      sky=data.sky; signal.throwIfAborted();
      const r=meshPlace(sky);
      const {info}=data;
      const ground=this.ready(info.landscape,info.fps,signal);
      const flight=this.actors.approach(this,data,signal,ground);
      const terrain=await ground;
      if(signal.aborted){terrain.dispose();return;}
      const cell=this.install({...data,r},terrain); sky=null;
      this.retry.delete(id); this.sync();
      if(this.releaseActors){
        await this.firstActor;
        if(signal.aborted || this.cells.get(id)!==cell)return;
      }
      const actor=await (flight ?? this.actors.receive(this,data,signal));
      if(signal.aborted || this.cells.get(id)!==cell){actor?.dispose?.();return;}
      if(actor){
        const hero=await this.prepareHero(cell,actor,signal);
        if(signal.aborted || this.cells.get(id)!==cell){hero.dispose();return;}
        this.attach(cell,hero,true);
        if(this.active===cell)this.photo.hero=cell.hero;
      }
    }catch(e){
      if(!signal.aborted){this.retry.set(id,performance.now()+2800);console.warn('landscape',id,e);}
    }finally{
      // A failed terrain build owns an unfinished transfer too.
      if(sky){controller.abort();sky.dispose();}
      if(this.pending.get(id)===controller)this.pending.delete(id);
    }
  }

  *allSlots(){
    for(const rows of this.columns.values())yield* rows.values();
  }

  slotAt(x,z){
    const column=Math.round((x-this.zero.x)/SPAN),row=Math.round((this.zero.z-z)/LENGTH);
    return this.columns.get(column)?.get(row);
  }

  // A second strip is needed only while climbing. Its inner edge is
  // already outside the fog cutoff when it is attached or retired.
  flankAt(x){
    if(!this.connected)return 0;
    const d=x-this.zero.x-this.column*SPAN;
    if(Math.abs(d)>4.25)return Math.sign(d);
    return Math.abs(d)>2.6 && Math.sign(d)===this.flank ? this.flank:0;
  }

  sync(){
    const multiple=this.connected;
    const needed=[this.index],columns=[this.column];
    if(multiple)needed.push(this.index+1,this.index-1);
    if(this.flank)columns.push(this.column+this.flank);
    const ids=new Set();
    for(const col of columns)for(const row of needed)ids.add(this.stop(row,col).id);
    for(const [id,controller] of this.pending)if(!ids.has(id)){
      controller.abort();
      this.pending.delete(id);
    }
    for(const [col,rows] of this.columns){
      for(const [row,slot] of rows){
        if(columns.includes(col) && needed.includes(row) && slot.cell.id===this.stop(row,col).id)continue;
        this.removeRidge(slot);slot.group.removeFromParent();rows.delete(row);
      }
      if(!columns.includes(col))this.columns.delete(col);
    }
    for(const [id,c] of this.cells)if(!ids.has(id)&&c!==this.base && !c.hero?.follow && !c.hero?.returning){
      this.clearCell(c);this.cells.delete(id);
    }
    for(const c of this.cells.values()){
      c.terrain.connectSides(multiple);
      if(c.hero)c.hero.o.visible=ids.has(c.id)||!!(c.hero.follow||c.hero.returning);
    }
    // A two-place route may contain the same survey three times in a
    // six-patch window. Only duplicate transforms, never the BVH or GLB.
    for(const col of columns){
      if(!this.columns.has(col))this.columns.set(col,new Map());
      const rows=this.columns.get(col);
      for(const row of needed){
        if(rows.has(row))continue;
        const stop=this.stop(row,col),cell=this.cells.get(stop.id);
        if(!cell){this.load(stop);continue;}
        let group=cell.terrain.group;
        if(group.parent){
          const copies=cell.copies??=[];
          group=copies.find(g=>!g.parent);
          if(!group){
            group=cell.terrain.group.clone();
            copies.push(group);
            cell.twin??=group;
          }
        }
        group.position.copy(this.zero);
        group.position.x+=col*SPAN;group.position.z-=row*LENGTH;
        this.scene.add(group);
        const slot={cell,group,row,col};
        if(cell.info.landscape.ridge?.angles?.length>=2){
          const range=cell.ridge??=mountains(cell.info.landscape);
          slot.ridge=range;
          if(range.parent){
            slot.ridge=range.clone();
            slot.ridge.material=range.material.clone();
          }
          // Parity supplies a stable order for all four corner patches.
          slot.ridge.renderOrder=-80-(row&1)-2*(col&1);
          slot.ridge.position.copy(group.position);
          this.scene.add(slot.ridge);
        }
        rows.set(row,slot);
      }
      for(const [row,{cell}] of rows){
        const title=side=>{
          if(!multiple)return null;
          const stop=this.stop(row,col+side),neighbor=this.cells.get(stop.id);
          return neighbor?placeName(neighbor.info):stop.title?.replace(/^산책길 \d+ · /,'');
        };
        cell.terrain.labelPass?.(placeName(cell.info),title(-1),title(1));
        const next=rows.get(row+1);
        if(next)joinGround(cell.terrain,next.cell.terrain);
      }
    }
    this.slots=this.columns.get(this.column);
    this.valley.canopy.sync(this,SPAN,LENGTH);
    for(const [slot,mesh] of this.shelves){
      const rows=this.columns.get(slot.col);
      if(rows?.get(slot.row)===slot && this.columns.has(slot.col+mesh.userData.side) &&
        !this.columns.get(slot.col+mesh.userData.side).has(slot.row))continue;
      mesh.removeFromParent();mesh.geometry.dispose();this.shelves.delete(slot);
    }
    if(this.flank)for(const slot of this.allSlots()){
      const side=slot.col===this.column?this.flank:-this.flank;
      if(this.columns.get(slot.col+side)?.has(slot.row) || this.shelves.has(slot))continue;
      const mesh=saddleSkirt(slot.cell.terrain,side);
      mesh.userData.side=side;mesh.position.copy(slot.group.position);
      this.scene.add(mesh);this.shelves.set(slot,mesh);
    }
    for(const side of [-1,1]){
      const prev=this.hills.get(side), missing=!this.slots.has(this.index+side);
      if(prev && (!missing || prev.cell!==this.active || prev.column!==this.column)){
        prev.mesh.removeFromParent();prev.mesh.geometry.dispose();this.hills.delete(side);
      }
      if(missing && !this.hills.has(side)){
        this.active.terrain.openEnd(side);
        const mesh=foothills(this.active.terrain,side);
        mesh.position.copy(this.slots.get(this.index).group.position);
        this.hills.set(side,{mesh,cell:this.active,column:this.column});
        this.scene.add(mesh);
      }
    }
  }

  removeRidge({ridge,cell}){
    if(!ridge)return;
    ridge.removeFromParent();
    if(ridge!==cell.ridge)ridge.material.dispose();
  }

  remaining(direction=1){
    return HALF+direction*(this.walker.pos.z-this.zero.z+LENGTH*this.index);
  }

  heightAt(x,z,reference) {
    const slot=this.slotAt(x,z);
    if(!slot)return this.zero.y;
    const o=slot.group.position;
    const g=slot.cell.terrain;
    return o.y+(reference!=null && g.crossing ? g.support(x-o.x,z-o.z,reference-o.y,.29) : g.at(x-o.x,z-o.z));
  }

  actorHeight(hero,x,z){
    const ref=hero.guide?.floor;
    // Legs at opposite ends of a long body can span more than one
    // step. On a confirmed upper crossing use the full deck surface.
    return this.heightAt(x,z,hero.guide?.route ? Infinity : ref);
  }

  move(dt,vx,vz) {
    advanceGates(this,dt);
    const p=this.walker.pos;
    const startX=p.x,startZ=p.z;
    const n=Math.max(1,Math.ceil(Math.hypot(vx,vz)*dt/.079));
    let waiting=false;
    for(let j=0;j<n;j++){
      const here=this.slots.get(this.index),base=here.group.position;
      const local=p.clone().sub(base);
      local.x+=vx*dt/n;local.z+=vz*dt/n;
      const dx=Math.sign(local.x),dz=-Math.sign(local.z);
      const col=this.column+dx,row=this.index+dz;
      const many=this.connected;
      if(!many)local.x=clamp(local.x,-LIMIT,LIMIT);
      const nearX=many && Math.abs(local.x)>SPAN/2-1.5;
      const nearZ=Math.abs(local.z)>HALF-1.5;
      const across=this.columns.get(col);
      if(nearZ && !this.slots.has(row)){
        if(many){this.load(this.stop(row));waiting=true;}
        local.z=-dz*(HALF-1.5);
      }
      if(nearX && (!across?.has(this.index) || nearZ && !across.has(row))){
        // Hold before an unready corner, but never move a player who
        // reached this edge earlier back to the margin.
        const missing=across?.has(this.index)?row:this.index;
        this.load(this.stop(missing,col));waiting=true;
        local.x=dx*Math.max(SPAN/2-1.5,Math.abs(p.x-base.x));
        if(nearZ && missing===row)local.z=-dz*Math.max(HALF-1.5,Math.abs(p.z-base.z));
      }
      const ground=here.cell.terrain;
      const from=p.y-base.y;
      local.y=ground.support(local.x,local.z,from);
      const intendedX=local.x,intendedZ=local.z;
      ground.walk(local,capsule,dt/n,here.cell.twin);
      // A sideways correction on a slope changes the support under the
      // capsule. Reseat before checking the trunk again. Only the first
      // pass should nudge a seat or advance a loose object.
      if(local.x!==intendedX || local.z!==intendedZ){
        for(let pass=0;pass<3;pass++){
          const y=ground.support(local.x,local.z,from);
          if(Math.abs(y-local.y)<.00001)break;
          local.y=y;
          if(!ground.resolveWalker(local,capsule))break;
        }
      }
      if(ground.crossing){
        const level=ground.support(local.x,local.z,from);
        if(level<from-.135)continue;
        local.y=level;
      }
      p.copy(local).add(base);
      const destination=this.slotAt(p.x,p.z);
      if(!destination){
        p.x=base.x+clamp(local.x,-SPAN/2+.001,SPAN/2-.001);
        p.z=base.z+clamp(local.z,-HALF+.001,HALF-.001);
      }
      p.y=this.heightAt(p.x,p.z,p.y);
      if(destination && destination!==here){
        this.index=destination.row;this.column=destination.col;
        this.active=destination.cell;this.count++;
        this.walker.free.center.copy(destination.group.position);
        this.flank=this.flankAt(p.x);
        // Let load() claim a prepared survey or an in-flight request
        // before discarding a preview for a different direction.
        this.sync();this.dropPreview();this.arrive(this.active);
      }
    }
    this.actors.vx=dt>0?(p.x-startX)/dt:0;
    this.actors.vz=dt>0?(p.z-startZ)/dt:0;
    const side=this.flankAt(p.x);
    if(side!==this.flank){this.flank=side;this.sync();}
    this.lookAhead(p.z-this.zero.z+LENGTH*this.index,vz);
    this.walker.vy=0;this.walker.grounded=true;
    if(this.releaseActors && (this.index!==0 || this.column!==0 || Math.abs(p.x-this.zero.x)>4.25 || Math.abs(p.z-this.zero.z)>5))this.releaseActors();
    if(this.waiting!==waiting){this.status(waiting?'wait':null);this.waiting=waiting;}
    return true;
  }

  // Try to keep the player in view when the usual shoulder is against a
  // rock. Validate the interpolated path too, including uneven ground.
  boomLimit(pos,boom,eye) {
    const lane=this.wallSight;
    // The far face carries diagonal braces. The chest ray alone can
    // miss a cap just in front of the hood on a very tight turn.
    if(lane?.inside && lane.gap<1.16 && this.laneRadius<1.47){
      const room=lane.gap-(lane.z<0 ? .286 : .159);
      const travel=-Math.sign(lane.z)*boom.z;
      if(travel>Math.max(.062,room))return Math.max(.035,room/travel);
    }
    const start=pos.clone();start.y+=1.02;
    const end=pos.clone().add(boom);end.y+=eye;
    const len=start.distanceTo(end);
    let k=1;
    for(const {cell,group} of this.allSlots()){
      if(Math.abs(start.z-group.position.z)>HALF+len || Math.abs(start.x-group.position.x)>SPAN/2+len)continue;
      const a=start.clone().sub(group.position), b=end.clone().sub(group.position);
      const hit=cell.terrain.collision.blocked(a,b);
      if(hit)k=Math.min(k,Math.max(.035,(hit.distance-.2)/len));
      // A rock can pass below the chest ray and still hide both legs
      // during a fast turn. Include that segment in every candidate fit.
      a.y-=.56;
      const low=cell.terrain.collision.blocked(a,b);
      if(low)k=Math.min(k,Math.max(.035,(low.distance-.2)/a.distanceTo(b)));
      if(cell.terrain.crossing){
        a.y-=.36;
        const boot=cell.terrain.collision.blocked(a,b);
        if(boot)k=Math.min(k,Math.max(.035,(boot.distance-.1)/a.distanceTo(b)));
      }
    }
    const at=new V();
    for(let i=1;i<=20;i++){
      const t=i/20;at.lerpVectors(start,end,t);
      if(at.y-.19<this.heightAt(at.x,at.z)){k=Math.min(k,(i-1)/20);break;}
    }
    return k;
  }

  // Estimate the vertical angle for the shoulder arm before a post crosses
  // the view. Heights are sampled from colliders when the patch is built.
  // Feather outwards in world space so thin wires cannot toggle the camera.
  clearance(pos,boom,base,travel=0) {
    const length=boom.length(),dx=boom.x/length,dz=boom.z/length;
    const lift=.56*Math.cos(base)/length;
    let pitch=base;
    // A convex slope can hide both shoes while the camera itself and the
    // chest ray remain clear. Keep a line from the ankle to the lens over
    // the actual ground, even when the boom crosses into the next tile.
    for(let i=1;i<=16;i++){
      const t=i/16;
      const terrain=this.heightAt(pos.x+boom.x*t,pos.z+boom.z*t)-pos.y;
      const rise=terrain+.045+.11*t-THREE.MathUtils.lerp(.07,1.02,t);
      if(rise>0)pitch=Math.max(pitch,Math.min(1.1,Math.atan2(rise,length*t)));
    }
    for(const {cell,group} of this.allSlots()){
      const x=pos.x-group.position.x,y=pos.y-group.position.y,z=pos.z-group.position.z;
      if(Math.abs(z)>HALF+length+2 || Math.abs(x)>SPAN/2+length+2)continue;
      const bridge=cell.terrain.crossing;
      if(bridge && (y>cell.terrain.at(x,z)+.015 || Math.abs(z-bridge.z)>bridge.span-.26)){
        const floor=Math.max(cell.terrain.at(x,z),bridgeDeck(bridge,x,z)??-Infinity);
        pitch=Math.max(pitch,deckView(bridge,x,floor,z,dx,dz,length/Math.cos(base)));
      }
      const hut=cell.terrain.building?.mark;
      if(hut){
        // The indoor view uses a cutaway. Outdoors, rise over the nearest
        // eave first, including when the camera is in the adjacent tile.
        const u=hut.x-x,v=hut.z-z;
        const ex=u-clamp(u,-hut.half-.19,hut.half+.19);
        const ez=v-clamp(v,-hut.depth-.26,hut.depth+.26);
        const near=Math.hypot(ex,ez);
        if(near>.01 && near<length+1.4){
          const smooth=THREE.MathUtils.smoothstep;
          const along=dx*u+dz*v;
          const edge=Math.abs(dz*u-dx*v)-Math.abs(dz)*(hut.half+.19)-Math.abs(dx)*(hut.depth+.26);
          const weight=smooth(near,0,.55)*(1-smooth(near,length-.2,length+1.4))*
            smooth(along,-.18,1.24)*(1-smooth(edge,0,1.6));
          const top=hut.y+hut.ridge+.12-y;
          pitch=Math.max(pitch,base+weight*(Math.min(1.37,Math.atan2(top,near))-base));
        }
      }
      // A pair of near posts normally reserves room for a full turn.
      // Reduce that reserve only for a clear line through the actual gate.
      // A sideways swipe still uses the sweep and both mesh ray tests.
      const gate=cell.terrain.gateway;
      let opening=0;
      if(gate && Math.abs(dz)>.8){
        const reach=clamp((gate.z-z)/dz,0,length);
        const margin=gate.half-Math.max(Math.abs(x),Math.abs(x+reach*dx));
        opening=THREE.MathUtils.smoothstep(margin,.17,.6)*
          (1-THREE.MathUtils.smoothstep(Math.abs(dx),.09,.48));
      }
      // At the end of a tall wall, a sideways stride can move the
      // lower ray from open ground straight into the cap. Keep enough
      // elevation for the corner while rounding it, including when
      // the ground on the outside slopes away from the last post.
      const panel=cell.terrain.panelFrame;
      if(panel?.projectU && Math.abs(z-panel.fenceZ)<2.65){
        for(const mark of cell.terrain.landmarks){
          if(mark.kind!=='fence' || !mark.b)continue;
          const u=mark.b.x-x,v=mark.b.z-z;
          const gap=Math.hypot(u,v);
          if(gap>=3.54)continue;
          const high=panel.fenceY+panel.fenceHeight+.18-y-.46;
          const turn=1-THREE.MathUtils.smoothstep(gap,1.38,3.54);
          const angle=Math.atan2(high,Math.max(.24,gap-.99));
          pitch=Math.max(pitch,base+turn*(Math.min(1.37,angle)-base));
        }
      }
      // The new path has been checked for width on the ground. When
      // looking along it, reserve height for an actual crossing trunk,
      // not every nearby tree on the bank. The orbit still tests both
      // sight lines against the mesh before accepting this pitch.
      const lane=z>3.2 && cell.terrain.paths.heights.flank(x).descent;
      const smooth=THREE.MathUtils.smoothstep;
      const aligned=lane?.wide ? (1-smooth(lane.distance(x,z),.55,1.65))*smooth(Math.abs(dx),.71,.947) : 0;
      for(const p of cell.terrain.probes){
        const u=p.x-x,v=p.z-z,along=dx*u+dz*v;
        // A solid run of boards can fill the entire sweep of a half-turn.
        // Start lifting earlier than for an isolated post or a low rock.
        const span=p.overhead?3.52:p.barrier?3.02:2.68;
        if(along< -span-p.r || along>length+p.r+1.2)continue;
        const edge=Math.abs(dz*u-dx*v)-p.r;
        if(edge>span)continue;
        // Leave room for the lower torso above nearby fence tops.
        const top=p.top-y-.32;
        if(top<0)continue;
        // At a grazing angle the projected distance can vanish while a
        // post is still well to one side. Use the radial distance instead.
        const near=Math.max(.13,Math.sqrt(u*u+v*v)-p.r);
        // Clear only the side occupied by the camera at a stop. When
        // sprinting beside a wire, allow for passing its next support
        // before the current turn is complete.
        const reserve=p.outerPier ? smooth(along,-1.46,.25)*(1-smooth(edge,.22,1.68)) :
          p.wire ? 1-.85*(1-travel)*(1-smooth(along,-.42,.06)*(1-smooth(edge,.07,.54))) :
          p.barrier ? 1-opening : !aligned || p.overhead ? 1 :
          1-aligned*Math.max(smooth(edge,.06,.35),smooth(-along,.12,.8));
        const sight=p.wire ? Math.atan2(top+.17+.22*smooth(near,.52,1.49),near*.88) : Math.atan2(top,near);
        const angle=THREE.MathUtils.lerp(base,Math.min(1.37,sight),reserve);
        if(angle<=pitch)continue;
        const falloff=(1-THREE.MathUtils.smoothstep(edge,.072,1.38))*
          (1-THREE.MathUtils.smoothstep(near,length-.18,length+1.1))*
          THREE.MathUtils.smoothstep(along,-1.05,.24);
        // A touch turn can bring a nearby obstacle behind the avatar
        // within two frames. The lower sight ray starts at 0.46 m, not
        // at the shoulder pivot. Solve its limiting angle on the orbit,
        // then ease out the reserve with distance from the actual solid.
        pitch=Math.max(pitch,base+(angle-base)*falloff);
        if(near>=span || angle<=pitch)continue;
        const low=top-.14;
        // tan(limit) + .56/(radius*cos(limit)) = low/near.
        const limit=Math.atan2(low,near)-Math.asin(lift*near/Math.hypot(low,near));
        const keep=1-THREE.MathUtils.smoothstep(near,p.overhead?1.32:p.barrier?1.38:1.08,span);
        pitch=Math.max(pitch,base+(Math.min(1.37,limit)-base)*keep*reserve);
      }
    }
    return pitch;
  }

  // Follow the normal of the closest piece of a bent wire row, including
  // the round end of a post. The opening has no invisible crossbar.
  wireBand(pos){
    const strands=this.active.terrain.collision.lowStrands;
    if(!strands)return;
    const o=this.slots.get(this.index).group.position;
    let nearest=2.75,band;
    for(const {a,b,pad} of strands){
      const x=pos.x-o.x-a.x,z=pos.z-o.z-a.z,u=b.x-a.x,v=b.z-a.z;
      const t=clamp((x*u+z*v)/(u*u+v*v || 1),0,1);
      const dx=u*t-x,dz=v*t-z,d=Math.hypot(dx,dz),gap=d-pad;
      if(gap>=nearest || d<.001)continue;
      nearest=gap;
      // At a run the gap closes by up to .26 m per frame at 15 Hz.
      // Reserve .35 radians per metre to stay within the arm's lift rate.
      const pitch=(1.39-.35*gap)*(1-THREE.MathUtils.smoothstep(gap,1.89,2.75));
      band={gap,d,pad,x:dx/d,z:dz/d,pitch};
    }
    if(band){
      const gate=this.active.terrain.wireOpening;
      const margin=gate && gate.half*Math.abs(gate.u)-Math.abs(pos.x-o.x-gate.x);
      band.open=gate ? THREE.MathUtils.smoothstep(margin,.55,1.05) : 0;
    }
    return band;
  }

  // A fast pointer sweep can cross the entire silhouette of a tall
  // rock before the camera has time to climb. Keep the unspent turn and
  // follow it on the next frame, only while a higher orbit is reachable.
  sweepYaw(pos,yaw,aspect,dt,eye){
    const track=this.cameraTrack;
    this.sweepPitch=0;
    this.galleryTurn=Math.max(0,(this.galleryTurn||0)-dt);
    if(!track){this.pendingYaw=this.sweepWait=0;return yaw;}
    const goal=yaw+(this.pendingYaw||0);
    // Drain any accumulated input at a bounded rate. Never replay several
    // frames of a swipe as a single snap when the rock leaves the view.
    // An eye already offset from the sign sweeps a wider arc.
    // Near low strands a shorter orbit can safely spend more of the
    // input each frame. Account for the sideways reach on the way back.
    const tight=this.wireRadius ? clamp((3.6-this.wireRadius)/1.28,0,1) : 0;
    const reach=this.wireSlide?.length()||0;
    const cap=.62+.29*tight;
    const orbit=reach>.32 ? .225/(reach-.105) : this.postSlide ? .118/Math.abs(this.postSlide) : cap;
    const step=Math.min(orbit,clamp((12+5*tight)*dt,this.inGallery?.015:.14,cap));
    const delta=clamp(goal-track.yaw,-step,step);
    const nextYaw=track.yaw+delta;
    this.pendingYaw=goal-nextYaw;
    const wait=this.sweepWait||0;
    this.sweepWait=0;
    if(this.inGallery && this.arborRadius>1.64 && Math.abs(goal-track.yaw)>.14 && wait<.25){
      this.galleryTurn=.22;
      this.sweepWait=wait+dt;
      const rate=Math.min(.044,dt*1.25);
      const safe=track.yaw+clamp(delta,-rate,rate);
      this.pendingYaw=goal-safe;
      return safe;
    }
    // The ice walls can be higher than the next half-radian of the
    // orbit. Only spend the part of the swipe that the lens can reach
    // on this frame. Leave a finite escape if there is no clear orbit.
    const ice=this.inIcePass && this.active.terrain.iceColumns;
    const pier=this.besidePier;
    // A tall crest may need more than four frames of lift at 15 Hz.
    // Keep the remaining swipe until the shoulder has cleared the rock.
    const o=this.slots.get(this.index).group.position;
    const crest=this.atSign || this.connected && Math.abs(pos.x-o.x)>traverseX-1.6 && Math.abs(pos.z-o.z+2.55)<4;
    const highWall=this.atWire || this.atSign || this.wallSight?.gap<1.16 || ice || pier || this.active.terrain.crossing && !this.inGallery;
    if(Math.abs(delta)<.008 || this.elevation>(highWall?1.45:1.26) || this.cameraEase<.999 ||
       wait>(highWall?.93:crest?.94:.24) || this.seatOffset?.lengthSq()>.001)return nextYaw;
    const arm=this.photo.traveler.boom(aspect,0);
    arm.x*=1-2*this.shoulderMix;
    const length=arm.length(),radius=this.rockRadius??this.arborRadius??this.laneRadius??this.wireRadius??Math.hypot(length,eye-1.02);
    arm.normalize();
    const ray=new V();
    const fits=(turn,pitch)=>{
      ray.copy(arm).applyAxisAngle(up,turn).multiplyScalar(radius*Math.cos(pitch));
      return this.boomLimit(pos,ray,1.02+radius*Math.sin(pitch))===1;
    };
    const next=this.elevation+(tight ? Math.min(.29/radius,3.5*dt) : Math.min(.05,1.53*dt));
    // A high ledge can block both the next pitch and the usual short
    // preview. Test the full available orbit before conceding the turn.
    const high=highWall?1.49:crest?1.35:Math.min(1.35,this.elevation+.55);
    const origin=ice && this.slots.get(this.index).group.position;
    const iceClear=angle=>{
      // Reserve a clear vertical arc for the whole climb. A ray can pass
      // through a notch at waist height yet hit a ledge just above it.
      ray.copy(arm).applyAxisAngle(up,angle);
      const reach=radius*Math.cos(this.elevation);
      for(const mark of ice){
        const x=mark.x+origin.x-pos.x,z=mark.z+origin.z-pos.z;
        const along=x*ray.x+z*ray.z;
        if(along<=0)continue;
        const cross=x*ray.z-z*ray.x;
        const chord=mark.cameraRadius**2-cross*cross;
        if(chord>=0 && along-Math.sqrt(chord)<reach)return false;
      }
      return true;
    };
    // On the crest the shoulder may be sweeping into an arch behind
    // the player while the rock is in front of them. Check the actual
    // vertical arc too, including the gap between the two sight rays.
    const clearArc=angle=>{
      if(!fits(angle,next))return false;
      if(crest){
        for(let pitch=next+.045;pitch<1.25;pitch+=.045){
          if(!fits(angle,pitch))return false;
        }
      }
      return true;
    };
    // Two rays can pass through adjacent gaps while a quick swipe is
    // still on course to hit the next strand. Climb as the arm sweeps
    // across the row and let it turn freely back towards the open side.
    const wire=this.atWire && this.wireBand(pos);
    const into=angle=>{
      ray.copy(arm).applyAxisAngle(up,angle);
      return ray.x*wire.x+ray.z*wire.z;
    };
    const heading=wire && into(track.yaw);
    const count=Math.ceil(Math.abs(delta)/.11);
    for(let i=1;i<=count;i++){
      const angle=track.yaw+delta*i/count;
      const across=wire && into(angle);
      const rising=wire && across>heading && next<wire.pitch*clamp((across+.46)/.99,0,1);
      if(!rising && (!ice || iceClear(angle)) && clearArc(angle))continue;
      // A crossbeam is still in the way on a higher orbit. Let the
      // lens retreat under it before spending the rest of a fast swipe.
      if(this.arborRadius && !pier && radius>1.58){
        this.galleryTurn=.22;
        this.sweepWait=wait+dt;
        const safe=track.yaw+delta*(i-1)/count;
        this.pendingYaw=goal-safe;
        return safe;
      }
      if(!rising && !ice && !crest && !fits(angle,high))continue;
      this.sweepPitch=high;
      this.sweepWait=wait+dt;
      const safe=track.yaw+delta*(i-1)/count;
      this.pendingYaw=goal-safe;
      return safe;
    }
    return nextYaw;
  }

  cameraFraction(pos,boom,eye,dt,yaw,aspect=0) {
    const side=new V(Math.cos(yaw),0,-Math.sin(yaw));
    // A window rotation changes the preferred shoulder by over 60 cm.
    // Ease the actual arm before checking collisions with the new view.
    const aimWidth=side.dot(boom),prior=this.armWidth??aimWidth;
    const limit=Math.min(.09,dt*2.65);
    const shoulder=this.armWidth=prior+clamp(aimWidth-prior,-limit,limit);
    boom.addScaledVector(side,shoulder-aimWidth);
    const hero=this.active.hero;
    let avoid=false;
    if(hero){
      const delta=hero.o.position.clone().sub(pos);
      const along=delta.x*Math.sin(yaw)+delta.z*Math.cos(yaw);
      const cross=delta.dot(side);
      avoid=along>.18 && along<boom.length()+.37 && Math.abs(cross-shoulder*along/boom.length())<.94 &&
        Math.abs(cross+shoulder*along/boom.length())>.94;
    }
    // Bound both the angular speed and displacement per displayed frame.
    // The 3.8 m arm sweeps ~32 cm in .085 rad; a simultaneous .085
    // shoulder change adds at most 19 cm in the perpendicular direction.
    const sideStep=Math.min(.085,2.45*dt);
    const lastSide=this.shoulderMix??0;
    // Slide from the usual shoulder to the middle of a measured
    // opening before entering. Do not force the camera over both trees
    // when the walking line itself already has a clear view through them.
    const woods=this.active.terrain.paths.woods;
    let corridor=0,settle=0,rimLift=0;
    if(woods){
      const offset=this.slots.get(this.index).group.position;
      const x=pos.x-offset.x,z=pos.z-offset.z;
      const distance=Math.abs(x-woods.x),front=woods.near-z;
      const smooth=THREE.MathUtils.smoothstep;
      corridor=(1-smooth(distance,.32,1.52))*smooth(front,-4.3,-1.2)*smooth(z-woods.back,-2.2,-.36);
      settle=(1-smooth(distance,.14,.43))*smooth(front,-2.4,-.52)*smooth(z-woods.back,.35,1.94)*
        (1-smooth(Math.abs(Math.sin(yaw)),.045,.26));
    }
    // The row on the reverse slope has a measured gap. Look down the
    // hill through the opening when aligned, keeping the obstruction
    // tests active if the player turns towards one of the trunks.
    const bank=this.active.terrain.paths.district?.plan.bank;
    if(bank){
      const o=this.slots.get(this.index).group.position;
      const dx=Math.abs(pos.x-o.x-bank.crest.x),dz=Math.abs(pos.z-o.z-bank.crest.z);
      const smooth=THREE.MathUtils.smoothstep;
      corridor=Math.max(corridor,(1-smooth(dx,.52,1.58))*(1-smooth(dz,1.93,4.28)));
      // Past the crest, the downhill path turns along the far side of
      // the row. The lens is still on the other side. Start lifting it
      // while the trunks are clear, before a sidestep closes the gap.
      const behind=bank.crest.z+o.z-pos.z;
      const rear=smooth(behind,.035,.93)*(1-smooth(behind,1.53,2.93))*
        (1-smooth(dx,1.44,2.49))*smooth(Math.cos(yaw),.59,.95);
      rimLift=rear*.95;
      settle=Math.max(settle,(1-rear)*(1-smooth(dx,.18,.68))*(1-smooth(dz,1.74,3.33))*
        (1-smooth(Math.abs(Math.sin(yaw)),.05,.25)));
    }
    // A tall ice column next to an open path otherwise reserves room
    // for a full orbit even when the camera is looking along the gap.
    // Centre the shoulder inside either aisle. Keep the actual upper and
    // lower sight tests below, including when crossing behind the columns.
    const ice=this.active.terrain.paths.ice;
    this.inIcePass=false;
    if(ice){
      const origin=this.slots.get(this.index).group.position;
      const x=pos.x-origin.x,z=pos.z-origin.z;
      const smooth=THREE.MathUtils.smoothstep;
      const lane=Math.min(Math.abs(x-ice.left),Math.abs(x-ice.right));
      const front=1-smooth(z,ice.nose+.6,ice.nose+3.4);
      const rear=smooth(z,ice.back-2.5,ice.back-.1);
      this.inIcePass=front*rear>.05 && lane<2.24;
      const aligned=1-smooth(Math.abs(Math.sin(yaw)),.205,.39);
      const returning=rear*(1-smooth(z,ice.back+.18,ice.back+1.15))*
        (1-smooth(lane,1.5,2.32))*smooth(-Math.cos(yaw),.52,.92);
      corridor=front*rear*(1-smooth(lane,.38,1.23));
      settle=Math.max(returning,aligned*front*rear*(1-smooth(lane,.2,.65)));
    }
    // A projecting crown is much wider than the shaft below. Fit an
    // orbit *under* the crown using the closest actual solid triangle.
    // Both the chest and lower ray start inside this clear sphere.
    const pillars=this.active.terrain.orbitRocks??this.active.terrain.hoodoos;
    let roomAtChest=Infinity;
    if(pillars){
      const offset=this.slots.get(this.index).group.position;
      const q=pos.clone().sub(offset);q.y+=1.02;
      // The shared BVH also contains nearby boulders. A hit on one
      // cannot move a pillar closer than the outside of its crown.
      let edge=Infinity;
      for(const c of pillars)edge=Math.min(edge,Math.hypot(q.x-c.x,q.z-c.z)-c.cameraRadius);
      if(edge<4.35){
        const hit=this.active.terrain.collision.bvh.closestPointToPoint(q,{},0,4.35);
        if(hit){
          roomAtChest=Math.max(edge,hit.distance);
          corridor=Math.max(corridor,1-THREE.MathUtils.smoothstep(roomAtChest,2.07,4.22));
        }
      }
    }
    // A slatted canopy has clear headroom. Keep the normal view down
    // the aisle and leave enough room to orbit inside its supports.
    const arbor=this.active.terrain.arbor;
    let aisle=0,along=0,room=0,ceiling=0,exit=0;
    const bridge=this.active.terrain.crossing;
    this.besidePier=false;
    let pierPitch=0,throat=0,retreat=0,wallGap=0;
    if(bridge){
      // On the lower path the deck is a roof. Keep the orbit in the
      // opening until the lens, not just the walker, clears the far lip.
      const origin=this.slots.get(this.index).group.position;
      const x=pos.x-origin.x,z=pos.z-origin.z;
      const dx=Math.abs(x-bridge.x),dz=Math.abs(z-bridge.z);
      const smooth=THREE.MathUtils.smoothstep;
      const upper=pos.y-origin.y>this.active.terrain.at(x,z)+.12;
      if(!upper){
        const side=bridge.lane+.55;
        const toward=-Math.sign(x-bridge.x)*Math.sin(yaw);
        const outer=smooth(dx,side+.06,side+.42)*(1-smooth(dx,side+.96,side+3.95));
        const strafe=Math.abs(pos.z-(this.cameraTrack?.point.z??pos.z));
        const cross=Math.abs(pos.x-(this.cameraTrack?.point.x??pos.x));
        const skirting=smooth((strafe-cross)/Math.max(dt,.004),.12,1.57);
        const shoulder=outer*(1-smooth(dz,4.88,7.16));
        this.besidePier=shoulder>.06 && (dz>1.48 || skirting>.4);
        const approach=Math.max(smooth(dz,1.06,1.53),skirting);
        // Fit the arm below the vault *before* raising it at a side
        // exit. A direct vertical sweep would cross the stone roof.
        throat=smooth(toward,.19,.73)*smooth(dx,.15,2.28)*(1-smooth(dx,2.76,4.82))*
          (1-smooth(dz,1.54,3.31));
        const pitch=Math.atan2(3.41-1.67*smooth(dz,2.1,5.82),Math.max(.21,dx-side-.07));
        pierPitch=shoulder*approach*smooth(toward,-.26,.38)*Math.min(1.48,pitch);
        // The outer face can fill the entire view when backing up to
        // the pier. Ease in towards the traveler and use the free space
        // below the parapet instead of looking straight down over it.
        retreat=shoulder*Math.max(skirting,smooth(dz,1.09,1.82))*smooth(toward,.02,.73)*
          (1-smooth(dx,side+.88,side+2.68));
        wallGap=Math.max(.09,dx-bridge.lane-.49);
        aisle=(1-smooth(dx,3.12,5.51))*(1-smooth(dz,.78,2.72))*(1-shoulder*approach);
        along=(1-smooth(dz,.35,1.18))*(1-smooth(Math.abs(Math.cos(yaw)),.08,.49));
        room=clamp(1.41-dz,.5,1.12);
        ceiling=1.15;
        const entry=(1-smooth(dx,bridge.lane,bridge.lane+.95))*(1-smooth(dz,bridge.span+.6,bridge.span+2.15));
        // When walking across the end, a parallel boom can skim the
        // narrow rail without crossing either of its long edges.
        const back=-Math.sign(z-bridge.z)*Math.cos(yaw);
        const lip=(1-smooth(Math.abs(dx-bridge.lane),.17,1.04))*
          (1-smooth(Math.abs(dz-bridge.span),.85,2.04))*smooth(back,.41,.92);
        pierPitch=Math.max(pierPitch,.52*lip);
        corridor=Math.max(corridor,aisle,shoulder,entry);
      }else{
        // A swipe past the near rail takes longer than a single frame.
        // Reserve some of the lift when walking along its inside edge.
        pierPitch=.75*smooth(dx,.48,bridge.lane-.16)*(1-smooth(dz,4.89,bridge.span));
        corridor=1;
      }
    }
    if(arbor){
      const origin=this.slots.get(this.index).group.position;
      const dx=Math.abs(pos.x-origin.x-arbor.x),dz=Math.abs(pos.z-origin.z-arbor.z);
      const smooth=THREE.MathUtils.smoothstep;
      aisle=(1-smooth(dx,arbor.half-.14,arbor.half+1.82))*(1-smooth(dz,arbor.depth+2.56,arbor.depth+5.52));
      along=(1-smooth(dx,.36,arbor.half-.12))*(1-smooth(Math.abs(Math.sin(yaw)),.055,.34));
      room=clamp(arbor.half-dx-.45,.48,1.11);
      ceiling=clamp(arbor.y+arbor.soffit-.38-(pos.y-origin.y)-1.02,.83,1.36);
      // A side exit is shorter than the boom. Start retracting on
      // the first lateral stride, before the front post crosses the lens.
      const gate=this.active.terrain.paths.district.gate;
      if(gate){
        const local=pos.x-origin.x-arbor.x;
        const side=Math.sign(gate.at(-1).x-arbor.x);
        const cross=Math.abs(pos.x-(this.cameraTrack?.point.x??pos.x));
        const gap=Math.abs(pos.z-origin.z-gate[0].z);
        exit=(1-smooth(gap,.49,1.22))*(1-smooth(Math.abs(local*side-arbor.half),.75,2.04))*
          Math.max(smooth(local*side,.06,.65),smooth(cross,.002,.055));
        along*=1-exit;
      }
      corridor=Math.max(corridor,aisle);
    }
    // Between the two outcrops a full orbit may be obstructed even
    // though a north/south view is clear. Centre the arm along the lane.
    // The lifted sweep and both visibility rays still protect turns.
    let postLift=0,postOpen=0,postBack=0,slideTarget=0,postSide=0;
    if(this.connected){
      const origin=this.slots.get(this.index).group.position;
      const x=Math.abs(pos.x-origin.x),z=pos.z-origin.z;
      // A thin sign spans the path at head height. Leave enough time
      // to clear its cap during a running turn, even at 15 Hz. Keep the
      // adjacent through lane clear of this extra camera lift.
      const post=this.active.terrain.wayposts?.[pos.x>origin.x ? 1 : 0];
      if(post){
        const smooth=THREE.MathUtils.smoothstep;
        postLift=(1-smooth(Math.abs(pos.x-origin.x-post.x),.45,1.12))*
          (1-smooth(Math.abs(z-post.z),1.2,3.5));
        if(postLift){
          const dx=pos.x-origin.x-post.x,dz=z-post.z;
          // Point away from the nearest point of the cap. On its far
          // end, put the shoulder on the open side of the stone arch.
          const nx=dx-clamp(dx,-.14,.14),nz=dz-clamp(dz,-.84,.84);
          const gap=Math.hypot(nx,nz);
          const normal=(nx*boom.x+nz*boom.z)/Math.max(.001,gap*boom.length());
          const close=1-smooth(gap,.395,.91);
          postOpen=close*smooth(normal,.12,.67);
          postBack=close*smooth(-normal,.08,.58);
          const tip=smooth(Math.abs(dz),1.01,1.19)*(1-smooth(Math.abs(dx),.18,.37));
          slideTarget=post.sign*tip*close*smooth(-normal,.61,.96)*1.92;
          if(this.active.terrain.arch?.x*post.sign>0 && dz<0)
            postSide=post.sign*close*tip*smooth(-Math.cos(yaw),.43,.96);
        }
      }
      if(x>traverseX-1.6){
        const smooth=THREE.MathUtils.smoothstep;
        const d=Math.min(Math.abs(x-traverseX),Math.abs(x-SPAN/2));
        const lane=1-smooth(d,.37,1.03);
        const near=lane*(1-smooth(Math.abs(z+2.55),3.21,6.4));
        const arch=this.active.terrain.arch;
        // Clear the route along the ridge, then ease back to the shoulder
        // when the player turns inwards to inspect the outside pier.
        const turn=arch ? (1-smooth(Math.abs(pos.x-origin.x-arch.x),4.65,6.12))*
          (1-smooth(Math.abs(z-arch.z),1.25,3.1))*smooth(Math.sin(yaw)*Math.sign(arch.x),.32,.93) : 0;
        corridor=Math.max(corridor,near*(1-turn));
        if(!this.pendingYaw && !this.sweepPitch)
          settle=Math.max(settle,near*(1-smooth(Math.abs(Math.sin(yaw)),.035,.22)));
      }
    }
    // Keep the shoulder centred until the lens has passed the fence,
    // even if the player has already entered the next terrain patch.
    for(const {cell,group} of this.allSlots()){
      const gate=cell.terrain.gateway;
      if(!gate)continue;
      const smooth=THREE.MathUtils.smoothstep;
      const z=Math.abs(pos.z-group.position.z-gate.z);
      const margin=gate.half-Math.abs(pos.x-group.position.x);
      corridor=Math.max(corridor,smooth(margin,.12,.55)*(1-smooth(z,3.65,6.1)));
    }
    const lane=laneOrbit(this,pos);
    this.wallSight=lane;
    if(lane)corridor=Math.max(corridor,lane.weight*.68);
    let mix=THREE.MathUtils.lerp(avoid?1:this.pairMix||0,.5,corridor);
    if(postSide)mix=THREE.MathUtils.lerp(mix,postSide*shoulder>0?1:0,Math.abs(postSide));
    const change=(mix-lastSide)*(1-Math.exp(-dt*5.5));
    this.shoulderMix=lastSide+clamp(change,-sideStep,sideStep);
    boom.addScaledVector(side,-2*shoulder*this.shoulderMix);
    const reach=boom.length(),base=Math.atan2(eye-1.02,reach);
    const estimate=this.cameraTrack??={point:pos.clone(),yaw};
    const advance=pos.clone().sub(estimate.point);advance.y=0;
    const wire=this.wireBand(pos);
    this.atWire=wire ? 1-THREE.MathUtils.smoothstep(wire.gap,.96,2.22) : 0;
    const pace=wire ? advance.length()/Math.max(dt,.003) : 0;
    const travel=THREE.MathUtils.smoothstep(pace,1.52,3.65);
    let target=Math.max(this.sweepPitch||0,this.clearance(pos,boom,base,travel));
    if(wire){
      const facing=(wire.x*boom.x+wire.z*boom.z)/reach;
      // A post beside the arm can be well behind the walker at the
      // opening. Release its extra running clearance once it is outside
      // the lens path. The actual metal is still tested by both rays.
      const edge=Math.abs(wire.x*boom.z-wire.z*boom.x)*wire.d/reach-wire.pad;
      const reserve=1-wire.open*THREE.MathUtils.smoothstep(edge,.36,.79);
      target=Math.max(target,wire.pitch*reserve*THREE.MathUtils.smoothstep(facing,-.17,.54));
    }
    if(this.pairLift)target=Math.max(target,base+.24*this.pairLift);
    const turn=Math.atan2(Math.sin(yaw-estimate.yaw),Math.cos(yaw-estimate.yaw));
    const speed=postLift ? advance.length()/Math.max(dt,.005) : 0;
    if(advance.lengthSq()>1e-8 || Math.abs(turn)>.0001){
      // When the frame cap slows the lift, reserve two extra frames of
      // travel to clear the obstacle. Don't look beyond a nearby corner.
      const lead=.16+.096*this.atWire+2*Math.max(0,dt-1/30);
      const future=advance.multiplyScalar(lead/Math.max(dt,.003)).clampLength(0,.92).add(pos);
      const around=boom.clone().applyAxisAngle(up,clamp(turn*.14/Math.max(dt,.003),-.8,.8));
      target=Math.max(target,this.clearance(future,around,base,travel)-.035);
    }
    estimate.point.copy(pos);estimate.yaw=yaw;
    if(settle>0)target=THREE.MathUtils.lerp(target,Math.max(base,.225),settle);
    this.atSign=postLift>.1;
    if(postLift){
      const reserve=Math.max(target,1.445*postLift,1.545*postBack);
      // Lower the view when the sign is in front of a stationary
      // walker. An impending turn still takes priority.
      const open=postOpen*(1-THREE.MathUtils.smoothstep(speed,.12,2.5));
      target=Math.max(this.sweepPitch||0,THREE.MathUtils.lerp(reserve,.52,open));
    }
    if(this.inIcePass || bank || rimLift){
      target=Math.max(this.sweepPitch||0,target,rimLift);
      if(Math.abs(this.pendingYaw)>.05 || Math.abs(turn)>.05)target=Math.max(target,this.elevation||0);
    }
    let radius=Math.hypot(reach,eye-1.02);
    // Reserve the near plane when shortening the arm. Right up against
    // the shaft keep enough room for the avatar and lift above its feet.
    this.rockRadius=undefined;
    if(roomAtChest<4.35){
      const smooth=THREE.MathUtils.smoothstep;
      const near=1-smooth(roomAtChest,1.1,3.9);
      const angle=.205+.185*near+1.02*(1-smooth(roomAtChest,.52,1.13));
      target=THREE.MathUtils.lerp(target,angle,1-smooth(roomAtChest,3.82,4.35));
      this.rockRadius=radius=Math.min(radius,Math.max(.87,roomAtChest-.135));
    }
    // A turn under a bridge cannot clear a pier by going higher.
    // Ease into a smaller orbit before reaching the supports.
    this.inGallery=aisle>.57;
    if(aisle || throat || retreat || this.arborRadius!=null){
      const pitch=THREE.MathUtils.lerp(Math.atan2(ceiling,room),.216,along);
      target=THREE.MathUtils.lerp(target,pitch,aisle);
      const reach=THREE.MathUtils.lerp(Math.hypot(room,ceiling),Math.min(3.12,radius),along);
      let desired=this.galleryTurn ? 1.52 : THREE.MathUtils.lerp(THREE.MathUtils.lerp(radius,reach,aisle),1.16,exit);
      if(throat){
        desired=Math.min(desired,THREE.MathUtils.lerp(radius,1.65,throat));
        target=Math.max(target,.72*throat);
      }
      if(retreat)desired=Math.min(desired,THREE.MathUtils.lerp(radius,1.51,retreat));
      const old=this.arborRadius??radius,step=Math.min(bridge?.195:.25,dt*(5.7+2.1*exit));
      const current=old+clamp(desired-old,-step,step);
      this.arborRadius=aisle || Math.abs(current-radius)>.001 ? current : undefined;
      radius=current;
    }
    const arch=this.active.terrain.arch;
    let archWeight=0;
    if(arch){
      const offset=this.slots.get(this.index).group.position;
      const x=pos.x-offset.x,z=pos.z-offset.z;
      const lateral=Math.abs(x-arch.x);
      const under=(1-THREE.MathUtils.smoothstep(Math.abs(z-arch.z),.53,4.93))*
        (1-THREE.MathUtils.smoothstep(lateral,1.4,3.74));
      archWeight=under;
      if(under>0){
        const near=Math.min(...arch.feet.map(f=>Math.hypot(x-f.x,z-f.z)));
        const room=clamp(near-1.18,.77,1.54);
        const headroom=clamp(arch.y+2.68-(pos.y-offset.y),1.84,2.9)-1.02;
        const pitch=Math.atan2(headroom,room);
        target=THREE.MathUtils.lerp(target,pitch,under);
        radius=THREE.MathUtils.lerp(radius,Math.hypot(room,headroom),under);
      }
    }
    if(bridge){
      if(retreat){
        const angle=Math.acos(clamp(wallGap/radius,0,1));
        pierPitch=THREE.MathUtils.lerp(pierPitch,Math.min(pierPitch,angle),retreat);
      }
      target=Math.max(target,pierPitch,this.sweepPitch||0);
      if(Math.abs(this.pendingYaw)>.03 && !this.inGallery)target=Math.max(target,this.elevation||0);
    }
    // On open ground keep a low companion's face above the hood. Leave
    // lintels and swings to their own arm solver. The ordinary collision
    // and speed limits below still apply to every proposed camera angle.
    // Both portrait and landscape views can put the eyes behind the
    // hood. Yield to the arch only while its own boom correction applies.
    const freeView=!bridge && !this.active.terrain.swings.length && archWeight<1;
    const view=freeView ? (1-archWeight)*companionPitch(this.companion,pos,boom,radius,base,
      1.18*this.photo.traveler.root.scale.y) : 0;
    const framing=this.faceFrame??=new FaceFraming();
    const rise=framing.update(view,dt,turn);
    if(freeView && rise>.002)target=Math.max(target,base+rise);
    const previousLane=this.laneRadius;
    if(lane || previousLane!=null)[radius,target]=fitLane(this,lane,radius,target,dt,boom.z/reach);
    this.priorWallGap=lane?Math.abs(lane.z):undefined;
    if(this.postSlide)target=Math.max(1.52,target);
    // Reserve space for changing the shoulder and radius before using
    // the remaining displacement for the vertical part of the turn.
    let arcLimit=0;
    if(wire || this.wireRadius!=null){
      const amount=wire ? 1-THREE.MathUtils.smoothstep(wire.gap,.45,1.98) : 0;
      const normal=radius;
      const desired=THREE.MathUtils.lerp(normal,2.28,amount);
      const old=estimate.radius??desired;
      const step=Math.min(this.wireSlide ? .076 : .18,dt*4.6);
      radius=old+clamp(desired-old,-step,step);
      this.wireRadius=amount || Math.abs(radius-normal)>.001 ? radius : undefined;
      const width=Math.abs(this.shoulderMix-lastSide)*2*shoulder;
      arcLimit=Math.sqrt(Math.max(.02,.38**2-(radius-old)**2-width**2))/Math.max(old,radius);
    }
    estimate.radius=radius;
    if(this.wireSlide?.lengthSq()>.001){
      target=clamp(target,this.elevation,this.elevation+Math.min(.032,dt*1.3));
    }
    const last=this.elevation??target;
    const crossing=this.inIcePass && (this.sweepPitch || Math.abs(turn)>.045);
    const rate=target>last?(crossing || this.atWire && this.sweepPitch ? 26:12):5.7;
    const error=(target-last)*(1-Math.exp(-dt*rate));
    // Spend more of the motion budget on lifting when the shoulder is
    // already centred. Avoid a long pause in the middle of a quick swipe.
    const lift=lane && radius<1.42 ? Math.min(.148,dt*4.35) :
      roomAtChest<1.31 ? Math.min(.215,5.1*dt) :
      bridge || rimLift ? Math.min(.28/radius,3.86*dt) :
      arcLimit ? Math.min(arcLimit,5.7*dt) :
      crossing ? Math.min(.101,4.1*dt) : Math.min(.085,2.04*dt);
    const fall=Math.min(this.postSlide ? .036 : .085,1.65*dt,arcLimit||1);
    let pitch=last+clamp(error,-fall,this.postSlide ? Math.min(.036,lift) : lift);
    const direction=boom.clone().divideScalar(reach);
    // Standing beneath a slanted frame, lifting along the same ray can
    // hit the near leg at every angle. Follow the open side of the seat.
    // Smooth this offset in the player's heading frame during a quick turn.
    const swings=this.active.terrain.swings;
    const slide=this.seatOffset??=new V();
    const aim=new V();
    if(swings.length){
      const local=pos.clone().sub(this.slots.get(this.index).group.position);
      let near=Infinity,seat;
      for(const chair of swings){
        const distance=Math.hypot(local.x-chair.at.x,local.z-chair.at.z);
        if(distance<near){near=distance;seat=chair;}
      }
      if(near<2.22){
        const weight=1-THREE.MathUtils.smoothstep(near,.7,2.22);
        const side=local.sub(seat.at).dot(seat.tangent);
        aim.copy(seat.tangent);aim.y=0;
        aim.normalize().multiplyScalar(clamp(side/.28,-1,1)*1.04)
          .addScaledVector(direction,-.58).multiplyScalar(weight).applyAxisAngle(up,-yaw);
      }
    }
    slide.add(aim.sub(slide).clampLength(0,Math.min(.112,4.5*dt)));
    const offset=slide.clone().applyAxisAngle(up,yaw);
    // At rest the hood can hide both feet from directly above. Move the
    // eye along the strand, keeping the offset in world space while the
    // player turns away. Test the resulting position in fit() below.
    if(wire || this.wireSlide){
      const drift=this.wireSlide??new V(),smooth=THREE.MathUtils.smoothstep;
      drift.applyAxisAngle(up,-turn);
      const desired=new V();
      if(wire && Math.abs(this.pendingYaw)<.01 && Math.abs(turn)<.035){
        const tangent=new V(wire.z,0,-wire.x).applyAxisAngle(up,-yaw);
        const side=Math.abs(tangent.z)>.18 ? Math.sign(tangent.z) : Math.sign(drift.x||1);
        const weight=(1-smooth(pace,.05,.82))*smooth(tangent.x,.29,.77)*
          (1-smooth(wire.gap,.48,.94))*smooth(pitch,1.02,1.24);
        const reach=1.37+.26*smooth(Math.abs(tangent.z),.17,.86);
        desired.copy(tangent).multiplyScalar(side*weight*reach);
        // Both centre rays can clear the post while its cap still covers
        // the hood. Check the outer silhouette against the actual mesh
        // before moving the lens closer to the player's side of the wire.
        const across=direction.x*wire.x+direction.z*wire.z;
        const excess=across*radius*Math.cos(pitch)-.68*wire.d;
        if(weight>.05 && excess>0){
          const origin=pos.clone().sub(this.slots.get(this.index).group.position);
          const eye=origin.clone().addScaledVector(direction,radius*Math.cos(pitch))
            .add(desired.clone().applyAxisAngle(up,yaw));
          eye.y+=1.02+radius*Math.sin(pitch);
          const edge=new V(),collision=this.active.terrain.collision;
          for(const height of [.3,.97,1.16]){
            edge.copy(origin);edge.x+=wire.x*.19;edge.z+=wire.z*.19;edge.y+=height;
            if(!collision.blocked(edge,eye))continue;
            const normal=new V(-tangent.z,0,tangent.x);
            desired.addScaledVector(normal,-weight*clamp(excess,0,.32));
            break;
          }
        }
      }
      const rate=Math.min(desired.lengthSq() ? .242 : .275,7.5*dt);
      drift.add(desired.sub(drift).clampLength(0,rate));
      if(drift.lengthSq()<1e-8)this.wireSlide=null;
      else{
        this.wireSlide=drift;
        offset.add(drift.clone().applyAxisAngle(up,yaw));
      }
    }
    // Move along the top edge only after the arm has cleared the cap.
    // Withdraw the offset before lowering. Each fit still tests both rays.
    if(slideTarget || this.postSlide){
      const drift=this.postSlide||0,smooth=THREE.MathUtils.smoothstep;
      const turning=Math.abs(this.pendingYaw)>.01 || Math.abs(turn)>.02;
      const shift=turning ? 0 : slideTarget*(1-smooth(speed,.14,1.1))*smooth(pitch,1.508,1.54);
      const rateX=Math.min(.148,dt*4.35);
      this.postSlide=drift+clamp(shift-drift,-rateX,rateX);
      offset.x+=this.postSlide;
    }
    const drop=.21*Math.abs(this.postSlide||0);
    const fit=angle=>{
      boom.copy(direction).multiplyScalar(Math.cos(angle)*radius).add(offset);
      this.rise=1.02+radius*Math.sin(angle)-eye-drop;
      return this.boomLimit(pos,boom,eye+this.rise);
    };
    // If a rapid turn beats the predictor, find the closest unobstructed
    // elevation before shortening the arm. All checks use the actual mesh.
    let k=fit(pitch);
    if(k<1 && lane && previousLane && previousLane<radius){
      // Leave the lens where it is if extending through the jamb
      // would require a jump. Keep the same unobstructed pitch.
      const wanted=radius;
      radius=previousLane;
      if(fit(pitch)===1){
        this.laneRadius=radius;
        k=1;
      }else{
        radius=wanted;
        k=fit(pitch);
      }
    }
    if(aisle && k<1){
      // Raising past a lintel can take the eye through the roof. First
      // try staying below it while the arm withdraws from a corner.
      const desired=pitch;
      for(const gap of [.035,.07,.105,.145]){
        const candidate=Math.max(.075,desired-gap);
        if(Math.abs(candidate-last)>.088)continue;
        const limit=fit(candidate);
        if(limit>k){k=limit;pitch=candidate;}
        if(k===1)break;
      }
      fit(pitch);
    }
    if(k<1){
      const preferred=pitch;
      let blocked=preferred;
      const ceiling=lane && radius<1.5?1.52:(this.inIcePass || this.besidePier || postLift>0) ? 1.49 : 1.37;
      for(const gap of [.035,.1,.2,.36,.58,.88,1.28]){
        const angle=Math.min(ceiling,preferred+gap);
        const limit=fit(angle);
        if(limit>k){pitch=angle;k=limit;}
        if(k===1){
          // Keep the lowest tested clear angle. A thin bar may interrupt
          // the ray again further up, so never use an untested midpoint.
          for(let j=0;j<4 && pitch-blocked>.008;j++){
            const mid=(pitch+blocked)*.5;
            if(fit(mid)===1)pitch=mid;
            else blocked=mid;
          }
          break;
        }
        if(angle===ceiling)break;
        blocked=angle;
      }
      fit(pitch);
    }
    this.elevation=pitch;this.tilt=pitch-base;
    this.cameraEase=Math.min(k,THREE.MathUtils.lerp(this.cameraEase??k,k,1-Math.exp(-dt*6)));
    return this.cameraEase;
  }

  groundHero(hero,lift,dt=1/30,shade=0) {
    if(!hero.contacts.length)return;
    if(hero.feet && !hero.feet.adjusted)hero.feet.incline(hero,this,dt);
    // Test deformed vertices from the current pose, after skinning, rather
    // than a fixed animation-wide bounding box. Ignore isolated outliers.
    hero.o.updateMatrixWorld(true);
    const p=new V();
    const walking=hero.feet && (hero.follow || hero.returning);
    if(hero.feet && !hero.feet.adjusted)hero.feet.balance?.pose(!!walking,dt);
    // After the pose, retain each leg's own tightest clearance. The
    // first pass only places the body. Do not damp the filmed action.
    const rig=walking && hero.feet.adjusted && hero.feet.influence===1 ? hero.feet : null;
    if(rig)for(const f of rig.feet)f.limit=Infinity;
    let first=-Infinity,second=-Infinity,body=-Infinity,count=0;
    for(const {m,indices} of hero.contacts){
      m.skeleton.update();
      for(const i of indices){
        m.getVertexPosition(i,p).applyMatrix4(m.matrixWorld);
        const gap=this.actorHeight(hero,p.x,p.z)-p.y;
        if(rig && m===rig.mesh)rig.limitDrop(i,-gap);
        if(walking && hero.feet.fixed[i] && m===hero.feet.mesh)body=Math.max(body,gap);
        count++;
        if(gap>first){second=first;first=gap;}
        else if(gap>second)second=gap;
      }
    }
    if(first===-Infinity)return;
    let gap=count<500?first:walking?Math.max(second,first-.008):second;
    // A rigid point with no ankle weights must be cleared by the body.
    if(rig)gap=Math.max(gap,body);
    if(hero.feet?.adjusted && (walking || shade)){
      const {mesh,feet}=hero.feet;
      // A toe can cross a triangle edge even at a steady frame rate.
      // Include the unsampled toes after the final pose of a nearby
      // companion. Distant actors keep the coarse contact pass.
      if(walking && hero.feet.influence===1){
        for(const {m,underside} of hero.contacts)for(const i of underside){
          m.getVertexPosition(i,p).applyMatrix4(m.matrixWorld);
          const dy=p.y-this.actorHeight(hero,p.x,p.z);
          if(rig && m===mesh)rig.limitDrop(i,dy);
          gap=Math.max(gap,-dy);
        }
      }
      for(const f of feet){
        const sample=f.surface??=new Float64Array(3*f.support.length);
        let k=0,low=rig?f.limit:Infinity;
        for(const i of f.support){
          mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
          const dy=p.y-this.actorHeight(hero,p.x,p.z);
          low=Math.min(low,dy);
          sample[k++]=p.x;sample[k++]=p.z;sample[k++]=dy;
        }
        if(walking)gap=Math.max(gap,-low);
        f.clearance=low;
        f.floor=this.actorHeight(hero,sample[0],sample[1]);
      }
    }
    // A falling root can pass well below the floor. Preserve take-offs,
    // but never disable upward correction when the animation descends.
    const correction=gap>0 ? gap : Math.min(0,gap+Math.max(0,lift));
    const offset=clamp(correction,-.2,Math.max(.36,hero.size*.42));
    hero.o.position.y+=offset;
    if(walking){
      if(hero.feet.adjusted)hero.feet.finishStep(offset);
      else hero.feet.belly=body-offset;
    }
    if(shade && hero.feet?.adjusted){
      for(const f of hero.feet.feet)this.soleLight.animal(f,hero.feet.height,offset,shade);
    }
  }

  // One continuous coordinate for both directions, including the instant
  // the active index changes. The comparison camera uses the cell centre.
  illuminate(value,p,column=this.column,dt=0){
    this.horizon.value=p.z;this.horizon.x=p.x;
    const from=Math.floor(value),to=Math.ceil(value);
    const west=Math.floor(column),east=Math.ceil(column);
    const at=(x,z)=>this.columns.get(x)?.get(z)?.cell;
    const a=at(west,from)??this.active,b=at(west,to)??a;
    const c=at(east,from)??a,d=at(east,to)??b;
    lightScene(this,a,b,value-from,p,c,d,column-west);
    this.valley.update(this,p,a,b,value-from,c,d,column-west,dt);
    for(const {row,col,ridge} of this.allSlots()){
      if(!ridge)continue;
      const weight=Math.max(0,1-Math.abs(value-row))*Math.max(0,1-Math.abs(column-col));
      ridge.material.opacity=weight;
      ridge.visible=weight>0;
    }
  }

  draw(camera,dt,yaw){
    this.walkCamera=camera;
    const p=this.walker.pos, s=(this.zero.z-p.z)/LENGTH, offset=s-this.index;
    const sign=Math.sign(offset);
    const mix=this.slots.has(this.index+sign) ? THREE.MathUtils.smoothstep(Math.abs(offset),.2,.8) : 0;
    // A late neighbour can arrive when the walker is already at the pass.
    // Catch up without jumping a third of the way into a different sky.
    const step=clamp(dt,0,.05);
    const nextRow=this.lightPosition+clamp(this.index+sign*mix-this.lightPosition,-step,step);
    const lateral=(p.x-this.zero.x)/SPAN-this.column,side=Math.sign(lateral);
    const across=this.columns.get(this.column+side);
    const ready=across?.has(this.index) && (!mix || across.has(this.index+sign));
    const crossing=ready?THREE.MathUtils.smoothstep(Math.abs(lateral),.31,.69):0;
    const nextCol=this.lightColumn+clamp(this.column+side*crossing-this.lightColumn,-step,step);
    // If decoding is unusually slow, hold only the lighting blend. The
    // player keeps moving and the blend catches up at its normal speed.
    if(prepareSkies(this,this.column+lateral,s,nextCol,nextRow)){
      this.lightColumn=nextCol;
      this.lightPosition=nextRow;
    }
    this.illuminate(this.lightPosition,p,this.lightColumn,step);
    camera.getWorldPosition(this.localEye);this.sky.position.copy(this.localEye);
    this.soleLight.begin(this.photo.traveler);
    this.snowTracks.update(this,this.photo.traveler,dt);
    this.actors.update(this);
    for(const cell of this.cells.values()){
      const hero=cell.hero;
      let near=null,best=Infinity;
      for(const slot of this.allSlots()){
        if(slot.cell!==cell)continue;
        const d=slot.group.position.distanceToSquared(p);
        if(d<best){best=d;near=slot;}
      }
      if(near!==null && cell!==this.active){
        for(const seat of cell.terrain.swings)seat.advance(dt,null,capsule,cell.twin);
      }
      if(near!==null && cell.terrain.extras.length)
        cell.terrain.animateProps(dt,p.clone().sub(near.group.position),cell.twin,hero);
      if(cell.copies?.length>1)for(const other of cell.copies.slice(1)){
        if(!other.parent)continue;
        for(const seat of cell.terrain.swings)other.children[seat.index].quaternion.copy(seat.model.quaternion);
        for(const item of cell.terrain.extras)other.children[item.index].position.copy(item.model.position);
        const fruit=cell.terrain.fruit;
        if(fruit){
          const target=other.children[fruit.index];
          target.position.copy(fruit.mesh.position);target.quaternion.copy(fruit.mesh.quaternion);
        }
      }
      if(!hero || !hero.o.visible)continue;
      hero.sight.value=1;hero.sight.range=0;
      if(near===null && !hero.follow){
        // The original tile has left the streaming window. Walk back to
        // the distant edge before retiring the actor from this window.
        if(!hero.returning)continue;
        if(Math.max(Math.abs(hero.pos.z-p.z),Math.abs(hero.pos.x-p.x))>22){
          hero.returning=false;hero.o.visible=false;
          if(cell!==this.base){this.clearCell(cell);this.cells.delete(cell.id);}
          continue;
        }
      }
      if(near && (cell.slot!==near.row || cell.column!==near.col))this.anchor(cell,near.row,near.col);
      hero.feet?.restore();
      hero.update(dt,p,yaw);
      const q=hero.o.position;
      const lift=hero.follow || hero.returning ? 0 : q.y-hero.path[0].y;
      q.y=this.actorHeight(hero,q.x,q.z)+hero.foot+lift;
      // Always settle the unmodified pose, including actors across the
      // next seam. Otherwise a single frame can drop by the full distance
      // between the fitted root and the lowest point of the animated body.
      this.groundHero(hero,lift,dt);
      const distance=Math.hypot(q.z-p.z,q.x-p.x);
      if(hero.feet && distance<17){
        hero.feet.influence=1-THREE.MathUtils.smoothstep(distance,13,17);
        hero.feet?.pose(hero,this,dt);
        if(hero.feet.adjusted)this.groundHero(hero,lift,dt,1-THREE.MathUtils.smoothstep(distance,8,11));
      }
    }
    const vision=this.vision,friend=this.companion;
    // Use the settled pose for the next collision-checked arm sweep.
    this.pairMix=companionView(camera,p,this.photo.traveler,friend);
    if(this.photo.traveler.root.visible)vision.player.value.set(p.x,p.y+.72,p.z,.88);
    else vision.player.value.set(this.localEye.x,this.localEye.y,this.localEye.z,.48);
    // A deliberate look can concern the actor back at the filming
    // point, beyond the follow radius. Use the existing leaf-only mask
    // along that sight line. The solid branches and trunks stay put.
    const subject=this.actorLook?.hero ?? friend;
    if(subject?.o.visible && subject.o.position.distanceToSquared(p)<(this.actorLook?324:81)){
      const q=subject.o.position;
      vision.friend.value.set(q.x,q.y+.28*subject.size,q.z,Math.min(.69,subject.size*.27));
    }else vision.friend.value.w=0;
    try{
      this.lake.render(this,camera);
      // When a large animal walks through a first-person lens, ease out
      // the whole pose together. Keep the reflection, shadows, interaction
      // distance and third-person silhouette independent of this fade.
      if(!this.photo.traveler.root.visible)for(const {hero} of this.cells.values()){
        if(!hero?.o.visible || !(hero.size>0))continue;
        // Include height so a short animal below the eye remains visible.
        hero.sight.value=firstPersonSight(hero,this.localEye);
      }
      // A filmed animal can cross the opening before joining the walk.
      // Apply the same foreground mask as a companion when it passes
      // between the eye and the backpack, after reflections and shadows.
      if(this.photo.traveler.root.visible)for(const {hero} of this.cells.values()){
        if(!hero?.o.visible || !(hero.size>0))continue;
        const eye=this.localEye,q=hero.o.position,size=hero.size;
        const dx=eye.x-p.x,dz=eye.z-p.z,length=Math.max(.01,Math.hypot(dx,dz));
        const u=q.x-p.x,v=q.z-p.z;
        const along=(dx*u+dz*v)/length,side=Math.abs(dx*v-dz*u)/length;
        const smooth=THREE.MathUtils.smoothstep;
        const near=1-smooth(eye.distanceTo(q)/size,.72,1.53);
        const cover=smooth(along,.04,.78)*(1-smooth(side/size,.2,.76));
        if(hero!==friend && (!cover || along>length+size || !near))continue;
        hero.sight.value=1-.92*near*cover;
        hero.sight.range=size;
        const scale=this.photo.traveler.root.scale.y;
        hero.sight.walker.set(p.x,p.y+.53*scale,p.z,scale);
      }
      this.renderer.render(this.scene,camera);
    }finally{this.lake.end();}
  }

  clearCell(c){
    if(c.ridge){c.ridge.geometry.dispose();c.ridge.material.dispose();}
    c.terrain.dispose();
    for(const group of c.copies??[]){group.removeFromParent();group.children.forEach(m=>m.dispose?.());}
    if(c!==this.base){c.hero?.o.removeFromParent();c.hero?.dispose();c.r.dispose();}
  }
  dispose(){
    this.closed=true;
    this.dropPreview();
    this.releaseActors?.();
    for(const slot of this.allSlots())this.removeRidge(slot);
    for(const rows of this.columns.values())rows.clear();
    this.columns.clear();
    this.pending.forEach(c=>c.abort()); this.cells.forEach(c=>this.clearCell(c));
    this.hills.forEach(h=>h.mesh.geometry.dispose());this.hills.clear();
    this.shelves.forEach(mesh=>mesh.geometry.dispose());this.shelves.clear();
    this.cells.clear(); this.slots.clear(); this.sky.geometry.dispose(); this.sky.material.dispose();
    this.snowTracks.dispose();
    this.valley.dispose();
    this.lake.dispose();this.sun.shadow.dispose(); this.scene.clear();
    this.photo.hero=this.base.hero;this.photo.r=this.base.r;this.status(null);
  }
}
