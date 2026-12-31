// Touch only. Go around the cairn, descend between the actual trunks,
// walk into the next place, return up the same hillside and close the lap.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const {trailSight}=require('./mesh_trail_sight.cjs');
const {framing}=require('./mesh_framing.cjs');
const assert=require('node:assert/strict');
const sign=Number(process.env.SIDE||1);
play('efe37d174752','pass',async({p,state,snap,errors})=>{
  const {walk,turn,pose}=await phone(p,state,async label=>{
    if(process.env.FRAMING)console.log('frame',label,JSON.stringify(await framing(p)));
    if(process.env.SIGHT)console.log('sight',label,JSON.stringify(await trailSight(p)));
    await snap(label);
  });
  const go=(x,z)=>walk(sign*x,z,true),spin=a=>turn(sign*a),half=Math.PI/2;
  const routeCheck=async(up,label)=>{
    const pos=await state(),btn=p.locator('#rNext');
    const hint=await p.evaluate(()=>{
      const {S}=valley,t=S.photo.trail,b=t.bend;
      return {name:document.querySelector('#rName').textContent,step:b?.step,
        distance:b?.distance,title:document.querySelector('#rNext').title,
        text:document.querySelector('#routeNo').textContent,fold:document.querySelector('#film').hidden};
    });
    console.log('hint',label,JSON.stringify(hint));
    assert.equal(hint.step,up?1:-1);assert(hint.fold);
    assert.equal(hint.name,up?'돌탑 뒷길':'골짜기 입구');
    assert(hint.title.includes('지도') && hint.text.includes(Math.ceil(hint.distance)+' m'));
    await btn.tap();await p.locator('#walkMap').waitFor({state:'visible',timeout:1500});
    await p.waitForTimeout(250);await snap(label);
    assert.match(await p.locator('#walkMap strong').innerText(),/골짜기 샛길/);
    await p.locator('#bMap').tap();
    await p.locator('#walkMap').waitFor({state:'hidden',timeout:1500});
    const after=await state();
    assert.equal(after.index,pos.index);assert(Math.hypot(after.x-pos.x,after.z-pos.z)<.025);
  };
  const points=await p.evaluate(({sign,capture})=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail,g=t.base.terrain;
    const {shelf,descent:d}=g.paths.heights.flank(sign);
    const mark=g.landmarks.find(o=>o.kind==='cairn' && Math.sign(o.x)===sign);
    if(!d)throw Error('No safe path from this shelf');
    const line=Array.from({length:9},(_,j)=>{
      const x=d.top+(d.bottom-d.top)*j/8;
      return [x*sign,d.center(x)];
    });
    const top=Array.from({length:5},(_,j)=>{
      const u=shelf.to+(shelf.from-shelf.to)*j/4;
      return [u,shelf.path(u)];
    });
    const h=t.companion;
    if(capture){
      const log=window.descentTrace={start:h.pos.clone().sub(t.zero).toArray(),size:h.size,frames:[],trail:[],hits:[]};
      const advance=h.guide.advance;
      h.guide.advance=function(q,goal,dt,speed,stop,a){
        const pos=a.clone().sub(t.zero),v=goal.clone().sub(t.zero);
        log.frames.push([...pos.toArray(),...v.toArray(),dt,stop]);
        const moved=advance.apply(this,arguments),target=this.goal?.clone().sub(t.zero);
        const r=Math.hypot(a.x-q.x,a.z-q.z)-this.clearance;
        if(r<-.002)log.hits.push([log.frames.length-1,pos.x,pos.z,q.x-t.zero.x,q.z-t.zero.z,r]);
        log.trail.push([q.x-t.zero.x,q.z-t.zero.z,target?.x,target?.z,this.points.length,r]);
        return moved;
      };
    }
    const m=window.downhill={angle:0,frames:0,support:0,slip:0,gap:0,step:0,
      blocked:0,off:0,grades:[0,0],foot:0,max:0,high:-10,low:10,hits:0,close:[],ids:[]};
    let angle,last,feet=[];
    function tick(){
      if(S.photo?.trail!==t || m.done)return;
      const q=walker.pos.clone().sub(t.zero),a=Math.atan2(q.z-mark.z,q.x-mark.x);
      if(m.active){
        if(angle!=null)m.angle+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle));
        if(m.ids.at(-1)!==t.index)m.ids.push(t.index);
        const slot=t.slotAt(walker.pos.x,walker.pos.z),local=walker.pos.clone().sub(slot.group.position);
        if(slot.cell.terrain.collision.occupied(local,{radius:.267,height:1.3,step:.09}))m.blocked++;
        m.support=Math.max(m.support,Math.abs(walker.pos.y-t.heightAt(walker.pos.x,walker.pos.z)));
        if(last)m.step=Math.max(m.step,Math.abs(q.y-last.y));
        m.high=Math.max(m.high,q.y);m.low=Math.min(m.low,q.y);
        if(h){
          const dx=walker.pos.x-h.pos.x,dz=walker.pos.z-h.pos.z,r=Math.hypot(dx,dz);
          if(r>m.max){m.max=r;m.at=[q.x,q.z,h.pos.x-t.zero.x,h.pos.z-t.zero.z];}
          if(r<h.guide.clearance-.002){m.hits++;if(m.close.length<4)m.close.push([q.x,q.z,dx,dz]);}
        }
        if(m.leg){
          const dx=d.distance(q.x,q.z);
          m.grades[m.leg-1]=Math.max(m.grades[m.leg-1],dx);
          if(dx>.49)m.off++;
        }
        if(S.third)for(const [i,leg] of S.photo.traveler.legs.entries()){
          if(leg.lifting){feet[i]=null;continue;}
          const v=leg.foot.localToWorld(new T.Vector3(0,-1,0));
          if(feet[i])m.slip=Math.max(m.slip,feet[i].distanceTo(v));
          m.gap=Math.max(m.gap,Math.abs(t.heightAt(v.x,v.z)-v.y));m.foot++;feet[i]=v;
        }else feet=[];
        m.frames++;
      }
      last=q;angle=a;requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {line,top,wide:d.wide};
  },{sign,capture:!!process.env.GUIDE_TRACE});
  console.log('route',JSON.stringify(points));
  const {line,top}=points,leg=n=>p.evaluate(n=>window.downhill.leg=n,n);
  await go(-.36*sign,2.38);await go(9.4,2.38);await spin(-half);await go(19.76,2.4);
  await p.evaluate(()=>window.downhill.active=true);
  await go(24.68,2.31);await spin(-half);await go(...top[0]);await spin(-half);
  for(const point of top.slice(1,3))await go(...point);
  await pose('view');await p.locator('#bView').tap();await p.waitForTimeout(650);await snap('look');
  if(process.env.FRAMING)console.log('frame','look',JSON.stringify(await framing(p)));
  if(process.env.SIGHT)console.log('sight','look',JSON.stringify(await trailSight(p)));
  await p.locator('#bView').tap();await p.waitForTimeout(520);
  for(const point of top.slice(3))await go(...point);
  await go(...line[0]);await leg(1);
  for(let i=1;i<line.length;i++){
    await go(...line[i]);
    if(i===2)await pose('bank');
    if(i===4){await routeCheck(false,'map');await pose('grove');}
  }
  await leg(0);await pose('low');await spin(half);
  await go(8.85,11.7);await go(8.85,14.86);await pose('next');
  await spin(Math.PI);await pose('return');await go(8.85,11.7);await go(...line.at(-1));
  await spin(-half);await leg(2);
  for(let i=line.length-2;i>=0;i--){
    await go(...line[i]);
    if(i===5){await routeCheck(true,'ascent');await pose('uphill');}
  }
  await leg(0);await spin(half);await go(19.76,2.4);await pose('again');
  const m=await p.evaluate(()=>{window.downhill.done=true;return window.downhill;});
  console.log('slope',JSON.stringify(m));
  await spin(half);await go(12.5,2.38);await go(.26,2.38);await pose('home');
  if(process.env.GUIDE_TRACE)require('node:fs').writeFileSync(process.env.GUIDE_TRACE,
    JSON.stringify(await p.evaluate(()=>window.descentTrace)));
  const [r,h]=await p.evaluate(()=>[run,window.escort]);
  console.log('camera',JSON.stringify(r));console.log('guide',JSON.stringify(h),errors);
  assert(Math.abs(Math.abs(m.angle)-Math.PI*2)<.075);
  assert.deepEqual(m.ids,[0,-1,0]);
  assert(m.foot>110 && m.high-m.low>3.4 && m.gap<.0001 && m.slip<.0001 && m.support<.0001 && m.step<.22);
  assert.equal(m.hits+m.off+m.blocked+r.armSkips+r.waiting+r.hidden+r.blocked+r.lowBlocked,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.RIG)for(const name of ['landscape','traveler','companionview']){
    await p.route('**/js/'+name+'.js*',r=>r.fulfill({path:require('node:path').join(process.env.RIG,name+'.js'),contentType:'application/javascript'}));
  }
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
  await p.setViewportSize({width:390,height:844});await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
