// Use a real walk to test the narrow passage between wheel and fence,
// including a turn back toward the deck, direct contact and a return trip.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('c7b5a7ea79df','tricycle',async({p,errors,state,layout,move,turn,tilt,snap})=>{
  const bike=layout.cycle;
  const [outer,inner,front]=bike.wheels;
  const geometry=await p.evaluate(()=>{
    const {S,THREE}=valley,t=S.photo.trail.active.terrain;
    const c=t.landmarks.find(a=>a.kind==='tricycle'),r=c.wheels[0];
    const fence=t.landmarks.find(a=>a.kind==='fence' && a.a.x<0);
    const floor=c.wheels.map(q=>q.y-q.r-t.at(q.x,q.z));
    // Across one wheel, a radial scan at half the radius should encounter
    // ten separate spokes and pass between them. Scan the tyre as well.
    const toward=new THREE.Vector3(Math.cos(c.yaw),0,-Math.sin(c.yaw));
    const scan=radius=>{
      let hits=0,prev=false,edges=0;
      for(let i=0;i<360;i++){
        const a=i*Math.PI/180,dx=Math.cos(a)*r.r*radius;
        const q=new THREE.Vector3(r.x+Math.sin(c.yaw)*dx,r.y+Math.sin(a)*r.r*radius,r.z+Math.cos(c.yaw)*dx);
        const hit=!!t.collision.blocked(q.clone().addScaledVector(toward,-.14),q.clone().addScaledVector(toward,.14));
        if(hit)hits++;
        if(hit && !prev)edges++;
        prev=hit;
      }
      return {hits,edges};
    };
    return {floor,spokes:scan(.49),tyre:scan(.83),fence:fence.a.z,tracks:c.tracks};
  });
  console.log('fit',bike.x,bike.z,bike.yaw,geometry);
  assert(geometry.floor.every(h=>Math.abs(h)<.001));
  assert.equal(geometry.tyre.hits,360);assert(geometry.spokes.hits<154 && geometry.spokes.edges>=9);
  const small=bike.registered;
  const alley=small ? inner.z-inner.r-1.48 : (geometry.fence+inner.z-inner.r)*.5;
  assert(inner.z-inner.r-geometry.fence>.8);
  try{
    await p.keyboard.press('i');
    const note=await p.locator('#surveyNote').innerText();
    assert(note.includes('세발자전거') && note.includes('가려진 바퀴'));
    await snap('trike-note');await p.keyboard.press('Escape');
    await p.keyboard.down('Shift');
    await move('a','x',bike.x+.18);await move('w','z',front.z+(small?1.85:3.84));
    const down=small ? .57 : .215;
    await p.keyboard.press('v');await tilt(-down);await snap('trike-front');
    await tilt(down);await p.keyboard.press('v');
    await move('a','x',outer.x-(small?1.05:1.86));await move('w','z',bike.z+.14);
    await turn(-Math.PI*.5);await snap('trike-side');
    const side=small ? .49 : .31;
    await p.keyboard.press('v');await tilt(-side);await snap('trike-wheel');
    await tilt(side);await p.keyboard.press('v');await turn(Math.PI*.5);
    await move('w','z',alley+.16);await move('d','x',bike.x-.17);
    await turn(Math.PI);assert(Math.abs((await state()).yaw-Math.PI)<.03);
    await snap('trike-back');
    await p.keyboard.press('v');await tilt(-.34);await snap('trike-underside');
    await tilt(.34);await p.keyboard.press('v');await turn(-Math.PI);
    await move('d','x',small?-.62:-.94);await move('s','z',1.29);
    const loop=await state();console.log('lap',loop.lap);
    assert(Math.abs(loop.lap)>.97);
    // Stand directly in front of a tyre and walk into its mesh.
    await p.keyboard.up('Shift');
    await move('a','x',front.x+.055);await move('w','z',front.z+1.24);
    await p.keyboard.down('w');await p.waitForTimeout(565);await p.keyboard.up('w');
    await p.waitForTimeout(250);
    const contact=await state();console.log('tyre',contact.x,contact.z,'from hub',Math.hypot(contact.x-front.x,contact.z-front.z));
    await snap('trike-contact');
    assert(contact.z>front.z+.15 && contact.z<front.z+.74);
    await p.keyboard.down('Shift');await move('s','z',small?front.z+1.47:-4.36);
    await move('d','x',small?-.61:-.93);
    await move('w','z',-23.8);assert.equal((await state()).index,1);
    await move('s','z',2.53);await move('d','x',7.33);await snap('trike-hill');
    await move('a','x',-.69);await p.keyboard.up('Shift');assert.equal((await state()).index,0);
  }finally{console.log(JSON.stringify(await p.evaluate(()=>window.run)),errors);}
  const stats=await p.evaluate(()=>window.run);
  assert.equal(stats.ids.length,3);assert.equal(stats.ids[0],stats.ids[2]);
  assert.equal(stats.hidden+stats.waiting+stats.blocked,0);
  assert(stats.high-stats.low>1 && stats.jump<.46 && stats.lowBlocked<stats.frames*.005);
  assert.deepEqual(errors,[]);
},p=>process.env.FPS?limitFrames(p):undefined).catch(e=>{console.error(e);process.exitCode=1;});
