// Exercise the moving draw window independently of character input. Test
// overlap, return trips and arbitrary jumps without moving any live object.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');

play('efe37d174752','tree',async({p,errors})=>{
  const report=await p.evaluate(async()=>{
    const {S,THREE,app:{renderer,camera}}=valley,t=S.photo.trail;
    const {Valley}=await import('./js/valley.js');
    const scene=new THREE.Scene();scene.fog=t.scene.fog;
    const make=()=>new Valley({zero:t.zero,photo:S.photo,scene});
    const a=make(),b=make();
    const m={moves:0,compared:0,trees:0,mismatch:0,unseated:0,renewals:0,fitted:0,checked:0,
      disposals:0,changed:0,drift:0,overlap:0,peak:0};
    const buffers=[a.buffer.array,a.clusters.array];
    const equal=(left,right,len=left.length)=>{
      for(let i=0;i<len;i++){
        m.compared++;if(left[i]!==right[i])m.mismatch++;
      }
    };
    for(let i=0;i<40;i++){
      const x=8*Math.round(Math.cos(i*.62)*7),z=8*Math.round(Math.sin(i*.51)*8);
      a.move(x,z);
      b.move(640+x,-832+z);b.move(x,z);
      m.moves++;
      if(buffers[0]!==a.buffer.array || buffers[1]!==a.clusters.array)m.renewals++;
      const count=a.woods.geometry.instanceCount;
      if(count!==b.woods.geometry.instanceCount)m.mismatch++;
      equal(a.buffer.array,b.buffer.array);
      equal(a.clusters.array,b.clusters.array,6*count);
      equal(a.land.geometry.attributes.canopy.array,b.land.geometry.attributes.canopy.array);
      const g=a.buffer.array,c=a.clusters.array,n=Math.sqrt(g.length/5);
      for(let j=0;j<count;j++){
        const offset=j*6;
        const k=5*((c[offset]-g[0])/2+n*(c[offset+2]-g[2])/2);
        m.trees++;
        if(c[offset+1]!==g[k+1] || c[offset+4]!==g[k+3] || !a.land.geometry.attributes.canopy.array[k/5])m.unseated++;
      }
    }
    // Revisit the same sample along both axes and with a changed route.
    // Crossing a boundary must retain the last visible silhouettes. The
    // retained records must have bounded lifetime, even after arbitrary jumps.
    const known=new WeakSet(),cache=a.canopy;
    Object.assign(m,{retained:0,allocated:0,freed:0,peakTiles:0,stale:0,resources:0,cacheKB:0});
    let revision=0;
    const fake={column:0,index:0,stop:(row,col)=>({id:[row,col,revision].join(':')}),
      *allSlots(){
        for(const col of [this.column,this.column+1])for(const row of [this.index-1,this.index,this.index+1]){
          yield {row,col,cell:{terrain:t.base.terrain,...this.stop(row,col)}};
        }
      }};
    for(let i=0;i<60;i++){
      const last=new Map(cache.tiles);
      if(i===30)revision++;
      fake.index=Math.round(5*Math.sin(i*.26));fake.column=Math.round(3*Math.cos(i*.13));
      cache.sync(fake,58,24);
      a.move(fake.column*58,-fake.index*24);
      m.peakTiles=Math.max(m.peakTiles,cache.tiles.size);
      let cacheBytes=0;
      for(const [key,rec] of cache.tiles){
        if(!known.has(rec)){
          known.add(rec);m.allocated++;
          for(const mesh of [rec.mesh,rec.solid,rec.land]){
            for(const resource of [mesh.material,mesh.geometry]){
              m.resources++;
              resource.addEventListener('dispose',()=>m.freed++);
            }
          }
        }
        for(const mesh of [rec.land,rec.solid]){
          if(!mesh.position.equals(rec.mesh.position))m.stale++;
          const g=mesh.geometry;
          cacheBytes+=g.index?.array.byteLength??0;
          for(const attr of Object.values(g.attributes))cacheBytes+=attr.array.byteLength;
        }
        if(last.get(key)===rec)m.retained++;
        if(rec.id!==fake.stop(rec.row,rec.col).id || rec.cell || rec.terrain ||
           rec.mesh.position.x!==t.zero.x+rec.x || rec.mesh.position.z!==t.zero.z+rec.z)m.stale++;
      }
      m.cacheKB=Math.max(m.cacheKB,Math.ceil(cacheBytes/1024));
      for(const [key,rec] of last)if(rec.id===fake.stop(rec.row,rec.col).id &&
        Math.abs(rec.x-fake.column*58)<74 && Math.abs(rec.z+fake.index*24)<56 &&
        cache.tiles.get(key)!==rec)m.stale++;
    }
    for(const r of [a,b]){
      for(const mesh of [r.land,r.woods])for(const item of [mesh.geometry,mesh.material])
        item.addEventListener('dispose',()=>m.disposals++);
      r.dispose();
    }
    if(scene.children.length)throw Error('Retained scene node');
    // Render the two overlapping buffers from exactly the same lens,
    // holding shader inputs constant at their common boundary.
    const v=t.valley,focus=v.uniforms.focus.value.clone();
    const prev=renderer.getRenderTarget(),rt=new THREE.WebGLRenderTarget(800,500);
    rt.texture.colorSpace=THREE.SRGBColorSpace;
    const draw=()=>{
      const image=new Uint8Array(rt.width*rt.height*4);
      renderer.setRenderTarget(rt);renderer.render(t.scene,camera);
      renderer.readRenderTargetPixels(rt,0,0,rt.width,rt.height,image);
      return image;
    };
    const diff=(a,b)=>{
      let n=0;
      for(let i=0;i<a.length;i+=4){
        const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
        if(d>=3)n++;
      }
      return n;
    };
    try{
      const original=draw();
      // A borrowed hill can overlap the outer trees. Exercise both
      // scrolling and late arrival of new height samples without a step.
      for(let j=0;j<24;j++){
        const x=8*Math.sin(j)*4,z=8*Math.cos(j)*5;
        v.move(x,z);
        v.canopy.dirty=true;
        v.move(x,z);
        const g=v.land.geometry.attributes.fitted.array;
        const c=v.woods.geometry.attributes.fitted.array,b=v.clusters.array;
        for(let i=0;i<v.woods.geometry.instanceCount;i++){
          const u=b[6*i],q=b[6*i+2],d=Math.max(Math.abs(u-x),Math.abs(q-z));
          const idx=4*(u/2-v.cx+48+(q/2-v.cz+48)*97);
          m.checked++;
          if(g[idx+2]>0 && d>38 && d<47)m.fitted++;
          for(let k=0;k<4;k++)if(g[idx+k]!==c[4*i+k])m.unseated++;
        }
      }
      v.move(focus.x,focus.y);
      v.land.visible=v.woods.visible=false;
      const plain=draw();
      v.land.visible=v.woods.visible=true;
      m.changed=diff(original,plain);
      for(const [x,z] of [[4,4],[-4,-4],[4,-4],[-4,4]]){
        const direction=new THREE.Vector2(x,z);
        v.move(x*.999,z*.999);v.uniforms.focus.value.copy(direction);
        const first=draw();
        v.move(x*1.001,z*1.001);v.uniforms.focus.value.copy(direction);
        const second=draw();
        m.overlap+=diff(first,second);
        for(let i=0;i<first.length;i++)m.peak=Math.max(m.peak,Math.abs(first[i]-second[i]));
      }
      v.move(focus.x,focus.y);m.drift=diff(original,draw());
    }finally{
      v.land.visible=v.woods.visible=true;
      v.move(focus.x,focus.y);renderer.setRenderTarget(prev);rt.dispose();
    }
    return m;
  });
  console.log(JSON.stringify(report),errors);
  assert(report.changed>450 && report.trees>10000 && report.disposals===8 && report.fitted>50);
  assert.equal(report.mismatch+report.unseated+report.renewals+report.overlap+report.drift,0);
  assert(report.peakTiles<=15 && report.retained>100 && report.allocated>100);
  assert.equal(report.resources,6*report.allocated);
  assert.equal(report.freed,report.resources);assert.equal(report.stale,0);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
