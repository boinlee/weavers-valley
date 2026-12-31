// Record the actual deformed underside, including vertices influenced by
// several feet and those fixed to the torso. The measurement never reads
// the contact solver's clearance or changes its animation clock.
const assert=require('node:assert/strict');
async function ankleProbe(p){
  const meta=await p.evaluate(()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,h=t.companion,r=h.feet,mesh=r.mesh;
    const {boundingBox:b,attributes:{position,skinIndex,skinWeight}}=mesh.geometry;
    if(r.field)throw Error('Use the hoof probe for surface-weighted legs');
    const v=new T.Vector3(),n=r.feet.length,ids=[],links=new Map();
    const count={fixed:0,shared:0,weak:0,full:0};
    const rows=r.feet.map((f,k)=>{
      for(const j of f.joints)links.set(j.bone,{k,gain:j.gain});
      return {f,here:new T.Vector3(),last:new T.Vector3(),step:-1};
    });
    let maxWeight=0;
    for(let i=0;i<position.count;i++){
      if(position.getY(i)>=b.min.y+(b.max.y-b.min.y)*.1)continue;
      const weights=new Float64Array(n);
      for(let a=0;a<4;a++){
        const l=links.get(mesh.skeleton.bones[skinIndex.getComponent(i,a)]);
        if(l)weights[l.k]+=skinWeight.getComponent(i,a)*l.gain;
      }
      const total=weights.reduce((s,w)=>s+w,0);
      maxWeight=Math.max(maxWeight,total);
      const kind=total===0?'fixed':weights.filter(w=>w>.001).length>1?'shared':total<.94?'weak':'full';
      ids.push({i,kind,weights});count[kind]++;
    }
    const m=window.ankles={frames:0,moving:0,turns:0,grade:0,below:0,above:0,deep:0,under:0,
      lost:0,unloaded:0,noTouch:0,stance:0,air:0,drift:[],millimetre:0,top:0,
      worst:null,sliding:null,deepest:{fixed:0,shared:0,weak:0,full:0},types:{fixed:0,shared:0,weak:0,full:0},
      feet:n,vertices:ids.length};
    const last=h.pos.clone();
    let prev=h.turn;
    function tick(){
      if(m.done || S.photo?.trail!==t)return;
      const d=Math.hypot(h.pos.x-last.x,h.pos.z-last.z),turn=h.turn-prev;
      last.copy(h.pos);prev=h.turn;
      const moving=d>.014 && r.blend>.97;
      m.frames++;if(moving)m.moving++;
      if(Math.abs(turn)>.05)m.turns++;
      if(r.slope?.length()>.17)m.grade++;
      if(!h.follow||!h.o.visible)m.lost++;
      if(!t.slotAt(h.pos.x,h.pos.z))m.unloaded++;
      let low=Infinity;
      for(const entry of ids){
        const {i,kind}=entry;
        mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
        const dy=v.y-t.actorHeight(h,v.x,v.z);
        if(!Number.isFinite(dy))throw Error('Non-finite support height');
        low=Math.min(low,dy);
        m.deepest[kind]=Math.min(m.deepest[kind],dy);
        if(dy<-.0001){m.under++;m.types[kind]++;}
        if(dy<m.below){
          m.below=dy;
          m.worst={i,kind,frame:m.frames,d,turn,blend:r.blend,weights:[...entry.weights],where:h.pos.clone().sub(t.zero).toArray()};
        }
      }
      if(low<-.0001)m.deep++;
      if(low>.02)m.noTouch++;
      m.above=Math.max(m.above,low);
      const step=Math.floor(r.phase);
      for(const row of rows){
        const {f,here,last}=row;
        if(f.swing || !moving){row.step=-1;continue;}
        let gap=Infinity;here.setScalar(0);
        for(const i of f.points){
          mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);here.add(v);
          gap=Math.min(gap,v.y-t.actorHeight(h,v.x,v.z));
        }
        here.divideScalar(f.points.length);
        m.stance++;
        if(gap>.02)m.air++;
        if(row.step===step){
          const slide=Math.hypot(here.x-last.x,here.z-last.z);
          m.drift.push(slide);
          if(slide>.001)m.millimetre++;
          if(slide>m.top){m.top=slide;m.sliding={frame:m.frames,d,turn,blend:r.blend,where:h.pos.clone().sub(t.zero).toArray()};}
        }
        row.step=step;last.copy(here);
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {maxWeight,count,field:!!r.field,feet:n};
  });
  console.log('ankleMeta',JSON.stringify(meta));
  return async()=>{
    const report=await p.evaluate(()=>{
      const m=window.ankles;m.done=true;
      const a=m.drift.sort((a,b)=>a-b),n=a.length;
      m.maxDrift=a.at(-1)??0;
      m.drift=[n,...[.5,.9,.99].map(q=>a[Math.floor((n-1)*q)])];
      return m;
    });
    console.log('ankle',JSON.stringify(report));
    assert(report.frames>100 && report.vertices>100 && report.moving>100);
    assert(report.stance>100 && report.drift[0]>50 && report.grade>15);
    assert.equal(report.lost+report.unloaded+report.under,0);
    assert(report.noTouch/report.frames<.01 && report.air/report.stance<.05);
    assert(report.drift[3]<.01,'99th percentile stance drift');
    return report;
  };
}
module.exports={ankleProbe};
