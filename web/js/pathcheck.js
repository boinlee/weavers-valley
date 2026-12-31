// Fit small detours after the video-derived obstacles and their collision
// triangles exist. Never move a measured object to make the map look clear.
import {Vector3,MathUtils} from 'three';
import {descent} from './descent.js';

// This rig adjusts each landing against ankle-high stones. Animals and
// other visitors without that foot solver retain their full toe margin.
export const walkerShape={radius:.267,height:1.3,step:.09,shortSteps:true};
const padding=.033;
const gauge={...walkerShape,radius:walkerShape.radius+padding,height:walkerShape.height+padding,step:walkerShape.step-padding};
const smooth=MathUtils.smoothstep;

// A compact vehicle can fit beside the centre path but intersect the
// off-centre starting line. Move the spawn inwards until a straight walk
// clears both the foreground props and the handlebar with room to spare.
export function entryOffset(terrain,preferred){
  const cycle=terrain.landmarks.find(o=>o.kind==='tricycle' && o.registered);
  if(terrain.board && terrain.extras[0]?.rest){
    // Leave a toe margin even at the extreme of the tracked movement.
    const {object,bowl}=terrain.board;
    const prop=terrain.extras[0],rest=prop.rest;
    const sign=object.x<bowl.x?1:-1;
    let edge=-Infinity,motion=0;
    for(let i=0;i<rest.length;i+=3)edge=Math.max(edge,sign*rest[i]);
    for(const pose of prop.frames||[])for(let i=1;i<pose.length;i+=2)motion=Math.max(motion,sign*pose[i]);
    const start=object.x+sign*(edge+motion),endX=bowl.x-sign*bowl.radius;
    const centre=(start+endX)/2;
    if(sign*(endX-start)>.68){
      const q=new Vector3(),body={...gauge,radius:.332};
      const end=cycle?Math.min(...cycle.wheels.map(p=>p.z-p.r))-.35:terrain.board.originZ-terrain.board.plane.depth-.4;
      let clear=true;
      for(let z=1.46;z>=end;z-=.07){
        if(terrain.collision.resolve(q.set(centre,terrain.at(centre,z),z),body)){clear=false;break;}
      }
      if(clear)return centre;
    }
  }
  if(!cycle)return preferred;
  const end=Math.min(...cycle.wheels.map(p=>p.z-p.r))-.6;
  const q=new Vector3(),body={...gauge,radius:gauge.radius+.045};
  const steps=Math.ceil(Math.abs(preferred)/.06);
  for(let i=0;i<=steps;i++){
    const x=preferred*(1-i/Math.max(1,steps));
    let clear=true;
    for(let z=1.46;z>=end;z-=.085){
      if(terrain.collision.resolve(q.set(x,terrain.at(x,z),z),body)){clear=false;break;}
    }
    if(clear)return x;
  }
  return terrain.paths.trunk(1.46);
}

// Each lane has a longitudinal parameter and a perpendicular coordinate.
// Reserve both shoulders. Try the smallest left/right correction first,
// and keep the tangent at every boundary unchanged.
export function fitPaths(...args){
  const work=fitPathSteps(...args);
  let part;
  do {part=work.next();}while(!part.done);
  return part.value;
}

