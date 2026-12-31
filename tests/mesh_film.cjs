// Follow actual video presentation timestamps while walking across a cut.
// timeupdate alone can fire several decoded frames into the next shot.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
const desert=process.env.WORLD==='ef6178930ef9';
play('c7b5a7ea79df',desert?'ridge':'swing',async({p,move,state,snap,turn,errors})=>{
  await p.evaluate(()=>{
    const v=document.querySelector('#film video');
    const report=window.clips={frames:0,outside:0,locations:[],times:[],resets:0};
    // In the llama/dog fixture the picture actually changes at frame 33,
    // a frame earlier than the rounded 1.42 second cut in the manifest.
    let last=-1;
    function frame(now,{mediaTime:t}){
      const {id,film}=valley.S.photo;
      if(film && !v.parentElement.hidden && getComputedStyle(v).visibility==='visible'){
        if(report.locations.at(-1)!==id){report.locations.push(id);last=-1;}
        if(t<last-.15)report.resets++;
        last=t;report.frames++;
        if(t<film.from-.006 || t>=film.from+film.secs-.005 || (id==='ef6178930ef9' && t>=33/24)){
          if(report.times.length<8)report.times.push([id,t,film.from,film.secs]);
          report.outside++;
        }
      }
      v.requestVideoFrameCallback(frame);
    }
    v.requestVideoFrameCallback(frame);
  });
  await p.waitForTimeout(3650);await snap('yard-clip');
  await p.locator('#bFilm').click();await p.waitForTimeout(500);
  assert(await p.locator('#film').isHidden());
  await p.locator('#bFilm').click();
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-14.8);assert.equal((await state()).index,1);
    await p.waitForTimeout(2040);await snap('meadow-clip');
    await turn(Math.PI);await move('w','z',-5.25);
    assert.equal((await state()).index,0);await p.waitForTimeout(1850);await snap('yard-again');
  }finally{await p.keyboard.up('Shift');}
  const report=await p.evaluate(()=>window.clips);
  console.log(JSON.stringify(report),errors);assert.deepEqual(errors,[]);
  if(process.env.BASELINE)return;
  assert.deepEqual(report.locations,desert?['ef6178930ef9','e0124fb3fdbd','ef6178930ef9']:
    ['c7b5a7ea79df','efe37d174752','c7b5a7ea79df']);
  assert(report.frames>100 && report.resets>=2);assert.equal(report.outside,0);
}).catch(e=>{console.error(e);process.exitCode=1;});
