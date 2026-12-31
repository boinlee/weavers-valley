// Verify a look and return while standing beside the animal. The player
// must also be able to walk, swipe or change perspective to take over.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const {readView}=require('./mesh_cairn_view.cjs');
const assert=require('node:assert/strict');
play('c7b5a7ea79df','pass',async({p,state,snap,errors})=>{
  const {turn}=await phone(p,state,snap);
  const back=p.locator('#lookBack'),edge=p.locator('#edge');
  const settle=async()=>{
    await p.waitForFunction(()=>{
      const t=valley.S.photo.trail;
      return t.faceHome==null && t.facePitch==null && Math.abs(t.pendingYaw||0)<.002;
    },null,{timeout:4200});
    await p.waitForTimeout(930);
  };
  const shot=async name=>{
    await snap(name);
    return readView(p,name);
  };
  const inspect=()=>p.evaluate(()=>{
    const {walker,S,app:{camera}}=valley,t=S.photo.trail,hero=t.companion;
    return {third:S.third,yaw:S.yaw,pitch:S.pitch,zoom:camera.zoom,active:!!t.actorLook,
      auto:t.faceHome!=null || t.facePitch!=null,p:walker.pos.toArray(),animal:hero.pos.toArray()};
  });
  await p.locator('#bView').tap();await turn(-Math.PI/2);
  await settle();await snap('origin');
  const before=await inspect();
  // Capture the animal at the actual input event. A screenshot or
  // an accessibility query can take several more strides to complete.
  await p.evaluate(()=>{
    const mark=()=>{window.atLook=valley.S.photo.trail.companion.pos.toArray();};
    document.querySelector('#edge').addEventListener('click',mark,{capture:true,once:true});
    window.addEventListener('keydown',e=>{if(e.code==='KeyF')mark();},{capture:true,once:true});
  });
  const marker=await edge.getAttribute('title');
  if(process.env.WORLD==='e0124fb3fdbd'){
    await shot('below');
    assert(await edge.isVisible() && /아래쪽 동행/.test(marker),marker);
  }
  console.log('marker',marker,await edge.isVisible());
  if(await edge.isVisible())await edge.tap();
  else await p.keyboard.press('f');
  await back.waitFor({state:'visible',timeout:1300});await settle();
  const first=await shot('portrait');
  await p.setViewportSize({width:844,height:390});await settle();
  const wide=await shot('landscape');
  assert.equal(first.third||wide.third,false);
  assert(first.fill>.005 && wide.fill>.005);
  assert(Math.max(...first.ext.map(Math.abs),...wide.ext.map(Math.abs))<1);
  const mid=await inspect();
  assert(mid.active && !mid.auto);
  const atLook=await p.evaluate(()=>window.atLook);
  console.log('start',JSON.stringify({atLook,before,mid}));
  assert(Math.hypot(...atLook.map((v,i)=>v-mid.animal[i]))<.015);
  assert(await edge.isHidden());await back.tap({timeout:1800});
  await settle();await snap('returned');
  const after=await inspect();
  assert(!after.active && !after.auto);
  assert(Math.cos(before.yaw-after.yaw)>.99999 && Math.abs(before.pitch-after.pitch)<.003);
  assert(Math.abs(after.zoom-1)<.003);
  assert.deepEqual(before.p,after.p);
  await p.setViewportSize({width:390,height:844});
  await p.keyboard.press('f');await back.waitFor({state:'visible'});await turn(.36);
  const manual=await inspect();assert(!manual.active && !manual.auto);
  await p.keyboard.press('f');await back.waitFor({state:'visible'});
  await p.keyboard.down('w');
  try{await p.waitForFunction(()=>!valley.S.photo.trail.actorLook,null,{timeout:1400});}
  finally{await p.keyboard.up('w');}
  const moved=await inspect();
  assert(!moved.active && !moved.auto && Math.hypot(...before.p.map((v,i)=>v-moved.p[i]))>.045);
  await p.keyboard.press('f');await back.waitFor({state:'visible'});
  await settle();await snap('beforeSwitch');
  await p.locator('#bView').tap();await p.waitForTimeout(480);
  await snap('switched');
  const mode=await inspect();assert(!mode.active && !mode.auto && mode.third);
  assert(await back.isHidden());assert.deepEqual(errors,[]);
  console.log('switch',JSON.stringify({from:moved.pitch,to:mode.pitch}));
  assert(Math.abs(mode.pitch-moved.pitch)<.002);
  console.log('return',JSON.stringify({before,mid,after,manual,moved,mode}));
},async p=>{
  await p.setViewportSize({width:390,height:844});await limitFrames(p,30);
},require('./mesh_escort.cjs')).catch(e=>{console.error(e);process.exitCode=1;});
