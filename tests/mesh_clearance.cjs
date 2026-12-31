// Refit the triangles of the moving animal in local terrain coordinates.
// Use copies: building a BVH can reorder indices of the source geometry.
const assert=require('node:assert/strict');
async function watchClearance(p){
  await p.evaluate(async()=>{
    const {MeshBVH}=await import('three-mesh-bvh');
    const {S,THREE:T,walker}=valley,t=S.photo.trail,h=t.companion;
    const mesh=h.feet?.mesh??h.contacts[0]?.m;
    if(!mesh)throw Error('Clearance test requires a skinned ground actor');
    const source=mesh.geometry,pos=source.attributes.position;
    const {min,max}=source.boundingBox,above=min.y+.595*(max.y-min.y);
    const indices=source.index?.array,verts=[],faces=[],ids=new Map();
    for(let i=0;i<(indices?.length??pos.count);i+=3){
      const tri=[i,i+1,i+2].map(j=>indices?indices[j]:j);
      if(!tri.some(j=>pos.getY(j)>above))continue;
      for(const j of tri){
        if(!ids.has(j))ids.set(j,verts.push(j)-1);
        faces.push(ids.get(j));
      }
    }
    const head=new T.BufferGeometry(),buf=new T.BufferAttribute(new Float32Array(verts.length*3),3);
    head.setAttribute('position',buf);head.setIndex(faces);
    const v=new T.Vector3(),local=new T.Vector3(),identity=new T.Matrix4(),cache=new WeakMap();
    const m=window.clearance={radius:h.guide.body.radius,room:h.guide.headRoom,heading:h.feet?.heading,sweep:h.guide.sweep?.radius,
      height:h.guide.sweepHeight,reach:0,verts:verts.length,frames:0,fence:0,arch:0,gate:0,swing:0,seat:0,hits:0,overlaps:{},
      examples:[],rise:0,peak:0,step:0};
    // Start in the extra margin, as if a passing player had pushed the
    // guide aside. Test both directions without moving the live actor.
    const g=t.active.terrain;
    if(g.arch && h.guide.sweep){
      const guide=Object.create(h.guide),off=t.slots.get(t.index).group.position;
      guide.sweep=h.guide.sweep.clone();guide.person=walker.pos;
      m.escape=0;
      for(const pier of g.arch.feet){
        const sign=Math.sign(g.arch.x-pier.x);
        function at(distance){
          const x=pier.x+sign*distance,z=pier.z;
          return new T.Vector3(x,g.at(x,z),z);
        }
        for(let d=1.35;d<2.35;d+=.07){
          const a=at(d);
          if(g.collision.occupied(a,guide.margin))continue;
          guide.origin=a.clone().add(off);guide.turnOffset=null;
          if(guide.turningRoom(g,a,off))continue;
          if(guide.turningRoom(g,at(d-.05),off)||!guide.turningRoom(g,at(d+.05),off))
            throw Error('Incorrect escape direction at arch pier');
          m.escape++;break;
        }
      }
      if(m.escape!==2)throw Error('Did not exercise both arch piers');
    }
    const trace=window.clearanceTrace=[];
    // Replay the previous camera filter on the exact same eye samples.
    const framing=t.faceFrame;
    if(framing){
      const update=framing.update;
      let ref=framing.rise;
      const stats=m.framing={steps:0,oldMotion:0,motion:0,oldPeak:0,peak:0};
      framing.update=function(view,dt,turn){
        const before=this.rise,old=ref;
        ref+=(view-ref)*(1-Math.exp(-dt*(view>ref?10:3)));
        const now=update.apply(this,arguments);
        if(Math.abs(turn)<.001){
          stats.steps++;
          stats.oldMotion+=Math.abs(ref-old);
          stats.motion+=Math.abs(now-before);
          stats.oldPeak=Math.max(stats.oldPeak,Math.abs(ref-old));
          stats.peak=Math.max(stats.peak,Math.abs(now-before));
        }
        return now;
      };
    }
    const pillars=m.pillars=[];
    m.summit=0;
    function walls(g){
      if(cache.has(g))return cache.get(g);
      const {source,ranges}=g.structures,points=source.attributes.position;
      const list=[];
      function add(kind,array,stats){
        if(!array.length)throw Error('Missing '+kind+' triangles');
        const geo=new T.BufferGeometry();
        geo.setAttribute('position',new T.BufferAttribute(array,3));
        geo.computeBoundingBox();
        list.push({kind,box:geo.boundingBox,bvh:new MeshBVH(geo),stats});
      }
      const rock=g.paths.lookout?.rock;
      for(const {kind,start,count,x,z} of ranges){
        if(kind==='rock' && rock && Math.hypot(x-rock.x,z-rock.z)<.6){
          add('summit',points.array.slice(3*start,3*(start+count)));
        }
        if(kind==='fence'||kind==='arch'||(g.rearLane && kind==='swing')){
          add(kind,points.array.slice(3*start,3*(start+count)));
        }else if(kind==='formation' && g.hoodoos){
          // Partition the actual rendered triangles, including the sloping
          // underside. The two columns share one distant rendering range.
          const parts=g.hoodoos.map(()=>({body:[],lip:[]}));
          const tri=new T.Triangle(),mid=new T.Vector3(),normal=new T.Vector3();
          for(let i=start;i<start+count;i+=3){
            tri.a.fromBufferAttribute(points,i);tri.b.fromBufferAttribute(points,i+1);
            tri.c.fromBufferAttribute(points,i+2);tri.getMidpoint(mid);tri.getNormal(normal);
            const j=+(mid.x>g.paths.hoodoo.left),c=g.hoodoos[j];
            const underside=mid.y>c.y+.5*c.height && normal.y<-.1;
            const array=underside ? parts[j].lip : parts[j].body;
            for(const v of [tri.a,tri.b,tri.c])array.push(v.x,v.y,v.z);
          }
          for(const {body,lip} of parts){
            const stats={body:0,lip:0,faces:lip.length/9,overhead:0,gap:null};
            pillars.push(stats);
            add('body',new Float32Array(body),stats);
            add('lip',new Float32Array(lip),stats);
          }
        }
      }
      // The panel ranges index separate, translating meshes. Work in
      // each leaf's local frame, just as the collision solver does.
      for(const gate of g.gates??[])for(const {mover} of gate.leaves){
        const {bvh,pivot}=mover;
        list.push({kind:'gate',box:bvh.getBoundingBox(new T.Box3()),bvh,pivot});
      }
      if(g.rearLane)for(const {mover:{bvh,pivot}} of g.swings){
        list.push({kind:'seat',box:bvh.getBoundingBox(new T.Box3()),bvh,pivot});
      }
      cache.set(g,list);
      return list;
    }
    const shifted=new T.Box3(),toLocal=new T.Matrix4();
    const overhead=new T.Ray(new T.Vector3(),new T.Vector3(0,1,0));
    const hood=S.photo.traveler.hood,inv=new T.Matrix4(),test=new T.Vector3();
    const face=m.face={frames:0,buried:0,depth:0,faded:0,ghost:0};
    let last=0;
    function tick(time){
      if(S.photo?.trail!==t||t.closed||m.done)return;
      requestAnimationFrame(tick);
      const slot=t.slotAt(h.pos.x,h.pos.z),g=slot?.cell.terrain;
      if(!g?.structures)return;
      m.frames++;
      const rise=framing?.rise||0;
      if(rise>.002)m.rise++;
      m.peak=Math.max(m.peak,rise);
      m.step=Math.max(m.step,Math.abs(rise-last));last=rise;
      const off=slot.group.position;
      local.copy(h.o.position).sub(off);
      trace.push([time,rise,t.elevation,S.yaw,walker.pos.x-off.x,walker.pos.z-off.z,local.x,local.z,S.third]);
      let ready=false;
      const near=S.third && hood && h.o.visible && Math.hypot(h.pos.x-walker.pos.x,h.pos.z-walker.pos.z)<2.2;
      if(S.third && h.o.visible){
        if(h.sight.value<.86)face.faded++;
        if(h.sight.value<.33)face.ghost++;
      }
      if(near){
        inv.copy(hood.matrixWorld).invert().multiply(mesh.matrixWorld);
        let d=1;
        for(const j of verts){
          mesh.getVertexPosition(j,test).applyMatrix4(inv);
          d=Math.min(d,test.lengthSq());
        }
        face.frames++;
        if(d<.96*.96)face.buried++;
        face.depth=Math.max(face.depth,1-Math.sqrt(d));
        trace.at(-1).push(d,h.sight.value);
      }
      for(const {kind,box:rest,bvh,stats,pivot} of walls(g)){
        if(pivot)pivot.updateMatrix();
        const box=pivot ? shifted.copy(rest).applyMatrix4(pivot.matrix) : rest;
        if(local.x<box.min.x-1.85 || local.x>box.max.x+1.85 ||
            local.z<box.min.z-1.85 || local.z>box.max.z+1.85)continue;
        if(stats)stats[kind]++;else m[kind]++;
        if(!ready){
          for(let k=0;k<verts.length;k++){
            mesh.getVertexPosition(verts[k],v).applyMatrix4(mesh.matrixWorld).sub(off);
            buf.setXYZ(k,v.x,v.y,v.z);
            m.reach=Math.max(m.reach,Math.hypot(v.x-local.x,v.z-local.z));
          }
          head.computeBoundingBox();
          if(head.boundsTree)head.boundsTree.refit();
          else head.boundsTree=new MeshBVH(head);
          ready=true;
        }
        if(kind==='lip'){
          // Sample vertical headroom as well as testing all triangles.
          let under=false;
          for(let i=m.frames%47;i<verts.length;i+=47){
            overhead.origin.fromBufferAttribute(buf,i);
            const hit=bvh.raycastFirst(overhead,T.DoubleSide);
            if(!hit)continue;
            under=true;stats.gap=Math.min(stats.gap??Infinity,hit.distance);
          }
          if(under)stats.overhead++;
        }
        if(!box.intersectsBox(head.boundingBox))continue;
        const transform=pivot ? toLocal.copy(pivot.matrix).invert() : identity;
        if(!bvh.intersectsGeometry(head,transform))continue;
        m.overlaps[kind]=(m.overlaps[kind]||0)+1;
        m.hits++;
        trace.at(-1).push(kind);
        if(m.examples.length<6)m.examples.push([kind,m.frames,local.x,local.z,walker.pos.x-off.x,walker.pos.z-off.z]);
      }
    }
    requestAnimationFrame(tick);
  });
}
async function checkClearance(p,kind){
  const data=await p.evaluate(()=>{window.clearance.done=true;return window.clearance;});
  console.log('clearance',JSON.stringify(data));
  if(process.env.CLEARANCE_TRACE)require('node:fs').writeFileSync(process.env.CLEARANCE_TRACE,JSON.stringify(await p.evaluate(()=>window.clearanceTrace)));
  assert(data.verts>0);
  if(await p.evaluate(()=>!!window.capRun)){
    assert(data.summit>0);
    assert(data.pillars.length>=2);
    for(const c of data.pillars)assert(c.body>0 && c.lip>0 && c.faces>0);
  }else assert(data.fence+data.arch>0);
  if(kind==='arch')assert(data.arch>0);
  if(kind==='wire'){
    assert(data.fence>0 && data.face.frames>0);
    assert.equal(data.face.buried,0,'Companion head intersected the hood at the fence');
  }
  assert.equal(data.hits,0);
}
module.exports={watchClearance,checkClearance};
