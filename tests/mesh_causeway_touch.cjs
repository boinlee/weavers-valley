// From the channel, round the other pier, climb the reverse side,
// check the summit, and continue into the next tile on foot.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','outcrop',async({p,state,errors,snap})=>{
  const {walk,turn,pose,show}=await phone(p,state,snap);
  await walk(-.46,-11.3,true);
  await walk(-.46,-22,true);
  const {x,z,span}=await p.evaluate(()=>{
    const t=valley.S.photo.trail,plan=t.active.terrain.crossing;
    return {x:plan.x,z:plan.z+t.slots.get(t.index).group.position.z-t.zero.z,span:plan.span};
  });
  await walk(-.46,z-.33);
  await turn(-Math.PI/2);
  await pose('west');
  await walk(x,z+.25);
  const low=await state();
  await pose('pass');await show('pass-map',/돌다리 아래/);
  await turn(Math.PI/2);await pose('pier');
  await turn(Math.PI/2);await pose('reverse');
  await turn(-Math.PI);await walk(8.71,z-.24);
  await turn(Math.PI/2);await walk(8.71,z-span-.52,true);
  await walk(x,z-span-.52);
  await turn(Math.PI);
  await walk(x-.31,z-.18,true);
  const high=await state();
  await pose('crest');await show('crest-map',/돌다리 위/);
  await turn(-Math.PI/2);await pose('east');
  await turn(-Math.PI/2);
  await walk(x+.18,z-span-.62,true);
  await walk(-.46,z-span-.62,true);
  await walk(-.46,-40.2,true);await pose('neighbour');
  await turn(Math.PI);
  await walk(-.46,-33,true);
  await walk(-.46,-22,true);
  await walk(-.46,-11.3,true);
  await walk(-.46,.19,true);await pose('home');
  const m=await p.evaluate(()=>run);
  console.log('walk',high.y-low.y,JSON.stringify(m),errors);
  assert(high.y-low.y>3);
  assert.equal(m.ids.length,5);assert.equal(m.ids.at(-1),m.start);
  assert.equal(m.waiting+m.hidden+m.blocked+m.lowBlocked+m.armSkips,0);
  assert.deepEqual(errors,[]);
},async p=>{await p.setViewportSize({width:390,height:844});await limitFrames(p,30);})
.catch(e=>{console.error(e);process.exitCode=1;});
