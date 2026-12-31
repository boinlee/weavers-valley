// Measure how much of a narrow view the reference covers, and what the
// media element actually loads during a walk beyond the observed ground.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const before=!!process.env.BEFORE,side=Number(process.env.SIDE||1);
play('ef6178930ef9','pass',async({p,state,snap,errors})=>{
  const {walk,turn}=await phone(p,state,snap);
  const c=await p.context().newCDPSession(p);
  const finger=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
  const go=(x,z)=>walk(side*x,z,true);
  const read=async tag=>{
    await p.waitForTimeout(390);await snap(tag);
    const m=await p.evaluate(()=>{
      const {S}=valley,cam=document.querySelector('#cinema'),fig=cam.querySelector('figure');
      const v=fig.querySelector('video'),b=cam.querySelector('button');
      const box=(fig.hidden?b:fig).getBoundingClientRect();
      const present=getComputedStyle(b).visibility!=='hidden' && !b.hidden;
      const r=document.querySelector('#edge').getBoundingClientRect();
      const clear=r.width===0 || box.right<=r.left || box.left>=r.right || box.bottom<=r.top || box.top>=r.bottom;
      return {id:S.photo.id,has:!!S.photo.film,src:v.getAttribute('src'),t:v.currentTime,muted:v.muted,
        paused:v.paused,hide:fig.hidden,present,clear,area:Math.round(box.width*box.height),
        w:Math.round(box.width),h:Math.round(box.height),label:b.getAttribute('aria-label'),
        pressed:b.getAttribute('aria-pressed'),bound:b.getAttribute('aria-controls'),
        current:S.photo.film?.src??null,loaded:window.views.slice(),played:window.presented};
    });
    console.log(tag,JSON.stringify(m));return m;
  };
  await p.evaluate(()=>{
    const v=document.querySelector('#film video');window.views=[];window.presented=0;
    v.addEventListener('loadstart',()=>views.push(v.getAttribute('src')));
    const count=()=>{if(!v.parentElement.hidden)presented++;v.requestVideoFrameCallback(count);};
    v.requestVideoFrameCallback(count);
  });
  const entry=await read('entry');
  const swipe=async dir=>{
    const prev=(await state()).yaw;
    await finger('touchStart',284,148);
    for(let i=1;i<=8;i++)await finger('touchMove',284-dir*9*i,148);
    await finger('touchEnd');await p.waitForTimeout(500);
    return (await state()).yaw-prev;
  };
  const delta=await swipe(1);
  console.log('drag',delta);
  if(Math.abs(delta)>.1)await swipe(-1);
  if(!before)assert(Math.abs(delta-.324)<.005);
  await go(-.36*side,2.38);await go(9.4,2.38);await turn(-side*Math.PI/2);
  await go(19.88,2.4);
  const high=await read('crest');
  await go(24.68,2.3);await turn(side*Math.PI/2);
  await go(24.68,-6.5);await turn(-side*Math.PI/2);await go(33.32,-6.5);
  const past=await read('beyond');
  await turn(-Math.PI);await go(24.68,-6.5);await turn(side*Math.PI/2);
  await go(24.68,2.3);await turn(-side*Math.PI/2);
  const homePass=await read('near');
  if(!before){
    assert(entry.muted && !entry.hide && high.id===entry.id && past.id!==high.id);
    for(const clip of [high,past,homePass]){
      if(!clip.has){assert(!clip.present && !clip.src);continue;}
      assert(clip.present && clip.hide && clip.paused && clip.clear && clip.h>=40);
      assert(clip.area<entry.area*.27 && clip.pressed==='false' && clip.bound==='film');
    }
    assert(!past.src && !homePass.src && past.loaded.length===0 && homePass.loaded.length===0);
  }
  await go(8.9,2.4);
  const resumed=await read('resume');
  assert(!resumed.hide && resumed.src===resumed.current);
  if(before)return;
  await go(20.1,2.4);await read('folded');
  await p.setViewportSize({width:1180,height:740});
  assert(!(await read('wide')).hide);
  await p.setViewportSize({width:390,height:844});
  assert((await read('portrait')).hide);
  await p.locator('#bMap').tap();
  assert(!(await read('map')).present);await p.locator('#bMap').tap();
  const button=p.locator('#bFilm');
  await button.tap();
  const shown=await read('unfold');
  assert(!shown.hide && shown.pressed==='true' && shown.src===shown.current && shown.clear);
  await go(24.68,2.36);
  assert(!(await read('pinned')).hide);
  await button.tap();
  await go(9.1,2.4);
  const closed=await read('manual');
  assert(closed.hide && closed.paused && closed.present);
  await button.focus();await p.keyboard.press('Enter');
  const open=await read('keyboard');
  assert(!open.hide && open.played>shown.played);
  const m=await p.evaluate(()=>run);
  console.log('tour',JSON.stringify(m),errors);
  assert.equal(m.waiting+m.blocked+m.lowBlocked+m.hidden,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(before)for(const name of ['main.js','style.css','index.html']){
    await p.route(name==='index.html'?'**/':'**/'+name+'*',r=>r.fulfill({
      path:require('node:path').join(process.env.BEFORE,name)}));
  }
  await p.setViewportSize({width:390,height:844});await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
