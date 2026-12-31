// Reframe the visible ridge, without moving the eye or changing the
// player's bearing. Leave the manual vertical look and XR pose alone.
import {MathUtils} from 'three';
const {clamp,smoothstep:smooth}=MathUtils;

// Estimate the screen elevation from the actual crest vertices. A
// neighbouring rock can be closer than the current tile's own crest.
export function ridgeView(t,camera,pos,yaw,pitch,third,dt,zoom){
  const wire=third && t.atWire;
  if(third && t.wireRadius){
    const near=1-smooth(t.wireRadius,2.18,3.62);
    const drift=smooth(Math.abs(t.wireSlide?.x||0),.58,1.77);
    // During a fast turn the side offset briefly points towards the
    // hood. Leave room for both edges of the hood on narrow screens.
    const tuck=(1-smooth(camera.aspect,.52,.94))*smooth(-(t.wireSlide?.z||0),.08,.78);
    zoom=Math.min(zoom,1-near*(.335+.044*smooth(pitch-camera.rotation.x,.66,1.32)+.093*drift+.105*tuck));
  }
  if(!t.connected && !wire && !t.ridgeLens)return zoom;
  const origin=t.slots.get(t.index).group.position;
  const offset=Math.abs(pos.x-origin.x);
  const terrain=t.active.terrain;
  const arch=third && terrain.arch;
  const sign=third && terrain.wayposts?.[pos.x>origin.x ? 1 : 0];
  if(offset<20 && !wire && !t.ridgeLens && (!arch || Math.abs(pos.x-origin.x-arch.x)>9.5))return zoom;
  const dx=-Math.sin(yaw),dz=-Math.cos(yaw);
  const eye=camera.position,eyeY=camera.parent.position.y+eye.y;
  const angle=-camera.rotation.x;
  const half=Math.tan(camera.fov*Math.PI/360);
  let amount=0,tilt=0;
  const manual=1-smooth(Math.abs(pitch),.04,.34);
  if(offset>20 && manual>0)for(const {group,cell} of t.allSlots()){
    const x=pos.x-group.position.x,z=pos.z-group.position.z;
    if(Math.abs(z+2.58)>5.68 || Math.abs(Math.abs(x)-26.7)>4.8)continue;
    const mark=cell.terrain.landmarks.find(o=>o.kind==='ridgeStone' && Math.sign(x)===o.sign);
    if(!mark)continue;
    const u=mark.x-x,v=mark.z-z;
    const ahead=u*dx+v*dz,cross=Math.abs(u*dz-v*dx);
    const distance=Math.hypot(u,v);
    const near=(1-smooth(distance,2.34,4.35))*smooth(ahead/distance,.41,.94)*
      (1-smooth(cross,.6,1.97));
    if(!(near>0))continue;
    const height=group.position.y+mark.y+mark.height-pos.y;
    const size=third ? Math.max(smooth(angle,.31,.92),smooth(height,1.12,2.36)) : smooth(height,.87,1.92);
    const weight=near*size;
    if(weight<=amount)continue;
    amount=weight;
    const trace=mark.spine??[{x:mark.x,z:mark.z,y:mark.y+mark.height}];
    let high=-Infinity;
    for(const q of trace){
      const forward=(q.x-x-eye.x)*dx+(q.z-z-eye.z)*dz;
      if(forward<.06)continue;
      const lift=group.position.y+q.y-eyeY;
      high=Math.max(high,Math.atan2(lift,forward));
    }
    // Fit the crest below the top controls. The side of a face can fill
    // the whole field in first person even when the top is barely visible.
    const desired=angle+high-Math.atan((third?.67:.56)*half);
    tilt=third ? Math.max(.165*smooth(angle,.43,1),clamp(desired,0,.29)) :
      clamp(desired+.066,0,.19);
  }
  const portrait=1-smooth(camera.aspect,.56,1.38);
  let wide=amount*(third?.105+.12*portrait:.145+.124*portrait);
  let lift=tilt*amount;
  // A high arm can clear the stone while leaving only the ground at
  // the player's feet in view. Aim along the route from that safe eye.
  // Account for manual pitch separately so a swipe remains in control.
  if((arch || sign || wire) && manual>0){
    const x=pos.x-origin.x,z=pos.z-origin.z;
    let near=sign ? 1-smooth(Math.hypot(x-sign.x,z-sign.z),1.62,3.32) : 0;
    if(wire)near=Math.max(near,wire);
    if(arch)for(const foot of arch.feet)
      near=Math.max(near,1-smooth(Math.hypot(x-foot.x,z-foot.z),3.7,6.45));
    const weight=near*smooth(angle+pitch,.52,1.14);
    const overhead=smooth(angle+pitch,1.12,1.42);
    const radius=Math.hypot(eye.x,eye.z,eyeY-pos.y-1.02);
    const close=wire ? 0 : near*(1-smooth(radius,1.65,3.35));
    wide=Math.max(wide,weight*(.155+.045*portrait+.046*overhead),close*.23);
    // At the wire, look past the ties from a low shoulder. Widen
    // during the high part of the orbit to keep the route in view.
    if(wire){
      wide=Math.max(wide,weight*(.235+.035*portrait+.058*overhead));
      lift=Math.max(lift,wire*.124*smooth(angle+pitch,.17,.53));
    }
    lift=Math.max(lift,weight*(.44+.09*overhead),close*.25);
  }
  // Keep space for the silhouette as the eye rolls past the sign's end.
  const reach=third ? Math.abs(t.postSlide||0) : 0;
  if(reach)wide=Math.max(wide,(.47-.09*portrait)*smooth(reach,0,1.37));
  if(!wide && !lift && !t.ridgeLens)return zoom;
  // The third-person eye can start above a sign or fence. There is no
  // previous arm to ease from when switching back from first person.
  if(t.ridgeLens?.third!==third){
    const initial=angle+pitch>1 && (wire || sign && Math.hypot(pos.x-origin.x-sign.x,pos.z-origin.z-sign.z)<1.65);
    t.ridgeLens={wide:initial?wide:0,tilt:initial?lift:0,third};
  }
  const lens=t.ridgeLens;
  const approach=(a,b,rate)=>a+clamp((b-a)*(1-Math.exp(-dt*10)),-rate,rate);
  // On a low frame rate a backwards sprint can raise the arm nearly
  // .1 radian in one frame. Let the view follow that lift. Ease back
  // out at the usual rate, even when moving away from the wire.
  const rising=wire && lift>lens.tilt ? clamp((dt-1/40)*30,0,1)*wire : 0;
  lens.wide=approach(lens.wide,wide,.033+.013*rising);
  lens.tilt=approach(lens.tilt,lift,.04+.024*rising);
  if(!wide && !lift && lens.wide<.0005 && lens.tilt<.0005){t.ridgeLens=null;return zoom;}
  let finalZoom=Math.min(zoom,1-lens.wide*manual);
  let rise=lens.tilt*manual;
  if(wire)rise=Math.max(rise,manual*smooth(wire,.3,.85)*(angle+pitch-.99));
  let bearing=yaw;
  if(wire && t.wireSlide){
    const {x,z}=t.wireSlide;
    // Aim slightly along the path from the displaced shoulder. Keep the
    // player's heading, level horizon and the separate first-person rig.
    const distance=-eye.x*dx-eye.z*dz;
    bearing+=manual*Math.atan2(x,5.2+distance);
    camera.rotation.y=bearing;
    rise+=manual*(Math.max(0,z)*.22+.135*smooth(Math.abs(x),.62,1.77));
  }
  if(third){
    // The eye can briefly cross the vertical through the feet as a
    // sideways camera withdraws. Keep the signed distance for atan2.
    const run=eye.x*Math.sin(bearing)+eye.z*Math.cos(bearing)-.27;
    const forward=wire && t.wireSlide ? run : Math.max(.005,run);
    const feet=Math.atan2(eyeY-pos.y+.14,forward);
    // The landscape camera has a narrower vertical field. When running
    // away, keep space for the boots until the raised arm comes down.
    if(wire && feet>1.01 && angle+pitch>1.01){
      const fit=.82*half/Math.tan(Math.min(1,feet-1.01));
      finalZoom-=manual*Math.max(0,finalZoom-fit);
    }
    rise=Math.min(rise,Math.max(0,angle+Math.atan(.82*half/finalZoom)-feet));
  }
  camera.rotation.x+=rise;
  if(reach && manual){
    const run=-eye.x*dx-eye.z*dz;
    const center=Math.atan2(eyeY-pos.y-.66,run);
    const desired=clamp(center-Math.atan(.57*half/finalZoom),.3,1.41);
    camera.rotation.x-=(camera.rotation.x+desired)*smooth(reach,0,1.28)*manual;
  }
  return finalZoom;
}

// Shift the projection sideways instead of rolling the horizon or
// steering the player. The reference plane passes through the shoulders.
export function ridgeFilm(t,camera,pos,yaw){
  let lateral=(t?.postSlide||0)*Math.cos(yaw)+(t?.wireSlide?.x||0);
  if(!lateral)return 0;
  const eye=camera.position,pitch=camera.rotation.x;
  const frame=t.wireSlide ? camera.rotation.y : yaw;
  const run=eye.x*Math.sin(frame)+eye.z*Math.cos(frame);
  const height=camera.parent.position.y+eye.y-pos.y-.83;
  const depth=run*Math.cos(pitch)-height*Math.sin(pitch);
  if(t.wireSlide){
    const side=eye.x*Math.cos(yaw)-eye.z*Math.sin(yaw);
    const shift=eye.x*Math.cos(frame)-eye.z*Math.sin(frame);
    lateral+=shift-side+(side-lateral)*(1-smooth(camera.aspect,.55,1))*smooth(t.wireSlide.length(),0,.65);
  }
  return -lateral*camera.getFilmWidth()/Math.max(2,depth);
}
