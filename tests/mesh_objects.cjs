// Inspect the moving secondary solid and the stationary vessel from the same clip.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors,state,move,turn,snap})=>{
  const {object,bowl,profile}=await p.evaluate(()=>{
    const {walker,S}=valley,t=S.photo.trail,terrain=t.active.terrain;
    const object=terrain.landmarks.find(l=>l.kind==='object');
    const bowl=terrain.landmarks.find(l=>l.kind==='bowl');
    if(!object || !bowl)throw Error('Foreground survey is missing');
    const ref=terrain.at(bowl.x,bowl.z);
    const profile=[.06,.735,.93,1.14].map(r=>{
      const hit=terrain.collision.floor(bowl.x+r*bowl.r,ref+1,bowl.z,1.01);
      return hit?hit.y-ref:null;
    });
    const item=terrain.extras[0],{model,mover}=item;
    const surface=model.geometry.attributes.position;
    const top=item.weights.indexOf(1),base=item.weights.indexOf(0);
    if(top<0 || base<0 || mover.bvh.geometry!==model.geometry)throw Error('Expected grounded deformation');
    const trace=window.objectRun={profile:item.profile?item.frames.length:0,minX:10,maxX:-10,drop:0,slide:0,badPose:0,turn:0,frames:0,overlap:0,rayMiss:0};
    let prev;
    function sample(){
      if(t!==S.photo?.trail)return;
      const q=walker.pos.clone().sub(t.zero);
      const a=Math.atan2(q.z-object.z,q.x-object.x);
      if(prev!==undefined)trace.turn+=Math.atan2(Math.sin(a-prev),Math.cos(a-prev));
      prev=a;
      const x=surface.getX(top);
      trace.slide=Math.max(trace.slide,Math.abs(surface.getX(base)-item.rest[3*base]));
      trace.drop=Math.max(trace.drop,item.rest[3*top+1]-surface.getY(top));
      trace.textured=!!model.material.map;
      trace.frames++;trace.minX=Math.min(trace.minX,x);trace.maxX=Math.max(trace.maxX,x);
      if(!model.position.equals(mover.pivot.position) || Math.abs(model.position.y-terrain.at(object.x,object.z))>.001)trace.badPose++;
      if(terrain.collision.overlaps(q,mover,.265))trace.overlap++;
      const start=model.position.clone();start.y+=.35;start.z+=.7;
      const end=start.clone();end.z-=1.4;
      const hit=terrain.collision.blocked(start,end);
      if(!hit || hit.distance>.71)trace.rayMiss++;
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    return {object,bowl,profile};
  });
  console.log('vessel profile',profile);
  assert(profile[0]>.02 && profile[0]<bowl.height*.3);
  assert(profile[1]>bowl.height*.95 && profile[2]<profile[1] && profile[3]===null);
  const key=async(k,duration)=>{await p.keyboard.down(k);await p.waitForTimeout(duration);await p.keyboard.up(k);await p.waitForTimeout(350);};
  const trace=()=>p.evaluate(()=>window.objectRun);
  try{
    await snap('object-start');
    await p.keyboard.press('i');await snap('object-note');
    const note=await p.locator('#surveyNote').innerText();
    assert(note.includes('추적점') && note.includes('뒷면') && note.includes('그릇'));
    await p.keyboard.press('Escape');
    await p.keyboard.press('v');await p.waitForTimeout(360);await snap('object-front');
    await p.keyboard.press('v');await move('w','z',-.67);
    await move('a','x',object.x-1.32);
    await move('w','z',object.z-.03);
    await turn(-Math.PI/2);await snap('object-side');await turn(Math.PI/2);
    // On a measured deck the front tyre is closer. Pass between the
    // tricycle and the animal before backing up to inspect the rear.
    if(bowl.registered)await move('w','z',object.z-.91);
    else await move('w','z',object.z-3.24);
    await move('d','x',object.x-.05);
    if(bowl.registered)await move('w','z',object.z-3.24);
    await turn(Math.PI);assert(Math.abs((await state()).yaw-Math.PI)<.03);await snap('object-reverse');
    await p.keyboard.press('v');await p.waitForTimeout(360);await snap('object-back');
    await p.keyboard.press('v');await turn(-Math.PI);
    await move('d','x',bowl.registered?-.63:-.74);await move('s','z',1.33);
    const lap=(await trace()).turn/(2*Math.PI);console.log('object loop',lap);assert(Math.abs(lap)>.97);
    // Approach a full-height section of the recovered surface.
    await move('a','x',object.x+.24);await move('w','z',object.z+1.14);
    await key('w',620);const stop=await state();console.log('front stop',stop);
    assert(stop.z>object.z+.25 && stop.z<object.z+.62);
    await move('s','z',-.77);await move('d','x',bowl.x-.045);await key('w',1070);
    const low=await state();console.log('rim stop',low);
    assert(low.z>bowl.z+.2 && low.z<bowl.z+bowl.r+.3);
    await snap('object-rim');
    await move('s','z',-.76);await move('a','x',bowl.registered?-.53:-.68);await p.keyboard.down('Shift');
    await move('w','z',-23.86);assert.equal((await state()).index,1);
    await move('s','z',2.65);await move('d','x',7.12);await snap('object-hill');
    await move('a','x',-.68);await p.keyboard.up('Shift');
    assert.equal((await state()).index,0);
  }finally{
    console.log(JSON.stringify(await trace()),JSON.stringify(await p.evaluate(()=>window.run)),errors);
  }
  const check=await trace(),run=await p.evaluate(()=>window.run);
  if(check.profile){
    assert.equal(check.profile,15);
    assert(check.maxX-check.minX>.142 && check.maxX-check.minX<.153 && check.drop>.135 && check.drop<.15);
  }else assert(check.maxX-check.minX>.116 && check.maxX-check.minX<.124 && check.drop>.105);
  assert.equal(check.slide,0);assert(check.textured);
  assert.equal(check.badPose+check.overlap+check.rayMiss,0);
  assert.equal(run.hidden+run.waiting+run.blocked,0);assert(run.jump<.46);
  assert(run.high-run.low>1);assert.equal(run.ids.length,3);assert.equal(run.ids.at(-1),run.start);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p)).catch(e=>{console.error(e);process.exitCode=1;});
