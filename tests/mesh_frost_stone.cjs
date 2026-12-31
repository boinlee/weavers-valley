// Inspect the actual merged triangles, then walk the near lake stone from
// all four sides. No player or camera positions are assigned by this test.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,errors,state,move,turn,tilt,snap})=>{
  const report=await p.evaluate(()=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const origin=t.slots.get(t.index).group.position.clone();
    const mesh=t.slots.get(t.index).group.children.find(m=>m.name==='Rock, fence and trunk surfaces');
    const pos=mesh.geometry.attributes.position;
    const stones=g.landmarks.filter(o=>o.kind==='frostStone');
    let start=pos.count-stones.reduce((n,o)=>n+o.faces*3,0);
    const body={radius:.267,height:1.3,step:.09};
    const items=stones.map(o=>{
      const edges=new Map(),xyz=[],v=new THREE.Vector3(),a=v.clone(),b=v.clone();
      let bad=0,volume=0;
      for(let j=0;j<o.faces;j++){
        const points=[];
        for(let i=0;i<3;i++){
          v.fromBufferAttribute(pos,start++);
          points.push(v.clone());xyz.push(...v);
        }
        const [u,w,q]=points;
        volume+=u.dot(a.crossVectors(w,q))/6;
        if(a.subVectors(w,u).cross(b.subVectors(q,u)).length()<1e-9)bad++;
        for(let i=0;i<3;i++){
          const k=points[i].toArray().join(','),l=points[(i+1)%3].toArray().join(',');
          const key=k<l?k+'|'+l:l+'|'+k;
          const e=edges.get(key)||{count:0,dir:0};
          e.count++;e.dir+=k<l?1:-1;edges.set(key,e);
        }
      }
      bad+=[...edges.values()].filter(e=>e.count!==2 || e.dir!==0).length;
      const {x,y,z}=o.anchor;
      const lo=new THREE.Vector3(x,g.at(x,z)+.031,z-.38),hi=lo.clone();hi.z+=.76;
      const rear=g.collision.blocked(lo,hi)?.distance,front=g.collision.blocked(hi,lo)?.distance;
      const blocked=g.collision.occupied(new THREE.Vector3(x,g.at(x,z),z),body);
      let free=0;
      for(let i=0;i<16;i++){
        const u=x+.59*Math.cos(i*Math.PI/8),v=z+.59*Math.sin(i*Math.PI/8);
        if(!g.collision.occupied(new THREE.Vector3(u,g.at(u,v),v),body))free++;
      }
      return {x,y,z,xyz,bad,volume,blocked,front,rear,free,foot:Math.abs(g.at(x,z)-y),
        triangles:o.faces,clipped:o.clipped,profile:o.profile};
    });
    if(!items.length)throw Error('Missing surveyed lake stones');
    const o=stones[0],soles=[],ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    const m=window.frostWalk={slip:0,gap:0,planted:0,n:0,hits:0,near:99,lap:0,turn:0};
    const pt=new THREE.Vector3();
    let last;
    function tick(){
      if(S.photo?.trail!==t || m.done)return;
      const q=valley.walker.pos.clone().sub(origin).sub(o.anchor);
      if(m.lap){
        const angle=Math.atan2(q.z,q.x);
        if(last!=null)m.turn+=Math.atan2(Math.sin(angle-last),Math.cos(angle-last));
        last=angle;
      }
      m.near=Math.min(m.near,Math.hypot(q.x,q.z));
      for(const [i,leg] of S.photo.traveler.legs.entries()){
        if(!S.third){soles[i]=null;continue;}
        const foot=leg.foot;
        if(!leg.lifting){
          const v=foot.localToWorld(new THREE.Vector3(0,-1,0));
          if(soles[i])m.slip=Math.max(m.slip,soles[i].distanceTo(v));
          soles[i]=v;m.planted++;
          m.gap=Math.max(m.gap,Math.abs(t.heightAt(v.x,v.z)-v.y));
        }else soles[i]=null;
        if(Math.hypot(q.x,q.z)>.73)continue;
        const pos=foot.geometry.attributes.position;
        for(let k=0;k<pos.count;k++){
          pt.fromBufferAttribute(pos,k).applyMatrix4(foot.matrixWorld).sub(origin);
          m.n++;
          if(pt.x<o.bounds.min.x || pt.x>o.bounds.max.x || pt.z<o.bounds.min.z || pt.z>o.bounds.max.z)continue;
          ray.origin.copy(pt);ray.origin.y+=.45;
          const top=g.collision.bvh.raycastFirst(ray,THREE.DoubleSide,0,.449);
          ray.origin.copy(pt);
          if(top && g.collision.bvh.raycastFirst(ray,THREE.DoubleSide,0,.45))m.hits++;
        }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {items,route:g.pathReport.unresolved,restored:!!t.active.info.recoveredWalk};
  });
  if(process.env.FROST_REPORT)require('node:fs').writeFileSync(process.env.FROST_REPORT,JSON.stringify(report));
  for(const {xyz,profile,...item} of report.items)console.log('stone',JSON.stringify(item));
  console.log('route',report.route,'restored',report.restored);
  const {x,z}=report.items[0];
  if(!process.env.GEOMETRY_ONLY){
    const look=async name=>{
      const a=await state(),yaw=Math.atan2(a.x-x,a.z-z);
      await turn(yaw);await snap(name);await turn(-yaw);
    };
    await move('w','z',z+1.26);await move('a','x',x+.05);
    await p.evaluate(()=>frostWalk.lap=1);
    await p.keyboard.press('v');await tilt(-.83);await look('frost-front');
    await move('a','x',x-1.11);await move('w','z',z+.02);await look('frost-left');
    await move('w','z',z-1.16);await move('d','x',x-.055);await look('frost-rear');
    await move('d','x',x+1.06);await move('s','z',z-.03);await look('frost-side');
    await move('s','z',z+1.21);await move('a','x',x+.05);
    await p.evaluate(()=>frostWalk.lap=0);
    await tilt(.83);await p.keyboard.press('v');
    await p.keyboard.down('w');await p.waitForTimeout(620);await p.keyboard.up('w');
    await p.waitForTimeout(310);await snap('frost-ankle');
    await move('s','z',z+1.33);await move('d','x',.1);
    const m=await p.evaluate(()=>{frostWalk.done=true;return frostWalk;});
    const run=await p.evaluate(()=>window.run);
    console.log('orbit',JSON.stringify(m));console.log(JSON.stringify(run));
    assert(Math.abs(Math.abs(m.turn/(2*Math.PI))-1)<.05 && m.near<.55 && m.near>.3);
    assert(m.planted>20 && m.gap<1e-5 && m.slip<1e-5 && m.n>3000 && !m.hits);
    assert.equal(run.waiting+run.hidden+run.armSkips+run.lowBlocked+run.blocked,0);
  }
  assert.equal(report.items.length,3);assert.deepEqual(report.route,[]);
  assert(report.items[0].clipped===-1);
  for(const s of report.items){
    assert(s.bad===0 && s.volume>0 && s.foot<.001);
    assert(s.front<.38 && s.rear<.38 && s.blocked && s.free===16);
  }
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
