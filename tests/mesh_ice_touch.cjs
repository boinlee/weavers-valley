// Walk the western pass on a portrait phone using only screen gestures.
// Approach both aisles at an angle, turn inside the slot and look back
// from behind the centre column. Derive the route from the rendered site.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const tracks=require('./mesh_snow_tracks.cjs');
play('db4d96dfd79d','ridge',async({p,snap,state,errors})=>{
  await tracks.observe(p);
  const {walk,turn,pose,show}=await require('./mesh_phone.cjs').phone(p,state,snap);
  await walk(-.5,2.47);
  await walk(-31,2.47,true);
  await walk(-51.4,2.47,true);
  const pass=await p.evaluate(()=>{
    const {S,walker}=valley,t=S.photo.trail,g=t.active.terrain;
    const dx=t.slots.get(t.index).group.position.x-t.zero.x;
    const {left,right,back,nose,crest,climb}=g.paths.ice,mark=g.iceColumns[1];
    const x=mark.x+dx,z=mark.z;
    let last;
    const record=window.iceTour={lap:0,ready:false,active:true,frames:0,steep:0,hidden:0,skips:0,events:[]};
    function tick(){
      if(!record.active)return;
      if(!record.ready){requestAnimationFrame(tick);return;}
      const u=walker.pos.x-t.zero.x-x,v=walker.pos.z-t.zero.z-z;
      const a=Math.atan2(v,u);
      if(last!=null)record.lap+=Math.atan2(Math.sin(a-last),Math.cos(a-last))/(2*Math.PI);
      last=a;record.frames++;
      if(t.elevation>.9)record.steep++;
      const v3=walker.pos.clone();v3.y+=1.02;
      v3.project(valley.app.camera);
      if(Math.abs(v3.x)>1 || Math.abs(v3.y)>1 || v3.z>1)record.hidden++;
      if(run.armSkips>record.skips){
        record.skips=run.armSkips;
        record.events.push([u,v,S.yaw,t.elevation,t.cameraEase,run.armStep].map(f=>+f.toFixed(3)));
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {x,z,back,nose,left:left+dx,right:right+dx,top:crest.x+dx,peak:crest.z,from:climb[0].x+dx,
      north:climb.at(-1).x+dx,northZ:climb.at(-1).z};
  });
  console.log(pass);
  const {x,z,left,right,nose,back}=pass;
  await walk(x,nose+1.29);
  await p.evaluate(()=>{iceTour.ready=true;});
  await turn(-.19);await walk(right+.09,nose);
  await walk(right-.09,z+.14);
  const entry=await pose('diagonal');
  await turn(1.77);await pose('side');
  await turn(-1.58);await pose('straight');
  await walk(right+.13,back+.13);
  await walk(x,back);
  await turn(Math.PI);const rear=await pose('reverse');
  await show('rear-map',/뒷길/);
  const {top,peak,from,north,northZ}=pass;
  await walk(from,back);
  await walk(top,peak);
  const height=(await state()).y;
  await pose('lookout');
  await show('lookout-map',/눈 언덕 전망대/);
  await walk(north,northZ);
  const base=(await state()).y;
  console.log('lookout elevation vs trail',height,base,height-base);
  assert(height-base>.45);
  await walk(north,-15.3);
  await pose('next');
  await walk(north,northZ);
  await walk(top,peak);await walk(from,back);
  await walk(left-.1,back+.08);
  await turn(-.17);await walk(left+.06,z);
  const exit=await pose('exit');
  await walk(left-.05,nose);
  await turn(-Math.PI+.17);await walk(x,nose+1.29);
  const tour=await p.evaluate(()=>{iceTour.active=false;return iceTour;});
  console.log('tour',JSON.stringify(tour));
  await walk(x,2.47);
  await walk(-24,2.47,true);await walk(-.5,2.47,true);
  await snap('returned');
  await tracks.check(p);
  const m=await p.evaluate(()=>run);
  console.log('run',JSON.stringify(m),errors);
  assert(Math.abs(Math.abs(tour.lap)-1)<.025);
  assert.equal(m.ids.length,5);assert.equal(m.ids.at(-1),m.start);
  assert.equal(tour.hidden+m.waiting+m.hidden+m.blocked+m.lowBlocked+m.armSkips,0);
  assert(entry.pitch<.55 && exit.pitch<.55 && rear.pitch<.52);
  assert.deepEqual(errors,[]);
},async p=>{await p.setViewportSize({width:390,height:844});await limitFrames(p,30);})
.catch(e=>{console.error(e);process.exitCode=1;});
