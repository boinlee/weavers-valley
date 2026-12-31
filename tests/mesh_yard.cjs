// Play the converted three-stop backyard with real inputs. Exercise both
// sides of the swing, the narrow space behind it and the outer fence end.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');

play('c7b5a7ea79df','swing',async({p,errors,state,layout,move,turn,snap})=>{
  const {feet,seats}=layout.swing;
  console.log('legs',feet.map(p=>[p.x.toFixed(2),p.z.toFixed(2)]));
  const front=Math.max(...feet.map(q=>q.z))+.95;
  const back=(Math.min(...feet.map(q=>q.z))+layout.fence.a.z)/2;
  const right=Math.max(...feet.map(q=>q.x))+1.1;
  const left=Math.min(...feet.map(q=>q.x))-1.05;
  try{
    await snap('yard-entry');
    if(layout.swing.tops){
      await p.keyboard.press('i');await snap('yard-observed');
      assert.match(await p.locator('#surveyNote').innerText(),/그네 다리 [34]개의 방향과 가로대 높이/);
      await p.keyboard.press('Escape');
    }
    await p.keyboard.down('Shift');
    await move('w','z',front+.18);
    await turn(-1.02);await snap('yard-side');await turn(1.02);
    await move('d','x',right);
    if(layout.swing.tops){
      await turn(Math.PI*.31);await snap('yard-truss');await turn(-Math.PI*.31);
    }
    await move('w','z',back+.18);
    await turn(Math.PI);assert(Math.abs((await state()).yaw-Math.PI)<.03);
    await snap('yard-reverse');
    await p.keyboard.press('v');await p.waitForTimeout(360);await snap('yard-first');
    await p.keyboard.press('v');await turn(-Math.PI);
    await move('a','x',left+.16);
    await move('s','z',front-.16);
    await move('a','x',-.7);
    await move('s','z',1.29);
    const loop=await state();console.log('lap',loop);assert(Math.abs(loop.lap)>.96);
    // Run into the nearer seat from its open side.
    await move('w','z',seats[0].z+.18);
    await p.keyboard.down('d');
    try{
      // Do not assume every fitted seat is reachable in exactly 1180 ms.
      await p.waitForFunction(x=>valley.walker.pos.x-valley.S.photo.trail.zero.x>x,seats[0].x-.59,{timeout:3500});
      await p.waitForTimeout(145);
    }finally{await p.keyboard.up('d');}
    await p.waitForTimeout(300);
    const contact=await state();console.log('seat',contact);
    await snap('yard-seat');
    const live=await p.evaluate(()=>valley.S.photo.trail.active.terrain.landmarks.find(o=>o.kind==='swing').seats[0]);
    assert(contact.x>live.x-.91 && contact.x<live.x-.29);
    if(layout.swing.hangers)assert(live.x>seats[0].x+.035);
    await move('a','x',left);
    await move('w','z',back+.18);
    await move('d','x',layout.fence.b.x+.84);
    await move('w','z',layout.fence.b.z-1.17);
    await turn(Math.PI);await snap('yard-fence');await turn(-Math.PI);
    await move('a','x',-.7);
    await move('w','z',-23.87);assert.equal((await state()).index,1);
    await move('s','z',2.65);
    await move('d','x',7.17);await snap('yard-hill');
    await move('a','x',-.74);await p.keyboard.up('Shift');
    await snap('yard-return');
    assert.equal((await state()).index,0);
  }finally{console.log(JSON.stringify(await p.evaluate(()=>window.run)));}
  const report=await p.evaluate(()=>window.run);
  assert.equal(report.ids.length,3);assert.equal(report.ids.at(-1),report.start);
  assert(report.high-report.low>1);assert.equal(report.waiting,0);
  assert.equal(report.hidden,0);assert.equal(report.blocked,0);
  assert(report.lowBlocked<report.frames*.005 && report.jump<.46);
  assert.deepEqual(errors,[]);
  console.log('Swing, fence, hill and round trip passed');
},p=>limitFrames(p)).catch(e=>{console.error(e);process.exitCode=1;});
