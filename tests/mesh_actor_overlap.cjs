// A cached GLB can finish before a busy renderer has prepared the saddle.
// Leave the area halfway through, then come back to the same survey.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');

play('efe37d174752','tree',async({p,move,turn,snap,errors})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  await p.evaluate(()=>{
    const t=valley.S.photo.trail,target=t.stop(t.index,1).id;
    const stats=window.cross={target,tries:0,body:0,builds:0,aborts:0,dispose:0,visible:0,early:0};
    const original=t.ready,attach=t.attach,send=window.fetch;
    t.ready=async function(data,fps,signal){
      if(t.pending.get(target)?.signal!==signal)return original.call(this,data,fps,signal);
      stats.builds++;
      const terrain=await original.call(this,data,fps,signal);
      const release=terrain.dispose;
      terrain.dispose=function(){stats.dispose++;return release.call(this);};
      if(!signal.aborted)await new Promise(resolve=>{
        window.allow=resolve;
        signal.addEventListener('abort',()=>{stats.aborts++;resolve();},{once:true});
      });
      return terrain;
    };
    window.fetch=async function(url,...args){
      if(!String(url).endsWith('/'+target+'/anim/walk.glb'))return send.call(this,url,...args);
      stats.tries++;
      const res=await send.call(this,url,...args),read=res.arrayBuffer;
      res.arrayBuffer=async function(){
        const bytes=await read.call(this);stats.body++;
        if(!t.cells.has(target))stats.early++;
        return bytes;
      };
      return res;
    };
    t.attach=function(cell,...args){
      if(cell.id===target)stats.visible++;
      return attach.call(this,cell,...args);
    };
    // Model a previously slow transfer followed by a warm local response.
    t.actors.seconds=7;
  });
  const summary=()=>p.evaluate(()=>{
    const t=valley.S.photo.trail,id=cross.target,c=t.cells.get(id);
    return {...cross,mounted:!!c,ready:!!c?.hero,pending:t.pending.has(id),
      job:[...t.actors.jobs].some(j=>j.id===id),columns:t.columns.size,
      waiting:run.waiting,hidden:run.hidden,here:t.active.id};
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);await move('d','x',11.2);
    await p.waitForFunction(()=>window.allow && cross.body===1,null,{timeout:4000});
    const before=await summary();console.log('before',JSON.stringify(before));
    assert(before.pending && before.job && !before.mounted && !before.visible && before.early===1);
    await move('a','x',1.8);
    await p.waitForFunction(()=>cross.dispose===1);
    const away=await summary();console.log('away',JSON.stringify(away));
    assert(!away.job && !away.pending && !away.mounted && !away.visible && away.aborts===1);
    assert.equal(away.columns,1);
    await p.evaluate(()=>{window.allow=null;valley.S.photo.trail.actors.seconds=7;});
    await move('d','x',11.2);
    await p.waitForFunction(()=>window.allow && cross.body===2,null,{timeout:4000});
    await p.evaluate(()=>allow());
    await p.waitForFunction(()=>cross.visible===1);
    await move('d','x',23.5);await move('d','x',32);
    const back=await summary();console.log('back',JSON.stringify(back));
    assert.equal(back.here,back.target);assert(back.mounted && back.ready && !back.pending && !back.job);
    assert.equal(back.tries,2);assert.equal(back.early,2);assert.equal(back.builds,2);
    assert.equal(back.dispose,1);assert.equal(back.visible,1);assert.equal(back.hidden+back.waiting,0);
    await turn(Math.PI/2);await snap('reverse');
    await move('w','x',15);await move('w','x',1.8);await snap('return');
    const home=await summary();console.log('home',JSON.stringify(home));
    assert.equal(home.columns,1);assert(!home.job && !home.mounted && !home.pending);
    assert.equal(home.dispose,2);assert.equal(home.visible,1);assert.equal(home.waiting+home.hidden,0);
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
