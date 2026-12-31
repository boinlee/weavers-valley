// Enter from the southern arch, take both branches around the pillars,
// look back, retrace two terrain boundaries and arrive at the starting clip.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,state,snap,errors})=>{
  const {walk,turn,show,pose}=await phone(p,state,snap);
  const report=process.env.ESCORT==='1' && await require('./mesh_party_probe.cjs').partyProbe(p,process.env.GUIDE_TRACE);
  const checkHooves=report && process.env.HOOF_TEST && await require('./mesh_hoof_probe.cjs').hooves(p);
  const go=(x,z)=>walk(x,z,true);
  async function route(tag,up,name){
    const info=await p.evaluate(()=>{
      const b=valley.S.photo.trail.bend;
      return {label:document.querySelector('#routeNo').innerText,name:document.querySelector('#rName').innerText,
        distance:b?.distance,step:b?.step,title:document.querySelector('#rNext').title};
    });
    console.log('route',tag,JSON.stringify(info));
    assert.equal(info.name,name);assert.equal(info.step,up?1:-1);
    assert(info.label.includes(Math.ceil(info.distance)+' m') && info.title.includes('지도'));
    const before=await state();await p.locator('#rNext').tap();
    await p.locator('#walkMap').waitFor({state:'visible',timeout:1500});
    await p.waitForTimeout(250);await snap(tag);
    await p.locator('#bMap').tap();
    const after=await state();
    assert.equal(after.index,before.index);assert(Math.hypot(after.x-before.x,after.z-before.z)<.025);
  }
  const sight=async name=>{
    const scene=await p.evaluate(()=>{
      const {S,THREE:T,app:{camera},walker}=valley,t=S.photo.trail,body=S.photo.traveler.root;
      const v=new T.Vector3(),extent=new T.Box3();
      body.traverseVisible(o=>{
        if(!o.isMesh)return;
        const a=o.geometry.attributes.position;
        for(let j=0;j<a.count;j++)extent.expandByPoint(v.fromBufferAttribute(a,j).applyMatrix4(o.matrixWorld).project(camera));
      });
      return {yaw:S.yaw,angle:t.elevation,range:t.localEye.distanceTo(v.copy(walker.pos).setY(walker.pos.y+1.02)),
        zoom:camera.zoom,left:extent.min.x,right:extent.max.x,feet:extent.min.y,head:extent.max.y};
    });
    console.log('sight',name,JSON.stringify(scene));await snap(name);
    assert(scene.feet>-.96 && scene.head<.96 && scene.left>-.96 && scene.right<.96);
    if(['inside','flank','south','reverse','north','again'].includes(name)){
      assert(scene.angle<.55 && scene.range>.85);
    }
    return scene;
  };
  await p.evaluate(()=>{
    const {S,THREE:T,walker}=valley,t=S.photo.trail;
    const m=window.capRun={ids:[],gap:0,slip:0,foot:0,support:0,turns:[0,0,0],jumps:[],body:0,high:-10,low:10};
    const feet=[],q=new T.Vector3();
    let angle,last=0;
    function tick(){
      if(m.done || S.photo?.trail!==t)return;
      const slot=t.slotAt(walker.pos.x,walker.pos.z),g=slot.cell.terrain;
      q.copy(walker.pos).sub(slot.group.position);
      if(m.ids.at(-1)!==slot.cell.id)m.ids.push(slot.cell.id);
      if(g.collision.occupied(q,{radius:.267,height:1.3,step:.09}))m.body++;
      if(m.lap!=null){
        const rock=m.lap===2?g.paths.lookout.rock:g.hoodoos[m.lap];
        const a=Math.atan2(q.z-rock.z,q.x-rock.x);
        if(m.lap===2){
          m.high=Math.max(m.high,q.y);m.low=Math.min(m.low,q.y);
        }
        if(angle!=null)m.turns[m.lap]+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle))/(2*Math.PI);
        angle=a;
      }else angle=null;
      if(run.armSkips>last){last=run.armSkips;m.jumps.push([q.x,q.z,S.yaw,t.elevation,t.cameraEase]);}
      m.support=Math.max(m.support,Math.abs(walker.pos.y-t.heightAt(walker.pos.x,walker.pos.z)));
      if(S.third)for(const [i,l] of S.photo.traveler.legs.entries()){
        if(l.lifting){feet[i]=null;continue;}
        const v=l.foot.localToWorld(new T.Vector3(0,-1,0));
        if(feet[i])m.slip=Math.max(m.slip,v.distanceTo(feet[i]));
        m.gap=Math.max(m.gap,Math.abs(v.y-t.heightAt(v.x,v.z)));feet[i]=v;m.foot++;
      }else feet.length=0;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  await go(-.4,2.43);await go(15,2.44);await go(31.4,2.46);await go(50.9,2.48);await go(57.52,2.47);
  await go(57.48,-10);await go(57.55,-16.5);await go(57.46,-21.49);
  const site=await p.evaluate(()=>{
    const t=valley.S.photo.trail,g=t.active.terrain;
    const a=g.paths.hoodoo;
    if(!a)throw Error('Missing pillars at '+t.active.id);
    const o=t.slots.get(t.index).group.position.clone().sub(t.zero);
    const hill=g.paths.lookout.lines.map(line=>line.map(p=>[p.x+o.x,p.z+o.z]));
    return {id:t.active.id,land:g.hoodoos,hill,entry:a.nose+o.z,back:a.back+o.z,x:a.left+o.x,
      west:a.lines[1][0].x+o.x,east:a.lines[1][1].x+o.x,z:o.z-4.58};
  });
  console.log('pillars',JSON.stringify(site));
  const {x,z,entry,back,west,east}=site;
  await go(x,entry);await pose('front');
  await p.keyboard.press('i');await p.waitForTimeout(200);await snap('survey');
  assert.match(await p.locator('#surveyMade').innerText(),/버섯바위/);
  assert.match(await p.locator('#surveyFrames').innerText(),/세 화면/);
  await p.keyboard.press('i');
  const lap=i=>p.evaluate(i=>capRun.lap=i,i);
  await lap(0);await go(x,z+1.52);await show('mid-map',/버섯바위 사이길/);
  await p.locator('#bView').tap();await go(x,z);
  await turn(Math.PI/2);await pose('neck');await turn(-Math.PI/2);
  await go(x,back);await turn(Math.PI);await pose('rear');
  await show('rear-map',/버섯바위 뒷길/);
  await turn(-Math.PI);await p.locator('#bView').tap();await p.waitForTimeout(450);
  // Leave the road and pass close behind the first cap, instead of
  // relying on the more generous turning space on the painted path.
  await go(x,z-3.14);await pose('cut');await go(west,z-3.14);
  await go(west,back);await go(57.42,entry);await go(x,entry);await lap(null);
  await p.waitForTimeout(150);await lap(1);
  await go(x,z);
  if(report){
    await p.waitForTimeout(1100);
    await p.evaluate(()=>window.partySpin=true);
  }
  await sight('inside');await turn(-Math.PI/2);await sight('flank');
  await turn(-Math.PI/2);await sight('south');await turn(-Math.PI/2);await sight('reverse');
  await turn(-Math.PI/2);await sight('north');await turn(2*Math.PI);
  await sight('again');
  if(report)await p.evaluate(()=>window.partySpin=false);
  if(process.env.RETRACE){
    // Walk straight back toward the animal while still inside the notch.
    await turn(Math.PI);await go(x,entry);await pose('yield');
    await turn(-Math.PI);await go(x+.42,z);await pose('offset');
  }
  await go(x,back);await turn(Math.PI);await pose('farside');await turn(-Math.PI);
  await go(east,back);await turn(Math.PI);await pose('corner');
  await go(66.86,entry);await go(x,entry);await lap(null);
  await p.waitForTimeout(150);await lap(2);
  const [left,right,exit]=site.hill;
  for(const v of left.slice(0,2))await go(...v);
  await route('climbing',true,'버섯바위 전망대');await sight('slope');
  if(process.env.SWITCHBACK){
    await turn(Math.PI/2);await pose('west-wall');
    await go(...left[0]);await go(...left[1]);await turn(-Math.PI/2);
  }
  for(const v of left.slice(2))await go(...v);
  await turn(-Math.PI);await sight('crest');
  await show('lookout',/버섯바위 전망대/);
  if(process.env.SWITCHBACK){
    // Stay on the very same summit and turn to inspect each descent.
    const before=await state();
    async function face(target){
      const delta=target-(await state()).yaw;
      if(Math.abs(Math.sin(delta/2))>.001)await turn(Math.atan2(Math.sin(delta),Math.cos(delta)));
    }
    for(const [key,yaw,label] of [['south',Math.PI,'남쪽'],['east',-Math.PI/2,'동쪽'],['west',Math.PI/2,'서쪽']]){
      await face(yaw);
      await p.locator('#rNext').tap();
      await p.locator('#walkMap').waitFor({state:'visible'});
      await p.waitForTimeout(240);await snap('exit-'+key);
      const nav=await p.evaluate(()=>{
        const b=valley.S.photo.trail.bend;
        return {line:b?.branch,metres:b?.distance,step:b?.step,title:document.querySelector('#rName').innerText,
          arrow:document.querySelector('#routeNo').innerText,map:document.querySelector('#walkMap span').innerText};
      });
      console.log('summit-route',key,JSON.stringify(nav));
      assert(nav.line && nav.step===-1 && nav.metres>2);
      assert.equal(nav.title,key==='south'?'남쪽 고갯길':'버섯바위 입구');
      assert.equal(nav.map,label+' 내리막');
      assert(nav.arrow.includes(nav.map) && nav.arrow.includes(Math.ceil(nav.metres)+' m'));
      await p.locator('#bMap').tap();
    }
    await face(before.yaw);
    const after=await state();
    assert(Math.hypot(before.x-after.x,before.z-after.z)<.02);
  }
  await p.locator('#bView').tap();await p.waitForTimeout(280);await pose('view');
  await p.locator('#bView').tap();await p.waitForTimeout(280);
  for(const v of right.slice(0,-1).reverse()){
    await go(...v);
    if(v===right[1])await route('downhill',false,'버섯바위 입구');
  }
  await go(x,entry);await lap(null);
  await turn(Math.PI);
  for(const v of right){
    await go(...v);
    if(process.env.SWITCHBACK && v===right[1]){
      await turn(-Math.PI/2);await pose('east-wall');
      await go(...right[0]);await go(...right[1]);await turn(Math.PI/2);
    }
  }
  await sight('backhill');
  await go(...exit[1]);await route('south-map',false,'남쪽 고갯길');
  for(const v of exit.slice(2))await go(...v);
  await sight('descent');await go(57.5,-10.2);await go(57.56,2.36);
  await turn(-Math.PI);await pose('arch');
  for(const u of [38,25,12,.16])await go(u,2.44);
  await pose('returned');
  const [m,r]=await p.evaluate(()=>{capRun.done=true;return [capRun,run];});
  if(checkHooves)await checkHooves();
  const party=report && await report();
  console.log('trip',JSON.stringify(m));console.log('camera',JSON.stringify(r),errors);
  if(party){
    assert(party.vertices>0 && party.checks>0 && party.tests>0 && party.hill>50);
    assert(party.stages[0].through>0 && party.stages[1].through>0);
    assert.equal(party.rockHits+party.boulder+party.air+party.buried,0);
    assert(party.peak<3.5 && party.turnDrift<.025);
  }
  assert(m.high-m.low>.7);
  assert(m.turns.every(a=>Math.abs(Math.abs(a)-1)<.033));
  assert.equal(m.ids.length,5);assert.equal(m.ids.at(-1),m.ids[0]);assert.equal(m.ids[2],site.id);
  assert(m.foot>500 && m.slip<.0001 && m.gap<.0001 && m.support<.0001);
  assert.equal(m.body+r.hidden+r.waiting+r.armSkips+r.blocked+r.lowBlocked,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.RIG)for(const name of ['landscape','traveler','hoodoos','terrain']){
    await p.route('**/js/'+name+'.js*',r=>r.fulfill({path:require('node:path').join(process.env.RIG,name+'.js'),contentType:'application/javascript'}));
  }
  await p.setViewportSize(process.env.WIDE?{width:1180,height:740}:{width:390,height:844});
  await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
