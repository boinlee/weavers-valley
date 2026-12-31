// Inspect a fresh copy of the recorded mesh: do not seek the player's
// ping-pong action, which may already be on its return leg.
const {play}=require('./mesh_play.cjs'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
play('db4d96dfd79d','pass',async({p,errors})=>{
  const {report,shots}=await p.evaluate(async save=>{
    const {S,THREE:T,app:{renderer}}=valley,h=S.photo.hero,actor=h.a;
    const {gltf}=await import('./js/world.js');
    const {alignMeshClip}=await import('./js/studio.js');
    const {fitEyes,poseEyes}=await import('./js/eyes.js');
    const {headBalance}=await import('./js/headbalance.js');
    const base='api/worlds/'+S.photo.id+'/';
    const g=await gltf.parseAsync(await (await fetch(base+actor.mesh)).arrayBuffer(),base);
    let mesh;g.scene.traverse(o=>{if(o.isSkinnedMesh)mesh=o;});
    const geo=mesh.geometry;geo.computeBoundingBox();
    const eyes=fitEyes(g.scene,actor),balance=headBalance(mesh,eyes);
    if(!balance || !h.feet.balance)throw Error('Head balance was not installed');
    if(headBalance(mesh,{...eyes,open:null}) || headBalance(mesh,{...eyes,anchors:[]}))
      throw Error('Unconfirmed eye pair corrected');
    const scene=new T.Scene(),light=new T.DirectionalLight(0xfff3de,1.38);
    light.position.set(1,2,1);
    scene.add(g.scene,new T.AmbientLight(0xffffff,2.1),light);
    scene.background=new T.Color(0x97b8bf);
    const mixer=new T.AnimationMixer(g.scene),clip=g.animations[0];
    alignMeshClip(clip,actor,h.fps);
    const action=mixer.clipAction(clip);
    action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play();
    const shots={},report={links:balance.joints.length,frames:0,raw:0,following:0,changed:0,tilt:eyes.tilt,
      feet:0,eyes:0,restore:0,strain:0,long:0,samples:0,motion:0,worst:[],first:[],released:0,slopes:0,tiltError:0};
    const [i,j]=eyes.anchors,p=new T.Vector3(),q=new T.Vector3();
    const pos=geo.attributes.position,{min,max}=geo.boundingBox,H=max.y-min.y;
    const index=geo.index.array,raw=new Float64Array(pos.count*3),live=new Float64Array(pos.count*3);
    const width=570,height=490,camera=new T.PerspectiveCamera(35,width/height,.01,20);
    const target=new T.WebGLRenderTarget(width,height),last=renderer.getRenderTarget();
    target.texture.colorSpace=T.SRGBColorSpace;
    function draw(key,angle){
      if(!save)return;
      camera.position.set(Math.sin(angle)*3.14,.69,Math.cos(angle)*3.14);
      camera.lookAt(.15,.16,.22);
      const pixels=new Uint8Array(width*height*4);
      renderer.setRenderTarget(target);renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d'),im=ctx.createImageData(width,height);
      for(let y=0;y<height;y++)im.data.set(pixels.subarray(y*4*width,(y+1)*4*width),(height-y-1)*4*width);
      ctx.putImageData(im,0,0);shots[key]=canvas.toDataURL('image/png').split(',')[1];
    }
    const observe=()=>{
      mesh.getVertexPosition(i,p);mesh.getVertexPosition(j,q);
      return 180/Math.PI*Math.asin((q.y-p.y)/p.distanceTo(q));
    };
    let previous;
    try{
      for(let k=0;k<=4*(actor.track.length-1);k++){
        const time=k/(4*h.fps);
        mixer.setTime(time);scene.updateMatrixWorld(true);mesh.skeleton.update();
        poseEyes(eyes,time,h.span);
        const before=observe(),dist=p.distanceTo(q);
        report.raw=Math.max(report.raw,Math.abs(before));
        if(k===12){draw('before',0);draw('before-side',.81);}
        const full=k%4===0;
        if(full)for(let v=0;v<pos.count;v++)mesh.getVertexPosition(v,p).toArray(raw,3*v);
        balance.blend=1;balance.pose(true,1/48);
        scene.updateMatrixWorld(true);mesh.skeleton.update();
        const after=observe();
        if(k===8 || k===16 || k===24)draw('follow-'+k/4,0);
        if(k===12){draw('after',0);draw('after-side',.81);draw('rear',-2.23);}
        if(k%4===0)report.first.push([k/4,+before.toFixed(2),+after.toFixed(2),eyes.lid.value]);
        report.eyes=Math.max(report.eyes,Math.abs(p.distanceTo(q)-dist));
        report.motion=Math.max(report.motion,Math.abs(after-(previous??after)));
        previous=after;
        if(Math.abs(before-after)>.01)report.changed++;
        report.following=Math.max(report.following,Math.abs(after));
        if(full){
          for(let v=0;v<pos.count;v++){
            mesh.getVertexPosition(v,p).toArray(live,3*v);q.fromArray(raw,3*v);
            if(pos.getY(v)<min.y+.38*H)report.feet=Math.max(report.feet,p.distanceTo(q));
          }
          const length=(data,a,b)=>p.fromArray(data,3*a).distanceTo(q.fromArray(data,3*b));
          for(let v=0;v<index.length;v++){
            const a=index[v],b=index[v%3===2?v-2:v+1];
            const l=length(raw,a,b);if(l<H*.0015)continue;
            const strain=Math.abs(length(live,a,b)/l-1);
            if(strain>report.strain){report.strain=strain;report.worst=[k/4,a,b,pos.getY(a),pos.getY(b),l];}
            if(strain>.2)report.long++;
            report.samples++;
          }
        }
        balance.restore();scene.updateMatrixWorld(true);mesh.skeleton.update();
        if(full)for(let v=0;v<pos.count;v++){
          const d=mesh.getVertexPosition(v,p).distanceTo(q.fromArray(raw,3*v));
          report.restore=Math.max(report.restore,d);
        }
        if(k===12){
          // Ease out on release, never accumulate a second correction.
          let last=Infinity;
          for(let t=0;t<36;t++){
            balance.pose(false,1/60);
            const angle=Math.abs(balance.angle);
            if(angle>last+1e-6)throw Error('Release increased the correction');
            last=angle;
            balance.restore();scene.updateMatrixWorld(true);
          }
          report.released=Math.abs(observe()-before);
          // Check the same action with the whole animal leaning on a
          // grade. The correction follows world up, including on return.
          const worldTilt=()=>{
            mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
            mesh.getVertexPosition(j,q).applyMatrix4(mesh.matrixWorld);
            return Math.asin((q.y-p.y)/p.distanceTo(q));
          };
          for(const yaw of [0,1.7,Math.PI,-.83])for(const slope of [-.22,.22]){
            scene.rotation.set(.05,yaw,slope,'YXZ');scene.updateMatrixWorld(true);
            const tilt=worldTilt();balance.blend=1;balance.pose(true,1/30);
            scene.updateMatrixWorld(true);
            const corrected=worldTilt();
            if(Math.abs(corrected)>Math.abs(tilt)+1e-6)throw Error('Tilt grew on a grade');
            if(Math.abs(balance.angle)>.001)report.slopes++;
            report.tiltError=Math.max(report.tiltError,Math.abs(corrected-tilt-balance.angle));
            balance.restore();
          }
          scene.rotation.set(0,0,0);scene.updateMatrixWorld(true);
        }
        report.frames++;
      }
    }finally{renderer.setRenderTarget(last);target.dispose();geo.dispose();mesh.material.dispose();mesh.skeleton.dispose();}
    return {report,shots};
  },!!process.env.SHOTS);
  for(const [key,img] of Object.entries(shots))fs.writeFileSync(path.join(process.env.SHOTS,key+'.png'),Buffer.from(img,'base64'));
  console.log('pose',JSON.stringify(report));
  assert(report.frames>=17 && report.samples>1000);
  assert(report.eyes<1e-5 && report.feet<1e-5 && report.restore<1e-6 && report.released<1e-6);
  assert(report.strain<.7 && report.long<report.samples*.0002);
  assert(report.motion<6 && report.tiltError<1e-5);
  if(report.raw>45){
    assert(report.slopes>=4 && report.changed>=10 && report.following<report.raw-10);
    assert(report.following<=(report.tilt?Math.min(.7,Math.max(.5,report.tilt)):.56)*180/Math.PI+.1);
  }else if(report.raw<19)assert.equal(report.changed,0);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
