// Read the rendered heading, not the raw pointer yaw, while fast
// drags turn the lens through a complete revolution at a real post.
const assert=require('node:assert/strict');
async function flick(p,snap,name,sign){
  const c=await p.context().newCDPSession(p);
  const send=(type,x)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y:388}]});
  const start=await p.evaluate(()=>{
    const {S}=valley,t=S.photo.trail;
    const log=window.wireFlick={samples:[],start:performance.now()};
    const end=()=>{log.release=performance.now();};
    window.addEventListener('pointerup',end,true);
    function tick(){
      if(log.done){window.removeEventListener('pointerup',end,true);return;}
      log.samples.push([performance.now(),t.cameraTrack.yaw,t.pendingYaw,t.elevation,t.cameraEase]);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);return S.yaw;
  });
  const angle=sign*Math.PI,expected=start+2*angle;
  // Keep the initial point on the look side, even for the reverse drag.
  const count=sign>0?2:3,x=sign>0?1030:574;
  for(let i=0;i<count;i++){
    await send('touchStart',x);
    for(let j=1;j<=3;j++)await send('touchMove',x-2*angle*j/(.0045*count*3));
    await send('touchEnd');
  }
  await p.waitForFunction(goal=>Math.abs(valley.S.photo.trail.cameraTrack.yaw-goal)<.003,expected,{timeout:2200});
  await p.waitForTimeout(140);
  const m=await p.evaluate(goal=>{
    const log=wireFlick;log.done=true;
    const seen=log.samples.find(([time,yaw])=>time>=log.release && Math.abs(yaw-goal)<.003);
    return {drag:log.release-log.start,delay:seen?.[0]-log.release,
      final:log.samples.at(-1)[1],goal,count:log.samples.length};
  },expected);
  console.log('flick',name,JSON.stringify(m));
  assert(Math.abs(m.final-expected)<.003 && m.delay>=0 && m.delay<900);
  await p.waitForTimeout(780);await snap(name+'-flick');await c.detach();
}
module.exports={flick};
