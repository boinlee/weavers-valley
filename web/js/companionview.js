// Choose a shoulder position from the animated silhouette. Evaluate the
// ordinary camera, not last frame's correction, so a clear view doesn't
// immediately steer the lens back into the animal.
import {Vector3,MathUtils} from 'three';
const {smoothstep:smooth}=MathUtils;
const point=new Vector3(),eye=new Vector3();
// In first person the root can be close while the head leans well
// away from the eye. Let the actual animated surface restore opacity.
// Keep the ordinary fade at contact and for actors without a fitted rig.
export function firstPersonSight(hero,lens){
  const d=hero.o.position.distanceTo(lens)/hero.size;
  const normal=smooth(d,.87,1.29);
  if(normal===0 || normal===1 || !hero.feet || !hero.contacts?.length)return normal;
  let nearest=Infinity;
  for(const {m} of hero.contacts){
    const n=m.geometry.attributes.position.count,step=Math.max(1,Math.floor(n/196));
    for(let i=step>>1;i<n;i+=step){
      m.getVertexPosition(i,point).applyMatrix4(m.matrixWorld);
      nearest=Math.min(nearest,point.distanceToSquared(lens));
    }
  }
  const gap=Math.sqrt(nearest)/hero.size;
  return Math.max(normal,smooth(d,.87,1.035)*smooth(gap,.26,.535));
}

export function companionView(camera,player,traveler,hero){
  if(!hero?.o.visible || !traveler.root.visible || !hero.contacts?.length ||
      camera.aspect>=.94 || hero.size<.7)return 0;
  const portrait=1-smooth(camera.aspect,.52,.94);
  const view=camera.matrixWorldInverse,sign=traveler.shoulder;
  eye.copy(player).applyMatrix4(view);
  point.copy(hero.o.position).applyMatrix4(view);
  const ahead=eye.z-point.z,across=(point.x-eye.x)*sign;
  // Keep the usual view when the animal is behind the traveler or has
  // crossed to the traveler's side. Foreground passes use the normal arm.
  const approach=smooth(ahead,.05,1.1)*(1-smooth(ahead,5.5,8.5))*smooth(across,.12,.75);
  if(!approach)return 0;
  const projection=camera.projectionMatrix.elements;
  const nominal=.30*traveler.height;
  let count=0,weight=0;
  for(const {m} of hero.contacts){
    // Evenly distributed indices include the head, back and tail.
    const n=m.geometry.attributes.position.count,step=Math.max(1,Math.floor(n/112));
    for(let i=step>>1;i<n;i+=step){
      m.getVertexPosition(i,point).applyMatrix4(m.matrixWorld).applyMatrix4(view);
      count++;
      if(point.z>=-.2)continue;
      const x=((point.x-eye.x)*sign-nominal)*projection[0]/-point.z;
      const y=point.y*projection[5]/-point.z;
      weight+=(1-smooth(Math.abs(x),.22,.52))*(1-smooth(Math.abs(y+.15),.26,.72));
    }
  }
  return .32*portrait*approach*smooth(weight/Math.max(count,1),.015,.16);
}

// Project the two moving eyes onto the plane through the walker's hood.
// Solve the elevation on the current orbit that would clear its top.
// Evaluate the uncorrected arm so lifting the camera cannot cause hunting.
export function companionPitch(hero,player,boom,radius,base,hood){
  if(!hero?.o.visible || !hero.eyes?.anchors || !hero.feet)return 0;
  const {mesh}=hero.feet;
  const length=boom.length(),dx=boom.x/length,dz=boom.z/length;
  const reach=radius*Math.cos(base);
  let extra=0;
  for(const i of hero.eyes.anchors){
    mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).sub(player);
    const ahead=-point.x*dx-point.z*dz;
    if(ahead<.12 || ahead>8)continue;
    const gap=Math.abs(point.x*dz-point.z*dx)*reach/(reach+ahead);
    const fade=(1-smooth(gap,.31,.70))*smooth(ahead,.12,.70)*(1-smooth(ahead,6,8));
    if(!fade)continue;
    const dy=hood-point.y;
    const ratio=(hood-1.02)*ahead/(radius*Math.hypot(ahead,dy));
    const want=Math.atan2(dy,ahead)+Math.asin(MathUtils.clamp(ratio,-1,1));
    extra=Math.max(extra,fade*(Math.min(.515,want)-base));
  }
  return extra;
}

