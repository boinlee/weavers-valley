// Reconstructed clips have a cloud of independently animated joints rather
// than named hips, knees and ankles. Find isolated support surfaces in the
// bottom slice of the actual triangle mesh. Do nothing for ambiguous rigs.
import {Vector3,Matrix3,MathUtils,Quaternion} from 'three';

import {legField} from './legfield.js';
import {contactClip,clipShift} from './contactclip.js';

const V=Vector3,{clamp,smoothstep}=MathUtils,up=new V(0,1,0);

function soles(mesh){
  const g=mesh.geometry,p=g.attributes.position,index=g.index;
  if(!index || !g.attributes.skinIndex || !g.attributes.skinWeight)return [];
  const {min,max}=g.boundingBox, h=max.y-min.y;
  if(h<=0)return [];
  const limit=min.y+.055*h;
  const parent=new Int32Array(p.count).fill(-1);
  for(let i=0;i<p.count;i++)if(p.getY(i)<=limit)parent[i]=i;
  function root(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}
    return i;
  }
  for(let j=0;j<index.count;j+=3){
    const a=index.getX(j),b=index.getX(j+1),c=index.getX(j+2);
    if(parent[a]<0||parent[b]<0||parent[c]<0)continue;
    const r=root(a);parent[root(b)]=r;parent[root(c)]=r;
  }
  const groups=new Map();
  for(let i=0;i<parent.length;i++)if(parent[i]!==-1){
    const k=root(i);
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(i);
  }
  const patches=[...groups.values()].sort((a,b)=>b.length-a.length);
  if(!patches.length)return [];
  const chosen=patches.filter(a=>a.length>=Math.max(24,patches[0].length*.11));
  if(chosen.length<2 || chosen.length>4)return [];
  const feet=chosen.map(ids=>{
    const center=new V(),q=new V();
    for(const i of ids)center.add(q.fromBufferAttribute(p,i));
    center.divideScalar(ids.length);
    const step=Math.ceil(ids.length/48);
    // Spread the samples over the whole patch. Always retain its lowest tip.
    const points=ids.filter((_,i)=>i%step===0);
    const deepest=ids.reduce((a,b)=>p.getY(a)<p.getY(b)?a:b);
    if(!points.includes(deepest))points.push(deepest);
    return {center,ids,points,from:new V(),pin:new V(),offset:new V(),joints:[]};
  }).sort((a,b)=>a.center.x-b.center.x);
  const span=feet[feet.length-1].center.x-feet[0].center.x;
  if(span<.12*h || span>1.18*h)return [];
  // Alternate the two sides. For four distinct contacts use opposite pairs.
  if(feet.length===4){
    const byZ=(a,b)=>a.center.z-b.center.z;
    const left=feet.slice(0,2).sort(byZ),right=feet.slice(2).sort(byZ);
    return [left[0],left[1],right[1],right[0]];
  }
  return feet;
}

