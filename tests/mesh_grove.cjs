// Inspect the reconstructed stems, walk between them, round the nearest
// one, follow the back lane and return across the elevated neighbour edge.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('efe37d174752','tree',async({p,state,layout,move,turn,tilt,snap,errors})=>{
  const scan=await p.evaluate(async()=>{
    const {S,THREE,walker}=valley,t=S.photo.trail,g=t.active.terrain,{woods}=g.paths;
    const {walkerShape}=await import('./js/pathcheck.js');
    const V=THREE.Vector3,q=new V(),d=new V();
    const survey=S.photo.info.landscape.grove;
    if(!woods)throw Error('No walk through the grove');
    const m={extension:g.woods.filter(o=>o.generated).length,count:0,sides:0,hits:0,roots:0,gap:0,bearing:0,samples:0,bad:0,grade:0,
      turns:0,faces:0,gate:woods.x,back:woods.back,land:0,slip:0,ground:0,air:0,distance:0};
    for(const tree of g.landmarks.filter(o=>o.kind==='tree')){
      const image=survey.find(o=>o.u===tree.u);
      m.count++;m.faces+=tree.faces;
      m.bearing=Math.max(m.bearing,Math.abs(image.bearing-tree.x/(2-tree.z)));
      m.gap=Math.max(m.gap,Math.abs(image.rise-tree.y));
      m.turns+=tree.checks;
      for(const center of tree.spine.slice(1,-1)){
        for(let j=0;j<16;j++){
          const a=j*Math.PI/8;
          d.set(Math.cos(a),0,Math.sin(a));
          const origin=center.clone().addScaledVector(d,-.35);
          const hit=g.collision.bvh.raycastFirst(new THREE.Ray(origin,d),THREE.FrontSide,0,.35);
          if(hit && hit.distance<.338)m.hits++;
          m.sides++;
        }
      }
      for(const s of [-1,1]){
        const z=tree.z+s*(tree.r+.16);
        if(g.collision.resolve(q.set(tree.x,g.at(tree.x,z),z),walkerShape))m.roots++;
      }
    }
    for(const across of [true,false])for(const side of [-1,0,1]){
      let prev;
      for(let j=0;j<=400;j++){
        const u=j/400;
        const x=across?woods.from+u*(woods.to-woods.from):woods.center(woods.back+u*(woods.front-woods.back))+side*.14;
        const z=across?woods.cross(x)+side*.24:woods.back+u*(woods.front-woods.back);
        const y=g.at(x,z);
        if(prev)m.grade=Math.max(m.grade,Math.abs(y-prev.y)/Math.hypot(x-prev.x,z-prev.z));
        prev={x,y,z};
        if(g.collision.resolve(q.set(x,y,z),walkerShape))m.bad++;
        m.samples++;
      }
    }
    const prev=walker.pos.clone(),feet=[];
    const traveler=S.photo.traveler;
    window.forest=m;
    function sample(){
      if(S.photo?.trail!==t)return;
      m.distance+=prev.distanceTo(walker.pos);prev.copy(walker.pos);
      if(S.third){
        let planted=false;
        for(const [i,leg] of traveler.legs.entries()){
          if(leg.lifting){feet[i]=null;continue;}
          planted=true;
          const foot=leg.foot.localToWorld(new V(0,-1,0));
          if(feet[i])m.slip=Math.max(m.slip,feet[i].distanceTo(foot));else m.land++;
          m.ground=Math.max(m.ground,Math.abs(t.heightAt(foot.x,foot.z)-foot.y));feet[i]=foot;
        }
        if(!planted)m.air++;
      }else feet.length=0;
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    return m;
  });
  console.log('scan',JSON.stringify(scan));
  const map=async(name,label)=>{
    await p.keyboard.press('m');await p.waitForTimeout(260);
    if(name==='gap'){
      const elevation=await p.evaluate(()=>valley.S.photo.trail.elevation);
      console.log('gate elevation',elevation);
      assert(elevation<.45);
    }
    const where=await p.locator('#walkMap strong').innerText();
    console.log(name,where);await snap(name);await p.keyboard.press('m');
    assert(where.includes(label));
  };
  await snap('entrance');await p.keyboard.press('i');await snap('source');
  assert.match(await p.locator('#surveyNote').innerText(),/밑동/);await p.keyboard.press('Escape');
  const {gate,back}=scan;
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.31);await move('d','x',gate-.15);
    await move('w','z',-4.72);
    await turn(-.46);await tilt(.12);await snap('trees');await tilt(-.12);await turn(.46);
    const start=await state();
    await move('w','z',-7.59);await map('gap','나무 사이길');
    await move('w','z',back+.13);
    await turn(Math.PI);await snap('rear');await p.keyboard.press('v');
    await p.waitForTimeout(360);await snap('trunks');await p.keyboard.press('v');await turn(-Math.PI);
    await move('a','x',-.37);await move('s','z',-4.98);await move('d','x',gate-.15);
    const lap=(await state()).lap-start.lap;console.log('lap',lap);
    assert(Math.abs(Math.abs(lap)-1)<.04);
    await move('w','z',back+.15);await move('d','x',5.28);
    await map('back-trail','숲 뒷길');
    await move('d','x',8.67);await move('s','z',-7.48);
    await move('d','x',19.59);
    await turn(Math.PI/2);await snap('overlook');await turn(-Math.PI/2);
    await move('w','z',-21.48);assert.equal((await state()).index,1);
    await turn(Math.PI);await snap('homeward');await move('w','z',2.36);
    assert.equal((await state()).index,0);
    await move('d','x',-.59);
    await turn(-Math.PI);await snap('home');
  }finally{
    await p.keyboard.up('Shift');
    console.log(JSON.stringify(await p.evaluate(()=>[window.forest,window.run]),(k,v)=>typeof v==='number'?+v.toFixed(6):v),errors);
  }
  const [m,r]=await p.evaluate(()=>[window.forest,window.run]);
  assert(m.extension>0 && m.count>=3 && m.hits===m.sides && m.roots===2*m.count && m.turns===2*m.count);
  assert(m.bearing<.00001 && m.gap<.055 && m.grade<.85 && !m.bad);
  assert(r.high-r.low>3.6 && m.distance>95 && m.slip<.0001 && m.ground<.0001);
  const generated=new URL(process.env.URL||'http://localhost/').searchParams.get('explore')==='1';
  const next=generated?'efe37d174752@0,1':'c7b5a7ea79df';
  assert.deepEqual(r.ids,['efe37d174752',next,'efe37d174752']);
  assert.equal(m.air+r.blocked+r.lowBlocked+r.hidden+r.skip+r.armSkips+r.waiting,0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,15)).catch(e=>{console.error(e);process.exitCode=1;});
