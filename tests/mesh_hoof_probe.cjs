// Follow the actual deformed points across a stance, including the tips
// that the ankle solver did not select as representative contacts.
const assert=require('node:assert/strict');
async function hooves(p){
  const meta=await p.evaluate(()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,h=t.companion,r=h.feet;
    const m=r.mesh,{attributes:{position:a,legWeights:w},boundingBox:b}=m.geometry;
    if(!w || !h.eyes?.anchors || r.feet.length!==4)throw Error('Expected four feet and eye anchors');
    const v=new T.Vector3(),q=new T.Vector3(),mid=new T.Vector3();
    for(const f of r.feet)mid.addScaledVector(f.center,.25);
    const head=new T.Vector3();
    for(const j of h.eyes.anchors)head.addScaledVector(v.fromBufferAttribute(a,j),.5);
    const dir=head.clone().sub(mid);dir.y=0;dir.normalize();
    const feet=r.feet.map((f,k)=>({ids:[],foot:f,centre:new T.Vector3(),prev:new T.Vector3(),
      last:-1,k,tip:[0,0],axis:f.center.dot(dir)}));
    let other=0;
    for(let i=0;i<a.count;i++){
      if(a.getY(i)>=b.min.y+.1*(b.max.y-b.min.y))continue;
      const row=feet.find(({k})=>w.getComponent(i,k)>.94);
      if(!row){other++;continue;}
      const half=+(v.fromBufferAttribute(a,i).dot(dir)>row.axis);
      row.tip[half]++;row.ids.push([i,half]);
    }
    const report=window.hooves={frames:0,toe:0,heel:0,low:0,high:0,under:0,noContact:0,
      stance:0,stuck:0,stable:0,slip:[],heading:[],total:0,worst:[],turn:0,grade:0,
      lost:0,angular:[],diagonal:[],reach:0,stanceGap:[],live:[],straight:[]};
    const live=new T.Vector3(),face=new T.Vector3();
    const last=h.pos.clone();let angle=h.turn;
    function tick(){
      if(S.photo?.trail!==t || report.done)return;
      requestAnimationFrame(tick);
      const run=new T.Vector3().subVectors(h.pos,last);run.y=0;const d=run.length();
      let alpha=0;
      const moving=d>.03 && r.blend>.95,straight=Math.abs(h.turn-angle)<.01;
      if(moving){
        // Separate the rig's facing direction from the moving pose.
        // The latter includes the filmed head tilt and the planted feet.
        face.setScalar(0);
        for(const j of h.eyes.anchors)face.addScaledVector(m.getVertexPosition(j,v).applyMatrix4(m.matrixWorld),.5);
        live.setScalar(0);
        q.copy(dir).transformDirection(m.matrixWorld);q.y=0;q.normalize();
        alpha=Math.acos(T.MathUtils.clamp(q.dot(run)/d,-1,1))*180/Math.PI;
        report.heading.push(alpha);
        if(straight)report.angular.push(alpha);
      }
      if(Math.abs(h.turn-angle)>.045)report.turn++;
      angle=h.turn;last.copy(h.pos);
      if(r.slope?.length()>.17)report.grade++;
      report.frames++;
      const step=Math.floor(r.phase);
      let floor=Infinity,best=Infinity;
      for(const row of feet){
        const {foot:f,k,centre:c,prev}=row;
        const gaps=[Infinity,Infinity];
        for(const [i,half] of row.ids){
          m.getVertexPosition(i,v).applyMatrix4(m.matrixWorld);
          gaps[half]=Math.min(gaps[half],v.y-t.actorHeight(h,v.x,v.z));
        }
        const low=Math.min(...gaps);
        report.total+=row.ids.length;
        floor=Math.min(floor,low);
        report.toe=Math.min(report.toe,gaps[1]);report.heel=Math.min(report.heel,gaps[0]);
        if(low<-.0001){
          report.under++;
          if(!f.swing)report.stuck++;
        }
        if(low<report.low){
          report.low=low;
          report.worst={k,frame:report.frames,pos:h.pos.clone().sub(t.zero).toArray(),swing:f.swing,blend:r.blend,angle:alpha,gaps};
        }
        c.setScalar(0);
        for(const i of f.points)c.add(m.getVertexPosition(i,v).applyMatrix4(m.matrixWorld));
        c.divideScalar(f.points.length);
        live.addScaledVector(c,.25);
        if(f.swing || r.blend<.97 || d<.015){row.last=-1;continue;}
        report.stance++;
        report.stanceGap.push(low);
        if(low>.02)report.lost++;
        if(low<.01)report.stable++;
        // Only compare the same contact phase of the same hoof.
        if(row.last===step){
          const dist=Math.hypot(c.x-prev.x,c.z-prev.z);
          report.slip.push(dist);
          if(dist>.001)report.reach++;
          best=Math.min(best,dist);
        }
        row.last=step;prev.copy(c);
      }
      if(moving){
        face.sub(live);face.y=0;face.normalize();
        const value=Math.acos(T.MathUtils.clamp(face.dot(run)/d,-1,1))*180/Math.PI;
        report.live.push(value);
        if(straight)report.straight.push(value);
      }
      if(Number.isFinite(best))report.diagonal.push(best);
      if(floor>.02)report.noContact++;
      report.high=Math.max(report.high,floor);
    }
    requestAnimationFrame(tick);
    return {feet:feet.map(({tip,foot})=>[tip,foot.support.length]),other,dir:dir.toArray(),front:h.dir,moves:h.moves};
  });
  console.log('hoofMeta',JSON.stringify(meta));
  return async()=>{
    const report=await p.evaluate(()=>{
      const a=window.hooves;a.done=true;
      for(const key of ['slip','angular','heading','stanceGap','diagonal','live','straight']){
        const list=a[key].sort((a,b)=>a-b),n=list.length;
        a[key]=[n,...[.5,.9,.99,1].map(f=>list[Math.floor((n-1)*f)])];
      }
      return a;
    });
    console.log('hoof',JSON.stringify(report));
    assert(report.total>100000 && report.stance>150 && report.slip[0]>100);
    assert(report.turn>4 && report.grade>30 && report.straight[0]>40);
    assert(report.toe>-.0001 && report.heel>-.0001 && report.noContact===0);
    assert(report.straight[1]<25 && report.heading[1]<16);
    assert(report.lost/report.stance<.015 && report.reach/report.slip[0]<.12);
    return report;
  };
}
module.exports={hooves};
