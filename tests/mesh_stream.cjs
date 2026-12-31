// The local index responses are filtered in this browser only. The server,
// both real survey files, and the user's saved worlds are left untouched.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch({headless:!process.env.HEADED,channel:'chromium',args:process.env.DISPLAY?
    ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try {
    const page=await b.newPage({viewport:{width:1010,height:660}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    let paired=false, release;
    const latch=new Promise(ok=>release=ok), root=process.env.JOURNEY || 'ef6178930ef9';
    await page.route('**/api/worlds',async route=>{
      const response=await route.fetch();
      const all=await response.json();
      await route.fulfill({response,json:all.filter(w=>w.route===root && (paired||w.id===root))});
    });
    await page.route('**/api/worlds/*/around/pano.jpg',async route=>{
      if(!route.request().url().includes(root))await latch;
      await route.continue();
    });
    await page.goto((process.env.URL || 'http://localhost:8080/')+'#local-'+root);
    await page.waitForFunction(()=>window.valley?.S.photo?.trail?.mesh && valley.S.photo.loaded);
    assert(await page.evaluate(()=>{
      const t=valley.S.photo.trail;
      window.oldWalk=t;
      const {color,normal}=t.active.terrain.surface.geometry.attributes;
      window.solo=[color.array.slice(),normal.array.slice()];
      return t.hills.size===2 && t.slots.size===1 && document.querySelector('#route').hidden;
    }));
    await page.keyboard.down('Shift');await page.keyboard.down('w');
    await page.waitForFunction(()=>window.oldWalk.remaining()<=1.501);
    await page.waitForTimeout(260);
    assert(Math.abs(await page.evaluate(()=>window.oldWalk.remaining())-1.5)<.001);
    paired=true;
    await page.evaluate(()=>valley.studio.refresh());
    await page.waitForSelector('#trailNote');
    assert(await page.evaluate(()=>valley.S.keys.has('KeyW') && window.oldWalk.hills.size===2));
    release();
    await page.waitForFunction(()=>valley.S.photo.trail.count===1 && valley.S.photo.hero);
    await page.keyboard.up('w');await page.keyboard.up('Shift');
    // With more than two stops the far edge needs a new, independent
    // request. Check the hand-off now and the outer hill after it arrives.
    assert(await page.evaluate(()=>valley.S.photo.trail===window.oldWalk && oldWalk.slots.has(0) && oldWalk.slots.has(1)));
    await page.waitForFunction(()=>oldWalk.hills.size===0 && oldWalk.slots.size===3,null,{timeout:5000});
    await page.keyboard.down('s');await page.waitForFunction(()=>window.oldWalk.count===2);
    await page.keyboard.up('s');await page.waitForTimeout(150);
    paired=false;await page.evaluate(()=>valley.studio.refresh());
    assert(await page.evaluate(()=>window.oldWalk.hills.size===2 && window.oldWalk.slots.size===1));
    assert(await page.evaluate(()=>{
      const t=window.oldWalk;
      const {color,normal}=t.active.terrain.surface.geometry.attributes;
      return [color,normal].every((a,k)=>a.array.every((v,i)=>v===window.solo[k][i]));
    }),'Solo colours and normals should be restored after removing the neighbour');
    await page.click('#bBack');await page.waitForSelector('#title');
    assert(await page.evaluate(()=>window.oldWalk.closed && !window.oldWalk.cells.size && !window.oldWalk.hills.size));
    assert.deepEqual(errors,[]);console.log('Solo, delayed adjacent world, return, removal and cleanup passed');
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
