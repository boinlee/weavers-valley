// From one lake, walk to the second generated area, go through both gaps
// and look back at all three columns. No teleports or camera overrides.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,move,snap,turn,tilt,state,errors})=>{
  const map=async(name,expected)=>{
    await p.keyboard.press('m');await p.waitForTimeout(240);
    const label=await p.locator('#walkMap strong').innerText();
    console.log(name,label);await snap(name);await p.keyboard.press('m');
    assert.match(label,expected);
  };
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.34);
    for(const x of [16,31,49,57.5,77,94,108,115.68])await move('d','x',x);
    const site=await p.evaluate(()=>{
      const t=valley.S.photo.trail,slot=t.slots.get(t.index),g=t.active.terrain;
      const {left,right,back,nose}=g.paths.ice,mark=g.iceColumns[1];
      if(g.iceColumns.some(c=>c.observed)||!t.explore)throw Error('Expected an invented ice pass');
      return {x:slot.group.position.x-t.zero.x,left,right,back,nose,mark};
    });
    console.log('site',site);
    const {x,left,right,back,nose,mark}=site;
    await move('d','x',x+mark.x-.11);
    await tilt(.24);await snap('approach');await tilt(-.24);
    await p.keyboard.press('i');await snap('origin');
    assert.match(await p.locator('#surveyMade').innerText(),/얼음기둥.*영상 바깥/);
    assert.match(await p.locator('#surveyFrames').innerText(),/능선의 굴곡과 명암/);
    await p.keyboard.press('i');
    await move('w','z',nose+.15);
    await p.evaluate(({x,mark})=>{
      const {S,walker}=valley,t=S.photo.trail;
      let last;
      window.ring={angle:0,active:true};
      function tick(){
        if(!ring.active)return;
        const a=Math.atan2(walker.pos.z-t.zero.z-mark.z,walker.pos.x-t.zero.x-x-mark.x);
        if(last!==undefined)ring.angle+=Math.atan2(Math.sin(a-last),Math.cos(a-last));
        last=a;requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    },site);
    await move('a','x',x+left+.12);
    await p.keyboard.press('v');await move('w','z',mark.z+.25);
    await turn(-1.21);await tilt(.34);await snap('left');await tilt(-.34);await turn(1.21);
    await map('between',/얼음기둥 사이길/);
    await move('w','z',back+.12);await move('d','x',x+mark.x-.12);
    await turn(Math.PI);await tilt(.44);await snap('reverse');
    await tilt(-.44);await p.keyboard.press('v');await p.waitForTimeout(620);await snap('rear');
    const rear=await p.evaluate(()=>valley.S.photo.trail.elevation);
    await map('rear-map',/얼음기둥 뒷길/);
    await turn(-Math.PI);
    await move('d','x',x+right-.12);await move('s','z',mark.z-.08);await p.waitForTimeout(300);
    await p.waitForTimeout(500);await snap('right');
    const aisle=await p.evaluate(()=>valley.S.photo.trail.elevation);
    console.log('camera pitch',{rear,aisle});
    assert(rear<.49 && aisle<.49,'Camera rose overhead in an open aisle');
    await move('s','z',nose-.13);
    await move('a','x',x+mark.x+.12);
    const lap=await p.evaluate(()=>{ring.active=false;return ring.angle/(2*Math.PI);});
    console.log('lap',lap,await state());assert(Math.abs(Math.abs(lap)-1)<.04);
    await p.keyboard.down('w');await p.waitForTimeout(1050);await p.keyboard.up('w');
    const stop=await state();await snap('touch');
    console.log('clearance',stop.z-mark.z);
    assert(stop.z>mark.z+.42 && stop.z<mark.z+1.23);
    await move('s','z',2.32);
    for(const u of [108,94,81,64,57.7,42,25,12,.75])await move('a','x',u);
    await snap('home');
  }finally{await p.keyboard.up('Shift');}
  const m=await p.evaluate(()=>window.run);
  console.log(JSON.stringify(m),errors);
  assert.equal(m.ids.length,5);assert.equal(m.ids.at(-1),m.start);
  assert.equal(m.waiting+m.hidden+m.blocked+m.skip,0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
