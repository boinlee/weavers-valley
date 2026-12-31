// Exercise real video seeks, the extra camera and restoration on four layouts.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,snap,errors,state})=>{
  const panel=p.locator('#sceneCompare'),slider=panel.locator('#comparePose input');
  const sample=()=>p.evaluate(()=>[...document.querySelectorAll('#compareView canvas')].map(c=>{
    const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let hash=0;
    for(let i=0;i<data.length;i+=44)hash=Math.imul(hash^data[i],16777619)>>>0;
    return hash;
  }));
  const info=async()=>p.evaluate(()=>{
    const {app,S}=valley,terrain=S.photo.trail.active.terrain,item=terrain.extras[0];
    return {memory:{...app.renderer.info.memory},refit:item.model.geometry===item.mover.bvh.geometry,
      video:document.querySelector('#film video').currentTime};
  });
  const start=await state(),before=await info();
  await p.keyboard.press('i');await snap('prop-info');
  try{
    for(const [label,width,height] of [['wide',1180,740],['small',320,568],['phone',390,844],['short',844,390]]){
      await p.setViewportSize({width,height});await p.waitForTimeout(200);
      await p.locator('#bCompare').tap();
      await slider.waitFor({state:'visible',timeout:5500});
      await p.waitForTimeout(120);await snap(label+'-first');
      const first=await sample();
      await p.evaluate(()=>{
        const c=document.querySelector('#comparePixels');
        window.sourceStart=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      });
      await slider.press('End');
      await p.waitForFunction(()=>document.querySelector('#comparePose output').value==='15 / 15');
      await snap(label+'-last');const last=await sample();
      assert(first.every((v,i)=>v!==last[i]));
      const check=async()=>{
        const overflow=await panel.evaluate(el=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight]);
        assert(overflow.every(n=>n<=1),label+' '+overflow);
      };
      await check();
      const boards=panel.locator('#compareBoards');
      if(await boards.isVisible()){
        await boards.tap();
        await slider.waitFor({state:'hidden',timeout:3000});
        await check();await snap(label+'-boards');
        assert((await panel.innerText()).includes('이음새 9개'));
        const scene=await sample();
        assert(scene.every((v,i)=>v!==last[i]));
        if(await p.evaluate(()=>!!valley.S.photo.trail.active.terrain.panelFrame)){
          const clues=panel.getByRole('button',{name:'그네 단서'});
          await clues.tap();await check();await snap(label+'-clues');
          assert.equal(await clues.getAttribute('aria-pressed'),'true');
          assert((await sample()).every((v,i)=>v!==scene[i]));
          await panel.locator('[data-split="100"]').tap();await snap(label+'-lines');
          await clues.tap();
          assert.deepEqual(await sample(),scene);
        }
        await panel.locator('[data-split="0"]').tap();
        await snap(label+'-yard');await check();
        await boards.tap();
        await p.waitForFunction(()=>document.querySelector('#comparePose output').value==='1 / 15');
        await slider.press('End');
        await p.waitForFunction(()=>document.querySelector('#comparePose output').value==='15 / 15');
      }
      const returned=await sample();
      assert.equal(returned[0],last[0]);
      const views=[];
      for(const side of ['side','back','front']){
        await panel.locator('#compareTurn').tap();
        await snap(label+'-'+side);views.push(await sample());await check();
      }
      assert.equal(new Set(views.map(v=>v[0])).size,3);
      assert(views.every(v=>v[1]===returned[1]));assert.deepEqual(views[2],returned);
      await slider.press('Home');
      await p.waitForFunction(()=>document.querySelector('#comparePose output').value==='1 / 15');
      // A canvas may switch from GPU to CPU resampling after readback.
      // Test the actual decoded pixel difference, including all channels.
      assert.equal((await sample())[0],first[0]);
      const mae=await p.evaluate(()=>{
        const c=document.querySelector('#comparePixels');
        const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        let total=0;
        for(let i=0;i<pixels.length;i++)total+=Math.abs(pixels[i]-sourceStart[i]);
        return total/pixels.length;
      });
      console.log('first frame decoded again',mae);
      assert(mae<.6);
      await panel.locator('[data-split="100"]').tap();await snap(label+'-original');
      await panel.locator('[data-split="0"]').tap();await snap(label+'-model');
      await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
      await p.waitForTimeout(130);
      console.log('layout',label,first,last,await info());
    }
  }catch(e){
    await snap('failed');console.log('dialog',await panel.innerText(),errors);throw e;
  }
  const end=await state(),after=await info();
  assert(Math.hypot(end.x-start.x,end.z-start.z,end.y-start.y)<1e-5);
  assert(after.refit && after.memory.geometries<=before.memory.geometries+2);
  assert(after.memory.textures<=before.memory.textures+3);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
