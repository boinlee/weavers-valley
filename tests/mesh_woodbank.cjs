// Enter from a real meadow video. Walk through the opening, circle the
// trees from behind, visit the next tile, and come back over the hill.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','tree',async({p,state,snap,errors})=>{
  const {walk,turn,pose,show}=await phone(p,state,snap);
  await walk(-.46,-10.96,true);await walk(-.46,-21.44,true);
  const site=await p.evaluate(()=>{
    const {walker,S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const {climb,plan}=g.paths.district,b=plan.bank;
    const offset=t.slots.get(t.index).group.position.z-t.zero.z;
    const world=({x,z})=>({x,z:z+offset});
    const [from,exit,bend,peak]=[climb[0],climb.at(-1),climb.at(-3),b.crest].map(world);
    const dir=Math.sign(exit.x-peak.x);
    const tree=b.row.filter(v=>(v.x-peak.x)*dir>0).sort((a,b)=>(a.x-b.x)*dir)[0];
    const rec=window.hill={lap:0,feet:0,slip:0,gap:0,posts:0,steps:0,step:0,ring:false};
    const planted=[];
    let last,prev=walker.pos.clone();
    function tick(){
      if(S.photo?.trail!==t)return;
      const v=walker.pos,q=v.clone().sub(t.zero);
      if(rec.ring){
        const a=Math.atan2(q.z-world(tree).z,q.x-tree.x);
        if(last!=null)rec.lap+=Math.atan2(Math.sin(a-last),Math.cos(a-last))/(2*Math.PI);
        last=a;
      }
      rec.step=Math.max(rec.step,Math.abs(prev.y-v.y));prev.copy(v);rec.steps++;
      for(const [i,l] of S.photo.traveler.legs.entries()){
        if(l.lifting){planted[i]=null;continue;}
        const foot=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        rec.feet++;
        if(planted[i])rec.slip=Math.max(rec.slip,planted[i].distanceTo(foot));
        rec.gap=Math.max(rec.gap,Math.abs(foot.y-t.heightAt(foot.x,foot.z)));planted[i]=foot;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {from,exit,bend,peak,tree:world(tree),x:plan.x,near:plan.z+offset};
  });
  console.log('site',site);
  const {from,exit,bend,peak}=site;
  const go=q=>walk(q.x,q.z);
  try{
    await walk(site.x,-21.43,true);
    await walk(site.x,site.near,true);await pose('approach');
    await go(from);await pose('junction');
    await p.evaluate(()=>hill.ring=true);
    await go(peak);const at=await state();await pose('crest');
    await show('map',/나무 사이 전망대/);
    await p.locator('#where').tap();await p.waitForTimeout(250);
    assert.match(await p.locator('#surveyMade').innerText(),/영상 바깥에 숲 언덕/);
    await snap('evidence');await p.locator('#where').tap();
    await turn(Math.PI);await pose('behind');
    await go(bend);await go(exit);const down=await state();
    console.log('height',at.y,down.y,at.y-down.y);
    await walk(exit.x,from.z);await go(from);
    await p.evaluate(()=>hill.ring=false);
    await turn(-Math.PI);
    await go(peak);await go(bend);await go(exit);
    await walk(exit.x,-39.71,true);await pose('next');
    await turn(Math.PI);
    await go(exit);await go(bend);await go(peak);await pose('reverse');
    await go(from);await walk(site.x,-21.42,true);
    await walk(-.46,-21.42,true);await walk(-.46,-10.9,true);
    await walk(-.46,.19,true);await pose('home');
    assert(at.y-down.y>.48);
  }finally{
    console.log('trip',JSON.stringify(await p.evaluate(()=>[hill,run])),errors);
  }
  const [a,m]=await p.evaluate(()=>[hill,run]);
  assert(Math.abs(Math.abs(a.lap)-1)<.04 && a.feet>500 && a.slip<.003 && a.gap<.003);
  assert.equal(m.ids.length,5);assert.equal(m.ids.at(-1),m.start);
  assert.equal(m.waiting+m.hidden+m.blocked+m.lowBlocked+m.armSkips,0);
  assert.deepEqual(errors,[]);
},async p=>{await p.setViewportSize({width:390,height:844});await limitFrames(p,30);})
.catch(e=>{console.error(e);process.exitCode=1;});
