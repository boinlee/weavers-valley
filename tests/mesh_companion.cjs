// Ask the original actor to follow across a boulder, a row of trees and
// the nearest world boundary, then release it from the neighbouring world.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('efe37d174752','tree',async({p,errors,state,move,turn,snap})=>{
  const initial=await p.evaluate(()=>{
    const t=valley.S.photo.trail,h=t.active.hero;
    const start=h.pos.clone().sub(t.zero);
    const radius=Math.min(.77,Math.max(.28,h.size*.34));
    const body={radius,height:Math.max(2*radius+.15,h.size*1.19),step:.09};
    const result=window.followTest={frames:0,overlap:0,maxDepth:0,maxStep:0,hidden:0,missing:0};
    let prev=h.pos.clone();
    function tick(){
      if(valley.S.photo?.trail!==t)return;
      const slot=t.slots.get(Math.round((t.zero.z-h.pos.z)/24));
      result.frames++;
      if(!h.o.visible)result.hidden++;
      if(slot){
        const terrain=slot.cell.terrain, q=h.pos.clone().sub(slot.group.position);
        q.y=terrain.at(q.x,q.z);
        const begin=q.clone();
        terrain.collision.resolve(q,body);
        const depth=q.distanceTo(begin);
        if(depth>.003)result.overlap++;
        if(depth>result.maxDepth){
          result.maxDepth=depth;
          result.where=begin.toArray();
        }
      }else result.missing++;
      result.maxStep=Math.max(result.maxStep,h.pos.distanceTo(prev));prev.copy(h.pos);
      requestAnimationFrame(tick);
    }
    window.companion=h;requestAnimationFrame(tick);
    return {size:h.size,radius,start:start.toArray()};
  });
  const inspect=()=>p.evaluate(()=>{
    const h=window.companion,t=valley.S.photo.trail;
    return {position:h.pos.clone().sub(t.zero).toArray(),follow:h.follow,returning:h.returning,steps:window.followTest.overlap};
  });
  console.log('actor',initial);
  await p.keyboard.press('e');
  assert((await inspect()).follow);
  await p.keyboard.down('Shift');
  await move('s','z',initial.size*1.9+.06);
  await move('d','x',7.25);
  await p.waitForTimeout(2450);
  console.log('boulder',await inspect());await snap('follow-rock');
  await move('w','z',-4.97);
  await move('a','x',3.62);
  await p.waitForTimeout(2550);
  console.log('grove',await inspect());await snap('follow-grove');
  await move('a','x',-.58);
  await move('w','z',-17.96);
  assert.equal((await state()).index,1);
  await turn(Math.PI);
  await p.waitForTimeout(3250);
  const lake=await inspect();console.log('lake',lake);await snap('follow-lake');
  const release=await p.locator('#prompt').innerText();
  console.log('crossing action',release);
  if(release.includes('제자리'))await p.keyboard.press('e');
  await turn(-Math.PI);
  await move('s','z',1.31);
  if((await inspect()).follow)await p.keyboard.press('e');
  await p.keyboard.up('Shift');
  await p.waitForTimeout(3650);
  const home=await inspect(),report=await p.evaluate(()=>window.followTest);
  console.log('home',home,report);await snap('follow-home');
  assert.equal(report.overlap,0);assert.equal(report.hidden,0);assert.equal(report.missing,0);
  assert(report.maxStep<.62 && lake.position[2]<-12);
  assert(release.includes('제자리') && !home.follow && !home.returning);
  assert(Math.hypot(home.position[0]-initial.start[0],home.position[2]-initial.start[2])<.65);
  assert.deepEqual(errors,[]);
  console.log('Companion clearance, crossing and return passed');
}).catch(e=>{console.error(e);process.exitCode=1;});
