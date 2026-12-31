// Find a short walk to a clear line of sight. Keep the lens attached to
// the player, including when a roof or the back of a rock fills the view.
import {Vector3,Ray,DoubleSide,BufferGeometry,Float32BufferAttribute,Color,Mesh,MeshBasicMaterial} from 'three';
import {HALF,SPAN,LIMIT} from './terrain.js';
import {walkerShape} from './pathcheck.js';

const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const gauge={...walkerShape,radius:walkerShape.radius+.065};
const local=new Vector3(),end=new Vector3(),ray=new Ray();
function open(trail,eye,target){
  const len=eye.distanceTo(target);
  for(const {cell,group} of trail.allSlots()){
    const o=group.position,g=cell.terrain;
    if(Math.abs(eye.x-o.x)>SPAN/2+len || Math.abs(eye.z-o.z)>HALF+len)continue;
    local.subVectors(eye,o);end.subVectors(target,o);
    if(g.collision.blocked(local,end))return false;
    // The player's roof cutaway deliberately excludes the shed from
    // the boom sweep. A sight line to an animal still hits those walls.
    if(g.building && !g.building.mover.camera){
      ray.origin.copy(local);ray.direction.subVectors(end,local).normalize();
      if(g.building.mover.bvh.raycastFirst(ray,DoubleSide,0,len))return false;
    }
  }
  // Walking collision indexes the solids, not the triangular heightfield.
  const n=Math.ceil(len/.13);
  for(let j=1;j<n;j++){
    local.lerpVectors(eye,target,j/n);
    if(trail.heightAt(local.x,local.z)>local.y)return false;
  }
  return true;
}

// Interleave samples from the animated surface. A lone wire or the
// bottom of a sill across the feet should not suggest a detour.
function silhouette(hero){
  const samples=[];
  for(const {m} of hero.contacts??[]){
    const count=m.geometry.attributes.position.count;
    for(let i=0;i<13;i++){
      const k=Math.floor(((i*5%13)+.5)*count/13);
      samples.push(m.getVertexPosition(k,new Vector3()).applyMatrix4(m.matrixWorld));
    }
  }
  return samples.length?samples:[hero.o.position.clone()];
}
function visible(t,eye,points,ratio){
  let need=Math.ceil(points.length*ratio);
  for(let i=0;i<points.length;i++){
    if(open(t,eye,points[i]) && --need===0)return true;
    if(need>points.length-i-1)return false;
  }
  return false;
}

// Advance in the same substeps as Landscape.move, starting on the same
// deck. Never use the bridge above our head as a shortcut up a bank.
function step(t,q,dx,dz,shape=gauge){
  q.x+=dx;q.z+=dz;
  const slot=t.slotAt(q.x,q.z);
  if(!slot)return false;
  const o=slot.group.position,g=slot.cell.terrain;
  local.subVectors(q,o);
  if(!t.connected && Math.abs(local.x)>LIMIT)return false;
  const door=Math.abs(local.z)>HALF-1.5;
  const next=slot.row-Math.sign(local.z);
  if(door && !t.columns.get(slot.col)?.has(next))return false;
  if(Math.abs(local.x)>SPAN/2-1.5){
    const strip=t.columns.get(slot.col+Math.sign(local.x));
    if(!strip?.has(slot.row) || door && !strip.has(next))return false;
  }
  const y=g.support(local.x,local.z,local.y);
  if(Math.abs(y-local.y)>.09)return false;
  q.y=o.y+y;local.y=y;
  return !g.collision.occupied(local,shape);
}

