// Exercise the actual 3D mesh, its collision shell and the fixed deck camera.
// The previous layout is constructed in memory, never saved over a user world.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {play}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors})=>{
  const report=await p.evaluate(async()=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const land=t.active.info.landscape,site=land.playground;
    const {Terrain}=await import('./js/terrain.js');
    const {poseGate,planGates}=await import('./js/yardgate.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const {width:w,height:h,fx,fy,pitch,originZ,eye}=g.board.camera;
    const V=THREE.Vector3;
    const cam=new THREE.PerspectiveCamera(Math.atan(h*.5/fy)*360/Math.PI,w*fy/(h*fx),.025,160);
    cam.position.set(0,eye,originZ);cam.rotation.x=-pitch;cam.updateMatrixWorld();
    const project=v=>{
      const q=new V(v.x,v.y,v.z).project(cam);
      return [(q.x+1)*w/2,(1-q.y)*h/2];
    };
    function inspect(grid){
      const s=grid.landmarks.find(o=>o.kind==='swing'),f=s.feet,b=s.tops,c=s.braces;
      const points=[f[0],f[2],f[3],f[1],b[0],b[1],c[0][0],c[1][0],c[1][1],c[0][1]];
      const pixels=points.map(project);
      const segments=[[0,4],[1,5],[2,5],[3,4],[6,9],[4,5]];
      const lines=segments.map(pair=>pair.map(i=>pixels[i]));
      const result={lines,registered:s.registered,contacts:s.contacts,transfer:0,rope:0,
        feet:0,ray:0,hits:0,posts:0,solid:0,gate:0,pads:0,open:0,grade:0,wall:[],seams:[],tinted:0,boards:0,frontBars:0,rearBars:0};
      const ground=new MeshBVH(grid.surface.geometry,{indirect:true});
      const ray=new THREE.Ray(new V(),new V(0,-1,0));
      function check(q){
        ray.origin.set(q.x,q.y+.4,q.z);
        const hit=ground.raycastFirst(ray,THREE.DoubleSide,0,.8);
        if(!hit)throw Error('No surface at '+JSON.stringify(q));
        result.feet=Math.max(result.feet,Math.abs(grid.at(q.x,q.z)-q.y));
        result.ray=Math.max(result.ray,Math.abs(hit.point.y-q.y));result.pads++;
      }
      const coll=grid.collision;
      function across(a,b){
        const dir=b.clone().sub(a);
        const n=new V(dir.z,0,-dir.x).normalize();
        if(n.lengthSq()<.01)n.set(1,0,0);
        for(const t of [.18,.53,.72]){
          const q=a.clone().lerp(b,t);
          for(const sign of [-1,1])if(coll.blocked(q.clone().addScaledVector(n,.17*sign),
            q.clone().addScaledVector(n,-.17*sign)))result.hits++;
        }
      }
      for(const v of f)check(v);
      for(const [a,b] of [...segments,[7,8]])across(points[a],points[b]);
      for(const [i,hanger] of s.hangers.entries()){
        for(const [j,{hinge,base}] of hanger.links.entries()){
          across(hinge,base);
          const line=site.truss.suspension[i]?.lines[j];if(!line)continue;
          const [x,y]=project(hinge),[u,v]=project(base);
          for(const k of [0,2]){
            const [a,b]=line.pixel.slice(k);
            result.rope=Math.max(result.rope,Math.abs((a-x)*(v-y)-(b-y)*(u-x))/Math.hypot(u-x,v-y));
          }
        }
      }
      result.transfer=Math.max(...pixels.map(([x,y],i)=>Math.hypot(x-site.truss.projected[i][0],y-site.truss.projected[i][1])));
      const fences=grid.landmarks.filter(r=>r.kind==='fence');
      const z=fences[0].a.z,near=Math.min(...f.map(v=>v.z));
      result.passage=near-z;
      for(const fence of fences)for(const post of fence.posts){
        const {x,y,z,height,seam}=post;
        check(post);result.posts++;
        const rows=[1,...[...fence.levels].reverse(),0].map(a=>project(new V(x,y+a*height,z))[1]);
        result.wall.push(rows);
        if(seam!=null)result.seams.push([seam,project(new V(x,y+.5*height,z))[0]]);
        for(const sign of [1,-1])if(coll.blocked(new V(x,y+.85,z+.36*sign),new V(x,y+.85,z-.36*sign)))result.solid++;
      }
      for(const wall of fences)for(const board of wall.boards){
        result.boards++;
        if(board.sample!=null)result.tinted++;
        for(const level of wall.levels){
          const {x,z}=board,y=grid.at(x,z)+level*wall.a.height;
          const start=new V(x,y,z+.35),end=new V(x,y,z-.35);
          const front=coll.blocked(start,end),back=coll.blocked(end,start);
          if(front && front.distance<.29)result.frontBars++;
          if(back && back.distance<.27)result.rearBars++;
        }
      }
      for(let x=-1.18;x<=1.18;x+=.05){
        if(coll.resolve(new V(x,grid.at(x,z),z),walkerShape))result.gate++;
      }
      for(let x=.84;x<7.42;x+=.045)for(const a of [.35,.5,.65]){
        const v=z+a*(near-z),y=grid.at(x,v);
        if(coll.resolve(new V(x,y,v),{...walkerShape,radius:.33}))result.open++;
      }
      for(let j=0;j<=164;j++)for(let i=0;i<314;i++){
        const x=-7.85+.05*i,v=-11.85+.05*j,y=grid.at(x,v);
        const grade=Math.hypot(grid.at(x+.05,v)-y,grid.at(x,v+.05)-y)/.05;
        if(grade>result.grade){result.grade=grade;result.where=[x,v];}
      }
      return result;
    }
    const old=structuredClone(land);delete old.playground;
    const prior=new Terrain(old,null);
    const gate=g.gates?.[0],closed=gate?.phase;
    if(gate)poseGate(gate,1);
    const before=inspect(prior),after=inspect(g);
    if(gate){
      poseGate(gate,closed);
      after.inferredSide=gate.inferredSide;
      after.coverage=g.panelFrame.gates[0].coverage;
      // A gap in the samples alone is not evidence that the boards
      // continue behind a subject. Invalid support must keep the lane.
      after.unsupported=['missing','duplicate','weak'].map(mode=>{
        const sample=structuredClone(land),run=sample.playground.fence.run;
        if(mode==='missing')delete run.covered;
        if(mode==='duplicate')run.covered.fill(run.covered[0]);
        if(mode==='weak')run.strips=run.strips.filter(row=>row[0]<w*.32);
        const frame={...g.panelFrame,gates:[]};
        planGates(sample,frame,gate.b);
        return frame.gates.length;
      });
    }
    prior.dispose();
    const bad=structuredClone(land);bad.playground.truss.eye*=.55;
    const rejected=new Terrain(bad,null);
    const invalid=!!rejected.panelFrame||!rejected.board;rejected.dispose();
    return {before,after,invalid,unresolved:g.pathReport.unresolved,
      source:site.members.map(m=>m.line),rows:land.panels.rows};
  });
  if(process.env.PLAY_REPORT)fs.writeFileSync(process.env.PLAY_REPORT,JSON.stringify(report));
  const {before:a,after:b,rows}=report;
  for(const row of [a,b]){
    row.wallError=Math.max(...row.wall.flatMap(r=>r.map((v,i)=>Math.abs(v-rows[i]))));
    console.log(JSON.stringify({...row,lines:undefined,wall:undefined}));
  }
  assert(!a.registered && b.registered && !report.invalid);
  assert(b.transfer<.03 && b.rope<3 && b.wallError<.01);
  assert(b.feet<1e-6 && b.ray<1e-6 && b.pads===b.posts+4);
  assert(b.seams.length>=2 && b.seams.every(([x,y])=>Math.abs(x-y)<.1));
  assert(b.tinted>=10 && b.frontBars===b.boards*2 && b.rearBars===b.boards*2);
  assert(b.hits===66 && b.solid===b.posts*2 && b.gate+b.open===0);
  if(process.env.FIXED==='1'){
    assert.equal(b.inferredSide,1);
    assert(b.coverage>.35 && b.coverage<.43);
    assert.deepEqual(b.unsupported,[0,0,0]);
  }
  assert(b.passage>1.42 && b.grade<.79);
  assert.deepEqual(report.unresolved,[]);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
