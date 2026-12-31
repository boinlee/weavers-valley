// Keep walking while a detached entry rig finishes its feet. Exit before
// publication, then open the same surveyed world again in the same tab.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const id=process.env.WORLD||'efe37d174752';
(async()=>{
  const browser=await chromium.launch({headless:!process.env.HEADED,channel:'chromium',
    args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1180,height:740}});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    const shot=async name=>{
      if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,name+'.jpg'),quality:91});
    };
    let open,requests=0;
    const gate=new Promise(r=>open=r);
    await p.route('**/api/worlds/'+id+'/anim/walk.glb',async route=>{
      if(++requests===1)await gate;
      await route.continue();
    });
    await p.goto((process.env.URL||'http://localhost:8137/')+'#local-'+id);
    await p.waitForFunction(()=>window.valley?.S.photo?.trail?.mesh);
    await p.evaluate(()=>{
      const {S,walker}=valley,t=S.photo.trail,prep=t.preparation;
      const q=window.testEntry={seen:0,discarded:0,aborted:0,urgent:false,start:walker.pos.clone()};
      const fit=t.fitActor,run=prep.run;
      let held;
      t.fitActor=function(cell,hero){
        const steps=fit.call(this,cell,hero);
        if(cell===this.base){
          held=steps;
          hero.o.addEventListener('added',()=>q.seen++);
          hero.o.traverse(m=>{if(m.isSkinnedMesh)m.geometry.addEventListener('dispose',()=>q.discarded++);});
        }
        return steps;
      };
      prep.run=async function(steps,signal,urgent){
        const value=await run.call(this,steps,signal,urgent);
        if(steps!==held)return value;
        q.urgent=urgent;q.waiting=true;
        await new Promise(done=>signal.addEventListener('abort',()=>{q.aborted++;done();},{once:true}));
        return value;
      };
    });
    open();
    await p.waitForFunction(()=>testEntry.waiting,null,{timeout:6500});
    await p.keyboard.down('s');
    try{await p.waitForFunction(()=>valley.walker.pos.z-testEntry.start.z>1.2,null,{timeout:3500});}
    finally{await p.keyboard.up('s');}
    const pose=await p.evaluate(()=>{
      const {S,walker}=valley,t=S.photo.trail,pos=walker.pos;
      return {visible:!!S.photo.hero || !!t.base.hero,waiting:t.waiting,travel:pos.distanceTo(testEntry.start),
        ground:Math.abs(pos.y-t.heightAt(pos.x,pos.z)),player:S.photo.traveler.root.visible};
    });
    console.log('moving',JSON.stringify(pose));
    assert(!pose.visible && !pose.waiting && pose.travel>=1.2 && pose.ground<.0001 && pose.player);
    await shot('walking');
    await p.locator('#bBack').click();
    await p.waitForFunction(()=>!valley.S.photo && testEntry.discarded && !valley.studio.entering);
    const closed=await p.evaluate(()=>testEntry);
    console.log('closed',JSON.stringify(closed));
    assert(closed.urgent && closed.aborted===1 && closed.discarded===1 && !closed.seen);
    await p.evaluate(id=>valley.studio.enter(valley.studio.list.find(w=>w.id===id)),id);
    await p.waitForFunction(()=>valley.S.photo?.loaded && valley.S.photo.hero?.feet);
    const back=await p.evaluate(()=>{
      const p=valley.S.photo,t=p.trail,h=p.hero;
      return {id:p.id,matched:h===t.base.hero && h.o.parent===t.scene,feet:h.feet.feet.length,
        tracks:h.clip.tracks.length,seen:testEntry.seen,disposed:testEntry.discarded};
    });
    console.log('back',JSON.stringify({back,requests,errors}));
    assert.equal(requests,2);assert(back.id===id && back.matched && back.feet && back.tracks);
    assert.equal(back.seen,0);assert.equal(back.disposed,1);assert.deepEqual(errors,[]);
    await shot('ready');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
