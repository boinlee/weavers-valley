// Enter from the pass, go around the rock through the new channel, then
// stay on one side of its centreline for two continuous north/south legs.
const {play,limitFrames}=require('./mesh_play.cjs');
const {trailSight}=require('./mesh_trail_sight.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
const sign=Number(process.env.SIDE||1);
play('efe37d174752','pass',async({p,state,snap,errors})=>{
  const {walk,turn,pose,show}=await phone(p,state,snap);
  const go=(x,z)=>walk(x*sign,z,true),spin=a=>turn(sign*a),half=Math.PI/2;
  if(process.env.GUIDE_TRACE)await p.evaluate(()=>{
    const t=valley.S.photo.trail,h=t.companion,raw=h.guide.advance;
    const log=window.guideTrip={start:h.pos.clone().sub(t.zero).toArray(),size:h.size,frames:[],trail:[],hits:[]};
    h.guide.advance=function(q,to,dt,speed,stop,person){
      const v=person.clone().sub(t.zero),a=to.clone().sub(t.zero);
      log.frames.push([...v.toArray(),...a.toArray(),dt,stop]);
      const result=raw.apply(this,arguments),goal=this.goal?.clone().sub(t.zero);
      const room=Math.hypot(q.x-person.x,q.z-person.z)-this.clearance;
      if(room<-.002)log.hits.push([log.frames.length-1,v.x,v.z,q.x-t.zero.x,q.z-t.zero.z,room]);
      log.trail.push([q.x-t.zero.x,q.z-t.zero.z,goal?.x,goal?.z,this.points.length,room]);
      return result;
    };
  });
  await go(-.36*sign,2.38);await go(9.4,2.38);await spin(-half);
  await go(20.03,2.4);await go(24.68,2.3);await spin(half);
  await go(24.68,-6.49);await spin(-half);await go(28.72,-6.48);
  await spin(-Math.PI);await go(28.72,-2.57);await pose('rear');
  await spin(half);await show('map',/돌틈길/);await pose('opening');
  await p.evaluate(()=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail;
    let feet=[],last=walker.pos.clone();
    const m=window.notch={frames:0,gap:0,slip:0,samples:0,step:0,off:0,contacts:0,cells:[],max:0,changes:0,bad:[],flips:[]};
    let prev;
    function tick(){
      if(S.photo?.trail!==t || m.done)return;
      const pos=walker.pos,slot=t.slotAt(pos.x,pos.z),q=pos.clone().sub(slot.group.position);
      if(t.column!==0||Math.abs(29-Math.abs(q.x))>.55)m.off++;
      if(slot.cell.terrain.collision.occupied(q,{radius:.267,height:1.3,step:.09}))m.contacts++;
      const friend=t.companion;
      if(friend){
        const h=t.slotAt(friend.pos.x,friend.pos.z);
        if(prev!=null && h?.col!==prev){
          m.changes++;
          m.flips.push([pos.z-t.zero.z,S.yaw,friend.pos.x-pos.x,friend.pos.z-pos.z,friend.guide.goal?.x-pos.x,friend.guide.goal?.z-pos.z].map(v=>+v.toFixed(2)));
        }
        prev=h?.col;
        const d=Math.hypot(pos.x-friend.pos.x,pos.z-friend.pos.z);
        if(d>m.max){m.max=d;m.at=[q.x,q.z,t.index,friend.pos.x-t.zero.x,friend.pos.z-t.zero.z];}
        if(d<friend.guide.clearance-.002 && m.bad.length<5)m.bad.push([q.x,q.z,t.index]);
      }
      m.step=Math.max(m.step,Math.abs(last.y-pos.y));last.copy(pos);m.frames++;
      if(m.cells.at(-1)!==t.index)m.cells.push(t.index);
      if(S.third)for(const [j,leg] of S.photo.traveler.legs.entries()){
        if(leg.lifting){feet[j]=null;continue;}
        const v=leg.foot.localToWorld(new T.Vector3(0,-1,0));
        if(feet[j])m.slip=Math.max(m.slip,v.distanceTo(feet[j]));
        m.gap=Math.max(m.gap,Math.abs(v.y-t.heightAt(v.x,v.z)));m.samples++;feet[j]=v;
      }else feet=[];
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  await go(28.72,9.6);await pose('south');
  await go(28.72,20.9);await pose('pass');await spin(-Math.PI);
  await p.locator('#bView').tap();await p.waitForTimeout(500);await snap('lookback');
  const reports=[];
  async function view(label){
    if(!process.env.SIGHT)return;
    await snap(label);
    const report=await trailSight(p);reports.push(report);
    console.log('sight',label,JSON.stringify(report));
  }
  await view('glance');
  await go(28.72,4.7);await view('approach');
  await p.locator('#bView').tap();await p.waitForTimeout(700);
  await go(28.72,-8.6);await pose('north');await go(28.72,-25.85);
  await spin(Math.PI);await pose('reverse');
  if(process.env.SIGHT){
    await p.locator('#bView').tap();await p.waitForTimeout(500);await view('other');
    await p.locator('#bView').tap();await p.waitForTimeout(500);
  }
  await go(28.72,-2.53);
  const m=await p.evaluate(()=>{window.notch.done=true;return window.notch;});
  console.log('notch',JSON.stringify(m));
  await go(28.72,2.32);await spin(-half);await go(24.68,2.34);
  await go(12.5,2.4);await go(.21,2.38);await pose('home');
  if(process.env.GUIDE_TRACE){
    const trip=await p.evaluate(()=>window.guideTrip);
    console.log('contact',JSON.stringify(trip.hits.slice(0,2)));
    require('node:fs').writeFileSync(process.env.GUIDE_TRACE,JSON.stringify(trip));
  }
  const [r,h]=await p.evaluate(()=>[run,window.escort]);
  console.log('lens',JSON.stringify(r));console.log('guide',JSON.stringify(h),errors);
  assert.deepEqual(m.cells,[0,-1,0,1,0]);
  assert.equal(m.off+m.contacts+r.armSkips+r.waiting+r.blocked+r.hidden+r.lowBlocked,0);
  assert(m.step<.22 && m.slip<1e-4 && m.gap<1e-4 && m.samples>100);
  assert.deepEqual(m.bad,[]);
  assert(m.max<5);
  if(process.env.SIGHT && !process.env.BEFORE){
    assert.equal(m.changes,0);
    assert.equal(reports.length,3);
    for(const report of reports){
      assert(!report.third && report.all<.16 && report.path<.14);
      assert(report.solid<.16);
    }
  }
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.BEFORE)await p.route('**/js/*.js*',route=>{
    const name=new URL(route.request().url()).pathname.split('/').at(-1);
    const path=require('node:path').join(process.env.BEFORE,name);
    if(require('node:fs').existsSync(path))return route.fulfill({path,contentType:'application/javascript'});
    return route.continue();
  });
  await p.setViewportSize({width:390,height:844});await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
