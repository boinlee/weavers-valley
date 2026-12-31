// Break the first fetch in a real climb. A failed retry must not keep
// spinning or take down the six walkable patches around the saddle.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fails=process.env.TWICE?2:1;
play('db4d96dfd79d','ridge',async({p,move,snap,errors})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  const actor=await p.evaluate(()=>valley.S.photo.trail.stop(0,1).id);
  const when=[];
  await p.route('**/api/worlds/'+actor+'/anim/walk.glb',async route=>{
    when.push(Date.now());
    if(when.length<=fails)return route.abort('connectionreset');
    await route.continue();
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);await move('d','x',14);
    await p.waitForFunction(id=>valley.S.photo.trail.cells.has(id),actor);
    await p.evaluate(id=>{
      const t=valley.S.photo.trail,c=t.cells.get(id);
      window.survey={c,ground:c.terrain,sky:c.r.source};
    },actor);
    await move('d','x',31.3);
    await p.waitForFunction(id=>!valley.S.photo.trail.pending.has(id),actor);
    const summary=()=>p.evaluate(()=>{
      const t=valley.S.photo.trail,c=t.active,q=window.survey;
      return {id:c.id,ready:!!c.hero,tiles:[...t.allSlots()].length,
        same:c===q.c && q.ground===c.terrain && q.sky===c.r.source,
        pending:t.pending.has(c.id),hidden:run.hidden,waiting:run.waiting};
    });
    const result=await summary();
    console.log('cross',JSON.stringify({result,attempts:when.length,retry:when[1]-when[0]}));
    assert.equal(result.id,actor);assert.equal(result.ready,fails===1);
    assert(result.same && result.tiles===6 && !result.hidden && !result.waiting && !result.pending);
    assert(when[1]-when[0]>350);
    await snap('cross');
    if(fails===2)await p.waitForTimeout(3100);
    assert.equal(when.length,2);
    await move('a','x',16);await move('a','x',1.6);
    if(fails===2){
      await move('d','x',16);await move('d','x',31.3);
      const back=await summary();
      console.log('revisit',JSON.stringify({back,attempts:when.length}));
      assert(back.ready && !back.same && !back.hidden && !back.waiting && !back.pending);
      assert.equal(when.length,3);
    }
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors.filter(e=>!e.includes('net::ERR_CONNECTION_RESET')),[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