export function findView(t,hero,eyeHeight,third){
  const from=t.walker.pos,target=hero.o.position;
  if(gap(from,target)>18)return;
  const points=silhouette(hero);
  if(visible(t,t.localEye,points,.28))return;
  const eyes=hero.feet && hero.eyes?.anchors?.map(i=>
    hero.feet.mesh.getVertexPosition(i,new Vector3()).applyMatrix4(hero.feet.mesh.matrixWorld));
  const boom=t.localEye.clone().sub(from);
  const brow=new Vector3(),eye=new Vector3(),lens=new Vector3(),shoulder=new Vector3();
  const axis=new Vector3(0,1,0);
  const bearing=Math.atan2(target.x-from.x,target.z-from.z);
  function scan(start,rings){
    let fallback;
    // Search nearest distances first. Each spoke ends at the first
    // collision, even when the land on the far side would be clear.
    const spokes=Array.from({length:24},(_,i)=>{
      const a=bearing+Math.ceil(i/2)*(i%2?1:-1)*Math.PI/12;
      return {dx:.075*Math.sin(a),dz:.075*Math.cos(a),q:start.clone()};
    });
    for(let ring=1;ring<=rings;ring++){
      for(const s of spokes){
        if(s.done)continue;
        const {q,dx,dz}=s;
        for(let i=0;i<4;i++){
          if(!step(t,q,dx,dz)){s.done=true;break;}
        }
        if(s.done || ring<2 || gap(q,target)<Math.max(1.15,hero.size*1.25))continue;
        eye.copy(q);eye.y+=eyeHeight;
        if(!open(t,eye,target) || !visible(t,eye,points,.83))continue;
        // Reserve enough room for a slightly early stop or a short step
        // to either side, rather than aiming along a razor-thin tangent.
        shoulder.set((target.z-q.z),0,q.x-target.x).normalize().multiplyScalar(.19);
        if(!open(t,lens.copy(eye).add(shoulder),target) ||
           !open(t,lens.copy(eye).sub(shoulder),target))continue;
        if(!open(t,lens.copy(eye).lerp(start,.6/ring).setY(eye.y-.075),target))continue;
        if(third){
          // The real camera is still swept anew at the destination.
          const turn=Math.atan2(target.x-q.x,target.z-q.z)-bearing;
          lens.copy(boom).applyAxisAngle(axis,turn).add(q);
          if(!visible(t,lens,points,.83) || !open(t,lens.add(shoulder),target) ||
             !open(t,lens.addScaledVector(shoulder,-2),target))continue;
        }
        // A long muzzle can be hidden even with most of the body
        // in sight. Prefer a view of both eyes when tracked. Keep a
        // usable body view if no such position is reachable.
        if(eyes?.length){
          if(!third)lens.copy(eye);
          else lens.add(shoulder);
          if(eyes.some(v=>!open(t,lens,v) || !open(t,lens,brow.copy(v).addScaledVector(shoulder,.5)) ||
              !open(t,lens,brow.copy(v).addScaledVector(shoulder,-.5)))){
            fallback??=q.clone();
            continue;
          }
        }
        return q;
      }
    }
    return fallback;
  }
  const path={from:from.clone(),hero,anchor:target.clone(),follow:hero.follow};
  const direct=scan(from,18);
  if(direct)return {...path,to:direct};
  // A pocket between two boulders can require walking away from
  // the target first. Try one bend through the nearby openings.
  for(const offset of [-2,2,-3,3,4,0,-1,1]){
    const a=bearing+offset*Math.PI/4,start=from.clone();
    let i=0;
    for(;i<16;i++)if(!step(t,start,.075*Math.sin(a),.075*Math.cos(a)))break;
    if(i<16)continue;
    const next=scan(start,14);
    if(next)return {...path,to:start,next};
  }
  return null;
}

// A phone has no F key. Offer the same control when the projected animal
// is inside the viewport but hidden by a solid. Ignore momentary crossings.
export function behindCover(t,hero,now){
  const old=t.coverTest;
  if(old?.hero===hero && now<old.next)return old.hidden;
  const hit=gap(hero.o.position,t.walker.pos)<18 && !open(t,t.localEye,hero.o.position) &&
    !visible(t,t.localEye,silhouette(hero),.28);
  const hidden=hit && old?.hero===hero && old.hit && now<old.next+260;
  t.coverTest={hero,hit,hidden,next:now+180};
  return hidden;
}

// The original plan includes steering room. After the player takes
// a step, test the remaining segment with the actual capsule. A small
// deviation must not erase a valid route at a tight corner.
function canWalk(t,p,to){
  const q=p.clone(),n=Math.ceil(gap(p,to)/.065);
  for(let i=0;i<n;i++){
    if(!step(t,q,(to.x-p.x)/n,(to.z-p.z)/n,walkerShape))return false;
  }
  return Math.abs(q.y-to.y)<.10;
}

