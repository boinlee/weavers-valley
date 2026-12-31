// Preserve the fitted footprint, splay, height and brace ratio with one
// uniform scale. Translate the whole assembly off the deck and out of the
// walking lane. Never move just one foot to make a gap.
import * as THREE from 'three';

const V=THREE.Vector3, {clamp}=THREE.MathUtils;

export function fitSwing(shape,deck,color,registration){
  if(!shape)return null;
  const {length,width,height,yaw,inset,near,level,side:sign}=shape;
  const scale=registration?.depth??Math.min(3.22/height,3.05/width,2.66/length,registration?.maxScale??Infinity);
  const half=length*scale*.5,side=width*scale*.5,top=half-inset*scale;
  if(top<.56 || side<.66 || scale*height<2.36 || top>half+.16)return null;
  const dx=Math.sin(yaw),dz=-Math.cos(yaw);
  const depth=registration ? scale : Math.max(scale,2-(deck?.start??-3.6)+.86);
  const radius=Math.abs(dx)*half-dz*side;
  const centre=near*depth+dx*half-dz*side*sign;
  const x=registration ? centre : sign*clamp(sign*centre,1.86+radius,7.52-radius);
  if(registration && (x*sign-radius<1.28 || x*sign+radius>7.52))return null;
  const origin=registration?.originZ??(registration ? deck.start+scale*registration.deck.depth : 2);
  const z=origin-depth+dz*half+dx*side*sign;
  const reach=-dz*half+Math.abs(dx)*side;
  if(z-reach< -8.35 || (deck && z+reach>deck.start-.49) || radius>2.75)return null;
  const offset=(a,b)=>({x:x+dx*a-dz*b,z:z+dz*a+dx*b});
  const distance=(u,v)=>Math.max(Math.abs((u-x)*dx+(v-z)*dz)-half,Math.abs((v-z)*dx-(u-x)*dz)-side);
  return {x,z,half,side,height:height*scale,top,level,scale,offset,distance,
    angle:Math.atan2(-dz,dx),color,shape};
}

export function buildSwing(frame,at,{part,rod,pole,plank,pebble,suspend,light}){
  const {x,z,height,half,side,top,level,scale,offset,angle,color,shape}=frame;
  const beam=at(x,z)+height,feet=[],seats=[],braces=[],tops=[];
  const enamel=color.clone().multiplyScalar(1.31),steel=0x535766,brass=0xefad61;
  const point=(a,b,h)=>{
    const q=offset(a,b);
    return new V(q.x,h??at(q.x,q.z),q.z);
  };
  const beamPoint=(a,b,h)=>point(a,b+(shape.cross??0)*scale,h);
  const up=new V(0,1,0);
  const finish=(i,fallback)=>{
    const rgb=frame.members?.[i]?.rgb;
    return rgb ? new THREE.Color().setRGB(...rgb.map(c=>c/255),THREE.SRGBColorSpace)
      .multiplyScalar(light?.turf ? 1.58 : 1.31) : fallback;
  };
  function collar(start,end,t,len,r,tint){
    const dir=end.clone().sub(start).normalize();
    const mid=start.clone().lerp(end,t);
    part(pole,tint,mid.x,mid.y,mid.z,r,len,r,dir);
  }
  for(const sign of [-1,1]){
    const cap=beamPoint(sign*top,0,beam),tie=[];
    tops.push(cap);
    for(const across of [-side,side]){
      const foot=point(sign*half,across);
      feet.push(foot);
      const start=foot.clone().lerp(cap,-.022);
      const inner=across*shape.side<0;
      const id=sign<0 ? inner?0:3 : inner?1:2;
      rod(start,cap,frame.radius??.064,finish(id,enamel),true);
      collar(foot,cap,.019,.134,.081,steel);
      collar(foot,cap,.047,.04,.069,brass);
      collar(foot,cap,level,.117,.074,steel);
      collar(foot,cap,.95,.14,.074,steel);
      const joint=foot.clone().lerp(cap,level);
      tie.push(joint);
      part(pebble,brass,joint.x,joint.y,joint.z,.081,.057,.082);
      part(pole,0x555b64,foot.x,foot.y+.017,foot.z,.111,.051,.111,up);
    }
    rod(tie[0],tie[1],.043,finish(4,color),true);
    braces.push(tie);
    collar(tie[0],tie[1],.5,.11,.047,steel);
  }
  const start=beamPoint(-top-.118,0,beam),end=beamPoint(top+.118,0,beam);
  rod(start,end,frame.radius ? frame.radius*1.25:.087,finish(5,enamel),true);
  for(const sign of [-1,1]){
    const p=beamPoint(sign*(top+.12),0,beam);
    part(pebble,brass,p.x,p.y,p.z,.091,.092,.091);
    collar(start,end,sign<0?.09:.91,.156,.105,steel);
  }
  const hangers=[];
  for(const i of [0,1]){
    const sample=shape.suspension?.[i],other=shape.suspension?.[1-i];
    // Reflect a single measured pair across the frame if the other
    // seat was hidden. Preserve the inference on the landmark and map.
    const fit=sample??other;
    const center=top*(i?1:-1)*.48;
    const halfGap=clamp(top*.73,.405,.62)*.38;
    const anchors=fit ? fit.hinges.map(t=>top*(2*t-1)*(sample?1:-1)).sort((a,b)=>a-b) :
      [center-halfGap,center+halfGap];
    const width=fit?anchors[1]-anchors[0]+.146:2*halfGap/.76;
    const along=(anchors[0]+anchors[1])*.5;
    const drop=fit?height*(1-fit.level):height-.57;
    const cross=drop*(sample?.tilt??0);
    const seat=beamPoint(along,cross,beam-drop);
    seats.push(seat);
    const links=[];
    const anchor=beamPoint(along,0,beam);
    const axis=end.clone().sub(start).normalize();
    suspend(anchor,axis,seat,links,()=>{
      for(const a of anchors){
        const hinge=beamPoint(a,0,beam);
        const length=fit?height*(1-fit.fork):drop-.015;
        const base=beamPoint(a,length*(sample?.tilt??0),beam-length);
        rod(hinge,base,.018,0xd9be98,true);
        collar(hinge,base,.052,.22,.031,steel);
        collar(hinge,base,.96,.14,.026,0xc78c52);
        part(pebble,brass,hinge.x,beam-.04,hinge.z,.058,.086,.061);
        links.push({hinge,base});
        if(fit){
          part(pebble,brass,base.x,base.y,base.z,.034,.038,.034);
          for(const dir of [-1,1]){
            const eye=beamPoint(a,cross+dir*.124,seat.y+.045);
            rod(base,eye,.0125,steel,true);
            part(pebble,brass,eye.x,eye.y,eye.z,.028,.024,.028);
          }
        }
      }
      const color=fit?new THREE.Color().setRGB(...fit.rgb.map(c=>c/255),THREE.SRGBColorSpace)
        .multiplyScalar(1.6):new THREE.Color(0xb16a48);
      part(plank,color.clone().multiplyScalar(.46),seat.x,seat.y,seat.z,width,.082,.323,angle,true);
      for(const b of [-.108,0,.108]){
        const q=beamPoint(along,cross+b,seat.y+.049);
        part(plank,color,q.x,q.y,q.z,width+.006,.024,.099,angle);
      }
    });
    hangers.push({observed:!!sample,width,links});
  }
  return {kind:'swing',x,z,feet,seats,angle,beam,tops,braces,scale,hangers,observed:true,
    registered:!!frame.members,radius:frame.radius,
    contacts:frame.members ? (shape.side>0 ? [true,false,false,false] : [false,true,false,false]) : undefined,
    evidence:shape.legs.flatMap(leg=>shape.side>0?[true,!!leg]:[!!leg,true])};
}

