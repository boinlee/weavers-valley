// Read the measured angles back from the actual render mesh. Probe both
// ranges, then walk sideways and across a boundary without moving the mesh.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','ridge',async({p,move,snap,turn,tilt,state,errors})=>{
  const geom=await p.evaluate(()=>{
    const {S,THREE}=valley,t=S.photo.trail,mesh=t.slots.get(0).ridge;
    const {angles}=S.photo.info.landscape.ridge,vertices=mesh.geometry.attributes.position;
    const ray=new THREE.Raycaster();
    const centre=new THREE.Vector3(0,1.3,2).add(t.zero);
    const marks=[new THREE.Vector3(),new THREE.Vector3()];
    const r=window.rangeTest={jumps:0,maxFade:0,changed:0,missing:0,frames:0};
    const start=mesh.position.clone();
    let last;
    function observe(){
      if(S.photo?.trail!==t)return;
      const m=t.slots.get(0)?.ridge;
      r.frames++;
      if(!m)r.missing++;
      else{
        if(m!==mesh || !m.position.equals(start))r.changed++;
        if(last!==undefined){
          const delta=Math.abs(last-m.material.opacity);
          if(delta>.06)r.jumps++;
          r.maxFade=Math.max(r.maxFade,delta);
        }
        last=m.material.opacity;
      }
      requestAnimationFrame(observe);
    }
    requestAnimationFrame(observe);
    let lost=0;
    for(let i=0;i<720;i++){
      const a=(i+.21)*Math.PI/360;
      ray.set(centre,new THREE.Vector3(Math.sin(a),0,-Math.cos(a)));
      const hits=ray.intersectObject(mesh,false);
      if(!hits.some(h=>h.distance<60) || !hits.some(h=>h.distance>60))lost++;
    }
    const q=new THREE.Vector3(),heights=[-Infinity,-Infinity],samples=[];
    const centreAngle=angles.reduce((a,b)=>Math.abs(a[0])<Math.abs(b[0])?a:b)[0];
    for(let i=0;i<vertices.count;i++){
      q.fromBufferAttribute(vertices,i);
      const dist=Math.hypot(q.x,2-q.z),a=Math.atan2(q.x,2-q.z);
      if(dist>74)samples.push([a,(q.y-1.3)/dist]);
      const j=+(dist>60);
      if(Math.abs(a-centreAngle)<.0001 && q.y>heights[j]){
        heights[j]=q.y;marks[j].copy(q).add(start);
      }
    }
    window.peaks=marks;
    const maxError=Math.max(...angles.map(([a,h])=>
      Math.min(...samples.map(([b,k])=>Math.hypot(a-b,h-k)))));
    return {lost,maxError,count:angles.length,triangles:vertices.count/3,heights};
  });
  console.log('geometry',JSON.stringify(geom));
  assert.equal(geom.lost,0);assert(geom.maxError<1e-5 && geom.heights.every(h=>h>1.3));
  const points=()=>p.evaluate(()=>peaks.map(v=>v.clone().project(valley.app.camera).x*innerWidth*.5));
  await p.keyboard.press('i');await snap('ridge-evidence');
  assert((await p.locator('#surveyNote').innerText()).includes('능선'));
  await p.keyboard.press('Escape');
  await p.keyboard.press('v');await tilt(.104);await snap('ridge-front');
  await p.keyboard.down('Shift');
  try {
    await move('s','z',2.38);const start=await points();
    await move('d','x',3.41);const end=await points();await snap('ridge-side');
    const shift=start.map((x,i)=>x-end[i]);
    console.log('parallax',shift);
    assert(shift[0]-shift[1]>10 && shift[1]>10);
    await turn(Math.PI);await snap('ridge-rear');await turn(-Math.PI);
    await move('a','x',-.68);await move('w','z',-11.42);await snap('ridge-pass');
    await move('w','z',-20.12);assert.equal((await state()).index,1);
    await turn(Math.PI);await snap('ridge-away');
    await move('w','z',1.48);await snap('ridge-home');assert.equal((await state()).index,0);
    await turn(-Math.PI);await tilt(-.104);await p.keyboard.press('v');
  }finally{await p.keyboard.up('Shift');}
  const [r,m]=await p.evaluate(()=>[window.rangeTest,window.run]);
  console.log('walk',JSON.stringify(r),m.ids,errors);
  assert.equal(r.missing+r.changed+r.jumps+m.waiting,0);
  assert.equal(m.ids.length,3);assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
