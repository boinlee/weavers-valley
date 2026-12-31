// Compare separately recovered image endpoints with actual triangle heights.
// Optionally supply a legacy world and other camera pairs for the same clip.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','wire',async({p,errors})=>{
  const read=file=>file?JSON.parse(fs.readFileSync(file,'utf8')):null;
  const report=await p.evaluate(async ({old,held})=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const {Terrain}=await import('./js/terrain.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const grid=new MeshBVH(g.surface.geometry,{indirect:true});
    const {rail}=t.active.info.landscape;
    const {fx,fy,width,height,eye}=rail.camera;
    const posts=g.landmarks.filter(m=>m.oblique).flatMap(m=>m.posts);
    const earlier=old && new Terrain(old,null);
    const ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    const projection=(x,y,z)=>[width/2+x*fx/(2-z),height/2+(eye-y)*fy/(2-z)];
    const results=[],tested=[],current=[],before=[],alternates=[],legacy=[];
    let contact=0,rayError=0,grade=0,clear=0,slices=0,covered=0,delta=0,taper=0,spread=0;
    for(const a of posts){
      if(!a.contact)continue;
      if(!a.pixel || a.checks.length!==2)throw Error('Generated extension claimed a measured base');
      const {x,y,z,pixel,contact:{rows,shape}}=a;
      const [u,v]=projection(x,y,z);
      const expected=rows.slice().sort((a,b)=>a-b)[1];
      current.push(Math.abs(v-expected));
      // Refining a shaft shifts the anchor from the detected edge to
      // its axis. Only compare unambiguous matches inside that tolerance.
      const near=old?.rail.anchors.filter(b=>Math.abs(b.pixel[0]-pixel[0])<
        (rail.method==='tracked'?.022*width:.5));
      const previous=near?.length===1?near[0]:null;
      const then=previous?projection(previous.x,earlier.at(previous.x,previous.z),previous.z)[1]:null;
      if(previous)before.push(Math.abs(then-expected));
      // Count only the auxiliary images absent from the initial triple.
      for(const {views,posts} of held||[]){
        if(!posts[pixel[0]])continue;
        for(const i of [1,2]){
          if(t.active.info.landscape.frames.includes(views[i]))continue;
          const observed=posts[pixel[0]][i];
          tested.push([views[i],pixel[0],observed]);
          alternates.push(Math.abs(observed-v));
          if(previous)legacy.push(Math.abs(observed-then));
        }
      }
      results.push([pixel[0],rows,then,v]);
      contact=Math.max(contact,Math.abs(y-a.contact.y));
      spread=Math.max(spread,Math.abs(u-a.contact.u));
      const radii=shape.map(s=>s[2]);
      if(Math.max(...radii)>Math.min(...radii)*1.25)taper++;
      // Intersect the fitted timber itself at several heights between
      // knots. Test both sides using the static mesh used by camera rays.
      for(let j=0;j<shape.length;j++){
        const [sx,sz,r,hits]=shape[j],sy=y+a.height*(j+.5)/shape.length;
        if(!hits)continue;
        slices++;
        const pt=new THREE.Vector3(sx,sy,sz);
        for(const side of [-1,1]){
          const start=pt.clone();start.z+=side*(r+.05);
          const hit=g.collision.blocked(start,pt);
          if(hit && Math.abs(hit.distance-.05)<Math.max(.016,.27*r))covered++;
        }
      }
      for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
        const u=x+i*.11,v=z+j*.11,h=g.at(u,v);
        grade=Math.max(grade,Math.abs(h-g.at(u+.05,v))/.05,Math.abs(h-g.at(u,v+.05))/.05);
        ray.origin.set(u,3,v);
        const hit=grid.raycastFirst(ray,THREE.DoubleSide);
        rayError=Math.max(rayError,Math.abs(3-hit.distance-h));clear++;
      }
    }
    if(earlier){
      for(const z of [-12,-11.75,11.75,12])for(let i=-96;i<=96;i++)
        delta=Math.max(delta,Math.abs(g.at(i/4,z)-earlier.at(i/4,z)));
      earlier.dispose();
    }
    function stats(a){
      if(!a.length)return null;
      a.sort((a,b)=>a-b);
      return {n:a.length,mean:a.reduce((s,v)=>s+v,0)/a.length,max:a.at(-1),p90:a[Math.floor(.9*a.length)]};
    }
    return {results,contact,spread,grade,rayError,clear,slices,covered,delta,taper,open:g.pathReport.unresolved,
      before:stats(before),current:stats(current),heldBefore:stats(legacy),held:stats(alternates),different:new Set(tested.map(v=>v[0])).size};
  },{old:read(process.env.POST_BEFORE)?.landscape,held:read(process.env.POST_HOLDOUT)});
  console.log(JSON.stringify(report));
  const lake=process.env.WORLD==='db4d96dfd79d';
  if(lake)assert.equal(report.results.length,5);
  else assert(report.results.length>=6);
  assert(report.contact<.008 && report.spread<.015);
  assert(report.current.max<.55 && report.grade<.52 && report.rayError<1e-5 && report.delta<1e-5);
  assert(report.slices>=45 && report.covered>=report.slices*1.9 && report.taper>=4);
  if(report.held)assert(report.different>=5 && report.held.n>=25 && report.held.mean<1.1);
  if(report.heldBefore)assert(report.held.mean<report.heldBefore.mean*.25);
  assert.deepEqual(report.open,[]);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
