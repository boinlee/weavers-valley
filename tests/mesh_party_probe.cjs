// Sample deformed geometry, not just the guide's collision capsule. A
// horizontal ray from the interior of the stem finds the visible wall at
// exactly the height and bearing of each sampled vertex.
async function partyProbe(p,file){
  await p.evaluate(async samples=>{
    const {MeshBVH}=await import("three-mesh-bvh");
    const {S,walker,THREE:T}=valley,t=S.photo.trail,h=t.companion,r=h.feet;
    const m=window.party={size:h.size,feet:r?.feet.length,frames:0,checks:0,buried:0,air:0,below:0,above:0,
      drift:0,far:0,boulder:0,tests:0,stone:0,turnDrift:0,peak:0,rockHits:0,inside:0,deep:0,hill:0,through:0,rise:-10,first:[],stages:{}};
    const log=window.partyRoute={start:h.pos.clone().sub(t.zero).toArray(),size:h.size,frames:[],trail:[]};
    if(h.guide.sweep)log.rig={sweep:h.guide.sweep.radius,height:h.guide.sweepHeight,room:h.guide.headRoom};
    const advance=h.guide.advance;
    h.guide.advance=function(pos,goal,dt,speed,stop,a){
      const q=a.clone().sub(t.zero),v=goal.clone().sub(t.zero);
      log.frames.push([...q.toArray(),...v.toArray(),dt,stop]);
      const movement=advance.apply(this,arguments);
      log.trail.push([pos.x-t.zero.x,pos.z-t.zero.z,this.goal?.x-t.zero.x,this.goal?.z-t.zero.z,this.points.length,this.clearance]);
      return movement;
    };
    const v=new T.Vector3(),w=new T.Vector3(),q=new T.Vector3(),dir=new T.Vector3();
    const soles=[];
    if(r){
      const {min,max}=r.mesh.geometry.boundingBox,pos=r.mesh.geometry.attributes.position;
      for(let j=0;j<pos.count;j++)if(pos.getY(j)<min.y+(max.y-min.y)*.1)soles.push(j);
    }
    m.vertices=soles.length;
    // A clear route for both capsules can still put a low face behind the
    // hood. Trace the closer eye to the lens through the actual body mesh.
    const {camera}=valley.app,person=S.photo.traveler;
    const face=m.face={samples:0,covered:0,inside:0};
    const a=new T.Vector3(),b=new T.Vector3(),lens=new T.Vector3(),sight=new T.Raycaster();
    const hood=person.hood;
    function checkFace(){
      if(!h.eyes?.anchors || !r || !person.root.visible || !h.o.visible || !S.third)return;
      const {mesh}=r;
      camera.getWorldPosition(lens);
      mesh.getVertexPosition(h.eyes.anchors[0],a).applyMatrix4(mesh.matrixWorld);
      mesh.getVertexPosition(h.eyes.anchors[1],b).applyMatrix4(mesh.matrixWorld);
      if(b.distanceToSquared(lens)<a.distanceToSquared(lens))a.copy(b);
      b.copy(a).project(camera);
      if(Math.max(Math.abs(b.x),Math.abs(b.y),Math.abs(b.z))>1)return;
      face.samples++;
      sight.ray.origin.copy(lens);
      sight.ray.direction.subVectors(a,lens).normalize();
      sight.far=lens.distanceTo(a);
      if(sight.intersectObject(person.body,true).length)face.covered++;
      if(hood.worldToLocal(b.copy(a)).lengthSq()<1)face.inside++;
    }
    const ray=new T.Ray(),boulders=new WeakMap();
    function boulder(g,c){
      if(!boulders.has(g)){
        // Exclude the loose pebbles around its base. Their outer faces
        // are separate from the boulder's shell, with air in between.
        const {ranges,source}=g.structures;
        const {start,count}=ranges.find(r=>r.kind==='rock' && Math.hypot(r.x-c.x,r.z-c.z)<.6);
        const geo=new T.BufferGeometry();
        geo.setAttribute('position',new T.BufferAttribute(source.attributes.position.array.slice(3*start,3*(start+count)),3));
        boulders.set(g,new MeshBVH(geo));
      }
      return boulders.get(g);
    }
    let last,waiting;
    function tick(){
      if(S.photo?.trail!==t || m.done)return;
      checkFace();
      const slot=t.slotAt(h.pos.x,h.pos.z),g=slot?.cell.terrain;
      if(g?.hoodoos){
        const local=slot.group.position;
        const d=Math.hypot(h.pos.x-walker.pos.x,h.pos.z-walker.pos.z);
        const px=walker.pos.x-local.x,pz=walker.pos.z-local.z;
        q.copy(h.pos).sub(local);
        const stage=window.capRun?.lap??'walk';
        const s=m.stages[stage]??={frames:0,peak:0,hits:0,near:0,through:0};
        s.frames++;s.peak=Math.max(s.peak,d);
        if(d>m.peak){m.peak=d;m.where=[px,pz,q.x,q.z,stage];}
        if(d>5.5)m.far++;
        m.frames++;
        const level=g.at(q.x,q.z);
        if(q.z>3){m.hill++;m.rise=Math.max(m.rise,level);}
        const lane=g.paths.hoodoo.left,neck=(g.hoodoos[0].z+g.hoodoos[1].z)/2;
        if(Math.abs(q.x-lane)<1.2 && Math.abs(q.z-neck)<1){m.through++;s.through++;}
        if(window.partySpin){
          waiting??={x:q.x,z:q.z};
          m.turnDrift=Math.max(m.turnDrift,Math.hypot(q.x-waiting.x,q.z-waiting.z));
        }else waiting=null;
        if(last)m.drift=Math.max(m.drift,Math.abs(h.o.position.y-last.y-(level-last.level)));
        last={y:h.o.position.y,level};
        let low=Infinity;
        for(const j of soles){
          r.mesh.getVertexPosition(j,v).applyMatrix4(r.mesh.matrixWorld);
          low=Math.min(low,v.y-t.heightAt(v.x,v.z));
        }
        if(Number.isFinite(low)){
          m.below=Math.min(low,m.below);m.above=Math.max(low,m.above);
          if(low<-.02)m.buried++;
          if(low>.02)m.air++;
        }
        let deep=0;
        for(const c of g.orbitRocks){
          if(Math.hypot(q.x-c.x,q.z-c.z)>c.cameraRadius+1.6*h.size)continue;
          const base=c.hoodoo?c.y:g.at(c.x,c.z);
          for(const {m:mesh} of h.contacts){
            const n=mesh.geometry.attributes.position.count,step=Math.max(1,Math.floor(n/samples));
            for(let j=0;j<n;j+=step){
              mesh.getVertexPosition(j,v).applyMatrix4(mesh.matrixWorld).sub(local);
              const y=(v.y-base)/c.height;
              if(!c.hoodoo){
                // Cast in from beyond the outer shell so a second solid
                // snow cap on the boulder is included in the test.
                w.set(c.x,base+.29*c.height,c.z);dir.copy(v).sub(w);
                const d=dir.length(),reach=Math.max(1.7*c.r,c.height*1.25);
                if(d>reach)continue;
                m.tests++;
                ray.origin.copy(dir).setLength(reach).add(w);
                ray.direction.copy(dir).normalize().negate();
                const hit=boulder(g,c).raycastFirst(ray,T.DoubleSide,0,reach);
                const depth=hit?reach-hit.distance-d:0;
                if(depth>.02){
                  if(depth>m.stone)m.bank=[q.x,q.z,v.x,v.y,v.z];
                  m.boulder++;m.stone=Math.max(m.stone,depth);
                }
                continue;
              }
              if(y<.025 || y>.92)continue;
              w.set(c.x,v.y,c.z);dir.copy(v).sub(w);
              const dist=dir.length();
              if(dist>c.cameraRadius+.3)continue;
              m.checks++;
              const hit=g.collision.blocked(w,dir.setLength(c.cameraRadius+.45).add(w));
              if(!hit)continue;
              const depth=hit.distance-dist;
              if(depth>-.02)s.near++;
              if(depth>.02){deep=Math.max(deep,depth);m.inside++;}
            }
          }
        }
        if(deep){
          s.hits++;m.rockHits++;
          if(deep>m.deep){m.deep=deep;m.worst=[px,pz,q.x,q.z,h.turn,stage];}
          if(m.first.length<3)m.first.push([q.x,q.z,deep]);
        }
      }else last=null;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  },Number(process.env.PARTY_SAMPLES)||1200);
  return async()=>{
    const [stats,trace]=await p.evaluate(()=>{party.done=true;return [party,partyRoute];});
    console.log('party',JSON.stringify(stats));
    if(file)require('node:fs').writeFileSync(file,JSON.stringify(trace));
    return stats;
  };
}
module.exports={partyProbe};
