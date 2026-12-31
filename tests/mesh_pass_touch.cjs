// Use the phone stick for all travel and thumb gestures for the camera.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const solo=!!process.env.SOLO;
const field=process.env.WORLD==='efe37d174752';
play('db4d96dfd79d',field?'tree':'ridge',async({p,state,errors,snap})=>{
  await p.setViewportSize({width:390,height:844});
  const c=await p.context().newCDPSession(p);
  const touch=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
  const stick=async(dx,dy,axis,target,inspect)=>{
    const sign=Math.sign(target-(await state())[axis]);
    await touch('touchStart',88,552);
    try{
      await touch('touchMove',88+dx*60,552+dy*60);
      await p.waitForFunction(([axis,target,sign])=>{
        const {walker,S}=valley;return (walker.pos[axis]-S.photo.trail.zero[axis]-target)*sign>=0;
      },[axis,target,sign],{timeout:16000});
      if(inspect)await inspect();
    }finally{await touch('touchEnd');}
    await p.waitForTimeout(300);
  };
  await stick(0,1,'z',2.31);
  if(field)await snap('start');
  await p.locator('#bMap').tap();
  const inspect=async name=>{
    const status=await p.evaluate(()=>{
      const get=s=>document.querySelector(s);
      const hint=get('#routeNo'),box=get('#walkMap').getBoundingClientRect();
      return [get('#rName').innerText,hint.innerText,box.right-innerWidth,hint.scrollWidth-hint.clientWidth,
        valley.S.photo.trail.column,get('#walkMap strong').innerText];
    });
    console.log(name,status);await snap(name);return status;
  };
  let east;
  await stick(1,0,'x',24,async()=>{east=await inspect('east');});
  // On the five-film route the meadow leads to the ice lake. In a
  // generated extension the same heading leads to the sunny clearing.
  const extension=await p.evaluate(()=>!!valley.S.photo.trail.explore);
  const next=field?(extension?'햇살 공터':'얼음 호수'):(solo?'눈꽃 바위문':'강아지의 마당');
  assert(east[1].includes('동쪽') && east[0]===next);
  await stick(1,0,'x',31.54);
  const entry=await inspect('crossed');assert.equal(entry[4],1);
  if(solo){
    await p.locator('#where').tap();await p.waitForTimeout(170);await snap('source');
    assert((await p.locator('#surveyMade').innerText()).includes('영상 바깥'));
    await p.locator('#where').tap();
    await p.locator('#rNext').tap();
    assert(await p.locator('#walkMap').isVisible());
    assert.equal((await state()).index,0);
  }
  await p.locator('#bView').tap();
  let west;
  await stick(-1,0,'x',30.5,async()=>{west=await inspect('west');});
  await stick(-1,0,'x',19);
  await p.locator('#bView').tap();
  await stick(-1,0,'x',.9);
  const back=await inspect('home');assert.equal(back[4],0);
  assert(west[1].includes('서쪽') && west[0]===(field?'숲 옆 들판':'얼음 호수'));
  if(solo){
    await p.locator('#rPrev').tap();
    await p.waitForFunction(()=>valley.S.photo.trail.faceHome==null,null,{timeout:2500});
    const q=await state();
    assert(Math.abs(Math.atan2(q.x,q.z)-q.yaw)<.005);
  }
  const r=await p.evaluate(()=>run);
  console.log('touch',JSON.stringify(r),errors);
  for(const a of [east,entry,west,back])assert(a[2]<=1 && a[3]<=1);
  assert.equal(r.waiting+r.blocked+r.hidden+r.armSkips,0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
