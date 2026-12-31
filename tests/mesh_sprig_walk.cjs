// Walk a full lap around the filmed sprig, brush it, inspect it while
// compressed, cross to the next landscape and return along the ice.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,state,turn,tilt,move,snap,errors})=>{
  const site=await p.evaluate(()=>{
    const {walker,S,THREE}=valley,t=S.photo.trail,terrain=t.active.terrain;
    const {mesh,mark}=terrain.sprigs[0],attr=mesh.geometry.attributes;
    const rest=attr.position.array.slice(),q=new THREE.Vector3(),prev=[],p=attr.position;
    const m=window.sprigTest={laps:0,near:99,frames:0,samples:0,drift:0,slip:0,
      push:0,tip:0,change:0,below:0,bent:0,minRatio:1,maxRatio:1};
    const red=[];
    for(let j=0;j<p.count;j++)if(attr.color.getX(j)>attr.color.getY(j)*2)red.push(j);
    let last;
    const previous=p.array.slice();
    function tick(){
      if(S.photo?.trail!==t || m.stop)return;
      m.frames++;
      const pos=walker.pos.clone().sub(t.zero),a=Math.atan2(pos.z-mark.z,pos.x-mark.x);
      if(m.lap){
        if(last!=null)m.laps+=Math.atan2(Math.sin(a-last),Math.cos(a-last));
        m.near=Math.min(m.near,Math.hypot(pos.x-mark.x,pos.z-mark.z));last=a;
      }else last=null;
      if(S.third)for(const [i,l] of S.photo.traveler.legs.entries()){
        if(l.lifting){prev[i]=null;continue;}
        const v=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(prev[i])m.slip=Math.max(m.slip,v.distanceTo(prev[i]));
        m.drift=Math.max(m.drift,Math.abs(v.y-t.heightAt(v.x,v.z)));
        prev[i]=v;m.samples++;
      }else prev.length=0;
      let bend=0;
      for(let j=0;j<p.count;j+=3){
        const k=3*j;
        bend=Math.max(bend,Math.abs(rest[k]-p.array[k]),Math.abs(rest[k+2]-p.array[k+2]));
        m.change=Math.max(m.change,Math.hypot(p.array[k]-previous[k],p.array[k+1]-previous[k+1],p.array[k+2]-previous[k+2]));
      }
      previous.set(p.array);
      if(bend>1e-5){
        m.bent++;
        for(const j of red){
          const k=j*3,next=3*(j%3===2?j-2:j+1);
          const l=arr=>Math.hypot(arr[k]-arr[next],arr[k+1]-arr[next+1],arr[k+2]-arr[next+2]);
          if(l(rest)<.0001)continue;
          const ratio=l(p.array)/l(rest);
          m.minRatio=Math.min(m.minRatio,ratio);m.maxRatio=Math.max(m.maxRatio,ratio);
          q.fromBufferAttribute(p,j).add(mesh.position);
          m.below=Math.max(m.below,terrain.at(q.x,q.z)-q.y);
        }
      }
      m.tip=bend;m.push=Math.max(m.push,bend);
      requestAnimationFrame(tick);
    }
    tick();
    return {x:mark.x,z:mark.z};
  });
  const {x,z}=site;
  const look=async name=>{
    const pos=await state(),yaw=Math.atan2(pos.x-x,pos.z-z);
    await turn(yaw);await snap(name);await turn(-yaw);
  };
  await move('w','z',z+1.45);
  await p.keyboard.press('v');await tilt(-.75);await look('plant-front');
  await p.evaluate(()=>sprigTest.lap=true);
  await move('d','x',x+1.23);await move('w','z',z+.06);await look('plant-side');
  await move('w','z',z-1.21);await move('a','x',x+.08);await look('plant-back');
  await move('a','x',x-1.2);await move('s','z',z-.1);await look('plant-west');
  await move('s','z',z+1.22);await move('d','x',x-.09);
  const lap=await p.evaluate(()=>{sprigTest.lap=false;return sprigTest.laps/(Math.PI*2);});
  console.log('lap',lap,await state());
  await tilt(.75);await p.keyboard.press('v');
  await move('w','z',z+.26);await p.waitForTimeout(440);await snap('brush-contact');
  const delta=()=>p.evaluate(()=>sprigTest.tip);
  const touch=await delta();
  await p.keyboard.press('i');await p.locator('#bCompare').tap();await p.locator('[data-area=sprig]').tap();
  await p.locator('[data-split="0"]').tap();await snap('plant-inspect');
  await p.keyboard.press('Escape');await p.keyboard.press('Escape');await p.waitForTimeout(180);
  const resume=await delta();
  await move('w','z',z-1.27);await p.waitForTimeout(840);
  const after=await p.evaluate(()=>{sprigTest.stop=true;return sprigTest;});
  console.log('brush',touch,resume,JSON.stringify(after));
  await p.keyboard.press('v');await tilt(-.75);await look('plant-recovered');
  await tilt(.75);await p.keyboard.press('v');
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-20.81);assert.equal((await state()).index,1);
    await turn(Math.PI);await snap('plant-return');await move('w','z',1.26);await turn(-Math.PI);
  }finally{await p.keyboard.up('Shift');}
  const run=await p.evaluate(()=>window.run);
  console.log('trip',JSON.stringify(run),errors);
  assert(Math.abs(Math.abs(lap)-1)<.04 && after.near>1.);
  assert(after.slip<1e-5 && after.drift<1e-5 && after.samples>25);
  assert(touch>.09 && Math.abs(touch-resume)<.02 && after.tip<.001 && after.bent>10);
  assert(after.minRatio>.98 && after.maxRatio<1.02 && after.below<.003);
  assert.equal(run.blocked+run.waiting+run.hidden+run.skip+run.armSkips+run.lowBlocked,0);
  assert.equal(run.ids.length,3);assert.equal(run.ids[0],run.ids[2]);assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
