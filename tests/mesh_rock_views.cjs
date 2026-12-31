// Select different real camera positions without changing the walking
// camera or downloading the source video to inspect a second frame.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
let requests=0;
play('ef6178930ef9','outcrop',async({p,snap,state,errors})=>{
  const start=await state();
  const panel=p.locator('#sceneCompare'),next=p.locator('#stoneNext');
  const number=p.locator('#stoneIndex'),clues=p.locator('#compareStone');
  const split=p.locator('#compareSplit');
  const open=async()=>{
    await p.locator('#bCompare').tap();
    await split.waitFor({timeout:3200});
  };
  const close=async()=>{await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});};
  const measure=()=>p.evaluate(()=>{
    const box=document.querySelector('#sceneCompare');
    const shape=Array.from(box.querySelectorAll('canvas'),canvas=>{
      const {width:w,height:h}=canvas;
      const pixels=canvas.getContext('2d').getImageData(0,0,w,h).data;
      let sum=0,bed=0;
      const line=[new Map(),new Map()];
      for(let i=0;i<pixels.length;i+=4){
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
        sum+=r+2*g+3*b;
        if(r===255 && g===144 && b===135)bed++;
        if(r===105 && g===220 && b===255){
          const x=i/4%w,y=Math.floor(i/4/w),side=line[+(x>w/2)];
          if(!side.has(y))side.set(y,[]);
          side.get(y).push(x);
        }
      }
      return {sum,bed,ends:line.map(rows=>Array.from(rows,([y,xs])=>[y,xs.reduce((a,b)=>a+b,0)/xs.length]))};
    });
    const [a,b]=shape;
    const gaps=Array.from({length:2},(_,s)=>{
      const src=new Map(b.ends[s]),error=[];
      for(const [y,x] of a.ends[s])if(src.has(y))error.push(Math.abs(src.get(y)-x));
      return [error.length,error.reduce((u,v)=>u+v,0)/error.length,Math.max(...error)];
    });
    return {gaps,bed:shape.map(o=>o.bed),hash:shape.map(o=>o.sum),over:[box.scrollWidth-box.clientWidth,box.scrollHeight-box.clientHeight]};
  });
  assert.equal(requests,0);
  await p.keyboard.press('i');await open();
  await next.waitFor({timeout:4800});
  assert.equal(requests,1);
  const poses=await p.evaluate(()=>valley.S.photo.info.landscape.frames.slice().sort((a,b)=>a-b));
  const reports=[];
  for(const [label,width,height] of [['wide',1180,740],['small',320,568],['land',844,390]]){
    await p.setViewportSize({width,height});
    await p.waitForTimeout(125);
    await clues.tap();
    const series=[];
    for(const [i,id] of poses.entries()){
      assert.equal(await number.innerText(),'시점 '+(i+1)+' / 3');
      assert.equal(await clues.getAttribute('aria-pressed'),'true');
      assert((await p.locator('#compareMessage').innerText()).startsWith(id+'번'));
      assert.equal(await split.inputValue(),'50');
      const shot=await measure();
      console.log(label,id,JSON.stringify(shot));
      series.push(shot);
      await snap(label+'-'+id);
      await next.tap();
    }
    assert.deepEqual((await measure()).hash,series[0].hash);
    for(let i=0;i<2;i++)assert.equal(new Set(series.map(s=>s.hash[i])).size,3);
    reports.push(...series);
    await clues.tap();
  }
  await p.locator('#compareChoices [data-split="100"]').tap();
  await p.locator('#stonePrev').tap();assert.equal(await split.inputValue(),'100');
  await snap('image');
  await p.locator('#compareChoices [data-split="0"]').tap();await snap('mesh');
  await next.tap();assert.equal(await split.inputValue(),'0');
  await close();
  // A stale response must leave the primary image and the walk intact.
  await p.route('**/rock-views.json',async route=>{
    const json=await (await route.fetch()).json();json.frames.reverse();
    await route.fulfill({json});
  });
  await open();await p.waitForTimeout(480);
  assert(await next.isHidden());await clues.tap();assert(await clues.isVisible());await close();
  const finish=await state();
  assert(Math.hypot(start.x-finish.x,start.z-finish.z,start.yaw-finish.yaw)<1e-5);
  assert.deepEqual(errors,[]);
  for(const r of reports){
    if(process.env.ROCK_BED)assert(r.bed.every(n=>n>48));
    assert(r.over.every(x=>x<=1));
    for(const [n,mean,max] of r.gaps)assert(n>24 && mean<6 && max<11);
  }
},async p=>p.on('request',r=>{if(r.url().endsWith('/rock-views.json'))requests++;}))
.catch(e=>{console.error(e);process.exitCode=1;});
