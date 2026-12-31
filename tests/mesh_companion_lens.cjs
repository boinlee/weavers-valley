// Compare two renders of the same frozen pose. The central 18% by 26%
// of the view should stay open with the whole companion fully opaque.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');

play('c7b5a7ea79df','swing',async({p,errors,layout,move,turn,snap})=>{
  async function inspect(name){
    await snap(name);
    const result=await p.evaluate(()=>{
      const {S,app:{renderer,camera},THREE:T}=valley;
      const t=S.photo.trail,hero=t.active.hero;
      const saved=hero.sight.value,last=renderer.getRenderTarget();
      const target=new T.WebGLRenderTarget(590,370,{stencilBuffer:true});
      target.texture.colorSpace=T.SRGBColorSpace;
      const read=value=>{
        hero.sight.value=value;
        const buf=new Uint8Array(590*370*4);
        renderer.setRenderTarget(target);renderer.render(t.scene,camera);
        renderer.readRenderTargetPixels(target,0,0,590,370,buf);
        return buf;
      };
      try{
        const on=read(1),off=read(0);
        let changed=0,center=0,covered=0;
        for(let i=0;i<on.length;i+=4){
          const d=Math.max(...[0,1,2].map(k=>Math.abs(on[i+k]-off[i+k])));
          const x=(i/4%590-295)/295,y=(Math.floor(i/4/590)-185)/185;
          const central=Math.abs(x)<.18 && Math.abs(y)<.26;
          if(central)center++;
          if(d<4)continue;
          if(central)covered++;
          changed++;
        }
        return {saved,third:S.third,frame:changed/(590*370),covered:covered/center,
          aspect:camera.aspect,hero:hero.pos.toArray(),following:hero.follow};
      }finally{
        hero.sight.value=saved;renderer.setRenderTarget(last);target.dispose();
      }
    });
    console.log(name,JSON.stringify(result,(_,v)=>typeof v==='number'?+v.toFixed(4):v));return result;
  }
  const {feet}=layout.swing;
  console.log('legs',feet.map(p=>[p.x.toFixed(2),p.z.toFixed(2)]));
  const front=Math.max(...feet.map(q=>q.z))+.95;
  const back=(Math.min(...feet.map(q=>q.z))+layout.fence.a.z)/2;
  const right=Math.max(...feet.map(q=>q.x))+1.1;

  try{
    await snap('yard-entry');
    if(layout.swing.tops){
      await p.keyboard.press('i');await snap('yard-observed');
      assert.match(await p.locator('#surveyNote').innerText(),/그네 다리 [34]개의 방향과 가로대 높이/);
      await p.keyboard.press('Escape');
    }
    await p.keyboard.down('Shift');
    await move('w','z',front+.18);
    await turn(-1.02);await snap('yard-side');await turn(1.02);
    await move('d','x',right);
    if(layout.swing.tops){
      await turn(Math.PI*.31);await snap('yard-truss');await turn(-Math.PI*.31);
    }
    await move('w','z',back+.18);
    await turn(Math.PI);
    await snap('yard-reverse');
    await p.keyboard.press('v');await p.waitForTimeout(360);
    const near=await inspect('switch');
    await p.waitForTimeout(750);const still=await inspect('still');
    await p.setViewportSize({width:390,height:844});await p.waitForTimeout(400);
    const phone=await inspect('portrait');
    await p.setViewportSize({width:1180,height:740});await p.waitForTimeout(350);
    await turn(-.75);const side=await inspect('side');
    await turn(.75);const backView=await inspect('back');
    await p.keyboard.press('v');await p.waitForTimeout(470);const third=await inspect('third');
    for(const sample of [near,still,phone,backView]){
      assert(!sample.third && sample.following);
      if(!process.env.BASELINE)assert(sample.covered<.08 && sample.saved>.95);
    }
    assert(phone.aspect<.5 && third.third && third.frame>0);
    for(const sample of [near,still,backView])assert(sample.frame>.01);
    for(const sample of [phone,side,backView,third])
      assert(Math.hypot(...sample.hero.map((v,i)=>v-still.hero[i]))<.045);
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30),require('./mesh_escort.cjs')).catch(e=>{console.error(e);process.exitCode=1;});
