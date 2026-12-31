// Use the detected partial window and the inferred room as one physical
// landmark. Walk the interior and exterior by keyboard, including the narrow
// passage between the far wall and the map edge. Do not teleport the player.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('c7b5a7ea79df','shed',async({p,layout,move,turn,tilt,state,snap,errors})=>{
  const {shed:r}=layout;
  const {x,z}=r;
  const measurements=await p.evaluate(()=>{
    const {THREE,S}=valley,t=S.photo.trail,g=t.active.terrain;
    const {mark:r,mover}=g.building;
    const ray=new THREE.Ray(),q=new THREE.Vector3();
    function room(x,y,z,dx,dz){
      ray.origin.set(r.x+x,r.y+y,r.z+z);ray.direction.set(dx,0,dz);
      return mover.bvh.raycastFirst(ray,THREE.DoubleSide,0,3)?.distance??null;
    }
    const fences=g.landmarks.filter(l=>l.kind==='fence');
    let clear=0,top=0,foot=0,count=0,thickness=0;
    for(const f of fences){
      for(const b of f.boards){
        const floor=g.at(b.x,b.z);
        foot=Math.max(foot,b.bottom-floor);count++;
        for(const sign of [-1,1]){
          ray.origin.set(b.x,floor+.82,b.z+sign*.38);
          ray.direction.set(0,0,-sign);
          const hit=g.collision.bvh.raycastFirst(ray,THREE.DoubleSide,0,.85);
          if(!hit)clear++;
          else thickness+=.38-hit.distance;
          if(!g.collision.resolve(q.set(b.x,floor,b.z+sign*.19),{step:.09,height:1.3,radius:.267}))clear++;
        }
        ray.origin.set(b.x,b.top+.5,b.z);ray.direction.set(0,-1,0);
        const hit=g.collision.bvh.raycastFirst(ray,THREE.DoubleSide,0,1);
        top=Math.max(top,Math.abs((hit?.point.y??-30)-b.top));
      }
    }
    const {from,to,center}=g.paths.porch;
    const porch={hits:0,samples:0,grade:0,door:Math.abs(r.x-center(from)),path:Math.abs(g.paths.side(-r.inner,to)-center(to))};
    for(const delta of [-.14,0,.14]){
      let prev;
      for(let i=0;i<=70;i++){
        const z=from+(to-from)*i/70,x=center(z)+delta;
        q.set(x,g.at(x,z),z);
        if(prev)porch.grade=Math.max(porch.grade,Math.abs(q.y-prev.y)/Math.hypot(q.x-prev.x,q.z-prev.z));
        prev=q.clone();porch.samples++;
        if(g.collision.resolve(q,{step:.09,height:1.3,radius:.267}))porch.hits++;
      }
    }
    const {front,mid,back}=r.opening,y=(r.sill+r.lintel)/2;
    const alley=g.paths.alley;
    const soles=[],metrics=window.shoe={gap:0,slide:0,n:0};
    function tick(){
      if(S.photo?.trail!==t)return;
      for(const [i,l] of S.photo.traveler.legs.entries()){
        if(!S.third || l.lifting){soles[i]=null;continue;}
        const q=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
        if(soles[i])metrics.slide=Math.max(metrics.slide,soles[i].distanceTo(q));
        soles[i]=q;metrics.n++;
        metrics.gap=Math.max(metrics.gap,Math.abs(t.heightAt(q.x,q.z)-q.y));
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {porch,alley:alley&&{x:alley.lanes[1].center(r.z),front:alley.lanes[1].to,back:alley.lanes[1].from},
      floor:g.at(r.x,r.z)-r.y,entry:room(0,1,0,0,1),rear:room(0,1,0,0,-1),
      glass:room(0,y,(front+mid)/2,r.inner,0),glass2:room(0,y,(back+mid)/2,r.inner,0),
      sill:room(0,.5,(front+mid)/2,r.inner,0),divider:room(0,y,mid,r.inner,0),
      fence:{count,clear,top,foot,thickness:thickness/count},paths:g.pathReport};
  });
  console.log('geometry',JSON.stringify(measurements),JSON.stringify(r));
  const {floor,entry,rear,glass,sill,divider,fence,paths}=measurements;
  assert(Math.abs(floor)<1e-5 && entry===null && glass===null && measurements.glass2===null);
  assert(rear>.9 && rear<1.1 && divider>.9 && divider<1.1 && sill>.9 && sill<1.1);
  assert(fence.count>24 && fence.clear===0 && fence.foot<.001 && fence.top<.001 && fence.thickness>.07);
  assert.deepEqual(paths.unresolved,[]);
  const {porch}=measurements;
  assert(porch.door+porch.hits+porch.path<1e-4 && porch.grade<.85);
  const {alley}=measurements;
  assert.equal(!!alley,r.registered);
  const to=async(axis,value)=>{
    const delta=value-(await state())[axis];
    if(Math.abs(delta)<.1)return;
    const dir=Math.sign(delta),sprint=Math.abs(delta)>1.5;
    const key=axis==='x'?(dir<0?'a':'d'):(dir<0?'w':'s');
    if(sprint)await p.keyboard.down('Shift');
    try{await move(key,axis,value-dir*(sprint?.146:.085));}
    finally{if(sprint)await p.keyboard.up('Shift');}
  };
  const X=v=>to('x',v),Z=v=>to('z',v);
  const view=async()=>{await p.keyboard.press('v');await p.waitForTimeout(320);};
  // The indoor cutaway excludes the shed from ordinary camera collision
  // checks. At both exterior stops verify the solid roof independently.
  const checkRoof=async where=>{
    const hit=await p.evaluate(()=>{
      const {S,walker,THREE}=valley,t=S.photo.trail,{cell,group}=t.slots.get(t.index);
      const eye=t.localEye.clone().sub(group.position);
      return [.46,1.02,1.28].map(h=>{
        const a=walker.pos.clone().sub(group.position);a.y+=h;
        const b=eye.clone().sub(a),len=b.length();
        const ray=new THREE.Ray(a,b.normalize());
        return cell.terrain.building.mover.bvh.raycastFirst(ray,THREE.DoubleSide,0,len)?.distance??null;
      });
    });
    console.log(where,'obstructions',hit);
    assert.deepEqual(hit,[null,null,null]);
  };
  const bump=async key=>{
    await p.keyboard.down(key);await p.waitForTimeout(640);await p.keyboard.up(key);await p.waitForTimeout(230);
    return state();
  };
  try{
    await p.keyboard.press('i');const note=await p.locator('#surveyNote').innerText();
    assert(note.includes('창틀') && note.includes('창고') && note.includes('뒷면의 버팀대'));
    await snap('clues');await p.keyboard.press('Escape');
    await Z(2.47);await X(-8.83);await Z(z+3.31);await turn(.57);await snap('approach');await turn(-.57);
    await X(x);await snap('facade');await view();await Z(z+.35);
    await p.locator('#bFilm').click();await snap('interior');
    const photo=await p.evaluate(()=>{
      const {film,trail}=valley.S.photo,b=trail.active.terrain.building;
      const m=b.photo.material;
      return [b.mark.photoTime,film.from,film.secs,m.visible,m.map?.image?.width];
    });
    console.log('photo',photo);
    assert(photo[0]>=photo[1]-.006 && photo[0]<photo[1]+photo[2] && photo[3] && photo[4]===512);
    const back=await bump('w');console.log('rear contact',back);
    assert(back.z>z-r.depth+.24 && back.z<z-r.depth+.39);
    await Z(z+(r.opening.mid+r.opening.front)/2);await turn(-Math.PI*.5);await snap('window');
    const front=await bump('w');
    assert(front.x<x+r.half-.24 && front.x>x+r.half-.39);
    await turn(Math.PI*.5);await X(x);await view();await p.locator('#bFilm').click();
    await p.keyboard.press('m');await p.waitForTimeout(320);
    const label=await p.locator('#walkMap strong').innerText({timeout:1300});
    assert(label.includes('창고 안'));await snap('map');await p.keyboard.press('m');
    await turn(-Math.PI*.5);await snap('cutaway');await turn(Math.PI*.5);
    const frontZ=alley?.front??z+2.43;
    await Z(frontZ);const zero=(await state()).lap;
    await X(alley?.x??-8.82);
    if(alley){
      await Z(z+r.opening.mid);await turn(Math.PI*.5);await snap('alley');await checkRoof('window');
      await view();await snap('alley-first');await view();await turn(-Math.PI*.5);
      await p.keyboard.press('m');await p.waitForTimeout(280);
      assert.match(await p.locator('#walkMap strong').innerText(),/창가 샛길/);
      await snap('alley-map');await p.keyboard.press('m');
    }
    await Z(alley?.back??z-2.37);await X(x);
    if(alley){
      await p.keyboard.press('m');await p.waitForTimeout(280);
      assert.match(await p.locator('#walkMap strong').innerText(),/창고 뒷길/);
      await snap('rear-map');await checkRoof('back');await p.keyboard.press('m');
    }
    await turn(Math.PI);await p.waitForTimeout(400);await snap('rear');
    const ankle=await p.evaluate(()=>{
      const {S,walker}=valley,t=S.photo.trail;
      const start=walker.pos.clone();start.y+=.07;
      let margin=Infinity;
      for(let i=1;i<80;i++){
        const q=start.clone().lerp(t.localEye,i/80);
        margin=Math.min(margin,q.y-t.heightAt(q.x,q.z));
      }
      return margin;
    });
    console.log('ankle clearance',ankle);assert(ankle>0);
    await view();await snap('rear-first');await view();await turn(-Math.PI);
    await X(r.registered?-8.87:-12.36);await Z(frontZ);await X(x);
    const lap=(await state()).lap-zero;
    console.log('around',lap);assert(Math.abs(Math.abs(lap)-1)<.025);
    await X(-8.84);await Z(r.registered?-11.27:-10.68);await X(r.registered?-2.55:-5.05);await turn(Math.PI);await snap('fence-back');
    await view();await tilt(-.45);await snap('brace');await tilt(.45);await view();await turn(-Math.PI);
    await X(-8.84);await Z(-19.23);assert.equal((await state()).index,1);await snap('meadow');
    await Z(2.49);await X(7.16);await snap('hill');await X(-.88);assert.equal((await state()).index,0);await snap('home');
  }finally{console.log('walk',JSON.stringify(await p.evaluate(()=>window.run)),errors);}
  const m=await p.evaluate(()=>window.run);
  const shoe=await p.evaluate(()=>window.shoe);console.log('shoe',shoe);
  assert(shoe.n>120 && shoe.slide<1e-4 && shoe.gap<1e-4);
  assert.equal(m.hidden+m.waiting+m.blocked+m.lowBlocked+m.armSkips,0);
  assert(m.ids.length===3 && m.high-m.low>1);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p)).catch(e=>{console.error(e);process.exitCode=1;});
