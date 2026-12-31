// Compare the worker's sky to the original full decode, then cancel real
// queued geometry both before and after collision construction.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S}=valley,t=S.photo.trail;
    const {skyImage,skyCoverage}=await import('./js/sky-image.js');
    const {Terrain}=await import('./js/terrain.js');
    const {Preparation}=await import('./js/preparation.js');
    const blob=await (await fetch('api/worlds/'+t.base.id+'/around/pano.jpg')).blob();
    const old=await createImageBitmap(blob,{imageOrientation:'flipY'});
    const w=old.width,h=Math.ceil(old.height*skyCoverage);
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    function pixels(image){
      ctx.drawImage(image,0,h-image.height);
      return ctx.getImageData(0,0,w,h).data;
    }
    const before=pixels(old),out={w,h,bytes:before.length,worker:0,fallback:0,aborted:0,disposed:0,finished:0};
    old.close();
    const compare=(image,kind)=>{
      if(image.width!==w || image.height!==h)throw Error('Sky size');
      const after=pixels(image);
      for(let i=0;i<before.length;i++)if(before[i]!==after[i])out[kind]++;
    };
    compare(t.base.r.sky.image,'worker');
    const data=await skyImage(blob,undefined,w);
    if(data.width!==w || data.height!==h || data.pixels.length!==before.length)throw Error('Missing sky bytes');
    out.mismatch=0;
    for(let i=0;i<before.length;i++)if(before[i]!==data.pixels[i])out.mismatch++;
    const limited=await skyImage(blob,undefined,w-1);
    compare(limited,'fallback');limited.close();
    const next=t.slots.get(1).cell;
    out.asleep=!!next.r.source?.blob && !next.r.sky && !next.r.source.pending;
    const {loadSky}=await import('./js/sky-texture.js');
    const source=await loadSky('api/worlds/'+t.base.id+'/',t.base.info.landscape,undefined,w);
    const wait=async()=>{
      const start=performance.now();
      while(!source.texture){
        if(performance.now()-start>4000)throw Error('Sky decode timeout');
        await new Promise(done=>setTimeout(done,12));
      }
      return source.texture;
    };
    source.request();
    const first=source.pending;
    source.request();
    out.shared=source.pending===first;
    source.release();source.request();
    const skyTexture=await wait();
    out.neighbour=first.signal.aborted && !!skyTexture.isDataTexture &&
      skyTexture.image.width===w && skyTexture.image.height===h && skyTexture.generateMipmaps;
    if(!skyTexture.image.data.every((v,i)=>before[i]===v))throw Error('Scene texture drift');
    out.recycled=0;
    skyTexture.addEventListener('dispose',()=>out.recycled++);
    source.release();source.request();
    const second=await wait();
    second.addEventListener('dispose',()=>out.recycled++);
    if(second===skyTexture || !second.image.data.every((v,i)=>before[i]===v))throw Error('Stale sky');
    source.dispose();source.dispose();source.request();
    out.closed=!source.blob && !source.pending && !source.texture;
    out.linked=0;
    for(const tile of t.valley.canopy.tiles.values()){
      if(!tile.solid)continue;
      const uniforms=t.renderer.properties.get(tile.solid.material).uniforms;
      if(!uniforms?.patchCentre)continue;
      const {x,y}=uniforms.patchCentre.value;
      if(x!==tile.x || y!==tile.z || uniforms.arrival.value!==tile.born)throw Error('Misplaced approach');
      if(tile.row || tile.col)out.linked++;
    }
    const Worker=window.Worker;
    try{
      window.Worker=undefined;
      const fallback=await skyImage(blob);
      compare(fallback,'fallback');fallback.close();
    }finally{window.Worker=Worker;}
    const pending=new AbortController();
    const sky=skyImage(blob,pending.signal);
    pending.abort();
    await sky.catch(e=>{if(e.name==='AbortError')out.aborted++;else throw e;});
    const q=new Preparation();
    for(const cancel of ['ground','rocks','wire','bvh','paths','instances','ridge-points','ridge-faces']){
      const controller=new AbortController();
      // Stop between deterministic yields, including the very last
      // slice. A microtask from inside the last slice can run too late.
      const steps=Terrain.prepare(t.base.info.landscape,t.vision,12);
      let current;
      do{
        current=steps.next();
        if(current.done)throw Error('Missing '+cancel);
      }while(current.value!==cancel);
      const dispose=Terrain.prototype.dispose;
      Terrain.prototype.dispose=function(){out.disposed++;dispose.call(this);};
      try{
        const work=q.run(steps,controller.signal);
        controller.abort();
        await work.then(()=>out.finished++,e=>{if(e.name==='AbortError')out.aborted++;else throw e;});
      }finally{Terrain.prototype.dispose=dispose;}
    }
    const renderer=t.renderer;
    if(renderer.extensions.has('KHR_parallel_shader_compile')){
      const controller=new AbortController(),compile=renderer.compile;
      out.released=0;
      renderer.compile=function(object,...args){
        const result=compile.call(this,object,...args);
        if(object.name==='Distant structures'){
          for(const part of [object.geometry,object.material])
            part.addEventListener('dispose',()=>out.released++);
          queueMicrotask(()=>controller.abort());
        }
        return result;
      };
      try{
        await t.ready(t.base.info.landscape,12,controller.signal).then(terrain=>{
          terrain.dispose();throw Error('Cancelled patch was returned');
        },e=>{if(e.name!=='AbortError')throw e;});
      }finally{renderer.compile=compile;}
    }
    const {prepareDraw}=await import('./js/prepare-draw.js');
    const limitedRenderer={extensions:{has:()=>false},properties:{get(){}},
      compile(){throw Error('Renderer requires synchronous compile');}};
    await prepareDraw({renderer:limitedRenderer,walkCamera:t.walkCamera},null,new AbortController().signal);
    const terrain=await q.run(Terrain.prepare(t.base.info.landscape,t.vision,12),new AbortController().signal);
    const live=t.base.terrain.surface.geometry.attributes.position.array;
    out.identical=terrain.surface.geometry.attributes.position.array.every((v,i)=>v===live[i]);
    const range=terrain.stagedRidge.geometry,original=t.base.ridge.geometry;
    out.match=['position','color'].every(k=>{
      const a=range.attributes[k].array,b=original.attributes[k].array;
      return a.length===b.length && a.every((v,i)=>v===b[i]);
    }) && JSON.stringify(range.userData.crests)===JSON.stringify(original.userData.crests);
    out.vertices=range.attributes.position.count;
    out.retired=0;
    for(const part of [range,terrain.stagedRidge.material])part.addEventListener('dispose',()=>out.retired++);
    terrain.dispose();
    out.queued=q.queue.length;
    return out;
  });
  console.log(JSON.stringify(m),errors);
  assert.equal(m.worker+m.fallback+m.mismatch,0);
  assert(m.asleep && m.shared && m.neighbour && m.closed);assert.equal(m.recycled,2);
  if(m.released!==undefined){assert.equal(m.released,2);assert(m.linked>0);}
  assert.equal(m.aborted,9);assert.equal(m.disposed,8);assert(m.identical);
  assert(m.match && m.vertices>10000);assert.equal(m.retired,2);
  assert.equal(m.queued+m.finished,0);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
