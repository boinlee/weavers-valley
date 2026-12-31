// Short-range pathfinding for a video actor. Grid cells are queried lazily
// against the collision triangles already used for walking. The grid only
// chooses waypoints. Every actual stride is resolved against the mesh.
import {MathUtils,Sphere,Vector3} from 'three';
import {LIMIT,SPAN,HALF} from './terrain.js';
import {traverseX,ridgeTurn} from './ridgeway.js';
import {saddlePath} from './highlands.js';
import {walkerShape} from './pathcheck.js';

const spacing=.4;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const directions=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];

export class Companion {
  constructor(trail,size){
    this.trail=trail;
    this.footprints=[];
    const radius=Math.min(.77,Math.max(.28,size*.34));
    this.body={radius,height:Math.max(2*radius+.15,size*1.19),step:.09};
    this.margin={...this.body,radius:radius+.046};
    this.vergeBody={...this.body,radius:radius+.071};
    this.temp=new Vector3();
    this.clearance=radius+walkerShape.radius;
    this.headRoom=0;
    this.person=null;
    this.velocity=new Vector3();
    this.points=[];
    this.clock=0;
  }
  // Reserve the space swept by the upper silhouette while the animal
  // turns. The bind-pose eyes alone can miss a long nose or a raised ear.
  fitTurn(rig,scale){
    const {mesh,height}=rig,{boundingBox,attributes:{position:p}}=mesh.geometry;
    const cut=boundingBox.min.y+.58*(boundingBox.max.y-boundingBox.min.y);
    let reach=0;
    for(let j=0;j<p.count;j++){
      if(p.getY(j)<cut)continue;
      reach=Math.max(reach,p.getX(j)**2+p.getZ(j)**2);
    }
    const r=Math.sqrt(reach)*scale;
    if(r<this.body.radius)return;
    this.sweep=new Sphere(new Vector3(),Math.min(r+.15*height,this.body.radius*2.27));
    this.sweepHeight=.71*height;
  }
  // Test the actual stone, posts and wire triangles at head height.
  // Keep the extra room local to those structures, so narrow paths and
  // the lower passage underneath a bridge retain their usual width.
  turningRoom(g,local,offset){
    let s=this.sweep;
    if(!s || !this.person || !g.turnZones?.length)return true;
    if(g.rearLane && g.gateway){
      const neck=this.throatBall??=s.clone();
      // Walk lengthwise between the two leaves. Keep the full sweep at
      // the fence ends, easing it along the straighter side of the frame.
      const dz=Math.abs(local.z-g.gateway.z);
      const lane=g.rearLane;
      const outer=MathUtils.smoothstep(lane.sign*local.x,lane.start+.5,lane.mid);
      const straight=outer*MathUtils.smoothstep(dz,lane.width,lane.width+1.2);
      neck.radius=Math.abs(local.x)<g.gateway.half ? Math.min(s.radius,g.gateway.half-.31+.28*dz) :
        Math.max(this.margin.radius,s.radius*(1-.18*straight));
      s=neck;
    }
    s.center.copy(local);s.center.y+=this.sweepHeight;
    const {bvh}=g.collision;
    if(!g.turnZones.some(box=>box.intersectsSphere(s)) || !bvh.intersectsSphere(s))return true;
    // A player can push the animal into the turning margin. Let it walk
    // out, but never deeper into the wall. Cache the start of this stride
    // across the many candidates considered by the pathfinder.
    if(this.turnOffset!==offset){
      this.turnOffset=offset;
      const start=this.origin.clone().sub(offset);
      start.y=g.at(start.x,start.z)+this.sweepHeight;
      this.turnGap=bvh.closestPointToPoint(start,{},0,this.sweep.radius)?.distance??Infinity;
    }
    if(this.turnGap>=s.radius)return false;
    // The BVH threshold prunes whole nodes, not individual triangles.
    const gap=bvh.closestPointToPoint(s.center,{},0,s.radius)?.distance;
    return gap>this.turnGap+.0001;
  }
  // Keep a short stretch of the traveler's actual route free. A camera
  // turn alone doesn't imply motion, and a stopped player has no lead.
  watch(player,goal,dt){
    this.person=player;
    if(!player){this.last=null;return;}
    this.velocity.setScalar(0);
    if(this.last && dt>0){
      this.velocity.subVectors(player,this.last);this.velocity.y=0;
      const reach=Math.min(1.28,Math.max(0,dist(goal,player)-this.clearance-.28));
      this.velocity.multiplyScalar(.34/dt).clampLength(0,reach);
    }
    this.last??=new Vector3();
    this.last.copy(player);
  }
  room(p){
    const u=p.x-this.person.x,v=p.z-this.person.z;
    const {x,z}=this.velocity;
    const f=Math.max(0,Math.min(1,(u*x+v*z)/(x*x+z*z||1)));
    return Math.hypot(u-f*x,v-f*z);
  }
  // A cell in the middle of the gorge can be visited on two levels.
  // Plan the approach on one level at a time. To change levels, go
  // around a pier and enter an end of the ramp. Keep the actual floor
  // independent of the recorded animation's vertical coordinate.
  crossingGoal(pos,goal,player){
    const here=this.trail.slotAt(pos.x,pos.z);
    const slot=here?.cell.terrain.crossing?here:player && this.trail.slotAt(player.x,player.z);
    const plan=slot?.cell.terrain.crossing;
    let route;
    if(plan){
      const o=slot.group.position,x=o.x+plan.x,z=o.z+plan.z;
      const on=this.floor>this.trail.heightAt(pos.x,pos.z)+.012;
      const up=player && player.y>this.trail.heightAt(player.x,player.z)+.012;
      const width=Math.max(.1,plan.lane-this.margin.radius-.16);
      const approach=Math.abs(pos.z-z)>plan.span-.21 && Math.abs(pos.x-x)<width+.13;
      const aligned=player && Math.abs(player.x-x)<plan.lane && Math.abs(goal.x-x)<plan.lane &&
        Math.abs(player.z-z)>plan.span-.25 && Math.abs(goal.z-z)<plan.span;
      if(on || (up || aligned) && approach){
        route=plan;
        if(up || aligned){
          // A tall animal cannot pass the player and a parapet abreast.
          // Stay on its own side of the player, even during a swivel.
          const side=Math.sign(pos.z-player.z||pos.z-z||1);
          goal.z=player.z+side*2.03;
        }else{
          goal.z=z+Math.sign((player??goal).z-z||pos.z-z||1)*(plan.span+.68);
        }
        goal.x=x+Math.min(width,Math.max(-width,goal.x-x));
      }else if(up || aligned){
        // Approach the centre first. Starting directly across a corner
        // can toggle between the two surfaces on adjacent grid cells.
        goal.x=x;
        goal.z=z+Math.sign(pos.z-z||1)*(plan.span+.68);
      }else if(player && Math.abs(player.z-z)<1.08 && Math.abs(player.x-x)<4.85){
        // Aim along the passage, not through a pier on camera turns.
        // Keep the animal on its original side of the player's capsule.
        goal.x=player.x+Math.sign(pos.x-player.x||pos.x-x||1)*2.03;
        goal.z=z+Math.max(-.47,Math.min(.47,player.z-z));
      }
    }
    if(this.route!==route){this.route=route;this.goal=null;}
    return goal;
  }
  // A companion normally aims beyond the camera's centre line. Near a
  // narrow grove that target can be on the other side of a solid row.
  // Use the centre of the gap as a waypoint, then aim clear of the roots.
  groveGoal(pos,goal,player){
    this.groveEntry=null;
    if(!player)return;
    const dir=Math.sign(goal.z-player.z);
    if(!dir || Math.abs(goal.z-player.z)<Math.abs(goal.x-player.x))return;
    const here=this.trail.slotAt(player.x,player.z);
    // The rear approach starts across the next terrain seam.
    const slot=dir>0 && here && player.z-here.group.position.z>HALF-4
      ? this.trail.slotAt(player.x,player.z+4.1):here;
    const lane=slot?.cell.terrain.paths.district;
    const bank=lane?.plan.bank;
    if(!bank)return;
    const o=slot.group.position,x=o.x+bank.crest.x,z=o.z+bank.crest.z;
    const u=player.x-x,v=(player.z-z)*dir;
    const exit=lane.climb.at(-1).x-bank.crest.x;
    const behind=dir>0 && u*exit>0 && Math.abs(u)<Math.abs(exit)+.62 && v<-.38;
    const d=(pos.z-z)*dir;
    // The walker can reach the descent while the animal is still
    // waiting behind them. Keep guiding it through the same opening.
    const following=dir>0 && d<0;
    if(v< -6.7 || v>(following?2.8:1.38) || !behind && Math.abs(u)>1.43)return;
    if(d>1.42)return;
    if(following)this.groveEntry={x,z};
    goal.x=x;
    if(d<-.68 && Math.abs(pos.x-x)>.4){
      goal.z=z-dir*1.15;
    }else{
      goal.z=z+dir*Math.min(1.78,Math.max(-2.72,(goal.z-z)*dir));
    }
  }
  // Let the companion wait beside the back trail while the traveler
  // looks around. A point in terrain coordinates stays put when the
  // camera switches shoulders or turns to frame the companion itself.
  shelfGoal(goal,player,slot){
    if(!slot || this.route)return;
    const o=slot.group.position,x=player.x-o.x,z=player.z-o.z;
    const u=Math.abs(x),side=slot.cell.terrain.paths.heights.flank(x),s=side.shelf;
    if(!s || s.distance(u,z)>1.08 || u<s.from-.1 || u>s.to+.1){
      this.departing=null;
      return;
    }
    const shoulder=this.trail.photo.traveler.shoulder,mid=(s.from+s.to)*.5;
    // Release the waiting place while leaving, but keep it on approach.
    // A narrow overlap avoids switching goals on each small correction.
    const along=this.last && (u-mid)*(player.x-this.last.x)*side.sign;
    if(along>.002 && Math.abs(u-mid)>(s.to-s.from)*.30)this.departing=s;
    if(this.departing===s && Math.abs(u-mid)>(s.to-s.from)*.28)return;
    this.departing=null;
    // Fit between the smallest and largest walking capsules. Narrow
    // bodies need the lip of the shelf to stay visible above the ridge.
    const weight=(this.body.radius-.28)/.49;
    const pad=.85+weight*1.01;
    const next=new Vector3(o.x+side.sign*mid+shoulder*pad,goal.y,o.z+s.path(mid)-.24-weight*1.48);
    if(dist(next,player)<this.clearance+.2)return;
    goal.copy(next);
  }
  // Measure room on either edge of the descent with this animal's
  // capsule. A trunk narrows the shoulder for a few strides on approach.
  // Store just offsets, never the terrain or its loaded neighbours.
  flankRoom(lane,o){
    this.shoulders??=new WeakMap();
    const cached=this.shoulders.get(lane);
    if(cached)return cached;
    const n=Math.ceil((lane.to-lane.from)/.21),step=(lane.to-lane.from)/n;
    const q=new Vector3(),span=this.body.radius+1.04;
    const bands=[-1,1].map(dir=>{
      const room=[];
      for(let i=0;i<=n;i++){
        const x=lane.from+step*i,z=lane.center(x);
        let reach=0;
        for(let k=1;k<=10;k++){
          q.set(o.x+x,0,o.z+z+dir*span*k/10);
          if(!this.check(q,false,this.vergeBody))break;
          reach=span*k/10;
        }
        room.push(reach);
      }
      for(let i=1;i<=n;i++)room[i]=Math.min(room[i],room[i-1]+step*.86);
      for(let i=n-1;i>=0;i--)room[i]=Math.min(room[i],room[i+1]+step*.86);
      return room;
    });
    const available=(x,dir)=>{
      const u=Math.max(0,Math.min(n,(x-lane.from)/step)),i=Math.min(n-1,Math.floor(u));
      const room=bands[+(dir>0)];
      return room[i]+(room[i+1]-room[i])*(u-i);
    };
    this.shoulders.set(lane,available);
    return available;
  }
  // At the lower junction stay close to the shoulder. A turn in place
  // should not send the animal around a stand of trees several metres
  // beyond the point where the traveler turns around.
  verge(player,goal,sign,side){
    const q=new Vector3(),preferred=this.bankSide||-sign;
    for(const dir of [preferred,-preferred]){
      for(const lead of [1.92,1.4,2.48,.88]){
        const z=player.z+sign*lead;
        const slot=this.trail.slotAt(player.x,z);
        if(!slot)continue;
        const o=slot.group.position;
        const mid=o.x+slot.cell.terrain.paths.side(side,z-o.z);
        const x=player.x+dir*(this.body.radius+1.02);
        if((x-mid)*dir<this.clearance+.16 || Math.abs(x-mid)>2.26)continue;
        const n=Math.ceil(Math.abs(x-mid)/.22);
        let clear=true;
        for(let i=0;i<=n;i++){
          q.set(x+(mid-x)*i/n,0,z);
          if(!this.check(q,false,this.body)){clear=false;break;}
        }
        if(!clear)continue;
        goal.x=x;goal.z=z;
        this.bankSide=dir;
        return;
      }
    }
    goal.z=player.z+sign*2.17;
    const slot=this.trail.slotAt(player.x,goal.z);
    if(slot){
      const o=slot.group.position;
      goal.x=o.x+slot.cell.terrain.paths.side(side,goal.z-o.z);
    }
  }
  // On a narrow hillside path the usual shoulder offset may point
  // directly at a boulder. Line up with the trail before either body
  // reaches the pinch point, retaining the measured separation in X.
  slopeGoal(goal,player,pos,dt){
    if(!player || this.route)return;
    const dx=goal.x-player.x,dz=goal.z-player.z;
    // A sideways descent still follows the trail even when the
    // traveler looks at the valley. Keep that line through brief stops.
    const vx=player.x-(this.last?.x??player.x),vz=player.z-(this.last?.z??player.z);
    if(Math.abs(vx)>Math.max(.004,1.5*Math.abs(vz)))this.crossingSlope=.35;
    else this.crossingSlope=Math.max(0,(this.crossingSlope||0)-dt);
    const sideways=Math.abs(dx)<Math.abs(dz)*1.8;
    const slot=this.trail.slotAt(player.x,player.z);
    if(!slot)return;
    const o=slot.group.position,x=player.x-o.x,z=player.z-o.z;
    // The two uphill lanes continue through the fitted lowland path.
    // Looking across it should not send the guide behind a rock. It may
    // still be on the slope when the traveler reaches the junction.
    const paths=slot.cell.terrain.paths;
    if(sideways && this.crossingSlope && x>=paths.left && x<=paths.right &&
        paths.open('cross',x) && Math.abs(z-paths.cross(x))<.84){
      const dir=Math.sign(pos.x-player.x)||-Math.sign(vx);
      const gap=this.clearance+.94;
      const u=x+dir*gap;
      const uphill=u<paths.left || u>paths.right;
      const lane=uphill ? paths.heights.flank(u).lanes[0] : null;
      if(dir && paths.open(uphill?lane.name:'cross',u)){
        const line=uphill?lane.center(u):paths.cross(u);
        goal.x=o.x+u;
        goal.z=o.z+line+Math.min(.35,Math.max(-.35,z-paths.cross(x)));
        if(dir*vx>0)this.ahead=Math.abs(pos.x-player.x);
        this.keepPace=true;
        return;
      }
    }
    if(Math.abs(x)<3.8 || Math.abs(x)>(sideways?24.95:22.9))return;
    const side=slot.cell.terrain.paths.heights.flank(x);
    if(Math.abs(z)>6.1 && Math.abs(x)<12 && Math.abs(x)>6.4 &&
        Math.abs(x-slot.cell.terrain.paths.side(side.sign,z))<1.14 && Math.abs(dz)>Math.abs(dx)){
      this.verge(player,goal,Math.sign(dz),side.sign);
      return;
    }
    this.bankSide=0;
    if(sideways && !this.crossingSlope)return;
    const along=(pos.x-player.x)*vx>0 && Math.abs(vx)>.004;
    const descent=side.descent;
    if(descent && descent.distance(x,z)<.87){
      if(!sideways && descent.wide){
        this.onDescent=true;
        const dir=Math.sign(dx);
        // On a wide track keep the full predicted walking line clear.
        // If already behind, regain the bend before trying to pass.
        this.keepPace=along;
        if((player.x-pos.x)*dir>3.24){
          const behind=Math.min(descent.to,Math.max(descent.from,x-dir*1.85));
          goal.x=o.x+behind;
          goal.z=o.z+descent.center(behind);
          return;
        }
        const u=x+dir*2.42;
        if(u>=descent.from-.96 && u<=descent.to+.96){
          const mid=descent.center(u),available=this.flankRoom(descent,o);
          let sign=dir*this.trail.photo.traveler.shoulder;
          if(available(u,sign)<.45 && available(u,-sign)>1.32)sign=-sign;
          const room=Math.max(0,this.body.radius+.97+(z-mid)*sign);
          goal.x=o.x+u;
          goal.z=o.z+mid+sign*Math.min(room,available(u,sign));
          return;
        }
      }
      // Use a point on the bend rather than a shoulder offset through
      // the next tree. Stop at the actual junction on either end.
      const direction=(sideways || this.onDescent)?Math.sign(pos.x-player.x)||-Math.sign(vx):Math.sign(dx);
      const reach=sideways?this.clearance+.88:Math.min(2.47,Math.abs(dx));
      const u=Math.min(descent.to,Math.max(descent.from,x+direction*reach));
      if(Math.abs(u-x)>this.clearance+.26){
        goal.x=o.x+u;
        goal.z=o.z+descent.center(u);
      }
      return;
    }
    for(const lane of side.lanes){
      if(Math.abs(z-lane.z)>.84)continue;
      if(along)this.ahead=Math.abs(pos.x-player.x);
      if(!sideways && (pos.x-player.x)*dx<-.35 && vx*dx>0){
        goal.x=player.x-Math.sign(dx)*(this.clearance+.93);
      }
      if(sideways){
        const sign=Math.sign(pos.x-player.x) || -Math.sign(vx);
        goal.x=player.x+sign*(this.clearance+.88);
      }
      goal.z=o.z+lane.z+.08*Math.sign(dz);
      break;
    }
  }
  // A long single-file walk can end with a turn straight into the
  // companion. Let it wait beside the path where the real mesh has room.
  // The pull-off is a fixed spot in the world, not a moving camera offset.
  notchGoal(goal,player,pos,sign,edge,along){
    const gap=pos.z-player.z,dz=goal.z-player.z;
    const order=Math.abs(gap)>.3 ? Math.sign(gap) : Math.sign(dz)||1;
    const inset=(edge-player.x)*sign;
    let bay=this.bay;
    if(bay && (bay.sign!==sign || bay.edge!==edge ||
        (bay.z-player.z)*bay.order<-.72 || Math.abs(bay.z-player.z)>4.23 ||
        (player.x-bay.x)*sign<this.clearance+.12))bay=this.bay=null;
    const room=this.clearance+.48+2*Math.max(0,this.body.radius-.68);
    // On a sideways entry the animal may already be outside the
    // player's line. Wait at the mouth before the stones close in.
    if(!bay && !along && this.onNotch && this.last && (player.x-pos.x)*sign>.63 &&
       Math.abs(gap)<1.6 && Math.abs(player.z-this.last.z)>.004){
      const x=player.x-sign*room,z=player.z;
      if(this.check(new Vector3(x,0,z)))bay=this.bay={x,z,sign,order:Math.sign(z-this.last.z),edge};
    }
    if(!bay && along && gap*Math.sign(dz)>.44){
      const x=player.x-sign*room;
      // Sample both the stop and the path from the middle of the trail.
      // The rock backs differ between clips. A safe offset on one side
      // of a ridge is not necessarily clear on the next one.
      const q=new Vector3(),step=Math.ceil(room/.22);
      for(const depth of [3.13,3.54,3.95,2.72,2.31]){
        const z=player.z+order*depth;
        let clear=true;
        for(let i=0;i<step;i++){
          q.set(x+sign*room*i/step,0,z);
          if(!this.check(q,false,this.margin)){clear=false;break;}
        }
        if(clear){
          bay=this.bay={x,z,sign,order,edge};
          break;
        }
      }
    }
    if(bay){goal.x=bay.x;goal.z=bay.z;return;}
    goal.x=edge-sign*Math.min(.41,Math.max(.23,inset));
    goal.z=player.z+order*Math.min(2.65,Math.max(this.clearance+.64,Math.abs(dz)));
  }
  // The off-centre follow target can be in the next place during a
  // turn along the boundary. Line up with the channel between the two
  // outcrops. When looking into one, meet at the same bend as the map.
  ridgeGoal(goal,player,pos){
    const slot=player && this.trail.connected && this.trail.slotAt(player.x,player.z);
    if(!slot){this.bay=null;this.onNotch=false;return;}
    const o=slot.group.position,x=player.x-o.x,z=player.z-o.z,u=Math.abs(x);
    if(u<traverseX-.76){this.bay=null;this.onNotch=false;return;}
    const sign=Math.sign(x),edge=SPAN/2,across=(pos.x-o.x)*sign-edge;
    const dx=goal.x-player.x,dz=goal.z-player.z;
    // Both faces can be close enough to block a pass. Turning in
    // place must not reverse the walking order, even halfway through
    // the swipe when the player looks directly across the channel.
    const along=Math.abs(dx)<Math.abs(dz)*.71;
    const vx=player.x-(this.last?.x??player.x),vz=player.z-(this.last?.z??player.z);
    if(Math.hypot(vx,vz)>.004)this.onNotch=Math.abs(vx)<Math.abs(vz)*.71;
    if(u>edge-.94 && (this.onNotch || along || (z>=-5.65 && z<=1.4))){
      this.notchGoal(goal,player,pos,sign,o.x+sign*edge,along);
      return;
    }
    this.bay=null;this.onNotch=false;
    if(z< -8.2 || z>8.2)return;
    // While the player steps away from a junction sideways the camera
    // can still face back across it. Bring a trailing animal over the
    // saddle before turning down the bank, even if it usually leads.
    if(z>1.4 && u<edge-1.25 && across>-.65 && (goal.x-o.x)*sign>edge-1){
      goal.x=o.x+sign*(edge-1.54);
      goal.z=o.z+saddlePath(edge);
      return;
    }
    if(z>5.84)return;
    if(along){
      if(z>=-7.25 && z<=2.92 && Math.abs(u-traverseX)<.74){
        // If the player catches up in this single-file slot, the
        // predicted keep-clear area must end behind the leading actor.
        // Otherwise no first step on its route is eligible.
        if((pos.z-player.z)*vz>0 && Math.abs(pos.x-player.x)<.94 && Math.abs(vz)>.003)
          this.ahead=Math.abs(pos.z-player.z);
        goal.x=o.x+sign*traverseX;
        goal.z=player.z+Math.sign(dz)*Math.min(2.65,Math.abs(dz));
      }
      return;
    }
    // The shoulder offset can send a large companion into a pocket
    // between two rocks on the back pass. Steer along the bend as the
    // approach reaches it, including the turn from the adjacent slope.
    if(z< -5.65 || z>1.4){
      const trail=slot.cell.terrain.paths.heights.flank(x).ridgeway;
      const target=Math.min(SPAN/2,Math.abs(goal.x-o.x));
      const path=z<0 ? trail.back(target) : saddlePath(target);
      goal.z=o.z+path+.08*Math.sign(dz);
      return;
    }
    const bend=ridgeTurn(slot.cell.terrain,x,z,Math.sign(dx),saddlePath);
    if(bend){
      goal.x=o.x+bend.x;
      goal.z=o.z+bend.z;
    }
  }
  // Interpolate by distance along the walker's route, even through a
  // bend. Keep just enough points to place the next trailing footstep.
  followSteps(route,player,left,out){
    if(route.length && dist(player,route[0])>1)route.length=0;
    if(!route.length || dist(player,route[0])>.06)route.unshift(player.clone());
    for(let i=1;i<route.length;i++){
      const a=route[i-1],b=route[i],d=dist(a,b);
      if(d<left){left-=d;continue;}
      route.length=i+1;
      out.x=a.x+(b.x-a.x)*left/d;
      out.z=a.z+(b.z-a.z)*left/d;
      return true;
    }
    return false;
  }
  // Near a fitted swing the normal camera lead can lie beyond the
  // seats or even beyond the fence. Aim along the walker's recent
  // footsteps while passing the frame instead of chasing that target.
  yardGoal(goal,player,slot){
    this.inDoor=false;this.behindYard=false;
    // The back approach starts in the neighbouring terrain cell.
    if(slot && this.sweep && !slot.cell.terrain.rearLane && player.z-slot.group.position.z>HALF-5)
      slot=this.trail.slotAt(player.x,player.z+5.1);
    const lane=slot?.cell.terrain.rearLane;
    if(!lane || !this.sweep){this.yardSteps=null;return;}
    const x=lane.sign*(player.x-slot.group.position.x);
    const z=player.z-slot.group.position.z-lane.z;
    this.inDoor=Math.abs(x)<lane.start+1.25 && Math.abs(z)<3.35;
    if(x< -2.5 || x>lane.end+3 || z< -5 || z>12){this.yardSteps=null;return;}
    const route=this.yardSteps??=[];
    if(this.followSteps(route,player,this.clearance+1.25,goal)){
      this.keepPace=true;
      // If the frame and the boards leave less than a turning diameter,
      // meet the walker at the front as they leave the far corner.
      // A path around the back of the fence would diverge for two sides
      // of the lap, even though the walker never went through the gate.
      const o=slot.group.position;
      const u=lane.sign*(this.origin.x-o.x),v=this.origin.z-o.z-lane.z;
      const narrow=lane.width<2*this.sweep.radius;
      const dish=lane.dish;
      if(dish && z<dish.z-lane.z-.7 && this.origin.z-o.z>dish.z-.42 &&
          Math.abs(this.origin.x-o.x-dish.x)<dish.r+this.body.radius+.44){
        // The walker's recorded centreline can skim the bowl. Start
        // around the open side before aiming at the first gate post.
        goal.x=o.x+dish.x+lane.sign*(dish.r+this.margin.radius+.51);
        goal.z=o.z+dish.z-.71;
      }else if(narrow && x>=lane.mid+.45 && z<lane.width && u<lane.mid && v<lane.width+1.85){
        // Outbound, take the open gate before heading along the fence.
        // Keep the first waypoint centred until the tail is past it.
        this.behindYard=true;
        goal.x=o.x+(v>-.94 ? 0 : lane.sign*(x-this.clearance));
        goal.z=o.z+lane.z-this.sweep.radius-.39;
      }else if(narrow && x<lane.mid+.45 && z>.22 &&
         z<lane.front-lane.z && u>lane.mid && v>0 && this.origin.z<o.z+lane.front+this.sweep.radius){
        goal.x=o.x+lane.sign*lane.mid;
        goal.z=o.z+lane.front+this.sweep.radius+.22;
      }else if(x>lane.outer+this.body.radius && u>lane.mid && z>0 &&
          z<lane.width+2 && goal.z-player.z>this.clearance && Math.abs(goal.x-player.x)<this.margin.radius){
        // On the open side of the frame, leave the path visible when
        // the walker turns back. Use the recorded path, never the yaw:
        // switching cameras or glancing aside must not move the guide.
        const spread=this.sweep.radius*(1-MathUtils.smoothstep(z,lane.width,lane.width+2));
        const q=goal.clone();
        q.x+=lane.sign*spread;
        if(spread>.04 && Math.abs(this.trail.heightAt(q.x,q.z)-this.trail.heightAt(goal.x,goal.z))<.33 &&
            this.clear(goal,q))goal.x=q.x;
      }else if(this.inDoor){
        const room=.08+.43*Math.abs(goal.z-slot.group.position.z-lane.z);
        goal.x=slot.group.position.x+MathUtils.clamp(goal.x-slot.group.position.x,-room,room);
      }
    }
  }
  // An over-the-shoulder view can point back through a long diagonal
  // fence. If the player is crossing the gap with the guide trailing,
  // let the guide take that same opening before resuming its usual lead.
  wireGoal(goal,player,pos,dt,slot){
    const gate=slot?.cell.terrain.wireOpening;
    if(!gate || !this.sweep || !this.last || gate.half<=this.sweep.radius){
      this.passage=null;return;
    }
    const {u,v,half}=gate,off=slot.group.position;
    const x=off.x+gate.x,z=off.z+gate.z;
    const dx=player.x-x,dz=player.z-z;
    const along=dx*u+dz*v,depth=dz*u-dx*v;
    if(Math.abs(depth)>5.8 || Math.abs(along)>half+2.5){
      this.passage=null;return;
    }
    if(this.passage?.off!==off)this.passage={off,steps:[],hold:0};
    const route=this.passage;
    route.inside=Math.abs(depth)<1.2 && Math.abs(along)<half;
    const normal=(player.z-this.last.z)*u-(player.x-this.last.x)*v;
    const behind=(pos.z-player.z)*u-(pos.x-player.x)*v;
    const aim=(goal.z-player.z)*u-(goal.x-player.x)*v;
    route.hold=Math.max(0,route.hold-dt);
    if(Math.abs(depth)<3.2 && Math.abs(along)<half+1.2 && Math.abs(normal)>.4*dt &&
        normal*behind<0 && normal*aim<0 && dist(pos,player)>2.1)route.hold=1.25;
    const q=this.temp;
    const lag=this.clearance+.82;
    const ready=this.followSteps(route.steps,player,lag,q);
    if(!route.hold)return;
    // The first few steps may not span a full stride. Stay on this
    // approach until the recorded path is long enough to follow.
    if(!ready)q.copy(player).lerp(pos,Math.min(1,lag/(dist(player,pos)||1)));
    // A walker fits closer to the uprights. Widen the route smoothly
    // away from them, still checking every stride against the mesh.
    const side=(q.x-x)*u+(q.z-z)*v;
    const room=Math.max(0,half-this.sweep.radius-.07)+.48*Math.abs((q.z-z)*u-(q.x-x)*v);
    const trim=Math.max(-room,Math.min(room,side))-side;
    goal.x=q.x+trim*u;goal.z=q.z+trim*v;
    this.keepPace=true;
  }
  // Leave the walking line open once both pillars are behind us. Use
  // the actual turns in the trail rather than the look direction: a
  // stopped walker can pan round or switch cameras without summoning
  // the companion back into the middle of the road.
  leavePassage(goal,player,slot,mid,neck){
    if(!this.sweep || Math.abs(player.x-mid)>.9 || Math.abs(goal.x-mid)>.93)return;
    const sign=Math.sign(player.z-neck);
    // The uphill fork is not a passing place. Stepping sideways here
    // would turn the muzzle into the boulder on the next switchback.
    if(sign>0 && slot.cell.terrain.paths.lookout)return;
    if((player.z-goal.z)*sign<1.18)return;
    const terrain=slot.cell.terrain,o=slot.group.position;
    const lane=terrain.paths.hoodoo,exit=o.z+(sign<0?lane.back:lane.nose);
    if((player.z-exit)*sign>1.05)return;
    let room=0;
    for(const c of terrain.hoodoos)room=Math.max(room,sign*(o.z+c.z-neck)+c.r);
    const free=(goal.z-neck)*sign-room;
    if(free<this.body.radius+.12)return;
    // Prefer the right verge, but keep the centre route when neither
    // side has room for a full turn. Test both the floor and the actual
    // collision mesh with the same margins as the path planner.
    const spread=Math.min(1.52,this.sweep.radius+.04);
    const q=goal.clone(),level=terrain.at(goal.x-o.x,goal.z-o.z);
    for(const dz of [0,.38,-.29])for(const scale of [1,.88])for(const side of [-sign,sign]){
      q.z=goal.z+sign*dz;
      q.x=player.x+side*spread*scale;
      if(Math.abs(terrain.at(q.x-o.x,q.z-o.z)-level)>.29 || !this.check(q))continue;
      goal.x=q.x;goal.z=q.z;
      return;
    }
  }
  // In a winding passage, follow the route the walker actually took.
  // A look over the shoulder should not send the animal around a pillar.
  cleftGoal(goal,person,pos,slot){
    this.inCleft=false;
    const lane=slot?.cell.terrain.paths.hoodoo;
    const route=this.footprints;
    if(!lane){route.length=0;return;}
    const x=person.x-slot.group.position.x;
    if(Math.abs(x-lane.left)>8){route.length=0;return;}
    // If the traveler doubles back with the animal still between the
    // rocks, walk out in the same order. Neither body can pass sideways.
    const o=slot.group.position,mid=lane.left+o.x;
    const [west,east]=slot.cell.terrain.hoodoos,neck=o.z+(west.z+east.z)/2;
    const ahead=pos.z-person.z;
    this.inCleft=Math.abs(x-lane.left)<1.05 && Math.abs(person.z-neck)<3.8 &&
      Math.abs(pos.x-mid)<1.32 && Math.abs(ahead)>.35;
    if(!this.followSteps(route,person,this.clearance+.85,goal))return;
    if(this.inCleft){
      goal.x=mid;
      goal.z=person.z+Math.sign(ahead)*(this.clearance+.85);
      this.ahead=Math.abs(ahead);
    }else this.leavePassage(goal,person,slot,mid,neck);
    this.keepPace=true;
  }
  // The saved animation's vertical coordinate is relative to the source
  // actor. Only local ground height belongs in a collision query.
  check(p,adjust=false,body=adjust?this.body:this.margin){
    if(this.person && !adjust && body===this.margin &&
      this.room(p)<this.clearance+.16)return false;
    const slot=this.trail.slotAt(p.x,p.z);
    if(!slot || !this.trail.connected && Math.abs(p.x-slot.group.position.x)>LIMIT)return false;
    const {group,cell}=slot,terrain=cell.terrain;
    const local=this.temp.copy(p).sub(group.position);
    const deck=terrain.crossing && this.route===terrain.crossing;
    const level=()=>deck ? terrain.support(local.x,local.z,Infinity) : terrain.at(local.x,local.z);
    local.y=level();
    if(deck && !adjust){
      // The grid must never cut diagonally across the edge of a ramp.
      const u=Math.abs(local.x-this.route.x),d=Math.abs(local.z-this.route.z);
      if(d<this.route.span-.38 && u>this.route.lane-body.radius && u<this.route.lane+.55)return false;
    }
    if(!adjust && body===this.margin && !this.turningRoom(terrain,local,group.position))return false;
    // At the lookout a last-second sidestep can aim the head straight
    // into the central rock, even when the shoulder capsule is clear.
    // Apply the same turn budget while yielding as during route search.
    const boulder=terrain.paths?.lookout?.rock;
    if(!adjust && boulder && this.sweep && this.origin){
      const d=dist(local,boulder);
      if(d<boulder.r+this.sweep.radius*.95 &&
          d<=Math.hypot(this.origin.x-group.position.x-boulder.x,this.origin.z-group.position.z-boulder.z))return false;
    }
    if(!adjust && terrain.hoodoos && body===this.margin){
      // Leave room for a head or tail sweeping outside the round body.
      // In the gap the animal can walk lengthwise in single file.
      const offset=Math.abs(local.x-terrain.paths.hoodoo.left);
      for(const c of terrain.orbitRocks??terrain.hoodoos){
        const pad=c.hoodoo?Math.min(body.radius*2.18,.84+.34*offset):body.radius+.54;
        const d=dist(local,c);
        if(d>=c.r+pad)continue;
        // Yielding to a player can put the guide inside this extra
        // margin. Always permit an escape away from the same rock.
        const start=this.origin;
        if(!start || d<=Math.hypot(start.x-group.position.x-c.x,start.z-group.position.z-c.z))return false;
      }
    }
    if(!adjust)return !terrain.collision.occupied(local,body);
    const hit=terrain.collision.resolve(local,body);
    if(hit){
      // Pushing away from a rock can put the capsule lower on a bank.
      // Re-seat it before accepting the corrected horizontal position.
      for(let i=0;i<2;i++){
        local.y=level();
        if(!terrain.collision.resolve(local,body))break;
      }
      p.x=local.x+group.position.x;
      p.z=local.z+group.position.z;
    }
    return !hit;
  }
  // A point ahead of the camera can be on the other side of a fence.
  // Slide the desired position along its near face. The actual capsule
  // must still fit against the triangles of posts, wires and nearby props.
  beside(start,goal){
    const p=this.person;
    if(!p)return goal;
    let line,closest=1,pastEnd=false;
    const reach=dist(p,goal);
    for(const {cell,group} of this.trail.allSlots()){
      const {x,z}=group.position;
      if(Math.abs(x-p.x)>SPAN/2+reach || Math.abs(z-p.z)>HALF+reach)continue;
      for(const mark of cell.terrain.landmarks){
        if(mark.kind!=='fence')continue;
        const {a,b}=mark;
        const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
        if(len<.1)continue;
        const u=dx/len,v=dz/len;
        const x0=x+a.x,z0=z+a.z;
        const near=(p.z-z0)*u-(p.x-x0)*v;
        const far=(goal.z-z0)*u-(goal.x-x0)*v;
        if(near*far>=0)continue;
        const t=near/(near-far);
        if(t>=closest)continue;
        const along=(p.x-x0+t*(goal.x-p.x))*u+(p.z-z0+t*(goal.z-p.z))*v;
        if(along<0 || along>len){
          // The camera can aim just beyond the last post while the
          // animal is still several spans back on the traveler's side.
          const travel=u*this.velocity.x+v*this.velocity.z;
          const gap=along<0?along:along-len;
          const same=near*((start.z-z0)*u-(start.x-x0)*v)>0;
          if(mark.oblique && same && Math.abs(gap)<reach && Math.abs(travel)>.65 &&
              gap*travel>0 && dist(p,start)>2.4)pastEnd=true;
          continue;
        }
        closest=t;
        line={u,v,near,oblique:mark.oblique};
      }
    }
    if(!line){
      // Stay on the open track in that case. Running back to the other
      // end of the fence to reach a moving goal loses the traveler.
      if(pastEnd && this.sweep){
        const q=p.clone().lerp(goal,.08).addScaledVector(this.velocity,-1.65/this.velocity.length());
        if(this.check(q))return q;
      }
      return goal;
    }
    const {u,v,near}=line;
    const pad=Math.max(this.body.radius+.26,(this.sweep?.radius??0)+.17);
    const shift=Math.sign(near)*pad-near;
    const ahead=(goal.x-p.x)*u+(goal.z-p.z)*v;
    const here=(start.x-p.x)*u+(start.z-p.z)*v;
    // A long stride along a measured row should lead toward that end,
    // even when the guide is a little behind on the same side.
    const lead=line.oblique && this.sweep && Math.abs(ahead)>2.1;
    const side=Math.sign(lead || Math.abs(here)<=.55 ? ahead : here)||1;
    const span=Math.max(this.clearance+.54,Math.abs(ahead));
    const q=goal.clone();
    for(const offset of [span,span+.52,span+1.04,-span,-span-.52]){
      q.set(p.x+side*offset*u-shift*v,goal.y,p.z+side*offset*v+shift*u);
      if(this.check(q))return q;
    }
    return goal;
  }
  clear(a,b){
    const n=Math.ceil(dist(a,b)/.16),q=new Vector3();
    for(let i=1;i<=n;i++)if(!this.check(q.lerpVectors(a,b,i/n)))return false;
    return true;
  }
  plan(start,goal){
    if(this.clear(start,goal))return [goal.clone()];
    const grid=new Map(),queue=[];
    // A large detour behind the grove loses the walker as soon as
    // they turn. If the shoulder closes, approach the nearest reachable
    // point in this bend and replan when the walker has passed it.
    const reach=this.onDescent?Math.max(3.36,Math.abs(start.z-this.person.z)+.12):Infinity;
    // While the traveler blocks the opening, keep the search nearby
    // so a moving target cannot send us around the entire fence.
    const gateRadius=this.passage?.inside || this.inDoor ? Math.max(4.0,dist(start,this.person)+.25):Infinity;
    // Offset the grid by the current position to avoid snapping to a cell.
    const node=(x,z)=>{
      const key=x+z*1024;
      if(!grid.has(key)){
        const p=new Vector3(start.x+x*spacing,goal.y,start.z+z*spacing);
        const entry=this.groveEntry;
        const within=(!entry || p.z<entry.z-.6 || Math.abs(p.x-entry.x)<.45) &&
          (!this.onDescent || Math.abs(p.z-this.person.z)<=reach) &&
          (gateRadius===Infinity || dist(p,this.person)<=gateRadius);
        grid.set(key,(x===0 && z===0) || (within && this.check(p))?
          {p,x,z,h:dist(p,goal),g:Infinity,closed:false}:null);
      }
      return grid.get(key);
    };
    let best=node(0,0);
    best.g=0;best.cost=best.h;queue.push(best);
    // Bound work even for a goal hidden inside a solid. Keep the nearest
    // reachable point instead of walking through the obstacle.
    for(let n=0;queue.length && n<740;n++){
      let j=0;
      for(let i=1;i<queue.length;i++)if(queue[i].cost<queue[j].cost)j=i;
      const here=queue[j];
      queue[j]=queue[queue.length-1];queue.pop();here.closed=true;
      if(here.h<best.h)best=here;
      if(here.h<spacing*.72)break;
      if(best.h<1.85 && here.cost>best.cost+1.45)break;
      for(const [dx,dz] of directions){
        const next=node(here.x+dx,here.z+dz);
        if(!next || next.closed)continue;
        if(dx && dz && (!node(here.x+dx,here.z)||!node(here.x,here.z+dz)))continue;
        const g=here.g+spacing*(dx&&dz?Math.SQRT2:1);
        if(g>=next.g)continue;
        if(next.g===Infinity)queue.push(next);
        next.g=g;next.cost=g+next.h*1.09;next.parent=here;
      }
    }
    const path=[];
    if(best.h<spacing && this.clear(best.p,goal))path.push(goal.clone());
    for(let it=best;it.parent;it=it.parent)path.push(it.p);
    // Pull the first corner tight if the capsule fits the shortcut.
    while(path.length>1 && this.clear(start,path[path.length-2]))path.pop();
    return path.reverse();
  }
  // A large companion can end up between the approaching player and
  // a trunk. A radial push at contact would point into the wood. Pick
  // a clear sidestep while there is still room to go around the root.
  sidestep(start,pos,limit){
    if(!this.person || this.velocity.lengthSq()<.012 || limit<=0 || this.route || this.inCleft)return;
    const gap=this.room(pos);
    if(dist(pos,this.person)>2.58)return;
    const tile=this.trail.slotAt(pos.x,pos.z);
    const paths=tile?.cell.terrain.paths;
    if(!paths)return;
    // A long muzzle needs an earlier sidestep on the back trail.
    // At the entrance that same sidestep sends a reversing companion
    // into the west pillar before it has time to line up with the gap.
    const behind=paths.hoodoo && pos.z-tile.group.position.z<paths.hoodoo.back+3.9;
    // Give the head room to swing across the two climbing paths when
    // the player turns downhill. Keep the narrower pillar margin above.
    const localX=pos.x-tile.group.position.x;
    const hillside=paths.lookout?.distance(localX,pos.z-tile.group.position.z)<2.45;
    const r=this.clearance+.18+this.headRoom*(behind ? .5 : hillside ? .8 : 0);
    if(gap>r)return;
    const transverse=Math.abs(localX)>4.2 && Math.abs(this.velocity.x)>Math.abs(this.velocity.z) &&
      (Math.abs(pos.z-tile.group.position.z-paths.cross(localX))<2.35 ||
        Math.abs(localX)>22 && Math.abs(pos.z-tile.group.position.z+6.5)<2.2);
    if(!this.onDescent && !paths.woods && !paths.hoodoo && !paths.district?.plan.bank && !transverse)return;
    // On the return leg the side path points toward the opening before
    // the traveler enters it. Keep that line until they are close.
    const bank=paths.district?.plan.bank;
    if(this.velocity.z>0 && bank && dist(pos,this.person)>1.65){
      // Past the crest, leave room for the walker to overtake on
      // the central descent before a root closes the shoulder.
      if(pos.z-tile.group.position.z<bank.crest.z+1.5 ||
          Math.abs(localX-bank.crest.x)>1.9 || dist(pos,this.person)>2.12)return;
    }
    const step=Math.min(.35,limit),q=new Vector3(),best=pos.clone();
    const sample=new Vector3(),segments=Math.ceil(step/.079);
    const a=Math.atan2(this.velocity.z,this.velocity.x);
    let score=gap+.38*Math.min(2,dist(pos,this.person));
    for(let i=0;i<16;i++){
      const turn=a+i*Math.PI/8;
      q.set(start.x+step*Math.cos(turn),pos.y,start.z+step*Math.sin(turn));
      const d=dist(q,this.person),weight=Math.min(r+.022,this.room(q))+.38*Math.min(2,d);
      if(weight<=score+.001 || d<this.clearance || !this.check(q,false,this.body))continue;
      let free=true;
      for(let k=1;k<segments;k++){
        if(!this.check(sample.lerpVectors(start,q,k/segments),false,this.body)){free=false;break;}
      }
      if(!free)continue;
      score=weight;best.copy(q);
    }
    if(!best.equals(pos)){
      pos.copy(best);this.goal=null;
    }
  }
  // The player can change direction after a path is computed. Give
  // them the right of way, but never push a companion through a wall.
  giveWay(pos,limit){
    const p=this.person;
    if(!p)return;
    // Only use this extra space for a close pass. Inflating the planning
    // capsule would eliminate valid routes between rocks and fences.
    const d=dist(pos,p),r=this.clearance+.028+this.headRoom;
    if(d>=r)return;
    const a=Math.atan2(pos.z-p.z,pos.x-p.x);
    const before=dist(this.origin,p);
    const angle=Math.min(.56,limit/r),reach=Math.min(r,d+limit,before+limit);
    const q=new Vector3();
    for(const step of [0,.33,-.33,.67,-.67,1,-1]){
      const turn=a+angle*step;
      q.set(p.x+reach*Math.cos(turn),pos.y,p.z+reach*Math.sin(turn));
      if(dist(pos,q)>limit+.0001)continue;
      // A single stride can include both a planned step and a yield.
      // Approach the turning margin over several frames if necessary,
      // while keeping both solid bodies apart on every frame.
      const stride=dist(this.origin,q);
      if(stride>limit+.0001){
        q.lerp(this.origin,1-limit/stride);
        if(dist(q,p)<this.clearance)continue;
      }
      if(!this.check(q,false,this.body))continue;
      if(this.route && Math.abs(this.trail.heightAt(q.x,q.z,this.floor)-this.floor)>.14)continue;
      pos.copy(q);
      this.clock=0;this.goal=null;
      return;
    }
  }
  advance(pos,goal,dt,speed,stop=0,person=null){
    // Looking at a companion should not make it circle the stationary
    // walker. Resume normal navigation as soon as either input changes.
    const waiting=this.trail.actorLook ?? this.trail.viewWalk;
    if(waiting?.hero.guide===this && person && dist(pos,person)>=this.clearance){
      this.goal=null;
      this.watch(person,pos,dt);
      return new Vector3();
    }
    const current=pos.clone();
    this.origin=current;this.turnOffset=null;
    this.floor=this.trail.heightAt(pos.x,pos.z,this.floor);
    goal=this.crossingGoal(pos,goal.clone(),person);
    this.groveGoal(pos,goal,person);
    this.ahead=0;this.onDescent=false;this.keepPace=false;
    this.slopeGoal(goal,person,pos,dt);
    this.ridgeGoal(goal,person,pos);
    const slot=person && this.trail.slotAt(person.x,person.z);
    this.shelfGoal(goal,person,slot);
    this.cleftGoal(goal,person,pos,slot);
    this.wireGoal(goal,person,pos,dt,slot);
    this.yardGoal(goal,person,slot);
    this.watch(person,goal,dt);
    if(this.ahead)this.velocity.clampLength(0,Math.max(0,this.ahead-this.clearance-.23));
    if(this.ahead || this.keepPace)speed=Math.max(speed,4.65);
    this.clock-=dt;
    const to=goal;
    const changed=!this.goal || dist(this.goal,goal)>.34;
    // A waypoint chosen while the player occupied the ramp may no
    // longer be the closest reachable point after the player has left.
    const partial=this.points.length===1 && !this.detour && dist(this.points[0],goal)>.34;
    if(!this.goal || this.clock<=0 && (changed||partial||this.points.length!==1)){
      const destination=this.behindYard?to:this.beside(pos,to);
      this.detour=destination!==to;
      this.points=this.plan(pos,destination);
      this.goal=to;
      this.clock=this.points.length ? .18 : .38;
    }
    while(this.points.length>1 && dist(pos,this.points[0])<.08)this.points.shift();
    const target=this.points[0];
    if(target){
      if(!this.detour && this.points.length===1 && dist(target,goal)<.35 && this.check(goal))target.copy(goal);
      const d=dist(pos,target);
      let travel=Math.min(speed*dt,this.points.length>1?d:Math.max(0,d-stop)*(1-Math.exp(-dt*5)));
      // Slow on steep banks before a long stride can skip a whole step.
      if(travel>.12){
        const end=this.temp.lerpVectors(current,target,travel/d);
        const rise=Math.abs(this.trail.heightAt(end.x,end.z,this.floor)-this.floor);
        const maxRise=this.onDescent?Math.max(.1,dt*2.44):.1;
        if(rise>maxRise)travel*=maxRise/rise;
      }
      const steps=Math.ceil(travel/.079);
      if(travel>0){
        for(let i=0;i<steps;i++){
          const before=pos.clone();
          pos.x+=(target.x-current.x)*travel/(d*steps);
          pos.z+=(target.z-current.z)*travel/(d*steps);
          const clear=this.check(pos,true);
          const y=this.trail.heightAt(pos.x,pos.z,this.floor);
          if(Math.abs(y-this.floor)>.135 && this.route){
            pos.copy(before);this.goal=null;break;
          }
          if(!clear){
            if(dist(pos,before)>.12 || !this.trail.slotAt(pos.x,pos.z) ||
                !this.trail.connected && Math.abs(pos.x-this.trail.walker.free.center.x)>LIMIT)pos.copy(before);
            this.clock=0;this.goal=null;
            break;
          }
          this.floor=y;
        }
      }
    }
    this.sidestep(current,pos,dt*5.2);
    this.giveWay(pos,Math.min(.4,dt*5.2));
    this.floor=this.trail.heightAt(pos.x,pos.z,this.floor);
    pos.y+=(goal.y-pos.y)*(1-Math.exp(-dt*6));
    return pos.clone().sub(current);
  }
}
