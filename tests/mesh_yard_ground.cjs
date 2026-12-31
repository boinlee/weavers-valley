// Verify the calibrated observations against the displayed triangles,
// then follow their footprints through the gate by keyboard.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('e0124fb3fdbd','tricycle',async({p,move,errors,snap,turn,tilt,state})=>{
  const held=process.env.YARD_HOLDOUT?JSON.parse(require('node:fs').readFileSync(process.env.YARD_HOLDOUT,'utf8')):[];
  const report=await p.evaluate(async held=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const {Terrain}=await import('./js/terrain.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const land=t.active.info.landscape,legacy=structuredClone(land);
    delete legacy.courtyard.ground;
    const old=new Terrain(legacy,null);
    const tree=new MeshBVH(g.surface.geometry,{indirect:true});
    const ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    const heights=[],before=[],cells=[];
    let rayError=0,rays=0,slope=0,fixed=0,deckError=0,changed=0;
    const {survey,grass,boards}=g.evidence;
    try{
      for(const [i,j,mm,,,,kind] of survey){
        const x=i/3,z=j/3,h=g.at(x,z),y=mm/1000,prev=old.at(x,z);
        if(kind===4){
          before.push(Math.abs(prev-y));heights.push(Math.abs(h-y));
          cells.push([i,j,mm,Math.round(h*1000),Math.round(prev*1000)]);
          if(Math.abs(h-prev)>.001)changed++;
        }else if(kind===5)deckError=Math.max(deckError,Math.abs(h-y));
        else throw Error('Unregistered sample in the calibrated yard');
        for(const a of [-.14,0,.14])for(const b of [-.14,0,.14]){
          ray.origin.set(x+a,h+2,z+b);
          const hit=tree.raycastFirst(ray,THREE.FrontSide,0,4);
          if(!hit)throw Error('Missing triangle');
          const foot=g.at(x+a,z+b);
          rayError=Math.max(rayError,Math.abs(hit.point.y-foot));rays++;
          if(a||b)slope=Math.max(slope,Math.abs(h-foot)/Math.hypot(a,b));
        }
      }
      for(const a of [-12,12])for(let i=-72;i<=72;i++){
        fixed=Math.max(fixed,Math.abs(g.at(i/3,a)-old.at(i/3,a)));
      }
      function stats(a){
        a.sort((x,y)=>x-y);
        return {mean:a.reduce((x,y)=>x+y,0)/a.length,median:a[a.length>>1],p90:a[Math.floor(.9*a.length)],max:a.at(-1)};
      }
      const past=[],now=[],counts=[];
      for(const frame of held){
        const count=now.length;
        for(const [u,d,y] of frame.samples){
          const scale=g.courtyard.unit/10000;
          const x=u*scale,z=g.courtyard.originZ-d*scale,expected=.028+y*scale;
          if(!cells.some(([i,j])=>Math.hypot(x-i/3,z-j/3)<.27))continue;
          past.push(Math.abs(old.at(x,z)-expected));now.push(Math.abs(g.at(x,z)-expected));
        }
        counts.push(now.length-count);
      }
      const validation=held.length?{counts,n:now.length,before:stats(past),after:stats(now)}:null;
      return {grass,boards,rayError,rays,slope,fixed,deckError,changed,before:stats(before),after:stats(heights),
        oldCount:old.evidence.survey.length,unresolved:g.pathReport.unresolved,validation};
    }finally{old.dispose();}
  },held);
  console.log('measured',JSON.stringify(report));
  const {grass,boards,rayError,slope,fixed,deckError,changed,before,after,unresolved,validation}=report;
  assert(grass>=30 && boards>=12 && changed>grass*.85);
  assert(rayError<1e-5 && slope<.84 && fixed<1e-6 && deckError<.0006);
  assert(after.mean<before.mean*.45 && after.max<.09);
  assert.deepEqual(unresolved,[]);
  if(validation)assert(validation.n>75 && validation.after.mean<validation.before.mean*.7);
  await p.keyboard.press('i');await p.waitForTimeout(300);await snap('clues');
  const note=await p.locator('#surveyFrames').innerText();
  assert(note.includes('잔디 '+grass+'칸') && note.includes('마루 '+boards+'칸'));
  await p.locator('#bSurveyMap').click();await p.waitForTimeout(300);await snap('survey');
  const here=async(name,label)=>{
    await p.waitForTimeout(180);
    const tag=await p.locator('#groundHere').innerText();
    console.log(name,tag,JSON.stringify(await state()));
    const samples=await p.evaluate(()=>{
      const {S,walker}=valley,t=S.photo.trail,slot=t.slots.get(t.index);
      const v=walker.pos.clone().sub(slot.group.position);
      const layers=t.scene.children.filter(o=>o.name==='Ground sample coverage');
      const mesh=layers.find(o=>o.geometry===slot.cell.terrain.surface.geometry && o.position.equals(slot.group.position));
      const a=mesh.material.uniforms.survey.value.image.data;
      const i=Math.round(v.x*3),j=Math.round(v.z*3);
      const expected=slot.cell.terrain.evidence.survey.find(r=>r[0]===i && r[1]===j)?.[6]??-1;
      return {count:layers.length,expected,actual:a[((j+32)*65+i+32)*4+3]-1};
    });
    assert.equal(samples.count,3);assert.equal(samples.actual,samples.expected);
    if(label)assert(tag.includes(label),tag);
    await snap(name);
  };
  await move('w','z',-1.54);await here('boards','마루 높이');
  await move('w','z',-3.87);await move('d','x',.20);await here('grass','잔디 높이');
  await p.keyboard.press('v');await tilt(-.84);await snap('ground-first');await tilt(.84);await p.keyboard.press('v');
  await move('d','x',.87);await move('w','z',-7.17);await here('uphill','잔디 높이');
  await turn(Math.PI);await snap('reverse');await turn(-Math.PI);
  await move('a','x',-.54);await p.keyboard.down('Shift');
  await move('w','z',-17);await p.keyboard.up('Shift');assert.equal((await state()).index,1);
  await here('meadow');await turn(Math.PI);await snap('path-home');
  await p.keyboard.down('Shift');await move('w','z',-7.76);await p.keyboard.up('Shift');
  await turn(-Math.PI);assert.equal((await state()).index,0);
  await here('returned');
  await p.keyboard.press('m');
  await move('s','z',1.25);await snap('home');
  const walk=await p.evaluate(()=>window.run);console.log('walk',JSON.stringify(walk));
  assert.equal(walk.hidden+walk.waiting+walk.blocked+walk.lowBlocked+walk.armSkips,0);
  assert.equal(walk.ids.length,3);assert.equal(walk.ids.at(-1),walk.start);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p)).catch(e=>{console.error(e);process.exitCode=1;});
