// The only source is the lake. Follow its eastern trail, walk under and
// around the newly built arch, retire its column and return to it on foot.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const requested=new Set();
play('db4d96dfd79d','ridge',async({p,move,turn,tilt,state,snap,errors})=>{
  const first=await p.evaluate(()=>{
    const t=window.trek=valley.S.photo.trail;
    const q=window.hike={d:0,frames:0,ground:0,cols:0,n:0,seen:[],bad:0,foot:0,slip:0,planted:0,
      ring:false,under:false,angle:0,turn:0,retired:0,closedSky:0,hidden:0,fail:0};
    t.base.r.sky.addEventListener('dispose',()=>q.closedSky++);
    const last=valley.walker.pos.clone(),soles=[];
    function tick(){
      const {walker,S,THREE}=valley;
      if(S.photo?.trail!==t)return;
      q.frames++;
      const v=walker.pos,a=t.active,point=v.clone().sub(t.zero);
      q.d+=v.distanceTo(last);last.copy(v);
      q.ground=Math.max(q.ground,Math.abs(v.y-t.heightAt(v.x,v.z)));
      q.cols=Math.max(q.cols,t.columns.size);q.n=Math.max(q.n,t.cells.size);
      if(t.slotAt(v.x,v.z)?.cell!==a)q.bad++;
      if(a.info.landscape.generated && (a.hero || a.film || a.terrain.evidence.survey.length ||
        a.r.sky!==t.base.r.sky || a.terrain.landmarks.some(m=>m.observed)))q.fail++;
      if(q.seen.at(-1)!==a.id)q.seen.push(a.id);
      if(q.ring){
        const b=Math.atan2(point.z-q.z,point.x-q.x),delta=b-q.angle;
        q.turn+=Math.atan2(Math.sin(delta),Math.cos(delta));q.angle=b;
      }
      if(Math.abs(point.x-62.45)<.5 && Math.abs(point.z+4.7)<.3)q.under=true;
      if(!S.third)soles.length=0;
      else for(const [i,l] of S.photo.traveler.legs.entries()){
        if(l.lifting){soles[i]=null;continue;}
        const foot=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(soles[i])q.slip=Math.max(q.slip,foot.distanceTo(soles[i]));
        q.foot=Math.max(q.foot,Math.abs(foot.y-t.heightAt(foot.x,foot.z)));
        q.planted++;soles[i]=foot;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {home:t.base.id,explore:t.explore};
  });
  assert(first.explore);
  async function report(name){
    const a=await p.evaluate(()=>{
      const t=trek,g=t.active.terrain,local=valley.walker.pos.clone().sub(t.zero);
      return [t.active.info.title,t.column,t.index,local.x,local.z,g.pathReport.unresolved,location.hash];
    });
    console.log(name,a);await snap(name);
    assert.equal(a[6],'#local-'+first.home);
  }
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.34);
    for(const x of [16,31,49,57.5])await move('d','x',x);
    await report('arrival');
    const firstArch=await p.evaluate(()=>{
      const t=trek,g=t.active.terrain,mark=g.landmarks.find(m=>m.kind==='arch');
      const q=g.surface.geometry.attributes.position.array;
      window.before=new Float32Array(q);
      g.surface.geometry.addEventListener('dispose',()=>hike.retired++);
      return [mark.x,mark.z,mark.feet[0].x,mark.feet[0].z];
    });
    console.log('arch',firstArch);
    await p.keyboard.press('i');await p.waitForTimeout(200);await snap('origin');
    assert((await p.locator('#surveyMade').innerText()).includes('영상 바깥'));
    assert(await p.locator('#bCompare').isHidden());
    await p.keyboard.press('i');
    await move('d','x',62.34);
    await tilt(.23);await report('front');await tilt(-.23);
    await p.keyboard.press('m');await p.waitForTimeout(190);await snap('arch-map');await p.keyboard.press('m');
    await move('w','z',-2.17);
    await p.evaluate(([x,z])=>{
      const q=valley.walker.pos.clone().sub(trek.zero);
      hike.x=x+58;hike.z=z;hike.angle=Math.atan2(q.z-z,q.x-hike.x);hike.ring=true;
    },firstArch.slice(2));
    await p.keyboard.press('v');
    await move('w','z',-4.6);await tilt(1.25);await report('inside');
    const underside=await p.evaluate(()=>{
      const {THREE,app:{camera}}=valley;
      const walls=trek.active.terrain.group.getObjectByName('Rock, fence and trunk surfaces');
      const arch=trek.active.terrain.structures.ranges.find(r=>r.kind==='arch');
      const ray=new THREE.Raycaster();
      let hits=0,closest=Infinity;
      for(const u of [-.4,0,.4])for(const v of [0,.22,.44,.66]){
        ray.setFromCamera({x:u,y:v},camera);
        const hit=ray.intersectObject(walls,false)[0];
        if(hit && hit.faceIndex*3>=arch.start && hit.faceIndex*3<arch.start+arch.count && hit.face.normal.y<-.25){
          hits++;closest=Math.min(closest,hit.distance);
        }
      }
      return {hits,closest};
    });
    console.log('underside',underside);
    assert(underside.hits>1 && underside.closest>1 && underside.closest<5);
    await tilt(-1.25);
    await move('w','z',-7.34);await turn(Math.PI);
    await p.keyboard.press('v');await tilt(.15);await report('rear');await tilt(-.15);
    await p.keyboard.press('v');await turn(-Math.PI);
    await move('a','x',58.04);
    await move('s','z',-2.38);
    await move('d','x',62.33);
    await p.evaluate(()=>{hike.ring=false;});
    await p.keyboard.press('v');
    await move('a','x',57.51);await move('s','z',2.32);
    for(const x of [77,94,108,115.66])await move('d','x',x);
    await report('pillars');
    assert.equal(await p.evaluate(()=>hike.retired),1);
    for(const x of [99,81,64,57.71])await move('a','x',x);
    await report('revisit');
    assert(await p.evaluate(()=>trek.active.terrain.surface.geometry.attributes.position.array.every((v,i)=>v===before[i])));
    for(const x of [42,25,12,.75])await move('a','x',x);
    await report('home');
  }finally{
    await p.keyboard.up('Shift');
    console.log('result',JSON.stringify(await p.evaluate(()=>[hike,run])),[...requested],errors);
  }
  const [m,r]=await p.evaluate(()=>[hike,run]);
  assert(m.planted>300 && m.under && Math.abs(Math.abs(m.turn)-Math.PI*2)<.19);
  assert.equal(m.seen.length,5);assert.equal(m.seen.at(-1),first.home);
  assert(m.ground<1e-5 && m.slip<1e-4 && m.foot<1e-4 && m.cols===2 && m.n<=7);
  assert.equal(m.bad+m.fail+m.closedSky+r.blocked+r.hidden+r.waiting+r.armSkips+r.lowBlocked,0);
  assert.deepEqual([...requested],[first.home]);assert.deepEqual(errors,[]);
  await p.keyboard.press('h');await p.waitForSelector('#title');
  assert(await p.evaluate(()=>hike.closedSky===1 && !trek.cells.size && !trek.preparation.queue.length));
},async p=>{
  await limitFrames(p,30);
  p.on('request',r=>{const m=r.url().match(/worlds\/([^/]+)\/(?:world.json|anim\/walk.glb|around\/pano.jpg)/);if(m)requested.add(m[1]);});
}).catch(e=>{console.error(e);process.exitCode=1;});
