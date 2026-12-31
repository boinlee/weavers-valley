// Let the GLB body begin arriving, leave the pass, then run back to it.
// The same six pieces of land must survive the cancelled request.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,move,state,snap,errors})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  const client=await p.context().newCDPSession(p);
  const actor=await p.evaluate(()=>valley.S.photo.trail.stop(0,1).id);
  const attempts=new Map();
  client.on('Network.requestWillBeSent',e=>{
    if(e.request.url.endsWith('/'+actor+'/anim/walk.glb'))
      attempts.set(e.requestId,{bytes:0,wire:0,done:false,aborted:false});
  });
  client.on('Network.dataReceived',e=>{
    const m=attempts.get(e.requestId);
    if(m){m.bytes+=e.dataLength;m.wire+=e.encodedDataLength;}
  });
  client.on('Network.loadingFinished',e=>{
    const m=attempts.get(e.requestId);
    if(m)m.done=true;
  });
  client.on('Network.loadingFailed',e=>{
    const m=attempts.get(e.requestId);
    if(m)m.aborted=e.canceled || e.errorText==='net::ERR_ABORTED';
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);await move('d','x',14);
    await p.waitForFunction(()=>[...valley.S.photo.trail.allSlots()].length===6);
    await p.evaluate(id=>{
      const t=valley.S.photo.trail,c=t.cells.get(id);
      window.detourState={c,terrain:c.terrain,source:c.r.source,count:0};
      const publish=t.attach;
      t.attach=function(cell,...args){
        if(cell.id===id)detourState.count++;
        return publish.call(this,cell,...args);
      };
    },actor);
    await client.send('Network.enable');
    await client.send('Network.setCacheDisabled',{cacheDisabled:true});
    await client.send('Network.emulateNetworkConditions',{offline:false,latency:55,
      downloadThroughput:500000,uploadThroughput:1500000});
    await move('d','x',22.4);
    const first=[...attempts.values()][0],turn=first.wire;
    console.log('outbound',JSON.stringify(first),(await state()).x);
    await move('a','x',15.2);
    const report=()=>p.evaluate(id=>{
      const t=valley.S.photo.trail,q=window.detourState,c=t.cells.get(id);
      return {mounted:q.c===c && q.terrain===c?.terrain && q.source===c?.r.source,
        tiles:[...t.allSlots()].length,count:q.count,ready:!!c?.hero,active:t.active.id,
        queued:t.pending.has(id),waiting:run.waiting,hidden:run.hidden};
    },actor);
    const away=await report();
    console.log('retreat',JSON.stringify({away,first,afterTurn:first.wire-turn}));
    assert(away.mounted && away.tiles===6 && away.queued && !away.ready && !away.count);
    assert(first.aborted && !first.done && first.wire>0 && first.wire<1400000);
    assert.equal(attempts.size,1);
    await snap('turn');
    await client.send('Network.emulateNetworkConditions',{offline:false,latency:0,
      downloadThroughput:-1,uploadThroughput:-1});
    await move('d','x',31.3);
    const back=await report();
    console.log('revisit',JSON.stringify({back,requests:[...attempts.values()]}));
    assert(back.ready && back.active===actor && back.mounted && back.count===1 && !back.queued);
    assert.equal(attempts.size,2);
    assert([...attempts.values()][1].done);
    assert.equal(back.waiting+back.hidden,0);
    await snap('revisit');
    await move('a','x',16);await move('a','x',.7);
    assert(await p.evaluate(()=>valley.S.photo.trail.columns.size===1 && !valley.S.photo.trail.actors.jobs.size));
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
