// Walk the measured fence from both sides, with the player under keyboard
// control throughout. Probe every cable and every opening in its own plane.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
// The opacity measurement needs a live companion in front of the lens.
if(process.env.LENS_PROBE==='1')process.env.ESCORT='1';
play('ef6178930ef9','wire',async({p,layout,state,move,snap,turn,tilt,errors})=>{
  await require('./mesh_arch_view.cjs').watch(p);
  const lens=process.env.LENS_PROBE==='1' && await require('./mesh_lens_falloff.cjs').watchLens(p);
  const report=await p.evaluate(()=>{
    const {S,THREE}=valley,g=S.photo.trail.active.terrain;
    const rows=g.landmarks.filter(o=>o.kind==='fence' && o.oblique);
    const rail=S.photo.info.landscape.rail;
    const result={rows:rows.length,observed:rows.reduce((n,o)=>n+o.observed,0),
      wires:0,front:0,rear:0,gaps:0,through:0,bodies:0,spans:0,miss:[],route:g.pathReport.unresolved};
    const posts=rows.flatMap(r=>r.posts).filter(q=>q.pixel);
    if(rail.anchors.some(p=>posts.filter(q=>q.x===p.x && q.z===p.z).length!==1))throw Error('Lost or duplicate support');
    for(const row of rows)for(const span of row.spans){
      result.spans++;
      let prev;
      for(const {a,b,sag,radius} of span.wires){
        const mid=a.clone().lerp(b,.5);mid.y-=sag;
        const delta=new THREE.Vector3(b.z-a.z,0,a.x-b.x).normalize().multiplyScalar(.34);
        const test=(q,sign)=>g.collision.blocked(q.clone().addScaledVector(delta,sign),q.clone().addScaledVector(delta,-sign));
        result.wires++;
        for(const sign of [1,-1]){
          const hit=test(mid,sign);
          if(hit && Math.abs(hit.distance-(.34-radius))<.007)result[sign>0?'front':'rear']++;
          else result.miss.push([mid.x,mid.y,mid.z,sign,hit?.distance]);
        }
        if(prev){
          result.gaps++;
          if(!test(prev.lerp(mid,.5),1))result.through++;
        }
        prev=mid;
      }
      prev.y=g.at(prev.x,prev.z);
      if(g.collision.resolve(prev,{radius:.267,height:1.3,step:.09}))result.bodies++;
    }
    return result;
  });
  console.log('metal',JSON.stringify(report));
  const {fence}=layout;
  const lake=process.env.WORLD==='db4d96dfd79d';
  const start=lake?0:fence.posts.findIndex(q=>q.radius>.09),a=fence.posts[start],b=fence.posts[start+1];
  const x=(a.x+b.x)*.5,z=(a.z+b.z)*.5;
  const heading=Math.atan2(a.z-b.z,b.x-a.x),axis={x:Math.sin(heading),z:Math.cos(heading)};
  await p.evaluate(({x,z})=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const inv=new THREE.Matrix4().copy(t.slots.get(t.index).group.matrixWorld).invert();
    const matrix=new THREE.Matrix4(),centre=new THREE.Vector3(),soles=[];
    const m=window.standing={frames:0,tests:0,overlap:0,shoe:0,gap:0,slip:0};
    function check(){
      if(S.photo?.trail!==t)return;
      m.frames++;
      for(const [i,l] of S.photo.traveler.legs.entries()){
        if(!S.third){soles[i]=null;continue;}
        l.foot.updateWorldMatrix(true,false);
        matrix.multiplyMatrices(inv,l.foot.matrixWorld);
        centre.setFromMatrixPosition(matrix);
        if(Math.hypot(centre.x-x,centre.z-z)<1.08){
          m.tests++;
          if(g.collision.bvh.intersectsGeometry(l.foot.geometry,matrix)){
            m.overlap++;
            if(!m.first){
              const hit=g.collision.bvh.closestPointToGeometry(l.foot.geometry,matrix);
              m.first={frame:m.frames,point:hit?.point,centre:centre.clone(),lift:l.lift};
            }
          }
        }
        if(l.lifting){soles[i]=null;continue;}
        const q=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(soles[i])m.slip=Math.max(m.slip,soles[i].distanceTo(q));
        soles[i]=q;m.shoe++;
        m.gap=Math.max(m.gap,Math.abs(q.y-t.heightAt(q.x,q.z)));
      }
      requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  },{x,z});
  await p.keyboard.press('i');await snap('wire-evidence');
  const note=await p.locator('#surveyNote').innerText();
  assert(note.includes('철사') && note.includes('울타리'));await p.keyboard.press('Escape');
  const measure=async name=>{
    await snap(name);
    const pose=await require('./mesh_board_mask.cjs').boardMask(p);
    console.log('pose',name,JSON.stringify(pose));
    assert(pose.pixels[0]>500 && pose.pixels[4]>0 && pose.occlusion<.025 && pose.down<32,name);
  };
  const look=async name=>{
    await p.keyboard.press('v');await tilt(-.18);await snap(name);await tilt(.18);await p.keyboard.press('v');
  };
  try{
    await p.keyboard.down('Shift');
    await move('w','z',-.65);await turn(.54);await look('wire-left');await turn(-.54);
    await move('w','z',-4.74);
    const before=await state();
    await move('d','x',lake?2.15:2.54);await p.keyboard.up('Shift');
    await move('w','z',z+axis.z*1.14+.08);await move('d','x',x+axis.x*1.14-.08);
    await turn(heading);await look('wire-front');
    await p.keyboard.down('w');await p.waitForTimeout(840);await p.keyboard.up('w');await p.waitForTimeout(350);
    const stop=await state(),gap=(stop.x-x)*axis.x+(stop.z-z)*axis.z;
    console.log('approach',stop,'normal clearance',gap);
    await measure('wire-contact');
    assert(gap>.24 && gap<.45);
    await turn(-heading);await p.keyboard.down('Shift');
    if(lake)await move('s','z',-5.61);
    await move('d','x',lake?7.36:5.22);await move('w','z',-11.35);await move('a','x',lake?3.65:1.82);
    await turn(Math.PI);await snap('wire-rear');await look('wire-rear-eye');await turn(-Math.PI);
    await p.keyboard.up('Shift');
    // Retrace the normal toward the same span from behind the measured row.
    await move('a','x',x-axis.x*1.26);await move('s','z',z-axis.z*1.26);
    await turn(heading-Math.PI);await look('wire-behind');
    await p.keyboard.down('w');await p.waitForTimeout(850);await p.keyboard.up('w');await p.waitForTimeout(250);
    const hit=await state(),behind=(x-hit.x)*axis.x+(z-hit.z)*axis.z;
    console.log('rear clearance',behind,'feet',JSON.stringify(await p.evaluate(()=>window.standing)));
    await measure('wire-reverse-contact');
    assert(behind>.22 && behind<.47);
    if(process.env.PRESS_SWEEP){
      for(const ms of [215,310,395,265,370,240]){
        await p.keyboard.down('s');await p.waitForTimeout(ms);await p.keyboard.up('s');
        await p.waitForTimeout(260);
        await p.keyboard.down('w');await p.waitForTimeout(ms+215);await p.keyboard.up('w');
        await p.waitForTimeout(200);
      }
      console.log('six repeated approaches',JSON.stringify(await p.evaluate(()=>window.standing)));
    }
    await move('s','z',z-axis.z*1.22);await turn(Math.PI-heading);
    await p.keyboard.down('Shift');await move('a','x',lake?before.x+.14:-.63);await move('s','z',before.z-.13);
    const lap=(await state()).lap-before.lap;
    console.log('fence lap',lap);assert(Math.abs(Math.abs(lap)-1)<.048);
    await p.keyboard.press('m');await snap('wire-map');await p.keyboard.press('Escape');
    await move('d','x',8.77);await snap('wire-east');await move('w','z',-21.67);
    assert.equal((await state()).index,1);await turn(Math.PI);await snap('wire-return');
    await move('w','z',2.45);await turn(-Math.PI);await move('a','x',-.71);
    assert.equal((await state()).index,0);
  }finally{await p.keyboard.up('Shift');console.log(JSON.stringify(await p.evaluate(()=>window.run)),errors);}
  const view=await p.evaluate(()=>{pierView.done=true;return pierView;});
  console.log('view',JSON.stringify(view));assert.equal(view.crop,0);
  const m=await p.evaluate(()=>window.run);
  if(lens)await lens();
  const feet=await p.evaluate(()=>window.standing);
  console.log('standing',JSON.stringify(feet));
  assert(feet.shoe>200 && feet.tests>=20 && feet.slip<1e-4 && feet.gap<1e-4);
  assert.equal(feet.overlap,0);
  assert.equal(report.rows,2);assert.equal(report.front,report.wires);assert.equal(report.rear,report.wires);
  assert(report.observed>=5 && report.wires>=12 && report.spans===report.bodies);
  assert.equal(report.gaps,report.through);assert.deepEqual(report.route,[]);
  assert.equal(m.hidden+m.blocked+m.lowBlocked+m.waiting+m.armSkips,0);assert.deepEqual(errors,[]);
  assert(m.high-m.low>1 && m.ids.length===3 && m.ids[2]===m.start);
},p=>limitFrames(p)).catch(e=>{console.error(e);process.exitCode=1;});
