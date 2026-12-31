// Follow the same climb and return with real keys. Count decoded skies
// separately from both compressed downloads and the initial bitmap.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const laps=Number(process.env.LAPS||1),old=!!process.env.BASELINE;
play('db4d96dfd79d','ridge',async({p,move,turn,snap,errors})=>{
  const client=await p.context().newCDPSession(p);
  await p.evaluate(()=>{
    const {S,walker}=valley,t=S.photo.trail;
    const u=t.sky.material.uniforms;
    const q=window.skyStats={frames:0,missing:0,usedAfterFree:0,disposed:0,created:0,
      maxPixels:0,peak:0,maxStep:0,ground:0,delay:0,transitions:[],unready:0};
    const seen=new WeakSet(),freed=new WeakSet();
    let previous=t.lightColumn;
    function tick(){
      if(S.photo?.trail!==t)return;
      q.frames++;
      const {x,y,z}=walker.pos;
      if(!t.slotAt(x,z))q.missing++;
      q.ground=Math.max(q.ground,Math.abs(t.heightAt(x,z)-y));
      q.maxStep=Math.max(q.maxStep,Math.abs(previous-t.lightColumn));previous=t.lightColumn;
      q.delay=Math.max(q.delay,Math.abs(t.lightColumn-valley.THREE.MathUtils.smoothstep((x-t.zero.x)/58,.31,.69)));
      if(t.active.id!==q.transitions.at(-1))q.transitions.push(t.active.id);
      let bytes=0;
      for(const c of t.cells.values()){
        const sky=c.r.sky;
        if(!sky || sky===t.base.r.sky)continue;
        bytes+=sky.image.data?.byteLength||0;
        if(seen.has(sky))continue;
        seen.add(sky);q.created++;
        sky.addEventListener('dispose',()=>{freed.add(sky);q.disposed++;});
      }
      for(const slot of [u.a,u.b,u.sideA,u.sideB]){
        const sky=slot.value;
        if(!sky?.isTexture || !(sky.image?.width>1))q.unready++;
        if(freed.has(sky))q.usedAfterFree++;
      }
      q.maxPixels=Math.max(q.maxPixels,bytes);
      q.peak=Math.max(q.peak,[...t.allSlots()].length);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const report=async label=>{
    if(process.env.MEMORY)await client.send('HeapProfiler.collectGarbage');
    const {backingStorageSize,usedSize}=await client.send('Runtime.getHeapUsage');
    const m=await p.evaluate(()=>{
      const {S,walker}=valley,t=S.photo.trail,r=t.renderer;
      const cells=[...t.cells.values()];
      return {x:walker.pos.x-t.zero.x,slots:[...t.allSlots()].length,cells:cells.length,
        queued:t.preparation.queue.length,active:t.active.id,
        pixels:cells.reduce((n,c)=>n+(c.r.sky?.image.data?.byteLength||0),0),
        packed:cells.reduce((n,c)=>n+(c.r.source?.blob?.size||0),0),
        ...r.info.memory,programs:r.info.programs.length};
    });
    console.log(label,JSON.stringify({...m,backingStorageSize,usedSize}));return m;
  };
  const start=await report('start');
  try{
    await p.keyboard.down('Shift');await move('s','z',2.22);
    for(let i=0;i<laps;i++){
      await move('d','x',8.15);
      await p.waitForFunction(()=>[...valley.S.photo.trail.allSlots()].length===6);
      const edge=await report('edge');
      await move('d','x',20.35);
      await report('ridge');
      if(!i)await snap('east');
      await move('d','x',31.8);
      const far=await report('far');
      if(!i){await turn(Math.PI/2);await snap('reverse');await turn(-Math.PI/2);}
      assert.notEqual(far.active,start.active);
      await move('a','x',17);
      await move('a','x',.42);
      await p.waitForTimeout(1100);
      const back=await report('back');
      assert.equal(back.slots,3);assert.equal(back.active,start.active);
      if(!old){assert.equal(edge.pixels,0);assert.equal(back.pixels,0);}
    }
  }finally{await p.keyboard.up('Shift');}
  await p.keyboard.press('h');await p.waitForSelector('#title');
  const q=await p.evaluate(()=>({...skyStats,waits:run.waiting,hidden:run.hidden,blocked:run.blocked}));
  console.log('summary',JSON.stringify(q),errors);
  assert.equal(q.unready+q.usedAfterFree+q.waits+q.hidden+q.blocked+q.missing,0);
  assert.equal(q.peak,6);assert.equal(q.transitions.length,2*laps+1);
  assert(q.ground<1e-5 && q.maxStep<.051);
  assert.equal(q.disposed,q.created);
  if(!old)assert(q.maxPixels>0 && q.maxPixels<=18*1024*1024);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
