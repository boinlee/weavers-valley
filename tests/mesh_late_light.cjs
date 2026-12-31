// Hold a neighbour's survey until the player is already near the pass.
// No new input during the catch-up. A single-frame sky swap must fail.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
let release,requests=0;
const gate=new Promise(resolve=>release=resolve);
const hen='c7b5a7ea79df';
async function prepare(p){
  await limitFrames(p,30);
  await p.route('**/api/worlds/'+hen+'/world.json*',async route=>{
    requests++;await gate;await route.continue().catch(()=>{});
  });
}
play('e0124fb3fdbd','tricycle',async({p,move,state,errors,snap})=>{
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-19.6);
    await move('w','z',-33.72);
    assert.equal((await state()).index,1);
    assert.equal(requests,1);
    const old=await p.evaluate(()=>{
      const {S,walker}=valley,t=S.photo.trail;
      const before=t.lightPosition, origin=walker.pos.clone();
      const m=window.late={delta:0,steps:0,travel:0,err:0};
      let last=before;
      function tick(){
        if(S.photo?.trail!==t || m.done)return;
        const q=t.lightPosition;
        if(Math.abs(q-last)>1e-5)m.steps++;
        m.delta=Math.max(m.delta,Math.abs(q-last));last=q;
        m.travel=Math.max(m.travel,origin.distanceTo(walker.pos));
        m.err=Math.max(m.err,Math.abs(t.sky.material.uniforms.blend.value-(q-1)));
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
      return {before,ready:t.slots.has(2)};
    });
    assert.deepEqual(old,{before:1,ready:false});
    await snap('before');
    release();
    await p.waitForFunction(()=>valley.S.photo.trail.lightPosition>1.245);
    await p.waitForTimeout(240);
    const after=await p.evaluate(()=>{
      const t=valley.S.photo.trail;
      late.done=true;return {...late,end:t.lightPosition,density:t.scene.fog.density};
    });
    console.log('late',JSON.stringify(after));
    assert(after.steps>4 && after.delta<=.05001 && after.err<1e-6 && after.travel<.001);
    assert(after.end>1.25 && after.density<.043);
    await snap('after');
    await move('w','z',-40.21);assert.equal((await state()).index,2);
    await move('s','z',-29.9);assert.equal((await state()).index,1);
  }finally{release();await p.keyboard.up('Shift');}
  const run=await p.evaluate(()=>window.run);
  console.log('walk',JSON.stringify(run),errors);
  assert.equal(run.waiting+run.hidden+run.blocked+run.armSkips,0);
  assert.deepEqual(errors,[]);
},prepare).catch(e=>{console.error(e);process.exitCode=1;});
