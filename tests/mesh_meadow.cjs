// Play a calibrated meadow without injecting poses or editing runtime data.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');

play('efe37d174752','tree',async({p,errors,state,layout,move,turn,snap})=>{
  const {trees,prop}=layout;
  assert(trees.length>=3 && prop);
  console.log('grove',trees.map(q=>[q.x,q.z,q.r]),prop);
  const front=Math.max(...trees.map(t=>t.z))+1.37;
  const back=Math.min(...trees.map(t=>t.z))-1.47;
  const right=Math.max(...trees.map(t=>t.x))+1.04;
  const first=trees[0];
  const fruit=()=>p.evaluate(()=>{
    const {mesh,radius}=valley.S.photo.trail.active.terrain.fruit;
    const {x,y,z}=mesh.position;
    return {x,z,angle:mesh.quaternion.w,gap:y-radius-valley.S.photo.trail.active.terrain.at(x,z)};
  });
  try{
    await snap('meadow-entry');
    await p.keyboard.press('i');
    assert((await p.locator('#surveyNote').innerText()).includes('나무'));
    await snap('meadow-evidence');await p.keyboard.press('Escape');
    await p.keyboard.down('Shift');
    await move('w','z',-3.15);
    await turn(-.55);await snap('meadow-near');await turn(.55);
    const start=await fruit();
    await move('a','x',prop.x+.19);
    await move('w','z',front+.2);
    const after=await fruit();
    console.log('fruit',start,after);
    assert(Math.hypot(after.x-start.x,after.z-start.z)>.65 && Math.abs(after.angle)<.995 && Math.abs(after.gap)<.001);
    await move('d','x',right-.18);
    await move('w','z',back+.18);
    await turn(Math.PI);assert(Math.abs((await state()).yaw-Math.PI)<.03);
    await snap('meadow-reverse');
    await p.keyboard.press('v');await p.waitForTimeout(340);await snap('meadow-first');
    await p.keyboard.press('v');await turn(-Math.PI);
    await move('a','x',-.13);
    await move('s','z',1.29);
    const loop=await state();console.log('lap',loop);assert(Math.abs(loop.lap)>.96);
    await move('d','x',first.x-.18);
    await move('w','z',front);
    await p.keyboard.down('w');
    await p.waitForFunction(z=>valley.walker.pos.z-valley.S.photo.trail.zero.z<z,first.z+.49,{timeout:2400});
    await p.waitForTimeout(95);await p.keyboard.up('w');await p.waitForTimeout(240);
    const contact=await state();console.log('trunk',contact);
    await snap('meadow-trunk');
    assert(contact.z>first.z && Math.hypot(contact.x-first.x,contact.z-first.z)<first.r+.33);
    await move('s','z',front-.18);
    await move('a','x',-.65);
    await move('w','z',-23.87);assert.equal((await state()).index,1);
    await snap('meadow-lake');
    await move('s','z',2.65);
    await move('d','x',7.17);await snap('meadow-hill');
    await move('a','x',-.74);await p.keyboard.up('Shift');
    await snap('meadow-return');
    assert.equal((await state()).index,0);
  }finally{console.log(JSON.stringify(await p.evaluate(()=>window.run)));}
  const report=await p.evaluate(()=>window.run);
  assert.equal(report.ids.length,3);assert.equal(report.ids.at(-1),report.start);
  assert(report.high-report.low>1);assert.equal(report.waiting,0);
  assert.equal(report.hidden,0);assert.equal(report.blocked,0);
  assert(report.lowBlocked<report.frames*.005 && report.jump<.46);
  assert.deepEqual(errors,[]);
  console.log('Tree orbit, rolling fruit, hill and lake passed');
}).catch(e=>{console.error(e);process.exitCode=1;});
