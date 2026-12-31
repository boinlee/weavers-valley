// Enter through both moving passages, including from the neighbouring
// cell. Use real movement, touch turns and the unmodified walking camera.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const fixed=process.env.FIXED==='1';
play(fixed?'c7b5a7ea79df':'e0124fb3fdbd',fixed?'swing':'shed',async({p,move,turn,state,errors,snap})=>{
  const report=await p.evaluate(async fixed=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain,c=g.panelFrame;
    const {walkerShape}=await import('./js/pathcheck.js');
    if(g.gates?.length!==(fixed?1:2))throw Error('Missing gates '+JSON.stringify(c.gates));
    const rec=window.doors={frames:0,step:0,drift:0,hits:0,overlap:0,ground:0,active:[],closed:0,tests:0};
    const pos=new T.Vector3();
    const gates=g.gates.map(gate=>{
      const {a,b,z,side,leaves}=gate;
      for(let i=0;i<=50;i++){
        const x=a+.16+(b-a-.32)*i/50,y=g.at(x,z);
        rec.tests++;
        const q=pos.set(x,y,z);
        if(g.collision.occupied(q,walkerShape))rec.closed++;
        rec.ground=Math.max(rec.ground,Math.abs(y-c.fenceY));
      }
      return {a,b,z,side,inferred:gate.inferredSide,leaves:leaves.length,phase:gate.phase};
    });
    const seen=new Map();
    function tick(){
      if(S.photo?.trail!==t || t.closed)return;
      const slot=t.slots.get(0);
      if(slot){
        const local=pos.subVectors(walker.pos,slot.group.position);
        rec.frames++;
        for(const {phase,a,b,z,leaves,side} of g.gates){
          if(local.x>a+.1 && local.x<b-.1 && Math.abs(local.z-z)<.21){
            rec.active.push([side,phase]);
            if(phase<.999)rec.hits++;
          }
          for(const {index,mover} of leaves){
            const x=slot.group.children[index].position.x;
            if(seen.has(index))rec.step=Math.max(rec.step,Math.abs(x-seen.get(index)));
            seen.set(index,x);
            rec.drift=Math.max(rec.drift,Math.abs(x-mover.pivot.position.x));
            if(g.collision.overlaps(local,mover,walkerShape.radius,walkerShape.height,walkerShape.step))rec.overlap++;
          }
        }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {gates,coverage:c.gates.map(g=>g.coverage),strips:c.strips.length,closed:rec.closed,ground:rec.ground};
  },fixed);
  console.log('gate plan',JSON.stringify(report),await state());
  const phase=()=>p.evaluate(()=>valley.S.photo.trail.slots.get(0).cell.terrain.gates.map(g=>g.phase));
  const view=async()=>{await p.keyboard.press('v');await p.waitForTimeout(340);};
  const go=async(key,axis,value)=>{
    await p.keyboard.down('Shift');
    try{await move(key,axis,value);}finally{await p.keyboard.up('Shift');}
  };
  const finish=async name=>{await p.waitForTimeout(1350);console.log(name,await phase(),await state());await snap(name);};
  const mid=report.gates[0],alley=report.gates[1];
  const shut=report.gates.map(()=>0);
  if(fixed){
    assert.equal(mid.inferred,1);
    assert.equal(mid.leaves,2);
  }
  try{
    await snap('start');
    await go('w','z',mid.z+5.6);
    await view();assert.deepEqual(await phase(),shut);await snap('closed');
    await move('w','z',mid.z+4.48);
    await snap('opening');await p.waitForTimeout(740);await snap('open');assert.equal((await phase())[0],1);
    await view();await go('w','z',mid.z-1.13);
    await turn(Math.PI);await snap('rear');
    await go('s','z',Math.min(-23.87,mid.z-9.1));await finish('neighbour');
    assert.equal((await state()).index,1);
    assert.deepEqual(await phase(),shut);
    if(fixed){
      await go('w','z',mid.z-5.4);await snap('closed-reverse');
      await go('w','z',mid.z-1.08);await snap('open-reverse');
      assert.equal((await phase())[0],1);
      await go('w','z',-3.8);await turn(-Math.PI);await snap('back');
    }else{
      await go('w','z',-11.29);
      await go('d','x',(alley.a+alley.b)*.5+.09);await snap('side');
      await go('w','z',-5.17);await turn(-Math.PI);await snap('back');
      await go('w','z',-11.05);await go('d','x',-.27);
    }
    await go('s','z',-.1);await finish('home');
    assert.deepEqual(await phase(),shut);
    assert.equal((await state()).index,0);
  }finally{
    const {m,r}=await p.evaluate(()=>({m:window.run,r:window.doors}));
    const seen=new Set(r.active.map(([side])=>side));
    console.log('motion',JSON.stringify({...r,active:r.active.length,seen:[...seen]}),JSON.stringify(m),errors);
    assert.equal(r.closed,r.tests);assert.equal(r.drift+r.overlap+r.hits,0);
    assert.equal(m.hidden+m.waiting+m.blocked+m.lowBlocked+m.armSkips,0);
    assert.deepEqual(errors,[]);
  }
  assert.equal(await p.evaluate(()=>new Set(window.doors.active.map(q=>q[0])).size),report.gates.length);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
