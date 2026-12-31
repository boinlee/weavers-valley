// Each reconstruction has a different metre scale and a finite safe volume.
// Keep the walker on one continuous axis. Map the camera into both neighbouring
// volumes near the bridge, without teleporting the player or changing their pose.
import * as THREE from 'three';
import { Actors } from './actors.js';
import { Hero } from './studio.js';
import { Boardwalk } from './boardwalk.js';
import { travelerHeight } from './traveler.js';

const V = THREE.Vector3, clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;
const SPAN = 12, HALF = SPAN/2, STAND = 2.40;
const reach = r => clamp(Math.min(r.depth*.5, r.near*1.4), .6, 6);

// The near shore, the ground underfoot and the far horizon meet at different
// distances. A ray looking back along the deck still sees the previous place.
class Horizon {
  constructor() {
    this.targets = [0,1].map(() => {
      const t = new THREE.WebGLRenderTarget(1,1);
      t.texture.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
    this.screen = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    this.size = new THREE.Vector2();
    this.uniforms = {
      a:{value:this.targets[0].texture}, b:{value:this.targets[1].texture},
      along:{value:0}, lens:{value:new THREE.Matrix4()}
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
      uniforms:this.uniforms, depthTest:false, depthWrite:false,
      vertexShader:`varying vec2 tex; varying vec3 viewRay; uniform mat4 lens;
        void main(){ tex=uv; viewRay=(lens*vec4(position.xy,1.,1.)).xyz;
          gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader:`varying vec2 tex; varying vec3 viewRay;
        uniform float along; uniform sampler2D a; uniform sampler2D b;
        void main() {
          vec3 dir=normalize(viewRay);
          float ahead=-dir.z;
          float farField=smoothstep(-.6,.13,dir.y);
          float corridor=pow(1.-abs(dir.x),1.42);
          float s=along+ahead*(.38+1.68*corridor)*(.57+.43*farField)+.08*sin(7.*dir.x+dir.y*4.);
          float weight=smoothstep(-.39,.39,s);
          vec3 rgb=mix(texture2D(a,tex).rgb,texture2D(b,tex).rgb,weight);
          float haze=.28*(1.-smoothstep(.04,.59,abs(s)));
          gl_FragColor=vec4(mix(rgb,vec3(.84,.87,.83),haze),1.);
          #include <colorspace_fragment>
        }`
    }));
    this.screen.add(this.quad);
  }
  draw(renderer, camera, distance, render) {
    renderer.getDrawingBufferSize(this.size);
    const [w,h]=this.size.toArray(), k=Math.min(1, 1360/w, 940/h);
    const old=renderer.getRenderTarget();
    try {
      for (let i=0;i<2;i++) {
        const t=this.targets[i];
        t.setSize(Math.round(w*k),Math.round(h*k));
        renderer.setRenderTarget(t);
        render(i);
      }
    } finally { renderer.setRenderTarget(old); }
    this.uniforms.lens.value.extractRotation(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    this.uniforms.along.value=distance;
    renderer.render(this.screen,this.camera);
  }
  dispose() {
    this.targets.forEach(t=>t.dispose());
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
}

async function loadCell(stop, renderer, signal) {
  const data=await stop.prepare(signal);
  const {around, info, ply, baked, film, id}=data;
  const scene=new THREE.Scene(), actors=new Actors(scene);
  scene.background=new THREE.Color('#b2c6cd');
  const eye=new V(), camera=new THREE.PerspectiveCamera();
  let r, hero, actor;
  const dispose=()=>{
    hero?.dispose();
    if (!hero) actor?.dispose?.();
    if (r) r.dispose(); else around?.userData.dispose();
    actors.spark?.dispose();
    scene.clear();
  };
  try {
    signal.throwIfAborted();
    const stage=actors.addSplats([ply], eye, renderer, {eye, grow:info.grow || 1, around, baked});
    const extra=data.extras();
    const [place, person, ring]=await Promise.allSettled([stage, extra.actor, extra.ring]);
    r=place.value;
    actor=person.value;
    signal.throwIfAborted();
    if (place.status==='rejected') throw place.reason;
    if (person.status==='rejected') throw person.reason;
    if (ring.value) await r.addRing(ring.value);
    signal.throwIfAborted();
    if (actor) {
      hero=new Hero(actor,info.actor,info,eye,r);
      scene.add(hero.o,new THREE.HemisphereLight('#fff','#9a8f80',2.2));
    }
    scene.updateMatrixWorld(true);
    return {id,info,film,scene,eye,camera,r,hero,h:travelerHeight(reach(r),info),dispose};
  } catch (error) { dispose(); throw error; }
}

export class Trail {
  constructor({photo,walker,scene,renderer,stops,arrive,status}) {
    this.photo=photo;
    this.walker=walker;
    this.room=walker.free;
    this.zero=this.room.center.clone();
    this.h=photo.traveler.height;
    this.x=this.zero.x-.26*this.h*photo.traveler.shoulder;
    this.renderer=renderer;
    this.arrive=arrive;
    this.status=status;
    this.index=0;
    this.stops=stops;
    this.offset=stops.findIndex(s=>s.id===photo.id);
    const {id,r,hero,eye,info,film}=photo;
    this.base={id,r,hero,eye,info,film,scene,h:this.h,camera:new THREE.PerspectiveCamera()};
    this.cells=new Map([[id,this.base]]);
    this.deck=new Boardwalk();
    this.horizon=new Horizon();
    this.failures=new Map();
    this.room.trail=this;
    this.shoulder=photo.traveler.shoulder;
    this.count=0;
    this.onDeck=false;
    this.active=this.base;
    this.localEye=eye.clone();
    this.room.wall=(x,y,z)=>{
      const ratio=this.active.h/this.h;
      return this.active.r.wall?.(x*ratio,y*ratio,z*ratio) ?? 1;
    };
  }

  reorder(stops) {
    if (stops.map(s=>s.id).join() === this.stops.map(s=>s.id).join()) return;
    this.request?.controller.abort();
    this.offset=stops.findIndex(s=>s.id===this.active.id)-this.index;
    this.stops=stops;
  }

  stop(i) {
    const n=this.stops.length;
    return this.stops[((i+this.offset)%n+n)%n];
  }

  async preload(i) {
    const stop=this.stop(i), id=stop.id;
    if(this.closed || this.cells.has(id) || this.request?.id===id || performance.now() < (this.failures.get(id)||0)) return;
    this.request?.controller.abort();
    const controller=new AbortController();
    this.request={id,controller};
    try {
      const cell=await loadCell(stop,this.renderer,controller.signal);
      if (controller.signal.aborted || this.closed) { cell.dispose(); return; }
      this.cells.set(id,cell);
      this.failures.delete(id);
      // Keep only the original village host and the two sides of this crossing.
      for(const [key,old] of this.cells) {
        if(old===this.base || old===this.active || key===id) continue;
        this.cells.delete(key);
        old.dispose();
      }
    } catch(e) {
      if(!controller.signal.aborted) {
        console.warn('trail',id,e);
        this.failures.set(id,performance.now()+2500);
      }
    } finally { if(this.request?.controller===controller) this.request=null; }
  }

  // Return false outside the boardwalk, where the original collision shell applies.
  move(dt,vx,vz) {
    const q=this.walker.pos, h=this.h, f=this.room;
    const along=(f.center.z-q.z)/h, after=along-vz*dt/h;
    const sign=Math.sign(after || -vz) || 1;
    const side=Math.abs(q.x-this.x)/h;
    const i=this.index+sign, dest=this.stop(i);
    if (Math.abs(vz)>.01 && Math.abs(after)<1.05) this.preload(this.index-Math.sign(vz));
    else if (Math.abs(after)>1 && side<1.6 && after*vz<0) this.preload(i);
    if(!this.onDeck && (side>1.23 || Math.abs(after)<STAND+.03 || Math.abs(q.y-f.center.y)>.48*h)) return false;
    if(this.onDeck && Math.abs(after)<STAND) {
      this.onDeck=false;
      this.status(null);
      return false;
    }
    this.onDeck=true;
    const cell=this.cells.get(dest.id);
    const t=cell ? Math.abs(after) : Math.min(Math.abs(after),Math.max(Math.abs(along),3.45));
    q.x=clamp(q.x+vx*dt,this.x-1.16*h,this.x+1.16*h);
    q.z=f.center.z-sign*t*h;
    q.y=THREE.MathUtils.lerp(q.y,f.center.y,1-Math.exp(-6*dt));
    this.walker.grounded=true;
    this.walker.vy=0;
    if(t>HALF && cell) {
      this.index=i;
      this.active=cell;
      this.count++;
      f.center.z=this.zero.z-i*SPAN*h;
      f.r=reach(cell.r)*h/cell.h;
      f.top=clamp(f.r/2,.4,3);
      this.arrive(cell);
    }
    const loading=!cell && t>=3.42;
    this.status(loading ? (this.failures.has(dest.id) ? 'retry' : 'wait') : 'walk', sign, dest);
    return true;
  }

  renderCell(cell,slot,camera,dt,yaw) {
    const cam=cell.camera, h=this.h;
    cam.projectionMatrix.copy(camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    camera.getWorldQuaternion(cam.quaternion);
    const q=camera.getWorldPosition(cam.position).sub(this.zero);
    q.y-=this.photo.eye.y-this.zero.y;
    q.z+=slot*SPAN*h;
    // Keep the lens inside the reconstruction as the traveler walks beyond
    // its filmed extent. Neighbouring views continue to respond to movement.
    if(this.onDeck) {
      const z=q.z/h;
      const at=(this.zero.z-this.walker.pos.z)/h-slot*SPAN;
      const k=smooth(Math.abs(at),STAND,4.35);
      // Pass on the shoulder of the subject. Pull the near shore out of
      // the line of sight before the view down the bridge opens.
      q.x-=this.shoulder*h*2.6*smooth(at,2.55,4.67);
      if(z < -1.15) q.z=THREE.MathUtils.lerp(q.z,h*(-1.15-.72*Math.tanh((-z-1.15)/.72)),k);
      if(z > 1.75) q.z=THREE.MathUtils.lerp(q.z,h*(1.75+1.25*Math.tanh((z-1.75)/1.25)),k);
    }
    q.multiplyScalar(cell.h/h);
    const k=cell.r.wall?.(q.x,q.y,q.z) ?? 1;
    q.multiplyScalar(k).add(cell.eye);
    if (cell===this.active) this.localEye.copy(q);
    cam.updateMatrixWorld();
    cell.hero?.update(dt,q,yaw);
    this.renderer.render(cell.scene,cam);
  }

  draw(camera,dt,yaw) {
    const h=this.h, p=this.walker.pos;
    const s=(this.zero.z-p.z)/h, offset=s-this.index*SPAN;
    const sign=offset<0 ? -1 : 1, other=this.index+sign;
    const cell=this.cells.get(this.stop(other).id);
    const mid=(this.index+sign*.5)*SPAN;
    this.blending=!!(this.onDeck && cell && Math.abs(s-mid)<3.1);
    if(this.blending) {
      const left=Math.min(this.index,other);
      this.horizon.draw(this.renderer,camera,s-mid,i=>{
        const slot=left+i;
        this.renderCell(slot===this.index ? this.active : cell,slot,camera,dt,yaw);
      });
    } else this.renderCell(this.active,this.index,camera,dt,yaw);
    const a=this.onDeck ? smooth(Math.abs(offset),STAND,3.6) : 0;
    if(a>0) this.deck.draw(this.renderer,camera,this.x,this.photo.eye.y-h,this.zero.z-mid*h,h,a);
  }

  dispose() {
    this.closed=true;
    this.request?.controller.abort();
    this.deck.dispose();
    this.horizon.dispose();
    for(const cell of this.cells.values()) if(cell!==this.base) cell.dispose();
    this.cells.clear();
    this.photo.hero=this.base.hero;
    this.photo.r=this.base.r;
    this.status(null);
  }
}
