// Turn on the spot, backpedal, cross in reverse and exercise both shortcuts.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','ridge',async({p,turn,move,snap,errors})=>{
  const name=()=>p.locator('#rName').innerText();
  async function check(label,dir){
    const a=await p.evaluate(()=>{
      const t=valley.S.photo.trail, z=valley.walker.pos.z-t.slots.get(t.index).group.position.z;
      return {dir:t.hintDirection,dist:z,button:document.querySelector('#rNext').title,
        meter:document.querySelector('#routeNo').innerText};
    });
    console.log(label,a);
    assert.equal(await name(),label);assert.equal(a.dir,dir);
    assert(a.button.endsWith(dir===1?'(R)':'(Q)'));
    assert.equal(a.meter,(dir===1?'다음':'이전')+' 장소 · '+Math.ceil(12+dir*a.dist)+' m');
  }
  await check('강아지의 마당',1);
  await turn(Math.PI);await check('얼음 호수',-1);await snap('toward-ice');
  await turn(-Math.PI/2);await check('얼음 호수',-1);
  await turn(-Math.PI/2);await check('강아지의 마당',1);
  await p.keyboard.down('s');
  await p.waitForFunction(()=>valley.S.photo.trail.hintDirection===-1);
  assert.equal(await name(),'얼음 호수');
  await p.keyboard.up('s');await p.waitForTimeout(350);
  await turn(Math.PI);await p.keyboard.down('Shift');
  await move('w','z',13.3);await p.keyboard.up('Shift');
  await check('그네 마당',-1);await snap('after-ice');
  await p.keyboard.press('r');
  await p.waitForFunction(()=>valley.S.photo?.id==='ef6178930ef9' && valley.S.photo.trail?.slots?.size===3);
  await turn(Math.PI);await check('얼음 호수',-1);await p.keyboard.press('q');
  await p.waitForFunction(()=>valley.S.photo?.id==='db4d96dfd79d' && valley.S.photo.trail?.slots?.size===3);
  await check('라마의 울타리',1);await turn(Math.PI);
  await p.locator('#rNext').click();
  await p.waitForFunction(()=>valley.S.photo?.id==='c7b5a7ea79df');
  assert.deepEqual(errors,[]);console.log('Reverse crossing, hysteresis, Q, R and destination button passed');
}).catch(e=>{console.error(e);process.exitCode=1;});
