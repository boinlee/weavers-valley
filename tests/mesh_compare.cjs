// Compare source, calibrated meshes and tracked points without moving the player.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('e0124fb3fdbd','tricycle',async({p,errors,snap,state,move,layout})=>{
  const compare=p.locator('#bCompare'),dlg=p.locator('#sceneCompare');
  const choose=p.locator('#compareChoices button');
  const split=p.locator('#compareSplit');
  const ground=p.locator('#compareGround'),points=p.locator('#comparePixels');
  const hasGround=await p.evaluate(()=>!!valley.S.photo.trail.active.terrain.evidence.rays?.length);
  const where=p.locator('#where');
  await p.waitForTimeout(430);
  assert(layout.cycle.registered);
  const initial=await state();
  for(const phone of [false,true]){
    const label=phone?'phone':'wide';
    if(phone)await p.setViewportSize({width:390,height:844});
    await p.waitForTimeout(430);
    await where.tap();await compare.waitFor();await snap(label+'-note');
    await compare.tap();
    await dlg.waitFor({timeout:3500});
    await p.locator('#compareView').waitFor({timeout:4500});
    const info=await p.evaluate(()=>{
      const d=document.querySelector('#sceneCompare'),c=d.querySelector('canvas');
      const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let low=255,high=0;
      for(let i=0;i<rgba.length;i+=400){low=Math.min(low,rgba[i]);high=Math.max(high,rgba[i]);}
      return {width:c.width,height:c.height,low,high,client:d.clientWidth,scroll:d.scrollWidth,
        same:valley.S.photo.trail.active.id===valley.S.photo.id,
        frame:[d.querySelector('img').naturalWidth,d.querySelector('img').naturalHeight]};
    });
    console.log(label,info);assert(info.same && info.high-info.low>90 && info.scroll<=info.client+1);
    assert.deepEqual(info.frame,[info.width,info.height]);
    const time=()=>p.evaluate(()=>valley.S.photo.hero.mixer.time);
    const t0=await time();
    await snap(label+'-split');
    assert.equal(await ground.isVisible(),hasGround);
    if(hasGround){
      assert(await points.isHidden());
      await ground.tap();await snap(label+'-ground');
      assert.equal(await ground.getAttribute('aria-pressed'),'true');
      const observed=await p.evaluate(()=>{
        const {S}=valley,g=S.photo.trail.active.terrain;
        const pixels=document.querySelector('#comparePixels');
        const a=pixels.getContext('2d').getImageData(0,0,pixels.width,pixels.height).data;
        const marks=g.evidence.rays.filter(([x,y])=>a[(y*pixels.width+x)*4+3]===255);
        const b=document.querySelector('#compareView canvas').getContext('2d').getImageData(0,0,pixels.width,pixels.height).data;
        const mint=i=>Math.abs(b[i]-118)<5 && Math.abs(b[i+1]-237)<5 && Math.abs(b[i+2]-178)<5;
        let green=0;
        for(let i=0;i<b.length;i+=4)if(mint(i))green++;
        // The fitted deck is planar. Unoccluded dots must land on their
        // tracked source pixels, even very close to the camera.
        const deck=marks.slice(g.evidence.grass);
        const aligned=deck.filter(([x,y])=>mint((y*pixels.width+x)*4)).length;
        return {visible:marks.length,total:g.evidence.survey.length,green,aligned,deck:deck.length};
      });
      console.log(label,'observations',observed);
      assert.equal(observed.visible,observed.total);assert(observed.green>250);
      assert(observed.aligned>=observed.deck*.65);
      await choose.nth(2).tap();await snap(label+'-ground-3d');
      await choose.first().tap();await snap(label+'-ground-source');
      await choose.nth(1).tap();
      assert.equal(await ground.getAttribute('aria-pressed'),'true');
      await ground.tap();assert(await points.isHidden());
    }
    const rect=await split.boundingBox();
    await split.tap({position:{x:rect.width*.72,y:rect.height*.56}});
    assert(Math.abs(Number(await split.inputValue())-72)<4);
    await choose.nth(2).tap();await snap(label+'-mesh');
    assert.equal(await split.inputValue(),'0');
    await choose.first().tap();assert.equal(await split.inputValue(),'100');
    await snap(label+'-source');
    await split.focus();await p.keyboard.press('ArrowLeft');assert.equal(await split.inputValue(),'99');
    await p.keyboard.press('w');await p.keyboard.press('v');
    assert.equal(await time(),t0);
    if(phone)await p.locator('#compareClose').tap();else await p.keyboard.press('Escape');
    await dlg.waitFor({state:'hidden'});await p.waitForTimeout(230);
    const pos=await state();
    assert.equal(pos.x,initial.x);assert.equal(pos.z,initial.z);assert.equal(pos.yaw,initial.yaw);
    if(await p.locator('#surveyNote').isVisible())await where.tap();
  }
  await move('w','z',-5);
  const step=await state();console.log('clear entry',step);
  assert(Math.abs(step.x-initial.x)<.001);
  // Walk out of the calibrated cell with the panel open. Its neighbour
  // has no matching camera, so it must not offer the yard's reference.
  await p.setViewportSize({width:1180,height:740});
  await p.keyboard.press('i');await compare.waitFor();
  await p.keyboard.down('Shift');await move('w','z',-14.2);await p.keyboard.up('Shift');
  assert.equal((await state()).index,1);assert(await compare.isHidden());
  await p.keyboard.down('Shift');await move('s','z',1.25);await p.keyboard.up('Shift');
  assert.equal((await state()).index,0);await compare.waitFor();
  const counts=[];
  for(let i=0;i<4;i++){
    await compare.tap();await p.locator('#compareView').waitFor({timeout:4500});
    if(hasGround){
      assert(await points.isHidden());await ground.tap();
    }
    await p.keyboard.press('Escape');await dlg.waitFor({state:'hidden'});await p.waitForTimeout(250);
    counts.push(await p.evaluate(()=>{
      const {textures,geometries}=valley.app.renderer.info.memory;
      return [textures,geometries];
    }));
  }
  console.log('after close',counts);
  assert(counts.at(-1).every((n,i)=>n<=counts[0][i]));
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
