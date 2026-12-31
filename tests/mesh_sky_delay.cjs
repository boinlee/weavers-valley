// Delay only JPEG worker input, first for an abandoned climb and then
// for a retry. No player position, renderer or animation state is mocked.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('c7b5a7ea79df','swing',async({p,move,turn,snap,errors})=>{
  await p.evaluate(()=>{
    const {S,walker}=valley,t=S.photo.trail,sky=t.sky.material.uniforms;
    const next=t.slots.get(1).cell;
    const q=window.delaySky={frames:0,invalid:0,disposed:0,starts:0,abandoned:0,
      ground:0,maxStep:0,held:0,steps:0,drift:0,idx:[]};
    const Worker=window.Worker;
    let release,last=t.lightPosition,anchor;
    window.Worker=class extends Worker{
      constructor(url,opts){
        super(url,opts);
        this.sky=new URL(url,document.baseURI).pathname.endsWith('/sky-image.js');
      }
      postMessage(...args){
        if(!this.sky)return super.postMessage(...args);
        this.held=true;q.starts++;
        release=()=>{this.held=false;super.postMessage(...args);};
      }
      terminate(){
        if(this.held){q.abandoned++;release=null;}
        super.terminate();
      }
    };
    window.allowSky=()=>{
      window.Worker=Worker;
      anchor=walker.pos.clone();
      release();release=null;
    };
    const seen=new WeakSet();
    function tick(){
      if(S.photo?.trail!==t)return;
      const v=walker.pos,a=t.lightPosition;
      q.frames++;
      if(t.index!==q.idx.at(-1))q.idx.push(t.index);
      if(next.r.sky && !seen.has(next.r.sky)){
        seen.add(next.r.sky);next.r.sky.addEventListener('dispose',()=>q.disposed++);
      }
      for(const u of [sky.a,sky.b,sky.sideA,sky.sideB]){
        if(!u.value?.isTexture || !u.value.image?.width || u.value.image.width===1)q.invalid++;
      }
      if(release && t.zero.z-v.z>5.5){
        q.held++;
        if(a!==0 || sky.a.value!==t.base.r.sky || sky.b.value!==t.base.r.sky)q.invalid++;
      }
      q.ground=Math.max(q.ground,Math.abs(v.y-t.heightAt(v.x,v.z)));
      if(anchor && !q.resumed){
        if(Math.abs(a-last)>.0001)q.steps++;
        q.drift=Math.max(q.drift,v.distanceTo(anchor));
      }
      q.maxStep=Math.max(q.maxStep,Math.abs(a-last));last=a;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-8.38);
    await move('s','z',-.45);
    await p.waitForFunction(()=>delaySky.abandoned===1,null,{timeout:4000});
    await move('w','z',-9.46);await snap('before');
    await p.evaluate(()=>allowSky());
    await p.waitForFunction(()=>valley.S.photo.trail.lightPosition>.23,null,{timeout:4000});
    await p.waitForTimeout(300);await snap('ready');
    await p.evaluate(()=>{delaySky.resumed=true;});
    await move('w','z',-15.4);await turn(Math.PI);await snap('back');
    await move('w','z',-.46);await turn(-Math.PI);
    await p.waitForFunction(()=>delaySky.disposed===1,null,{timeout:4000});
  }finally{await p.keyboard.up('Shift');}
  const q=await p.evaluate(()=>({...delaySky,wait:run.waiting,hidden:run.hidden,blocked:run.blocked}));
  console.log('delayed',JSON.stringify(q),errors);
  assert.deepEqual(q.idx,[0,1,0]);
  assert.equal(q.invalid+q.wait+q.hidden+q.blocked,0);
  assert.equal(q.starts,2);assert.equal(q.abandoned,1);assert.equal(q.disposed,1);
  assert(q.held>12 && q.steps>4 && q.drift<.001 && q.maxStep<=.05001 && q.ground<1e-5);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
