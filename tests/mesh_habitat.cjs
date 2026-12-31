// From an actual clip, walk through a generated stand or timber gallery.
// Use the new junction to circle a trunk or support and return home.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const wood=process.env.WORLD!=='efe37d174752';
play('e0124fb3fdbd',wood?'swing':'tree',async({p,move,turn,tilt,state,snap,errors})=>{
  const home=await p.evaluate(()=>{
    const t=window.trek=valley.S.photo.trail,soles=[];
    const m=window.trip={d:0,ground:0,bad:0,slip:0,foot:0,planted:0,turn:0};
    const prev=valley.walker.pos.clone();
    function tick(){
      const {S,walker,THREE}=valley;
      if(S.photo?.trail!==t)return;
      const v=walker.pos,point=v.clone().sub(t.zero);
      m.d+=prev.distanceTo(v);prev.copy(v);
      m.ground=Math.max(m.ground,Math.abs(v.y-t.heightAt(v.x,v.z)));
      if(t.slotAt(v.x,v.z)?.cell!==t.active)m.bad++;
      if(m.ring){
        const a=Math.atan2(point.z-m.z,point.x-m.x),delta=a-m.angle;
        m.turn+=Math.atan2(Math.sin(delta),Math.cos(delta));m.angle=a;
      }
      if(!S.third)soles.length=0;
      else for(const [i,l] of S.photo.traveler.legs.entries()){
        if(l.lifting){soles[i]=null;continue;}
        const foot=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(soles[i])m.slip=Math.max(m.slip,foot.distanceTo(soles[i]));
        m.foot=Math.max(m.foot,Math.abs(foot.y-t.heightAt(foot.x,foot.z)));
        m.planted++;soles[i]=foot;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {id:t.base.id,explore:t.explore};
  });
  assert(home.explore,'Use ?explore=1 to extend a single clip');
  const across=async x=>{
    const dx=x-(await state()).x;
    if(Math.abs(dx)>.18)await move(dx>0?'d':'a','x',x-Math.sign(dx)*.14);
  };
  await p.keyboard.down('Shift');
  try{
    await across(-.46);
    await move('w','z',-9);await move('w','z',-21.35);
    const a=await p.evaluate(()=>{
      const g=trek.active.terrain,lane=g.paths.district;
      const {x,z,side,v,title,h}=lane.plan;
      const east=lane.lines.at(-1).at(-1).x,gate=lane.gate?.at(-1);
      const poles=g.landmarks.find(o=>o.kind==='arbor')?.posts??g.landmarks.filter(o=>o.kind==='tree'&&o.generated);
      const m=poles.filter(o=>(o.x-x)*(east-x)>0).sort((a,b)=>Math.abs(a.z-z)-Math.abs(b.z-z))[0];
      if(g.landmarks.some(o=>o.observed) || g.pathReport.unresolved.length)throw Error('Invalid generated object or route');
      return {x,z:z-24,side,v,title,style:h.style,rear:lane.rear-24,east,gate,pole:[m.x,m.z-24],id:trek.active.id};
    });
    console.log('route',a);assert.equal(a.style,wood?'timber':'grove');
    await across(a.x);
    await tilt(.22);await snap('front');await tilt(-.22);
    await p.keyboard.press('m');await p.waitForTimeout(230);await snap('map');await p.keyboard.press('m');
    await p.keyboard.press('i');await p.waitForTimeout(230);await snap('details');
    assert((await p.locator('#surveyMade').innerText()).includes('영상 바깥'));
    await p.keyboard.press('i');
    await p.evaluate(([x,z])=>{
      const point=valley.walker.pos.clone().sub(trek.zero);
      Object.assign(trip,{x,z,ring:true,angle:Math.atan2(point.z-z,point.x-x)});
    },a.pole);
    if(a.gate){
      await move('w','z',a.gate.z-24+.14);
      await across(a.gate.x);await snap('side-exit');
      await across(a.x);await snap('side-entry');
    }
    await move('w','z',a.z+.14);await snap('middle');
    if(wood){
      const before=await state();
      await turn(Math.PI);await snap('reverse');await turn(-Math.PI);
      await p.waitForTimeout(350);
      assert(Math.abs((await state()).yaw-before.yaw)<.015);
    }
    await p.keyboard.press('v');await tilt(.62);await snap('roof');await tilt(-.62);await p.keyboard.press('v');
    await move('w','z',a.rear+.14);await turn(Math.PI);
    await tilt(.2);await snap('rear');await tilt(-.2);
    await turn(-Math.PI);
    await across(a.east);await snap('branch');
    await move('s','z',-21.7);await across(a.x);
    await p.evaluate(()=>trip.ring=false);
    await across(-.46);await move('s','z',-9);await move('s','z',1.29);
    await snap('return');
    const r=await p.evaluate(()=>({...run,...trip,lap:trip.turn/(2*Math.PI),hash:location.hash}));
    console.log(JSON.stringify(r),errors);
    assert(Math.abs(Math.abs(r.lap)-1)<.03 && r.planted>100);
    assert.deepEqual(r.ids,[home.id,a.id,home.id]);assert.equal(r.hash,'#local-'+home.id);
    assert(r.ground<.001 && r.foot<.002 && r.slip<.002);
    assert.equal(r.waiting+r.hidden+r.armSkips+r.blocked+r.lowBlocked+r.bad,0);
    assert.deepEqual(errors,[]);
  }finally{await p.keyboard.up('Shift');}
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
