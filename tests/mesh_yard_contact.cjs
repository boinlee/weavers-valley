// Check the fitted contacts on the displayed geometry, including a low
// dish, then take the actor across a tile boundary past the parked trike.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('e0124fb3fdbd','tricycle',async({p,state,layout,move,snap,turn,tilt,errors})=>{
  const evidence=await p.evaluate(async()=>{
    const {walkerShape:body}=await import('./js/pathcheck.js');
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain,hero=t.active.hero;
    const land=t.active.info.landscape,source=land.courtyard;
    const {unit,originZ}=g.courtyard,cam=source.camera;
    const bowl=g.landmarks.find(o=>o.kind==='bowl'),bike=g.landmarks.find(o=>o.kind==='tricycle');
    const deck=g.landmarks.find(o=>o.kind==='deck');
    const ray=new THREE.Raycaster(),V=THREE.Vector3,frame=new THREE.PerspectiveCamera(
      2*Math.atan(.5*cam.height/cam.fy)*180/Math.PI,cam.width*cam.fy/(cam.height*cam.fx),.025,160);
    frame.position.set(0,.028+cam.eye*unit,originZ);frame.rotation.x=-cam.pitch;frame.updateMatrixWorld();
    function residual(v,u,w){
      const q=new V(v.x,v.y,v.z).project(frame);
      return Math.hypot((q.x+1)*cam.width/2-u,(1-q.y)*cam.height/2-w);
    }
    const model=source.cycle;
    const wheel=bike.wheels[bike.hub],pixels=land.tricycle.wheel;
    const fit={hub:residual(wheel,...pixels),saddle:residual(bike.saddle,...model.pixels.seat),
      stem:residual(bike.stem,...model.pixels.bar)};
    const [x,y,w,h]=land.bowl.box;
    // The nearest point of a circular rim projects laterally away from
    // its centre. Check its row and whether it lands on the visible base.
    const bottom=new V(bowl.x,deck.y,bowl.z+bowl.r).project(frame);
    fit.baseFraction=((1+bottom.x)*cam.width/2-x)/w;
    fit.row=Math.abs((1-bottom.y)*cam.height/2-y-h);
    let hits=0,solid=0,exterior=0,ground=0;
    for(let i=0;i<60;i++){
      const a=i*Math.PI/30,c=Math.cos(a),s=Math.sin(a);
      const at=d=>new V(bowl.x+d*c,deck.y,bowl.z+d*s);
      if(g.collision.resolve(at(bowl.r+.055),body))solid++;
      if(g.collision.resolve(at(bowl.r+.34),body))exterior++;
      const q=at(bowl.r*.76);
      if(g.collision.blocked(q.clone().setY(deck.y+.2),q.clone().setY(deck.y-.02)))hits++;
    }
    for(const v of bike.wheels){
      const q=new V(v.x,v.y,v.z).add(g.surface.getWorldPosition(new V()));
      ray.set(q,new V(0,-1,0));
      ground=Math.max(ground,Math.abs(ray.intersectObject(g.surface,false)[0].distance-v.r));
    }
    const log=window.contactLog={frames:0,dish:0,penetration:0,overlap:0,beyond:0,missing:0,drift:0};
    function tick(){
      if(S.photo?.trail!==t||log.done)return;
      requestAnimationFrame(tick);log.frames++;
      const q=valley.walker.pos.clone().sub(t.zero);
      if(log.straight!=null)log.drift=Math.max(log.drift,Math.abs(q.x-log.straight));
      if(Math.abs(q.z-bowl.z)<.6 && Math.abs(q.x-bowl.x)<.48){
        const ahead=q.clone();ahead.z-=.055;
        if(g.collision.resolve(ahead,body))log.dish++;
        const test=q.clone();g.collision.resolve(test,body);
        log.penetration=Math.max(log.penetration,test.distanceTo(q));
      }
      if(hero.follow || hero.returning){
        const slot=t.slots.get(Math.round((t.zero.z-hero.pos.z)/24));
        if(!slot){log.missing++;return;}
        const a=hero.pos.clone().sub(slot.group.position),f=slot.cell.terrain;
        a.y=f.at(a.x,a.z);
        const orig=a.clone();f.collision.resolve(a,hero.guide.body);
        if(a.distanceTo(orig)>.003)log.overlap++;
        if(hero.pos.z<t.zero.z-12)log.beyond++;
      }
    }
    requestAnimationFrame(tick);
    return {bowl,fit,ground,solid,hits,exterior,scale:hero.o.scale.x,
      depth:(originZ-(hero.path[0].z-t.zero.z))/unit,unresolved:g.pathReport.unresolved};
  });
  console.log('fit',JSON.stringify(evidence));
  const {fit,ground,solid,hits,exterior,bowl}=evidence;
  assert(layout.cycle.registered && bowl.registered && ground<1e-5);
  assert(fit.hub<.12 && fit.saddle<3 && fit.stem<3 && fit.row<.1);
  assert(fit.baseFraction>.26 && fit.baseFraction<.74);
  assert.equal(solid,60);assert.equal(hits,60);assert.equal(exterior,0);
  assert.deepEqual(evidence.unresolved,[]);
  const initial=await state();
  await move('d','x',bowl.x-.08);
  await move('w','z',bowl.z+1.2);
  await p.keyboard.press('v');await tilt(-.89);await snap('bowl');
  await tilt(.89);await p.keyboard.press('v');
  await p.keyboard.down('w');
  try{await p.waitForFunction(()=>contactLog.dish>0,null,{timeout:2200});}
  finally{await p.keyboard.up('w');}
  await p.waitForTimeout(210);await snap('toe');
  await move('s','z',.65);await move('a','x',initial.x+.075);
  await p.keyboard.press('e');await p.waitForTimeout(480);
  assert(await p.evaluate(()=>!!valley.S.photo.trail.companion));
  await p.evaluate(()=>contactLog.straight=valley.walker.pos.x-valley.S.photo.trail.zero.x);
  await p.keyboard.down('Shift');await move('w','z',-16.85);await p.keyboard.up('Shift');
  await turn(Math.PI);await p.waitForTimeout(2320);await snap('follow');
  assert.equal((await state()).index,1);
  await turn(-Math.PI);await p.keyboard.down('Shift');await move('s','z',1.25);
  await p.keyboard.up('Shift');await p.waitForTimeout(2600);
  await p.keyboard.press('e');await p.waitForTimeout(2250);await snap('home');
  const report=await p.evaluate(()=>{
    contactLog.done=true;
    const h=valley.S.photo.trail.active.hero;
    return {...contactLog,follow:h.follow,returning:h.returning,run};
  });
  console.log('actual',JSON.stringify(report));
  assert(report.beyond>10 && report.dish>0 && report.penetration<.001);
  assert.equal(report.missing+report.overlap,0);
  assert(report.drift<.001);
  assert(!report.follow && !report.returning);
  assert.equal(report.run.hidden+report.run.waiting+report.run.blocked+report.run.lowBlocked,0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p)).catch(e=>{console.error(e);process.exitCode=1;});
