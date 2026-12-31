// Run with the camera looking over the saddle. Isolate the pixels of
// the next animal within one pose without moving a light or a shadow.
// FIRST=1 uses the walker's eye, WEST=1 takes the opposite slope. For a
// sudden slowdown set BYTES=500000 and optionally NO_HINT=1. GPU readback
// affects frame times, so use mesh_actor_stream for timing comparisons.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict'),sign=process.env.WEST?-1:1;
const rate=Number(process.env.BYTES||0);
play('db4d96dfd79d','ridge',async({p,turn,move,snap,errors})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  const client=await p.context().newCDPSession(p);
  if(rate){
    await client.send('Network.enable');await client.send('Network.setCacheDisabled',{cacheDisabled:true});
  }
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);await turn(-sign*Math.PI/2);
    if(process.env.FIRST){
      await p.keyboard.press('v');
      await p.waitForFunction(()=>!valley.S.third);
    }
    await p.evaluate(sign=>{
      const {S,walker,THREE:T,app:{renderer,camera}}=valley,t=S.photo.trail;
      const target=t.stop(t.index,sign).id;
      const width=472,height=296,bins=width*height*4;
      const buffer=new T.WebGLRenderTarget(width,height,{stencilBuffer:true});
      buffer.texture.colorSpace=T.SRGBColorSpace;
      const on=new Uint8Array(bins),off=new Uint8Array(bins);
      const read=data=>{
        renderer.render(t.scene,camera);
        renderer.readRenderTargetPixels(buffer,0,0,width,height,data);
      };
      const x=()=>sign*(walker.pos.x-t.zero.x);
      const q=window.pixels={target,ready:null,samples:[],ground:0,count:0,cross:null};
      const attach=t.attach;
      t.attach=function(cell,...args){
        const val=attach.call(this,cell,...args);
        if(cell.id===target)q.ready=x();
        return val;
      };
      let next=28.5;
      function tick(){
        const at=x();
        if(!q.cross && t.active.id===target)q.cross={at,ready:!!t.active.hero};
        if(t!==S.photo?.trail || at>=56.35 || q.done){
          q.done=true;t.attach=attach;buffer.dispose();return;
        }
        q.ground=Math.max(q.ground,Math.abs(walker.pos.y-t.heightAt(walker.pos.x,walker.pos.z)));
        q.count++;
        if(at>=next){
          next=at+.29;
          const h=t.cells.get(target)?.hero;
          if(h?.o.visible){
            const old=renderer.getRenderTarget(),shadows=renderer.shadowMap.autoUpdate;
            try{
              renderer.shadowMap.autoUpdate=false;renderer.setRenderTarget(buffer);read(on);
              h.o.visible=false;read(off);
            }finally{h.o.visible=true;renderer.shadowMap.autoUpdate=shadows;renderer.setRenderTarget(old);}
            let n=0,peak=0;
            for(let i=0;i<bins;i+=4){
              const d=Math.max(Math.abs(on[i]-off[i]),Math.abs(on[i+1]-off[i+1]),Math.abs(on[i+2]-off[i+2]));
              if(d>=5)n++;
              peak=Math.max(peak,d);
            }
            q.samples.push([at,n,peak]);
          }
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    },sign);
    await p.keyboard.down('w');
    try{
      const pass=n=>p.waitForFunction(([s,n])=>s*(valley.walker.pos.x-valley.S.photo.trail.zero.x)>=n,[sign,n],{timeout:21000});
      if(rate){
        await pass(14);
        await client.send('Network.emulateNetworkConditions',{offline:false,latency:55,downloadThroughput:rate,uploadThroughput:1500000});
      }
      await pass(56.65);
    }finally{await p.keyboard.up('w');}
    await snap('foot');
    const result=await p.evaluate(()=>({q:pixels,waiting:run.waiting,hidden:run.hidden}));
    const {q}=result,first=q.samples.find(row=>row[1]>=3);
    const peak=Math.max(...q.samples.map(row=>row[1]));
    console.log('pixels',JSON.stringify({...result,q:{...q,samples:q.samples.length},first,peak},(_,v)=>typeof v==='number'?+v.toFixed(4):v));
    assert(q.cross && q.done && q.ready && first && !result.waiting && !result.hidden && q.ground<1e-5);
    assert(q.samples.length>=14 && first[0]>q.ready+.6 && q.samples[0][1]===0);
    assert(peak>20);
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},async p=>{
  await limitFrames(p,30);
  if(process.env.NO_HINT)await p.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:undefined}));
}).catch(e=>{console.error(e);process.exitCode=1;});
