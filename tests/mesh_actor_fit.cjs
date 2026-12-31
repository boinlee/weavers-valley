// Compare the GLB loaded during a walk with the ordinary Three loader.
// Keep the original animation and a freshly computed, uncached set of
// surface weights as an independent reference for every place on the loop.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  await p.waitForFunction(()=>[...valley.S.photo.trail.cells.values()].every(c=>!c.info.actor||c.hero));
  const result=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail;
    const {Hero}=await import('./js/studio.js');
    const {gltf}=await import('./js/world.js');
    const equal=(a,b,label)=>{
      if(a.length!==b.length || !a.every((v,k)=>b[k]===v))throw Error(label);
    };
    const rows=[];
    let cancelled=0,stoppedBounds=0;
    for(const stop of t.stops){
      const ctrl=new AbortController(),id=stop.id;
      const data=await stop.prepare(ctrl.signal,'mesh'),a=data.info.actor;
      data.sky.dispose();
      if(!a?.mesh)continue;
      const base='api/worlds/'+id+'/';
      const raw=()=>fetch(base+a.mesh).then(r=>r.arrayBuffer()).then(buf=>gltf.parseAsync(buf,base));
      const source=await raw(),live=await data.extras().actor;
      const cell=t.cells.get(id)??t.base;
      const make=g=>new Hero(g,a,data.info,t.zero,cell.r);
      const orig=make(source);
      const setup=Hero.prepare(live,a,data.info,t.zero,cell.r);
      const next=await t.preparation.run(setup,ctrl.signal);
      const row={id,tracks:0,keys:0,weights:0,feet:0,stages:{}};
      try{
        if(orig.size!==next.size || orig.clip.duration!==next.clip.duration ||
            orig.clip.tracks.length!==next.clip.tracks.length)throw Error('Changed rig');
        for(const [i,tr] of orig.clip.tracks.entries()){
          const pair=next.clip.tracks[i];
          if(tr.name!==pair.name)throw Error('Different target');
          equal(tr.times,pair.times,'Timing');equal(tr.values,pair.values,'Key');
          row.tracks++;row.keys+=tr.times.length;
        }
        // Use the ordinary loader's independent full-pose bounds.
        const skin=h=>{let m;h.o.traverse(o=>{if(o.isSkinnedMesh)m=o;});return m;};
        const ref=skin(orig),made=skin(next);
        const directSize=new T.Box3().setFromObject(source.scene,true).getSize(new T.Vector3()).length()/1.7;
        if(directSize!==next.size)throw Error('Different full-pose size');
        ref.computeBoundingSphere();
        if(!made.boundingSphere?.equals(ref.boundingSphere))throw Error('Different pose bounds');
        equal(orig.eyes?.anchors??[],next.eyes?.anchors??[],'Eye anchors');
        row.vertices=made.geometry.attributes.position.count;
        if(!stoppedBounds){
          // Reverse course while measuring the first batch of a detached
          // mesh. A partial pose must never be published or resumed.
          const sample=await raw(),token=new AbortController();
          const work=Hero.prepare(sample,a,data.info,t.zero,cell.r);
          let step;
          do{step=work.next();}while(!step.done && step.value!=='actor-bounds');
          if(step.done)throw Error('No interruptible pose scan');
          const group=sample.scene.parent;
          const job=t.preparation.run(work,token.signal);
          token.abort();
          await job.catch(e=>{if(e.name==='AbortError')stoppedBounds++;});
          if(!work.next().done || group.parent)throw Error('Partial actor escaped');
          free({o:group});
        }
        const direct=t.fitActor(cell,orig);
        while(!direct.next().done){}
        const steps=t.fitActor(cell,next),advance=steps.next;
        steps.next=function(){
          const s=advance.call(this);
          if(!s.done)row.stages[s.value]=(row.stages[s.value]||0)+1;
          return s;
        };
        await t.preparation.run(steps,ctrl.signal);
        if(orig.o.parent || next.o.parent)throw Error('Visible while fitting');
        const x=orig.feet,y=next.feet;
        if(!x || !y || !!x.field!==!!y.field || x.feet.length!==y.feet.length)throw Error('Foot count');
        equal(x.fixed,y.fixed,'Body mask');equal(x.owners,y.owners,'Ownership');
        for(const [i,f] of x.feet.entries()){
          equal(f.points,y.feet[i].points,'Contacts');equal(f.support,y.feet[i].support,'Sole');
          row.feet++;
        }
        if(x.field){
          equal(x.field.weights.array,y.field.weights.array,'Leg deformation');
          row.weights=x.field.weights.array.length;
          // No revision key on the stock loader, so this always performs
          // a fresh surface traversal even after the route has been cached.
          if(!cancelled){
            const sample=make(await raw()),token=new AbortController();
            const work=t.fitActor(cell,sample);
            let step;
            do{step=work.next();}while(!step.done && step.value!=='leg-distance');
            if(step.done)throw Error('No cancellable leg traversal');
            const job=t.preparation.run(work,token.signal);
            token.abort();
            await job.catch(e=>{if(e.name==='AbortError')cancelled++;else throw e;});
            if(!work.next().done || sample.o.parent || sample.feet)throw Error('Aborted rig leaked');
            free(sample);
          }
        }
        rows.push(row);
      }finally{ctrl.abort();live.dispose();free(orig);}
    }
    function free(hero){
      hero.o.traverse(m=>{
        if(m.isMesh){m.geometry.dispose();m.skeleton?.dispose();m.material.dispose();}
      });
    }
    return {rows,cancelled,stoppedBounds,queued:t.preparation.queue.length};
  });
  console.log('fitted',JSON.stringify(result));
  assert.equal(result.queued,0);assert.equal(result.cancelled,1);
  assert.equal(result.stoppedBounds,1);assert.equal(result.rows.length,5);
  assert(result.rows.every(r=>r.tracks>0 && r.feet>=2));
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
