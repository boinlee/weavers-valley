// Hold one remote actor across a real crossing. The source comparison
// must recover even if the active actor missed the arrival callback.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
let release;
const gate=new Promise(resolve=>release=resolve);
const dog='e0124fb3fdbd';
play('db4d96dfd79d','ridge',async({p,move,snap,errors})=>{
  const read=()=>p.evaluate(()=>{
    const {S}=valley,{film,hero,id,trail}=S.photo;
    const v=document.querySelector('#film video'),button=document.querySelector('#bFilm');
    return {id,actor:!!hero,clip:v.getAttribute('src'),expected:film?.src,off:v.parentElement.hidden,
      loop:v.loop,t:v.currentTime,from:film?.from,
      button:!button.hidden,pressed:button.getAttribute('aria-pressed'),
      blocked:run.waiting,hidden:run.hidden,tiles:[...trail.allSlots()].length,stats:window.late};
  });
  try{
    await p.keyboard.down('Shift');
    await move('s','z',2.36);await move('d','x',15);
    await p.evaluate(id=>{
      const {S}=valley,t=S.photo.trail,v=document.querySelector('#film video');
      const stats=window.late={entered:0,started:0,attached:0,frames:0,outside:0,wraps:0,loads:0};
      const arrive=t.arrive;
      t.arrive=function(cell){
        if(cell.id===id)stats.entered=performance.now();
        return arrive.call(this,cell);
      };
      const attach=t.attach;
      t.attach=function(cell,...args){
        if(cell.id===id)stats.attached=performance.now();
        return attach.call(this,cell,...args);
      };
      v.addEventListener('loadstart',()=>{
        if(S.photo?.id===id && v.hasAttribute('src')){stats.started=performance.now();stats.loads++;}
      });
      let last=-1;
      function tick(_,{mediaTime:time}){
        if(S.photo?.id===id && !v.parentElement.hidden && v.style.visibility!=='hidden' && stats.attached){
          const f=S.photo.film;
          if(time<last-.15)stats.wraps++;
          if(time<f.from-.006 || time>=f.from+f.secs-.005)stats.outside++;
          stats.frames++;last=time;
        }
        v.requestVideoFrameCallback(tick);
      }
      v.requestVideoFrameCallback(tick);
    },dog);
    await move('d','x',29.55);
    const edge=await read();
    console.log('edge',JSON.stringify(edge));
    assert(edge.id===dog && !edge.actor && edge.button && edge.tiles===6);
    if(!process.env.BASELINE)assert(edge.off && !edge.clip && edge.pressed==='false');
    if(process.env.PIN)await p.locator('#bFilm').click();
    if(process.env.FAILSAFE || process.env.PIN){
      await p.waitForFunction(()=>!!document.querySelector('#film video').getAttribute('src'),null,
        {timeout:process.env.PIN?700:2300});
      await p.waitForTimeout(280);
      const interim=await read();
      console.log('interim',JSON.stringify(interim));
      assert(!interim.actor && !interim.off && interim.clip===interim.expected);
      const wait=interim.stats.started-interim.stats.entered;
      if(process.env.FAILSAFE)assert(wait>=1490 && wait<2000);
      else assert(wait<1300);
    }
    release();
    await p.waitForFunction(()=>!!valley.S.photo.hero);
    await p.waitForTimeout(3300);await snap('aligned');
    const check=await read();
    console.log('aligned',JSON.stringify(check));
    assert(!check.blocked && !check.hidden && !check.off && check.actor && check.clip===check.expected);
    if(!process.env.BASELINE){
      assert(check.loop && check.stats.frames>15 && check.stats.wraps>=1);
      assert.equal(check.stats.outside,0);assert.equal(check.stats.loads,1);
      if(!process.env.PIN && !process.env.FAILSAFE)assert(check.stats.started>=check.stats.attached);
    }
    await move('a','x',26);
    const home=await read();
    assert(home.id!==dog && home.actor && home.expected===home.clip);
  }finally{release();await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},async p=>{
  await limitFrames(p,30);
  await p.route('**/api/worlds/'+dog+'/anim/walk.glb',async r=>{await gate;await r.continue();});
}).catch(e=>{console.error(e);process.exitCode=1;});
