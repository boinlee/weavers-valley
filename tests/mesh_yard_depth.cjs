// Compare the rendered yard against the calibrated reference camera, then
// walk behind the two seats. All input is through the actual game controls.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('e0124fb3fdbd','swing',async({p,errors,move,turn,snap,layout})=>{
  const report=await p.evaluate(()=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const land=t.active.info.landscape,shape=land.swing.truss;
    const deck=g.landmarks.find(v=>v.kind==='deck'),s=g.landmarks.find(v=>v.kind==='swing');
    const fences=g.landmarks.filter(v=>v.kind==='fence');
    const bowl=g.landmarks.find(v=>v.kind==='bowl');
    const foot=s.feet[0],k=s.scale,originZ=foot.z+k;
    const survey=land.courtyard;
    if(!g.courtyard||!survey)throw Error('No accepted yard registration');
    const errors=[],distances=[],ground=[];
    const V=THREE.Vector3,cp=Math.cos(shape.pitch),sp=Math.sin(shape.pitch);
    const project=(point,u,v)=>{
      const y=foot.y+k*shape.eye-point.y,z=originZ-point.z;
      const scale=762.364742/(y*sp+z*cp);
      errors.push(Math.abs(268+(y*cp-z*sp)*scale-v));
      if(u!=null)errors.push(Math.abs(480+point.x*scale-u));
    };
    const ray=new THREE.Raycaster();
    const check=(x,z,y)=>{
      const start=new V(x,y+2,z).add(g.surface.getWorldPosition(new V()));
      ray.set(start,new V(0,-1,0));
      const hit=ray.intersectObject(g.surface,false)[0];
      if(!hit)throw Error('Missing walking surface');
      ground.push(Math.abs(2-hit.distance),Math.abs(y-g.at(x,z)));
    };
    const near=(originZ-deck.start)/k,far=(originZ-fences[0].a.z)/k;
    for(const [d,evidence] of [[near,survey.deck],[far,survey.fence]])
      for(const measured of evidence.ratios)distances.push(Math.abs(d/measured-1));
    for(const x of [-1,0,1]){
      check(x,deck.start+.02,deck.y);
      project(new V(x,deck.y,deck.start),null,land.deck.edge);
    }
    check(bowl.x,bowl.z,deck.y);
    for(const f of s.feet)check(f.x,f.z,f.y);
    const [top,,,bottom]=land.panels.rows;
    const across=(x,z,y)=>!!g.collision.blocked(new V(x,y,z+.37),new V(x,y,z-.37));
    let anchors=0,hits=0,postCount=0,gateHits=0;
    const seams=[];
    for(const fence of fences)for(const post of fence.posts){
      postCount++;
      check(post.x,post.z,post.y);
      if(post.seam!=null){anchors++;seams.push(post.seam);}
      project(new V(post.x,post.y,post.z),post.seam,bottom);
      project(new V(post.x,post.y+post.height,post.z),null,top);
      if(across(post.x,post.z,post.y+.82))hits++;
    }
    for(let i=-12;i<=12;i++){
      const x=i/10,z=fences[0].a.z;
      if(across(x,z,g.at(x,z)+.86))gateHits++;
    }
    const room=g.building?.mark;
    let window;
    if(survey.window){
      if(!room?.registered)throw Error('Lost side-plane fit');
      const {x,y,z,inner,half,depth,sill,lintel,opening}=room;
      const wall=x+inner*half,passage=fences.find(f=>f.a.x*inner<0);
      const [,cap,rail,footRow]=land.window.rows;
      const pixels=[],rays=[];
      for(const [i,t] of [opening.front,opening.mid,opening.back].entries()){
        const dz=originZ-z-t;
        const fy=survey.camera.fy,fx=survey.camera.fx;
        for(const [height,row] of [[sill,rail],[lintel,cap],[0,footRow]]){
          const dy=foot.y+k*shape.eye-y-height;
          const u=480+fx*wall/(sp*dy+cp*dz);
          const v=268+fy*(cp*dy-sp*dz)/(sp*dy+cp*dz);
          pixels.push([u-land.window.columns[i],v-row]);
        }
        // The solid jambs must exist at the reprojected coordinates,
        // including the central mullion between the two open panes.
        const r=new THREE.Ray(new V(x,y+(sill+lintel)/2,z+t),new V(inner,0,0));
        rays.push(g.building.mover.bvh.raycastFirst(r,THREE.DoubleSide,0,1.5)?.distance);
      }
      for(const dx of [-half,0,half])for(const dz of [-depth,0,depth])check(x+dx,z+dz,y);
      window={seams,gap:Math.abs(wall-passage.b.x),width:opening.front-opening.back,
        maxU:Math.max(...pixels.map(p=>Math.abs(p[0]))),maxV:Math.max(...pixels.map(p=>Math.abs(p[1]))),rays};
    }
    return {k,window,deck:deck.start,front:foot.z,panel:fences[0].a.z,near,far,
      gapRatio:(foot.z-fences[0].a.z)/(deck.start-foot.z),
      maxPixel:Math.max(...errors),pairError:Math.max(...distances),
      ground:Math.max(...ground),anchors,hits,postCount,gateHits,closed:!!g.gates?.some(a=>!a.side && !a.phase)};
  });
  console.log('shared camera',JSON.stringify(report));
  assert(report.maxPixel<.08 && report.pairError<.025 && report.ground<1e-5);
  if(report.window){
    const {gap,seams,maxU,maxV,rays,width}=report.window;
    // The seam at 160 would leave < 0.53 m to the room, narrower than
    // the capsule even without post thickness. End at the next seam.
    assert.deepEqual(seams,[288,238,783]);assert(gap>1.15 && gap<1.84);
    assert(maxU<6 && maxV<8 && width>.85 && width<1);
    assert(rays.every(d=>d>.99 && d<1.07));
  }else assert(report.anchors>=4);
  // On a supported run, the inferred moving leaves must fill the
  // opening initially. Check the clear path again after approaching.
  assert((report.closed ? report.gateHits>=23 : report.gateHits===0) && report.hits===report.postCount);
  const {feet,x}=layout.swing;
  await p.keyboard.down('Shift');
  await move('w','z',Math.max(...feet.map(f=>f.z))+1.2);
  await move('d','x',Math.max(...feet.map(f=>f.x))+.96);
  await move('w','z',(Math.min(...feet.map(f=>f.z))+report.panel)/2+.17);
  await move('a','x',x+.18);
  await p.keyboard.up('Shift');
  await turn(Math.PI);
  await p.keyboard.press('v');await p.waitForTimeout(470);await snap('behind-seats');
  await p.keyboard.press('v');await p.waitForTimeout(490);await snap('behind-traveler');
  await p.keyboard.press('m');await p.waitForTimeout(320);
  assert.match(await p.locator('#walkMap strong').innerText(),/그네 뒷길/);
  await snap('behind-map');await p.keyboard.press('m');
  await turn(-Math.PI);await snap('fence-close');
  await move('a','x',.14);
  await p.keyboard.down('Shift');
  await move('w','z',-14);await snap('next');
  assert(await p.evaluate(()=>{
    const {S,THREE}=valley,g=S.photo.trail.slots.get(0).cell.terrain;
    const z=g.panelFrame.fenceZ;
    for(let i=-12;i<=12;i++){
      const x=i/10,y=g.at(x,z)+.86;
      if(g.collision.blocked(new THREE.Vector3(x,y,z+.37),new THREE.Vector3(x,y,z-.37)))return false;
    }
    return true;
  }));
  await move('s','z',1.24);await p.keyboard.up('Shift');
  const walk=await p.evaluate(()=>window.run);
  console.log('walk',JSON.stringify(walk));
  assert.deepEqual(errors,[]);
  assert.equal(walk.ids.length,3);assert.equal(walk.ids.at(-1),walk.start);
  assert.equal(walk.hidden+walk.waiting+walk.blocked+walk.lowBlocked+walk.armSkips,0);
},p=>limitFrames(p)).catch(e=>{console.error(e);process.exitCode=1;});
