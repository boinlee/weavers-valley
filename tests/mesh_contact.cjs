// Check the whole deformed actor across a motion cycle. Use a ground-based
// fixture, not a flying actor. No changes to the animation or player pose.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,
    args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:1080,height:680}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto((process.env.URL || 'http://localhost:8080/')+'#local-'+(process.env.WORLD||'ef6178930ef9'));
    await page.waitForFunction(()=>window.valley?.S.photo?.trail?.mesh && valley.S.photo.hero);
    const result=await page.evaluate(async()=>{
      const {S,THREE}=valley,t=S.photo.trail,h=S.photo.hero,v=new THREE.Vector3();
      const report={poses:0,vertices:0,deepest:Infinity,below:0,grounded:0};
      // The lowest point on the whole actor can look correct while
      // two other feet never touch the sloping surface in an entire cycle.
      const rig=h.feet;
      report.feet=rig?.feet.map(()=>({lowest:Infinity,highest:-Infinity,contacts:0}))||[];
      const begin=h.mixer.time;
      do{
        await new Promise(resolve=>setTimeout(resolve,85));
        let min=Infinity,below=0,n=0;
        h.o.traverse(m=>{
          if(!m.isSkinnedMesh)return;
          const count=m.geometry.attributes.position.count;
          for(let j=0;j<count;j++){
            m.getVertexPosition(j,v).applyMatrix4(m.matrixWorld);
            const gap=v.y-t.heightAt(v.x,v.z);
            if(gap<-.02)below++;
            min=Math.min(min,gap);n++;
          }
        });
        if(rig)for(const [i,foot] of rig.feet.entries()){
          const r=report.feet[i];
          let height=Infinity;
          for(const index of foot.points){
            rig.mesh.getVertexPosition(index,v).applyMatrix4(rig.mesh.matrixWorld);
            height=Math.min(height,v.y-t.heightAt(v.x,v.z));
          }
          r.lowest=Math.min(r.lowest,height);r.highest=Math.max(r.highest,height);
          if(Math.abs(height)<.02)r.contacts++;
        }
        if(Math.abs(min)<.02)report.grounded++;
        report.poses++;report.vertices=n;
        report.deepest=Math.min(report.deepest,min);
        report.below=Math.max(report.below,below);
      }while(h.mixer.time-begin<2*h.span && report.poses<100);
      return {...report,cycle:(h.mixer.time-begin)/(2*h.span)};
    });
    console.log(result);
    assert(result.cycle>=1 && result.vertices>0 && result.grounded>0);
    assert(result.deepest>-.04 && result.below/result.vertices<.002);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
