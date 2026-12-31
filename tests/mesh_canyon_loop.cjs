// Touch-only circuit close to both sides of the south pier. Try to
// walk off the high path, then descend at the far end and turn back.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','outcrop',async({p,state,errors,snap})=>{
  const {walk,turn,pose}=await phone(p,state,snap);
  const c=await p.context().newCDPSession(p);
  const push=async(dir)=>{
    const send=(type,x)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y:556}]});
    await send('touchStart',85);
    try{await send('touchMove',85+dir*56);await p.waitForTimeout(810);}
    finally{await send('touchEnd');}
    await p.waitForTimeout(260);return state();
  };
  await walk(-.46,-11.2,true);await walk(-.46,-20.95,true);
  const {x,z,span,lane}=await p.evaluate(()=>{
    const {S,walker,THREE:T}=valley,t=S.photo.trail,b=t.active.terrain.crossing;
    const x=b.x+t.slots.get(t.index).group.position.x,z=b.z+t.slots.get(t.index).group.position.z;
    const stats=window.sides={lap:0,active:false,shortest:10,outside:0,boot:0,near:0,events:[],jumps:0,frames:0};
    let last,previous;
    function tick(){
      if(S.photo?.trail!==t)return;
      const u=walker.pos.x-x,v=walker.pos.z-z;
      if(stats.active){
        const a=Math.atan2(v-3.74,u);
        if(last!=null)stats.lap+=Math.atan2(Math.sin(a-last),Math.cos(a-last))/(2*Math.PI);
        last=a;
      }
      if(!S.third){
        previous=null;
        requestAnimationFrame(tick);
        return;
      }
      const arm=t.localEye.clone().sub(walker.pos).applyAxisAngle(new T.Vector3(0,1,0),-S.yaw);
      arm.y-=1.02;
      const d=previous?previous.distanceTo(arm):0;
      if(d>.4){
        stats.jumps++;
        if(stats.events.length<20)stats.events.push([u,v,S.yaw,t.elevation,t.cameraEase,arm.length(),d].map(a=>+a.toFixed(3)));
      }
      previous=arm;stats.frames++;
      stats.shortest=Math.min(stats.shortest,arm.length());
      if(arm.length()<1.08)stats.near++;
      if(t.active.terrain.crossing){
        const slot=t.slots.get(t.index),origin=slot.group.position;
        const toe=walker.pos.clone().sub(origin);toe.y+=.1;
        if(t.active.terrain.collision.blocked(toe,t.localEye.clone().sub(origin)))stats.boot++;
      }
      const chest=walker.pos.clone();chest.y+=.94;chest.project(valley.app.camera);
      if(Math.abs(chest.x)>1 || Math.abs(chest.y)>1)stats.outside++;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {x:x-t.zero.x,z:z-t.zero.z,span:b.span,lane:b.lane};
  });
  const inspect=async name=>{
    await pose(name);
    console.log('stats',await p.evaluate(()=>[run.armSkips,run.lowBlocked,run.hidden,sides.outside,sides.shortest]));
  };
  try{
    await walk(x-2.8,z+span+.78);
    await p.evaluate(()=>{sides.active=true;});
    await walk(x-2.56,z+3.74);
    await turn(1.41);await inspect('side');
    const framing=()=>p.evaluate(()=>{
      const {S,walker,app:{camera}}=valley;
      const foot=walker.pos.clone().project(camera);
      const head=walker.pos.clone();head.y+=1.6;head.project(camera);
      return {third:S.third,pitch:-camera.rotation.x,zoom:camera.zoom,field:camera.getEffectiveFOV(),
        foot:foot.y,head:head.y,visible:S.photo.traveler.root.visible};
    });
    const side=await framing();
    console.log('framing',JSON.stringify(side));
    assert(side.third && side.visible && side.pitch<.94 && side.foot>-.92 && side.head<.92);
    assert(side.field>68 && side.field<87);
    await p.locator('#bView').tap();await p.waitForTimeout(410);await snap('eyes');
    const eyes=await framing();
    assert(!eyes.third && !eyes.visible && eyes.zoom===1 && Math.abs(eyes.pitch)<.01);
    await p.locator('#bView').tap();await p.waitForTimeout(610);
    assert(Math.abs((await framing()).field-side.field)<1);
    await snap('restored');
    await turn(-Math.PI);await inspect('face');
    await walk(x-2.64,z+.74);
    await walk(x-.31,z+1.02);
    await turn(Math.PI-1.41);await inspect('inside');
    await turn(Math.PI);await inspect('vault');
    await turn(Math.PI/2);await walk(x+2.66,z-.43);
    await walk(x+2.65,z+3.23);
    await turn(Math.PI);await inspect('other');
    await turn(-Math.PI/2);
    await walk(x+2.74,z+span+.83);
    await walk(x-2.8,z+span+.78,true);
    await p.evaluate(()=>{sides.active=false;});
    await walk(x+.38,z+span+.55);
    await walk(x+.85,z+2.13);
    await inspect('ramp');
    const right=await push(1);
    console.log('rail right',right.x-x,right.y,right.yaw);
    await inspect('right');
    await walk(x+.92,z-.1);
    await turn(-Math.PI/2);await inspect('lip');
    await turn(Math.PI);await inspect('view');
    await turn(-Math.PI/2);
    const left=await push(-1);
    console.log('rail left',left.x-x,left.y,left.yaw);
    await inspect('left');
    assert(right.x-x<lane && right.x-x>.84 && x-left.x<lane && x-left.x>.84 && left.y>2.6);
    await walk(x-.69,z-span-.64,true);
    await walk(-.46,z-span-.65,true);
    await walk(-.46,-39.84,true);
    await turn(Math.PI);await inspect('neighbour');
    assert.equal((await framing()).zoom,1);
    await walk(-.46,-27.75,true);
    await walk(-.46,-18,true);
    await walk(-.46,-8.95,true);
    await walk(-.46,.11,true);await inspect('returned');
  }finally{
    const [a,m]=await p.evaluate(()=>[sides,run]);console.log('result',JSON.stringify(a),JSON.stringify(m),errors);
  }
  const [a,m]=await p.evaluate(()=>[sides,run]);
  assert(Math.abs(Math.abs(a.lap)-1)<.042);
  assert.equal(m.ids.length,5);assert.equal(m.ids.at(-1),m.start);
  assert.equal(m.armSkips+m.waiting+m.blocked+m.lowBlocked+m.hidden+a.outside+a.boot,0);
  assert.deepEqual(errors,[]);
},async p=>{await p.setViewportSize({width:390,height:844});await limitFrames(p,30);})
.catch(e=>{console.error(e);process.exitCode=1;});
