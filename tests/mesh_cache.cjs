// Re-enter the same neighbourhood in the same browser. Use CDP to count
// revalidated bytes without intercepting requests or disabling the HTTP cache.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const b=await chromium.launch({headless:!process.env.HEADED,channel:'chromium',args:process.env.DISPLAY?
    ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const p=await b.newPage({viewport:{width:1112,height:720}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const c=await p.context().newCDPSession(p);
    await c.send('Network.enable');
    const rate=Number(process.env.MBPS);
    if(rate>0)await c.send('Network.emulateNetworkConditions',{offline:false,latency:25,
      downloadThroughput:rate*125000,uploadThroughput:rate*125000});
    let rows=new Map(),status=new Map();
    c.on('Network.responseReceivedExtraInfo',e=>status.set(e.requestId,e.statusCode));
    c.on('Network.responseReceived',e=>{
      if(/\/api\/worlds\/[^/]+\/(world.json|around\/pano.jpg|anim\/walk.glb)$/.test(e.response.url)){
        rows.set(e.requestId,{url:e.response.url.split('/worlds/')[1],status:e.response.status});
      }
    });
    c.on('Network.loadingFinished',e=>{const r=rows.get(e.requestId);if(r)r.bytes=e.encodedDataLength;});
    async function visit(warm){
      rows=new Map();status=new Map();
      const at=Date.now();
      await p.goto((process.env.URL||'http://localhost:8097/')+'#local-ef6178930ef9');
      await p.waitForFunction(()=>window.valley?.S.photo?.trail?.slots?.size===3 &&
        [...valley.S.photo.trail.slots.values()].every(s=>s.cell.hero));
      const ready=Date.now()-at;
      await p.waitForTimeout(350);
      const measured=[...rows].map(([key,v])=>({...v,status:status.get(key)??v.status}));
      const bytes=measured.reduce((n,v)=>n+v.bytes,0);
      console.log(JSON.stringify({warm,ready,bytes,measured}));
      assert.equal(measured.length,9);
      if(!warm)await p.goto('about:blank');
      return {bytes,measured};
    }
    const cold=await visit(false),warm=await visit(true);
    assert(cold.bytes>1000000);
    if(!process.env.BASELINE){
      assert(warm.bytes<.01*cold.bytes);
      assert(warm.measured.every(r=>r.status===304||r.bytes===0));
    }
    // REPEATS takes snapshots at the same boundary, after the offscreen
    // column has retired. Only this diagnostic tab requests collection.
    const repeats=Number(process.env.REPEATS||1);
    if(process.env.CROSS || repeats>1){
      const back=await p.evaluate(()=>valley.S.photo.trail.slots.get(-1).cell.id);
      const cross=async (key,index)=>{
        rows.clear();status.clear();
        await p.keyboard.down('Shift');await p.keyboard.down(key);
        try{await p.waitForFunction(i=>valley.S.photo.trail.index===i,index);}
        finally{await p.keyboard.up(key);await p.keyboard.up('Shift');}
        await p.waitForFunction(()=>valley.S.photo.trail.slots.size===3 &&
          [...valley.S.photo.trail.slots.values()].every(s=>s.cell.hero));
        await p.waitForTimeout(200);
        const entries=[...rows].map(([id,row])=>({...row,status:status.get(id)??row.status}));
        console.log('walking',index,JSON.stringify(entries));
        return entries;
      };
      for(let i=0;i<repeats;i++){
        await cross('w',1);
        const restored=await cross('s',0);
        assert.equal(restored.length,3);
        assert(restored.every(r=>r.url.startsWith(back+'/')));
        if(!process.env.BASELINE)assert(restored.every(r=>r.status===304||r.bytes===0));
        if(repeats===1)continue;
        await c.send('HeapProfiler.collectGarbage');
        const usage=await c.send('Runtime.getHeapUsage');
        const snapshot=await p.evaluate(()=>{
          const t=valley.S.photo.trail,info=t.renderer.info,cells=[...t.cells.values()];
          return {cells:cells.length,tiles:t.valley.canopy.tiles.size,programs:info.programs.length,
            ...info.memory,skyBytes:cells.reduce((n,x)=>n+(x.r.sky?.image.data?.byteLength||0),0),
            staged:cells.filter(x=>x.terrain.stagedStructures || x.terrain.stagedRidge).length,
            queued:t.preparation.queue.length,hidden:!t.photo.traveler.root.visible};
        });
        console.log('memory',JSON.stringify({i,...snapshot,...usage}));
        assert.equal(snapshot.staged+snapshot.queued,0);assert(!snapshot.hidden);
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
