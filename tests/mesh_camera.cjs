// Limit only the page's animation clock. All position and view changes still
// come from keyboard and CDP touch input on the real Studio canvas.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors,state,layout,move,turn,snap})=>{
  const {swing,cycle}=layout;
  await p.evaluate(()=>{
    const {S,walker,THREE,app}=valley,t=S.photo.trail;
    const up=new THREE.Vector3(0,1,0);
    let prev;
    const report=window.boomTest={part:'start',parts:{},events:[],hidden:0,blocked:0,offscreen:0,frames:0,
      cut:0,short:0,minArm:8,maxStep:0,maxPitch:0,maxScreen:0,maxSpeed:0,dt:0};
    function tick(now){
      if(S.photo?.trail!==t || report.done)return;
      const {part,parts}=report;
      const here=parts[part]??={n:0,step:0,pitch:0,cut:0,low:0,hidden:0};
      const arm=t.localEye.clone().sub(walker.pos).applyAxisAngle(up,-S.yaw);
      const origin=walker.pos.clone();origin.y+=.99;
      const screen=origin.clone().project(app.camera);
      const q=walker.pos.clone().sub(t.zero);
      const pitch=app.camera.rotation.x;
      if(S.third){
        report.frames++;here.n++;
        if(!S.photo.traveler.root.visible){report.hidden++;here.hidden++;}
        if(Math.abs(screen.x)>1 || Math.abs(screen.y)>1 || screen.z>1)report.offscreen++;
        for(const {cell,group} of t.slots.values()){
          if(Math.abs(origin.z-group.position.z)>17)continue;
          const a=origin.clone().sub(group.position),b=t.localEye.clone().sub(group.position);
          a.y+=.03;
          if(cell.terrain.collision.blocked(a,b))report.blocked++;
          a.y-=.56;
          if(cell.terrain.collision.blocked(a,b))here.low++;
        }
        const length=Math.hypot(arm.x,arm.z);
        if(t.cameraEase<.8)report.short++;
        report.minArm=Math.min(report.minArm,length);
        if(prev && now>prev.now){
          const dt=(now-prev.now)/1000,delta=arm.distanceTo(prev.arm);
          const dp=Math.abs(pitch-prev.pitch),ds=screen.distanceTo(prev.screen);
          report.dt+=dt;report.maxSpeed=Math.max(report.maxSpeed,delta/dt);
          report.maxPitch=Math.max(report.maxPitch,dp);report.maxScreen=Math.max(report.maxScreen,ds);
          report.maxStep=Math.max(report.maxStep,delta);
          here.step=Math.max(here.step,delta);here.pitch=Math.max(here.pitch,dp);
          if(delta>.66 || dp>.18 || ds>.23){
            here.cut++;report.cut++;
            const data=[q.x,q.z,S.yaw,dt,delta,dp,ds,t.cameraEase,t.elevation,t.shoulderMix];
            const event={part,values:data.map(v=>+v.toFixed(3))};
            report.events.push(event);report.events.sort((a,b)=>b.values[4]-a.values[4]);report.events.length=Math.min(5,report.events.length);
          }
        }
        prev={arm,screen,pitch,now};
      }else prev=null;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const part=name=>p.evaluate(name=>window.boomTest.part=name,name);
  const spin=async name=>{
    await part(name);
    await turn(Math.PI);await snap(name+'-reverse');
    await turn(-Math.PI);await snap(name+'-back');
  };
  const aim=async(axis,key,point)=>{
    const sprint=Math.abs((await state())[axis]-point)>1.85;
    if(sprint)await p.keyboard.down('Shift');
    try{await move(key,axis,point+(key==='w'||key==='a'?1:-1)*(sprint?.16:.1));}
    finally{if(sprint)await p.keyboard.up('Shift');}
  };
  let report;
  try{
    const front=Math.max(...swing.feet.map(q=>q.z))+.93;
    const side=Math.max(...swing.feet.map(q=>q.x));
    const back=(Math.min(...swing.feet.map(q=>q.z))+layout.fence.a.z)/2;
    await part('deck');await aim('z','w',front);await aim('x','d',swing.x);
    await spin('beam-front');
    await part('climb');await aim('x','d',side+1.16);await aim('z','w',swing.z);
    await aim('x','a',side+.3);await spin('beam-side');
    await part('alley');await aim('x','d',side+1.04);await aim('z','w',back);
    await aim('x','a',swing.x);await spin('beam-rear');
    await part('exit');await aim('x','a',.77);await aim('z','s',front);
    const lap=(await state()).lap;console.log('lap',lap);assert(Math.abs(lap)>.87);
    await aim('z','w',-8.78);await aim('x','a',cycle.x);await spin('wheel-rear');
    await part('wheel');
    // The registered trike sits further forward. Cross in front of the
    // actual tyres, without walking through the animal on the deck.
    const wheelFront=Math.max(...cycle.wheels.map(w=>w.z+w.r));
    const aisle=cycle.registered ? (wheelFront+front)*.5 : -4.91;
    await aim('x','a',-6.03);await aim('z','s',aisle);
    await aim('x','d',cycle.x);await spin('wheel-front');
    await part('return');await aim('x','d',-.59);
    if(!process.env.SHORT){
      await aim('z','w',-23.82);assert.equal((await state()).index,1);await snap('field');
      await aim('z','s',2.57);await aim('x','d',7.11);await snap('ascent');
      await aim('x','a',-.84);assert.equal((await state()).index,0);
    }
  }finally{
    report=await p.evaluate(()=>{
      const m=window.boomTest;m.done=true;
      const {ids,waiting,lowEvents,armSkips}=window.run;
      return {...m,ids,waiting,lowEvents,armSkips};
    });
    console.log(JSON.stringify(report,(key,value)=>typeof value==='number'?+value.toFixed(4):value),errors);
  }
  assert.deepEqual(errors,[]);
  if(!process.env.BASELINE){
    assert.equal(report.blocked+report.hidden+report.offscreen+report.waiting,0);
    assert(report.maxStep<.4 && report.maxPitch<.14 && report.maxScreen<.17);
    assert.deepEqual(report.lowEvents,[]);
  }
},p=>limitFrames(p,24)).catch(e=>{console.error(e);process.exitCode=1;});
