// Supply a world.json from the recomposed desert clone via SURVEY. Every
// position change is real input; runtime reads are only for measurements.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');

play('ef6178930ef9','outcrop',async({p,errors,state,layout,move,turn,tilt,snap})=>{
  const o=layout.outcrop,{x,z,width,depth}=o;
  const left=x-width*.5-1.15,right=x+width*.5+1.25;
  const near=z+depth*.5+1.34,far=z-depth*.5-1.54;
  const metrics=await p.evaluate(()=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const [stone]=g.landmarks.filter(o=>o.kind==='outcrop');
    const data=t.active.info.landscape.outcrops[0];
    const body={radius:.267,height:1.3,step:.09};
    // Each undirected edge of a closed, consistently wound solid occurs
    // twice with opposite directions. Test the actual merged render buffer.
    const mesh=t.slots.get(t.index).group.children.find(m=>m.name==='Rock, fence and trunk surfaces');
    const pos=mesh.geometry.attributes.position,edges=new Map();
    const point=i=>[pos.getX(i),pos.getY(i),pos.getZ(i)].join(',');
    for(let i=pos.count-3*stone.faces;i<pos.count;i+=3){
      for(let j=0;j<3;j++){
        const a=point(i+j),b=point(i+(j+1)%3);
        if(a===b)throw Error('Degenerate edge');
        const key=a<b?a+'|'+b:b+'|'+a;
        const e=edges.get(key)||{n:0,sign:0};e.n++;e.sign+=a<b?1:-1;edges.set(key,e);
      }
    }
    const badEdges=[...edges.values()].filter(e=>e.n!==2 || e.sign!==0).length;
    let front=0,rear=0,contacts=0,free=0,sections=0;
    for(let i=1;i<stone.outline.length-1;i++){
      const {x,z}=stone.outline[i];
      const a=new THREE.Vector3(x,g.at(x,z)+.07,z+.95),b=a.clone();b.z-=1.9;
      const f=g.collision.blocked(a,b),r=g.collision.blocked(b,a);
      if(f?.distance<.96)front++;
      if(r?.distance<.96)rear++;
      if(g.collision.resolve(new THREE.Vector3(x,g.at(x,z),z),body))contacts++;
      for(const side of [-1,1]){
        const d=z+side*.93;
        if(!g.collision.resolve(new THREE.Vector3(x,g.at(x,d),d),body))free++;
      }
      sections++;
    }
    let relief=null;
    if(data.relief){
      let baseError=0,capError=0,buried=Infinity,underside=Infinity,rise=0,sections=0;
      for(let i=0;i<stone.rim.length;i++){
        const a=stone.rim[i],b=stone.heel[i];
        if(a.foot)baseError=Math.max(baseError,Math.abs(g.at(a.x,a.z)-data.relief.base[i]));
        if(a.cap)capError=Math.max(capError,Math.min(...Array.from({length:3*stone.faces},(_,k)=>{
          const j=pos.count-k-1;
          return Math.hypot(pos.getX(j)-a.cap[0],pos.getY(j)-a.cap[1],pos.getZ(j)-a.cap[2]);
        })));
        if(i===0||i===stone.rim.length-1)continue;
        const s=stone.rim[i+1],t=stone.heel[i+1];
        for(let q=0;q<10;q++){
          const mix=(x,y)=>x+(y-x)*q/10;
          const x=mix(a.x,s.x),near=mix(a.z,s.z),far=mix(b.z,t.z);
          for(const z of [near-.024,(near+far)*.5,far+.06]){
            const y=g.at(x,z);
            const bottom=new THREE.Vector3(x,y-1,z),top=new THREE.Vector3(x,y+1,z);
            const low=g.collision.blocked(bottom,top),high=g.collision.blocked(top,bottom);
            if(!low||!high)throw Error('Missing vertical intersection');
            buried=Math.min(buried,1-low.distance);underside=Math.min(underside,1-high.distance);
            sections++;
          }
        }
      }
      for(let x=stone.x-1.5;x<stone.x+1.5;x+=.05){
        for(let z=stone.z-1;z<stone.z+1;z+=.05){
          rise=Math.max(rise,Math.abs(g.at(x,z)-g.at(x+.05,z))/.05,Math.abs(g.at(x,z)-g.at(x,z+.05))/.05);
        }
      }
      relief={baseError,capError,buried,underside,sections,rise};
    }
    const soles=[],metrics=window.shoe={gap:0,slide:0,n:0,inside:0,peak:0,tested:0,hitFrames:0};
    const vertex=new THREE.Vector3(),origin=t.slots.get(t.index).group.position.clone();
    const ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    function tick(){
      if(S.photo?.trail!==t)return;
      let inside=false;
      for(const [i,l] of S.photo.traveler.legs.entries()){
        const pos=l.foot.geometry.attributes.position;
        const ankle=l.foot.getWorldPosition(vertex).sub(origin);
        if(S.third && ankle.x>stone.bounds.min.x-.3 && ankle.x<stone.bounds.max.x+.3 &&
            ankle.z>stone.bounds.min.z-.54 && ankle.z<stone.bounds.max.z+.54){
          for(let j=0;j<pos.count;j++){
            vertex.fromBufferAttribute(pos,j).applyMatrix4(l.foot.matrixWorld).sub(origin);
            if(vertex.x<stone.bounds.min.x-.025 || vertex.x>stone.bounds.max.x+.025)continue;
            ray.origin.copy(vertex);ray.origin.y+=.7;
            const entry=g.collision.bvh.raycastFirst(ray,THREE.DoubleSide,0,1);
            metrics.tested++;
            if(!entry || entry.distance>=.699)continue;
            ray.origin.copy(vertex);
            const exit=g.collision.bvh.raycastFirst(ray,THREE.DoubleSide,0,.8);
            if(!exit)continue;
            metrics.peak=Math.max(metrics.peak,.7-entry.distance);metrics.inside++;inside=true;
          }
        }
        if(!S.third || l.lifting){soles[i]=null;continue;}
        const q=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(soles[i])metrics.slide=Math.max(metrics.slide,soles[i].distanceTo(q));
        soles[i]=q;metrics.n++;
        metrics.gap=Math.max(metrics.gap,Math.abs(t.heightAt(q.x,q.z)-q.y));
      }
      if(inside)metrics.hitFrames++;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {relief,edges:edges.size,badEdges,width:stone.width,depth:stone.depth,tracks:data.tracks,box:data.box,faces:stone.faces,
      sections,front,rear,contacts,free,open:g.pathReport.unresolved};
  });
  console.log('observed outcrop',JSON.stringify(metrics));
  assert.equal(metrics.badEdges,0);
  await p.keyboard.press('i');await snap('outcrop-evidence');
  const note=await p.locator('#surveyNote').innerText();
  assert(note.includes('바위') && note.includes('뒷면') && note.includes('깊이'));
  await p.keyboard.press('Escape');
  const look=async(name,angle)=>{
    await p.keyboard.press('v');await tilt(angle);await snap(name);
    await tilt(-angle);await p.keyboard.press('v');
  };
  try{
    await p.keyboard.down('Shift');
    await move('w','z',near);await move('d','x',x-.13);
    await p.keyboard.up('Shift');
    const begin=await state();
    await look('outcrop-front',-.69);
    await p.keyboard.press('m');await p.waitForTimeout(300);await snap('outcrop-map');
    if(metrics.relief)assert((await p.locator('#walkMap strong').innerText()).includes('바위 앞'));
    await p.keyboard.press('m');
    await move('a','x',left);await move('w','z',z+.08);
    await turn(-Math.PI/2);await look('outcrop-side',-.69);await turn(Math.PI/2);
    await move('w','z',far);await move('d','x',x-.09);
    await turn(Math.PI);assert(Math.abs((await state()).yaw-Math.PI)<.03);
    await look('outcrop-back',-.64);
    if(metrics.relief){
      // Walk directly into the generated reverse face. A low end may be
      // below step height, so aim at the centre and compare the true heel.
      await p.keyboard.down('w');await p.waitForTimeout(960);await p.keyboard.up('w');await p.waitForTimeout(240);
      const hit=await state(),edge=o.heel.reduce((a,b)=>Math.abs(b.x-hit.x)<Math.abs(a.x-hit.x)?b:a);
      console.log('heel',hit.x,hit.z,'wall',edge.z);
      await snap('outcrop-heel');
      await p.keyboard.press('m');await p.waitForTimeout(280);await snap('outcrop-rear-map');
      assert((await p.locator('#walkMap strong').innerText()).includes('바위 뒤'));
      await p.keyboard.press('m');console.log('rear shoe',await p.evaluate(()=>window.shoe));
      assert(hit.z<edge.z+.07 && hit.z>edge.z-.45);
      await move('s','z',far+.16);
    }
    await turn(-Math.PI);
    await move('d','x',right);await move('s','z',near-.08);await move('a','x',x+.06);
    const lap=(await state()).lap-begin.lap;
    console.log('lap',lap);assert(Math.abs(Math.abs(lap)-1)<.045);
    // Start at the middle of the face. On the oblique end the capsule
    // should slide around the tip if the forward key remains held.
    if(!metrics.relief)await move('a','x',x-.47);
    await p.keyboard.down('w');await p.waitForTimeout(910);
    await p.keyboard.up('w');await p.waitForTimeout(280);
    const contact=await state();
    console.log('contact',contact,'target',x,z);
    assert(contact.z>z+.08 && contact.z<z+.86);
    await move('s','z',near-.14);
    if(metrics.relief){
      await move('a','x',x-.47);
      await p.keyboard.down('w');await p.waitForTimeout(910);await p.keyboard.up('w');
      const tip=await state();console.log('tip',tip.x,tip.z);
      assert(tip.x<o.rim[0].x || tip.z>o.rim[0].z);
      await move('s','z',near-.14);
    }
    await p.keyboard.down('Shift');
    await move('d','x',8.75);await snap('outcrop-hill');
    await move('w','z',-21.42);assert.equal((await state()).index,1);
    await turn(Math.PI);await snap('outcrop-pass');await turn(-Math.PI);
    await move('s','z',2.52);await move('a','x',-.7);
    assert.equal((await state()).index,0);
  }finally{
    await p.keyboard.up('Shift');
    console.log(JSON.stringify(await p.evaluate(()=>window.run)),errors);
  }
  const m=await p.evaluate(()=>window.run);
  assert(m.high-m.low>1 && m.ids.length===3 && m.ids[2]===m.start);
  const shoe=await p.evaluate(()=>window.shoe);console.log('sole',JSON.stringify(shoe));
  assert(shoe.n>120 && shoe.gap<.0001 && shoe.slide<.0001);
  if(metrics.relief){
    const r=metrics.relief;
    assert(shoe.tested>3000 && shoe.hitFrames===0);
    assert(r.baseError<.024 && r.capError<.00001 && r.rise<=.512);
    assert(r.buried>0 && r.underside>0);
  }
  assert.equal(m.hidden+m.waiting+m.blocked+m.lowBlocked+m.armSkips,0);assert.deepEqual(errors,[]);
  assert(metrics.front===metrics.sections && metrics.rear===metrics.sections);
  assert(metrics.contacts>=metrics.sections*.75 && metrics.free===metrics.sections*2);
  assert.deepEqual(metrics.open,[]);
},limitFrames).catch(e=>{console.error(e);process.exitCode=1;});
