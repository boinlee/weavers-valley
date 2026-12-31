// Test the projected view on the same desert patch as the walking test.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','outcrop',async({p,snap,state,errors,move})=>{
  const open=p.locator('#bCompare'),zoom=p.locator('#compareDetail'),panel=p.locator('#sceneCompare');
  const range=p.locator('#compareSplit'),photo=p.locator('#compareView img'),crop=p.locator('#comparePixels');
  const button=value=>p.locator('#compareChoices [data-split="'+value+'"]');
  const ready=async()=>{
    await open.tap({timeout:3000});await range.waitFor({timeout:3500});
  };
  await p.keyboard.press('i');
  const supported=await p.evaluate(()=>!!valley.S.photo.trail.active.info.landscape.outcrops[0].relief);
  assert.equal(await open.isVisible(),supported);
  if(!supported)return;
  const matched=await p.evaluate(()=>valley.S.photo.trail.active.info.landscape.outcrops[0].relief.cap?.some(q=>q[6]));
  const note=await p.locator('#surveyFrames').innerText();
  assert(note.includes('깊이')&&note.includes('높이'));console.log(note);
  const start=await state(),counts=[];
  const marks=p.locator('#compareStone');
  const measure=()=>p.evaluate(()=>{
    const panel=document.querySelector('#sceneCompare');
    const samples=Array.from(panel.querySelectorAll('canvas'),canvas=>{
      const {width:w,height:h}=canvas;
      const pixels=canvas.getContext('2d').getImageData(0,0,w,h).data;
      let sum=0;
      const base=[],top=[];
      for(let i=0;i<pixels.length;i+=4){
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
        sum+=r+2*g+3*b;
        const a=r===118&&g===237&&b===178?base:r===255&&g===221&&b===98?top:null;
        if(!a)continue;
        const x=(i/4)%w,y=Math.floor(i/4/w);
        if(a.every(([u,v])=>Math.hypot(x-u,y-v)>15))a.push([x,y]);
      }
      return {base,top,sum};
    });
    return {samples,wide:panel.scrollWidth-panel.clientWidth,tall:panel.scrollHeight-panel.clientHeight};
  });
  for(const [label,width,height] of [['wide',1180,740],['phone',390,844],['horizontal',844,390],['small',320,568]]){
    await p.setViewportSize({width,height});await p.waitForTimeout(260);
    await ready();await snap(label+'-split');
    assert.equal(await zoom.getAttribute('aria-pressed'),'true');
    assert(await photo.isHidden()&&await crop.isVisible()&&await p.locator('#compareGround').isHidden());
    const rect=await range.boundingBox();
    await range.tap({position:{x:rect.width*.36,y:rect.height*.54}});
    assert(Math.abs(36-Number(await range.inputValue()))<=1);
    await button(0).tap();await snap(label+'-3d');
    await button(100).tap();await snap(label+'-film');
    await button(50).tap();
    if(matched)assert(await marks.isVisible());
    if(await marks.isVisible()){
      const clean=await measure();
      await marks.tap();await snap(label+'-clues');
      const lit=await measure(),[a,b]=lit.samples;
      console.log('marks',label,a.top.length,a.base.length,b.top.length,b.base.length,lit.wide,lit.tall);
      assert.equal(await marks.getAttribute('aria-pressed'),'true');
      assert(lit.wide<=1 && lit.tall<=1);
      for(const key of ['base','top']){
        assert(a[key].length>=6 && a[key].length===b[key].length);
        for(const [x,y] of a[key])assert(b[key].some(([u,v])=>Math.hypot(x-u,y-v)<3));
      }
      await marks.tap();assert.deepEqual((await measure()).samples,clean.samples);
      await marks.tap();
    }
    await zoom.tap();await snap(label+'-wide');
    assert(await marks.isHidden());
    assert(await photo.isVisible()&&await crop.isHidden());
    assert.equal(await zoom.getAttribute('aria-pressed'),'false');
    await zoom.tap();await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
    await p.waitForTimeout(320);
    const now=await state();assert(Math.hypot(start.x-now.x,start.z-now.z,start.yaw-now.yaw)<1e-5);
    counts.push(await p.evaluate(()=>{
      const {textures,geometries}=valley.app.renderer.info.memory;
      return [textures,geometries];
    }));
  }
  console.log('released',counts);
  assert(counts.at(-1).every((v,i)=>v<=counts[0][i]));
  await p.setViewportSize({width:1180,height:740});
  await p.keyboard.down('Shift');await move('w','z',-14);await p.keyboard.up('Shift');
  await ready();await p.locator('#compareGround').waitFor({timeout:2800});
  assert(await zoom.isHidden()&&await photo.isVisible()&&await crop.isHidden());
  await p.locator('#compareGround').tap();await snap('yard');
  await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
  await p.keyboard.down('Shift');await move('s','z',1);await p.keyboard.up('Shift');
  await ready();assert(await zoom.isVisible()&&await crop.isVisible());await snap('back');
  await p.keyboard.press('Escape');assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
