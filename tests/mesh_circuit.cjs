// Walk every stop of a real, converted Studio journey in both directions.
// Set MIN_STOPS=3 to require a longer journey. No fixes to the player pose.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,
    args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const size={width:1080,height:676};
    const p=await browser.newPage({viewport:size,...(process.env.RECORD ?
      {recordVideo:{dir:process.env.RECORD,size}} : {})});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300));});
    await p.goto(process.env.URL || 'http://localhost:8080/');
    await p.waitForFunction(()=>window.valley?.studio.ready && !document.querySelector('#walk').disabled);
    const ids=await p.evaluate(route=>{
      const list=valley.studio.list;
      route=route || list.find(w=>w.mesh && w.route && w.status==='ready')?.route;
      return list.filter(w=>w.route===route && w.mesh && w.status==='ready')
        .sort((a,b)=>a.stop-b.stop).map(w=>w.id);
    },process.env.JOURNEY);
    assert(ids.length>=Number(process.env.MIN_STOPS||2),'Need a completed multi-stop journey');
    await p.evaluate(id=>{location.hash='local-'+id;},ids[0]);
    await p.waitForFunction(()=>window.valley.S.photo?.trail?.slots?.size===3 && valley.S.photo.loaded);
    if(process.env.FOLLOW){
      await p.waitForFunction(()=>valley.S.photo.hero);
      await p.keyboard.press('e');
      await p.waitForFunction(()=>valley.S.photo.trail.companion?.follow);
    }
    await p.evaluate(()=>{
      const {walker,S}=valley,t=S.photo.trail,avatar=S.photo.traveler;
      const guide=t.companion,prev=guide?.pos.clone();
      let previous=walker.pos.clone();
      const trace=window.terrainTrace={frames:0,maxStep:0,hidden:0,waiting:0,actorMissing:0,stops:[S.photo.id]};
      if(guide)trace.guide={size:guide.size,maxGap:0,maxStep:0,missing:0,overlap:0};
      function check(){
        if(t!==S.photo?.trail)return;
        trace.frames++;
        trace.maxStep=Math.max(trace.maxStep,walker.pos.distanceTo(previous));
        previous.copy(walker.pos);
        if(guide){
          const m=trace.guide;
          if(!guide.o.visible || guide!==t.companion)m.missing++;
          m.maxGap=Math.max(m.maxGap,guide.pos.distanceTo(walker.pos));
          m.maxStep=Math.max(m.maxStep,guide.pos.distanceTo(prev));prev.copy(guide.pos);
          const slot=t.slots.get(Math.round((t.zero.z-guide.pos.z)/24));
          if(!slot)m.missing++;
          else if(guide.guide){
            const q=guide.pos.clone().sub(slot.group.position);
            q.y=slot.cell.terrain.at(q.x,q.z);
            if(slot.cell.terrain.collision.resolve(q,guide.guide.body))m.overlap++;
          }
        }
        if(S.photo.traveler!==avatar || !avatar.root.visible)trace.hidden++;
        if(t.waiting || !document.querySelector('#wait').hidden)trace.waiting++;
        if(S.photo.info.actor && !S.photo.hero)trace.actorMissing++;
        if(trace.stops.at(-1)!==S.photo.id)trace.stops.push(S.photo.id);
        requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    });
    const sample=()=>p.evaluate(()=>{
      const {S,walker,app}=valley,t=S.photo.trail;
      return {id:S.photo.id,index:t.index,z:walker.pos.z-t.zero.z,cache:t.cells.size,patches:t.slots.size,
        actor:!!S.photo.hero,terrain:t.active.info.landscape.biome,geometries:app.renderer.info.memory.geometries};
    });
    const snap=async id=>{
      if(process.env.SHOTS)await p.screenshot({path:require('node:path').join(process.env.SHOTS,id+'.jpg'),quality:92});
    };
    const frames=[await sample()];
    await snap('stop-0');
    await p.keyboard.down('Shift');
    for(const [key,dir] of [['w',1],['s',-1]]){
      await p.keyboard.down(key);
      for(let n=1;n<=ids.length;n++){
        const k=dir===1?n:ids.length-n;
        try{
          await p.waitForFunction(({k,dir})=>{
            const t=valley.S.photo.trail;
            return t.index===k && dir*(t.zero.z-valley.walker.pos.z-k*24)>=0;
          },{k,dir},{timeout:25000});
        }catch(e){console.log('stalled',await sample());throw e;}
        const frame=await sample();
        console.log(frame);frames.push(frame);
        await snap((dir===1?'out-':'back-')+k);
        assert.equal(frame.id,ids[k%ids.length]);assert.equal(frame.patches,3);
        assert(frame.cache<=4);assert(frame.actor || await p.evaluate(()=>!valley.S.photo.info.actor));
      }
      await p.keyboard.up(key);
    }
    await p.keyboard.up('Shift');
    const trace=await p.evaluate(()=>window.terrainTrace);
    console.log(JSON.stringify(trace));
    assert.deepEqual(trace.stops,frames.map(f=>f.id));
    assert.equal(trace.waiting,0);assert.equal(trace.hidden,0);assert.equal(trace.actorMissing,0);
    assert(trace.maxStep<.48);
    if(process.env.FOLLOW){
      const g=trace.guide;
      assert.equal(g.missing,0);assert.equal(g.overlap,0);
      assert(g.maxStep<.68 && g.maxGap<10);
    }
    await p.keyboard.press('h');await p.waitForSelector('#title');
    await p.close();
    assert.deepEqual(errors,[]);console.log('Mesh circuit passed',ids.length,'stops',frames.length-1,'crossings');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
