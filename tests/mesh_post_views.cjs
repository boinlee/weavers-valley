// Inspect the actual collision triangles in front of and behind a timber
// that exits the film before the two longest camera baselines.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
play('ef6178930ef9','wire',async({p,state,move,turn,tilt,snap,errors})=>{
  const before=await p.evaluate(async()=>{
    const id=valley.S.photo.id;
    return (await (await fetch('/api/worlds/'+id+'/world.json')).json()).landscape;
  });
  const capture=await p.evaluate(async original=>{
    const {S,THREE:T}=valley,t=S.photo.trail,active=t.active;
    const {Terrain}=await import('./js/terrain.js');
    const old=new Terrain(original,null),world=active.terrain;
    const west=g=>g.landmarks.find(o=>o.oblique&&o.a.x<0);
    const post=west(world).posts.find(q=>q.postFrames);
    if(!post)throw Error('Missing side measurements');
    const originalPost=west(old).posts.find(q=>q.pixel?.[0]===post.pixel[0]);
    const triangles=(g,a)=>{
      // Collect upright sides from the same indexed geometry the walker hits.
      const mesh=g.group.getObjectByName('Rock, fence and trunk surfaces');
      const {index,attributes:{position:v}}=mesh.geometry,tri=[];
      for(let i=0;i<(index?.count??v.count);i+=3){
        const vertex=j=>index?index.getX(j):j;
        const k=vertex(i);
        if(Math.hypot(v.getX(k)-a.x,v.getZ(k)-a.z)>.115)continue;
        const q=[k,vertex(i+1),vertex(i+2)].map(j=>[v.getX(j),v.getY(j),v.getZ(j)]);
        const y=q.map(e=>e[1]);
        if(Math.max(...y)-Math.min(...y)<.035)continue;
        if(q.every(([x,y,z])=>Math.hypot(x-a.x,z-a.z)<.115 && y>=a.y-.13 && y<a.y+a.height+.008))
          tri.push(q);
      }
      return {tri,base:[a.x,a.y,a.z]};
    };
    const m={old:triangles(old,originalPost),now:triangles(world,post),camera:active.info.landscape.rail.camera};
    old.dispose();
    let hits=0,max=0;
    const measure=post.contact.shape;
    for(const [i,[x,z,r,count]] of measure.entries()){
      if(count<2)continue;
      const pt=new T.Vector3(x,post.y+(i+.5)*post.height/measure.length,z);
      for(const side of [-1,1]){
        const eye=pt.clone();eye.z+=side*(r+.09);
        const hit=world.collision.blocked(eye,pt);
        if(hit){hits++;max=Math.max(max,Math.abs(.09-hit.distance));}
      }
    }
    const generated=west(world).posts.filter(q=>!q.pixel);
    const summary={frames:post.postFrames,pixel:post.pixel,base:m.old.base,current:m.now.base,
      faces:[m.old.tri.length,m.now.tri.length],hits,max,measured:measure.filter(s=>s[3]>=2).length,
      generated:generated.length,claims:generated.filter(p=>p.postFrames||p.contact||p.tracked).length,
      unresolved:world.pathReport.unresolved,checks:post.checks,near:active.info.recoveredWalk};
    return {m,summary,post};
  },before);
  const {summary,post}=capture;
  console.log('survey',JSON.stringify(summary));
  assert.deepEqual(summary.frames,[0,1,2]);
  assert.equal(summary.claims,0);assert(summary.generated>0 && summary.max<.012);
  assert.deepEqual(summary.unresolved,[]);assert.equal(summary.hits,summary.measured*2);
  assert(summary.faces.every(n=>n>=350 && n<=370));
  if(process.env.POST_TRIANGLES)fs.writeFileSync(process.env.POST_TRIANGLES,JSON.stringify(capture.m));
  if(process.env.MEASURE_ONLY)return;
  await p.keyboard.press('i');await snap('evidence');
  const text=await p.locator('#surveyNote').innerText();
  assert(text.includes('중간 프레임') && text.includes('밑동'));
  await p.keyboard.press('Escape');
  await p.evaluate(({x,z})=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain;
    const inv=new T.Matrix4().copy(t.slots.get(t.index).group.matrixWorld).invert();
    const m=window.postLoop={angle:0,near:0,shoe:0,slip:0,gap:0,hits:0};
    let angle;const feet=[];
    function tick(){
      if(m.done)return;
      const q=walker.pos.clone().sub(t.zero),a=Math.atan2(q.z-z,q.x-x);
      if(angle!==undefined)m.angle+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle));
      angle=a;
      for(const [i,leg] of S.photo.traveler.legs.entries()){
        if(!S.third){feet[i]=null;continue;}
        const mat=new T.Matrix4().multiplyMatrices(inv,leg.foot.matrixWorld);
        if(Math.hypot(q.x-x,q.z-z)<1.1){
          if(g.collision.bvh.intersectsGeometry(leg.foot.geometry,mat))m.hits++;
          m.near++;
        }
        if(leg.lifting){feet[i]=null;continue;}
        const v=leg.foot.localToWorld(new T.Vector3(0,-1,0));
        if(feet[i])m.slip=Math.max(m.slip,v.distanceTo(feet[i]));
        m.shoe++;feet[i]=v;m.gap=Math.max(m.gap,Math.abs(v.y-t.heightAt(v.x,v.z)));
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  },post);
  await require('./mesh_arch_view.cjs').watch(p);
  const go=async (key,axis,v)=>{await move(key,axis,v);const q=await state();console.log('at',q.x.toFixed(2),q.z.toFixed(2));};
  const yaw=.93;
  const press=async (side,name)=>{
    await turn(side>0?yaw:yaw-Math.PI);await p.keyboard.press('v');await tilt(-.17);
    await snap(name+'-eye');await tilt(.17);await p.keyboard.press('v');
    await p.keyboard.down('w');
    try{await p.waitForTimeout(1070);}finally{await p.keyboard.up('w');}
    await p.waitForTimeout(420);await snap(name);
    const pose=await require('./mesh_board_mask.cjs').boardMask(p);
    console.log('pose',name,JSON.stringify(pose));
    assert(pose.pixels[0]>500 && pose.occlusion<.025);
    assert(pose.down<30 && pose.pixels[4]>300,name);
    const q=await state(),gap=side*((q.x-post.x)*Math.sin(yaw)+(q.z-post.z)*Math.cos(yaw));
    console.log(name,q.x,q.z,'gap',gap);
    assert(gap>.275 && gap<.52);
    if(process.env.ARC){
      for(let i=1;i<=4;i++){
        await turn(side*Math.PI/4);
        if(i>=3)await p.waitForTimeout(510);
        await snap(name+'-'+i);
        const frame=await require('./mesh_board_mask.cjs').boardMask(p);
        console.log('arc',name,i,JSON.stringify(frame));
        assert(frame.pixels[0]>500 && frame.occlusion<.05 && frame.down<60,name);
        if(i===4)assert(frame.stretch<1.34,name);
        if(i>=3)assert(frame.pixels[4]-frame.hidden[4]>90 && frame.down<54,name);
      }
      // Two taps in one display frame must preserve the pose and arm.
      const taps=await p.evaluate(async()=>{
        const {S}=valley,t=S.photo.trail,h=S.photo.traveler;
        const track=t.cameraTrack,step=h.last;
        const button=document.querySelector('#bView');
        button.click();button.click();
        const preserved=t.cameraTrack===track && h.last===step;
        await new Promise(requestAnimationFrame);
        return {preserved,third:S.third,reach:t.wireSlide?.length()||0};
      });
      console.log('taps',name,JSON.stringify(taps));
      assert(taps.preserved && taps.third && taps.reach>.75);
      await p.keyboard.press('v');
      await p.waitForFunction(()=>!valley.S.photo.traveler.root.visible);
      await snap(name+'-back-eye');await p.keyboard.press('v');
      await turn(-side*Math.PI);await p.waitForTimeout(620);
      await snap(name+'-return');
      const back=await state();
      console.log('return',name,JSON.stringify(back));
      assert(Math.abs(q.yaw-back.yaw)<.002);
    }
    if(process.env.FLICK)await require('./mesh_wire_flick.cjs').flick(p,snap,name,side);
    await p.keyboard.down('s');await p.waitForTimeout(480);await p.keyboard.up('s');
    await p.waitForTimeout(320);await turn(side>0?-yaw:Math.PI-yaw);
  };
  await go('a','x',-1.16);await go('w','z',-1.56);
  await press(1,'front');
  await go('d','x',-.28);await go('w','z',-4.98);
  await go('a','x',-3.23);await go('s','z',-3.27);
  await press(-1,'reverse');
  await go('a','x',-4.92);await go('s','z',1.06);await snap('end');
  await go('d','x',-.23);await go('s','z',2.02);
  const [m,r]=await p.evaluate(()=>{postLoop.done=true;return [postLoop,run]});
  const view=await p.evaluate(()=>{pierView.done=true;return pierView;});
  console.log('view',JSON.stringify(view));assert.equal(view.crop,0);
  console.log('lap',JSON.stringify(m),'turn',m.angle/(Math.PI*2));
  console.log('camera',JSON.stringify(r),errors);
  assert(Math.abs(Math.abs(m.angle)-Math.PI*2)<.28);
  assert.equal(m.hits+r.armSkips+r.hidden+r.blocked+r.lowBlocked+r.waiting,0);
  assert(m.shoe>150 && m.near>25 && m.slip<1e-4 && m.gap<1e-4);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
