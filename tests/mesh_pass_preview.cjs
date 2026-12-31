// Approach a pass without opening its three terrain cells. Turn around
// with a pending or a finished panorama, then retry a failed preview.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,move,errors,snap})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  const id=await p.evaluate(()=>{
    const t=valley.S.photo.trail;
    // Reproduce a slow last visit without a ten-second cold download.
    t.actors.seconds=6;
    Object.defineProperty(navigator,'connection',{value:{saveData:true}});
    return t.stop(0,1).id;
  });
  let attempts=0,models=0,release;
  const gate=new Promise(resolve=>release=resolve);
  await p.route('**/api/worlds/'+id+'/world.json',async r=>{
    const n=++attempts;
    if(n===2)await gate;
    if(n===3)return r.abort('failed');
    await r.continue().catch(()=>{});
  });
  p.on('request',r=>{if(r.url().endsWith('/'+id+'/anim/walk.glb'))models++;});
  const inspect=()=>p.evaluate(()=>{
    const t=valley.S.photo.trail;
    return {preview:t.preview?.id,aborted:window.early?.aborted,disposed:window.retired,
      slots:[...t.allSlots()].length,cells:t.cells.size,waiting:run.waiting,hidden:run.hidden};
  });
  const out=()=>move('d','x',2.72),back=()=>move('a','x',.65);
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);await out();
    assert.equal(attempts,0);assert(!(await inspect()).preview);
    await back();await p.evaluate(()=>{navigator.connection.saveData=false;});
    await out();
    const held=await p.evaluate(async()=>{
      const pre=valley.S.photo.trail.preview;
      const data=await pre.ready;
      window.retired=0;window.early=pre.controller.signal;
      data.sky.addEventListener('dispose',()=>retired++);
      return data.id;
    });
    const first=await inspect();
    assert(first.preview===id && held===id && first.slots===3 && first.cells===3 && !models);
    await snap('approach');
    await back();
    const left=await inspect();
    assert(!left.preview && left.aborted && left.disposed===1);
    await out();await p.evaluate(()=>{window.early=valley.S.photo.trail.preview.controller.signal;});
    await back();release();
    const pending=await inspect();
    assert(!pending.preview && pending.aborted && pending.disposed===1);
    await out();
    assert.equal(await p.evaluate(()=>valley.S.photo.trail.preview.ready),null);
    assert.equal(models,0);assert.equal(attempts,3);
    await move('d','x',14);await move('d','x',31);
    const joined=await inspect();
    assert(await p.evaluate(k=>valley.S.photo.trail.active.id===k && !!valley.S.photo.trail.active.hero,id));
    assert.equal(attempts,4);assert.equal(models,1);
    assert(joined.slots===6 && !joined.waiting && !joined.hidden);
    console.log('preview',JSON.stringify({first,left,pending,joined,attempts,models}));
  }finally{release();await p.keyboard.up('Shift');}
  assert.deepEqual(errors.filter(e=>!e.includes('net::ERR_FAILED')),[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
