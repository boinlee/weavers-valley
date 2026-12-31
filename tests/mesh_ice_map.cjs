const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,move,snap,errors,state})=>{
  const start=await state();
  const button=p.locator('#bGround');
  const layers=()=>p.evaluate(()=>valley.S.photo.trail.scene.children.filter(o=>o.name==='Ground sample coverage').length);
  await p.keyboard.press('m');await p.waitForTimeout(210);
  const marks=await p.locator('#walkMap canvas').evaluate(canvas=>{
    const a=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    let n=0;
    for(let i=0;i<a.length;i+=4)if(a[i]===174 && a[i+1]===53 && a[i+2]===71)n++;
    return n;
  });
  console.log('red landmark pixels',marks);
  await snap('ice-map');assert(marks>12);
  await p.keyboard.press('m');
  await move('w','z',-2.17);
  await move('d','x',1.24);
  const point=await state();
  await p.keyboard.press('i');await p.locator('#bSurveyMap').tap();
  await p.waitForTimeout(240);
  console.log('position',start,point);
  for(const [label,width,height] of [['wide',1180,740],['phone',390,844],['small',320,568],['short',844,390]]){
    await p.setViewportSize({width,height});await p.waitForTimeout(310);
    const note=await p.locator('#walkMap strong').innerText(),here=await p.locator('#groundHere').innerText();
    const size=await button.evaluate(b=>[b.scrollWidth-b.clientWidth,b.scrollHeight-b.clientHeight]);
    console.log('map',label,note,here,size);
    await snap('ice-map-'+label);
    assert(note.includes('붉은 열매') && here.includes('눈과 얼음 높이'));
    assert(size.every(n=>n<=1));assert.equal(await layers(),3);
    await button.tap();assert.equal(await layers(),0);await button.tap();
  }
  await p.keyboard.press('m');assert.equal(await layers(),0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
