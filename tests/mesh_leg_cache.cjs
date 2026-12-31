// Re-enter one clip, then simulate a replacement at the same URL and
// two responses without a validator. Only the first two loads may share
// the computed weights. Animation state must always be independent.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
let revision='source',requests=0;
play('db4d96dfd79d','pass',async({p,errors})=>{
  const id=await p.evaluate(()=>valley.S.photo.id);
  for(const [i,tag] of ['source','source','changed',null,null].entries()){
    if(i){
      revision=tag;
      await p.evaluate(id=>valley.studio.enter(valley.studio.list.find(w=>w.id===id)),id);
      await p.waitForFunction(()=>window.valley.S.photo?.hero?.feet);
    }
    const stats=await p.evaluate(()=>{
      const r=valley.S.photo.hero.feet,m=r.mesh;
      const sample=r.field,depth=m.customDepthMaterial;
      const previous=window.lastLegs;
      const stats={bytes:sample.weights.array.byteLength,
        hit:sample.weights.array===previous?.weights.array,
        reused:sample.weights===previous?.weights || sample.steps[0]===previous?.steps[0],
        depth:depth.uuid,wrappers:m.material.customProgramCacheKey().split('-leg-field').length-1};
      window.lastLegs=sample;
      window.removedDepth=null;
      depth.addEventListener('dispose',()=>{window.removedDepth=depth.uuid;});
      return stats;
    });
    console.log(i,tag,stats);
    assert.equal(stats.wrappers,1);
    assert.equal(stats.hit,i===1);
    assert(!stats.reused && stats.bytes>0);
    await p.keyboard.press('e');
    await p.keyboard.down('w');
    try{
      await p.waitForFunction(()=>valley.S.photo.hero.feet.blend>.65);
    }finally{await p.keyboard.up('w');}
    await p.keyboard.press('h');await p.waitForSelector('#title');
    assert.equal(await p.evaluate(()=>window.removedDepth),stats.depth);
  }
  assert.equal(requests,5);
  assert.deepEqual(errors,[]);
},async p=>{
  const id=process.env.WORLD||'db4d96dfd79d';
  await p.route('**/api/worlds/'+id+'/anim/walk.glb*',async route=>{
    const response=await route.fetch(),headers=response.headers();
    requests++;
    if(revision==='changed')headers.etag='"second-revision"';
    if(!revision)delete headers.etag;
    await route.fulfill({status:response.status(),headers,body:await response.body()});
  });
}).catch(e=>{console.error(e);process.exitCode=1;});
