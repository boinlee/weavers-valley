// Take the narrow route between the outer pier and the exposed rocks.
// Keep the camera behind the character as the stone sweeps across it.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','arch',async({p,move,state,turn,layout,errors,snap})=>{
  if(process.env.PORTRAIT){
    const controls=await require('./mesh_phone.cjs').phone(p,state,snap);
    turn=controls.turn;
    move=async(key,axis,target)=>{
      const q=await state();
      await controls.walk(axis==='x'?target:q.x,axis==='z'?target:q.z,true);
    };
  }
  const framing=process.env.FRAMING && await require('./mesh_arch_view.cjs').watch(p);
  const shot=snap;
  if(framing)snap=async name=>{await shot(name);await framing.measure(name);};
  const s=Math.sign(layout.arch.x),toward=s>0?'d':'a',away=s>0?'a':'d';
  const measure=async phase=>console.log(phase,await p.evaluate(()=>{
    const m=window.run;
    return [m.frames,m.skip,m.armSkips,m.hidden,m.blocked,m.lowBlocked,+m.min.toFixed(3)];
  }));
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);
    await move(toward,'x',s*15.13);
    const a=await state();
    await measure('climb');
    // Keep to the outside of the direction board. Pressing directly
    // on its narrower end has a separate test in mesh_post_contact.
    await move(toward,'x',s*(process.env.PORTRAIT?24.03:23.8));await snap('before');
    await measure('cross');
    await move('w','z',-2.05);await snap('side');
    await measure('side');
    await turn(s*Math.PI/2);await snap('beside');await turn(-s*Math.PI/2);
    await measure('turn');
    await move('w','z',-5.87);
    await measure('past');
    await move(away,'x',s*15.41);
    await measure('behind');
    await move('s','z',2.37);
    const b=await state(),lap=b.lap-a.lap;
    console.log('lap',lap);assert(Math.abs(Math.abs(lap)-1)<.04);
    await measure('loop');
    await move(toward,'x',s*19.62);
    await move('w','z',-2.1);
    await turn(Math.PI);await snap('under');await turn(-Math.PI);
    await measure('under');
    if(process.env.INNER_PASS){
      // Tease the guide around the inside pier. At each turn the usual
      // camera-relative goal sweeps right through the stone.
      await turn(s*1.38);await p.waitForTimeout(650);await turn(-s*1.38);
      await move('w','z',-5.66);await snap('beyond');
      await turn(Math.PI);await p.waitForTimeout(560);
      await move(toward,'x',s*15.1);await move('w','z',2.4);
      await turn(-Math.PI);await snap('inside');
      await move(toward,'x',s*19.62);
      await move('w','z',-5.54);await turn(Math.PI);
      await move('w','z',2.4);await turn(-Math.PI);
      await p.waitForTimeout(480);await snap('home');
      await measure('inner');
    }
  }finally{await p.keyboard.up('Shift');}
  if(framing)await framing.check();
  const m=await p.evaluate(()=>window.run);
  console.log(JSON.stringify(m),errors);
  assert.deepEqual(errors,[]);
  assert.equal(m.hidden+m.blocked+m.lowBlocked+m.armSkips+m.skip+m.waiting,0);
},async p=>{
  if(process.env.PORTRAIT)await p.setViewportSize({width:390,height:844});
  await limitFrames(p,15);
}).catch(e=>{console.error(e);process.exitCode=1;});
