// Orbit the moving subject on the ice, look back through the fence, and
// walk into the desert and back. All camera and player motion is user input.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const ice='db4d96dfd79d',sand='ef6178930ef9';
play(ice,'ridge',async({p,snap,move,turn,tilt,state,errors})=>{
  const origin=await p.evaluate(()=>{
    const {S,walker}=valley,t=S.photo.trail,h=t.active.hero;
    const center=h.path[0].clone().sub(t.zero);
    const m=window.orbit={angle:0,nearest:Infinity,dist:0,frames:0};
    let last,prev;
    function check(){
      if(S.photo?.trail!==t || m.done)return;
      const pos=walker.pos.clone().sub(t.zero),a=Math.atan2(pos.z-center.z,pos.x-center.x);
      if(prev){
        m.angle+=Math.atan2(Math.sin(a-last),Math.cos(a-last));m.dist+=pos.distanceTo(prev);
      }
      m.nearest=Math.min(m.nearest,Math.hypot(pos.x-center.x,pos.z-center.z));
      last=a;prev=pos;m.frames++;requestAnimationFrame(check);
    }
    check();
    return {center,feet:h.feet.feet.length,repair:h.feet.mesh.userData.contactRepair};
  });
  console.log('origin',JSON.stringify(origin));
  const original=!!process.env.ORIGINAL;
  assert.equal(origin.feet,original?3:4);
  const panel=async(name,expected)=>{
    await p.keyboard.press('i');
    const note=await p.locator('#surveyNote').innerText();
    assert.equal(note.includes('겹쳐 보인 두 발'),expected);
    if(expected)assert(note.includes(origin.repair.frames+'장 중 '+origin.repair.separated+'장'));
    await snap(name);
    await p.keyboard.press('Escape');
  };
  await panel('ice-evidence',!original);
  const look=async name=>{
    const {x,z}=await state();
    const angle=Math.atan2(x-origin.center.x,z-origin.center.z);
    await turn(angle);
    await snap(name);
    await turn(-angle);
  };
  await snap('ice-front');
  await p.keyboard.press('v');await tilt(-.255);
  await move('d','x',2.52);
  await move('w','z',-2.34);await look('ice-side');
  await move('w','z',-5.96);await move('a','x',-1.04);
  await look('ice-behind');
  await move('a','x',-4.31);await move('s','z',-2.2);await look('ice-reverse');
  await move('s','z',1.5);await move('d','x',.83);
  const loop=await p.evaluate(()=>{orbit.done=true;return orbit;});
  console.log('orbit',loop);
  assert(Math.abs(Math.abs(loop.angle)-2*Math.PI)<.14 && loop.nearest>1.6);
  await tilt(.255);await p.keyboard.press('v');
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-8.78);await turn(Math.PI);await snap('ice-fence');await turn(-Math.PI);
    await move('w','z',-22.35);
    assert.equal((await state()).index,1);await panel('sand-evidence',false);
    await turn(Math.PI);await snap('sand-return');
    await move('w','z',1.4);await turn(-Math.PI);
    await snap('ice-home');await panel('ice-again',!original);
  }finally{await p.keyboard.up('Shift');}
  const m=await p.evaluate(()=>window.run);console.log('walk',JSON.stringify(m));
  assert.deepEqual(errors,[]);assert.deepEqual(m.ids,[ice,sand,ice]);
  assert.equal(m.waiting+m.blocked+m.skip+m.hidden+m.armSkips+m.lowBlocked,0);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