export function updateViewWalk(t,hero,dt,height,third){
  const look=t.actorLook;
  // In third person a lifted shoulder often sees over the rock already.
  // Wait for the collision sweep and judge that view, not the initial yaw.
  if(look && !look.checked && t.faceHome==null && t.facePitch==null && Math.abs(t.pendingYaw||0)<.002){
    look.rest=(look.rest||0)+dt;
    if(look.rest>.32 && look.hero===hero){
      look.checked=true;
      const route=findView(t,hero,height,third);
      if(route===null)return 'blocked';
      if(route)t.viewWalk={...route,left:18,checkedAt:route.from.clone()};
    }
  }
  const r=t.viewWalk;
  if(!r)return;
  const p=t.walker.pos;
  r.left-=dt;
  let d=gap(p,r.to);
  if(r.next && d<.18 && canWalk(t,p,r.next)){
    r.from=p.clone();r.to=r.next;r.next=null;
    r.checkedAt.copy(p);
    d=gap(p,r.to);
  }
  // Hand control back immediately on a change of subject or an excursion
  // away from the indicated walk. Don't leave a stale arrow through a wall.
  const approach=gap(r.from,r.to);
  const deviation=Math.abs((p.x-r.from.x)*(r.to.z-r.from.z)-(p.z-r.from.z)*(r.to.x-r.from.x))/approach;
  if(hero!==r.hero || !hero.o.visible || r.follow!==hero.follow || gap(r.anchor,hero.o.position)>.5 ||
      r.left<=0 || deviation>.68 || d>approach+.55 || r.ready && d>.56){
    t.viewWalk=null;
    return;
  }
  if(gap(r.checkedAt,p)>.13){
    if(!canWalk(t,p,r.to)){
      t.viewWalk=null;
      return;
    }
    r.checkedAt.copy(p);
  }
  r.distance=d;
  r.ready=!r.next && d<(r.ready?.56:.20);
  if(r.ready)r.left=Math.min(r.left,6);
  return r;
}

// A depth-tested marking on the same floor the capsule can reach.
// Sample both edges separately so the stripes follow uneven banks.
export function markViewWalk(t){
  const r=t.viewWalk;
  const old=t.walkMark;
  if(old && old.to===r?.to)return;
  if(old){
    old.mesh.removeFromParent();
    old.mesh.geometry.dispose();
    old.mesh.material.dispose();
    t.walkMark=null;
  }
  if(!r)return;
  const verts=[],colors=[],gold=new Color(0xffca57),edge=new Color(0x563719);
  function band(center,inner,outer,color,count){
    function vertex(i,radius){
      const angle=2*Math.PI*i/count;
      const x=center.x+radius*Math.cos(angle),z=center.z+radius*Math.sin(angle);
      const y=t.heightAt(x,z,center.y);
      verts.push(x,y+.019,z);
      colors.push(color.r,color.g,color.b);
    }
    for(let i=0;i<count;i++){
      vertex(i,inner);vertex(i,outer);vertex(i+1,outer);
      if(inner){vertex(i,inner);vertex(i+1,outer);vertex(i+1,inner);}
    }
  }
  const d=gap(r.from,r.to),q=new Vector3();
  for(let i=.54;i<d-.3;i+=.32){
    q.lerpVectors(r.to,r.from,i/d);
    band(q,0,.054,gold,10);
  }
  band(r.to,.19,.21,edge,32);
  band(r.to,.21,.265,gold,32);
  band(r.to,.265,.285,edge,32);
  band(r.to,0,.065,gold,12);
  const geo=new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(verts,3));
  geo.setAttribute('color',new Float32BufferAttribute(colors,3));
  const mesh=new Mesh(geo,new MeshBasicMaterial({vertexColors:true,side:DoubleSide,depthWrite:false,toneMapped:false}));
  mesh.name='Clear view on the walking surface';
  t.scene.add(mesh);
  t.walkMark={mesh,to:r.to};
}
