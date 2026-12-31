// Drive a real Studio walk with keys and touch input, measuring camera motion per frame.
const {chromium}=require('playwright');
const path=require('node:path');

async function play(defaultWorld,kind,visit,prepare,escort){
  if(!escort && process.env.ESCORT==='1')escort=require('./mesh_escort.cjs');
  const browser=await chromium.launch({headless:!process.env.HEADED,channel:'chromium',args:process.env.DISPLAY?
    ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const size={width:1180,height:740};
    const p=await browser.newPage({viewport:size,hasTouch:true,
      ...(process.env.RECORD?{recordVideo:{dir:process.env.RECORD,size}}:{})});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,240));});
    const world=process.env.WORLD||defaultWorld;
    if(process.env.SURVEY){
      // Replay a revised survey without changing any saved world on disk.
      const info=JSON.parse(require('node:fs').readFileSync(process.env.SURVEY,'utf8'));
      await p.route('**/api/worlds/'+world+'/world.json*',route=>route.fulfill({json:info}));
    }
    if(prepare)await prepare(p);
    await p.goto((process.env.URL||'http://localhost:8093/')+'#local-'+world);
    await p.waitForFunction(()=>window.valley?.S.photo?.trail?.slots?.size===3 && valley.S.photo.hero);
    await p.waitForTimeout(380);
    const cdp=await p.context().newCDPSession(p);
    const snap=async name=>{
      if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,name+'.jpg'),quality:91});
    };
    const state=()=>p.evaluate(()=>{
      const {S,walker}=valley,t=S.photo.trail,pos=walker.pos.clone().sub(t.zero);
      return {x:pos.x,y:pos.y,z:pos.z,yaw:S.yaw,lap:window.run.turn/(2*Math.PI),
        distance:t.cameraEase,hidden:window.run.hidden,index:t.index};
    });
    const layout=await p.evaluate(kind=>{
      const {S,walker}=valley,t=S.photo.trail;
      const swing=t.active.terrain.landmarks.find(o=>o.kind==='swing');
      const fence=t.active.terrain.landmarks.find(o=>o.kind==='fence'&&o.a.x>0);
      const trees=t.active.terrain.landmarks.filter(o=>o.kind==='tree');
      const cycle=t.active.terrain.landmarks.find(o=>o.kind==='tricycle');
      const shed=t.active.terrain.building?.mark;
      const outcrop=t.active.terrain.landmarks.find(o=>o.kind==='outcrop');
      const arch=t.active.terrain.landmarks.find(o=>o.kind==='arch');
      const focus=kind==='pass'?t.active.terrain.landmarks.find(o=>o.kind==='ridgeStone' && o.sign===1):
        kind==='arch'?arch?.feet.find(p=>Math.abs(p.x)<Math.abs(arch.x)):kind==='ridge'?{observed:!!t.slots.get(0).ridge,x:0,z:2}:
        kind==='wire'?(t.active.info.landscape.rail.method==='tracked'?fence?.posts[0]:fence?.posts.find(p=>p.radius>.09)):kind==='outcrop'?outcrop:kind==='shed'?shed:kind==='tree'?trees[0]:kind==='tricycle'?cycle:swing;
      if(!(kind==='arch' || kind==='pass'?focus:kind==='wire'?focus?.tracked:focus?.observed) || (kind==='swing' && !fence))throw Error('Missing fitted '+kind);
      const up=new valley.THREE.Vector3(0,1,0);
      let prev,angle,third=S.third,heading=S.yaw,first;
      const m=window.run={events:[],lowEvents:[],lowBlocked:0,turn:0,frames:0,skip:0,hidden:0,waiting:0,blocked:0,min:1,jump:0,
        armStep:0,armSkips:0,elapsed:0,
        start:S.photo.id,ids:[S.photo.id],high:-10,low:10};
      function tick(now){
        if(S.photo?.trail!==t)return;
        first??=now;
        m.elapsed=(now-first)/1000;
        m.frames++;
        const q=walker.pos.clone().sub(t.zero),a=Math.atan2(q.z-focus.z,q.x-focus.x);
        if(angle!==undefined)m.turn+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle));
        angle=a;
        m.high=Math.max(m.high,q.y);m.low=Math.min(m.low,q.y);
        if(m.ids.at(-1)!==S.photo.id)m.ids.push(S.photo.id);
        if(t.waiting||!document.querySelector('#wait').hidden)m.waiting++;
        if(S.third){
          if(!S.photo.traveler.root.visible)m.hidden++;
          m.min=Math.min(m.min,t.cameraEase??1);
          const offset=t.localEye.clone().sub(walker.pos);
          // Compare in the player's heading frame so a finger swipe by
          // itself doesn't count as a sudden camera correction.
          if(prev && third){
            const step=offset.clone().applyAxisAngle(up,heading-S.yaw).distanceTo(prev);
            if(step>m.armStep){
              m.armStep=step;
              m.armAt=[q.x,q.z,heading,S.yaw,t.elevation,t.cameraEase,prev.y,offset.y].map(n=>+n.toFixed(3));
            }
            if(step>.4)m.armSkips++;
          }
          if(prev && third && Math.abs(heading-S.yaw)<.001){
            const delta=offset.distanceTo(prev);
            if(delta>m.jump){m.jump=delta;m.where=q.toArray();m.change=[prev.toArray(),offset.toArray()];}
            if(delta>.4){
              m.skip++;
              if(m.events.length<24)m.events.push([q.x,q.z,S.yaw,delta,t.cameraEase,t.rise,t.shoulderMix].map(n=>Number(n.toFixed(2))));
            }
          }
          prev=offset;
          const origin=walker.pos.clone();origin.y+=1.02;
          for(const {cell,group} of t.allSlots()){
            if(Math.abs(origin.z-group.position.z)>17)continue;
            const a=origin.clone().sub(group.position),b=t.localEye.clone().sub(group.position);
            if(cell.terrain.collision.blocked(a,b))m.blocked++;
            a.y-=.56;
            const hit=cell.terrain.collision.blocked(a,b);
            if(hit){
              m.lowBlocked++;
              if(m.lowEvents.length<6)m.lowEvents.push([q.x,q.z,S.yaw,t.elevation,hit.distance].map(n=>+n.toFixed(3)));
            }
          }
        }
        third=S.third;heading=S.yaw;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
      return {arch,swing,fence,trees,cycle,shed,outcrop,prop:t.active.info.landscape.roundProp};
    },kind);
    const move=async(key,axis,target)=>{
      const dir=Math.sign(target-(await state())[axis]);
      if(!dir)return;
      await p.keyboard.down(key);
      try{await p.waitForFunction(([axis,target,dir])=>{
        const {walker,S}=valley;
        return (walker.pos[axis]-S.photo.trail.zero[axis]-target)*dir>=0;
      },[axis,target,dir],{timeout:9000});}
      catch(e){console.log('stuck',key,axis,target,await state());throw e;}
      finally{await p.keyboard.up(key);}
      await p.waitForTimeout(245);
    };
    const turn=async angle=>{
      const n=Math.ceil(Math.abs(angle)/1.55);
      for(let j=0;j<n;j++){
        const x=angle>0?1000:610;
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:390}]});
        for(let i=1;i<=12;i++){
          await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-angle*i/(.0045*n*12),y:390}]});
        }
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }
      await p.waitForTimeout(420);
    };
    const tilt=async angle=>{
      const x=918,y=380;
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let i=1;i<=8;i++)
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-angle*i/(.0045*8)}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await p.waitForTimeout(350);
    };
    if(escort)await escort.watchEscort(p);
    const clearance=escort && process.env.HEAD_CLEARANCE && require('./mesh_clearance.cjs');
    if(clearance)await clearance.watchClearance(p);
    const ankles=escort && process.env.ANKLES && await require('./mesh_ankle_probe.cjs').ankleProbe(p);
    await visit({p,errors,state,layout,move,turn,tilt,snap});
    if(ankles)await ankles();
    if(clearance)await clearance.checkClearance(p,kind);
    if(escort)await escort.checkEscort(p);
    await p.close();
  }finally{await browser.close();}
}
async function limitFrames(p,defaultRate=0){
  const fps=Number(process.env.FPS??defaultRate);
  if(!fps)return;
  await p.addInitScript(rate=>{
    const native=window.requestAnimationFrame.bind(window);
    let last=0,id=0,queue=new Map();
    function tick(t){
      if(t-last>=1000/rate-.5){
        last=t;
        const work=queue;queue=new Map();
        for(const cb of work.values())cb(t);
      }
      native(tick);
    }
    window.requestAnimationFrame=cb=>{queue.set(++id,cb);return id;};
    window.cancelAnimationFrame=k=>queue.delete(k);
    native(tick);
  },fps);
}
module.exports={play,limitFrames};
