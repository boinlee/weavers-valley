// Real touch controls, four different film surveys. Complete a circuit
// around one outcrop, then walk the four junctions in both orders.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','pass',async({p,state,snap,errors,tilt})=>{
  const {walk,turn,pose,show}=await phone(p,state,snap);
  const go=(x,z)=>walk(x,z,true),half=Math.PI/2;
  const side=Number(process.env.SIDE||1);
  const runTo=(x,z)=>go(side*x,z);
  const rotate=a=>turn(side*a);
  const info=await p.evaluate(sign=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain;
    const mark=g.landmarks.find(v=>v.kind==='ridgeStone' && v.sign===sign);
    window.frameStone=()=>{
      const {camera}=valley.app,slot=t.slots.get(t.index);
      const eye=t.localEye.clone().sub(slot.group.position),v=new T.Vector3(),ray=new T.Raycaster();
      let hits=0,probes=0;
      // Measure the part of the view filled by the near rock, using real
      // collision faces at pixel centres. Exclude the HUD from both runs.
      for(let j=0;j<35;j++)for(let i=0;i<21;i++){
        ray.setFromCamera({x:(i+.5)/10.5-1,y:(j+.5)/17.5-1},camera);
        const hit=g.collision.blocked(eye,v.copy(eye).addScaledVector(ray.ray.direction,3.6));
        probes++;
        if(hit && Math.abs(hit.point.x-mark.x)<1.03 && Math.abs(hit.point.z-mark.z)<2.12)hits++;
      }
      const fraction=hits/probes;
      const shoe=S.third?walker.pos.clone().project(camera):null;
      const peak=v.set(mark.x,mark.y+mark.height,mark.z).add(slot.group.position).project(camera);
      const axis=camera.getWorldDirection(new T.Vector3());
      return {hits,probes,fraction,shoe:shoe?.y,peak:peak.y,angle:Math.asin(-axis.y),zoom:camera.zoom,
        first:!S.third,eye:eye.toArray(),type:mark.style};
    };
    const m=window.spur={frames:0,lap:0,ring:false,feet:0,gap:0,slip:0,step:0,length:0,
      places:[[0,0,t.active.id]],friend:[],through:[],passes:[],bumps:[],peak:0,min:99,contacts:0,near:0};
    let angle,last=walker.pos.clone(),intervals=[],previous;
    function tick(){
      if(S.photo?.trail!==t)return;
      const pos=walker.pos,q=pos.clone().sub(t.zero),slot=t.slotAt(pos.x,pos.z);
      const local=pos.clone().sub(slot.group.position);
      m.frames++;m.step=Math.max(m.step,Math.abs(pos.y-last.y));m.length+=pos.distanceTo(last);last.copy(pos);
      if(slot.cell.terrain.collision.occupied(local,{radius:.267,height:1.3,step:.09}))m.contacts++;
      if(m.places.at(-1)[2]!==slot.cell.id)m.places.push([slot.col,slot.row,slot.cell.id]);
      const friend=t.companion;
      if(friend){
        const next=t.slotAt(friend.pos.x,friend.pos.z);
        if(next && m.friend.at(-1)?.[2]!==next.cell.id)m.friend.push([next.col,next.row,next.cell.id]);
        if(previous && (previous.x*sign<29)!==(sign*(friend.pos.x-t.zero.x)<29)){
          m.through.push(+(friend.pos.z-t.zero.z).toFixed(2));
          m.passes.push([q.x,q.z,S.yaw,friend.guide.goal?.x-t.zero.x,friend.guide.goal?.z-t.zero.z].map(n=>+n.toFixed(2)));
        }
        previous=friend.pos.clone().sub(t.zero);
        if(window.escort && escort.contact+escort.blocked>m.bumps.length && m.bumps.length<8)
          m.bumps.push([q.x,q.z,previous.x,previous.z].map(n=>+n.toFixed(2)));
      }
      if(m.ring){
        const a=Math.atan2(q.z-mark.z,q.x-mark.x);
        if(angle!=null)m.lap+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle))/(2*Math.PI);
        angle=a;
      }
      if(Math.abs(q.x)>19)m.peak=Math.max(m.peak,q.y);
      if(Math.abs(q.x)>22 && q.z< -5.5)m.min=Math.min(m.min,q.y);
      if(S.third){
        for(const [i,leg] of S.photo.traveler.legs.entries()){
          if(leg.lifting){intervals[i]=null;continue;}
          const shoe=leg.foot.localToWorld(new T.Vector3(0,-1,0));
          m.feet++;
          if(intervals[i])m.slip=Math.max(m.slip,shoe.distanceTo(intervals[i]));
          m.gap=Math.max(m.gap,Math.abs(shoe.y-t.heightAt(shoe.x,shoe.z)));
          intervals[i]=shoe;
        }
      }else intervals=[];
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {x:mark.x,z:mark.z,count:mark.count,route:t.stops.map(s=>s.title)};
  },side);
  console.log('start',info);
  const capture=async tag=>{
    await p.waitForTimeout(430);
    const view=await p.evaluate(()=>frameStone());
    console.log('focus',tag,JSON.stringify(view));
    await snap(tag);
    return view;
  };
  const inspect=async tag=>{
    const shoulder=await capture(tag);
    await p.locator('#bView').tap();await p.waitForTimeout(305);
    const eye=await capture(tag+'-eye');
    if(process.env.WIDE){
      await p.setViewportSize({width:1180,height:740});await p.waitForTimeout(360);
      const wide=await capture(tag+'-wide-eye');
      assert(wide.first && wide.fraction<.75);
      await tilt(.48);
      const up=await capture(tag+'-manual');
      assert(Math.abs(up.angle+.48)<.015 && up.zoom===1);
      await tilt(-.48);
    }
    await p.locator('#bView').tap();await p.waitForTimeout(690);
    if(process.env.WIDE){
      const wide=await capture(tag+'-wide');
      assert(!wide.first && wide.shoe>-.93);
      await p.setViewportSize({width:390,height:844});await p.waitForTimeout(730);
    }
    assert(eye.first && !shoulder.first);
    assert(Math.hypot(...eye.eye.filter((_,i)=>i!==1))>22);
    if(!process.env.BEFORE){
      assert(shoulder.shoe>-.86 && shoulder.shoe<.32 && shoulder.peak<.95);
      assert(eye.fraction<.8 && eye.zoom>=.72 && eye.zoom<=1);
    }
    return {shoulder,eye};
  };
  const loop=async back=>{
    const route=[[24.68,-6.5],[33.32,-6.5],[33.32,-21.56],[24.68,-21.56],[24.68,-6.5]];
    const tags=['first','next','far','top','again'];
    const order=back?[3,2,1,0]:[1,2,3,4];
    for(const i of order){
      await runTo(...route[i]);await pose((back?'back-':'')+tags[i]);
      if(back && i===2 || !back && i===1)await rotate(-half);
      if(!back && i===2 || back && i===1)await rotate(half);
    }
  };
  try{
    await runTo(-.36*side,2.38);
    await runTo(9.4,2.38);await rotate(-half);
    await runTo(20.03,2.4);await pose('crest');
    await runTo(24.68,2.3);await rotate(half);
    await p.evaluate(()=>spur.ring=true);
    await walk(24.68*side,-2.57);
    const lane=await pose('lane');await rotate(-half);await inspect('front');
    assert.match(await p.locator('#routeNo').innerText(),/뒷길로/);
    await p.locator('#rNext').tap();
    await p.locator('#walkMap').waitFor({state:'visible',timeout:2000});
    await p.waitForTimeout(250);await snap('bend');
    assert.equal((await state()).index,0);
    assert.match(await p.locator('#walkMap strong').innerText(),/능선 갈림길/);
    await p.locator('#bMap').tap();
    await rotate(half);await walk(24.68*side,-6.49);await rotate(-half);
    await pose('cut');await show('pass-map',/겹바위 뒷길/);
    await p.locator('#where').tap();await p.waitForTimeout(220);
    assert.match(await p.locator('#surveyMade').innerText(),/겹바위/);
    await p.locator('#surveyMade').scrollIntoViewIfNeeded();
    await p.waitForTimeout(180);await snap('source');await p.locator('#where').tap();
    await walk(28.76*side,-6.46);await rotate(-Math.PI);
    await walk(28.76*side,-2.56);await inspect('rear');
    assert.match(await p.locator('#routeNo').innerText(),/뒷길로/);
    if(process.env.PEEK){
      await rotate(-.79);await pose('edge');
      await rotate(.79);
    }
    await rotate(half);await p.waitForTimeout(350);const between=await pose('between');
    await walk(28.76*side,2.29);await rotate(-half);await walk(24.68*side,2.31);
    console.log('corridor',lane.pitch,between.pitch);
    assert(lane.pitch<.36 && between.pitch<.36);
    await p.evaluate(()=>spur.ring=false);await rotate(-half);
    await runTo(24.68,-6.5);await rotate(-half);
    await loop(false);await rotate(Math.PI);await pose('returning');await loop(true);
    await runTo(24.68,2.4);
    if(process.env.SLOPE_TRACE)await p.evaluate(()=>{
      const t=valley.S.photo.trail,h=t.companion,raw=h.guide.advance;
      const trace=window.slope={start:h.pos.clone().sub(t.zero).toArray(),size:h.size,frames:[]};
      h.guide.advance=function(q,to,dt,speed,stop,person){
        const v=person.clone().sub(t.zero),a=to.clone().sub(t.zero);
        trace.frames.push([v.x,v.y,v.z,a.x,a.y,a.z,dt,stop]);
        return raw.apply(this,arguments);
      };
    });
    await runTo(12.51,2.4);await runTo(.19,2.4);await pose('home');
  }finally{
    if(process.env.SLOPE_TRACE){
      const log=await p.evaluate(()=>window.slope);
      if(log)require('node:fs').writeFileSync(process.env.SLOPE_TRACE,JSON.stringify(log));
    }
    const [m,r,h]=await p.evaluate(()=>[spur,run,window.escort]);
    console.log('tour',JSON.stringify(m));console.log('lens',JSON.stringify(r));console.log('friend',JSON.stringify(h),errors);
  }
  const [m,r]=await p.evaluate(()=>[spur,run]);
  assert(Math.abs(Math.abs(m.lap)-1)<.045);
  assert.equal(m.places.length,9);assert.equal(new Set(m.places.map(v=>v[2])).size,4);
  assert.deepEqual(m.places.slice(0,4),m.places.slice(5).reverse());
  if(process.env.ESCORT==='1'){
    const escort=await p.evaluate(()=>window.escort);
    assert.equal(escort.contact+escort.blocked+escort.lost,0);
    // The guide can step over the seam ahead of the player during
    // the initial lap. The round trip itself must visit all four tiles.
    assert.deepEqual(m.friend.slice(-9),m.places);
    assert(m.through.every(z=>Math.min(Math.abs(z+6.5),Math.abs(z+21.56))<2.18));
  }
  assert(m.gap<1e-4 && m.slip<1e-4 && m.peak-m.min>1);
  assert.equal(r.armSkips+r.waiting+r.blocked+r.hidden+r.lowBlocked+m.contacts,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.BEFORE)await p.route('**/js/*.js',route=>{
    const name=new URL(route.request().url()).pathname.split('/').at(-1);
    const path=require('node:path').join(process.env.BEFORE,name);
    if(require('node:fs').existsSync(path))return route.fulfill({path,contentType:'application/javascript'});
    return route.continue();
  });
  await p.setViewportSize({width:390,height:844});await limitFrames(p,30);
})
.catch(e=>{console.error(e);process.exitCode=1;});