export function* contactRig(mesh,scale){
  const bones=mesh.skeleton.bones;
  if(bones.length<64 || !bones.slice(1).every(b=>b.parent===bones[0]))return null;
  yield 'sole-patches';
  const feet=soles(mesh);
  yield 'sole-joints';
  if(!feet.length)return null;
  const {min,max}=mesh.geometry.boundingBox,h=max.y-min.y;
  const {skinIndex:idx,skinWeight:weight}=mesh.geometry.attributes;
  // Give each joint to the surface it actually influences. Above the ankle
  // smoothly return to the original clip, leaving the upper body untouched.
  for(const foot of feet){
    foot.votes=new Float32Array(bones.length);
    for(const i of foot.ids)for(let j=0;j<4;j++){
      const k=i*4+j;
      foot.votes[idx.array[k]]+=weight.array[k];
    }
  }
  for(let i=1;i<bones.length;i++){
    const bone=bones[i],p=bone.position;
    const height=(p.y-min.y)/h;
    if(height>.33)continue;
    let target=null,score=-Infinity;
    for(const foot of feet){
      const d=Math.hypot(p.x-foot.center.x,p.z-foot.center.z)/h;
      const w=Math.min(1,foot.votes[i])-.78*d;
      if(w>score){score=w;target=foot;}
    }
    if(score<-.195)continue;
    const gain=1-smoothstep(height,.083,.33);
    target.joints.push({bone,gain,rest:new V()});
  }
  if(feet.some(f=>f.joints.length<2))return null;
  const rig=new Footing(mesh,feet,h*scale);
  rig.field=yield* legField(mesh,feet,h);
  for(const [i,f] of feet.entries()){
    delete f.ids;delete f.votes;
    f.step=rig.field?.steps[i];
  }
  rig.owners=new Uint8Array(mesh.geometry.attributes.position.count);
  rig.wide=feet.length===4 || Math.abs(feet[0].center.x-feet.at(-1).center.x)>.32*h;
  rig.fixed=yield* supportSamples(mesh,feet,h,rig.field?.weights,rig.owners);
  // Only the upper joints move during an idle breath. Keep each leg's
  // original transform available for the next sample of the source clip.
  rig.chest=[];
  for(const bone of bones.slice(1)){
    const gain=smoothstep((bone.position.y-min.y)/h,.36,.72);
    if(gain>0)rig.chest.push({bone,rise:.0026*h*gain});
  }
  return rig;
}

// Stance centres must keep the same material points throughout a step.
// Ground clearance needs a different set: an outer toe or a heel can
// become the lowest part on a slope even when it was high at rest.
function* supportSamples(mesh,feet,h,fieldWeights,owners){
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes;
  const floor=mesh.geometry.boundingBox.min.y;
  const cells=feet.map(()=>new Map()),joints=new Map();
  feet.forEach((f,k)=>f.joints.forEach(link=>joints.set(link.bone,{k,gain:link.gain})));
  const links=mesh.skeleton.bones.map(b=>joints.get(b));
  if(!fieldWeights){
    // A joint on one side can also carry the other foot's skin. Measure
    // its contribution to the same points used to pin a stance below.
    for(const [k,f] of feet.entries()){
      const row=new Float64Array(feet.length);
      for(const i of f.points)for(let a=0;a<4;a++){
        const link=links[skinIndex.getComponent(i,a)];
        if(link)row[link.k]+=skinWeight.getComponent(i,a)*link.gain/f.points.length;
      }
      if(row[k]>.9 && row[k]<.99999)f.transfer=row;
    }
  }
  const weights=new Float32Array(feet.length),fixed=new Uint8Array(position.count);
  for(let i=0;i<position.count;i++){
    if(i%4096===0)yield 'sole-support';
    const y=position.getY(i);
    if(y>floor+.22*h)continue;
    weights.fill(0);
    for(let a=0;a<4;a++){
      if(fieldWeights){weights[a]=fieldWeights.getComponent(i,a);continue;}
      const link=links[skinIndex.getComponent(i,a)];
      if(link)weights[link.k]+=skinWeight.getComponent(i,a)*link.gain;
    }
    // A hanging arm or the belly may overlap the footprint but does
    // not follow an ankle. Leave it to the whole-body safety check.
    if(weights.every(w=>w<.05))fixed[i]=1;
    // Up to four legs may move one vertex. Index the influences once,
    // including small contributions from the opposite leg.
    for(let k=0;k<feet.length;k++)if(weights[k]>0)owners[i]|=1<<k;
    if(y>floor+.12*h)continue;
    const k=weights.findIndex(w=>w>.94);
    if(k<0)continue;
    const cell=Math.floor(position.getX(i)/(.027*h))+65536*Math.floor(position.getZ(i)/(.027*h));
    const old=cells[k].get(cell);
    if(old===undefined || position.getY(old)>y)cells[k].set(cell,i);
  }
  feet.forEach((f,k)=>{f.support=[...new Set([...f.points,...cells[k].values()])];});
  return fixed;
}

