// Compare actual GPU colour buffers with and without the traveler. Count
// pixels belonging to the avatar that disappear behind the animated guide.
const assert=require('node:assert/strict');
const {measureSight}=require('./mesh_sight.cjs');
const {play}=require('./mesh_play.cjs');
play('e0124fb3fdbd','swing',async({p,errors,move,snap,turn,layout})=>{
  await measureSight(p,'actor');
  try{
    await p.keyboard.down('Shift');
    await move('w','z',Math.max(...layout.swing.feet.map(f=>f.z))+1.08);
    await p.keyboard.up('Shift');
    await turn(-1.02);await snap('side');
    await turn(-1.21);await snap('back');await turn(2.23);
    await move('d','x',1.7);await turn(1.5);await snap('across');await turn(-1.5);
    await move('a','x',-.7);await move('s','z',1.3);await snap('home');
  }finally{
    await p.keyboard.up('Shift');
    const report=await p.evaluate(()=>{window.sight.done=true;return window.sight;});
    console.log('actor',JSON.stringify(report),errors);
    assert(report.samples>20);
    if(process.env.BASELINE)assert(report.severe>0);
    else assert(report.severe===0 && report.lost<.015*report.total);
    assert.deepEqual(errors,[]);
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
