// Keep the JPEG with its survey. Only the skies close enough to blend
// need decoded pixels. The starting sky stays resident for the whole walk.
import * as THREE from 'three';
import {skyImage} from './sky-image.js';

function finish(texture){
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=THREE.RepeatWrapping;
  texture.needsUpdate=true;
  return texture;
}

function solid(rgb){
  return finish(new THREE.DataTexture(new Uint8Array([...rgb,255]),1,1));
}

async function unpack(blob,colour,signal,limit){
  try{
    const image=await skyImage(blob,signal,limit);
    if(signal?.aborted){image.close?.();signal.throwIfAborted();}
    if(image.pixels){
      const texture=new THREE.DataTexture(image.pixels,image.width,image.height);
      texture.generateMipmaps=true;
      texture.minFilter=THREE.LinearMipmapLinearFilter;
      texture.magFilter=THREE.LinearFilter;
      return finish(texture);
    }
    const texture=new THREE.Texture(image);
    texture.addEventListener('dispose',()=>image.close());
    return finish(texture);
  }catch{
    signal?.throwIfAborted();
    return solid(colour);
  }
}

class NeighbourSky extends THREE.EventDispatcher {
  constructor(blob,colour,limit){
    super();
    this.blob=blob;
    this.colour=colour;
    this.limit=limit;
    this.texture=null;
    this.pending=null;
    this.lastNear=0;
  }

  request(){
    if(this.texture || this.pending || !this.blob)return;
    const task=this.pending=new AbortController();
    unpack(this.blob,this.colour,task.signal,this.limit).then(texture=>{
      // A return can start another decode before the first one settles.
      if(this.pending!==task){texture.dispose();return;}
      this.pending=null;
      this.texture=texture;
    },error=>{
      if(this.pending!==task)return;
      this.pending=null;
      if(!task.signal.aborted)console.warn('Sky decode',error);
    });
  }

  release(){
    this.pending?.abort();
    this.pending=null;
    this.texture?.dispose();
    this.texture=null;
    this.queued=false;
  }

  dispose(){
    if(!this.blob)return;
    this.blob=null;
    this.release();
    this.dispatchEvent({type:'dispose'});
  }
}

export async function loadSky(base,data,signal,limit){
  try{
    const response=await fetch(base+'around/pano.jpg',{signal});
    if(!response.ok)throw new Error('missing sky');
    const blob=await response.blob();
    signal?.throwIfAborted();
    return limit ? new NeighbourSky(blob,data.sky,limit) : unpack(blob,data.sky,signal,0);
  }catch{
    signal?.throwIfAborted();
    return solid(data.sky);
  }
}

// Coordinates are measured in terrain tiles. Blend starts at .20 along
// the route and .31 across a saddle. Decode before either threshold and
// upload only when the traveller gets closer to that boundary.
export function prepareSkies(trail,x,z,nextX,nextZ){
  let ready=true;
  const now=performance.now();
  for(const {cell,col,row} of trail.allSlots()){
    const source=cell.r.source;
    if(!source)continue;
    const dx=Math.abs(x-col),dz=Math.abs(z-row);
    const visible=Math.abs(nextX-col)<1 && Math.abs(nextZ-row)<1;
    const bound=Math.abs(trail.lightColumn-col)<1 && Math.abs(trail.lightPosition-row)<1;
    if(visible || bound || (dx<.91 && dz<.95))source.lastNear=now;
    if(visible || bound || (dx<.84 && dz<.88))source.request();
    if(visible && !source.texture)ready=false;
    if(dx<.76 && dz<.85 && source.texture && !source.queued)stageSky(trail,cell,source);
  }
  // A single survey can occur at several transforms. Never evict it
  // until all slots and the last rendered blend have released it.
  for(const cell of trail.cells.values()){
    const source=cell.r.source;
    if(source && (source.texture || source.pending) && now-source.lastNear>900)source.release();
  }
  return ready;
}

function stageSky(trail,cell,source){
  const sky=source.texture;
  if(!sky.isDataTexture || sky.image.width<2 || !trail.renderer.initTexture ||
      trail.renderer.xr?.isPresenting)return;
  source.queued=true;
  const upload=()=>{
    if(trail.closed || trail.cells.get(cell.id)!==cell || source.texture!==sky ||
        trail.renderer.getContext().isContextLost())return;
    try{trail.renderer.initTexture(sky);}
    catch(error){console.warn('Skipping advance sky upload',error);}
  };
  if(window.requestIdleCallback)requestIdleCallback(upload,{timeout:130});
  else setTimeout(upload,0);
}
