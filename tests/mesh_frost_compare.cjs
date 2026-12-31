// The split follows a cropped stone to the edge, then returns to 50%.
// Source and mesh guide pixels are computed in different coordinates.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,errors,state,snap})=>{
  const initial=await state(),panel=p.locator('#sceneCompare'),guide=p.locator('#compareStone');
  const measure=()=>panel.evaluate(el=>{
    const frames=[...el.querySelectorAll('canvas')].map(c=>{
      const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let hash=0;
      const rows=new Map();
      for(let i=0;i<data.length;i+=4){
        const r=data[i],g=data[i+1],b=data[i+2];
        hash=Math.imul(hash^((r<<16)|(g<<8)|b),16777619);
        if(r!==255 || g!==221 || b!==98)continue;
        const x=i/4%c.width,y=Math.floor(i/4/c.width);
        const a=rows.get(x)||[0,0];a[0]+=y;a[1]++;rows.set(x,a);
      }
      return {hash,line:[...rows].map(([x,[sum,n]])=>[x/c.width,sum/n/c.height])};
    });
    return {width:el.scrollWidth-el.clientWidth,height:el.scrollHeight-el.clientHeight,frames};
  });
  await p.keyboard.press('i');await snap('frost-note');
  const note=await p.locator('#surveyNote').innerText();
  assert(note.includes('눈밭 돌 3개') && note.includes('뒷면'));
  const range=panel.locator('#compareView input[type=range]');
  for(const [name,width,height] of [['wide',1180,740],['phone',390,844],['small',320,568],['side',844,390]]){
    await p.setViewportSize({width,height});await p.waitForTimeout(200);
    await p.locator('#bCompare').tap();await panel.locator('[data-area=frost]').tap();
    await snap(name+'-split');
    const first=await measure();
    assert.equal(await guide.isVisible(),true);assert(await p.locator('#compareWires').isHidden());
    const split=Number(await range.inputValue());
    assert(split>10 && split<32);
    await guide.tap();await snap(name+'-line');
    const m=await measure(),[a,b]=m.frames.map(o=>o.line);
    const delta=a.map(([u,v])=>Math.min(...b.map(([x,y])=>Math.hypot(x-u,y-v))));
    const mean=delta.reduce((s,x)=>s+x,0)/delta.length;
    console.log(name,JSON.stringify({split,width:m.width,height:m.height,samples:[a.length,b.length],mean}));
    assert(m.width<=1 && m.height<=1 && a.length>100 && b.length>100 && mean<.004);
    await guide.tap();assert.deepEqual((await measure()).frames,first.frames);
    await guide.tap();
    for(const i of [2,3,1]){
      await p.locator('#stoneNext').tap();
      assert.equal(await p.locator('#stoneIndex').innerText(),i+' / 3');
      assert.equal(await guide.getAttribute('aria-pressed'),'true');
      const mark=await measure(),[left,right]=mark.frames.map(o=>o.line);
      const errors=left.map(([u,v])=>Math.min(...right.map(([x,y])=>Math.hypot(x-u,y-v))));
      const mean=errors.reduce((a,b)=>a+b,0)/errors.length;
      console.log('detail',name,i,left.length,right.length,mean,mark.width,mark.height);
      assert(left.length>100 && right.length>100 && mean<.004 && mark.width<=1 && mark.height<=1);
      if(i!==1)await snap(name+'-stone'+i);
    }
    await guide.tap();
    const restored=await measure();
    // A new draw may resample the source. Test exact restoration against
    // the current render, as for the initial one above.
    assert(restored.frames.every(f=>f.line.length===0));
    await guide.tap();await guide.tap();assert.deepEqual((await measure()).frames,restored.frames);
    for(const k of [100,0]){
      await panel.locator('[data-split="'+k+'"]').tap();await snap(name+'-'+k);
    }
    await panel.locator('[data-area=sprig]').tap();assert.equal(await range.inputValue(),'50');
    assert(await guide.isHidden() && await p.locator('#stonePicker').isHidden());await p.keyboard.press('Escape');
  }
  await p.keyboard.press('Escape');
  const end=await state();
  assert(Math.hypot(initial.x-end.x,initial.z-end.z)<1e-5);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
