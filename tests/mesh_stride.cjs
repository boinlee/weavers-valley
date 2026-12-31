// Time the first climb without pausing for screenshots. Keep Chromium's native
// RAF timestamps so a long task is not hidden by the simulation time limit.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const sign=process.env.WEST?-1:1;
const field=process.env.WORLD==='efe37d174752';
play('db4d96dfd79d',field?'tree':'ridge',async({p,move,errors})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  await p.keyboard.down('Shift');
  await move('s','z',2.36);
  await p.evaluate(([sign,gpu])=>{
    const {walker,S}=valley,t=S.photo.trail;
    const q=window.stride={start:performance.now(),frames:[],tasks:[],ready:[],draw:[],ground:0,missing:0,
      initial:t.cells.size,expected:t.explore?3:2,extra:0,build:[],mount:[]};
    if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
      new PerformanceObserver(list=>{
        for(const e of list.getEntries())q.tasks.push([e.startTime-q.start,e.duration]);
      }).observe({type:'longtask'});
    }
    for(const [o,k,out] of [[t,'install',q.mount],[t,'draw',q.draw]]){
      const orig=o[k];
      o[k]=function(...args){
        const a=performance.now(),r=orig.apply(this,args),dt=performance.now()-a;
        out.push([a-q.start,dt]);return r;
      };
    }
    const gl=t.renderer.getContext(),ext=gpu && gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if(ext){
      const pending=[],draw=t.draw;
      q.gpu=[];
      t.draw=function(...args){
        if(q.done)return draw.apply(this,args);
        if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
          for(const timer of pending)gl.deleteQuery(timer);
          pending.length=0;
        }
        while(pending.length && gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
          const timer=pending.shift();
          q.gpu.push(gl.getQueryParameter(timer,gl.QUERY_RESULT)/1e6);
          gl.deleteQuery(timer);
        }
        const timer=gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT,timer);
        try{return draw.apply(this,args);}
        finally{gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push(timer);}
      };
    }
    if(t.preparation){
      const run=t.preparation.run;
      t.preparation.run=function(steps,signal){
        const next=steps.next;
        const report={ms:0,peak:0,phase:'',count:0,sums:{}};
        q.build.push(report);
        let phase='layout';
        steps.next=function(){
          const a=performance.now(),r=next.call(this),dt=performance.now()-a;
          report.ms+=dt;report.count++;
          if(dt>report.peak){report.peak=dt;report.phase=phase;}
          report.sums[phase]=(report.sums[phase]||0)+dt;
          if(!r.done)phase=r.value;
          return r;
        };
        return run.call(this,steps,signal);
      };
    }
    const old=walker.pos.clone();
    let stamp=0,slots=3;
    function tick(time){
      if(q.done||S.photo?.trail!==t)return;
      const v=walker.pos,x=sign*(v.x-t.zero.x),n=[...t.allSlots()].length;
      if(n!==slots){q.ready.push([x,n,performance.now()-q.start]);slots=n;}
      if(!t.slotAt(v.x,v.z))q.missing++;
      q.ground=Math.max(q.ground,Math.abs(v.y-t.heightAt(v.x,v.z)));
      if(stamp)q.frames.push([time-q.start,time-stamp,v.distanceTo(old),x]);
      stamp=time;old.copy(v);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  },[sign,!!process.env.GPU]);
  try{
    await move(sign>0?'d':'a','x',sign*18.7);
    const q=await p.evaluate(()=>{
      const t=valley.S.photo.trail;
      stride.done=true;
      stride.extra=t.cells.size-stride.initial;
      return stride;
    });
    const max=(a,i=1)=>Math.max(0,...a.map(f=>f[i]));
    const fmt=o=>JSON.stringify(o,(_,v)=>typeof v==='number'?Math.round(1000*v)/1000:v);
    const f=q.frames.filter(row=>row[3]>2.8);
    const peak=[...f].sort((a,b)=>b[1]-a[1]).slice(0,5);
    console.log('climb',fmt({frames:f.length,maxGap:max(f),step:max(f,2),tasks:q.tasks,peak,
      draw:max(q.draw),gpu:q.gpu?.length?[q.gpu.length,Math.max(...q.gpu)]:null,mount:q.mount,ready:q.ready,ground:q.ground,missing:q.missing,build:q.build}));
    if(!process.env.BEFORE)assert.equal(q.build.length,q.expected);
    assert.equal(q.missing,0);assert(q.ground<1e-5);
    assert.equal(q.ready.at(-1)[1],6);
    assert.equal(q.extra,q.expected);assert.deepEqual(errors,[]);
  }finally{await p.keyboard.up('Shift');}
},async p=>{
  await limitFrames(p);
  if(process.env.BEFORE){
    const fs=require('node:fs'),path=require('node:path');
    await p.route('**/js/*.js',route=>{
      const file=path.join(process.env.BEFORE,path.basename(route.request().url()));
      if(!fs.existsSync(file))return route.continue();
      const body=fs.readFileSync(file,'utf8');
      return route.fulfill({body,contentType:'application/javascript'});
    });
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
