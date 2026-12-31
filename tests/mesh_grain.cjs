// Hold game time for three successive renders. Only the recovered surface
// signal changes. No screenshot alignment or image resampling is necessary.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const tree=process.env.WORLD==='efe37d174752';
play('e0124fb3fdbd',tree?'tree':'swing',async({p,move,tilt,turn,snap,errors,state})=>{
  const info=await p.evaluate(async()=>{
    const {S}=valley,t=S.photo.trail,g=t.base.terrain;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {grainFor}=await import('./js/grain.js');
    const d=t.base.info.landscape;
    const grain=d.grain;
    const invalid=[{...grain,frames:grain.frames.slice().reverse()},
      {...grain,patches:grain.patches.slice(0,1)},
      {...grain,size:[9000,8000]},
      {...grain,patches:grain.patches.map(a=>({...a,values:'!'.repeat(a.values.length)}))}];
    if(invalid.some(record=>grainFor({...d,grain:record})))throw Error('Invalid finish accepted');
    const plain=new Terrain({...d,grain:undefined},t.vision);
    const wall=a=>a.group.children.find(m=>m.name==='Rock, fence and trunk surfaces');
    const equal=(a,b)=>a.length===b.length && a.every((v,i)=>v===b[i]);
    const same=(a,b)=>equal(a.geometry.attributes.position.array,b.geometry.attributes.position.array);
    const result={same:same(wall(g),wall(plain)) && same(g.surface,plain.surface)
       && equal(g.collision.geometry.attributes.position.array,plain.collision.geometry.attributes.position.array),
      base:0,adjacent:0,other:0,released:0,patches:grain.patches.length,style:grain.style};
    if(wall(plain).material.userData.grain)throw Error('Fallback material was not plain');
    plain.dispose();
    const atlas=grainFor(d);
    atlas.texture.addEventListener('dispose',()=>result.released++);
    for(const {cell} of t.slots.values()){
      const model=wall(cell.terrain);
      const tag=model.geometry.attributes.woodLane;
      const vals=tag?.array||[];
      const group=cell===t.base?'base':'adjacent';
      result[group]+=vals.filter(x=>x>0).length;
      if(model.material.userData.grain?.texture!==atlas.texture)result.other++;
      if(!vals.some(x=>x===0) || vals.some(x=>x>4))throw Error('Missing untreated faces');
    }
    const next=extension(t.base,2,3).create().info.landscape;
    const copy=new Terrain(next,t.vision);
    copy.dispose();
    // Two consumers can share a texture. Only the last owner releases it.
    const isolated={...d,grain:structuredClone(grain)};
    const individual=grainFor(isolated);
    let count=0;
    individual.texture.addEventListener('dispose',()=>count++);
    const a=new Terrain(isolated,t.vision),b=new Terrain(isolated,t.vision);
    a.dispose();if(count)throw Error('Destroyed a live texture');
    b.dispose();if(count!==1)throw Error('Atlas not released exactly once');
    return result;
  });
  console.log('setup',info);
  assert(info.same && info.base>300 && info.adjacent>600 && !info.other && !info.released);
  async function inspect(name,mode){
    const metrics=await p.evaluate(mode=>{
      const {app:{renderer,camera},S}=valley;
      const t=S.photo.trail,controls=new Map(),gl=renderer.getContext();
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      for(const mesh of t.active.terrain.group.children){
        const record=mesh.material?.userData.grain;
        if(record && ((mesh===t.active.terrain.surface)===(mode==='deck')))controls.set(record.amount,record.amount.value);
      }
      if(!controls.size)throw Error('No surface control '+mode);
      const sample=on=>{
        for(const [uniform,original] of controls)uniform.value=on?original:0;
        renderer.render(t.scene,camera);
        const frame=new Uint8Array(w*h*4);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,frame);
        return frame;
      };
      const a=sample(true),b=sample(false),c=sample(true);
      const result={w,h,changed:0,delta:0,peak:0,drift:0,invalid:gl.getError()};
      for(let i=0;i<a.length;i+=4){
        const m=Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])));
        if(a[i]!==c[i] || a[i+1]!==c[i+1] || a[i+2]!==c[i+2])result.drift++;
        if(m>=2){result.delta+=m;result.changed++;}
        result.peak=Math.max(result.peak,m);
      }
      result.mean=+(result.delta/Math.max(1,result.changed)).toFixed(2);
      return result;
    },mode);
    console.log(name,JSON.stringify(metrics));
    await snap(name);
    assert(metrics.changed>450 && !metrics.invalid && !metrics.drift);
  }
  await p.keyboard.press('v');
  if(tree){
    await move('w','z',-5.53);
    await tilt(-.51);await inspect('bark','solid');
    await tilt(.51);
  }else{
    await tilt(-.89);await inspect('planks','deck');await tilt(.89);
    const z=await p.evaluate(()=>valley.S.photo.trail.active.terrain.landmarks.find(m=>m.kind==='fence'&&m.a.x>0).a.z);
    await p.keyboard.down('Shift');
    try{await move('w','z',z+1.27);}finally{await p.keyboard.up('Shift');}
    await turn(-1.05);await tilt(-.18);await inspect('fence','solid');
    await tilt(.18);await turn(1.05);
  }
  console.log('end',await state(),errors);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
