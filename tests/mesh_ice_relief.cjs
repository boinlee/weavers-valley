// Validate actual terrain triangles, rendered berry centres and restored
// comparison views. ICE_BEFORE points to the same scene without vertical fit.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {play}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,errors,snap,state})=>{
  const report=await p.evaluate(async previous=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const data=t.active.info.landscape;
    const {Terrain}=await import('./js/terrain.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const old=new Terrain(previous,null);
    const surface=new MeshBVH(g.surface.geometry,{indirect:true});
    const ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    const {width,height,eye,fx,fy}=data.vertical.camera;
    const project=([x,y,z])=>[width/2+fx*x/(2-z),height/2+fy*(eye-y)/(2-z)];
    const plant=g.sprigs[0],{mark,mesh}=plant;
    const centres=[];
    // Read back the centre of each closed, red fruit from its vertices.
    const {color,position}=mesh.geometry.attributes;
    for(const tip of mark.tips){
      const average=new THREE.Vector3(),q=new THREE.Vector3();
      let count=0;
      for(let j=0;j<position.count;j++){
        if(color.getX(j)<2*color.getY(j))continue;
        q.fromBufferAttribute(position,j);
        if(q.distanceTo(tip)>.033)continue;
        average.add(q);count++;
      }
      if(count<50)throw Error('Missing rendered tip');
      centres.push(average.multiplyScalar(1/count).add(mesh.position).toArray());
    }
    const legacy=[];
    for(const o of old.group.children){
      if(!o.isInstancedMesh || !o.instanceColor)continue;
      const c=new THREE.Color(),m=new THREE.Matrix4();
      for(let i=0;i<o.count;i++){
        o.getColorAt(i,c);
        if(c.r<=2*c.g || c.r<=2*c.b)continue;
        o.getMatrixAt(i,m);
        const q=new THREE.Vector3().setFromMatrixPosition(m);
        if(q.distanceTo(mesh.position)<1.7)legacy.push(q.toArray());
      }
    }
    const result={count:data.vertical.checked,measured:[],centres,legacy,reference:mark.pixels,
      pixels:centres.map(project),base:project(mesh.position.toArray()),maxError:0,maxGrade:0,
      height:0,before:0,rays:0,join:0,changed:0,open:g.pathReport.unresolved};
    for(const [i,j,mm,,,,code] of data.survey){
      if(code!==4)continue;
      const x=i/3,z=j/3,y=g.at(x,z),prev=old.at(x,z);
      result.measured.push([x,y,z,prev,mm/1000]);
      result.height+=Math.abs(y-mm/1000);result.before+=Math.abs(prev-mm/1000);
      if(Math.abs(y-prev)>.001)result.changed++;
      for(const dx of [-.115,0,.115])for(const dz of [-.115,0,.115]){
        ray.origin.set(x+dx,y+2,z+dz);
        const q=surface.raycastFirst(ray,THREE.FrontSide,0,4),at=g.at(x+dx,z+dz);
        result.rays++;result.maxError=Math.max(result.maxError,Math.abs(q.point.y-at));
        if(dx || dz)result.maxGrade=Math.max(result.maxGrade,Math.abs(at-y)/Math.hypot(dx,dz));
      }
    }
    result.height/=result.count;result.before/=result.count;
    for(const z of [-12,-11.75,11.75,12])for(let i=-96;i<=96;i++)
      result.join=Math.max(result.join,Math.abs(g.at(i/4,z)-old.at(i/4,z)));
    old.dispose();
    return result;
  },JSON.parse(fs.readFileSync(process.env.ICE_BEFORE,'utf8')).landscape);
  if(process.env.ICE_RESULTS)fs.writeFileSync(process.env.ICE_RESULTS,JSON.stringify(report));
  const {measured,pixels,centres,legacy,reference,...metrics}=report;
  console.log('relief',JSON.stringify(metrics),'legacy',legacy.length,'tips',centres.length);
  const residual=[report.base,...pixels].map(([x,y],i)=>Math.hypot(x-reference[i][0],y-reference[i][1]));
  console.log('reprojection',residual.map(v=>+v.toFixed(4)));
  const panel=p.locator('#sceneCompare'),button=panel.locator('[data-area=sprig]');
  await p.keyboard.press('i');await snap('relief-info');
  assert((await p.locator('#surveyNote').innerText()).includes(report.count+'칸'));
  const start=await state();
  for(const [label,width,height] of [['wide',1180,740],['small',320,568],['phone',390,844],['short',844,390]]){
    await p.setViewportSize({width,height});await p.waitForTimeout(170);
    await p.locator('#bCompare').tap();await button.tap();
    await snap(label+'-split');
    assert((await panel.innerText()).includes('열매 '+centres.length+'개'));
    assert(await p.locator('#compareWires').isHidden());
    const overflow=await panel.evaluate(el=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight]);
    console.log('overflow',label,overflow);
    assert(overflow.every(n=>n<=1));
    for(const value of [0,100]){
      await panel.locator('[data-split="'+value+'"]').tap();await snap(label+'-'+value);
    }
    await panel.locator('[data-area=west]').tap();assert(await p.locator('#compareWires').isVisible());
    await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
  }
  const at=await state();
  assert(Math.hypot(at.x-start.x,at.z-start.z)<.00001);
  assert(centres.length===8 && legacy.length===8 && Math.max(...residual)<.45);
  assert(report.count>=16 && measured.length===report.count && report.changed>=.8*report.count);
  assert(report.maxError<1e-5 && report.maxGrade<.8 && report.join<1e-5);
  assert(report.height<.01 && report.height<report.before*.3);
  assert.deepEqual(report.open,[]);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
