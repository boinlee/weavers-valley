// Read back the exact indexed meshes used by the browser and BVH at
// half-frame intervals. Python compares those positions to unseen frames.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {play}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors})=>{
  const result=await p.evaluate(async previous=>{
    const {S,THREE}=valley;
    const {Terrain}=await import('./js/terrain.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const active=S.photo.trail.active;
    const far=new THREE.Vector3(0,0,6);
    function measure(data){
      const terrain=new Terrain(data,null,active.info.fps);
      const surface=new MeshBVH(terrain.surface.geometry,{indirect:true});
      const item=terrain.extras[0],{model,mover,rest}=item;
      const g=model.geometry,p=g.attributes.position;
      const ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
      const v=new THREE.Vector3(),deltas=[];
      const stats={poses:item.frames.length,contact:[0,0],gap:[1,1],slide:0,
        bottom:1,badRays:0,maxRayError:0,refit:true,rollback:true,heightError:0};
      for(let i=0;i<=30;i++){
        item.time=i*.5;
        terrain.animateProps(0,far,null);
        const step=[];
        for(let k=0;k<p.count;k++){
          v.fromBufferAttribute(p,k);
          const dx=v.x-rest[3*k],dy=v.y-rest[3*k+1];
          step.push(Math.round(dx*100000),Math.round(dy*100000));
          if(rest[3*k+1]<.13*item.h){
            stats.slide=Math.max(stats.slide,Math.hypot(dx,dy));
            ray.origin.copy(v).add(model.position);ray.origin.y+=.5;
            const hit=surface.raycastFirst(ray,THREE.DoubleSide,0,1);
            if(!hit)throw Error('Deck mesh missing');
            const gap=ray.origin.y-.5-hit.point.y;
            stats.bottom=Math.min(stats.bottom,gap);
            const side=+(v.x>.105);
            stats.gap[side]=Math.min(stats.gap[side],gap);
            if(gap<.00201 && !i)stats.contact[side]++;
          }
        }
        deltas.push(step);
        if(item.profile)stats.heightError=Math.max(stats.heightError,
          Math.abs(item.probe.top-model.position.y-g.boundingBox.max.y));
        stats.refit&&=mover.bvh.geometry===g;
        // Compare the refit against a fresh tree, both front and back.
        const fresh=new MeshBVH(g,{indirect:true});
        for(const dir of [-1,1]){
          const r=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,0,dir));
          for(let x=-.48;x<=.49;x+=.041)for(let y=.03;y<1.46;y+=.05){
            r.origin.set(x,y,-dir);
            const a=mover.bvh.raycastFirst(r,THREE.DoubleSide);
            const b=fresh.raycastFirst(r,THREE.DoubleSide);
            if(!!a!==!!b)stats.badRays++;
            else if(a)stats.maxRayError=Math.max(stats.maxRayError,Math.abs(a.distance-b.distance));
          }
        }
      }
      const saved=p.array.slice(),time=item.time;
      terrain.animateProps(.17,model.position.clone(),null);
      stats.rollback=item.time===time && saved.every((v,k)=>v===p.array[k]);
      const output={stats,rest:Array.from(rest),tri:Array.from(g.index.array),deltas};
      terrain.dispose();return output;
    }
    return [measure(previous),measure(active.info.landscape)];
  },JSON.parse(fs.readFileSync(process.env.PROP_BEFORE,'utf8')).landscape);
  if(process.env.PROP_RESULTS)fs.writeFileSync(process.env.PROP_RESULTS,JSON.stringify(result));
  console.log('poses',JSON.stringify(result.map(r=>r.stats)));
  const [before,after]=result.map(r=>r.stats);
  assert.equal(before.poses,3);assert.equal(after.poses,15);
  assert(after.bottom>-.00001 && after.gap.every(x=>Math.abs(x)<1e-5));
  assert(after.contact.every(x=>x>=3) && before.gap[1]>.005);
  assert(after.slide===0 && after.badRays===0 && after.maxRayError<1e-6);
  assert(after.refit && after.rollback && after.heightError<1e-5);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
