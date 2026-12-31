// Compare the actual animated sole samples with their positions immediately
// before terrain adaptation in the very same frame, without seeking the mixer.
const {chromium}=require('playwright');
const path=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const worlds=['ef6178930ef9','efe37d174752','db4d96dfd79d','e0124fb3fdbd','c7b5a7ea79df'];
(async()=>{
 const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,args:process.env.DISPLAY?
   ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
 try{
  const errors=[];
  const p=await browser.newPage({viewport:{width:1180,height:740}});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,170));});
  for(const id of process.env.WORLDS?.split(',')||worlds){
   await p.goto('about:blank');
   await p.goto((process.env.URL||'http://localhost:8107/')+'#local-'+id);
   await p.waitForFunction(()=>window.valley?.S.photo?.hero && valley.S.photo.trail.slots.size===3);
   const {info,rows}=await p.evaluate(async id=>{
     const {S,THREE}=valley,t=S.photo.trail,h=S.photo.hero,r=h.feet;
     if(!r?.clip)throw Error('No profile');
     const info={n:r.clip.n,height:r.height,span:h.span,duration:h.clip.duration,feet:r.feet.length,field:!!r.field};
     // Compare the live clip to every original GLB translation and rotation.
     // The source model must stay intact, even for a reversed or padded take.
     const buf=await fetch('api/worlds/'+id+'/'+h.a.file).then(r=>r.arrayBuffer());
     const len=new DataView(buf).getUint32(12,true);
     const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,len)));
     const anim=doc.animations[0],tracks=new Map(h.clip.tracks.map(t=>[t.name,t]));
     info.reverse=!!h.a.meshReverse;info.channels=0;
     for(const {sampler,target} of anim.channels){
       const a=doc.accessors[anim.samplers[sampler].output],view=doc.bufferViews[a.bufferView];
       const size=a.type==='VEC3'?3:4;
       const raw=new Float32Array(buf,28+len+(view.byteOffset||0)+(a.byteOffset||0),a.count*size);
       const name=doc.nodes[target.node].name+(target.path==='translation'?'.position':'.quaternion');
       const track=tracks.get(name);
       if(!track || track.times.length!==info.n || track.getValueSize()!==size)throw Error(name+' length');
       for(let i=0;i<info.n;i++)for(let j=0;j<size;j++){
         const k=info.reverse?info.n-1-i:i;
         if(track.values[i*size+j]!==raw[k*size+j])throw Error(name+' frame '+i);
       }
       info.channels++;
     }
     const v=new THREE.Vector3(),center=new THREE.Vector3(),path=new THREE.Vector3();
     if(r.mesh.userData.contactRepair){
       const {clipShift}=await import('./js/contactclip.js');
       info.isolated=0;info.peakRatio=0;
       for(const curve of r.clip.curves){
         for(const k of [0,r.clip.n-1]){
           if(!curve.touch[k])continue;
           const i=k===0?k:k-1;
           const a=curve.positions[i],b=curve.positions[i+1];
           const delta=Math.hypot(a.x-b.x,a.z-b.z)/512;
           if(delta<1e-9)continue;
           let prev;
           for(let step=0;step<=512;step++){
             const u=step/512;
             const shift=clipShift(curve,i,u,r.height,v);
             const q=new THREE.Vector3().lerpVectors(a,b,u).add(shift);
             if(prev)info.peakRatio=Math.max(info.peakRatio,Math.hypot(q.x-prev.x,q.z-prev.z)/delta);
             prev=q;
           }
           info.isolated++;
         }
       }
     }
     const begin=h.mixer.time,rows=[];
     do{
       await new Promise(res=>requestAnimationFrame(res));
       const phase=(h.mixer.time/h.clip.duration)%2;
       const f=(1-Math.abs(phase-1))*(r.clip.n-1),j=Math.floor(f);
       const line={t:h.mixer.time,f,root:h.o.position.y,feet:[]};
       const bottom=Math.min(...r.feet.map(foot=>foot.low));
       for(const [k,foot] of r.feet.entries()){
         let low=Infinity,high=-Infinity;center.setScalar(0);
         for(const n of foot.points){
           r.mesh.getVertexPosition(n,v).applyMatrix4(r.mesh.matrixWorld);
           const gap=v.y-t.heightAt(v.x,v.z);
           low=Math.min(low,gap);high=Math.max(high,gap);center.add(v);
         }
         center.divideScalar(foot.points.length);
         const profile=r.clip.curves[k];
         const a=profile.positions[j],b=profile.positions[j+1]||a;
         path.lerpVectors(a,b,f-j).add(h.path[0]);
         const raw=foot.actual,offset=Math.hypot(raw.x-center.x,raw.z-center.z);
         const err=Math.hypot(raw.x-path.x,raw.z-path.z);
         line.feet.push({x:center.x,z:center.z,x0:raw.x,z0:raw.z,low,high,offset,err,
           lift:Math.max(0,foot.low-bottom-profile.bias)});
       }
       rows.push(line);
     }while(h.mixer.time-begin<2*Math.max(h.clip.duration,h.span) && rows.length<850);
     return {info,rows};
   },id);
   if(process.env.SHOTS){
     await p.screenshot({path:path.join(process.env.SHOTS,id+'.jpg'),quality:92});
     fs.writeFileSync(path.join(process.env.SHOTS,id+'.json'),JSON.stringify({info,rows}));
   }
   const summary={id,...info,frames:rows.length,feet:[],rootStep:0,low:1,air:0};
   for(let j=0;j<rows.length;j++){
     const ground=Math.min(...rows[j].feet.map(f=>f.low));
     summary.low=Math.min(summary.low,ground);
     if(ground>.025)summary.air++;
     if(j)summary.rootStep=Math.max(summary.rootStep,Math.abs(rows[j].root-rows[j-1].root));
   }
   for(let i=0;i<info.feet;i++){
     const m={contact:0,lift:0,gap:0,shift:0,error:0,before:0,after:0,samples:0};
     let last;
     for(const row of rows){
       const q=row.feet[i];
       m.shift=Math.max(m.shift,q.offset);m.error=Math.max(m.error,q.err);
       m.lift=Math.max(m.lift,q.lift);m.gap=Math.max(m.gap,q.low);
       if(Math.abs(q.low)<.02)m.contact++;
       if(last && Math.max(q.lift,last.lift)<.009*info.height){
         m.samples++;
         m.before+=Math.hypot(q.x0-last.x0,q.z0-last.z0);
         m.after+=Math.hypot(q.x-last.x,q.z-last.z);
       }
       last=q;
     }
     summary.feet.push(m);
   }
   console.log(JSON.stringify(summary,(k,v)=>typeof v==='number'?+v.toFixed(5):v));
   const before=summary.feet.reduce((s,f)=>s+f.before,0),after=summary.feet.reduce((s,f)=>s+f.after,0);
   assert(info.channels>0 && Math.abs(info.span-info.duration)<.001);
   if(worlds.includes(id)){
     assert.equal(info.reverse,id===worlds[1]);
     // Two walking animals have long, separate legs. The low dog has
     // four patches too, but there are short mesh paths between them.
     assert.equal(info.field,id===worlds[0] || id===worlds[2]);
   }
   if(id===worlds[3])assert.equal(info.n,14);
   if(id===worlds[2] && info.isolated!==undefined){
     assert(info.feet===4 && info.isolated>0 && info.peakRatio<=1.001,'short touchdown release');
     const foot=summary.feet[0];
     if(foot.samples>0)assert(foot.after<.04*foot.before,'brief contact');
   }
   assert(before>.1 && after<before*.55,'low-foot drift');
   assert(summary.air===0 && summary.low>-.022,'sole height');
   assert(summary.feet.every(f=>f.shift<=.094*info.height && f.error<.003 && f.contact>0),'profile');
   if(id===worlds[0]){
     assert.equal(info.feet,4);
     assert(summary.feet.every(f=>f.contact>rows.length*.25 && f.gap>.028 && f.gap<.1),'lift and plant');
   }
   assert.deepEqual(errors,[]);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});
