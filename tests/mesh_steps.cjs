// Measure rendered ankle/hip distance and actual sole contact through stops,
// diagonal reversals, a hill climb and a walk across the streamed boundary.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('c7b5a7ea79df','swing',async({p,state,move,snap,turn,errors})=>{
  await p.evaluate(()=>{
    const {S,THREE,walker}=valley,t=S.photo.trail,r=S.photo.traveler;
    const m=window.steps={bareSink:0,soleSink:0,maxShift:0,corrected:0,n:0,frames:0,land:0,slip:0,gap:0,idle:0,leg:0,air:0,stretched:0,drift:0,stops:0,waiting:0};
    const toes=[],rest=r.legs[0].rest;
    let tip=0;
    for(let j=0;j<rest.count;j++)if(rest.getY(j)<-.92 && rest.getZ(j)<rest.getZ(tip))tip=j;
    m.toe=0;m.skate=0;m.facing=0;
    const prev=walker.pos.clone(),soles=[],hip=new THREE.Vector3();
    const a=new THREE.Vector3(),b=new THREE.Vector3();
    let idle=0,last=0;
    function tick(now){
      if(m.end)return;
      const distance=walker.pos.distanceTo(prev);
      if(distance<.0006)idle+=now-last;else idle=0;
      last=now;prev.copy(walker.pos);m.frames++;
      let down=0;
      if(t.waiting)m.waiting++;
      for(const [i,l] of r.legs.entries()){
        const q=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        hip.set(l.side*.08,.307+r.body.position.y,0);
        const length=l.foot.position.distanceTo(hip);
        if(length>m.leg){
          m.leg=length;m.worst=[i,l.lifting,r.phase,idle,l.foot.position.toArray()];
        }
        if(length>.39)m.stretched++;
        if(idle>350){
          m.stops++;
          m.idle=Math.max(m.idle,Math.hypot(l.foot.position.x-l.side*.081,l.foot.position.z));
        }
        if(l.lifting){soles[i]=toes[i]=null;continue;}
        const at=new THREE.Vector3().fromBufferAttribute(l.foot.geometry.attributes.position,tip).applyMatrix4(l.foot.matrixWorld);
        if(toes[i]){
          const slide=toes[i].distanceTo(at);
          m.toe=Math.max(m.toe,slide);if(slide>.001)m.skate++;
        }
        if(l.heading!=null){
          const d=l.heading-r.root.rotation.y;
          m.facing=Math.max(m.facing,Math.abs(Math.atan2(Math.sin(d),Math.cos(d))));
        }
        toes[i]=at;
        // Compare the untouched ellipsoid with the actual rendered sole
        // at the same instant. Neither the route nor the pose is replayed.
        const pos=l.foot.geometry.attributes.position;
        for(let j=0;j<pos.count;j++){
          if(l.rest.getY(j)>-.45)continue;
          a.fromBufferAttribute(l.rest,j).applyMatrix4(l.foot.matrixWorld);
          b.fromBufferAttribute(pos,j).applyMatrix4(l.foot.matrixWorld);
          m.bareSink=Math.max(m.bareSink,t.heightAt(a.x,a.z)-a.y);
          m.soleSink=Math.max(m.soleSink,t.heightAt(b.x,b.z)-b.y);
          m.maxShift=Math.max(m.maxShift,Math.hypot(a.x-b.x,a.z-b.z));
          if(b.y>a.y+.00001)m.corrected++;
        }
        down++;
        m.n++;
        if(soles[i]){
          const slip=q.distanceTo(soles[i]);
          m.slip=Math.max(m.slip,slip);
          if(slip>.001)m.drift++;
        }else m.land++;
        soles[i]=q;
        m.gap=Math.max(m.gap,Math.abs(q.y-t.heightAt(q.x,q.z)));
      }
      if(!down)m.air++;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const pause=async name=>{await p.waitForTimeout(520);await snap(name);};
  await p.keyboard.down('Shift');
  try{
    // Leave braking distance before the solid deck edge, also at 30 fps.
    await move('w','z',-3.63);await move('a','x',-3.45);await pause('stop-deck');
    await move('d','x',-.82);await move('s','z',2.48);await move('d','x',7.28);await pause('stop-hill');
    await p.keyboard.down('a');await p.waitForTimeout(460);await p.keyboard.up('a');
    await p.keyboard.down('d');await p.waitForTimeout(240);await p.keyboard.up('d');
    await move('a','x',-.84);await pause('stop-fork');
    await move('w','z',-15.05);assert.equal((await state()).index,1);
    await turn(Math.PI);await pause('turn-meadow');
    await move('w','z',-3.88);await pause('return-yard');
    assert.equal((await state()).index,0);
  }finally{await p.keyboard.up('Shift');}
  const m=await p.evaluate(()=>{window.steps.end=true;return steps;});
  console.log(JSON.stringify(m,(k,v)=>typeof v==='number'?+v.toFixed(6):v));
  assert.deepEqual(errors,[]);
  if(process.env.BASELINE)return;
  assert(m.maxShift<1e-6 && m.soleSink<.0001 && m.soleSink<=m.bareSink+.000001);
  assert(m.toe<.0001 && !m.skate);
  assert(m.land>=45 && m.stops>0);
  assert.equal(m.waiting+m.stretched+m.drift+m.air,0);
  assert(m.gap<.0001 && m.slip<.0001 && m.idle<.045);
},p=>limitFrames(p,15)).catch(e=>{console.error(e);process.exitCode=1;});
