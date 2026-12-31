// Vary the terrain seed, longitudinal estimate and cropped side on disposable
// copies. A shed must leave a route around all four walls, not just a doorway.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('c7b5a7ea79df','shed',async({p,errors})=>{
  const rows=await p.evaluate(async()=>{
    const {Terrain}=await import('./js/terrain.js');
    const {poseGate}=await import('./js/yardgate.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const {S,THREE}=valley,base=S.photo.info.landscape;
    const q=new THREE.Vector3(),rows=[];
    const observed=base.courtyard?.window;
    for(let i=0;i<(observed?24:12);i++){
      const data=structuredClone(base);
      data.seed=(data.seed+Math.imul(i%12,0x9e3779b9))>>>0;
      data.window.side=i%2?1:-1;
      data.window.span=[.23,.268,.333][Math.floor(i/2)%3];
      // Include both an incompatible crop (which must fall back) and
      // a compatible reflected room, along with the original evidence.
      if(i>=12){
        const plane=data.courtyard.window;
        plane.side=data.window.side;plane.x=plane.side*Math.abs(plane.x);
      }
      const g=new Terrain(data,null);
      try{
        // Park the actual solid leaves before testing the lane shoulders.
        for(const gate of g.gates??[])poseGate(gate,1);
        const {x,z,half,depth,registered}=g.building.mark;
        const row={i,total:0,hits:0,first:null,invalid:g.pathReport.unresolved,registered,
          expected:!!observed&&(i>=12||data.window.side===observed.side),joins:0,grade:0};
        function check(a,b){
          row.total++;
          if(g.collision.resolve(q.set(a,g.at(a,b),b),walkerShape)){
            row.hits++;
            row.first??=[+a.toFixed(3),+b.toFixed(3)];
          }
        }
        const w=half+.48,d=depth+.48;
        if(registered){
          const [front,side,back]=g.paths.alley.lanes;
          const s=data.window.side,porch=g.paths.porch;
          const link=(a,b)=>{row.joins=Math.max(row.joins,Math.abs(a-b));};
          link(porch.center(side.to),s<0?front.from:front.to);
          link(g.paths.side(s,side.from),s<0?back.from:back.to);
          link(side.center(side.to),s<0?front.to:front.from);
          link(side.center(side.from),s<0?back.to:back.from);
          for(const lane of g.paths.alley.lanes)for(const delta of [-.14,0,.14]){
            let prev;
            for(let j=0;j<=80;j++){
              const t=lane.from+(lane.to-lane.from)*j/80,v=lane.center(t)+delta;
              const x=lane.across?t:v,z=lane.across?v:t,y=g.at(x,z);
              if(prev)row.grade=Math.max(row.grade,Math.abs(y-prev.y)/Math.hypot(x-prev.x,z-prev.z));
              prev={x,y,z};check(x,z);
            }
          }
        }
        for(let n=0;n<=64;n++){
          const t=n/64;
          for(const sign of [-1,1]){
            check(x+sign*w,z+(2*t-1)*d);check(x+(2*t-1)*w,z+sign*d);
          }
          const {center,from,to}=g.paths.porch;
          const pos=from+(to-from)*t;
          for(const delta of [-.14,0,.14])check(center(pos)+delta,pos);
          check(x,z+depth*t);
        }
        rows.push(row);
      }finally{g.dispose();}
    }
    return rows;
  });
  console.log(JSON.stringify(rows));
  assert.deepEqual(errors,[]);
  for(const r of rows){
    assert.equal(r.hits,0);assert.deepEqual(r.invalid,[]);
    assert.equal(r.registered,r.expected);
    assert(r.joins<1e-5 && r.grade<.85);
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
