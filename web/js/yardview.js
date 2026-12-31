// Behind a fitted play frame the full shoulder orbit intersects both
// the braces and the fence. Keep a compact orbit through the turn. The
// ordinary sight rays still test the live triangles, including the gates.
import {MathUtils} from 'three';
const {clamp,lerp,smoothstep:smooth}=MathUtils;

export function rearLane(terrain){
  const frame=terrain.landmarks.find(m=>m.kind==='swing' && m.registered);
  if(!frame || !terrain.panelFrame)return;
  const sign=Math.sign(frame.x);
  const fence=terrain.landmarks.find(m=>m.kind==='fence' && m.source==='panel' && sign*m.a.x>0);
  if(!fence)return;
  const back=Math.min(...frame.feet.map(p=>p.z)),z=fence.a.z;
  const width=back-z;
  if(width<1.32 || width>3.15 || Math.abs(z-fence.b.z)>.02)return;
  const front=Math.max(...frame.feet.map(p=>p.z));
  const outer=Math.max(...frame.feet.map(p=>sign*p.x));
  const dish=terrain.landmarks.find(m=>m.kind==='bowl' && m.registered);
  return {dish,sign,outer,start:sign*fence.a.x,end:sign*fence.b.x,z,width,front,mid:sign*frame.x};
}

export function laneOrbit(trail,pos){
  for(const {cell,group} of trail.allSlots()){
    const lane=cell.terrain.rearLane;
    if(!lane)continue;
    const {sign,start,end,width}=lane;
    const x=sign*(pos.x-group.position.x),z=pos.z-group.position.z-lane.z;
    const gap=Math.hypot(Math.max(0,x-end,start-x),z);
    const core=width*.5;
    const side=smooth(x,start-1.96,start+.66)*(1-smooth(x,end+.28,end+3.26));
    const weight=side*(1-smooth(gap,core+.29,core+3.19));
    if(weight>0)return {gap,weight,z,inside:x>=start && x<=end};
  }
}

// Reserve clearance for rails and the near clipping
// plane. Ease steadily back to the long arm before leaving the yard.
export function fitLane(trail,lane,radius,pitch,dt,forward){
  const weight=lane?.weight||0;
  const short=Math.max(.96,(lane?.gap??0)-.16);
  const desired=lerp(radius,Math.min(radius,short),weight);
  // Returning from first person has no previous third-person pose.
  // Start inside the available space, without flying in from the fence.
  const previous=trail.laneRadius??(trail.elevation==null ? desired : radius);
  const step=Math.min(.235,dt*5.65);
  const next=previous+clamp(desired-previous,-step,step);
  trail.laneRadius=weight || Math.abs(next-radius)>.001 ? next:undefined;
  if(!weight)return [next,pitch];
  // If the player backs up, keep the camera ahead of the rail
  // during the time it takes to lift. Ignore sideways motion.
  const dz=Math.abs(lane.z);
  const advance=clamp((trail.priorWallGap??dz)-dz,0,dt*4.2);
  const near=1-smooth(lane.gap-Math.min(.31,advance*.095/Math.max(dt,.005)),.35,1.21);
  const backing=smooth(-Math.sign(lane.z)*forward,-.95,.05);
  const level=.404+1.096*near*backing;
  const hold=1-smooth(next,1.03,2.44);
  const aim=lerp(pitch,level,Math.min(hold,weight));
  return [next,Math.max(aim,(trail.sweepPitch||0)*hold)];
}
