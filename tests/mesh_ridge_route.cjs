// Traverse one whole five-place circuit and back in a headed browser.
// Only the keyboard and touch events supplied by mesh_play move the camera.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const ids=['ef6178930ef9','e0124fb3fdbd','efe37d174752','c7b5a7ea79df','db4d96dfd79d'];
play(ids[0],'ridge',async({p,move,turn,snap,errors,state})=>{
  await p.evaluate(()=>{
    const {walker,S,app}=valley,t=S.photo.trail;
    const m=window.routeTest={frames:0,peak:0,geometry:0,height:0,step:0,dual:0,fade:0,order:0,pop:0,
      attached:0,disposed:0,materials:0,orphan:0,badPair:0,
      neighbourSkies:0,retiredSkies:0,peakBytes:0,unused:0,misplaced:0,packed:0,released:0,invalid:0};
    const tracked=new WeakSet(),skies=new WeakSet(),sources=new WeakSet(),retired=new WeakSet();
    let last={},prev=walker.pos.clone();
    window.testTrail=t;
    function tick(){
      if(t!==S.photo?.trail)return;
      const now={},visible=[];
      m.frames++;
      m.step=Math.max(m.step,prev.distanceTo(walker.pos));prev.copy(walker.pos);
      m.peak=Math.max(m.peak,t.cells.size);
      m.geometry=Math.max(m.geometry,app.renderer.info.memory.geometries);
      m.height=Math.max(m.height,Math.abs(walker.pos.y-t.heightAt(walker.pos.x,walker.pos.z)));
      let bytes=0;
      for(const cell of t.cells.values()){
        const sky=cell.r.sky;
        if(cell.terrain.stagedStructures)m.unused++;
        const source=cell.r.source;
        if(source && !sources.has(source)){
          sources.add(source);m.packed++;
          source.addEventListener('dispose',()=>m.released++);
        }
        if(!sky || sky===t.base.r.sky)continue;
        bytes+=sky.image.data?.byteLength??0;
        if(skies.has(sky))continue;
        skies.add(sky);m.neighbourSkies++;
        sky.addEventListener('dispose',()=>{retired.add(sky);m.retiredSkies++;});
      }
      const u=t.sky.material.uniforms;
      for(const v of [u.a,u.b,u.sideA,u.sideB]){
        if(!v.value?.isTexture || v.value.image.width<2 || retired.has(v.value))m.invalid++;
      }
      m.peakBytes=Math.max(m.peakBytes,bytes);
      for(const tile of t.valley.canopy.tiles.values()){
        if(!tile.solid)continue;
        const u=t.renderer.properties.get(tile.solid.material).uniforms;
        if(!u?.patchCentre)continue;
        const {x,y}=u.patchCentre.value;
        if(x!==tile.x || y!==tile.z || u.arrival.value!==tile.born)m.misplaced++;
      }
      for(const [i,{ridge,group,cell}] of t.slots){
        if(!ridge)continue;
        if(!ridge.position.equals(group.position)||cell.ridge.geometry!==ridge.geometry)m.orphan++;
        if(!tracked.has(ridge)){
          tracked.add(ridge);m.attached++;
          ridge.geometry.addEventListener('dispose',()=>m.disposed++);
          ridge.material.addEventListener('dispose',()=>m.materials++);
        }
        now[i]=ridge.material.opacity;
        if(last[i]!==undefined)m.fade=Math.max(m.fade,Math.abs(now[i]-last[i]));
        if(ridge.visible)visible.push(ridge);
      }
      if(visible.length===2){
        const [a,b]=visible;
        m.dual++;
        if(a.renderOrder===b.renderOrder)m.order++;
        if(Math.abs(a.material.opacity+b.material.opacity-1)>1e-5)m.badPair++;
      }
      for(const i in last)if(!(i in now) && last[i]>.001)m.pop++;
      last=now;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const checkpoint=async i=>{
    const a=await state();
    console.log('place',i,a.index,a.z);
    assert.equal(a.index,i);
    assert.equal(await p.evaluate(()=>valley.S.photo.id),ids[i%5]);
  };
  try{
    await p.keyboard.down('Shift');
    for(let i=1;i<=4;i++){
      await move('w','z',-24*i+.18);await checkpoint(i);
      await snap('place-'+i);
    }
    await move('w','z',-107.78);
    await p.keyboard.press('v');await snap('two-ridges');
    await turn(Math.PI);await snap('two-ridges-back');await turn(-Math.PI);
    await p.keyboard.press('v');
    await move('w','z',-120.02);await checkpoint(5);await snap('loop');
    await turn(Math.PI);
    for(let i=4;i>=0;i--){await move('w','z',-24*i-.18);await checkpoint(i);}
    await turn(-Math.PI);await snap('return');
  }finally{
    await p.keyboard.up('Shift');
    console.log('walk',JSON.stringify(await p.evaluate(()=>window.run)));
  }
  await p.keyboard.press('h');await p.waitForSelector('#title');
  const {stats,ids:visited,blocked,waiting,hidden}=await p.evaluate(()=>({
    stats:{...routeTest,closed:testTrail.closed,slots:testTrail.slots.size},
    ids:run.ids,blocked:run.blocked,waiting:run.waiting,hidden:run.hidden
  }));
  console.log('verification',JSON.stringify(stats),errors);
  assert.deepEqual(visited,[...ids,ids[0],...ids.slice().reverse()]);
  assert.equal(blocked+waiting+hidden+stats.order+stats.orphan+stats.badPair+stats.pop,0);
  assert(stats.closed && !stats.slots && stats.dual>20 && stats.peak<=4 && stats.height<1e-4);
  assert(stats.fade<.07 && stats.attached===stats.disposed && stats.attached===stats.materials);
  assert.equal(stats.unused+stats.misplaced+stats.invalid,0);
  assert.equal(stats.packed,stats.released);
  assert(stats.neighbourSkies>=4);
  assert.equal(stats.neighbourSkies,stats.retiredSkies);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
