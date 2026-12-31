// Load, walk out and return in the same tab. The recorded actor must be
// usable while a worker runs. A failed worker must leave the GLB playable.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const id='efe37d174752';
const url=process.env.URL||'http://localhost:8124/';
(async()=>{
  const browser=await chromium.launch({headless:!process.env.HEADED,channel:'chromium',args:process.env.DISPLAY?
    ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const rows=[];
    const run=async mode=>{
      const p=await browser.newPage({viewport:{width:1040,height:640}});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      const cdp=await p.context().newCDPSession(p);
      await cdp.send('Network.enable');
      if(process.env.BEFORE)await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
      const source=mode==='before'?process.env.BEFORE:mode==='blocking'?process.env.BLOCKING:null;
      if(source)await p.route('**/js/*.js',route=>{
        const file=path.join(source,path.basename(route.request().url()));
        return fs.existsSync(file)?route.fulfill({path:file,contentType:'application/javascript'}):route.continue();
      });
      await p.addInitScript(mode=>{
        window.paints=0;
        window.Worker=class extends Worker{
          constructor(url,opts){
            if(String(url).endsWith('/coat-worker.js')){
              window.paints++;
              if(mode==='off')throw Error('No workers on this origin');
            }
            super(url,opts);
          }
        };
      },mode);
      await p.goto(url+'?explore=1');
      await p.waitForFunction(id=>window.valley?.studio.list.some(w=>w.id===id),id);
      await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:4000000,uploadThroughput:2000000});
      const load=async repeated=>{
        const r=await p.evaluate(async({id,mode})=>{
          const {studio,S}=valley,w=studio.list.find(w=>w.id===id);
          const start=performance.now(),opening=studio.enter(w);
          let ready,shown,paint,changed=0;
          do{
            await new Promise(requestAnimationFrame);
            const elapsed=performance.now()-start;
            if(elapsed>20000)throw Error('Slow load '+mode);
            if(S.photo?.id!==id || !S.photo.trail?.mesh)continue;
            ready??=elapsed;
            if(!S.photo.hero)continue;
            shown??=elapsed;
            const evidence=S.photo.hero.o.children[0].userData.coat;
            if(evidence){changed=evidence.changed;paint=elapsed;}
            if(mode==='off'||mode==='before')break;
          }while(!paint);
          await opening;
          return {ready,shown,paint,changed,workers:window.paints};
        },{id,mode});
        console.log(JSON.stringify({mode,repeated,...r}));
        assert(r.ready<=r.shown);
        if(mode==='off'||mode==='before')assert.equal(r.changed,0);
        else assert(r.changed>1000 && r.workers===1);
        if(repeated)assert.equal(r.paint,r.shown);
        rows.push({mode,repeated,...r});
      };
      await load(false);
      if(mode==='current' && !process.env.BEFORE){
        await p.keyboard.press('h');await p.waitForSelector('#title');
        await load(true);
      }
      assert.deepEqual(errors,[]);await p.close();
    };
    const modes=process.env.BEFORE?['before',...(process.env.BLOCKING?['blocking']:[]),'current']:['current','off'];
    for(let j=0;j<+(process.env.RUNS||1);j++){
      for(const mode of modes)await run(mode);
      modes.push(modes.shift());
    }
    for(const mode of modes){
      const series=rows.filter(v=>!v.repeated && v.mode===mode);
      const mid=field=>series.map(v=>v[field]).sort((a,b)=>a-b)[series.length>>1];
      console.log('median',mode,mid('ready'),mid('shown'),mid('paint'));
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
