// Walk both directions between the supports and the rear fence. Verify
// the projection of the traveller and what is visible past the hood.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors,layout,state,move,turn,snap})=>{
  const {swing,fence}=layout;
  assert(swing.registered);
  // Exercise the mirrored and translated layout without moving the
  // player or changing any of the live world objects.
  const bounds=await p.evaluate(async()=>{
    const {rearLane,laneOrbit}=await import('./js/yardview.js');
    const t=valley.S.photo.trail,g=t.active.terrain;
    const lane=g.rearLane;
    const frame=g.landmarks.find(m=>m.kind==='swing');
    const wall=g.landmarks.find(m=>m.kind==='fence' && m.a.x>0);
    const sample=(s,w)=>rearLane({panelFrame:g.panelFrame,landmarks:[s,w]});
    const mirrored=sample({...frame,x:-frame.x},{...wall,
      a:{...wall.a,x:-wall.a.x},b:{...wall.b,x:-wall.b.x}});
    const origin={x:58,z:-24};
    const proxy={allSlots:()=>[{cell:{terrain:{rearLane:mirrored}},group:{position:origin}}]};
    const across=laneOrbit(proxy,{x:origin.x-frame.x,z:origin.z+lane.z+lane.width/2});
    return [lane.width,mirrored.sign,across.weight,
      !!sample({...frame,registered:false},wall),
      !!sample(frame,{...wall,b:{...wall.b,z:wall.b.z+1}}),
      !!sample({...frame,feet:frame.feet.map(p=>({z:p.z+3}))},wall),
      !!laneOrbit(proxy,{x:frame.x,z:lane.z})];
  });
  assert(bounds[0]>1.42 && bounds[0]<2.1);
  assert.deepEqual(bounds.slice(1),[-1,1,false,false,false,false]);
  const along=process.env.WALKLINE==='1';
  const edge=fence.a.z;
  const back=Math.min(...swing.feet.map(q=>q.z));
  const row=(back+edge)*.5;
  const outer=Math.max(...swing.feet.map(q=>q.x))+1.08;
  console.log('range',row,outer,swing.x,JSON.stringify(fence.b));
  await p.evaluate(()=>{
    const {S,walker,app,THREE:T}=valley,t=S.photo.trail,c=app.camera;
    const v=new T.Vector3(),vec=new T.Vector3();
    const test=window.alley={frames:0,off:0,crown:0,hoodFrames:0,maxY:0,maxX:0,blockedHead:0,over:0,limit:0,turn:0,trace:[]};
    let prev;
    function tick(){
      if(S.photo?.trail!==t||test.done)return;
      requestAnimationFrame(tick);
      if(!S.third){prev=null;test.first=true;return;}
      test.frames++;
      const q=walker.pos,eye=t.localEye,trav=S.photo.traveler;
      const aim=c.getWorldDirection(vec);
      const angle=Math.asin(-aim.y)*180/Math.PI;
      const [x,y,z]=v.subVectors(q,t.zero).toArray();
      const radius=eye.distanceTo(v.copy(q).setY(q.y+1.02));
      if(test.first){test.resumed=radius;test.first=false;}
      let maxX=0,top=-5,bottom=5;
      for(const part of [trav.hood,...trav.legs.map(l=>l.foot)]){
        const pos=part.geometry.attributes.position;
        for(let i=0;i<pos.count;i+=2){
          v.fromBufferAttribute(pos,i).applyMatrix4(part.matrixWorld).project(c);
          maxX=Math.max(maxX,Math.abs(v.x));top=Math.max(top,v.y);bottom=Math.min(bottom,v.y);
        }
      }
      // Check both the hood and the ankles for screen cropping.
      test.maxX=Math.max(test.maxX,maxX);test.maxY=Math.max(test.maxY,top,-bottom);
      if(Math.max(maxX,top,-bottom)>1)test.off++;
      if(angle>50)test.over++;
      if(radius<.73)test.limit++;
      let masked=0;
      const hood=trav.hood;
      for(const {cell,group} of t.allSlots()){
        if(Math.abs(q.z-group.position.z)>16)continue;
        const a=q.clone().sub(group.position),b=eye.clone().sub(group.position);
        a.y+=1.21;
        if(cell.terrain.collision.blocked(a,b))test.blockedHead++;
        for(let i=0;i<8;i++){
          const theta=i*Math.PI/4;
          a.set(.82*Math.cos(theta),0,.82*Math.sin(theta)).applyMatrix4(hood.matrixWorld).sub(group.position);
          if(cell.terrain.collision.blocked(a,b))masked++;
        }
      }
      if(masked){test.hoodFrames++;test.crown=Math.max(test.crown,masked);}
      const yaw=S.yaw;
      const vfov=c.getEffectiveFOV();
      if(prev)test.turn=Math.max(test.turn,Math.abs(vfov-prev.vfov));
      prev={vfov};
      const target=new T.Vector3(0,1.1,-3).applyAxisAngle(new T.Vector3(0,1,0),yaw).add(q).project(c);
      const data={x,z,yaw,masked,angle,radius,top,bottom,maxX,vfov,path:target.y,offset:t.shoulderMix,free:t.cameraEase,wait:t.pendingYaw||0};
      test.last=Object.fromEntries(Object.entries(data).map(([k,n])=>[k,Number(n.toFixed(3))]));
      test.trace.push(test.last);
    }
    requestAnimationFrame(tick);
  });
  const views={};
  const shot=async(name)=>{
    await p.waitForTimeout(350);
    const info=views[name]=await p.evaluate(()=>alley.last);
    console.log(name,JSON.stringify(info));await snap(name);
  };
  const sprint=async(...args)=>{await p.keyboard.down('Shift');try{await move(...args);}finally{await p.keyboard.up('Shift');}};
  const lean=async(key,name)=>{
    if(along)await p.keyboard.down('Shift');
    await p.keyboard.down(key);
    try{await p.waitForTimeout(690);await shot(name);}
    finally{await p.keyboard.up(key);if(along)await p.keyboard.up('Shift');}
  };
  const phone=async name=>{
    await p.setViewportSize({width:390,height:844});await p.waitForTimeout(550);
    const film=p.locator('#film'),button=p.locator('#bFilm');
    const pin=process.env.PIN==='1';
    assert.equal(await film.isHidden(),!pin || name==='inside-phone');
    await shot(name);
    if(name==='inside-phone' && pin){
      await button.tap();await p.waitForTimeout(450);
      assert(await film.isVisible());
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      await snap('pinned');
    }
    await p.setViewportSize({width:1180,height:740});await p.waitForTimeout(550);
    assert(await film.isVisible());
  };
  try{
    await sprint('w','z',row+.17);
    if(along){
      await turn(-Math.PI/2);
      await sprint('w','x',swing.x-.14);
      await shot('walk-in');
      await turn(Math.PI/2);
    }else await sprint('d','x',swing.x-.14);
    await shot('middle');
    await turn(Math.PI);await shot('behind');
    if(process.env.PHONE==='1')await phone('inside-phone');
    await p.keyboard.press('v');
    await p.waitForFunction(()=>alley.first && !valley.S.photo.traveler.root.visible);
    await snap('first');
    await p.keyboard.press('v');
    await p.waitForFunction(()=>alley.resumed && valley.S.photo.traveler.root.visible);
    const restored=await p.evaluate(()=>alley.resumed);
    assert(Math.abs(restored-views.behind.radius)<.04,'Initial arm '+restored);
    if(process.env.PRESS==='1'){
      await lean('s','inside-against');
      await turn(-Math.PI);await shot('inside-facing');
      await turn(Math.PI);await shot('inside-away');
      await move('w','z',row-.08);
    }
    await turn(-Math.PI/2);await shot('along');
    await turn(Math.PI/2);await shot('return');
    if(along){
      await turn(Math.PI/2);
      await sprint('w','x',outer-.15);
      await shot('walk-out');
      await turn(Math.PI/2);
    }else{
      await turn(-Math.PI);
      await sprint('d','x',outer-.15);
    }
    await turn(Math.PI);await shot('corner');
    await turn(-Math.PI);await sprint('d','x',fence.b.x+.71);
    await sprint('w','z',edge-1.21);await sprint('a','x',swing.x+.16);
    await shot('outside');
    await turn(Math.PI);await shot('rear');
    await turn(-Math.PI);
    if(process.env.PHONE==='1')await phone('portrait');
    if(process.env.PRESS==='1'){
      await lean('s','outside-against');
      await turn(Math.PI);await shot('outside-facing');
      await turn(-Math.PI);await shot('outside-away');
      await move('w','z',edge-1.23);
    }
    if(along){
      await turn(Math.PI/2);
      await sprint('w','x',-.4);
      await turn(Math.PI/2);await sprint('w','z',1.16);
      await turn(-Math.PI);
    }else{
      await sprint('a','x',-.4);await sprint('s','z',1.16);
    }
    await shot('home');
    assert.equal((await state()).index,0);
    assert.deepEqual(errors,[]);
    assert(Math.abs(views.home.vfov-50)<.2 && views.home.radius>3.5);
    for(const [key,v] of Object.entries(views)){
      assert(Math.abs(v.wait)<.01 && !v.masked,key);
      if(key==='home')continue;
      const pressed=key.endsWith('-against')||key.endsWith('-away');
      assert(v.path<1 && v.angle<(pressed?62:47),key+' '+JSON.stringify(v));
    }
  }finally{
    const {data,m}=await p.evaluate(()=>{alley.done=true;return {data:alley,m:run};});
    if(process.env.VIEW_REPORT)require('node:fs').writeFileSync(process.env.VIEW_REPORT,JSON.stringify({views,data,m}));
    console.log('camera',JSON.stringify({...data,trace:undefined,last:undefined}),JSON.stringify(m),errors);
    assert.equal(m.hidden+m.blocked+m.lowBlocked+m.armSkips+m.waiting,0);
    assert.equal(data.off+data.limit+data.blockedHead+data.hoodFrames,0);
    assert(data.turn<8 && data.frames>200);
  }
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
