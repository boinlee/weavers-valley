// Replay independent three-view reconstructions. Omit each stereo grid cell
// from the terrain once, and measure the real render mesh and the collider.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');

play('ef6178930ef9','outcrop',async({p,errors})=>{
  const jobs=(process.env.TRIPLES||'').split(',').filter(Boolean).map(name=>
    JSON.parse(fs.readFileSync(name,'utf8')).landscape);
  const held=process.env.STONE_HOLDOUT?JSON.parse(fs.readFileSync(process.env.STONE_HOLDOUT,'utf8')):[];
  const report=await p.evaluate(async({jobs,held})=>{
    const {S,THREE:T}=valley,cell=S.photo.trail.active;
    const {Terrain}=await import('./js/terrain.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const {stoneSurvey}=await import('./js/outcrop.js');
    const saved=cell.info.landscape;
    const {restoreEnds}=await import('./js/rockflank.js');
    const r=saved.outcrops[0].relief;
    if(r.bed){
      const patch={index:0,sides:r.flanks,bed:r.bed};
      const old=structuredClone(saved),prev=old.outcrops[0].relief;
      delete prev.bed;delete prev.bedVersion;
      for(const change of [b=>b.rows[0][2]+=1,b=>b.frames.reverse(),b=>b.rows[0]=null,
                           b=>b.rows.reverse(),b=>b.rows[1][6]=-1,b=>b.breaks=0]){
        const bad=structuredClone(patch);
        change(bad.bed);
        if(restoreEnds(old,[bad]) || prev.bed)throw Error('Invalid depth patch accepted');
      }
      if(!restoreEnds(old,[patch]) || !prev.bed || restoreEnds(old,[patch]))throw Error('Incorrect bed recovery');
    }
    const source=JSON.stringify(saved);
    for(const data of [{...saved,frames:[]},{...saved,outcrops:[]},
      {...saved,outcrops:saved.outcrops.map(o=>({...o,relief:{...o.relief,cap:null}}))}]){
      if(stoneSurvey(data)!==data)throw Error('Incomplete observations changed the floor');
    }
    const stats=a=>{
      const b=a.map(Math.abs).sort((x,y)=>x-y);
      return {n:b.length,mean:b.reduce((x,y)=>x+y,0)/b.length,p90:b[Math.floor(.9*b.length)],max:b.at(-1)};
    };
    function measure(data,g){
      const step=g.landmarks.find(o=>o.kind==='stoneBed');
      if(data.outcrops[0].relief.bed && !step)throw Error('Missing rock bed '+data.frames);
      const supports=step?.points.map(p=>[p.x,p.z,p.y,p.before,g.at(p.x,p.z)]);
      const stone=g.landmarks.find(m=>m.kind==='outcrop'),o=data.outcrops[0];
      const h=o.relief,c=h.camera;
      const wall=g.group.getObjectByName('Rock, fence and trunk surfaces');
      const pos=wall.geometry.attributes.position,v=new T.Vector3();
      const body={radius:.267,height:1.3,step:.09};
      const surface=new MeshBVH(g.surface.geometry,{indirect:true});
      const origin=new T.Vector3(),ray=new T.Ray(origin,new T.Vector3(0,-1,0));
      const project=(x,z)=>c.width*.5+c.fx*x/(2-z);
      // Bound every triangle by the outer rays of the two fitted
      // ends. An unmeasured edge retains its old vertical bearing.
      const xs=o.profile.map(([x,z])=>project(x,z));
      const flanks=stone.rim.filter(p=>p.flank);
      for(const {flank:{side,offsets,anchor:[x,z]}} of flanks){
        xs[side?xs.length-1:0]=project(x+(side?Math.max:Math.min)(...offsets),z);
      }
      let excess=0,over=0,base=0;
      for(let i=pos.count-3*stone.faces;i<pos.count;i++){
        v.fromBufferAttribute(pos,i);
        const u=project(v.x,v.z);
        if(v.y<g.at(v.x,v.z)-.001)continue;
        const e=Math.max(xs[0]-u,u-xs.at(-1));
        if(e>.05)over++;
        excess=Math.max(excess,e);
      }
      for(const [i,q] of stone.rim.entries())if(q.foot)base=Math.max(base,Math.abs(g.at(q.x,q.z)-h.base[i]));
      let gap=0,hits=0,peak=0,bend=0;
      const at=g.at;
      for(let i=-32;i<=32;i++)for(let j=-24;j<=24;j++){
        const x=stone.x+i*.05,z=stone.z+j*.05,y=at(x,z);
        origin.set(x,3,z);
        const hit=surface.raycastFirst(ray,T.DoubleSide);
        gap=Math.max(gap,Math.abs(hit.point.y-y));hits++;
        peak=Math.max(peak,Math.hypot(at(x+.05,z)-y,at(x,z+.05)-y)/.05);
        bend=Math.max(bend,Math.abs(at(x-.25,z)+at(x+.25,z)-2*y),Math.abs(at(x,z-.25)+at(x,z+.25)-2*y));
      }
      // For each held-out frame, intersect horizontal image rows
      // with the projected triangles. Include every generated facet.
      const xyz=[];
      for(let i=pos.count-3*stone.faces;i<pos.count;i++)xyz.push(pos.getX(i),pos.getY(i),pos.getZ(i));
      // Each camera is calibrated in the scale of the primary triple.
      // Transfer the mesh about the original eye, preserving its bearing.
      const ratio=saved.rail?.sourceDepth/data.rail?.sourceDepth;
      function compare(buffer){
        const edgeErrors=[],rows=[];
        for(const {frame,projection,ends} of held){
          if(data.frames.includes(frame)){
            if(data===saved)throw Error('Not a held-out view');
            continue;
          }
          const projected=[];
          for(let i=buffer.count-3*stone.faces;i<buffer.count;i++){
            v.fromBufferAttribute(buffer,i);
            v.x*=ratio;v.y=c.eye+(v.y-c.eye)*ratio;v.z=2+(v.z-2)*ratio;
            const [x,y,z]=projection.map(([a,b,c,d])=>a*v.x+b*v.y+c*v.z+d);
            projected.push([x/z,y/z]);
          }
          for(const [side,samples] of ends.entries()){
            const delta=[];
            for(const [row,measured] of samples){
              const xs=[];
              for(let i=0;i<projected.length;i+=3)for(let j=0;j<3;j++){
                const [x,y]=projected[i+j],[u,v]=projected[i+(j+1)%3];
                if((y>row)!==(v>row))xs.push(x+(u-x)*(row-y)/(v-y));
              }
              if(!xs.length)throw Error('Missing outline');
              delta.push((side?Math.max(...xs):Math.min(...xs))-measured);
            }
            rows.push(...delta);
            delta.sort((a,b)=>a-b);
            edgeErrors.push((delta[Math.floor(delta.length/2)]+delta[Math.ceil(delta.length/2)-1])*.5);
          }
        }
        return {edgeErrors,rows};
      }
      const {edgeErrors,rows}=compare(pos);
      let previous=null;
      if(rows.length && flanks.length){
        const plain={...o,relief:{...h,flanks:null}};
        const control=new Terrain({...data,outcrops:[plain,...data.outcrops.slice(1)]},null);
        try{
          const m=control.group.getObjectByName('Rock, fence and trunk surfaces');
          previous=stats(compare(m.geometry.attributes.position).rows);
        }finally{control.dispose();}
      }
      const evidence=g.evidence,points=data.survey.filter(q=>q[6]===4);
      const remaining=new Set(evidence.survey.map(q=>128*q[1]+q[0]));
      const detail=[];
      for(let k=0;k<4;k++){
        const subset=new Set(points.filter(([x,z])=>((x+3*z)&3)===k));
        const trial=new Terrain({...data,survey:data.survey.filter(q=>!subset.has(q))},null);
        try{
          for(const [i,j,mm] of subset){
            const x=i/3,z=j/3,y=g.at(x,z),d=Math.min(...o.profile.map(([a,b])=>Math.hypot(a-x,b-z)));
            const blocked=g.collision.occupied(new T.Vector3(x,y,z),body);
            const roof=g.collision.blocked(new T.Vector3(x,y+1.3,z),new T.Vector3(x,y-.15,z));
            detail.push({i,j,mm,d,blocked:!!blocked,rock:!remaining.has(j*128+i),roof:roof?y+1.3-roof.distance:null,
              held:trial.at(x,z)-mm/1000,full:y-mm/1000});
          }
        }finally{trial.dispose();}
      }
      const bank=detail.filter(q=>q.d<1.8&&!q.blocked);
      const close=detail.filter(q=>q.d<1.2&&!q.blocked);
      const sampled=evidence.survey.filter(q=>q[6]===4).length;
      return {xyz,supports,previous,frames:data.frames,flanks:flanks.length,rows:rows.length?stats(rows):null,outline:edgeErrors.length?stats(edgeErrors):null,excess,over,base,hits,gap,peak,bend,open:g.pathReport.unresolved,
        checked:evidence.reveal?.checked,sampled,excluded:points.length-sampled,
        bank:stats(bank.map(q=>q.held)),close:stats(close.map(q=>q.held)),fit:stats(bank.map(q=>q.full)),
        sand:stats(detail.filter(q=>!q.blocked).map(q=>q.held)),detail};
    }
    const out=[];
    for(const data of [cell.info.landscape,...jobs]){
      const g=data===cell.info.landscape?cell.terrain:new Terrain(data,null);
      try{out.push(measure(data,g));}finally{if(g!==cell.terrain)g.dispose();}
    }
    if(source!==JSON.stringify(saved))throw Error('Source survey changed');
    return out;
  },{jobs,held});
  if(process.env.STONE_REPORT)fs.writeFileSync(process.env.STONE_REPORT,JSON.stringify(report));
  for(const {xyz,detail,...row} of report)console.log('stone',JSON.stringify(row));
  for(const r of report){
    assert.deepEqual(r.open,[]);
    if(process.env.ROCK_BED)assert(r.supports?.length>=5);
    if(r.supports){
      const error=k=>r.supports.map(q=>Math.abs(q[k]-q[2]));
      const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
      assert(mean(error(4))<mean(error(3)) && mean(error(4))<.018 && Math.max(...error(4))<.045);
    }
    if(r.previous){
      assert.equal(r.previous.n,r.rows.n);
      assert(r.rows.mean<r.previous.mean && r.rows.p90<r.previous.p90);
    }
    assert(r.excess<.05 && !r.over && r.base<.002);
    assert(r.gap<1e-5 && r.hits>3000 && r.peak<.5 && r.bend<.1);
    assert.equal(r.checked,r.sampled);
    assert(r.excluded>0 && r.bank.n>=25 && r.bank.mean<.034 && r.fit.mean<.021);
    assert(r.detail.every(q=>!q.rock || q.blocked));
  }
  if(held.length){
    assert.equal(report[0].outline.n,12);
    assert.equal(report[0].rows.n,101);
    if(report[0].flanks){
      assert.equal(report[0].flanks,2);
      assert(report[0].rows.mean<.66 && report[0].rows.p90<1.25 && report[0].rows.max<6.2);
    }
    assert(report[0].outline.mean<1 && report[0].outline.max<2);
  }
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
