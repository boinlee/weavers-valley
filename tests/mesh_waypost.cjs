// Walk around the east trail marker and inspect its two actual UV faces.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,move,state,turn,tilt,snap,errors})=>{
  const mark=await p.evaluate(()=>{
    const t=valley.S.photo.trail;
    const m=t.active.terrain.landmarks.find(x=>x.kind==='waypost' && x.sign===1);
    const watch=window.signLap={winding:0,gap:10,blocked:0,frames:0,started:false};
    let prev;
    function tick(){
      if(valley.S.photo?.trail!==t || watch.done)return;
      if(watch.started){
        const q=valley.walker.pos.clone().sub(t.zero);
        const a=Math.atan2(q.z-m.z,q.x-m.x);
        if(prev!==undefined)watch.winding+=Math.atan2(Math.sin(a-prev),Math.cos(a-prev));
        prev=a;
        watch.gap=Math.min(watch.gap,Math.hypot(q.x-m.x,q.z-m.z));
        if(t.active.terrain.collision.resolve(q,{radius:.267,height:1.3,step:.09}))watch.blocked++;
        watch.frames++;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return m;
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.35);await move('d','x',10.9);
    await move('d','x',21.24);await move('w','z',.34);
    await p.keyboard.up('Shift');
    await p.keyboard.press('v');await turn(-Math.PI/2);
    const face=async name=>{
      const m=await p.evaluate(()=>{
        const t=valley.S.photo.trail,g=t.active.terrain;
        const s=g.landmarks.find(x=>x.kind==='waypost'&&x.sign===1);
        const mesh=g.group.getObjectByName('Pass destinations');
        const ray=new valley.THREE.Raycaster();
        ray.setFromCamera({x:0,y:0},valley.app.camera);
        const hit=ray.intersectObject(mesh)[0];
        return {name:s.away,home:s.home,point:hit?.uv?.toArray(),distance:hit?.distance};
      });
      console.log(name,m);await snap(name);
      return m;
    };
    await tilt(-.105); const a=await face('front'); await tilt(.105);
    assert.equal(a.name,'강아지의 마당');
    assert.equal(a.home,'얼음 호수');
    await p.evaluate(()=>{signLap.started=true;});
    await p.keyboard.down('w');await p.waitForTimeout(1420);await p.keyboard.up('w');
    const stop=await state();console.log('contact',mark.x-stop.x);
    assert(stop.x<mark.x-.31 && stop.x>mark.x-.51);
    await move('s','x',21.74);await turn(Math.PI/2);
    await move('w','z',-1.43);await move('d','x',24.88);
    await move('s','z',.17);await turn(Math.PI/2);
    await tilt(.24); const b=await face('rear'); await tilt(-.24);
    await turn(-Math.PI/2);await p.keyboard.press('v');
    await move('s','z',2.31);await move('a','x',21.32);await move('w','z',.32);
    const ring=await p.evaluate(()=>{signLap.done=true;return signLap;});
    console.log('ring',ring);
    assert(Math.abs(Math.abs(ring.winding)-Math.PI*2)<.15 && !ring.blocked);
    assert(a.point && b.point && a.point[1]<.25 && b.point[1]>.25);
    await move('s','z',2.32);await p.keyboard.down('Shift');
    await move('a','x',9.86);await move('a','x',.68);
  }finally{
    await p.keyboard.up('Shift');
    console.log('walk',JSON.stringify(await p.evaluate(()=>window.run)),errors);
  }
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
