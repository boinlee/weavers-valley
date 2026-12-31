// Render both sides of the skinned head in the browser. Compare the same
// pose and light before and after fitting, including the blink endpoint.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
play('db4d96dfd79d','pass',async({p,errors,snap})=>{
  const {stats,shots}=await p.evaluate(async save=>{
    const {S,THREE:T,app:{renderer}}=valley,h=S.photo.hero,a=h.a;
    const {gltf}=await import('./js/world.js');
    const {fitEyes,poseEyes}=await import('./js/eyes.js');
    const base='api/worlds/'+S.photo.id+'/';
    const g=await gltf.parseAsync(await (await fetch(base+a.mesh)).arrayBuffer(),base);
    let m;g.scene.traverse(o=>{if(o.isSkinnedMesh)m=o;});
    const report=h.o.children[0].userData.eyes;
    if(!report)throw Error('Missing live eye surface');
    const mat=m.material.clone(),geo=m.geometry;
    const old=geo.attributes.color.array.slice();
    const eyes=fitEyes(g.scene,a),patch=geo.attributes.eyePatch;
    const scene=new T.Scene(),light=new T.DirectionalLight(0xfff3de,1.38);
    light.position.set(1,2,1);
    scene.add(g.scene,new T.AmbientLight(0xffffff,2.1),light);
    scene.background=new T.Color(0x97b8bf);
    const mixer=new T.AnimationMixer(g.scene);mixer.clipAction(g.animations[0]).play();
    mixer.setTime(0);scene.updateMatrixWorld(true);m.skeleton.update();
    const vertices=[],faces=geo.index.array,adj=[];
    for(let i=0;i<patch.count;i++)if(patch.getZ(i)){
      adj[i]=[];vertices.push(i);
    }
    for(let i=0;i<faces.length;i+=3)for(let j=0;j<3;j++){
      const k=faces[i+j],l=faces[i+(j+1)%3];
      if(adj[k] && adj[l]){adj[k].push(l);adj[l].push(k);}
    }
    const groups=[],visited=new Set();
    for(const i of vertices)if(!visited.has(i)){
      const ids=[i];visited.add(i);
      for(const j of ids)for(const k of adj[j])if(!visited.has(k)){visited.add(k);ids.push(k);}
      groups.push(ids);
    }
    const width=500,height=420,cam=new T.PerspectiveCamera(33,width/height,.01,20);
    const target=new T.WebGLRenderTarget(width,height),prev=renderer.getRenderTarget();
    target.texture.colorSpace=T.SRGBColorSpace;
    const stats={report,groups:[],lids:[],untouched:true},shots={};
    function draw(label){
      const rgba=new Uint8Array(width*height*4);
      renderer.setRenderTarget(target);renderer.render(scene,cam);
      renderer.readRenderTargetPixels(target,0,0,width,height,rgba);
      if(save){
        const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
        const ctx=canvas.getContext('2d'),im=ctx.createImageData(width,height);
        for(let y=0;y<height;y++)im.data.set(rgba.subarray(y*4*width,(y+1)*4*width),(height-y-1)*4*width);
        ctx.putImageData(im,0,0);shots[label]=canvas.toDataURL('image/png').split(',')[1];
      }
      return rgba;
    }
    try{
      const current=m.material;
      for(const [side,group] of groups.entries()){
        const c=new T.Vector3(),q=new T.Vector3(),dir=new T.Vector3();
        for(const j of group){
          c.add(m.getVertexPosition(j,q).applyMatrix4(m.matrixWorld));
          dir.add(q.fromBufferAttribute(geo.attributes.normal,j).transformDirection(m.matrixWorld));
        }
        c.divideScalar(group.length);dir.normalize();
        cam.position.copy(c).addScaledVector(dir,1.12);cam.lookAt(c);
        m.material=mat;const before=draw('before-'+side);
        m.material=current;poseEyes(eyes,0,h.span);const after=draw('after-'+side);
        poseEyes(eyes,h.span,h.span);const end=draw('end-'+side);
        let changed=0,dark=0,last=0,outside=0;
        for(let i=0;i<after.length;i+=4){
          const diff=Math.abs(after[i+1]-before[i+1]);
          if(diff>5){
            changed++;
            if(before[i+1]>125 && after[i+1]<100)dark++;
            if(Math.hypot((i/4)%width-width/2,Math.floor(i/4/width)-height/2)>115)outside++;
          }
          if(Math.abs(end[i+1]-after[i+1])>10)last++;
        }
        stats.groups.push({side,vertices:group.length,changed,dark,last,outside});
        if(save && side===0){
          poseEyes(eyes,0,h.span);
          const start=cam.position.clone();
          cam.position.copy(start).addScaledVector(dir,1.46);cam.position.y-=.39;
          cam.lookAt(c.clone().setY(c.y-.39));
          draw('neck');
        }
      }
      for(let i=0;i<a.track.length;i++){
        poseEyes(eyes,i/(a.track.length-1)*h.span,h.span);
        stats.lids.push(+eyes.lid.value.toFixed(4));
      }
      // A frozen stride must not leave the eyelids shut. Running
      // again must not snap them shut on the first moving frame.
      if(eyes.open){
        for(let j=0;j<20;j++)poseEyes(eyes,h.span,h.span,1/60,true);
        stats.rest=eyes.lid.value;
        poseEyes(eyes,h.span,h.span,1/60,false);
        stats.resume=eyes.lid.value;
      }
      stats.bytes=patch.array.byteLength;
      stats.untouched=old.every((v,i)=>v===geo.attributes.color.array[i]);
    }finally{
      renderer.setRenderTarget(prev);target.dispose();mat.dispose();m.material.dispose();m.skeleton.dispose();geo.dispose();
    }
    return {stats,shots};
  },!!process.env.SHOTS);
  for(const [key,img] of Object.entries(shots))fs.writeFileSync(path.join(process.env.SHOTS,key+'.png'),Buffer.from(img,'base64'));
  console.log('eyes',JSON.stringify(stats));
  await p.keyboard.press('i');await p.waitForTimeout(300);await snap('survey');
  const evidence=await p.locator('#surveyMade').textContent();
  assert.match(evidence,/눈동자|반대쪽 눈/);
  if(stats.report.support)assert((await p.locator('#surveyFit').textContent()).includes(stats.report.support+'장에서 눈동자'));
  if(stats.report.support)assert(stats.rest===1 && stats.resume>.9);
  assert.equal(stats.groups.length,2);
  assert(stats.untouched && stats.groups.every(g=>g.changed>100 && g.dark>80 && !g.outside));
  if(stats.lids.at(-1)===0)assert(stats.groups.every(g=>g.last>500));
  else assert(stats.groups.every(g=>g.last===0));
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
