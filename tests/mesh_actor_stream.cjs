// Cross the saddle under real keyboard input. Keep the native RAF intervals
// here. Screenshots, when requested, come only after the measured climb.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const field=process.env.WORLD==='efe37d174752';
const sign=process.env.WEST?-1:1;
const rate=Number(process.env.BYTES||0);
const root=process.env.WORLD||'db4d96dfd79d';
let client,shaped;
async function throttle(){
  await client.send('Network.emulateNetworkConditions',{offline:false,latency:55,
    downloadThroughput:rate,uploadThroughput:1500000});
}
async function setup(p){
  await limitFrames(p);
  if(process.env.NO_HINT)await p.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:undefined}));
  if(!rate)return;
  client=await p.context().newCDPSession(p);
  await client.send('Network.enable');
  await client.send('Network.setCacheDisabled',{cacheDisabled:true});
  if(process.env.EARLY)p.on('requestfinished',r=>{
    if(!shaped && r.url().endsWith('/'+root+'/anim/walk.glb'))shaped=throttle();
  });
}
play('db4d96dfd79d',field?'tree':'ridge',async({p,move,turn,snap,errors})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  if(process.env.EARLY){assert(shaped);await shaped;}
  if(process.env.CPU && client)await client.send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.CPU)});
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);
    await p.evaluate(([sign,hold])=>{
      const {S,walker}=valley,t=S.photo.trail,home=t.active.id;
      const target=t.stop(t.index,t.column+sign).id;
      const q=window.approach={home,target,previous:t.actors?.seconds,mb:t.actors?.megabits,oldRate:t.actors?.rate,surveys:[],installed:[],requests:[],arrivals:[],frames:[],ground:0,missing:0,
        hidden:0,waiting:0,tasks:[],start:performance.now(),seam:null};
      const x=()=>sign*(walker.pos.x-t.zero.x);
      const elapsed=()=>performance.now()-q.start;
      if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
        new PerformanceObserver(list=>{
          for(const e of list.getEntries())q.tasks.push([e.startTime-q.start,e.duration]);
        }).observe({type:'longtask'});
      }
      // Reproduce a busy renderer with a deterministic mounting delay.
      // Only the destination is held. Movement, network and RAF stay live.
      if(hold){
        const ready=t.ready;
        t.ready=async function(data,fps,signal){
          const terrain=await ready.call(this,data,fps,signal);
          if(this.pending.get(target)?.signal===signal){
            q.finished=x();
            while(x()<hold && !signal.aborted)await new Promise(requestAnimationFrame);
          }
          return terrain;
        };
      }
      const install=t.install;
      t.install=function(data,...args){
        if(data.id===target)q.installed.push({x:x(),at:elapsed()});
        return install.call(this,data,...args);
      };
      const send=window.fetch;
      window.fetch=function(url,...rest){
        const id=String(url).match(/worlds\/([^/]+)\/anim\/walk\.glb/)?.[1];
        if(String(url).endsWith('/'+target+'/world.json'))q.surveys.push({x:x(),at:elapsed()});
        if(id){
          const slots=[...t.allSlots()].filter(s=>s.cell.id===id);
          const d=Math.min(...slots.map(({group:{position:a}})=>Math.hypot(a.x-walker.pos.x,a.z-walker.pos.z)));
          q.requests.push({id,x:x(),mounted:t.cells.has(id),d,at:elapsed(),rate:navigator.connection?.downlink});
        }
        return send.call(this,url,...rest);
      };
      const attach=t.attach;
      t.attach=function(cell,hero,...args){
        const at=elapsed();
        attach.call(this,cell,hero,...args);
        q.arrivals.push({id:cell.id,x:x(),at,ms:elapsed()-at,tracks:hero.clip?.tracks.length});
      };
      let last;
      function tick(now){
        if(q.done||t!==S.photo?.trail)return;
        const pos=walker.pos;
        if(last!==undefined)q.frames.push([now-last,x(),elapsed()]);
        last=now;
        if(!q.seam && t.active.id!==home)q.seam={x:x(),id:t.active.id,ready:!!t.active.hero};
        if(t.slotAt(pos.x,pos.z)?.cell!==t.active)q.missing++;
        q.ground=Math.max(q.ground,Math.abs(pos.y-t.heightAt(pos.x,pos.z)));
        if(t.waiting)q.waiting++;
        if(S.third&&!S.photo.traveler.root.visible)q.hidden++;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    },[sign,Number(process.env.HOLD_GROUND||0)]);
    const key=sign>0?'d':'a';
    if(process.env.CONTINUOUS){
      await p.keyboard.down(key);
      try{
        const pass=x=>p.waitForFunction(([sign,x])=>
          sign*(valley.walker.pos.x-valley.S.photo.trail.zero.x)>x,[sign,x],{timeout:18000});
        if(rate && !shaped){await pass(14);await throttle();}
        await pass(rate?38.1:34.6);
      }finally{await p.keyboard.up(key);}
    }else{
      await move(key,'x',sign*14);
      if(rate && !shaped)await throttle();
      await move(key,'x',sign*(rate?38.1:34.6));
    }
    if(rate || process.env.CONTINUOUS)await p.waitForFunction(()=>approach.arrivals.length>=2,null,{timeout:20000});
    const q=await p.evaluate(()=>{approach.done=true;return approach;});
    const frames=q.frames.filter(f=>f[1]>=19.5);
    const gaps=frames.map(f=>f[0]).sort((a,b)=>a-b);
    const fmt=o=>JSON.stringify(o,(_,v)=>typeof v==='number'?Math.round(v*100)/100:v);
    console.log('approach',fmt({...q,frames:frames.length,peak:frames.sort((a,b)=>b[0]-a[0]).slice(0,4),
      p95:gaps[Math.floor(.95*gaps.length)],long:gaps.filter(ms=>ms>50).length}));
    assert.equal(q.seam?.id,q.target);
    assert(q.ground<1e-5);
    const arrival=q.arrivals.find(a=>a.id===q.target);
    if(rate){
      const net=await p.evaluate(()=>performance.getEntriesByType('resource')
        .filter(e=>e.startTime>=approach.start && e.name.endsWith('/anim/walk.glb'))
        .map(e=>[e.encodedBodySize,e.decodedBodySize,e.duration]));
      console.log('transfer',fmt({rate,net,ms:arrival.at-q.requests.find(a=>a.id===q.target).at,
        x:arrival.x,ready:q.seam.ready}));
      if(!process.env.EARLY)assert(q.requests[0].x>=14);
      assert(net.length===2 && net.every(([size,,ms])=>size>0 && ms>=900*size/rate));
    }
    if(!rate || process.env.REQUIRE_SEAM)assert(q.seam.ready);
    if(process.env.REQUIRE_VIEW)assert(arrival.x<34.25);
    assert.equal(q.hidden+q.missing+q.waiting,0);
    assert.equal(q.requests.length,2);
    assert.equal(q.arrivals.length,2);
    assert.equal(new Set(q.requests.map(r=>r.id)).size,2);
    assert(q.arrivals.every(a=>a.tracks>0));
    if(!process.env.BASELINE){
      // At jogging speed a straight approach may lead the ordinary
      // radius. The diagonal row must still wait for the real distance.
      const {rate:current}=q.requests[0];
      assert.equal(q.surveys.length,1);
      assert.equal(q.installed.length,1);
      assert(q.installed[0].x>4.25);
      assert(arrival.at>=q.installed[0].at);
      assert(q.requests[0].mounted ? q.installed[0].at<=q.requests[0].at :
        q.requests[0].at<=q.installed[0].at);
      if(!q.requests[0].mounted)assert(q.previous>=3 && q.requests[0].x>4.25);
      if(process.env.HOLD_GROUND){
        assert(q.installed[0].x>=Number(process.env.HOLD_GROUND));
        assert(!q.requests[0].mounted && q.requests[1].mounted);
      }
      if(q.previous>=3)assert(q.surveys[0].x>=1.85 && q.surveys[0].x<4.25);
      else assert(q.surveys[0].x>=4.25);
      const budget=current>0?(current===q.oldRate?Infinity:current):5;
      const hint=Math.min(3.7,q.mb/budget+.45);
      const lead=Math.min(5.8,Math.max(2.5,hint,q.previous+.45));
      assert(q.requests[0].x>=29-3.9*lead && q.requests[0].x<20.8);
      assert(q.requests[1].d<=37.501);
      if(process.env.EARLY && q.previous>4)assert(q.requests[0].x<14);
      assert.equal(q.requests[0].id,q.target);
      assert(q.requests[1].x-q.requests[0].x>4);
      if(!rate)assert(arrival.x<q.requests[1].x);
    }
    if(process.env.RETURN){
      await turn(sign*Math.PI/2);await snap('reverse');
      await move('w','x',sign*15.5);await move('w','x',sign*.65);await snap('home');
      assert.equal(await p.evaluate(()=>valley.S.photo.trail.active.id),q.home);
    }
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},setup).catch(e=>{console.error(e);process.exitCode=1;});
