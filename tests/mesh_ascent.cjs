// Walk both sides of an arch, then take the upper trail into another
// landscape and back. All movement uses real key and touchscreen events.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('ef6178930ef9','arch',async({p,state,move,layout,turn,tilt,snap,errors})=>{
  const arch=layout.arch,sign=Math.sign(arch.x),toward=sign>0?'d':'a',away=sign>0?'a':'d';
  const photo=name=>snap((arch.snow?'lake-':'sand-')+name);
  await p.evaluate(()=>{
    const {S,walker,THREE}=valley,t=S.photo.trail,r=S.photo.traveler;
    const m=window.ascent={samples:0,slip:0,sink:0,gap:0,ground:0,dist:0,air:0};
    const prev=walker.pos.clone(),soles=[],v=new THREE.Vector3();
    function measure(){
      if(S.photo?.trail!==t)return;
      m.dist+=walker.pos.distanceTo(prev);prev.copy(walker.pos);
      m.ground=Math.max(m.ground,Math.abs(t.heightAt(prev.x,prev.z)-prev.y));
      let down=false;
      for(const [i,l] of r.legs.entries()){
        if(!S.third||l.lifting){soles[i]=null;continue;}
        const q=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(soles[i] && soles[i].distanceTo(q)>m.slip){
          m.slip=soles[i].distanceTo(q);
          if(m.slip>.001)m.worst=[window.run.frames,i,r.phase,r.walking,r.root.scale.x,prev.toArray(),soles[i].toArray(),q.toArray()];
        }
        soles[i]=q;
        m.gap=Math.max(m.gap,Math.abs(t.heightAt(q.x,q.z)-q.y));
        const pos=l.foot.geometry.attributes.position;
        for(let j=0;j<pos.count;j++){
          if(l.rest.getY(j)>-.45)continue;
          v.fromBufferAttribute(pos,j).applyMatrix4(l.foot.matrixWorld);
          m.sink=Math.max(m.sink,t.heightAt(v.x,v.z)-v.y);
        }
        m.samples++;down=true;
      }
      if(S.third&&!down)m.air++;
      requestAnimationFrame(measure);
    }
    requestAnimationFrame(measure);
  });
  const yaw=-sign*Math.PI/2;
  await p.keyboard.down('Shift');
  let lap,label;
  try{
    await move('s','z',2.38);
    await move(toward,'x',sign*8.52);
    await turn(yaw);await photo('uphill');
    await move('w','x',sign*19.61);
    await turn(-yaw);
    await tilt(.17);await photo('front');await tilt(-.17);
    await p.keyboard.press('m');await p.waitForTimeout(240);await photo('map');
    label=await p.locator('#walkMap strong').textContent();
    assert(label.includes('능선길'));
    const arrow=await p.locator('#walkMap canvas').evaluate(c=>{
      const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let n=0,x=0;
      for(let i=0;i<a.length;i+=4)if(a[i]===255&&a[i+1]===183&&a[i+2]===43){x+=(i/4)%c.width;n++;}
      return {n,x:x/n-c.width/2};
    });
    assert(arrow.n>25 && Math.abs(arrow.x-sign*112)<2);
    await p.keyboard.press('m');
    const before=await state();
    await move('w','z',-2.15);
    await p.keyboard.press('m');await p.waitForTimeout(180);
    assert.match(await p.locator('#walkMap strong').textContent(),/아치/);
    await p.keyboard.press('m');
    await p.keyboard.press('v');await tilt(.9);await photo('underside');await tilt(-.9);await p.keyboard.press('v');
    await move('w','z',-5.8);
    await turn(Math.PI);await tilt(.19);await photo('back');await tilt(-.19);await turn(-Math.PI);
    await move(away,'x',sign*15.14);await move('s','z',2.38);await move(toward,'x',sign*19.61);
    lap=(await state()).lap-before.lap;
    console.log('loop',lap,await state());
    await move('w','z',-12.6);await photo('seam');
    await move('w','z',-21.35);
    assert.equal((await state()).index,1);
    await turn(Math.PI);await photo('return');
    await move('w','z',2.36);
    await turn(-yaw);await photo('lookout');await turn(-Math.PI+yaw);
    await move(away,'x',-.75);
    assert.equal((await state()).index,0);
  }finally{await p.keyboard.up('Shift');}
  const [m,s]=await p.evaluate(()=>[window.run,window.ascent]);
  console.log(JSON.stringify({m,s,label,errors},(k,v)=>typeof v==='number'?+v.toFixed(6):v));
  assert.deepEqual(errors,[]);
  assert(Math.abs(Math.abs(lap)-1)<.04 && m.high-m.low>3.75 && s.dist>90);
  assert.equal(m.waiting+m.hidden+m.blocked+m.lowBlocked+m.skip+m.armSkips+s.air,0);
  assert(s.ground<1e-5 && s.sink<1e-4 && s.gap<1e-4 && s.slip<1e-4);
  assert(m.ids.length===3 && m.ids.at(-1)===m.start);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
