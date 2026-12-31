// Approach twice, turn back before the pass, then retry after a failed preview.
// Only the third local area's network timing changes in this isolated tab.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const third='efe37d174752';
let attempts=0,actors=0,release;
const gate=new Promise(done=>release=done);
async function prepare(p){
  await limitFrames(p,30);
  await p.route('**/api/worlds/'+third+'/anim/walk.glb*',async route=>{actors++;await route.continue();});
  await p.route('**/api/worlds/'+third+'/world.json*',async route=>{
    const n=++attempts;
    if(n===2)await gate;
    if(n===3)return route.abort('failed');
    await route.continue().catch(()=>{});
  });
}
play('ef6178930ef9','ridge',async({p,move,state,errors})=>{
  await p.keyboard.down('Shift');
  const preview=()=>p.evaluate(async()=>{
    const t=valley.S.photo.trail,pre=t.preview;
    if(!pre)throw Error('Missing preview');
    const data=await pre.ready;
    if(data){
      window.closedSky=0;
      data.sky.addEventListener('dispose',()=>window.closedSky++);
    }
    return {id:pre.id,ok:!!data,slots:t.slots.size,loaded:t.cells.has(pre.id)};
  });
  const report=()=>p.evaluate(()=>{
    const t=valley.S.photo.trail;
    return {cancel:!t.preview,disposed:window.closedSky,aborted:window.savedSignal?.aborted,
      slots:t.slots.size,cache:t.cells.size,waiting:t.waiting};
  });
  try{
    await move('w','z',-6.3);
    const cached=await preview();console.log('prepared',cached);
    assert(cached.id===third && cached.ok && !cached.loaded && actors===0 && cached.slots===3);
    await move('s','z',-2.35);
    let r=await report();console.log('returned',r);
    assert(r.cancel && r.disposed===1 && r.slots===3 && actors===0);
    await move('w','z',-6.5);
    await p.evaluate(()=>{window.savedSignal=valley.S.photo.trail.preview.controller.signal;});
    await move('s','z',-2.25);
    release();r=await report();console.log('aborted',r);
    assert(r.aborted && r.cancel && r.disposed===1 && actors===0);
    await move('w','z',-6.45);
    const failed=await preview();console.log('failed',failed);
    assert(!failed.ok && !failed.loaded && actors===0);
    await move('w','z',-15.5);
    await p.waitForFunction(id=>valley.S.photo.trail.cells.get(id)?.hero,third,{timeout:4500});
    console.log('retried',await report(),attempts,actors,errors);
    assert.equal((await state()).index,1);
    assert(attempts===4 && actors===1);
    assert.equal(await p.evaluate(()=>window.run.waiting),0);
    assert.deepEqual(errors.filter(s=>!s.includes('net::ERR_FAILED')),[]);
  }finally{release();await p.keyboard.up('Shift');}
},prepare).catch(e=>{console.error(e);process.exitCode=1;});
