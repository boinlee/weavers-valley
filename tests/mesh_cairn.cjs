// Walk all four sides of the cairn, looking back at its shadow/high trail,
// then leave the neighbouring valley by the route used to arrive.
const {play,limitFrames}=require('./mesh_play.cjs');
const {trailSight}=require('./mesh_trail_sight.cjs');
const {overlook}=require('./mesh_overlook.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
const sign=Number(process.env.SIDE||1);
const pair=!!process.env.PAIR_VIEW;
play('efe37d174752','pass',async({p,state,snap,errors})=>{
  const {walk,turn,show,pose}=await phone(p,state,snap);
  const go=(x,z)=>walk(sign*x,z,true),spin=a=>turn(sign*a),half=Math.PI/2;
  const views={};
  const sample=async label=>{
    if(pair)views[label]=await require('./mesh_cairn_view.cjs').readView(p,label);
  };
  const vista=async label=>{
    await sample(label+'-early');
    if(process.env.SIGHT || pair)await p.waitForTimeout(1050);
    await snap(label);await sample(label);
    if(process.env.SIGHT)console.log('sight',label,JSON.stringify(await trailSight(p)));
  };
  const path=await p.evaluate(sign=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain;
    const mark=g.landmarks.find(o=>o.kind==='cairn' && Math.sign(o.x)===sign);
    const shelf=g.paths.heights.flank(sign).shelf;
    const from=shelf?.from??19.75,to=shelf?.to??24.68;
    const points=Array.from({length:5},(_,i)=>{
      const u=to+(from-to)*i/4,z=shelf?.path(u)??8.23;
      return [u,z,g.at(sign*u,z)];
    });
    const m=window.round={frames:0,angle:0,gap:0,slip:0,step:0,foot:0,blocked:0,high:-10,low:10};
    let prev,angle,feet=[];
    function tick(){
      if(S.photo?.trail!==t || m.done)return;
      const q=walker.pos.clone().sub(t.zero),a=Math.atan2(q.z-mark.z,q.x-mark.x);
      if(m.active){
        if(angle!==undefined)m.angle+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle));
        m.low=Math.min(m.low,q.y);m.high=Math.max(m.high,q.y);
        if(g.collision.occupied(q,{radius:.267,height:1.3,step:.09}))m.blocked++;
        if(prev)m.step=Math.max(m.step,Math.abs(q.y-prev.y));
        if(S.third)for(const [i,leg] of S.photo.traveler.legs.entries()){
          if(leg.lifting){feet[i]=null;continue;}
          const v=leg.foot.localToWorld(new T.Vector3(0,-1,0));
          if(feet[i])m.slip=Math.max(m.slip,feet[i].distanceTo(v));
          m.gap=Math.max(m.gap,Math.abs(t.heightAt(v.x,v.z)-v.y));m.foot++;feet[i]=v;
        }else feet=[];
        m.frames++;
      }
      prev=q;angle=a;requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {mark,points,count:shelf?.count};
  },sign);
  console.log('path',JSON.stringify(path));
  assert(path.count>0 || process.env.BEFORE);
  await go(-.36*sign,2.38);await go(9.4,2.38);await spin(-half);
  await go(19.76,2.4);
  await p.evaluate(()=>window.round.active=true);
  await go(24.68,2.31);await spin(-half);await go(...path.points[0]);await spin(-half);await pose('climb');
  await go(...path.points[1]);await go(...path.points[2]);await spin(-half);
  await pose('top');await sample('top');
  if(!process.env.BEFORE)await show('map',/돌탑 뒷길/);
  await p.locator('#bView').tap();await p.waitForTimeout(390);await vista('back');
  await spin(half);await vista('valley');
  if(pair){
    // The camera should be able to pan without the actor cutting across
    // the line of sight. Check the trail before looking at the animal.
    const {back:ridge,valley}=views;
    for(const shot of [ridge,valley]){
      assert(!shot.third && shot.aim<.05 && shot.path<.14 && shot.alpha===1);
    }
    const displacement=(a,b)=>Math.hypot(a.pos[0]-b.pos[0],a.pos[1]-b.pos[1]);
    assert(displacement(ridge,valley)<.06);
    const previous=await state();
    const toggle=async selector=>{
      const b=p.locator(selector);
      if(process.env.WIDE || await b.isHidden())await p.keyboard.press('f');
      else await b.tap({timeout:2100});
      await p.waitForTimeout(130);
    };
    await toggle('#edge');
    await p.waitForFunction(()=>valley.S.photo.trail.faceHome==null && valley.S.photo.trail.facePitch==null);
    await p.waitForTimeout(550);
    await snap('focused');await sample('focused');
    const end=await state();
    assert(Math.hypot(end.x-previous.x,end.z-previous.z)<.02);
    assert(await p.locator('#lookBack').isVisible());
    assert(views.focused.fill>.005 && views.focused.ext.every(n=>Math.abs(n)<1));
    assert(displacement(views.focused,valley)<.06);
    await toggle('#lookBack');
    await p.waitForFunction(()=>valley.S.photo.trail.faceHome==null && valley.S.photo.trail.facePitch==null);
    await p.waitForTimeout(860);
    const back=await state();
    assert(Math.abs(Math.sin(previous.yaw-back.yaw))<.004 && Math.cos(previous.yaw-back.yaw)>0);
    assert(await p.locator('#lookBack').isHidden());
    await snap('return');await sample('return');
    assert(Math.abs(views.return.pitch-valley.pitch)<.004);
    assert(Math.abs(views.return.zoom-valley.zoom)<.004);
  }
  const outlooks=[];
  async function inspect(label){
    const m=await overlook(p);outlooks.push(m);
    console.log('outlook',label,JSON.stringify(m));
  }
  if(process.env.OUTLOOK){
    await inspect('main');
    await spin(.18);await snap('right');await inspect('right');
    await spin(-.36);await snap('left');await inspect('left');await spin(.18);
  }
  await p.locator('#bView').tap();await p.waitForTimeout(380);
  if(pair){
    await p.keyboard.press('f');
    await p.waitForFunction(()=>!document.querySelector('#lookBack').hidden && valley.S.photo.trail.faceHome==null && Math.abs(valley.S.photo.trail.pendingYaw||0)<.001,null,{timeout:5000});
    await p.waitForTimeout(620);await snap('both');await sample('both');
    assert(views.both.third && views.both.seen>100);
    assert(views.both.upper>0 && views.both.covered/views.both.upper<.08);
    assert(views.both.ext.every(n=>Math.abs(n)<1));
    if(views.top.size<.7)assert(views.top.seen>100 && views.top.covered===0);
    await p.keyboard.press('f');await p.waitForTimeout(1450);
  }
  if(process.env.OUTLOOK){await snap('away');await inspect('third');}
  if(process.env.OUTLOOK && !process.env.BEFORE){
    assert.equal(outlooks.length,4);
    const world=process.env.WORLD||'efe37d174752';
    if(['efe37d174752','e0124fb3fdbd','c7b5a7ea79df'].includes(world)){
      assert(outlooks[0].fraction<.13,'Dense foliage in the centre of the lookout');
      assert.equal(outlooks[0].hit,0);
    }
  }
  await go(...path.points[3]);await go(...path.points[4]);await spin(-half);
  await go(19.76,2.4);await spin(-half);
  const m=await p.evaluate(()=>{window.round.done=true;return window.round;});
  console.log('summit',JSON.stringify(m));
  await go(27.11,2.45);await go(34.1,2.38);await pose('other');await spin(Math.PI);await pose('turn');await sample('turn');
  await go(24.68,2.37);await go(17.51,2.4);await go(8.78,2.4);await go(.24,2.38);await pose('home');await sample('home');
  const [r,h]=await p.evaluate(()=>[run,window.escort]);
  console.log('camera',JSON.stringify(r));console.log('guide',JSON.stringify(h),errors);
  assert.deepEqual(errors,[]);
  assert(Math.abs(Math.abs(m.angle)-Math.PI*2)<.07 && m.frames>70);
  assert(m.gap<1e-4 && m.slip<1e-4 && m.step<.21 && m.foot>60);
  assert.equal(m.blocked+r.armSkips+r.hidden+r.blocked+r.waiting+r.lowBlocked,0);
  assert.equal(r.ids.length,3);assert.equal(r.ids[0],r.ids[2]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
  if(process.env.BEFORE)await p.route('**/js/*.js*',r=>{
    const file=require('node:path').join(process.env.BEFORE,new URL(r.request().url()).pathname.split('/').at(-1));
    return require('node:fs').existsSync(file)?r.fulfill({path:file,contentType:'application/javascript'}):r.continue();
  });
  await p.setViewportSize(process.env.WIDE?{width:1180,height:740}:{width:390,height:844});await limitFrames(p,30);
},pair?require('./mesh_escort.cjs'):undefined).catch(e=>{console.error(e);process.exitCode=1;});
