// Draw live legs as colour, shadow depth and CPU-skinned geometry in the
// same pose. A fourth pass without foot placement checks that this pose
// would actually catch a missing correction in either renderer.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');

play('db4d96dfd79d','pass',async({p,errors})=>{
  await p.keyboard.press('e');
  await p.keyboard.down('Shift');
  await p.keyboard.down('d');
  try{
    await p.waitForFunction(()=>{
      const r=valley.S.photo.hero.feet;
      if(!r.field)throw Error('No leg weights for this clip');
      const {min,max}=r.mesh.geometry.boundingBox;
      return r.blend>.96 && r.feet.some(f=>f.offset.length()>.065*(max.y-min.y));
    },null,{timeout:6500});
    const {stats,shots}=await p.evaluate(save=>{
      const {THREE:T,S,app:{renderer}}=valley,hero=S.photo.hero,r=hero.feet,m=r.mesh;
      const {geometry:g,material,skeleton}=m;
      const {min,max}=g.boundingBox,h=max.y-min.y,n=g.attributes.position.count;
      const {legWeights:w}=g.attributes;
      const stats={covered:0,mixed:0,soleError:0,upper:0,views:[]},shots={};
      for(let j=0;j<n;j++){
        let sum=0,used=0;
        for(let k=0;k<4;k++){
          const weight=w.getComponent(j,k);
          if(!Number.isFinite(weight)||weight<0)throw Error('Invalid leg weight');
          sum+=weight;if(weight>0)used++;
        }
        if(sum>1.00001)throw Error('Double counted step');
        if(used)stats.covered++;
        if(used>1)stats.mixed++;
        if(used && g.attributes.position.getY(j)>min.y+h*.5)stats.upper++;
      }
      for(const [k,f] of r.feet.entries())for(const j of f.points){
        stats.soleError=Math.max(stats.soleError,1-w.getComponent(j,k));
      }

      // The extra mesh references the same live skeleton and material,
      // without reparenting the actor or touching its animation clock.
      const scene=new T.Scene(),proxy=new T.SkinnedMesh(g,material);
      proxy.skeleton=skeleton;
      proxy.bindMatrix.copy(m.bindMatrix);
      proxy.bindMatrixInverse.copy(m.bindMatrixInverse);
      proxy.matrixAutoUpdate=false;proxy.matrix.copy(m.matrixWorld);
      const cpu=new T.BufferGeometry(),v=new T.Vector3();
      const pos=new T.BufferAttribute(new Float32Array(n*3),3);
      cpu.setIndex(g.index.clone());cpu.setAttribute('position',pos);
      const baked=new T.Mesh(cpu,new T.MeshBasicMaterial({side:material.side}));
      baked.matrixAutoUpdate=false;baked.matrix.copy(m.matrixWorld);
      proxy.frustumCulled=baked.frustumCulled=false;
      scene.add(proxy,baked,new T.AmbientLight(0xffffff,2.15));
      const light=new T.DirectionalLight(0xfff0d7,1.7);
      light.position.set(-2,3,1);scene.add(light);
      const width=640,height=420,size=r.height;
      const cam=new T.OrthographicCamera(-.61*size,.61*size,.4*size,-.4*size,.01,5*size);
      const focus=new T.Vector3().lerpVectors(min,max,.5);
      focus.y=min.y+.245*h;focus.applyMatrix4(m.matrixWorld);
      const target=new T.WebGLRenderTarget(width,height),prev=renderer.getRenderTarget();
      target.texture.colorSpace=T.SRGBColorSpace;
      const clear=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
      function draw(use,label){
        baked.visible=!use;proxy.visible=!!use;proxy.material=use||material;
        renderer.render(scene,cam);
        const data=new Uint8Array(width*height*4);
        renderer.readRenderTargetPixels(target,0,0,width,height,data);
        if(save && label){
          const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
          const ctx=canvas.getContext('2d'),im=ctx.createImageData(width,height);
          for(let y=0;y<height;y++)im.data.set(data.subarray(y*4*width,(y+1)*4*width),(height-y-1)*4*width);
          ctx.putImageData(im,0,0);shots[label]=canvas.toDataURL().split(',')[1];
        }
        return new Uint32Array(data.buffer);
      }
      try{
        renderer.setRenderTarget(target);renderer.setClearColor(0,0);
        for(const [i,side] of [[1,0,.12],[-.15,.14,1]].entries()){
          cam.position.fromArray(side).transformDirection(m.matrixWorld).multiplyScalar(size*2).add(focus);
          cam.lookAt(focus);
          const colour=draw(material,'walk-'+i),shadow=draw(m.customDepthMaterial);
          for(let j=0;j<n;j++)m.getVertexPosition(j,v).toArray(pos.array,3*j);
          pos.needsUpdate=true;
          const actual=draw(null,'cpu-'+i);
          for(let j=0;j<n;j++)T.SkinnedMesh.prototype.getVertexPosition.call(m,j,v).toArray(pos.array,3*j);
          pos.needsUpdate=true;
          const raw=draw(null);
          let pixels=0,visible=0,depth=0,control=0;
          for(let j=0;j<actual.length;j++){
            const on=!!actual[j];
            if(on)pixels++;
            if(on!==!!colour[j])visible++;
            if(on!==!!shadow[j])depth++;
            if(on!==!!raw[j])control++;
          }
          stats.views.push({pixels,visible,depth,control});
        }
      }finally{
        renderer.setRenderTarget(prev);renderer.setClearColor(clear,alpha);
        target.dispose();cpu.dispose();baked.material.dispose();
      }
      return {stats,shots};
    },!!process.env.SHOTS);
    console.log(JSON.stringify(stats));
    for(const [name,data] of Object.entries(shots))fs.writeFileSync(path.join(process.env.SHOTS,name+'.png'),Buffer.from(data,'base64'));
    assert(stats.covered>1000 && stats.mixed>40 && stats.soleError<.00001 && stats.upper===0);
    for(const row of stats.views){
      assert(row.pixels>10000 && row.control>400);
      assert(row.visible<row.pixels*.001 && row.depth<row.pixels*.001);
    }
    assert.deepEqual(errors,[]);
  }finally{await p.keyboard.up('d');await p.keyboard.up('Shift');}
},async p=>{
  await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
