// Lose sight of the actor on the far side of a solid. The only source
// of steering is the arrow and its displayed distance, not the endpoint
// used for the subsequent assertions. All movements are browser input.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const {readView}=require('./mesh_cairn_view.cjs');
const assert=require('node:assert/strict');
const kind=process.env.SCENE||'rock',third=!!process.env.THIRD;
play('e0124fb3fdbd','pass',async({p,errors,state,snap})=>{
  let mark;
  const {walk,turn}=await phone(p,state,snap);
  const go=(x,z)=>walk(x,z,true);
  const settle=async()=>{
    await p.waitForFunction(()=>{
      const t=valley.S.photo.trail;
      return t.faceHome==null && t.facePitch==null && Math.abs(t.pendingYaw||0)<.002;
    },null,{timeout:4700});
    await p.waitForTimeout(750);
  };
  const aim=async name=>{
    const s=await state();
    if(name==='reveal')await p.locator('#sightWalk').tap({timeout:1800});
    else if(await p.locator('#edge').isVisible())await p.locator('#edge').tap({timeout:2000});
    else await p.keyboard.press('f');
    await settle();await snap(name);
    const r=await readView(p,name);
    const marker=await p.evaluate(()=>{
      const {walker,S}=valley,t=S.photo.trail,h=t.companion||S.photo.hero;
      const vec=x=>x.clone().sub(t.zero).toArray();
      return {from:vec(walker.pos),target:vec(h.o.position),eye:vec(t.localEye),
        edge:document.querySelector('#edge').title,tag:document.querySelector('#routeNo').textContent};
    });
    console.log('check',name,JSON.stringify(marker));
    return {s,r};
  };
  await p.evaluate(()=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail,q=new T.Vector3();
    const m=window.finding={feet:0,gap:0,slip:0,body:0,angle:0,low:Infinity,high:-Infinity,walk:0,drift:0};
    let prev,angle,feet=[],animal;
    function tick(){
      if(t!==S.photo?.trail)return;
      const slot=t.slotAt(walker.pos.x,walker.pos.z),g=slot.cell.terrain;
      q.subVectors(walker.pos,slot.group.position);
      const probe=q.clone();
      if(g.collision.resolve(probe,{radius:.267,height:1.3,step:.09})){
        const push=q.distanceTo(probe);
        m.contacts=(m.contacts||0)+1;m.push=Math.max(m.push||0,push);
        if(t.viewWalk)m.guidedPush=Math.max(m.guidedPush||0,push);
        if(push>.0001)m.body++;
      }
      q.subVectors(walker.pos,t.zero);
      if(m.orbit){
        const a=Math.atan2(q.z-m.orbit.z,q.x-m.orbit.x);
        if(angle!=null)m.angle+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle))/(2*Math.PI);
        angle=a;
      }
      if(t.viewWalk?.follow){
        const target=t.companion.pos;
        if(!animal)animal=target.clone();
        m.drift=Math.max(m.drift,animal.distanceTo(target));
      }
      if(prev)m.walk+=q.distanceTo(prev);
      prev=q.clone();m.low=Math.min(m.low,q.y);m.high=Math.max(m.high,q.y);
      if(S.third)for(const [i,leg] of S.photo.traveler.legs.entries()){
        if(leg.lifting){feet[i]=null;continue;}
        const v=leg.foot.localToWorld(new T.Vector3(0,-1,0));
        if(feet[i])m.slip=Math.max(m.slip,v.distanceTo(feet[i]));
        m.gap=Math.max(m.gap,Math.abs(v.y-t.heightAt(v.x,v.z)));m.feet++;feet[i]=v;
      }else feet=[];
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  if(!third)await p.locator('#bView').tap();
  await go(-.53,2.48);
  if(kind==='follow' || kind==='hill'){
    mark=await p.evaluate(kind=>{
      const {S}=valley,t=S.photo.trail,h=t.companion;
      const o=t.active.terrain.landmarks.find(o=>o.kind==='rock' && (kind==='hill'?o.x>10 && o.height>1.9 && Math.abs(o.z)<2:o.x>3 && o.x<6));
      return {x:o.x,z:o.z,d:Math.max(o.r+.56,h.size*.91)};
    },kind);
    console.log('mark',mark);
    await go(mark.x-mark.d*.45/1.9,2.46);
    await walk(mark.x-mark.d*.45/1.9,mark.z+mark.d);
    await p.waitForTimeout(2650);
  }else if(kind==='bend'){
    const entry=process.env.CLOSE_PASS?13.46:14.65;
    await go(entry,2.47);await go(entry,6.36);await walk(12.19,6.36);
    await turn(1.0);
  }else if(kind==='rock'){
    await go(6.08,2.47);await go(6.08,.89);
  }else if(kind==='shed'){
    await go(-8.84,2.48);await go(-8.84,-11.12);await go(-6.75,-11.12);
  }else if(kind==='fence'){
    await go(8.8,2.48);await go(8.8,-11.39);await go(4.08,-11.39);
  }else throw Error(kind);
  await p.waitForTimeout(450);
  await snap('before');
  if(kind==='follow' && !third && process.env.WORLD==='efe37d174752'){
    assert.equal(await p.locator('#edge').innerText(),'동행 찾기');
  }
  const {s,r}=await aim('focus');
  const directions=()=>p.evaluate(()=>{
    const {walker,S}=valley,t=S.photo.trail,r=t.viewWalk;
    if(!r)return null;
    const b=document.querySelector('#sightWalk');
    const m=new DOMMatrix(getComputedStyle(b.querySelector('svg')).transform);
    const turn=Math.atan2(m.b,m.a)-S.yaw;
    const distance=Number(b.innerText.match(/([0-9.]+) m/)[1]);
    const q=walker.pos.clone().sub(t.zero);
    return {next:!!r.next,x:q.x+Math.cos(turn)*distance,z:q.z+Math.sin(turn)*distance,
      distance,display:b.innerText,angle:turn,to:r.to.clone().sub(t.zero).toArray()};
  });
  const route=await directions();
  console.log('guide',JSON.stringify(route));
  const back=p.locator('#lookBack'),hint=p.locator('#sightWalk');
  assert(await back.isVisible());
  if(route){
    if(kind==='rock' || kind==='shed')assert(r.seen<34);
    assert(Math.hypot(route.x-route.to[0],route.z-route.to[2])<.08);
    await hint.tap();await p.locator('#walkMap').waitFor({state:'visible',timeout:1650});
    await p.waitForTimeout(250);await snap('map');
    assert.match(await p.locator('#walkMap span').first().textContent(),/보이는 곳/);
    if(process.env.SMALL){
      const size=p.viewportSize();await p.setViewportSize({width:320,height:620});await p.waitForTimeout(350);
      await snap('small');const a=await hint.boundingBox(),b=await p.locator('#walkMap').boundingBox();
      assert(a.x+a.width<b.x);await p.setViewportSize(size);await p.waitForTimeout(310);
    }
    await hint.tap();await p.locator('#walkMap').waitFor({state:'hidden',timeout:1650});
    const prev=await state();
    assert(Math.hypot(prev.x-s.x,prev.z-s.z)<.001);
    await walk(route.x,route.z,false);await p.waitForTimeout(430);await snap('there');
    assert(await back.isHidden());
    if(route.next){
      const bend=await directions();console.log('bend',JSON.stringify(bend));
      assert(bend && !bend.next);await snap('corner');
      await walk(bend.x,bend.z,false);await p.waitForTimeout(420);
      await snap('arrived');
    }
    assert.match(await hint.innerText(),/보기/);
    const found=await aim('reveal');
    assert(found.r.seen>16);
    assert(await hint.isHidden());
  }else assert(r.seen>16);
  await back.tap();await settle();
  assert(await hint.isHidden() && await back.isHidden());
  assert(await p.evaluate(()=>!valley.S.photo.trail.walkMark));
  if(process.env.TREK){
    assert(mark && kind==='follow' && route);
    if(!third)await p.locator('#bView').tap();
    await p.waitForTimeout(550);
    await turn(-(await state()).yaw);
    const {x,z}=mark,a=mark.d*.45/1.9;
    const left=x-2.18,right=x+2.28,front=z+2.14,rear=z-2.14;
    await go(route.x,front);await go(x-a,front);
    await p.evaluate(mark=>window.finding.orbit=mark,mark);await p.waitForTimeout(120);
    await go(right,front);await turn(-Math.PI/2);
    await go(right,rear);await go(x,rear);await turn(-Math.PI/2);await snap('behind');
    await p.locator('#bView').tap();await p.waitForTimeout(480);await snap('back');
    await p.locator('#bView').tap();await p.waitForTimeout(420);
    await go(left,rear);await go(left,front);await turn(Math.PI);await go(x-a,front);
    await p.evaluate(()=>window.finding.orbit=null);
    await go(8.85,2.46);await snap('hill');await go(8.85,-10.6);
    await go(8.85,-20.42);assert.equal((await state()).index,1);
    await turn(Math.PI);await snap('other');await go(8.85,-8.55);await go(8.85,2.48);
    await turn(-Math.PI);await go(-.55,2.48);await snap('home');
  }
  const {run:m,finding:v}=await p.evaluate(()=>({run,finding}));
  console.log('journey',JSON.stringify(m));console.log('walk',JSON.stringify(v));
  assert.equal(v.body+m.waiting+m.hidden+m.blocked+m.lowBlocked,0);assert.deepEqual(errors,[]);
  assert(v.drift<.02);
  if(process.env.TREK){
    assert(v.feet>120 && v.slip<1e-4 && v.gap<1e-4 && v.high-v.low>1);
    assert(Math.abs(Math.abs(v.angle)-1)<.04);
    assert(m.ids.length===3 && m.ids[0]===m.ids[2]);
  }
},async p=>{
  await p.setViewportSize(process.env.WIDE?{width:1180,height:740}:{width:390,height:844});
  await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
