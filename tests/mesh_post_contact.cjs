// Run into the end of the direction board. The small traveler's head
// used to slip below the lip and force the camera inside the character.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
play('db4d96dfd79d','ridge',async({p,state,snap,errors})=>{
  await require('./mesh_arch_view.cjs').watch(p);
  const {walk,turn}=await phone(p,state,snap),s=Number(process.env.SIDE||-1);
  const measure=async name=>{
    const m=await require('./mesh_board_mask.cjs').boardMask(p);
    console.log('mask',name,JSON.stringify(m));
    assert(m.pixels[0]>500 && m.occlusion<.025,name);
    if(name.endsWith('contact'))assert(m.down<44 && m.pixels[4]>0,name);
    if(name==='reverse' || name==='yaw4' || name==='back-reverse'){
      assert(m.pixels[2]>0 && m.pixels[4]>0,name);
    }
  };
  const sign=await p.evaluate(side=>valley.S.photo.trail.active.terrain.landmarks.find(
    m=>m.kind==='waypost' && m.sign===side),s);
  await walk(-.36,2.35,true);
  await walk(s*14,2.35,true);
  await walk(sign.x,2.35,true);
  const start=await state();
  assert(Math.abs(start.x-sign.x)<.25);
  const c=await p.context().newCDPSession(p);
  const stick=(type,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:85,y}]:[]});
  await stick('touchStart',556);
  try{
    await stick('touchMove',496);
    await p.waitForTimeout(1600);
    await snap('contact');
  }finally{await stick('touchEnd');}
  const end=await state();
  console.log('contact',JSON.stringify({start,end,sign}));
  assert(Math.abs(end.x-sign.x)<.35 && Math.abs(end.z-sign.z-1.202)<.025);
  await measure('contact');
  if(process.env.ARC){
    for(let i=1;i<=4;i++){
      await turn(s*Math.PI/4);await snap('yaw'+i);await measure('yaw'+i);
    }
  }else{
    await turn(s*Math.PI);await snap('reverse');await measure('reverse');
  }
  if(process.env.SWITCH){
    await p.keyboard.press('v');
    await p.waitForFunction(()=>!valley.S.third && valley.app.camera.filmOffset===0);
    await snap('first');await p.keyboard.press('v');
    await p.waitForTimeout(850);
  }
  await turn(-s*Math.PI);
  await walk(end.x,2.42,true);
  await walk(s*24.71,2.42,true);
  if(process.env.REAR){
    await walk(s*24.71,-1.52,true);
    await walk(sign.x,-1.36);
    await turn(s*Math.PI);
    await stick('touchStart',556);
    try{
      await stick('touchMove',496);await p.waitForTimeout(1200);
      await snap('back-contact');
    }finally{await stick('touchEnd');}
    const back=await state();
    console.log('back-contact',JSON.stringify(back));
    assert(Math.abs(back.x-sign.x)<.32 && Math.abs(sign.z-back.z-1.202)<.025);
    await measure('back-contact');
    await turn(-s*Math.PI);await snap('back-reverse');await measure('back-reverse');
    await walk(back.x,-1.36);
    await walk(s*24.71,-1.5,true);
  }
  await walk(s*24.71,-2.6,true);
  await turn(s*Math.PI/2);await snap('clear');
  const shot=await p.evaluate(()=>{pierView.done=true;return pierView;});
  console.log('view',JSON.stringify(shot));
  assert.equal(shot.crop,0);
  assert.equal(await p.evaluate(()=>valley.app.camera.filmOffset),0);
  const m=await p.evaluate(()=>run);
  console.log('post',JSON.stringify(m));
  assert.deepEqual(errors,[]);
  assert.equal(m.skip+m.armSkips+m.hidden+m.waiting+m.blocked+m.lowBlocked,0);
},async p=>{
  if(!process.env.WIDE)await p.setViewportSize({width:390,height:844});
  await limitFrames(p,15);
}).catch(e=>{console.error(e);process.exitCode=1;});
