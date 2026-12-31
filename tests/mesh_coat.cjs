// Repeat the recorded viewpoints independently of the reconstruction worker.
// Then walk behind the actor and compare both colours in the very same pose.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');

play('efe37d174752','tree',async({p,snap,move,turn,errors})=>{
  await p.waitForFunction(()=>valley.S.photo.hero.o.children[0].userData.coat,null,{timeout:5000});
  const stats=await p.evaluate(async()=>{
    const {S,THREE:T,app:{renderer}}=valley,hero=S.photo.hero,actor=hero.a;
    const {gltf}=await import('./js/world.js');
    const base='api/worlds/'+S.photo.id+'/';
    const original=await gltf.parseAsync(await (await fetch(base+actor.mesh)).arrayBuffer(),base);
    const clip=original.animations[0],rate=S.photo.info.fps;
    const rig=hero.contacts[0].m;
    const report=hero.o.children[0].userData.coat;
    if(!report)throw Error('No colour completion on the affected clip');
    let body;original.scene.traverse(m=>{if(m.isSkinnedMesh)body=m;});
    const src=body.geometry,live=rig.geometry;
    const eq=(a,b)=>a.length===b.length && a.every((v,i)=>v===b[i]);
    for(const key of ['position','normal','skinIndex','skinWeight']){
      if(!eq(src.attributes[key].array,live.attributes[key].array))throw Error('Changed '+key);
    }
    if(!eq(src.index.array,live.index.array))throw Error('Changed topology');
    const a=src.attributes.color,old=a.array.slice(),now=live.attributes.color.array;
    const protectedBits=body.userData.filmColor && atob(body.userData.filmColor.seen);
    let before=0,after=0,changed=0;
    for(let i=0;i<old.length;i+=4){
      const j=i/4;
      if(protectedBits && (protectedBits.charCodeAt(j>>3) & (1<<(j&7))) &&
         (old[i]!==now[i] || old[i+1]!==now[i+1] || old[i+2]!==now[i+2]))throw Error('Repainted film colour');
      if(old[i+3]!==now[i+3])throw Error('Changed alpha');
      if(Math.max(old[i],old[i+1],old[i+2])<=1)before++;
      if(Math.max(now[i],now[i+1],now[i+2])<=1)after++;
      if(old[i]!==now[i] || old[i+1]!==now[i+1] || old[i+2]!==now[i+2])changed++;
    }
    window.sourceCoat=old;
    const scene=new T.Scene(),model=original.scene;
    scene.add(model);scene.background=new T.Color(0xff00ff);
    const mat=body.material;
    body.material=new T.MeshBasicMaterial({vertexColors:true,toneMapped:false});
    body.frustumCulled=false;
    model.rotation.y=actor.yaw;model.scale.setScalar(actor.scale);
    const mixer=new T.AnimationMixer(model),action=mixer.clipAction(clip);
    action.clampWhenFinished=true;action.setLoop(T.LoopOnce,1);action.play();
    const target=new T.WebGLRenderTarget(960,536),last=renderer.getRenderTarget();
    target.texture.colorSpace=T.SRGBColorSpace;
    const camera=new T.PerspectiveCamera(S.photo.info.fov,960/536,.02,100);
    function draw(color){
      a.array.set(color);a.needsUpdate=true;
      const rgba=new Uint8Array(4*960*536);
      renderer.setRenderTarget(target);renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,960,536,rgba);return rgba;
    }
    let covered=0,altered=0,peak=0,maxFrame=0,frames=0;
    try{
      for(let k=0;k<actor.track.length;k++){
        const i=actor.meshReverse?actor.track.length-1-k:k;
        model.position.fromArray(actor.track[i]);
        mixer.setTime(k/rate);frames++;
        const x=draw(old),y=draw(now);
        let n=0;
        for(let j=0;j<x.length;j+=4){
          if(x[j]===255 && !x[j+1] && x[j+2]===255)continue;
          const delta=Math.max(Math.abs(x[j]-y[j]),Math.abs(x[j+1]-y[j+1]),Math.abs(x[j+2]-y[j+2]));
          covered++;if(delta>1){altered++;n++;}peak=Math.max(peak,delta);
        }
        maxFrame=Math.max(n,maxFrame);
      }
    }finally{
      renderer.setRenderTarget(last);target.dispose();
      body.material.dispose();mat.dispose();body.skeleton.dispose();src.dispose();
    }
    return {report,before,after,changed,frames,covered,altered,peak,maxFrame,reverse:!!actor.meshReverse};
  });
  console.log('source',JSON.stringify(stats));
  if(process.env.WALK_MESH)assert(stats.report.measured>500 && stats.report.repeated>500);
  await p.keyboard.press('i');await snap('evidence');
  assert((await p.locator('#surveyMade').innerText()).includes('주인공의 17개 자세'));
  await p.keyboard.press('Escape');await snap('face');
  await p.keyboard.down('Shift');
  try{await move('w','z',-10.45);}finally{await p.keyboard.up('Shift');}
  await turn(Math.PI-.35);await p.keyboard.press('v');await p.waitForTimeout(380);
  await snap('rear');
  const {frames,...metrics}=await p.evaluate(want=>{
    const {S,app:{renderer,camera}}=valley,t=S.photo.trail,h=t.active.hero;
    const gl=renderer.getContext(),w=gl.drawingBufferWidth,b=gl.drawingBufferHeight;
    const a=h.contacts[0].m.geometry.attributes.color,original=a.array.slice(),frames=[];
    function draw(c){
      a.array.set(c);a.needsUpdate=true;
      renderer.render(t.scene,camera);
      const buf=new Uint8Array(w*b*4);
      gl.readPixels(0,0,w,b,gl.RGBA,gl.UNSIGNED_BYTE,buf);
      if(want)frames.push(renderer.domElement.toDataURL('image/jpeg',.95));
      return buf;
    }
    try{
      const x=draw(sourceCoat),y=draw(original),z=draw(sourceCoat);
      let changed=0,before=0,after=0,drift=0;
      for(let i=0;i<x.length;i+=4){
        const delta=buf=>Math.max(...[0,1,2].map(k=>Math.abs(x[i+k]-buf[i+k])));
        if(delta(z)>1)drift++;
        if(delta(y)<3)continue;
        changed++;
        const l=buf=>.213*buf[i]+.715*buf[i+1]+.072*buf[i+2];
        if(l(x)<24)before++;if(l(y)<24)after++;
      }
      return {frames:frames.slice(0,2),w,b,changed,before,after,drift,gl:gl.getError()};
    }finally{a.array.set(original);a.needsUpdate=true;}
  },!!process.env.SHOTS);
  if(process.env.SHOTS)frames.forEach((data,i)=>fs.writeFileSync(
    path.join(process.env.SHOTS,(i?'after':'before')+'.jpg'),Buffer.from(data.split(',')[1],'base64')));
  console.log('rear',JSON.stringify(metrics),errors);
  assert(stats.reverse && stats.frames===17 && stats.covered>300000);
  assert(stats.changed===stats.report.changed && stats.before>2500 && stats.after<stats.before*.22);
  assert(stats.altered<.001*stats.covered && stats.maxFrame<80);
  assert(metrics.changed>4000 && metrics.before>1500 && metrics.after<.15*metrics.before);
  assert.equal(metrics.gl+metrics.drift,0);assert.deepEqual(errors,[]);
},async p=>{
  await limitFrames(p,30);
  if(process.env.WALK_MESH)await p.route('**/anim/walk.glb',route=>
    route.request().url().includes('efe37d174752')?route.fulfill({path:process.env.WALK_MESH,contentType:'model/gltf-binary'}):route.continue());
}).catch(e=>{console.error(e);process.exitCode=1;});
