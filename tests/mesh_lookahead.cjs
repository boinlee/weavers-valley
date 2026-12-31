// A slow third world must not stop the two-boundary sprint. The extra
// actor is deliberately not eligible until the second area becomes active.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const flight=Number(process.env.SLOW_MS||6650),requests=[];
const start='ef6178930ef9',third='efe37d174752';
async function throttle(p){
  await limitFrames(p,30);
  if(process.env.LEGACY_LANDSCAPE)await p.route('**/js/landscape.js*',route=>
    route.fulfill({path:process.env.LEGACY_LANDSCAPE,contentType:'text/javascript'}));
  await p.route('**/api/worlds/'+third+'/**',async route=>{
    const name=new URL(route.request().url()).pathname.split(third+'/')[1];
    if(!['world.json','around/pano.jpg','anim/walk.glb'].includes(name))return route.continue();
    const state=await p.evaluate(()=>{
      const {walker,S}=valley,t=S.photo.trail;
      return [t.index,+((walker.pos.z-t.zero.z).toFixed(2)),performance.now()];
    });
    requests.push({name,state});
    if(name==='world.json')await new Promise(resolve=>setTimeout(resolve,flight));
    await route.continue().catch(()=>{});
  });
}
play(start,'ridge',async({p,snap,move,turn,errors})=>{
  await p.evaluate(()=>{
    const {walker,S}=valley,t=S.photo.trail;
    const m=window.journey={waitMs:0,waitFrames:0,frames:0,phase:[],maxPause:0};
    let last=performance.now(),prev=walker.pos.z,paused=0;
    function tick(now){
      if(S.photo?.trail!==t)return;
      m.frames++;
      if(t.waiting){
        m.waitMs+=now-last;m.waitFrames++;
      }
      if(t.index!==m.phase.at(-1)?.[0])m.phase.push([t.index,now]);
      const z=walker.pos.z-t.zero.z;
      if(t.index===1 && z< -29 && z> -36 && Math.abs(walker.pos.z-prev)<.002){
        paused+=now-last;m.maxPause=Math.max(m.maxPause,paused);
      }else paused=0;
      prev=walker.pos.z;last=now;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  await p.keyboard.down('Shift');await p.keyboard.down('w');
  await p.waitForFunction(()=>valley.S.photo.trail.index===2,null,{timeout:22000});
  await p.keyboard.up('w');await p.waitForTimeout(280);
  await snap('across');
  const m=await p.evaluate(()=>window.journey);
  console.log('requests',JSON.stringify(requests),'walk',JSON.stringify(m));
  await turn(Math.PI);
  await move('w','z',-23.7);
  await move('w','z',-.1);
  await p.keyboard.up('Shift');
  await snap('home');
  const end=await p.evaluate(()=>({id:valley.S.photo.id,run:window.run.ids,waiting:window.run.waiting}));
  console.log('return',end,errors);
  assert.equal(end.id,start);assert.deepEqual(errors,[]);
  assert.equal(requests.filter(r=>r.name==='world.json').length,1);
  if(!process.env.LEGACY_LANDSCAPE){
    assert.equal(requests.find(r=>r.name==='world.json').state[0],0);
    assert(requests.filter(r=>r.name.endsWith('.glb')).every(r=>r.state[0]>=1));
    assert.equal(m.waitFrames,0);assert(m.maxPause<150);
  }
},throttle).catch(e=>{console.error(e);process.exitCode=1;});
