// Alternate order, with the same bandwidth, action, clip and viewport.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:8080/';

async function run(browser, source) {
  const context = await browser.newContext({ viewport:{width:1040,height:640}, reducedMotion:'reduce' });
  try {
    const p = await context.newPage();
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const cdp=await context.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
    await p.goto(url+(source?'?source=1':''));
    await p.waitForFunction(()=>window.valley?.studio.list.some(w=>w.mesh));
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:4000000,uploadThroughput:2000000});
    const result=await p.evaluate(async id=>{
      const app=valley;
      const w=id?app.studio.list.find(w=>w.id===id):app.studio.list.find(w=>w.mesh&&w.stop===0);
      if(!w)throw new Error('Need an existing converted journey');
      const path='/api/worlds/'+w.id+'/';
      const start=performance.now();
      const stage=app.studio.enter(w);
      let ready,loaded;
      while(!loaded){
        await new Promise(requestAnimationFrame);
        if(!ready&&app.S.photo?.id===w.id && (app.walker.free?.wall||app.S.photo.trail?.mesh)) ready=performance.now();
        if(ready&&app.S.photo?.loaded) loaded=performance.now();
        if(performance.now()-start>60000)throw new Error('Loading timed out');
      }
      await stage;
      const resources=performance.getEntriesByType('resource').filter(r=>r.startTime>=start && r.name.includes(path) && !/\.(mp4|mov|webm|jpg\?v=.*)$/i.test(r.name));
      const assets=resources.map(r=>[r.name.split(path)[1],r.encodedBodySize]);
      return {ready:(ready-start)/1000,full:(loaded-start)/1000,bytes:assets.reduce((a,x)=>a+x[1],0),
        assets,mesh:!!app.S.photo.trail?.mesh,hero:!!app.S.photo.hero};
    },process.env.JOURNEY);
    assert.equal(result.mesh,!source);assert.ok(result.hero);assert.deepEqual(errors,[]);
    if(!source)assert(result.assets.every(([x])=>!x.endsWith('.spz')&&!x.endsWith('.ply')));
    return result;
  } finally { await context.close(); }
}

(async()=>{
  const browser=await chromium.launch({channel:'chromium',args:process.env.DISPLAY
    ?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  const results=[[],[]];
  try{
    for(let i=0;i<Number(process.env.RUNS||5);i++)for(const source of (i%2?[false,true]:[true,false])){
      const result=await run(browser,source);
      console.log(JSON.stringify(result));
      results[Number(result.mesh)].push(result);
    }
    for(const rows of results){
      const med=key=>{const seq=rows.map(r=>r[key]).sort((a,b)=>a-b);return seq[Math.floor(seq.length/2)];};
      console.log('median',JSON.stringify({mesh:rows[0].mesh,runs:rows.length,ready:med('ready'),full:med('full'),bytes:med('bytes')}));
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
