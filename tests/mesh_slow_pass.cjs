// Delay only the east destination. A missing patch must have a temporary
// horizon. Stop short of it, keep the key down, and cross when it arrives.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const dog='e0124fb3fdbd',forest='efe37d174752';
let release,requests=0;
const hold=new Promise(ok=>release=ok);
const actors=[];
play('db4d96dfd79d','ridge',async({p,state,move,turn,snap,errors})=>{
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.34);
    await move('d','x',8.8);
    await p.waitForFunction(()=>valley.S.photo.trail.columns.get(1)?.has(1));
    await turn(-Math.PI/2);
    await move('w','x',18.6);
    assert.equal(requests,1);
    assert(!actors.includes(dog) && !actors.includes(forest));
    const shelf=await p.evaluate(()=>{
      const t=valley.S.photo.trail;
      const s=t.shelves.get(t.slots.get(0));
      window.arrival={disposed:0,frames:0,sky:0,ground:0,stalled:false};
      s.geometry.addEventListener('dispose',()=>arrival.disposed++);
      return [s.name,s.geometry.attributes.position.count];
    });
    console.log('temporary',shelf,actors);
    await move('w','x',26.6);
    await p.keyboard.down('w');
    await p.waitForFunction(()=>valley.S.photo.trail.waiting);
    await p.waitForTimeout(300);
    const before=await state();
    assert(Math.abs(before.x-27.5)<1e-5);
    await snap('held');
    await p.evaluate(()=>{
      const {S,walker}=valley,t=S.photo.trail;
      let last=t.lightColumn;
      function tick(){
        if(S.photo?.trail!==t || arrival.done)return;
        arrival.ground=Math.max(arrival.ground,Math.abs(t.heightAt(walker.pos.x,walker.pos.z)-walker.pos.y));
        arrival.sky=Math.max(arrival.sky,Math.abs(t.lightColumn-last));last=t.lightColumn;
        arrival.frames++;requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    release();
    await p.waitForFunction(()=>valley.S.photo.trail.column===1);
    await p.keyboard.up('w');
    await p.waitForFunction(()=>valley.S.photo.trail.active.hero && !valley.S.photo.trail.shelves.size);
    await p.waitForTimeout(220);await snap('ready');
    const after=await p.evaluate(()=>{
      arrival.done=true;const t=valley.S.photo.trail;
      return {...arrival,waiting:t.waiting,name:t.active.id,count:t.count};
    });
    console.log('arrived',after,actors);
    assert(after.sky<=.051 && after.ground<1e-6 && !after.waiting && after.disposed===1);
    assert(after.name===dog && after.count===1 && actors.includes(dog));
    await move('s','x',23);await move('s','x',3.21);
    assert.equal((await p.evaluate(()=>valley.S.photo.trail.column)),0);
  }finally{
    release();await p.keyboard.up('w');await p.keyboard.up('Shift');
  }
  assert.deepEqual(errors,[]);
},async p=>{
  await limitFrames(p,30);
  p.on('request',r=>{
    const m=r.url().match(/worlds\/([^/]+)\/anim\/walk\.glb/);if(m)actors.push(m[1]);
  });
  await p.route('**/api/worlds/'+dog+'/world.json*',async route=>{
    requests++;await hold;await route.continue().catch(()=>{});
  });
}).catch(e=>{console.error(e);process.exitCode=1;});
