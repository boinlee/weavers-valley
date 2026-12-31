// Check the rendered landmarks against the source rays, independently of
// the survey solver. fx and dimensions are those of the two yard fixtures.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('e0124fb3fdbd','swing',async({p,errors})=>{
  const report=await p.evaluate(()=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const s=g.landmarks.find(o=>o.kind==='swing'),obs=t.active.info.landscape.swing;
    const k=s.registered?t.active.info.landscape.playground.truss:obs.truss,{feet:f,tops:b,braces:c}=s,origin=f[0];
    const points=[f[0],f[2],f[3],f[1],b[0],b[1],c[0][0],c[1][0],c[1][1],c[0][1]];
    const project=v=>{
      const q=v.clone().sub(origin).divideScalar(s.scale);
      const x=q.x+k.near,y=k.eye-q.y,z=1-q.z,cp=Math.cos(k.pitch),sp=Math.sin(k.pitch);
      const scale=762.364742/(y*sp+z*cp);
      return [480+x*scale,268+(y*cp-z*sp)*scale];
    };
    const proj=points.map(project);
    let measured=0,cordError=0,seatError=0;
    for(const [i,seat] of (k.suspension||[]).entries()){
      if(!seat)continue;
      measured++;
      const chair=s.hangers[i];
      if(!chair.observed)throw Error('Lost seat evidence');
      const level=(s.seats[i].y-origin.y)/(k.height*s.scale);
      for(const v of seat.levels)seatError=Math.max(seatError,Math.abs(level-v));
      for(const [j,line] of seat.lines.entries()){
        const {hinge,base}=chair.links[j];
        const [x,y]=project(hinge),[u,v]=project(base);
        for(let point=0;point<4;point+=2){
          const dx=line.pixel[point]-x,dy=line.pixel[point+1]-y;
          cordError=Math.max(cordError,Math.abs(dx*(v-y)-dy*(u-x))/Math.hypot(v-y,u-x));
        }
      }
    }
    let rays=0;
    function across(a,b){
      const dir=b.clone().sub(a);
      const n=new THREE.Vector3(dir.z,0,-dir.x).normalize();
      for(const at of [.18,.53,.72]){
        const q=a.clone().lerp(b,at);
        for(const sign of [-1,1]){
          const hit=g.collision.blocked(q.clone().addScaledVector(n,.18*sign),q.clone().addScaledVector(n,-.18*sign));
          if(hit)rays++;
        }
      }
    }
    f.forEach((v,i)=>across(v,b[i>>1]));
    c.forEach(pair=>across(...pair));across(...b);
    const residual=[];
    [...obs.supports,...obs.truss.legs.slice().reverse()].forEach((line,i)=>{
      if(!line)return;
      const [x,y,u,v]=line.pixel;
      const [a,h]=proj[i],[d,j]=proj[i===0||i===3?4:5];
      for(const [px,py] of [[x,y],[u,v]]){
        residual.push(Math.abs((px-a)*(j-h)-(py-h)*(d-a))/Math.hypot(j-h,d-a));
      }
    });
    for(const chair of s.hangers)for(const {hinge,base} of chair.links){
      // These lines may be perfectly vertical. Cast transverse to the beam.
      for(const ratio of [.21,.47,.79]){
        const point=hinge.clone().lerp(base,ratio);
        const n=b[0].clone().sub(b[1]).normalize();
        for(const sign of [1,-1]){
          if(g.collision.blocked(point.clone().addScaledVector(n,sign*.085),
            point.clone().addScaledVector(n,-sign*.085)))rays++;
        }
      }
    }
    return {rays,measured,cordError,seatError,feet:Math.max(...f.map(q=>Math.abs(g.at(q.x,q.z)-q.y))),
      joint:Math.max(...f.map((q,i)=>q.clone().lerp(b[i>>1],k.level).distanceTo(c[i>>1][i%2]))),
      transfer:Math.max(...proj.map(([x,y],i)=>Math.hypot(x-k.projected[i][0],y-k.projected[i][1]))),
      lineError:Math.max(...residual),mean:residual.reduce((a,b)=>a+b,0)/residual.length};
  });
  console.log(report);
  assert.equal(report.rays,66);
  if(process.env.SEATS)assert.equal(report.measured,Number(process.env.SEATS));
  assert(report.cordError<3 && report.seatError<.018);
  assert(report.joint<1e-6 && report.feet<1e-5 && report.transfer<1 && report.lineError<14);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
