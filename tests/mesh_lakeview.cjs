// Render the same frozen animation pose with individual participants
// left out of the mirror only. Keep the visible scene identical.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,errors,state,snap,move,turn,tilt})=>{
  async function sample(label){
    await snap(label);
    const report=await p.evaluate(()=>{
      const {app:{camera,renderer},S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
      const hero=t.active.hero.o,player=t.photo.traveler.root;
      const w=800,h=500,rt=new THREE.WebGLRenderTarget(w,h);
      const prior=renderer.getRenderTarget(),alpha=renderer.getClearAlpha(),auto=renderer.shadowMap.autoUpdate;
      const target=t.lake.target, focus=g.surface.material.lake;
      const mask=[];
      t.scene.traverse(o=>mask.push([o,o.layers.mask,o.visible]));
      const old=[hero.visible,player.visible];
      function frame(guide,avatar){
        try{
          hero.visible=guide && old[0];player.visible=avatar && old[1];
          t.lake.render(t,camera);
          hero.visible=old[0];player.visible=old[1];
          renderer.setRenderTarget(rt);renderer.render(t.scene,camera);
          const pixels=new Uint8Array(w*h*4);
          renderer.readRenderTargetPixels(rt,0,0,w,h,pixels);
          return pixels;
        }finally{
          hero.visible=old[0];player.visible=old[1];
          t.lake.end();renderer.setRenderTarget(prior);
        }
      }
      const full=frame(true,true);
      function difference(other){
        let n=0,u=0,v=0,top=0,peak=0;
        for(let i=0;i<full.length;i+=4){
          const delta=Math.max(...[0,1,2].map(c=>Math.abs(full[i+c]-other[i+c])));
          if(delta<5)continue;
          const row=h-1-Math.floor(i/4/w);
          if(row<h*.31)top++;
          n++;u+=i/4%w;v+=row;peak=Math.max(peak,delta);
        }
        return {n,x:u/n,y:v/n,peak,top};
      }
      const animal=difference(frame(false,true)),traveler=difference(frame(true,false));
      const same=difference(frame(true,true));
      rt.dispose();
      const restored=mask.every(([o,m,v])=>o.layers.mask===m&&o.visible===v)&&
        prior===renderer.getRenderTarget()&&auto===renderer.shadowMap.autoUpdate&&
        alpha===renderer.getClearAlpha()&&!focus.gain.value&&target===t.lake.target;
      return {restored,animal,traveler,same,third:old[1],size:[target.width,target.height]};
    });
    console.log(label,JSON.stringify(report));
    assert(report.restored && !report.same.n && !report.animal.top && !report.traveler.top);
    return report;
  }
  const start=await sample('reflection');
  assert(start.third && start.animal.n>300 && start.traveler.n>80);
  await p.keyboard.press('v');await tilt(-.24);
  const first=await sample('first-person');
  assert(!first.third && !first.traveler.n && first.animal.n>150);
  await move('d','x',2.41);await move('w','z',-2.3);await turn(1.57);
  const side=await sample('across');
  assert(side.animal.n>100);
  await turn(-1.57);await tilt(.24);await p.keyboard.press('v');
  await p.evaluate(()=>{
    const t=valley.S.photo.trail;
    window.iceWatch={disposed:0,off:0,active:0,live:true};
    t.lake.target.addEventListener('dispose',()=>iceWatch.disposed++);
    const render=t.renderer.render;
    t.renderer.render=function(scene,camera){
      if(camera===t.lake.camera){
        if(Math.abs(valley.walker.pos.z-t.zero.z)>=14)iceWatch.off++;
        else iceWatch.active++;
      }
      return render.call(this,scene,camera);
    };
    iceWatch.restore=()=>t.renderer.render=render;
  });
  await move('a','x',.46);
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-19.6);assert.equal((await state()).index,1);
    await snap('outside');await move('s','z',-.64);
  }finally{await p.keyboard.up('Shift');}
  await p.evaluate(()=>iceWatch.restore());
  await p.keyboard.press('h');await p.waitForSelector('#title');
  const result=await p.evaluate(()=>[iceWatch.disposed,iceWatch.off,iceWatch.active,run.blocked,run.waiting]);
  console.log('target',result,errors);
  assert(result[0]===1 && !result[1] && result[2]>40 && !result[3] && !result[4]);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