// Pose the board, fittings and both ropes as one rigid body. The pivot is
// local to the terrain tile, so a streamed copy shares the same collision pose.
export class SwingSeat {
  constructor({anchor,axis,seat,links,probes},model,terrain){
    const pivot=new THREE.Object3D();
    pivot.position.copy(anchor);model.position.copy(anchor);
    this.model=model;
    this.index=terrain.group.children.length;
    terrain.group.add(model);
    this.collision=terrain.collision;
    this.mover=this.collision.addMover(model,pivot,{camera:true});
    this.axis=axis;
    this.arm=seat.clone().sub(anchor);
    this.length=this.arm.length();
    this.at=seat;
    this.tangent=new V().crossVectors(axis,this.arm).normalize();
    this.angle=0;
    this.speed=0;
    this.marks=links.map(({base})=>({target:base,rest:base.clone().sub(anchor)}));
    this.samples=probes.map(p=>({p,rest:new V(p.x,p.top,p.z).sub(anchor)}));
    this.scratch=new V();
  }
  // Only transfer the component of a real capsule hit normal to the seat.
  // Running into a fixed leg on another part of the frame gives no impulse.
  nudge(wanted,resolved,body){
    if(this.at.distanceToSquared(wanted)>1.65)return;
    if(!this.collision.overlaps(wanted,this.mover,body.radius,body.height,body.step))return;
    const push=this.scratch.subVectors(wanted,resolved).dot(this.tangent);
    this.speed=clamp(this.speed+6.8*push/this.length,-.52,.52);
  }
  advance(dt,walker,body,twin){
    if(dt<=0 || (!this.speed && !this.angle))return;
    const {pivot}=this.mover;
    // Resolve contact at every integration step. A returning seat may
    // rest against the traveler but it must never drag them backwards.
    const n=Math.ceil(dt*120),h=dt/n;
    const near=walker && this.at.distanceToSquared(walker)<2;
    for(let i=0;i<n;i++){
      this.speed-=Math.sin(this.angle)*9.81/this.length*h;
      this.speed*=Math.exp(-1.32*h);
      let next=this.angle+this.speed*h;
      if(Math.abs(next)>.2){next=clamp(next,-.2,.2);this.speed=0;}
      if(Math.abs(next)<.00024 && Math.abs(this.speed)<.00045)next=this.speed=0;
      pivot.quaternion.setFromAxisAngle(this.axis,next);
      if(near && this.collision.overlaps(walker,this.mover,body.radius,body.height,body.step)){
        pivot.quaternion.setFromAxisAngle(this.axis,this.angle);
        this.speed=0;
        break;
      }
      this.angle=next;
    }
    const q=pivot.quaternion;
    this.model.quaternion.copy(q);
    if(twin)twin.children[this.index].quaternion.copy(q);
    this.at.copy(this.arm).applyQuaternion(q).add(pivot.position);
    for(const {target,rest} of this.marks)target.copy(rest).applyQuaternion(q).add(pivot.position);
    for(const {p,rest} of this.samples){
      const v=this.scratch.copy(rest).applyQuaternion(q).add(pivot.position);
      p.x=v.x;p.z=v.z;p.top=v.y;
    }
  }
}