class Footing {
  constructor(mesh,feet,height){
    this.mesh=mesh;this.feet=feet;this.height=height;
    this.stride=clamp(height*.19,.135,.46);
    this.phase=0;this.blend=0;this.influence=1;
    this.direction=new V(0,0,-1);
    this.local=new Matrix3();
  }
  // A panning camera can make the tracked animal seem stationary or
  // travelling sideways. Use the forward direction of the reconstructed
  // body when two eye anchors and four separated soles are available.
  fitHeading(hero){
    const {geometry:g}=this.mesh,eyes=hero.eyes.anchors;
    if(eyes.length!==2 || this.feet.length!==4)return;
    const p=g.attributes.position,{min,max}=g.boundingBox,h=max.y-min.y;
    const v=new V().fromBufferAttribute(p,eyes[0]).lerp(new V().fromBufferAttribute(p,eyes[1]),.5);
    if(v.y<min.y+.6*h)return;
    for(const f of this.feet)v.addScaledVector(f.center,-.25);
    v.y=0;
    if(v.length()<.12*h)return;
    for(let o=this.mesh;o && o!==hero.o;o=o.parent)v.applyQuaternion(o.quaternion);
    this.heading=Math.atan2(v.x,v.z);
  }
  // A tall tail and a deep breast can identify the walking axis of
  // a two-footed actor even when the clip contains no forward steps.
  // Reject round silhouettes and bodies without a clear fore/aft bias.
  fitTail(hero){
    if(this.feet.length!==2)return;
    const {boundingBox:{min,max},attributes:{position:p}}=this.mesh.geometry;
    const h=max.y-min.y,body=new V(),tip=new V();
    let n=0,m=0,xx=0,xz=0,zz=0;
    for(let i=0;i<p.count;i++){
      const y=(p.getY(i)-min.y)/h,x=p.getX(i),z=p.getZ(i);
      if(y>.22 && y<.58){body.x+=x;body.z+=z;n++;}
      if(y<.66)continue;
      tip.x+=x;tip.z+=z;m++;
      xx+=x*x;xz+=x*z;zz+=z*z;
    }
    if(!n || !m || Math.hypot(xx-zz,2*xz)<.57*(xx+zz))return;
    const angle=.5*Math.atan2(2*xz,zz-xx),v=new V(Math.sin(angle),0,Math.cos(angle));
    const ahead=body.dot(v)/n,behind=tip.dot(v)/m;
    if(Math.abs(ahead)<.09*h || Math.abs(behind)<.13*h || ahead*behind>=0)return;
    if(ahead<0)v.negate();
    for(let o=this.mesh;o && o!==hero.o;o=o.parent)v.applyQuaternion(o.quaternion);
    this.heading=Math.atan2(v.x,v.z);
  }
  incline(hero,trail,dt){
    // Estimate the grade across the animal's width, not the normal
    // of a single tiny triangle. Ease back to the filmed pose at home.
    const active=hero.follow||hero.returning;
    if(!active && !this.slope)return;
    const {x,z}=hero.o.position,r=this.height*.44;
    // A wide stance also has to bridge a steep cross-slope. Let the
    // torso follow more of that rise before extending the lower ankle.
    const four=this.feet.length===4;
    const slope=new V(trail.actorHeight(hero,x-r,z)-trail.actorHeight(hero,x+r,z),0,
      trail.actorHeight(hero,x,z-r)-trail.actorHeight(hero,x,z+r)).multiplyScalar((this.wide ? .94 : .78)/(2*r));
    slope.clampLength(0,active ? (this.wide ? .61 : .455) : 0);
    this.slope??=new V();
    this.slope.lerp(slope,1-Math.exp(-dt*(four?36:28)));
    if(!active && this.slope.lengthSq()<1e-8){this.slope=null;return;}
    slope.copy(this.slope);slope.y=1;
    hero.o.quaternion.premultiply(new Quaternion().setFromUnitVectors(up,slope.normalize()));
  }
  restore(){
    if(this.breathing){
      for(const j of this.chest)j.bone.position.y=j.rest;
      this.breathing=false;
    }
    if(this.adjusted){
      if(this.field)for(const q of this.field.steps)q.setScalar(0);
      else for(const foot of this.feet)for(const j of foot.joints)j.bone.position.copy(j.rest);
      this.adjusted=false;
    }
    this.balance?.restore();
  }
  // The leg weights sum to at most one. Limiting each contributing
  // leg by the same vertex gap also bounds their combined descent.
  limitDrop(i,gap){
    for(let mask=this.owners[i],k=0;mask;k++,mask>>=1){
      if((mask&1) && gap<this.feet[k].limit)this.feet[k].limit=gap;
    }
  }
  finishStep(offset){
    // A crest can touch the underside after ankle placement and push
    // the whole body up. Spend only the remaining ankle travel, never
    // move the torso into the ground to make a foot touch.
    if(this.blend<.8 || this.influence<1)return;
    let gap=Infinity;
    for(const foot of this.feet)gap=Math.min(gap,foot.clearance+offset);
    const four=this.feet.length===4;
    if(gap<=.003 && !four)return;
    // A rigid hand can touch a cross-slope while both ankles are
    // extended. Allow a little more reach only while both feet float.
    const reserve=this.feet.length===2 ? .024*this.height*smoothstep(gap/this.height,.002,.017) : 0;
    const down=new V(0,-1,0).applyMatrix3(this.local);
    for(const foot of this.feet){
      // Another diagonal can touch first and leave a planted hoof
      // suspended. Use its own remaining clearance, never move it in XZ.
      const free=four && !foot.swing ? foot.clearance+offset : gap;
      const drop=Math.min(free-.003,foot.spare+reserve)*smoothstep(this.blend,.8,1);
      if(drop<=0)continue;
      if(foot.step)foot.step.addScaledVector(down,drop);
      else for(const j of foot.joints)j.bone.position.addScaledVector(down,drop*j.gain);
      foot.clearance-=drop;
      for(let k=2;k<foot.surface.length;k+=3)foot.surface[k]-=drop;
    }
  }
  pose(hero,trail,dt){
    const origin=hero.o.position;
    if(!this.last)this.last=origin.clone();
    const dir=new V().subVectors(origin,this.last);
    this.last.copy(origin);dir.y=0;
    const distance=dir.length(),speed=distance/Math.max(dt,.001);
    const moving=(hero.follow||hero.returning) && distance<.8 && speed>.055;
    this.blend=MathUtils.lerp(this.blend,moving?1:0,1-Math.exp(-dt*(moving?23:14)));
    // Analyse the clip once the path, parent and world scale are known.
    if(this.clip===undefined)this.clip=contactClip(this,hero)??null;
    const home=!(hero.follow || hero.returning);
    if(this.home===undefined)this.home=+home;
    this.home=MathUtils.lerp(this.home,+home,1-Math.exp(-dt*12));
    if(this.blend<.006){
      this.phase=0;this.blend=0;
      for(const foot of this.feet)foot.active=false;
      if(!this.clip)return;
    }
    if(moving)this.direction.copy(dir.normalize());
    const mesh=this.mesh,q=new V();
    hero.o.updateMatrixWorld(true);
    this.local.setFromMatrix4(this.field?mesh.matrixWorld:mesh.skeleton.bones[0].matrixWorld).invert();
    // Outside legs travel farther on a bend. Estimate each leg's next
    // landing from its uncorrected motion, before the world-space pin
    // is applied. At rest, preserve the original clip.
    const steer=moving && this.feet[0].actual!=null;
    let span=distance;
    let lowest=Infinity;
    for(const foot of this.feet){
      const centre=foot.actual??=new V();
      if(steer)(foot.travel??=new V()).copy(centre);
      centre.setScalar(0);foot.low=Infinity;
      for(const j of foot.points){
        mesh.getVertexPosition(j,q).applyMatrix4(mesh.matrixWorld);
        centre.add(q);foot.low=Math.min(foot.low,q.y);
      }
      centre.divideScalar(foot.points.length);
      if(steer){
        const travel=foot.travel;
        travel.subVectors(centre,travel);travel.y=0;
        span=Math.max(span,travel.length());
      }
      lowest=Math.min(lowest,foot.low);
    }
    // A twitch in the source animation must not drive an entire step.
    if(moving)this.phase+=Math.min(span,distance*1.7+.024*this.height)/this.stride;
    // On a sharp reversal, exchange the supporting pair a little
    // earlier if the planted ankle is about to run out of reach.
    if(steer && this.blend>.97 && this.phase%1>(this.field ? .58 : .4) && Math.floor(this.phase)===this.lastStep){
      let over=0;
      for(const f of this.feet)if(f.active && !f.swing){
        const d=Math.hypot(f.pin.x-f.actual.x,f.pin.z-f.actual.z);
        over=Math.max(over,d-.143*this.height);
      }
      if(over>0)this.phase=this.lastStep+1+Math.min(.23,over/this.stride);
    }
    const frac=this.phase%1,step=Math.floor(this.phase);
    // At a low frame rate an outside leg can cross both a lift and
    // a touchdown between two samples. Do not reuse the previous pin.
    const skipped=steer && step>this.lastStep+1;
    this.lastStep=step;
    const phase=this.clip?(hero.mixer.time/this.clip.duration)%2:0;
    const frame=this.clip?(1-Math.abs(1-phase))*(this.clip.n-1):0;
    const index=Math.floor(frame);
    let pelvis=0,clearance=Infinity,lower=Infinity,upper=-Infinity,stance=-Infinity;
    for(const [i,foot] of this.feet.entries()){
      const center=foot.actual,swing=(step+i)%2===0;
      const shift=foot.offset.setScalar(0);
      if(this.blend){
        if(!foot.active){foot.pin.copy(center);foot.from.copy(center);foot.active=true;}
        const path=steer?foot.travel.multiplyScalar(1/span):this.direction;
        if(swing){
          if(skipped)foot.from.copy(center).addScaledVector(path,-(.51+frac)*this.stride);
          else if(!foot.swing)foot.from.copy(foot.pin);
          const target=q.copy(center).addScaledVector(path,.49*this.stride);
          foot.pin.copy(foot.from).lerp(target,smoothstep(frac,0,1));
        }else if(foot.swing || skipped){
          foot.pin.copy(center).addScaledVector(path,(.49-frac)*this.stride);
        }
        foot.swing=swing;
        shift.subVectors(foot.pin,center);shift.y=0;
        shift.clampLength(0,.145*this.height).multiplyScalar(this.blend);
      }
      const profile=this.clip?.curves[i];
      const rise=Math.max(0,foot.low-lowest-(profile?.bias??0));
      if(profile && this.home>.001){
        clipShift(profile,index,frame-index,this.height,q);
        shift.addScaledVector(q,this.home*(1-this.blend));
      }
      let ground=-Infinity;
      for(const j of (home ? foot.points : foot.support)){
        mesh.getVertexPosition(j,q).applyMatrix4(mesh.matrixWorld);
        ground=Math.max(ground,trail.actorHeight(hero,q.x+shift.x,q.z+shift.z)-q.y);
      }
      // Preserve the relative lift of the original motion. A downhill
      // foot should not have to wait for the rest of the body to descend.
      const lift=swing ? .064*this.height*Math.sin(frac*Math.PI) : 0;
      foot.lift=lift*this.blend;
      if(!swing)stance=Math.max(stance,ground);
      const original=profile?rise*smoothstep(rise/this.height,.005,.014):lift;
      shift.y=ground+original*this.home*(1-this.blend)+foot.lift;
      lower=Math.min(lower,shift.y);upper=Math.max(upper,shift.y);
      clearance=Math.min(clearance,-ground);
      // A lifted hoof should raise its ankle, not the whole torso.
      pelvis+=home || this.feet.length!==4 ? shift.y : ground;
    }
    const air=home?clamp(hero.pos.y-hero.path[0].y,0,Math.max(0,clearance)):0;
    const jump=air*smoothstep(air/this.height,.022,.044);
    // Share vertical travel between body and legs instead of stretching
    // just the downhill limb. Preserve the clip's common aerial motion.
    const natural=this.clip?clamp(pelvis/this.feet.length+jump,0,.09*this.height):0;
    // A wide stance can put the uphill foot well above the downhill
    // one. Share the available reach before limiting either ankle.
    let settle=natural;
    if(!home){
      const level=origin.y-trail.actorHeight(hero,origin.x,origin.z);
      const four=this.feet.length===4;
      const desired=level+(four ? pelvis/this.feet.length : Math.min(0,lower+.15*this.height));
      const smooth=MathUtils.lerp(this.level??desired,desired,1-Math.exp(-10*dt));
      const lo=upper-.153*this.height,hi=lower+.155*this.height;
      let offset=hi<lo?(lo+hi)*.5:clamp(smooth-level,lo,hi);
      if(four && this.level!==undefined){
        // Follow the triangle under the body immediately. Limit only
        // the relative correction when support changes diagonal pairs.
        const travel=.29*this.height*dt;
        const prev=this.level-level;
        offset=clamp(offset,prev-travel,prev+travel);
      }
      this.level=level+clamp(Math.max(offset,this.belly),-.15*this.height,.12*this.height);
      settle=MathUtils.lerp(this.level-level,natural,this.home);
    }else this.level=undefined;
    // If the downhill leg is near full extension, keep the uphill
    // foot in contact for longer instead of lifting both off the bank.
    const reach=smoothstep((stance-settle)/this.height,-.162,-.14);
    origin.y+=settle*this.influence;
    // Subtract the other legs' horizontal contribution before changing
    // any ankle. Keep the original vertical reach and swing trajectory.
    if(!this.field && steer && this.blend>.97){
      for(const [k,f] of this.feet.entries()){
        const w=f.transfer;
        if(!w || f.swing)continue;
        const q=f.corrected??=new V();
        q.set(f.offset.x,0,f.offset.z);
        for(let j=0;j<w.length;j++)if(j!==k && w[j])q.addScaledVector(this.feet[j].offset,-w[j]);
        q.y=0;q.divideScalar(w[k]).clampLength(0,.145*this.height);
      }
      for(const f of this.feet)if(f.corrected && !f.swing){
        f.offset.x=f.corrected.x;f.offset.z=f.corrected.z;
      }
    }
    for(const foot of this.feet){
      const shift=foot.offset;
      shift.y=clamp(shift.y+jump-settle-foot.lift*(1-reach),-.162*this.height,.16*this.height);
      if(!this.clip)shift.y*=this.blend;
      foot.spare=shift.y+.162*this.height;
      shift.multiplyScalar(this.influence).applyMatrix3(this.local);
      if(foot.step)foot.step.copy(shift);
      else for(const j of foot.joints){
        j.rest.copy(j.bone.position);
        j.bone.position.addScaledVector(shift,j.gain);
      }
    }
    if(hero.follow && this.blend<1 && this.influence>0){
      const wave=Math.sin(hero.t*2.73)*(1-this.blend)*this.influence;
      for(const j of this.chest){
        j.rest=j.bone.position.y;
        j.bone.position.y+=wave*j.rise;
      }
      this.breathing=true;
    }
    this.adjusted=true;
  }
}
