// Find the two small stones from the film, use the selected map marker
// to approach on foot, and inspect the far side in first person.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
play('db4d96dfd79d','ridge',async({p,state,snap,errors})=>{
  const {walk,turn}=await phone(p,state,snap);
  const map=p.locator('#walkMap'),note=map.locator('strong');
  const c=await p.context().newCDPSession(p);
  const input=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
  const pan=async angle=>{
    await input('touchStart',278,387);
    for(let i=1;i<=9;i++)await input('touchMove',278,387-i*angle/(9*.0045));
    await input('touchEnd');await p.waitForTimeout(360);
  };
  const pin=async i=>{
    const start=await state();
    await p.locator('#where').tap();await p.locator('#bCompare').tap();
    await p.locator('[data-area=frost]').tap();
    if(i===2)await p.locator('#stoneNext').tap();else await p.locator('#stonePrev').tap();
    assert.equal(await p.locator('#stoneIndex').innerText(),i+' / 3');
    await p.locator('#compareStone').tap();await snap('stone-'+i);
    await p.locator('#stoneLocate').tap();await map.waitFor({state:'visible'});await p.waitForTimeout(300);
    assert((await note.innerText()).includes('눈밭 돌 '+i+' · '));
    const q=await state();
    assert(Math.hypot(q.x-start.x,q.z-start.z,q.y-start.y,q.yaw-start.yaw)<.0001);
    await snap('map-'+i);
  };
  const status=async(i,name,where)=>{
    await p.waitForTimeout(240);
    const q=await state(),heading=await note.innerText(),m=await map.locator('span').first().innerText();
    const target=stones[i-1],d=Math.hypot(q.x-target.x,q.z-target.z);
    console.log('pin',name,heading,m,d);
    assert(Math.abs(d-parseFloat(m))<.051);
    assert.equal(heading,'눈밭 돌 '+i+' · '+where);await snap(name);
  };
  const stones=await p.evaluate(()=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain;
    const inv=t.slots.get(0).group.matrixWorld.clone().invert();
    const rocks=g.landmarks.filter(o=>o.kind==='frostStone').sort((a,b)=>b.anchor.z-a.anchor.z);
    const mat=new T.Matrix4(),prev=[],m=window.ankleRun={tested:0,adjusted:0,hit:0,slip:0,gap:0,near:1,shift:0};
    function watch(){
      if(m.end)return;
      const q=walker.pos.clone().applyMatrix4(inv);
      const d=Math.min(...rocks.slice(1).map(s=>Math.hypot(q.x-s.anchor.x,q.z-s.anchor.z)));
      m.near=Math.min(m.near,d);
      if(!S.third){prev.length=0;requestAnimationFrame(watch);return;}
      for(const [i,l] of S.photo.traveler.legs.entries()){
        if(d<.75){
          mat.multiplyMatrices(inv,l.foot.matrixWorld);m.tested++;
          if(g.collision.bvh.intersectsGeometry(l.foot.geometry,mat))m.hit++;
          if(l.avoidance>0){m.adjusted++;m.shift=Math.max(m.shift,l.avoidance);}
        }
        if(l.lifting){prev[i]=null;continue;}
        const v=l.foot.localToWorld(new T.Vector3(0,-1,0));
        if(prev[i])m.slip=Math.max(m.slip,v.distanceTo(prev[i]));
        prev[i]=v;m.gap=Math.max(m.gap,Math.abs(t.heightAt(v.x,v.z)-v.y));
      }
      requestAnimationFrame(watch);
    }
    requestAnimationFrame(watch);return rocks.map(o=>o.anchor);
  });
  const [,a,b]=stones;
  await pin(2);await walk(a.x,a.z+.96);await status(2,'near','앞');
  async function press(){
    await input('touchStart',85,556);
    try{await input('touchMove',85,513);await p.waitForFunction(pt=>{
      const {walker,S}=valley,q=walker.pos.clone().sub(S.photo.trail.zero);
      return Math.hypot(q.x-pt.x,q.z-pt.z)<.278;
    },a,{timeout:2000});}
    finally{await input('touchEnd');}
    await p.waitForTimeout(400);
  }
  await press();await status(2,'press','앞');
  await walk(a.x,a.z+1.05);await walk(a.x+1.05,a.z+.66);
  await walk(a.x+1.06,(a.z+b.z)/2);await walk((a.x+b.x)/2,(a.z+b.z)/2);
  await status(2,'between','뒤');
  await pin(3);await status(3,'same-gap','앞');
  await walk(b.x+1.02,(a.z+b.z)/2);await walk(b.x+1.1,b.z-.65);
  await walk(b.x,b.z-.68);await status(3,'back','뒤');
  await p.locator('#bView').tap();await turn(Math.PI);await pan(-1.02);await snap('look-back');
  await pan(1.02);await turn(-Math.PI);await p.locator('#bView').tap();
  await walk(b.x-1.05,b.z-.64);await walk(b.x-1.07,a.z+.78);
  await p.locator('#bMap').tap();await map.waitFor({state:'hidden'});
  await p.locator('#bMap').tap();await p.waitForTimeout(230);
  assert(!(await note.innerText()).includes('눈밭 돌 3 · '));
  const [m,run]=await p.evaluate(()=>{ankleRun.end=true;return [ankleRun,window.run];});
  console.log('ankle',JSON.stringify(m));console.log('camera',JSON.stringify(run));
  assert(m.tested>50 && !m.hit && m.slip<1e-5 && m.gap<1e-5 && m.near<.33);
  assert.equal(run.hidden+run.blocked+run.waiting+run.lowBlocked+run.armSkips,0);
  assert.deepEqual(errors,[]);
},async p=>{await p.setViewportSize({width:390,height:844});await limitFrames(p,30);})
.catch(e=>{console.error(e);process.exitCode=1;});
