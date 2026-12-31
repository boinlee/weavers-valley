// Inspect the marks drawn on both actual canvases, including after
// native touch interaction and switching away from another detail.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,state,errors,snap})=>{
  await p.keyboard.press('i');
  const panel=p.locator('#sceneCompare'),area=id=>panel.locator('[data-area="'+id+'"]');
  for(const [name,width,height] of [['wide',1180,740],['small',320,568],['short',844,390],['phone',390,844]]){
    await p.setViewportSize({width,height});
    const start=await state();
    await p.locator('#bCompare').tap();
    await area('peaks').tap({timeout:5000});
    await snap(name);
    const check=await p.evaluate(()=>{
      const panel=document.querySelector('#sceneCompare');
      const t=valley.S.photo.trail,d=t.active.info.landscape;
      const {width:w,height:h,fx,fy}=d.rail.camera;
      const marks=Array.from(panel.querySelectorAll('#compareView canvas'),canvas=>{
        const data=canvas.getContext('2d').getImageData(0,0,w,h).data;
        return [d.ridge.angles,d.winter.bank].map((rays,near)=>rays.filter(([a,s])=>{
          const k=4*(Math.floor(h/2-fy*s/Math.cos(a))*w+Math.floor(w/2+fx*Math.tan(a)));
          return (near?[255,221,98]:[118,237,178]).every((c,i)=>data[k+i]===c);
        }).length);
      });
      return {marks,extra:[panel.scrollWidth-panel.clientWidth,panel.scrollHeight-panel.clientHeight],
        message:panel.querySelector('#compareMessage').textContent,visible:t.active.hero.o.visible};
    });
    console.log(name,JSON.stringify(check));
    assert.deepEqual(check.marks,[[62,26],[62,26]]);
    assert(check.message.includes('추정') && check.visible);
    assert(check.extra.every(n=>n<=1));
    await area('full').tap();
    assert(await panel.locator('img').isVisible());
    await area('east').tap();
    await p.locator('#compareWires').tap();
    await area('peaks').tap();
    assert(await p.locator('#compareWires').isHidden());
    await p.keyboard.press('Escape');
    await panel.waitFor({state:'hidden'});
    const end=await state();
    assert(Math.hypot(end.x-start.x,end.z-start.z,end.yaw-start.yaw)<.0001);
  }
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
