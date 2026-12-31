// Sample actual WebGL materials where four patches meet. The two columns
// of each strip are 5 mm apart on the ground, even in the far view.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const sign=Number(process.env.SIDE||1);
play('efe37d174752','pass',async({p,state,snap,errors})=>{
  const {walk,turn,pose}=await phone(p,state,snap);
  await p.evaluate(()=>{
    const t=valley.S.photo.trail,u=t.sky.material.uniforms;
    const q=window.skyCorner={frames:0,four:0,mismatch:0,peak:0};
    function check(){
      if(valley.S.photo?.trail!==t)return;
      const row=t.lightPosition,col=t.lightColumn;
      const x=Math.floor(col),z=Math.floor(row);
      q.frames++;
      if(u.crossing.value>0 && u.blend.value>0){
        q.four++;
        for(const [slot,i,j] of [[u.a,x,z],[u.b,x,z+1],[u.sideA,x+1,z],[u.sideB,x+1,z+1]]){
          const expected=t.columns.get(i)?.get(j)?.cell.r.sky;
          if(!expected?.isTexture || slot.value!==expected || expected.image.width<2)q.mismatch++;
        }
      }
      let bytes=0;
      for(const cell of t.cells.values())bytes+=cell.r.sky?.image.data?.byteLength??0;
      q.peak=Math.max(q.peak,bytes);
      requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  });
  const go=(x,z)=>walk(sign*x,z,true),spin=a=>turn(sign*a);
  const half=Math.PI/2;
  await go(-.36*sign,2.38);
  await go(9.4,2.38);await spin(-half);
  await go(20.03,2.4);await go(24.68,2.3);await spin(half);
  await go(24.68,-6.5);await spin(-half);
  await go(28.76,-6.48);await spin(-Math.PI);
  await go(28.76,-2.57);await pose('rock');
  await spin(half);await pose('south');
  await p.locator('#bView').tap();await p.waitForTimeout(580);await snap('eye');
  await p.waitForFunction(side=>{
    const t=valley.S.photo.trail;
    return t.columns.get(side)?.size===3 && t.slots.size===3;
  },sign);
  const scan=async tag=>{
    const checks=await p.evaluate(side=>{
      const {app:{renderer},THREE:T,S}=valley,t=S.photo.trail;
      const scene=new T.Scene(),base=t.zero,stats=[];
      const ambient=new T.AmbientLight(0xffffff,2.25);
      scene.add(ambient);
      scene.fog=t.scene.fog.clone();
      const names=[],near=new T.Group(),distant=new T.Group();
      const v=t.valley,focus=v.uniforms.focus,original=focus.value.clone();
      scene.add(near,distant);
      for(const {cell,group,row,col} of t.allSlots()){
        const mesh=cell.terrain.surface.clone();
        mesh.position.copy(group.position);mesh.receiveShadow=false;
        names.push([col,row,cell.terrain.biome]);
        near.add(mesh);
        const hill=v.canopy.tiles.get(col+','+row)?.land;
        if(hill){
          const copy=hill.clone();
          copy.visible=true;copy.receiveShadow=false;distant.add(copy);
        }
      }
      const w=16,h=640;
      const target=new T.WebGLRenderTarget(w,h);
      target.texture.colorSpace=T.SRGBColorSpace;
      const camera=new T.OrthographicCamera(-.04,.04,10, -10,.1,56);
      const rgba=new Uint8Array(w*h*4);
      const prior=renderer.getRenderTarget(),a=renderer.getClearAlpha();
      const shadow=renderer.shadowMap,auto=shadow.autoUpdate,pending=shadow.needsUpdate;
      const statsFor=(axis,depth,density,x,z)=>{
        scene.fog.density=density;
        const far=depth>25;
        near.visible=!far;distant.visible=far;
        // Place the inspected strip in the middle of the distant LOD's
        // visible band. Only this diagnostic camera and uniform move.
        if(far)focus.value.set(axis==='X'?x-28*side:x,axis==='X'?z:z-28);
        camera.up.set(axis==='X'?0:1,0,axis==='X'?-1:0);
        camera.position.set(base.x+x,base.y+depth,base.z+z);
        camera.lookAt(base.x+x,base.y,base.z+z);
        renderer.setRenderTarget(target);renderer.render(scene,camera);
        renderer.readRenderTargetPixels(target,0,0,w,h,rgba);
        const pixels=[];
        for(let i=0;i<h;i++){
          const k=(i*w+w/2)*4;
          if(rgba[k-1]<250||rgba[k+3]<250)continue;
          const delta=j=>Math.max(...[0,1,2].map(c=>Math.abs(rgba[j+c]-rgba[j+c-4])));
          pixels.push(delta(k));
        }
        pixels.sort((a,b)=>a-b);
        const n=pixels.length;
        stats.push({axis,x,z,depth,density,n,median:pixels[n>>1],p95:pixels[Math.floor(n*.95)],
          max:pixels[n-1],over:pixels.filter(v=>v>2).length,avg:+(pixels.reduce((a,b)=>a+b,0)/n).toFixed(3)});
      };
      try{
        shadow.autoUpdate=shadow.needsUpdate=false;
        renderer.setClearAlpha(0);
        for(const depth of [10,22,33])for(const density of [0,t.scene.fog.density]){
          statsFor('X',depth,density,29*side,0);
          statsFor('Z',depth,density,29*side,-12);
          statsFor('Z',depth,density,29*side,12);
        }
      }finally{
        focus.value.copy(original);
        renderer.setRenderTarget(prior);renderer.setClearAlpha(a);target.dispose();
        shadow.autoUpdate=auto;shadow.needsUpdate=pending;
      }
      return {names,stats};
    },sign);
    console.log('scan-'+tag,JSON.stringify(checks));
    return checks.stats;
  };
  const samples=await scan('spur');
  await spin(Math.PI);await snap('north');
  await p.locator('#bView').tap();await p.waitForTimeout(580);
  if(!process.env.SHORT){
    await go(28.76,-6.46);await spin(-half);await go(33.32,-6.5);await pose('east');
    await spin(half);await go(33.32,-11.94);await pose('corner');await go(33.32,-16.25);
    await spin(Math.PI);await pose('back');await go(33.32,-6.5);
    await spin(-half);await go(24.68,-6.5);await pose('west');
    await spin(half);await go(24.68,2.31);await go(28.76,2.3);await spin(-Math.PI);
    await go(28.76,-2.57);await pose('return');
    samples.push(...await scan('back'));
    await go(28.76,-6.5);await spin(half);await go(24.68,-6.5);await spin(half);
    await go(24.68,2.4);
    if(process.env.SLOPE_TRACE)await p.evaluate(()=>{
      const t=valley.S.photo.trail,h=t.companion,raw=h.guide.advance;
      const log=window.descend={start:h.pos.clone().sub(t.zero).toArray(),size:h.size,frames:[],trail:[]};
      h.guide.advance=function(q,to,dt,speed,stop,person){
        const v=person.clone().sub(t.zero),a=to.clone().sub(t.zero);
        log.frames.push([...v.toArray(),...a.toArray(),dt,stop]);
        const result=raw.apply(this,arguments);
        const goal=this.goal?.clone().sub(t.zero);
        log.trail.push([q.x-t.zero.x,q.z-t.zero.z,goal?.x,goal?.z,this.points.length]);
        return result;
      };
    });
    await go(12.51,2.4);await go(.19,2.4);await pose('home');
    if(process.env.SLOPE_TRACE)require('node:fs').writeFileSync(process.env.SLOPE_TRACE,
      JSON.stringify(await p.evaluate(()=>window.descend)));
  }
  const q=await p.evaluate(()=>skyCorner);
  console.log('junction',JSON.stringify(q));
  assert(q.four>10 && q.mismatch===0);
  const m=await p.evaluate(()=>run);
  console.log('tour',JSON.stringify(m),errors);
  assert.deepEqual(errors,[]);
  assert(samples.every(v=>v.n>450));
  if(!process.env.BEFORE){
    assert(samples.every(v=>v.p95<=1 && v.max<=2));
    assert.equal(m.hidden+m.waiting+m.blocked+m.lowBlocked+m.armSkips,0);
  }
},async p=>{
  if(process.env.BEFORE)await p.route('**/js/*.js*',route=>{
    const name=new URL(route.request().url()).pathname.split('/').at(-1);
    const path=require('node:path').join(process.env.BEFORE,name);
    if(require('node:fs').existsSync(path))return route.fulfill({path,contentType:'application/javascript'});
    return route.continue();
  });
  await p.setViewportSize({width:390,height:844});await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
