// Only directions above -0.07 in world Y contribute to the sky shader.
// Keep 9/16 of the original height, including a safety band down to -0.195.
// No visible texel is resized. A worker owns the full-size intermediate.
export const skyCoverage=9/16;

async function decode(blob){
  const image=await createImageBitmap(blob);
  try{
    const h=Math.ceil(image.height*skyCoverage);
    return await createImageBitmap(image,0,0,image.width,h,{imageOrientation:'flipY'});
  }finally{image.close();}
}

if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope){
  self.onmessage=async({data})=>{
    try{
      const {blob,limit}=data;
      const image=await decode(blob);
      const {width,height}=image;
      // Keep the staging buffer within 18 MiB per sky. Larger sources
      // retain the ordinary bitmap path and its original resolution.
      if(width<=limit && height<=limit && width*height<=4096*1152 && typeof OffscreenCanvas!=='undefined'){
        try{
          const canvas=new OffscreenCanvas(width,height);
          const ctx=canvas.getContext('2d',{willReadFrequently:true});
          ctx.drawImage(image,0,0);
          const pixels=new Uint8Array(ctx.getImageData(0,0,width,height).data.buffer);
          self.postMessage({width,height,pixels},[pixels.buffer]);
          image.close();return;
        }catch{ /* Keep the bitmap if an embedded canvas cannot read pixels. */ }
      }
      self.postMessage(image,[image]);
    }catch{self.postMessage(null);}
  };
}

export async function skyImage(blob,signal,limit=0){
  signal?.throwIfAborted();
  let worker;
  try{
    // One short-lived worker per sky also makes a cancelled preview cheap
    // to discard. Transfer ownership of the bitmap or its upload buffer.
    worker=new Worker(new URL('./sky-image.js',import.meta.url),{type:'module'});
    const image=await new Promise(resolve=>{
      const abort=()=>resolve(null);
      signal?.addEventListener('abort',abort,{once:true});
      worker.onmessage=({data})=>{signal?.removeEventListener('abort',abort);resolve(data);};
      worker.onerror=e=>{e.preventDefault();signal?.removeEventListener('abort',abort);resolve(null);};
      worker.postMessage({blob,limit});
    });
    if(image)return image;
  }catch{
    // Embedded browsers may disable workers even on a local origin.
  }finally{worker?.terminate();}
  signal?.throwIfAborted();
  return decode(blob);
}
