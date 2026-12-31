// A late GLB must pick up the phase already shown by the small actor.
// A held pose should catch up gradually without jumping through the walker.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
let delayed=0;
play('c7b5a7ea79df','swing',async({p,errors})=>{
  const result=await p.evaluate(async()=>{
    const {S,THREE}=valley,cell=S.photo.trail.active;
    const h=cell.hero,item=cell.terrain.extras[0];
    const gap=(a,b)=>Math.abs(THREE.MathUtils.euclideanModulo(a-b+15,30)-15);
    let worst=0,n=0;
    const start=h.mixer.time;
    while(h.mixer.time-start<3.1){
      await new Promise(requestAnimationFrame);n++;
      worst=Math.max(worst,gap(h.mixer.time*item.fps,item.time));
    }
    const {Terrain}=await import('./js/terrain.js');
    const t=new Terrain(cell.info.landscape,null,cell.info.fps),obj=t.extras[0];
    const actor={mixer:{time:0,setTime(s){this.time=s;}},clip:h.clip,span:h.span,
      path:h.path,fps:h.fps,o:{visible:true}};
    const far=new THREE.Vector3(0,0,6),dt=1/30;
    t.syncProps(actor);
    const step=q=>{t.animateProps(dt,q,null,actor);actor.mixer.time+=dt;};
    for(let i=0;i<27;i++)step(far);
    const paused=obj.time;
    for(let i=0;i<9;i++)step(obj.model.position.clone());
    if(obj.time!==paused)throw Error('Penetrating pose committed');
    const behind=gap(actor.mixer.time*obj.fps,obj.time);
    let maxSpeed=0;
    for(let i=0;i<40;i++){
      const before=obj.time;step(far);
      maxSpeed=Math.max(maxSpeed,gap(before,obj.time)/(dt*obj.fps));
    }
    const remaining=gap(actor.mixer.time*obj.fps,obj.time);
    t.dispose();
    return {worst,n,behind,maxSpeed,remaining,synced:item.synced};
  });
  console.log('actor sync',delayed,result);
  assert(delayed>0 && result.synced && result.worst<1e-6 && result.n>32);
  assert(result.behind>3.5 && result.maxSpeed<=1.350001 && result.remaining<1e-6);
  assert.deepEqual(errors,[]);
},async p=>{
  await limitFrames(p,30);
  await p.route('**/api/worlds/c7b5a7ea79df/anim/*.glb*',async route=>{
    delayed++;await p.waitForTimeout(810);await route.continue();
  });
}).catch(e=>{console.error(e);process.exitCode=1;});
