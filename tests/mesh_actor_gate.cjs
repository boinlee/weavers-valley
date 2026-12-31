// Fail the destination terrain while GLB bytes are pending. Retry the
// same crossing with the browser's data saver on, using the normal radius.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('efe37d174752','tree',async({p,move,errors,snap})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  await p.evaluate(()=>{
    const {S,walker}=valley,t=S.photo.trail,id=t.stop(0,1).id;
    t.actors.seconds=7;
    const q=window.fault={id,aborted:0,attempts:[],retry:false};
    const ready=t.ready,fetch=window.fetch;
    let requestStarted;
    const triggered=new Promise(ok=>requestStarted=ok);
    window.fetch=function(url,opts){
      if(String(url).endsWith('/'+id+'/anim/walk.glb')){
        q.attempts.push([walker.pos.x-t.zero.x,t.cells.has(id),navigator.connection?.saveData]);
        if(q.attempts.length===1)return new Promise((_,reject)=>{
          opts.signal.addEventListener('abort',()=>{q.aborted++;reject(opts.signal.reason);},{once:true});
          requestStarted();
        });
      }
      return fetch.call(this,url,opts);
    };
    t.ready=async function(data,fps,signal){
      if(this.pending.get(id)?.signal===signal && !q.retry){
        await triggered;
        throw Error('simulated terrain failure');
      }
      return ready.call(this,data,fps,signal);
    };
  });
  const stats=()=>p.evaluate(()=>{
    const t=valley.S.photo.trail,id=fault.id;
    return {...fault,pending:t.pending.has(id),terrain:t.cells.has(id),retryAt:t.retry.has(id),
      job:[...t.actors.jobs].some(j=>j.id===id),hero:!!t.cells.get(id)?.hero,hidden:run.hidden,wait:run.waiting};
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);await move('d','x',11.7);
    await p.waitForFunction(()=>fault.aborted===1,null,{timeout:3600});
    const a=await stats();console.log('failed',JSON.stringify(a));
    assert(!a.job && !a.pending && !a.terrain && a.retryAt && a.attempts.length===1 && !a.attempts[0][1]);
    await move('a','x',1.7);
    await p.evaluate(()=>{fault.retry=true;Object.defineProperty(navigator,'connection',{value:{saveData:true,downlink:3.55}});});
    await p.waitForFunction(()=>performance.now()>valley.S.photo.trail.retry.get(fault.id));
    await move('d','x',15.3);await p.waitForFunction(()=>valley.S.photo.trail.cells.has(fault.id));
    const b=await stats();console.log('save',JSON.stringify(b));
    assert.equal(b.attempts.length,1);assert(b.terrain && b.pending && !b.hero && !b.retryAt);
    await move('d','x',25);await p.waitForFunction(()=>valley.S.photo.trail.cells.get(fault.id)?.hero);
    const c=await stats();console.log('retry',JSON.stringify(c));
    assert.equal(c.attempts.length,2);const [x,mounted,save]=c.attempts[1];
    assert(x>=20.5 && save && mounted && !c.pending && !c.job && c.hero && !c.wait && !c.hidden);
    await snap('near');
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
