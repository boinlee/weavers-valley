// Sample the rebuilt mesh and a fresh copy without the per-span evidence.
// WIRE_SAMPLES exports both centre lines for the additional camera checks.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const frontal=process.env.WORLD==='db4d96dfd79d';
play('ef6178930ef9',frontal?'ridge':'wire',async({p,errors})=>{
  const {samples,report}=await p.evaluate(async()=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const {Terrain}=await import('./js/terrain.js');
    const data=structuredClone(t.active.info.landscape);
    delete data.rail.cables;
    for(const p of data.rail.anchors){delete p.ties;delete p.tieOrigin;}
    const legacy=new Terrain(data,null);
    const rows=g=>g.landmarks.filter(o=>o.oblique);
    const old=rows(legacy),samples=[];
    const point=({a,b,sag},t)=>{
      const v=a.clone().lerp(b,t);
      v.y-=4*sag*t*(1-t);return v;
    };
    const line=w=>Array.from({length:35},(_,j)=>point(w,.12+.76*j/34).toArray());
    const report={spans:0,count:0,continued:0,measured:0,three:0,sampled:0,through:0,
      contacts:0,minGap:1,minFloor:1,miss:[],holes:[],unsupported:0,approaches:0,push:0};
    for(const [i,row] of rows(g).entries())for(const [j,span] of row.spans.entries()){
      report.spans++;
      let prev;
      for(const [n,w] of span.wires.entries()){
        report.count++;
        const before=old[i].spans[j].wires[n];
        if(w.views){
          if(!span.observed || ![3,5,6,7].includes(w.views)||w.support<45)report.unsupported++;
          report.measured++;if(w.views===7)report.three++;
        }
        if(!span.observed && w.sag>0 && !w.views && !w.bands)report.continued++;
        if(span.observed)samples.push({u:row.posts.slice(j,j+2).map(p=>p.pixel[0]),
          n,views:w.views,old:line(before),now:line(w)});
        // Start in the hollow centre of the tube. Both ends must enter
        // the wood or collar before the centreline terminates.
        for(const end of [0,1]){
          const tip=point(w,end);
          const step=Math.min(.15,.065/w.a.distanceTo(w.b));
          const start=point(w,end?1-step:step);
          const hit=g.collision.blocked(start,tip);
          if(hit)report.contacts++;else report.holes.push([i,j,n,end]);
        }
        const normal=new THREE.Vector3(w.b.z-w.a.z,0,w.a.x-w.b.x).normalize();
        for(let m=1;m<=9;m++){
          const at=m/10,mid=point(w,at);
          report.minFloor=Math.min(report.minFloor,mid.y-w.radius-g.at(mid.x,mid.z));
          const cross=(v,sign)=>g.collision.blocked(v.clone().addScaledVector(normal,.18*sign),
            v.clone().addScaledVector(normal,-.18*sign));
          for(const sign of [1,-1]){
            const hit=cross(mid,sign);
            if(hit && Math.abs(hit.distance-(.18-w.radius))<.008)report.sampled++;
            else report.miss.push([i,j,n,m,sign,hit?.distance]);
          }
          if(prev){
            const low=point(prev,at);
            report.minGap=Math.min(report.minGap,mid.y-low.y-prev.radius-w.radius);
            if(!cross(mid.lerp(low,.5),1))report.through++;
          }
        }
        prev=w;
      }
    }
    // A late broad-phase switch used to push an approaching player
    // backward by up to .13 even for a move of .012. Skip paths that
    // already start inside a neighbouring obstruction.
    const probe=new THREE.Vector3(),body={radius:.267,height:1.3,step:.09};
    for(const row of rows(g))for(const post of row.posts){
      for(let i=0;i<32;i++){
        const angle=Math.PI*i/16;
        for(let d=.82;d>.1;d-=.012){
          const x=post.x+Math.sin(angle)*d,z=post.z+Math.cos(angle)*d;
          probe.set(x,g.at(x,z),z);
          if(!g.collision.resolve(probe,body))continue;
          if(d<=.819){
            report.approaches++;
            report.push=Math.max(report.push,Math.hypot(probe.x-x,probe.z-z));
          }
          break;
        }
      }
    }
    legacy.dispose();
    return {samples,report};
  });
  if(process.env.WIRE_SAMPLES)fs.writeFileSync(process.env.WIRE_SAMPLES,JSON.stringify(samples));
  console.log('wire sections',JSON.stringify(report));
  if(frontal)assert.equal(report.continued,24);
  assert(report.measured>=14 && report.three>=8 && report.unsupported===0);
  assert.equal(report.contacts,2*report.count);
  assert(report.approaches>(frontal?140:190) && report.push<.016);
  assert(report.minGap>.05 && report.minFloor>.025);
  assert.equal(report.through,9*(report.count-report.spans));
  assert.equal(report.sampled,18*report.count);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
