// Walk into a new streaming window. From a single stationary camera,
// isolate the pixels contributed by the newly attached outer landscape.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const baseline=!!process.env.BASELINE;
play('c7b5a7ea79df','swing',async({p,move,snap,errors})=>{
  const probe=async label=>{
    await p.waitForFunction(()=>valley.S.photo.trail.slots.has(2));
    await snap(label);
    const m=await p.evaluate(()=>{
      const {app:{camera,renderer},THREE,S,walker}=valley,t=S.photo.trail;
      const outer=t.slots.get(2),objects=[outer.group];
      if(outer.cell.hero?.o.visible)objects.push(outer.cell.hero.o);
      const rt=new THREE.WebGLRenderTarget(944,592);
      rt.texture.colorSpace=THREE.SRGBColorSpace;
      const last=renderer.getRenderTarget();
      function draw(){
        const rgba=new Uint8Array(rt.width*rt.height*4);
        renderer.setRenderTarget(rt);
        renderer.render(t.scene,camera);
        renderer.readRenderTargetPixels(rt,0,0,rt.width,rt.height,rgba);
        return rgba;
      }
      try{
        const a=draw();objects.forEach(o=>o.visible=false);
        const b=draw();let n=0,max=0;
        for(let i=0;i<a.length;i+=4){
          const v=Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])));
          if(v>=3)n++;max=Math.max(max,v);
        }
        return {index:t.index,z:t.zero.z-walker.pos.z,n,max};
      }finally{
        objects.forEach(o=>o.visible=true);renderer.setRenderTarget(last);rt.dispose();
      }
    });
    console.log(label,m);return m.n;
  };
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-8);
    await move('w','z',-12.12);
    const edge=await probe('seam');
    await move('w','z',-23.71);
    const later=await probe('nearer');
    if(baseline)assert(edge>200);
    else assert.equal(edge,0);
    assert(later>250);
    await move('s','z',-6.8);
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},async p=>{
  await limitFrames(p,30);
  if(baseline)await p.route('**/js/horizon.js*',route=>route.fulfill({
    contentType:'text/javascript',body:'export function softenHorizon(){}'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
