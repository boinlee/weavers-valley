// Link the exact variants used by the arriving meshes before the first
// visible pass. A cold program can otherwise stall inside the draw while
// WebGL looks up active uniforms. Do not draw or touch the framebuffer.
import {distantStructures} from './structures.js';

function pause(){
  return new Promise(resolve=>setTimeout(resolve,9));
}

export function prepareActorDraw(trail,hero,signal){
  return precompile(trail,signal,link=>link(hero.o));
}

export function prepareDraw(trail,terrain,signal){
  const {valley}=trail;
  return precompile(trail,signal,link=>{
    const woods=['garden','meadow'].includes(terrain.biome);
    if(woods && !valley.woods.visible)link(valley.woods);
    const far=terrain.stagedStructures=distantStructures(terrain,0,0,valley.canopy.uniforms,0);
    if(far)link(far);
    if(terrain.stagedRidge)link(terrain.stagedRidge);
    link(terrain.group);
  },terrain);
}

async function precompile(trail,signal,stage,terrain){
  signal.throwIfAborted();
  const {renderer,walkCamera:camera}=trail;
  if(!camera || renderer.xr?.isPresenting || !renderer.compile || !renderer.properties?.get ||
      !renderer.extensions?.has?.('KHR_parallel_shader_compile'))return;
  const gl=renderer.getContext?.();
  if(!gl?.fenceSync || gl.isContextLost())return;
  try{
    await warm(trail,stage,signal,camera,gl);
  }catch(error){
    signal.throwIfAborted();
    // The ordinary draw path also works without program introspection.
    terrain?.releaseStaged();
    console.warn('Skipping trail precompile',error);
  }
  signal.throwIfAborted();
}

async function warm({renderer,scene},stage,signal,camera,gl){
  const programs=new Set();
  function link(object){
    for(const material of renderer.compile(object,camera,scene)){
      const p=renderer.properties.get(material).currentProgram;
      if(p && p.isReady && p.getUniforms && p.getAttributes)programs.add(p);
    }
  }
  stage(link);
  const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  gl.flush();
  const until=performance.now()+135;
  try{
    while(fence && performance.now()<until){
      await pause();
      signal.throwIfAborted();
      if(gl.clientWaitSync(fence,0,0)!==gl.TIMEOUT_EXPIRED)break;
    }
  }finally{if(fence)gl.deleteSync(fence);}
  // Keep cancellation bounded even on a lost or heavily loaded context.
  while(programs.size && performance.now()<until){
    await pause();
    signal.throwIfAborted();
    if(gl.isContextLost())return;
    const start=performance.now();
    for(const p of programs){
      if(!p.isReady())continue;
      programs.delete(p);
      p.getUniforms();
      p.getAttributes();
      if(performance.now()-start>2)break;
    }
  }
}
