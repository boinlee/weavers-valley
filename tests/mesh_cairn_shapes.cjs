// Each side comes from a different run of tracked ground. Test both the
// mounted videos and the aggregate-only neighbours made from one clip.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('efe37d174752','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {ridgeSurvey}=await import('./js/ridgeway.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const {walkerShape}=await import('./js/pathcheck.js');
    const body={radius:.77,height:2.71,step:.09},q=new V();
    const ray=new T.Ray(new V(),new V(0,-1,0));
    const m={worlds:0,paths:0,inherited:0,missing:0,blocked:0,animals:0,rays:0,probes:0,
      holes:0,err:0,grade:0,rejected:0,counts:[],lowest:10,highest:0,profiles:[],bad:[]};
    function inspect(g,generated,expected){
      const bvh=new MeshBVH(g.surface.geometry,{indirect:true});
      for(const side of g.paths.heights.sides){
        const s=side.shelf;
        const rows=expected[+(side.sign>0)];
        if(!s && !rows){m.missing++;continue;}
        if(!s || !rows || JSON.stringify(s.rows)!==JSON.stringify(rows))throw Error('Wrong half of the source');
        if(generated)m.inherited++;else {m.paths++;m.counts.push(s.count);}
        let peak=0;
        for(const offset of [-.48,-.24,0,.24,.48]){
          let last=null;
          for(let j=0;j<=128;j++){
            const u=s.from+(s.to-s.from)*j/128,x=side.sign*u,z=s.path(u)+offset,y=g.at(x,z);
            q.set(x,y,z);m.probes++;
            if(g.collision.occupied(q,walkerShape))m.blocked++;
            if(last)m.grade=Math.max(m.grade,Math.abs(y-last.y)/Math.hypot(x-last.x,z-last.z));
            if(!last)last=q.clone();else last.copy(q);
            if(offset)continue;
            if(g.collision.occupied(q,body)){
              m.animals++;if(m.bad.length<5)m.bad.push([m.worlds,generated,x,z]);
            }
            ray.origin.set(x,y+2,z);
            const hit=bvh.raycastFirst(ray,T.FrontSide,0,3);
            if(!hit)m.holes++;else m.err=Math.max(m.err,Math.abs(hit.point.y-y));
            m.rays++;peak=Math.max(peak,s.rise(u,z));
            if(s.rise(u,12)!==0 || s.rise(u,-12)!==0)throw Error('Touched seam');
          }
        }
        m.lowest=Math.min(m.lowest,peak);m.highest=Math.max(m.highest,peak);
        if(!generated)m.profiles.push([s.count,+peak.toFixed(3),+s.path(22.35).toFixed(2)]);
      }
    }
    for(const stop of t.stops){
      const info=await (await fetch('/api/worlds/'+stop.id+'/world.json')).json(),d=info.landscape;
      const {shelves}=ridgeSurvey(d);
      for(const bad of [{frames:[0,0,0]},{tracks:4},{survey:d.survey.map(q=>[...q.slice(0,6),0])}]){
        if(ridgeSurvey({...d,...bad}).shelves.some(Boolean))throw Error('Unsupported ground accepted');
        m.rejected++;
      }
      const reversed=ridgeSurvey({...d,survey:[...d.survey].reverse()}).shelves;
      if(JSON.stringify(reversed)!==JSON.stringify(shelves))throw Error('Depends on input order');
      for(const s of shelves.filter(Boolean))for(const edit of [
        a=>a[0].k--,a=>a[1].mm=Infinity,a=>a[2].color[0]=-1,a=>a.splice(1),a=>a[1].n=2]){
        const rows=structuredClone(s);edit(rows);
        if(ridgeSurvey({generated:{shelves:[rows]}}).shelves.some(Boolean))throw Error('Invalid inheritance');
        m.rejected++;
      }
      const g=new Terrain(d,t.vision,info.fps);
      try{
        g.connectSides(true);inspect(g,false,shelves);
        const extra=extension({id:stop.id,info,terrain:g},2,2).create().info.landscape;
        if(extra.tracks || extra.survey.length)throw Error('Copied observations onto a generated patch');
        const h=new Terrain(extra,t.vision);
        try{h.connectSides(true);inspect(h,true,shelves);}finally{h.dispose();}
      }finally{g.dispose();}
      m.worlds++;
    }
    return m;
  });
  console.log('shelves',JSON.stringify(m),errors);
  assert(m.paths>0 && m.paths===m.inherited && m.rays>0 && m.lowest>.48 && m.highest<1.2);
  assert.equal(m.holes+m.blocked+m.animals,0);
  assert(m.err<1e-5 && m.grade<.77);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
