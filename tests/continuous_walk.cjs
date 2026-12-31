// Exercise the older panorama gallery too. No virtual movement or direct scene
// changes are used. W stays pressed through every stop. S goes back twice.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
  const browser=await chromium.launch({channel:'chromium',args:process.env.DISPLAY
    ? ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']
    : ['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1024,height:640}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto((process.env.URL || 'http://localhost:8080/')+'#llama');
    await p.waitForFunction(()=>window.valley?.S.photo?.trail);
    const count=await p.evaluate(()=>valley.S.photo.trail.stops.length);
    assert(count>1);
    await p.keyboard.down('w');
    await p.evaluate(()=>{
      const {S,walker}=valley, trail=S.photo.trail, actor=S.photo.traveler;
      const log=window.tour={ids:[S.photo.id],frames:0,regressions:0,hidden:0,loss:0,
        maxCached:0,maxJump:0,waiting:0,forward:true};
      let z=walker.pos.z;
      function frame(){
        if(S.photo?.trail!==trail || !log.forward)return;
        const d=z-walker.pos.z;
        if(d<-.0001)log.regressions++;
        log.maxJump=Math.max(log.maxJump,Math.abs(d));
        if(!S.photo.hero || !actor.root.visible)log.hidden++;
        if(actor!==S.photo.traveler || !S.keys.has('KeyW'))log.loss++;
        if(!document.getElementById('trailNote').hidden)log.waiting++;
        log.frames++;log.maxCached=Math.max(log.maxCached,trail.cells.size);
        if(log.ids.at(-1)!==S.photo.id)log.ids.push(S.photo.id);
        z=walker.pos.z;requestAnimationFrame(frame);
      }
      frame();
    });
    await p.waitForFunction(n=>window.tour.ids.length>n,count,{timeout:count*20000});
    const log=await p.evaluate(()=>{window.tour.forward=false;return window.tour;});
    await p.keyboard.up('w');
    console.log(log);
    assert.equal(log.ids[0],log.ids.at(-1));assert.equal(new Set(log.ids).size,count);
    assert.equal(log.loss,0);assert.equal(log.regressions,0);assert.equal(log.hidden,0);
    assert(log.maxCached<=3);assert(log.maxJump<=.25);
    await p.keyboard.down('s');
    await p.waitForFunction(n=>valley.S.photo.trail.count>=n+2,count,{timeout:40000});
    await p.keyboard.up('s');
    assert.equal(await p.evaluate(()=>valley.S.photo.id),log.ids.at(-3));
    await p.click('#bBack');await p.waitForSelector('#title');
    assert.deepEqual(errors,[]);
    console.log('Continuous gallery walk passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
