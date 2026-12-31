// Repeat the lake crossing where an animated head filled the lens.
// Compare the actual camera with forced full and zero coverage on the
// same animation frame. Keep the meshes and shadow casters in the scene.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('ef6178930ef9','arch',async({p,move,tilt,turn,snap,errors})=>{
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
        const on=read(1),off=read(0),actual=read(saved);
        let changed=0,base=0,now=0;
        for(let i=0;i<on.length;i+=4){
          const max=a=>Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-off[i+k])));
          const d=max(on);
          if(d<4)continue;
          changed++;base+=d;now+=max(actual);
        }
        return {saved,changed,ratio:now/Math.max(1,base),third:S.third,
          distance:t.localEye.distanceTo(hero.o.position),size:hero.size};
      }finally{
        hero.sight.value=saved;renderer.setRenderTarget(last);target.dispose();
      }
    });
    console.log(name,JSON.stringify(result));return result;
  }
  await p.keyboard.down('Shift');
  try{
    await p.keyboard.press('v');await tilt(.17);
    await move('s','z',22.76);
    await p.waitForFunction(()=>valley.S.photo.trail.active.hero?.sight);
    await turn(-.71);
    const near=await inspect('beside');
    await p.keyboard.press('v');await p.waitForTimeout(360);
    const third=await inspect('third');
    await p.keyboard.press('v');await turn(.71);
    await move('s','z',25.52);await turn(-.71);const far=await inspect('further');
    // Sweep an eye around one frozen, fully posed rig. Check every vertex
    // independently of the renderer’s subsampling before calling a view clear.
    const sweep=await p.evaluate(async()=>{
      const {firstPersonSight}=await import('./js/companionview.js');
      const {S,THREE:T}=valley,h=S.photo.trail.active.hero;
      const points=[],lens=new T.Vector3(),root=h.o.position;
      for(const {m} of h.contacts){
        for(let i=0;i<m.geometry.attributes.position.count;i++)
          points.push(m.getVertexPosition(i,new T.Vector3()).applyMatrix4(m.matrixWorld));
      }
      let clear=0,opaque=0,dim=0;
      for(let j=0;j<48;j++){
        const a=j*Math.PI/24;
        lens.set(Math.sin(a),.65,Math.cos(a)).setLength(h.size*1.07).add(root);
        if(points.some(v=>v.distanceToSquared(lens)<(.56*h.size)**2))continue;
        clear++;
        if(firstPersonSight(h,lens)===1)opaque++;
        if(T.MathUtils.smoothstep(root.distanceTo(lens)/h.size,.87,1.29)<1)dim++;
      }
      return {vertices:points.length,clear,opaque,dim,inside:firstPersonSight(h,root)};
    });
    console.log('side views',sweep);
    assert(sweep.vertices>0 && sweep.clear>0 && sweep.dim===sweep.clear);
    assert.equal(sweep.opaque,sweep.clear);
    assert.equal(sweep.inside,0);
    assert(!near.third && near.changed>10000 && near.ratio<.14);
    assert(third.third && third.saved===1 && third.ratio===1);
    assert(!far.third && far.saved===1 && far.changed>300 && far.ratio===1);
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
