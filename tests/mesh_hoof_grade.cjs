const {play,limitFrames}=require('./mesh_play.cjs');
const {hooves}=require('./mesh_hoof_probe.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','pass',async({p,move,turn,snap,errors})=>{
  await p.keyboard.press('e');
  await p.waitForFunction(()=>valley.S.photo.trail.companion?.feet?.field);
  const check=await hooves(p);
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.38);
    await move('d','x',4.1);await move('d','x',16.2);
    await snap('rise');
    await move('d','x',23.4);
    await turn(Math.PI);await snap('reverse');
    await move('d','x',8.59);await move('d','x',-.24);
    await turn(-Math.PI);await snap('home');
  }finally{await p.keyboard.up('Shift');}
  await check();
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
