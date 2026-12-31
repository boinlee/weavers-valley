// Stall a detached rig just after fitting. Walk away until its whole strip
// retires, then return and meet a fresh actor on the same crossing.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','tree',async({p,move,snap,errors})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  await p.evaluate(()=>{
    const t=valley.S.photo.trail,q=window.detour={id:t.stop(t.index,1).id,
      fits:0,seen:0,aborted:0,closed:0,geometry:0,depth:0,compiled:0};
    const fit=t.fitActor,prep=t.preparation,run=prep.run,compile=t.renderer.compile;
    let first,model;
    t.fitActor=function(cell,hero){
      const it=fit.call(this,cell,hero);
      if(cell.id===q.id && ++q.fits===1){first=it;model=hero;}
      return it;
    };
    t.renderer.compile=function(obj,...args){
      if(obj===model?.o)q.compiled++;
      return compile.call(this,obj,...args);
    };
    prep.run=async function(it,signal){
      const result=await run.call(this,it,signal);
      if(it!==first)return result;
      const mesh=model.feet.mesh;
      mesh.geometry.addEventListener('dispose',()=>q.geometry++);
      mesh.customDepthMaterial.addEventListener('dispose',()=>q.depth++);
      model.o.addEventListener('added',()=>q.seen++);
      q.waiting=true;
      await new Promise(resolve=>{
        const timer=setTimeout(resolve,13000);
        signal.addEventListener('abort',()=>{q.aborted++;clearTimeout(timer);resolve();},{once:true});
      });
      q.closed++;
      return result;
    };
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);await move('d','x',22.4);
    await p.waitForFunction(()=>detour.waiting);
    await snap('saddle');
    await move('a','x',1.8);
    await p.waitForFunction(()=>detour.geometry===1 && detour.closed===1);
    const discarded=await p.evaluate(()=>{
      const t=valley.S.photo.trail;
      return {...detour,columns:t.columns.size,pending:t.pending.has(detour.id),resident:t.cells.has(detour.id)};
    });
    console.log('discarded',JSON.stringify(discarded));
    assert.equal(discarded.geometry,1);assert.equal(discarded.depth,1);assert.equal(discarded.aborted,1);
    assert.equal(discarded.columns,1);
    assert(!discarded.compiled && !discarded.seen && !discarded.pending && !discarded.resident);
    await move('d','x',19.2);await move('d','x',30.6);
    await snap('revisit');
    const result=await p.evaluate(()=>{
      const t=valley.S.photo.trail;
      return {...detour,active:t.active.id,feet:t.active.hero?.feet?.feet.length,waits:run.waiting,hidden:run.hidden};
    });
    console.log('revisit',JSON.stringify(result));
    assert.equal(result.fits,2);assert.equal(result.active,result.id);assert.equal(result.feet,4);
    assert.equal(result.waits+result.hidden+result.seen+result.compiled,0);
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
