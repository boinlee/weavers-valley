// Repeat the same touch sweep at a few offsets. Depending on frame
// timing, the shoulder can get through a notch before the feet ray.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','pass',async({p,state,snap,errors})=>{
  const {walk,turn}=await phone(p,state,snap),s=Number(process.env.SIDE||-1);
  const half=Math.PI/2;
  await walk(-.36,2.38,true);
  await walk(s*9.4,2.38,true);await turn(-s*half);
  await walk(s*20.03,2.4,true);await walk(s*24.68,2.3,true);await turn(s*half);
  const turns=[];
  for(const z of [-2.57,-2.96,-2.32,-2.65]){
    await walk(s*24.68,z,true);
    for(const angle of [-half,half,half,-half]){
      const before=await state();
      await turn(s*angle);
      const after=await state();
      turns.push([after.x,after.z,after.yaw,after.yaw-before.yaw-s*angle]);
    }
  }
  const m=await p.evaluate(()=>run);
  console.log('sweeps',JSON.stringify({turns:turns.length,delta:Math.max(...turns.map(t=>Math.abs(t[3]))),...m}));
  assert(turns.every(t=>Math.abs(t[3])<.01));
  assert.equal(m.armSkips+m.blocked+m.hidden+m.lowBlocked+m.waiting,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.PREV_LENS)await p.route('**/js/landscape.js*',r=>r.fulfill({path:process.env.PREV_LENS,contentType:'application/javascript'}));
  await p.setViewportSize({width:390,height:844});await limitFrames(p,15);
}).catch(e=>{console.error(e);process.exitCode=1;});
