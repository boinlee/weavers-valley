// Start among the garden rigs, then cross into the snow. Matching WebGL
// program IDs alone is insufficient: a different vertex layout can still
// trigger a long driver stall on the first set of fitted eyes and feet.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');

play('efe37d174752','tree',async({p,move,turn,snap,errors})=>{
  const loaded=n=>p.waitForFunction(count=>{
    const t=valley.S.photo.trail;
    return t.cells.size===count && [...t.cells.values()].every(c=>c.hero?.feet && !t.pending.has(c.id));
  },n);
  await loaded(3);
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);
    await move('d','x',34);
    await loaded(5);
    const {rows:report,bytes}=await p.evaluate(async()=>{
      const {S,THREE:T,app:{renderer:r}}=valley,t=S.photo.trail;
      const {softenHorizon}=await import('./js/horizon.js');
      const rows=[],program=m=>r.properties.get(m).currentProgram?.id;
      for(const cell of t.cells.values()){
        const h=cell.hero,m=h.feet.mesh,a=m.geometry.attributes;
        const row={id:cell.id,eyes:!!h.eyes,field:!!h.feet.field,
          color:program(m.material),depth:program(m.customDepthMaterial),
          count:a.position.count};
        for(const [key,active,Type,size] of [['eyePatch',h.eyes,Int16Array,3],['legWeights',h.feet.field,Uint16Array,4]]){
          const attr=a[key];
          if(!attr?.normalized || !(attr.array instanceof Type) ||
             attr.itemSize!==size || attr.count!==row.count)throw Error('Vertex layout changed: '+key);
          if(!active && attr.array.buffer!==t.blankSkin)throw Error('Unshared neutral attribute');
          if(attr.array.some(v=>v!==0)!==!!active)throw Error('Incorrect neutral attribute: '+key);
        }
        rows.push(row);
      }

      // Check that neutral attributes really leave the animal unchanged.
      // Compare each pose with ordinary skinning using the same light,
      // actor fog and framing. Exclude the UI, terrain and other animals.
      const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.01,50);
      scene.fog=new T.FogExp2(0xc8d9ea,.045);
      const sun=new T.DirectionalLight(0xfff6df,1.7);
      sun.position.set(2,3,1);
      scene.add(sun,new T.AmbientLight(0xffffff,1.65));
      const target=new T.WebGLRenderTarget(320,320,{stencilBuffer:true});
      target.texture.colorSpace=T.SRGBColorSpace;
      const last=r.getRenderTarget(),alpha=r.getClearAlpha();
      const draw=()=>{
        r.render(scene,cam);
        const image=new Uint8Array(320*320*4);
        r.readRenderTargetPixels(target,0,0,320,320,image);
        return image;
      };
      try{
        r.setRenderTarget(target);r.setClearAlpha(0);
        for(const row of rows){
          if(row.eyes || row.field)continue;
          const cell=t.cells.get(row.id),h=cell.hero,m=h.feet.mesh;
          const proxy=new T.SkinnedMesh(m.geometry,m.material);
          proxy.skeleton=m.skeleton;proxy.bindMode=m.bindMode;
          proxy.bindMatrix.copy(m.bindMatrix);proxy.bindMatrixInverse.copy(m.bindMatrixInverse);
          proxy.matrixAutoUpdate=false;proxy.matrix.copy(m.matrixWorld);proxy.frustumCulled=false;
          const box=new T.Box3().setFromObject(proxy,true),focus=box.getCenter(new T.Vector3());
          const radius=box.getSize(new T.Vector3()).length()*.55;
          cam.zoom=1/radius;cam.updateProjectionMatrix();
          cam.position.copy(focus).add(new T.Vector3(1.2,1,4));cam.lookAt(focus);
          const anchor={x:focus.x,value:focus.z};
          const copy=m.material.clone();
          proxy.material=copy;
          softenHorizon(proxy,anchor,true,h.sight);
          scene.add(proxy);
          const ref=draw();
          // The live material reads the actual walker location. Temporarily
          // place its fog origin by the test camera for this frozen pose.
          const {x,value}=t.horizon;
          try{
            t.horizon.x=anchor.x;t.horizon.value=anchor.value;
            proxy.material=m.material;
            const live=draw();
            let changed=0,pixels=0;
            for(let i=0;i<live.length;i+=4){
              if(ref[i+3])pixels++;
              if(Math.max(...[0,1,2,3].map(k=>Math.abs(ref[i+k]-live[i+k])))>1)changed++;
            }
            Object.assign(row,{changed,pixels});
          }finally{
            t.horizon.x=x;t.horizon.value=value;
            scene.remove(proxy);copy.dispose();
          }
        }
      }finally{r.setRenderTarget(last);r.setClearAlpha(alpha);target.dispose();}
      return {rows,bytes:t.blankSkin.byteLength};
    });
    console.log('programs',JSON.stringify({report,bytes}));
    assert(bytes>0 && bytes<=262144);
    assert.equal(report.length,5);
    assert.equal(report.filter(r=>r.eyes && r.field).length,2);
    for(const k of ['color','depth']){
      assert(report.every(row=>Number.isInteger(row[k])));
      assert.equal(new Set(report.map(row=>row[k])).size,1);
    }
    for(const row of report.filter(r=>!r.eyes && !r.field)){
      assert(row.pixels>1000 && row.changed===0);
    }
    await turn(Math.PI/2);await snap('back');
    await move('w','x',.6);await snap('home');
    assert.equal(await p.evaluate(()=>valley.S.photo.id),'efe37d174752');
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
