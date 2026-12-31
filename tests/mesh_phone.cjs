// Drive a Studio walk using touch events only.
const assert=require('node:assert/strict');
async function phone(p,state,snap){
  const c=await p.context().newCDPSession(p);
  const send=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y}]});
  const walk=async(x,z,run=false)=>{
    const q=await state(),a=x-q.x,b=z-q.z,d=Math.hypot(a,b);
    if(d<.084)return;
    const s=Math.sin(q.yaw),v=Math.cos(q.yaw),length=run?60:38;
    await send('touchStart',85,556);
    try{
      await send('touchMove',85+length*(a*v-b*s)/d,556+length*(a*s+b*v)/d);
      await p.waitForFunction(([x,z,a,b,r])=>{
        const {walker,S}=valley,t=S.photo.trail;
        return (x+t.zero.x-walker.pos.x)*a+(z+t.zero.z-walker.pos.z)*b<=r;
      },[x,z,a/d,b/d,run?.157:.071],{timeout:22000});
    }catch(e){console.log('stuck',x,z,await state());throw e;}
    finally{await send('touchEnd');}
    await p.waitForTimeout(260);
    const end=await state();
    console.log('arrived',end.x.toFixed(3),end.z.toFixed(3),end.yaw.toFixed(3));
    assert(Math.hypot(end.x-x,end.z-z)<(run?.45:.24));
  };
  const turn=async angle=>{
    // The right-hand drag must stay out of the steering stick on wide displays.
    const width=p.viewportSize().width;
    const n=Math.ceil(Math.abs(angle)/.7),x=Math.max(0,width-390)+(angle>0?357:204);
    for(let j=0;j<n;j++){
      await send('touchStart',x,377);
      for(let i=1;i<=8;i++)await send('touchMove',x-angle*i/(.0045*n*8),377);
      await send('touchEnd');
    }
    await p.waitForFunction(()=>Math.abs(valley.S.photo.trail.pendingYaw||0)<.001,null,{timeout:1750});
    await p.waitForTimeout(760);
  };
  const pose=async name=>{
    const aim=await p.evaluate(()=>{
      const {S}=valley,t=S.photo.trail;
      return {yaw:S.yaw,pitch:t.elevation,arm:t.cameraEase};
    });
    console.log(name,aim);await snap(name);return aim;
  };
  const show=async(name,label)=>{
    await p.locator('#bMap').tap();
    await p.waitForTimeout(300);
    await snap(name);
    assert.match(await p.locator('#walkMap strong').innerText(),label);
    await p.locator('#bMap').tap();
    await p.locator('#walkMap').waitFor({state:'hidden',timeout:1500});
  };
  return {walk,turn,pose,show};
}
module.exports={phone};
