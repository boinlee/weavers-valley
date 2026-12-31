// Inspect actual render buffers on each side of a boundary, then walk both
// sides and the central path. No camera or position is injected.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');

play('efe37d174752','tree',async({p,state,move,turn,snap,errors})=>{
  const survey=()=>p.evaluate(async()=>{
    const {LIMIT}=await import('./js/terrain.js');
    const {S,THREE}=valley,t=S.photo.trail;
    const left=t.slots.get(t.index),right=t.slots.get(t.index+1);
    const a=left.group.children[0].geometry.attributes,b=right.group.children[0].geometry.attributes;
    const vec=(attr,i)=>new THREE.Vector3().fromBufferAttribute(attr,i);
    const distance=(x,y)=>x.distanceTo(y);
    const m={from:left.cell.id,to:right.cell.id,vertices:0,normal:0,color:0,gap:0,grade:0,bend:0,
      seamLow:10,seamHigh:-10,center:0,mean:[0,0,0]};
    let n=0;
    while(a.position.getZ(n)===a.position.getZ(0))n++;
    let k=0;
    while(b.position.getZ(k)!==-a.position.getZ(0) && k<b.position.count)k+=n;
    for(let i=0;i<n;i++){
      const x=a.position.getX(i);
      if(Math.abs(x)>LIMIT)continue;
      const pa=vec(a.position,i).add(left.group.position),pb=vec(b.position,k+i).add(right.group.position);
      m.gap=Math.max(m.gap,distance(pa,pb));
      m.color=Math.max(m.color,distance(vec(a.color,i),vec(b.color,k+i)));
      m.normal=Math.max(m.normal,vec(a.normal,i).angleTo(vec(b.normal,k+i))*180/Math.PI);
      for(let c=0;c<3;c++)m.mean[c]+=a.color.array[3*i+c];
      if(Math.abs(x)<=9){
        m.seamHigh=Math.max(m.seamHigh,a.position.getY(i));
        m.seamLow=Math.min(m.seamLow,a.position.getY(i));
        if(x===0)m.center=a.position.getY(i);
      }
      for(let j=0;j<12;j++){
        const dz=.25;
        const ga=(a.position.getY(i+j*n)-a.position.getY(i+(j+1)*n))/dz;
        const gb=(b.position.getY(k+i-(j+1)*n)-b.position.getY(k+i-j*n))/dz;
        m.grade=Math.max(m.grade,Math.abs(ga),Math.abs(gb));
        if(j===0)m.bend=Math.max(m.bend,Math.abs(ga-gb));
      }
      m.vertices++;
    }
    m.mean=m.mean.map(c=>c/m.vertices);
    return m;
  });
  await p.evaluate(()=>{
    const {S,walker,THREE}=valley,t=S.photo.trail;
    const down=new THREE.Vector3(0,-1,0),ray=new THREE.Raycaster();
    const m=window.crossings={samples:0,miss:0,maxError:0,maxY:0,slip:0,ground:0};
    let prev=null,prevFoot=[];
    function tick(){
      if(S.photo.trail!==t)return;
      const pos=walker.pos;
      if(prev)m.maxY=Math.max(m.maxY,Math.abs(pos.y-prev.y));
      prev=pos.clone();
      const here=t.slots.get(t.index);
      if(Math.abs(pos.z-here.group.position.z)>8.5){
        if(++m.samples%6===0){
          ray.set(pos.clone().addScaledVector(down,-3),down);
          const hit=ray.intersectObject(here.group.children[0],false)[0];
          if(hit)m.maxError=Math.max(m.maxError,Math.abs(pos.y-hit.point.y));else m.miss++;
        }
        for(const [i,l] of S.photo.traveler.legs.entries()){
          if(l.lifting){prevFoot[i]=null;continue;}
          const q=l.foot.localToWorld(new THREE.Vector3(0,-1,0));
          if(prevFoot[i])m.slip=Math.max(m.slip,q.distanceTo(prevFoot[i]));
          m.ground=Math.max(m.ground,Math.abs(q.y-t.heightAt(q.x,q.z)));
          prevFoot[i]=q;
        }
      }else prevFoot=[];
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const reports=[];
  await p.keyboard.down('Shift');
  for(let i=0;i<3;i++){
    const seam=await survey();console.log(JSON.stringify(seam));reports.push(seam);
    await move('w','z',-8.61-i*24);await snap('approach-'+i);
    await move('w','z',-12.27-i*24);await snap('crest-'+i);
    if(i===0){
      await move('d','x',7.06);await turn(Math.PI);
      await snap('edge-hill');await move('w','z',-10.45);
      await turn(-Math.PI);await move('a','x',-.48);
    }
    await move('w','z',-17.6-i*24);
    assert.equal((await state()).index,i+1);
  }
  for(const z of [-44,-22,1.41])await move('s','z',z);
  await p.keyboard.up('Shift');
  const report=await p.evaluate(()=>({cross:window.crossings,walk:window.run}));
  console.log(JSON.stringify(report).slice(0,1250));
  assert.equal((await state()).index,0);
  assert.equal(report.walk.waiting+report.walk.hidden+report.walk.lowBlocked+report.walk.blocked+report.cross.miss,0);
  assert(report.cross.maxError<1e-4 && report.cross.slip<1e-4 && report.cross.ground<1e-4);
  assert.deepEqual(errors,[]);
  for(const r of reports){
    assert(r.vertices>=195 && r.gap<1e-5 && r.color<1e-5 && r.normal<.01);
    assert(r.seamHigh-r.seamLow>.4 && r.grade<.86 && r.bend<.1);
  }
  assert(Math.hypot(...reports[0].mean.map((x,i)=>reports[1].mean[i]-x))>.01);
  console.log('Seam buffers, ridges, grade, foot contacts and return passed');
}).catch(e=>{console.error(e);process.exitCode=1;});
