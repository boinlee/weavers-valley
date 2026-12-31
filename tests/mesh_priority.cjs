// Delay the first actor past a real boundary crossing. Both neighbours
// still need their ground, and the actor must be present when we return.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,
    args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:990,height:650}});
    const errors=[],requests=[];
    p.on('pageerror',e=>errors.push(e.message));
    const root='ef6178930ef9';
    let release;
    const latch=new Promise(resolve=>release=resolve);
    await p.route('**/anim/walk.glb*',async req=>{
      const id=req.request().url().split('/').at(-3);
      requests.push(id);
      if(id===root)await latch;
      await req.continue();
    });
    await p.goto((process.env.URL||'http://localhost:8095/')+'#local-'+root);
    await p.waitForFunction(()=>window.valley?.S.photo?.trail?.slots?.size===3);
    console.log('walkable',requests.slice());assert.deepEqual(requests,[root]);
    await p.keyboard.down('Shift');await p.keyboard.down('w');
    await p.waitForFunction(()=>valley.S.photo.trail.index===1 && valley.S.photo.hero);
    await p.keyboard.up('w');
    const before=await p.evaluate(()=>valley.S.photo.id);
    release();await p.waitForFunction(()=>valley.S.photo.loaded);
    assert.equal(await p.evaluate(()=>valley.S.photo.id),before);
    await p.keyboard.down('s');await p.waitForFunction(()=>valley.S.photo.trail.index===0);
    await p.keyboard.up('s');await p.keyboard.up('Shift');await p.waitForTimeout(150);
    const state=await p.evaluate(()=>{
      const p=valley.S.photo;
      return {id:p.id,actor:!!p.hero?.o.visible,correct:p.hero===p.trail.base.hero,waiting:p.trail.waiting};
    });
    console.log('returned',state,requests,errors);
    assert.equal(state.id,root);assert(state.actor && state.correct && !state.waiting);
    assert.equal(requests.filter(x=>x===root).length,1);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
