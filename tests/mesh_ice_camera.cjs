// Sweep toward the tall snow-capped rock from both sides. Verify that
// clearing a rock never loses input or accumulates a sudden catch-up turn.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,state,turn,move,snap,errors})=>{
  await move('d','x',.94);
  await move('s','z',1.56);
  await p.evaluate(()=>{
    const {S}=valley,t=S.photo.trail;
    const s=window.spin={maxYaw:0,peakPending:0,delay:0,frames:0};
    let prev=S.yaw,held=0;
    const tick=()=>{
      if(S.photo?.trail!==t)return;
      const step=Math.abs(S.yaw-prev);
      s.maxYaw=Math.max(s.maxYaw,step);
      const pending=Math.abs(t.pendingYaw||0);
      s.peakPending=Math.max(s.peakPending,pending);
      held=step<.001 && pending>.01 ? held+1 : 0;
      s.delay=Math.max(s.delay,held);
      s.frames++;prev=S.yaw;requestAnimationFrame(tick);
    };
    tick();
  });
  let wanted=0;
  for(const sign of [1,-1,1,-1]){
    await turn(Math.PI*sign);
    wanted+=Math.PI*sign;
    const view=await state();
    const remaining=await p.evaluate(()=>valley.S.photo.trail.pendingYaw||0);
    assert(Math.abs(view.yaw-wanted)<.003 && Math.abs(remaining)<.003,'unspent turn at '+JSON.stringify({view,remaining}));
  }
  const {run:m,spin}=await p.evaluate(()=>({run,spin}));
  console.log({spin,arm:m.armStep,skips:m.armSkips,hidden:m.hidden,blocked:m.blocked,low:m.lowBlocked});
  assert(spin.maxYaw<=.621 && spin.delay<=8);
  assert(m.armStep<.4 && m.hidden+m.blocked+m.lowBlocked+m.armSkips===0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