// A running animal dips its head for much less than a stride. Keep the
// framing through a short rebound instead of nodding after every footfall.
// Let a deliberate swivel clear the hold and immediately reframe.
export class FaceFraming {
  rise=0;
  hold=0;
  update(demand,dt,turn){
    const swivel=Math.abs(turn)>.4*dt;
    if(swivel)this.hold=0;
    else if(demand>this.rise+.004)this.hold=.18;
    else this.hold=Math.max(0,this.hold-dt);
    const lift=demand>this.rise;
    if(!lift && this.hold)return this.rise;
    const speed=lift?10:swivel?4.5:2.25;
    const delta=(demand-this.rise)*(1-Math.exp(-dt*speed));
    this.rise+=Math.min(delta,dt*1.85);
    return this.rise;
  }
}

// Fit the settled silhouette once when the player asks to look at an
// animal. A tiny companion can be below the normal first-person view,
// while the same field of view cuts off a large animal on a phone.
export function actorPortrait(hero,lens,camera,focus){
  const aim=focus.clone().sub(lens).normalize();
  const rays=[];
  for(const {m} of hero.contacts??[]){
    const n=m.geometry.attributes.position.count,step=Math.max(1,Math.floor(n/640));
    for(let i=step>>1;i<n;i+=step){
      m.getVertexPosition(i,point).applyMatrix4(m.matrixWorld).sub(lens);
      if(point.lengthSq()>.01)rays.push(point.clone());
    }
  }
  const right=new Vector3(),up=new Vector3();
  let horizontal=Infinity,vertical=1;
  for(let pass=0;pass<3 && rays.length;pass++){
    right.set(-aim.z,0,aim.x).normalize();
    up.crossVectors(right,aim);
    let left=Infinity,bottom=Infinity,top=-Infinity,rightmost=-Infinity;
    for(const ray of rays){
      const depth=ray.dot(aim);
      if(depth<.08)continue;
      const x=ray.dot(right)/depth,y=ray.dot(up)/depth;
      left=Math.min(left,x);rightmost=Math.max(rightmost,x);
      bottom=Math.min(bottom,y);top=Math.max(top,y);
    }
    if(!Number.isFinite(left))break;
    if(pass<2){
      // Bisect the angular span, including the near side of a long snout.
      const mid=(a,b)=>Math.tan(.5*(Math.atan(a)+Math.atan(b)));
      aim.addScaledVector(right,mid(left,rightmost)).addScaledVector(up,mid(bottom,top)).normalize();
    }else{
      const half=Math.tan(camera.fov*Math.PI/360);
      horizontal=.82*half/Math.max(-left,rightmost);
      vertical=.64*half/Math.max(-bottom,top);
    }
  }
  return {yaw:Math.atan2(-aim.x,-aim.z),pitch:MathUtils.clamp(Math.asin(aim.y),-1.27,1.15),horizontal,vertical};
}

// A group portrait needs extra room on the open shoulder in a tall
// viewport. Only rotate the lens after the normal collision sweep.
// The fitted angles and aspect stay separate for phone rotation.
export function portraitLens(trail,camera,zoom,dt){
  const look=trail.actorLook;
  if(!look && !trail.lookPan && (trail.lookZoom??1)===1)return zoom;
  let target=1,pan=0;
  if(look?.frame){
    const {horizontal,vertical}=look.frame;
    target=MathUtils.clamp(Math.min(horizontal*camera.aspect,vertical),.395,1.16);
  }else if(look){
    const extra=look.broad*(1-smooth(camera.aspect,.48,1));
    target=1-.39*extra;
    pan=-.14*extra*trail.photo.traveler.shoulder;
  }
  const mix=1-Math.exp(-dt*8);
  const ease=(from,to)=>Math.abs(to-from)<.001 ? to : from+(to-from)*mix;
  trail.lookZoom=ease(trail.lookZoom??1,target);
  trail.lookPan=ease(trail.lookPan??0,pan);
  if(trail.lookPan)camera.rotateY(trail.lookPan);
  return zoom<1 ? Math.min(zoom,trail.lookZoom) : trail.lookZoom;
}
