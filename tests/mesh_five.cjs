// Present five previously generated local worlds as one route in this tab.
// Both Studio indexes and every stored job remain unchanged.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
const route=['efe37d174752','db4d96dfd79d','c7b5a7ea79df','ef6178930ef9','e0124fb3fdbd'];

async function five(p){
  const other='http://localhost:8080';
  const extra=await (await p.request.get(other+'/api/worlds')).json();
  const ids=new Set(route.slice(3));
  await p.route('**/api/worlds',async req=>{
    const result=await req.fetch(),original=await result.json();
    const list=original.concat(extra.filter(w=>ids.has(w.id)));
    const entries=route.map((id,stop)=>{
      const w=list.find(w=>w.id===id);
      assert(w?.mesh && w.status==='ready','Missing local fixture '+id);
      return {...w,stop,route:route[0]};
    });
    await req.fulfill({response:result,json:entries});
  });
  for(const id of ids)await p.route('**/api/worlds/'+id+'/**',async req=>{
    const uri=new URL(req.request().url());
    const response=await req.fetch({url:other+uri.pathname+uri.search});
    await req.fulfill({response});
  });
}
play(route[0],'tree',async({p,errors,move,turn,snap})=>{
  await p.keyboard.down('Shift');
  await move('w','z',-21.9);
  await p.keyboard.press('e');
  await p.waitForFunction(()=>valley.S.photo.trail.companion?.follow);
  await p.evaluate(()=>{
    const {S,walker,app}=valley,t=S.photo.trail,actor=t.companion;
    const report=window.long={gap:0,step:0,overlap:0,missing:0,frames:0,peak:0,geometries:0,paused:0};
    const prev=actor.pos.clone();
    function step(){
      if(t!==S.photo?.trail)return;
      report.peak=Math.max(report.peak,t.cells.size);
      report.geometries=Math.max(report.geometries,app.renderer.info.memory.geometries);
      if(t.waiting||!document.querySelector('#wait').hidden)report.paused++;
      if(actor.follow || actor.returning && actor.o.visible){
        const slot=t.slots.get(Math.round((t.zero.z-actor.pos.z)/24));
        if(!slot||!actor.o.visible||actor.follow&&t.companion!==actor)report.missing++;
        if(actor.follow)report.gap=Math.max(report.gap,actor.pos.distanceTo(walker.pos));
        const d=actor.pos.distanceTo(prev);
        if(d>report.step){report.step=d;report.where=[t.index,actor.pos.z-t.zero.z];}
        prev.copy(actor.pos);
        if(slot){
          const pos=actor.pos.clone().sub(slot.group.position);
          pos.y=slot.cell.terrain.at(pos.x,pos.z);
          if(slot.cell.terrain.collision.resolve(pos,actor.guide.body))report.overlap++;
        }
      }
      report.frames++;requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
  const state=()=>p.evaluate(()=>{
    const {S,walker}=valley,t=S.photo.trail;
    const actor=t.companion;
    return {index:t.index,current:S.photo.id,active:[...t.slots.values()].map(c=>c.cell.id),
      cache:t.cells.size,z:walker.pos.z-t.zero.z,guideZ:actor ? actor.pos.z-t.zero.z : null};
  });
  for(const stop of [2,3]){
    await move('w','z',-24*stop+.12);
    const s=await state();console.log('forward',s);
    assert.equal(s.current,route[stop]);
    if(stop===3)assert(!s.active.includes(route[1]) && Number.isFinite(s.guideZ));
  }
  await turn(Math.PI);await p.waitForTimeout(1150);await snap('beyond-home');
  assert((await p.locator('#prompt').innerText()).includes('제자리'));
  await p.keyboard.press('e');await turn(-Math.PI);
  await p.waitForTimeout(6100);
  const retired=await p.evaluate(id=>!valley.S.photo.trail.cells.has(id),route[1]);
  console.log('retired',retired,await state());
  for(const stop of [2,1,0]){
    await move('s','z',-24*stop-.1);
    const s=await state();console.log('back',s);
    assert.equal(s.current,route[stop]);
    if(stop===1){
      await p.waitForFunction(()=>valley.S.photo.hero?.o.visible);
      await snap('restored-home');
    }
  }
  await p.keyboard.up('Shift');
  const report=await p.evaluate(()=>window.long);console.log(JSON.stringify(report));
  assert(retired);assert.equal(report.overlap+report.missing+report.paused,0);
  assert(report.step<.62 && report.gap<10 && report.peak<=5);
  assert.deepEqual(errors,[]);
  console.log('Five-stop companion handoff, release, retirement and return passed');
},five).catch(e=>{console.error(e);process.exitCode=1;});
