// Check the measured front separately from the inferred back. Walk up
// through the stone arch and inspect the same material from both sides.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','outcrop',async({p,move,tilt,turn,snap,errors,state})=>{
  const stats=await p.evaluate(async()=>{
    const {S}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {sandstone}=await import('./js/sandstone.js');
    const d=t.base.info.landscape,o=d.outcrops[0],g=t.base.terrain;
    const wall=a=>a.group.getObjectByName('Rock, fence and trunk surfaces');
    const finish=wall(g).material.userData.sandstone;
    // The same frames now also shape the remote pass. Isolate the
    // stone colour evidence while preserving the independent survey.
    if(sandstone({...d,frames:[]}))throw Error('Unverified frames');
    const unpainted=structuredClone(d);
    // Heights, matched pairs and lip depth also drive the silhouette.
    // Invalidate only the foot pigment to disable the material.
    for(const entry of unpainted.outcrops)for(const row of entry.profile)row[3]=256;
    const bare=new Terrain(unpainted,t.vision);
    const same=(a,b)=>a.length===b.length && a.every((v,i)=>v===b[i]);
    const positions=mesh=>mesh.geometry.attributes.position.array;
    const result={tones:finish.tones,base:same(positions(wall(g)),positions(wall(bare))),
      collision:same(positions(g.collision),positions(bare.collision)),front:0,back:0,
      ledge:o.profile.length,rift:0,neighbours:0,observed:0};
    if(wall(bare).material.userData.sandstone)throw Error('Unverified material');
    bare.dispose();
    const missing=structuredClone(o);
    missing.relief.hits.fill(0);
    if(sandstone({...d,outcrops:[missing]}))throw Error('Missing support');
    const mark=g.landmarks.find(a=>a.kind==='outcrop');
    const mask=wall(g).geometry.attributes.sandstone;
    const start=mask.count-mark.faces*3;
    for(let j=0;j<o.profile.length-1;j++){
      for(let band=0;band<10;band++)for(let k=0;k<6;k++){
        const v=mask.getX(start+60*j+6*band+k);
        if(band<5){result.front++;if(v!==0)result.rift++;}
        if(band>=6 && band<=8){result.back++;if(v!==1)result.rift++;}
      }
    }
    for(const [row,col] of [[1,0],[0,1],[-1,0]]){
      const data=extension(t.base,row,col).create().info.landscape,other=new Terrain(data,t.vision);
      if(other.landmarks.some(m=>m.observed) || data.outcrops)result.observed++;
      if(JSON.stringify(wall(other).material.userData.sandstone?.tones)===JSON.stringify(result.tones))
        result.neighbours++;
      other.dispose();
    }
    return result;
  });
  console.log('tags',JSON.stringify(stats));
  assert(stats.base && stats.collision && !stats.observed && stats.neighbours===3);
  assert(stats.front && stats.back && !stats.rift);
  const inspect=async id=>{
    await snap(id);
    const result=await p.evaluate(()=>{
      const {S,app:{renderer,camera},THREE}=valley,t=S.photo.trail;
      const {amount}=t.base.terrain.group.getObjectByName('Rock, fence and trunk surfaces').material.userData.sandstone;
      const prior=renderer.getRenderTarget(),rt=new THREE.WebGLRenderTarget(800,500);
      rt.texture.colorSpace=THREE.SRGBColorSpace;
      function draw(v){
        amount.value=v;
        renderer.setRenderTarget(rt);renderer.render(t.scene,camera);
        const out=new Uint8Array(800*500*4);
        renderer.readRenderTargetPixels(rt,0,0,800,500,out);return out;
      }
      try{
        const a=draw(1),b=draw(0),c=draw(1);
        let count=0,drift=0;
        for(let i=0;i<a.length;i+=4){
          if(Math.abs(a[i]-b[i])>=3)count++;
          if(a[i]!==c[i])drift++;
        }
        return {count,drift};
      }finally{amount.value=1;renderer.setRenderTarget(prior);rt.dispose();}
    });
    console.log(id,result);assert(result.count>500 && !result.drift);
  };
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.34);await move('d','x',19.63);
    await p.keyboard.press('v');await tilt(.34);
    await inspect('front');await move('w','z',-6.79);
    await turn(Math.PI);await inspect('rear');
    await move('w','z',2.32);await turn(-Math.PI);await tilt(-.34);await p.keyboard.press('v');
    await move('a','x',.52);await snap('return');
  }finally{await p.keyboard.up('Shift');}
  const r=await p.evaluate(()=>window.run);console.log('walk',JSON.stringify(r),errors);
  assert.equal(r.hidden+r.waiting+r.blocked+r.lowBlocked+r.armSkips,0);
  assert((await state()).index===0);assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