export function* fitPathSteps(paths,collision,at,half,limit,shed=null){
  const q=new Vector3(),report={samples:0,detours:[],unresolved:[]};
  const start=performance.now();
  function fit(name,line,from,to,across=false){
    const n=Math.ceil((to-from)/.15),step=(to-from)/n;
    const width=(name==='trunk'||name==='porch'||name==='woods'||name.startsWith('alley')) ? .14 : .24;
    const offsets=[0,-width,width];
    function clear(t,v,prevT=t,prevV=v){
      const run=Math.hypot(t-prevT,v-prevV);
      for(const offset of offsets){
        const x=across?t:v+offset,z=across?v+offset:t;
        if(Math.abs(x)>limit || Math.abs(z)>half+.00001)return false;
        report.samples++;
        const y=at(x,z);
        if(run){
          const y0=across?at(prevT,prevV+offset):at(prevV+offset,prevT);
          if(Math.abs(y-y0)>run*.84)return false;
        }
        if(collision.resolve(q.set(x,y,z),gauge))return false;
      }
      return true;
    }
    const spans=[];
    for(let i=0;i<=n;i++){
      const t=from+i*step;
      const prev=i?t-step:t;
      if(clear(t,line(t),prev,line(prev)))continue;
      const last=spans.at(-1);
      if(last && t-last.end<1.25)last.end=t;
      else spans.push({start:t,end:t});
    }
    for(const span of spans){
      let found=false;
      const mid=(span.start+span.end)*.5;
      for(let j=1;j<=20 && !found;j++){
        const shift=j*.12,run=1.16+1.45*shift;
        const left=Math.max(from+.06,span.start-run),right=Math.min(to-.06,span.end+run);
        if(Math.min(span.start-left,right-span.end)<shift*1.12)break;
        for(const sign of [-1,1]){
          const prev=line,delta=sign*shift;
          const curve=t=>{
            if(t<=left || t>=right)return prev(t);
            const blend=t<span.start?smooth(t,left,span.start):1-smooth(t,span.end,right);
            return prev(t)+delta*blend;
          };
          // A blocked midpoint discards most candidates in a single query.
          if(!clear(mid,curve(mid)))continue;
          let valid=true;
          const count=Math.ceil((right-left)/.085);
          let lastT=left;
          for(let i=0;i<=count;i++){
            const t=left+(right-left)*i/count;
            if(!clear(t,curve(t),lastT,curve(lastT))){valid=false;break;}
            lastT=t;
          }
          if(!valid)continue;
          line=curve;found=true;
          report.detours.push({name,left,right,delta});
          break;
        }
      }
      if(!found)report.unresolved.push({name,...span});
    }
    return line;
  }
  paths.trunk=fit('trunk',paths.trunk,-half,half);
  const side=paths.side;
  yield 'paths';
  const west=fit('west',z=>side(-1,z),-half,half);
  yield 'paths';
  const east=fit('east',z=>side(1,z),-half,half);
  paths.side=(s,z)=>(s<0?west:east)(z);
  // Find the two real junctions, including bends beyond the nominal span.
  function junction(edge){
    let lo=-limit,hi=limit;
    for(let i=0;i<16;i++){
      const x=(lo+hi)/2;
      if(x<edge(paths.cross(x)))lo=x;
      else hi=x;
    }
    return (lo+hi)/2;
  }
  paths.left=junction(west);paths.right=junction(east);
  yield 'paths';
  paths.cross=fit('cross',paths.cross,paths.left,paths.right,true);
  const woods=paths.woods;
  if(woods){
    const {back,x,near,sign}=woods;
    const outer=paths.side(sign,back),start=x+sign*.74;
    woods.front=paths.cross(start);
    woods.from=Math.min(x,outer);woods.to=Math.max(x,outer);
    const center=z=>x+sign*.74*smooth(z,near+1.15,woods.front);
    woods.center=fit('woods',center,back,woods.front);
    const curve=u=>back+.29*Math.sin(Math.PI*(u-x)/(outer-x));
    woods.cross=fit('woodsBack',curve,woods.from,woods.to,true);
  }
  for(const ridge of paths.heights?.sides || []){
    yield 'paths';
    const {sign}=ridge;
    ridge.center=fit(ridge.name,ridge.center,-half,half);
    for(const [i,lane] of ridge.lanes.entries()){
      const inner=i?paths.side(sign,lane.z):(sign<0?paths.left:paths.right);
      const outer=ridge.center(lane.z);
      lane.from=Math.min(inner,outer);lane.to=Math.max(inner,outer);
      const start=i?lane.z:paths.cross(inner);
      // A short curve joins the actual fitted low path and upper path
      // without moving either end of the junction.
      const line=x=>{
        const u=(x-inner)/(outer-inner);
        return MathUtils.lerp(start,lane.z,u)+.26*Math.sin(Math.PI*u)*Math.sin(5*u+paths.phase);
      };
      lane.center=fit(lane.name,line,lane.from,lane.to,true);
    }
  }
  if(shed){
    yield 'paths';
    // Use the fitted side path as the approach, keeping a short straight
    // run at the threshold. Neither the foot of the doorway nor the
    // junction may shift during collision correction.
    const from=shed.z+shed.depth,to=from+3.45;
    const edge=shed.side<0?west:east;
    const turn=z=>MathUtils.lerp(shed.x,edge(z),smooth(z,from+.42,to));
    const center=fit('porch',turn,from,to);
    paths.porch={from,to,center};
    if(shed.passage){
      // A short loop starts at the threshold path and rejoins the fitted
      // side road behind the shed. Carry its exact joins into the map.
      const {x,back}=shed.passage,front=from+.9,lanes=[];
      function branch(name,start,end,value,across){
        const from=Math.min(start,end),to=Math.max(start,end);
        const center=fit(name,()=>value,from,to,across);
        lanes.push({name,from,to,center,across});
      }
      branch('alleyFront',center(front),x,front,true);
      branch('alleyWindow',back,front,x,false);
      branch('alleyBack',x,edge(back),back,true);
      function distance(x,z){
        let gap=Infinity;
        for(const lane of lanes){
          const u=lane.across?x:z,v=lane.across?z:x;
          if(u<lane.from-1.1 || u>lane.to+1.1)continue;
          const t=MathUtils.clamp(u,lane.from,lane.to);
          if(paths.open(lane.name,t))gap=Math.min(gap,Math.hypot(t-u,lane.center(t)-v));
        }
        return gap;
      }
      paths.alley={lanes,distance};
    }
  }
  // A wall spanning the entire search band is not a valid route. Leave
  // an opening in both the terrain paint and the map at that point.
  paths.open=report.unresolved.length ? (name,t)=>
    !report.unresolved.some(s=>s.name===name && t>=s.start-.56 && t<=s.end+.56) : ()=>true;
  for(const ridge of paths.heights?.sides || []){
    if(!ridge.shelf)continue;
    yield 'descent';
    ridge.descent=descent(ridge,paths,collision,at,half,report);
  }
  report.ms=performance.now()-start;
  return report;
}
