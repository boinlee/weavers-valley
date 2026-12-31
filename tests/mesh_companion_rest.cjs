// Press E, let the companion catch up, and observe it through a full
// original clip period. Strides should stop but breathing must continue.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const worlds=['efe37d174752','c7b5a7ea79df','db4d96dfd79d','e0124fb3fdbd','ef6178930ef9'];
(async()=>{
  const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,
    args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1100,height:700}}),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    for(const id of process.env.WORLDS?.split(',')||worlds){
      await p.goto('about:blank');
      await p.goto((process.env.URL||'http://localhost:8093/')+'#local-'+id);
      await p.waitForFunction(()=>window.valley?.S.photo?.hero?.feet && valley.S.photo.trail.slots.size===3);
      await p.keyboard.press('e');
      await p.waitForFunction(()=>valley.S.photo.trail.companion?.feet?.blend===0);
      await p.waitForTimeout(2400);
      const stats=await p.evaluate(async()=>{
        const {S,THREE:T}=valley,t=S.photo.trail,h=t.companion;
        const start=h.pos.clone(),q=new T.Vector3(),before=h.mixer.time;
        const rig=h.feet,mesh=rig.mesh,boxes=rig.feet.map(()=>new T.Box3());
        const shoulder=rig.chest.reduce((a,b)=>a.rise>b.rise?a:b);
        const first=performance.now();
        let frames=0,low=Infinity,high=-Infinity,maxGap=-Infinity;
        do{
          await new Promise(resolve=>requestAnimationFrame(resolve));frames++;
          high=Math.max(high,shoulder.bone.position.y);
          low=Math.min(low,shoulder.bone.position.y);
          let lowest=Infinity;
          for(const [k,f] of rig.feet.entries()){
            const v=new T.Vector3();
            for(const i of f.points){
              mesh.getVertexPosition(i,q).applyMatrix4(mesh.matrixWorld);
              v.add(q);lowest=Math.min(lowest,q.y-t.heightAt(q.x,q.z));
            }
            v.divideScalar(f.points.length);v.y=0;boxes[k].expandByPoint(v);
          }
          maxGap=Math.max(maxGap,lowest);
        }while(performance.now()-first<Math.max(2900,h.span*2000));
        return {frames,root:h.pos.distanceTo(start),time:h.mixer.time-before,maxGap,
          breath:high-low,slide:Math.max(...boxes.map(b=>b.getSize(q).length()))};
      });
      console.log(id,JSON.stringify(stats));
      assert(stats.frames>=20 && stats.root<.001 && stats.slide<.002 && stats.maxGap<.02);
      assert(stats.time<.001 && stats.breath>.001);
      await p.keyboard.down('w');
      try{
        await p.waitForFunction(()=>valley.S.photo.trail.companion.feet.blend>.8,null,{timeout:5000});
      }finally{await p.keyboard.up('w');}
      assert.deepEqual(errors,[]);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
