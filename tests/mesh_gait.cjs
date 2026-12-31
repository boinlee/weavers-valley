// Measure *rendered* vertex contact in an actual walk. Baseline mode skips
// just the new stance correction in this page, leaving motion and physics on.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');

(async()=>{
 const b=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,args:process.env.DISPLAY?
  ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
 try{
  for(const id of (process.env.WORLDS||'efe37d174752,db4d96dfd79d,c7b5a7ea79df').split(',')){
   for(const baseline of process.env.ONLY_NEW?[false]:[true,false]){
    const p=await b.newPage({viewport:{width:1080,height:680}});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200));});
    if(baseline)await p.route('**/js/landscape.js*',async req=>{
      const response=await req.fetch(),body=await response.text();
      assert(body.includes('hero.feet?.pose(hero,this,dt);'));
      await req.fulfill({response,body:body.replace('hero.feet?.pose(hero,this,dt);','')});
    });
    await p.goto((process.env.URL||'http://localhost:8093/')+'#local-'+id);
    await p.waitForFunction(()=>window.valley?.S.photo?.hero && valley.S.photo.trail.slots.size===3);
    await p.keyboard.press('e');
    const before=await p.evaluate(()=>{
      const {S,THREE}=valley,t=S.photo.trail,h=t.companion,rig=h?.feet;
      if(!rig)return {error:'No support rig',bones:h?.contacts[0]?.m.skeleton.bones.length,follow:h?.follow};
      const stats=window.plants={frames:0,run:0,contact:0,slip:[],deep:0,max:0,air:0};
      const prev=h.pos.clone(),points=rig.feet.map(f=>({ids:f.points,prev:null,ground:false}));
      let elapsed=0;
      function measure(now){
        if(t!==S.photo?.trail)return;
        requestAnimationFrame(measure);
        if(now-elapsed<16)return;
        const dt=(now-elapsed)/1000;elapsed=now;
        const travel=h.pos.distanceTo(prev);prev.copy(h.pos);
        const m=rig.mesh,q=new THREE.Vector3();
        const running=travel/dt>1.3;
        let ground=Infinity,best=Infinity;
        stats.frames++;if(running)stats.run++;
        for(const foot of points){
          let floor=Infinity;
          const center=new THREE.Vector3();
          for(const i of foot.ids){
            m.getVertexPosition(i,q).applyMatrix4(m.matrixWorld);
            floor=Math.min(floor,q.y-t.heightAt(q.x,q.z));
            center.add(q);
          }
          center.divideScalar(foot.ids.length);
          const stance=floor<.03;
          if(running && foot.ground && stance && foot.prev){
            const drift=Math.hypot(center.x-foot.prev.x,center.z-foot.prev.z)/travel;
            best=Math.min(best,drift);
          }
          foot.prev=center;foot.ground=stance;
          ground=Math.min(ground,floor);
        }
        if(running){
          stats.deep=Math.min(stats.deep,ground);stats.max=Math.max(stats.max,ground);
          if(ground>.04)stats.air++;
          if(best<Infinity){stats.slip.push(best);stats.contact++;}
        }
      }
      requestAnimationFrame(measure);
      return {size:h.size,height:rig.height,stride:rig.stride,feet:rig.feet.map(f=>[f.points.length,f.joints.length])};
    });
    console.log(id,baseline?'raw':'planted',JSON.stringify(before));
    assert(!before.error);
    await p.waitForTimeout(650);await p.keyboard.down('Shift');await p.keyboard.down('w');
    await p.waitForFunction(()=>valley.walker.pos.z-valley.S.photo.trail.zero.z<-7.1);
    if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,id+(baseline?'-raw':'-planted')+'.jpg'),quality:92});
    await p.waitForFunction(()=>valley.walker.pos.z-valley.S.photo.trail.zero.z<-15.9);
    await p.keyboard.up('w');await p.keyboard.up('Shift');await p.waitForTimeout(300);
    const result=await p.evaluate(()=>{
      const {slip,...m}=window.plants;
      const sorted=slip.slice().sort((a,b)=>a-b);
      return {...m,median:sorted[Math.floor(sorted.length*.5)],p90:sorted[Math.floor(sorted.length*.9)]};
    });
    console.log(JSON.stringify(result));assert.deepEqual(errors,[]);
    if(!baseline && !process.env.MEASURE){
      assert(result.run>55 && result.contact/result.run>.62 && result.air/result.run<.12);
      assert(result.median<.38 && result.p90<.48 && result.deep>-.055);
    }
    await p.close();
   }
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});
