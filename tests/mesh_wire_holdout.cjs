// Exclude each multiview ground cell from both the terrain prior and the
// fence fit exactly once. This checks interpolation, not absolute accuracy.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','wire',async({p,errors})=>{
  const report=await p.evaluate(async()=>{
    const {S}=valley,t=S.photo.trail,source=t.active.info.landscape;
    const {Terrain}=await import('./js/terrain.js');
    const {seatFence}=await import('./js/fencerow.js');
    const {rail,survey}=source;
    const anchors=rail.anchors.filter(p=>p.contact);
    const points=survey.filter(q=>q[6]===4);
    const held=[],fit=[];
    for(let k=0;k<4;k++){
      const subset=new Set(points.filter(([x,z])=>((x+3*z)&3)===k));
      const terrain=new Terrain({...source,survey:survey.filter(q=>!subset.has(q))},null);
      try{
        for(const [i,j,mm] of subset){
          const x=i/3,z=j/3,d=Math.min(...anchors.map(a=>Math.hypot(a.x-x,a.z-z)));
          const residual=g=>Math.abs(g.at(x,z)-mm/1000);
          held.push([d,residual(terrain)]);fit.push([d,residual(t.active.terrain)]);
        }
      }finally{terrain.dispose();}
    }
    function errors(list,reach){
      const a=list.filter(([d])=>d<reach).map(([,v])=>v).sort((a,b)=>a-b);
      return a.length?{n:a.length,mean:a.reduce((x,y)=>x+y)/a.length,p90:a[Math.floor(a.length*.9)],max:a.at(-1)}:null;
    }
    const grid={N:257,rows:97,res:4,width:32,half:12,survey};
    const y=new Float32Array(grid.N*grid.rows),fixed=new Uint8Array(y.length);
    const timings=[];
    for(let i=0;i<22;i++){
      y.fill(.15);
      const start=performance.now();
      seatFence(rail,y,fixed,grid);
      timings.push(performance.now()-start);
    }
    timings.sort((a,b)=>a-b);
    return {count:points.length,held:errors(held,100),fit:errors(fit,100),close:errors(held,1.8),
      nearby:errors(fit,1.8),median:timings[11],p90:timings[19],max:timings.at(-1)};
  });
  console.log('sample',JSON.stringify(report));
  assert.equal(report.count,report.held.n);
  if(process.env.WORLD==='db4d96dfd79d'){
    assert(report.count>=20 && report.held.mean<.03 && report.fit.mean<.001);
  }else{
    assert(report.close.n>=40 && report.close.mean<.028 && report.close.p90<.055);
    assert(report.held.mean<.044);
  }
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
