// Press into both faces of the fence. Walk its open end and check shoe
// contact on the bank, in the narrow lane and on the way back.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors,layout,state,move,turn,tilt,snap})=>{
  const {fence,swing}=layout;
  assert(swing.registered);
  const wall=fence.a.z,track=(Math.min(...swing.feet.map(q=>q.z))+wall)/2;
  await p.evaluate(async()=>{
    const {S,THREE,walker,app}=valley,t=S.photo.trail,g=t.active.terrain;
    const {walkerShape:body}=await import('./js/pathcheck.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const surface=new MeshBVH(g.surface.geometry,{indirect:true}),ray=new THREE.Ray(
      new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    const r=window.lane={slides:0,sole:0,ray:0,n:0,overlap:0,drift:0,off:0,stable:0};
    const last=[],v=new THREE.Vector3();
    let prev;
    function tick(){
      if(r.done)return;
      requestAnimationFrame(tick);
      const q=walker.pos.clone().sub(t.zero);
      if(r.still){
        if(prev){r.stable++;r.drift=Math.max(r.drift,prev.distanceTo(q));}
        prev=q;
      }else prev=null;
      const test=q.clone();
      g.collision.resolve(test,body);
      if(test.distanceTo(q)>.001)r.overlap++;
      if(!S.third){last.length=0;return;}
      const screen=walker.pos.clone().add(new THREE.Vector3(0,.95,0)).project(app.camera);
      if(Math.max(Math.abs(screen.x),Math.abs(screen.y))>.95)r.off++;
      for(const [i,leg] of S.photo.traveler.legs.entries()){
        if(leg.lifting){last[i]=null;continue;}
        const pos=leg.foot.localToWorld(new THREE.Vector3(0,-1,0)).sub(t.zero);
        if(last[i])r.slides=Math.max(r.slides,last[i].distanceTo(pos));
        last[i]=pos;
        const mesh=leg.foot.geometry.attributes.position;
        for(let j=0;j<mesh.count;j++){
          if(leg.rest.getY(j)>-.45)continue;
          v.fromBufferAttribute(mesh,j).applyMatrix4(leg.foot.matrixWorld);
          r.sole=Math.max(r.sole,t.heightAt(v.x,v.z)-v.y);
        }
        ray.origin.copy(pos);ray.origin.y+=.5;
        const hit=surface.raycastFirst(ray,THREE.DoubleSide,0,1);
        if(!hit)throw Error('No ground beneath boot '+pos.toArray());
        r.ray=Math.max(r.ray,Math.abs(pos.y-hit.point.y));r.n++;
      }
    }
    requestAnimationFrame(tick);
  });
  async function press(key,side,name){
    await p.keyboard.down(key);
    try{
      await p.waitForTimeout(865);
      await p.evaluate(()=>lane.still=true);
      await p.waitForTimeout(450);const pos=await state();
      const gap=side*(pos.z-wall);console.log(name,JSON.stringify(pos),gap);
      assert(gap>.28 && gap<.58);
      await snap(name);
    }finally{
      await p.evaluate(()=>lane.still=false);
      await p.keyboard.up(key);
    }
  }
  try{
    await p.keyboard.down('Shift');
    await move('w','z',track+.18);await move('d','x',swing.x-.16);
    await p.keyboard.up('Shift');
    await p.keyboard.press('m');await p.waitForTimeout(240);await snap('lane-map');
    assert.match(await p.locator('#walkMap strong').textContent(),/그네 뒷길/);
    await p.keyboard.press('m');
    await press('w',1,'front-stop');
    await move('s','z',track-.09);
    await turn(Math.PI);await snap('reverse');
    await p.keyboard.press('v');await tilt(.32);await snap('look-up');
    await tilt(-.32);await p.keyboard.press('v');await turn(-Math.PI);
    await p.keyboard.down('Shift');await move('d','x',fence.b.x+.95);
    await move('w','z',wall-1.04);await move('a','x',swing.x+.14);
    await p.keyboard.up('Shift');await press('s',-1,'back-stop');
    await move('w','z',wall-1.34);await turn(Math.PI);
    await p.keyboard.press('v');
    await p.waitForFunction(()=>!valley.S.third && !valley.S.photo.traveler.root.visible);
    await snap('brace');await p.keyboard.press('v');
    await p.keyboard.down('Shift');await move('d','x',-.41);await move('w','z',1.32);
    await turn(-Math.PI);await snap('home');
    assert.equal((await state()).index,0);
  }finally{
    await p.keyboard.up('Shift');
    const [r,m]=await p.evaluate(()=>{lane.done=true;return [lane,run];});
    console.log(JSON.stringify([r,m]),errors);
    assert.deepEqual(errors,[]);
    assert.equal(m.skip+m.armSkips,0);
    assert.equal(m.hidden+m.blocked+m.lowBlocked+m.waiting+r.overlap+r.off,0);
    assert(r.n>160 && r.slides<1e-4 && r.sole<1e-4 && r.ray<1e-4);
    assert(r.stable>=8 && r.drift<.003);
  }
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
