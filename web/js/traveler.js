// An original trail companion. Distances are in model units (one head-to-toe).
// In third person the walker is the body; only the camera moves on its boom.
import * as THREE from 'three';
const V = THREE.Vector3, up = new V(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function travelerHeight(radius, info) {
  const a = info.actor;
  const ground = a?.shade ? -a.track[0][1] - a.shade.at[1] * a.scale : 1.6;
  return clamp(ground, radius * .14, radius * .25);
}

export class Traveler {
  constructor(room, eye, info) {
    this.room = room;
    this.eye = eye;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.layer = new THREE.Scene();
    this.layer.add(this.root);
    const a = info.actor;
    this.height = info.landscape && !new URLSearchParams(location.search).has('source') ? 1.6 : travelerHeight(room.r, info);
    this.shoulder = a?.track[0][0] < -.12 ? -1 : 1;
    this.root.scale.setScalar(this.height * .78);
    this.root.visible = false;
    const gold = '#ffc542', light = '#ffe38b', ink = '#26364a', boot = '#593d32';
    const red = '#f05b3f', pack = '#338883', rim = '#194853';
    const sphere = new THREE.SphereGeometry(1, 22, 16);
    const materials = new Map();
    function part(parent, color, geo, x, y, z, w, h, d) {
      if (!materials.has(color)) {
        const mat = new THREE.ShaderMaterial({
          transparent: true, uniforms: { tint: { value: new THREE.Color(color) } },
          vertexShader: 'varying vec3 n; void main(){ n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
          fragmentShader: `varying vec3 n; uniform vec3 tint;
            void main(){vec3 v = normalize(n); float k = dot(v, normalize(vec3(-.55,.8,.65)));
            vec3 c = tint * (vec3(.48,.51,.61) + .67 * smoothstep(-.5,.95,k));
            c += .11 * pow(1.-abs(v.z),3.) * vec3(1.,.87,.58);
            gl_FragColor=vec4(c,1.);
            #include <colorspace_fragment>
            }`
        });
        materials.set(color, mat);
      }
      const m = new THREE.Mesh(geo, materials.get(color));
      m.position.set(x, y, z);
      m.scale.set(w, h, d);
      m.renderOrder = 120;
      parent.add(m);
      return m;
    }
    const ball = (c, x, y, z, w, h, d, parent = this.body) => part(parent, c, sphere, x, y, z, w, h, d);
    const tube = (c, x, y, z, w, h, d, parent = this.body) =>
      part(parent, c, new THREE.CapsuleGeometry(1, 1.2, 5, 16), x, y, z, w, h/1.6, d);
    // Rounded raincoat, deep hood with two little ears, scarf, field pack and bedroll.
    ball(gold, 0,.414,0, .173,.213,.138);
    ball(ink, 0,.31,0,.144,.08,.123);
    this.hood=ball(gold, 0,.77,0,.234,.225,.217);
    ball(light, 0,.765,-.101,.218,.19,.154);
    ball(ink, 0,.751,-.135,.198,.165,.145);
    ball(red, 0,.576,0,.194,.059,.16);
    this.scarf = tube(red, -.175,.498,.153,.045,.127,.028);
    this.scarf.rotation.z = -.55;
    this.scarf.rotation.x = -.48;
    for (const side of [-1, 1]) {
      ball(gold, side*.144,.949,.008,.058,.085,.056).rotation.z = -side*.58;
      ball('#fff6cc', side*.077,.753,-.266,.019,.032,.012);
      tube(rim, side*.118,.448,.075,.026,.115,.056);
    }
    ball(rim, 0,.432,.151,.145,.133,.078);
    ball(pack, 0,.441,.172,.138,.121,.075);
    ball(rim, 0,.445,.207,.13,.062,.042);
    ball('#52aaa1', 0,.466,.21,.13,.052,.046);
    ball(light, 0,.426,.25,.023,.021,.008);
    tube('#c68248',0,.55,.168,.048,.171,.047).rotation.z = Math.PI/2;
    for (const side of [-1,1]) tube(boot,side*.092,.55,.168,.05,.015,.05).rotation.z = Math.PI/2;
    this.legs = [-1,1].map(side => {
      const arm = new THREE.Group();
      this.body.add(arm);
      arm.position.set(.154*side,.505,0);
      tube(gold, side*.025,-.074,0,.054,.112,.055,arm);
      ball(boot, side*.032,-.176,0,.047,.05,.05,arm);
      const foot = ball(boot, side*.08,.05,-.024,.066,.056,.1,this.root);
      // Each sole can compress at a crease without changing the shared
      // sphere used by the head, hands and other boot.
      foot.geometry=foot.geometry.clone();
      const leg = tube(ink,side*.08,.18,0,.046,.12,.046,this.root);
      const shin = tube(ink,side*.08,.11,0,.044,.10,.044,this.root);
      return {side, arm, foot, leg, shin, rest:sphere.attributes.position, planted: new V(), swing: new V()};
    });
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(.8,.58).rotateX(-Math.PI/2),
      new THREE.ShaderMaterial({ transparent:true, depthWrite:false,
        vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:'varying vec2 v;void main(){float a=1.-smoothstep(.08,.5,length(v-.5));gl_FragColor=vec4(.08,.04,.02,.36*a);}'}));
    shade.renderOrder = 119;
    this.root.add(shade); this.shade=shade;
    for(const leg of this.legs){
      leg.shadow=shade.clone();
      leg.shadow.scale.set(.29,1,.54);
      leg.shadow.visible=false;
      this.root.add(leg.shadow);
    }
    this.reset();
  }

  boom(aspect, yaw) {
    const side = (aspect < 1 ? .30 : .69) * this.shoulder;
    return new V(side, 0, 2.24).applyAxisAngle(up, yaw).multiplyScalar(this.height);
  }

  spawn(aspect, yaw = 0) {
    const offset = this.boom(aspect, yaw).negate();
    const k = this.room.wall?.(offset.x, 0, offset.z) ?? 1;
    return offset.multiplyScalar(k).add(this.room.center);
  }

  draw(renderer, camera) {
    // The reconstructed panorama has no player-sized cutout. Give the body
    // its own depth buffer so uncertain foreground geometry cannot shear it.
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    try { renderer.render(this.layer, camera); } finally { renderer.autoClear = auto; }
  }

  reset() {
    this.last = null;
    this.phase = 0;
    this.breath = 0;
    this.walking=false;this.settle=null;this.crouch=0;
    for (const leg of this.legs){leg.lifting=false;leg.lift=0;leg.lockX=leg.heading=undefined;leg.settled=leg.swung=false;leg.avoidance=0;}
  }

  // Advance by ground distance. At low frame rates a complete touchdown
  // can happen between two rendered samples. Reconstruct it at the phase
  // boundary, then leave that sole fixed until the next toe-off.
  stepFeet(dt,pos,dir,dist,oldYaw,moving,s) {
    const yaw=this.root.rotation.y,legs=this.legs;
    // On a tight turn the hips move even if forward progress is small.
    // Bound the angle per stance by shortening the stride, preserving
    // the actual travelled distance when reconstructing a touchdown.
    const turn=Math.abs(yaw-oldYaw);
    const stride=moving && turn>.0001 ? Math.min(.32*s,dist*1.02/turn) : .32*s;
    const neutral=(l,a=yaw)=>new V(l.side*.081*s,0,0).applyAxisAngle(up,a).add(pos);
    const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
    if(!moving){
      this.walking=false;
      // Finish the airborne step first. Bring the trailing boot in with
      // a second, smaller step, always keeping one foot on the ground.
      if(!this.settle){
        const l=legs.find(l=>l.lifting) || legs.find(l=>!l.settled &&
          (gap(l.planted,neutral(l))>.018*s || Math.abs(angle(l.heading??yaw,yaw))>.14));
        if(!l)return;
        this.settle={l,t:0,from:l.planted.clone(),lift:l.lift,goal:neutral(l)};
      }
      const a=this.settle,l=a.l;
      a.t=Math.min(1,a.t+dt/.116);
      l.planted.lerpVectors(a.from,a.goal,a.t*a.t*(3-2*a.t));
      l.lift=(1-a.t)*a.lift+.032*Math.sin(Math.PI*a.t);
      l.lifting=a.t<1;
      if(!l.lifting){
        // A stone can make the neutral pose unreachable. Accept the safe
        // touchdown until walking resumes instead of marching in place.
        l.lift=0;l.settled=true;this.settle=null;
      }
      return;
    }
    if(!this.walking){
      for(const l of legs)l.settled=false;
      const i=legs.findIndex(l=>l.lifting);
      let next=i>=0?i:Math.floor(this.phase)%2;
      // A quick pivot from a stop can move the far hip by a full step
      // in one displayed frame. Push off with the nearer planted foot.
      if(i<0){
        const reach=legs.map(l=>gap(l.planted,neutral(l)));
        if(reach[1-next]>reach[next]+.006)next=1-next;
      }
      this.phase=next+Math.max(0,Math.min(.5,.91-dist/stride));
      this.startPhase=this.phase;
      legs[next].swing.copy(legs[next].planted);
      this.settle=null;this.walking=true;
    }
    const old=Math.floor(this.phase);
    this.phase+=dist/stride;
    let step=Math.floor(this.phase);
    // On a tight pivot the outside hip sweeps farther than the root.
    // Exchange support early instead of dragging the planted boot.
    const support=legs[1-old%2];
    if(step===old && legs[old%2].lifting && gap(support.planted,neutral(support))>.217*s){
      step=old+1;this.phase=step;
    }
    const air=legs[step%2],down=legs[1-step%2],u=this.phase-step;
    if(step!==old){
      const after=u*stride;
      const heading=yaw-(yaw-oldYaw)*Math.min(1,after/dist);
      down.planted.copy(neutral(down,heading)).addScaledVector(dir,stride*.5-after);
      air.swing.copy(air.planted);this.startPhase=step;
    }
    down.lift=0;down.lifting=false;
    const f=(this.phase-this.startPhase)/(step+1-this.startPhase);
    const target=neutral(air);
    // At a low display rate a whole run stride takes just two frames.
    // Ease less between those samples so one frame does not cover almost
    // all the swing. The stance and its exact touchdown are unaffected.
    const blend=THREE.MathUtils.smoothstep(dist/stride,.18,.5);
    const travel=THREE.MathUtils.lerp(f*f*(3-2*f),f,blend);
    air.planted.lerpVectors(air.swing,target.clone().addScaledVector(dir,(1.5-u)*stride),travel);
    // Only the free foot may change its trajectory during a sudden reversal.
    const reach=gap(air.planted,target);
    if(reach>.209*s)air.planted.lerp(target,1-.209*s/reach);
    air.lift=.089*Math.sin(Math.PI*f);air.lifting=true;
  }

  // Shorten a swing towards its hip if its landing would enter a small
  // rock. Keep the planted contact fixed during a pivot. A broad phase
  // chooses the neighbourhood only; the boot probes the visible triangles.
  placeBoot(l,slot,scale,pos){
    const foot=l.planted;
    l.avoidance=0;
    if(!l.lifting && l.lockX===foot.x && l.lockZ===foot.z)return;
    const g=slot.cell.terrain,origin=slot.group.position;
    const x=foot.x-origin.x,z=foot.z-origin.z;
    const r=.12*scale;
    if(g.collision.nearStones(x,z,r)){
      const hip=new V(l.side*.081*scale,0,0).applyQuaternion(this.root.quaternion).add(pos).sub(origin);
      const point=new V(),result={};
      const clear=t=>{
        point.set(hip.x+(x-hip.x)*t,0,hip.z+(z-hip.z)*t);
        point.y=g.at(point.x,point.z)+(.056+l.lift)*scale;
        return !g.collision.bvh.closestPointToPoint(point,result,0,r);
      };
      if(!clear(1)){
        if(!clear(0))hip.copy(pos).sub(origin);
        let lo=0,hi=1;
        for(let i=0;i<7;i++){
          const mid=(lo+hi)*.5;
          if(clear(mid))lo=mid;else hi=mid;
        }
        foot.x=origin.x+hip.x+(x-hip.x)*lo;
        foot.z=origin.z+hip.z+(z-hip.z)*lo;
        l.avoidance=(1-lo)*Math.hypot(x-hip.x,z-hip.z);
      }
    }
    l.lockX=l.lifting?undefined:foot.x;l.lockZ=foot.z;
  }

  fitSole(l,terrain,scale,ground){
    // A tilted tangent plane fits a single triangle. Across an edge, lift
    // only the rubber that would enter the neighbouring face. The plant,
    // ankle and horizontal vertex coordinates stay fixed in world space.
    const {foot,rest,planted:{x,z},lift}=l;
    const pos=foot.geometry.attributes.position;
    if(lift>.012){
      if(l.compressed){pos.copyArray(rest.array);pos.needsUpdate=true;l.compressed=false;}
      l.soleX=undefined;
      return;
    }
    const yaw=this.root.rotation.y;
    if(l.soleX===x && l.soleZ===z && l.soleYaw===yaw && l.soleLift===lift && l.ground===ground)return;
    l.soleX=x;l.soleZ=z;l.soleYaw=yaw;l.soleLift=lift;l.ground=ground;
    const rotation=this.root.quaternion.clone().multiply(foot.quaternion);
    const localUp=up.clone().applyQuaternion(rotation.clone().invert()).divide(foot.scale).divideScalar(scale);
    const delta=new V();
    let changed=false;
    if(l.compressed)pos.copyArray(rest.array);
    for(let i=0;i<rest.count;i++){
      const y=rest.getY(i);
      if(y>-.45 || y<=-1)continue;
      delta.set(rest.getX(i),y+1,rest.getZ(i)).multiply(foot.scale).multiplyScalar(scale).applyQuaternion(rotation);
      const gap=terrain.heightAt(x+delta.x,z+delta.z,ground)-ground-delta.y-lift*scale;
      if(gap<.00001)continue;
      const rise=Math.min(gap,.012);
      pos.setXYZ(i,rest.getX(i)+localUp.x*rise,y+localUp.y*rise,rest.getZ(i)+localUp.z*rise);
      changed=true;
    }
    if(changed || l.compressed)pos.needsUpdate=true;
    l.compressed=changed;
  }

  update(dt, pos, yaw, camera, visible) {
    const {root, height:h, room} = this;
    root.visible = visible;
    if (!visible) { this.reset(); return; }
    const s = root.scale.x;
    if (!this.last) {
      this.last = pos.clone();
      root.rotation.y = yaw;
      for (const l of this.legs) l.planted.set(l.side*.081*s,0,0).applyAxisAngle(up,yaw).add(pos);
    }
    const delta = pos.clone().sub(this.last);
    this.last.copy(pos);
    delta.y = 0;
    const dist = delta.length(), dir = delta.normalize();
    const moving=dist>s*dt*.048,oldYaw=root.rotation.y;
    if (moving) {
      const target = Math.atan2(-dir.x, -dir.z);
      root.rotation.y += clamp(angle(root.rotation.y, target), -11*dt, 11*dt);
    }
    root.position.copy(pos);
    const terrain=room.trail?.mesh && room.trail;
    if(!terrain) root.position.y = this.eye.y - h + pos.y - room.center.y;
    this.shade.visible=!terrain;
    this.stepFeet(dt,pos,dir,dist,oldYaw,moving,s);
    if(terrain?.active?.terrain?.collision?.ankleStones){
      const slot=terrain.slots.get(terrain.index);
      for(const leg of this.legs)this.placeBoot(leg,slot,s,pos);
    }
    this.breath += dt;
    const wave = Math.sin(this.phase * Math.PI);
    const speed = Math.min(1, dist / (Math.max(dt, .001) * s * 1.4));
    this.body.position.y = .015 * Math.abs(wave) * speed + .004 * Math.sin(this.breath*2.6);
    this.body.rotation.z = .042 * wave * speed;
    this.scarf.rotation.x = -.48 - .4*speed + .1*Math.sin(this.breath*4);
    let crouch=0;
    for (const l of this.legs) {
      const p = l.planted.clone().sub(pos).applyAxisAngle(up, -root.rotation.y).divideScalar(s);
      const lift=l.lift;
      p.y = .051 + lift;
      if(terrain) {
        // Tilt the boot about its planted sole. Offsetting the centre along
        // the normal keeps the same contact point even while turning.
        const {x,z}=l.planted, r=.036*s;
        const normal=new V(terrain.heightAt(x-r,z,pos.y)-terrain.heightAt(x+r,z,pos.y),2*r,
          terrain.heightAt(x,z-r,pos.y)-terrain.heightAt(x,z+r,pos.y)).normalize().applyAxisAngle(up,-root.rotation.y);
        // A stationary centre alone still lets the toe skate on turns.
        // Change heading only during transfer and on the landing frame.
        // Undo the parent yaw after aligning the sole with the ground.
        const facing=root.rotation.y;
        if(l.heading==null || (!l.lifting && l.swung))l.heading=facing;
        if(l.lifting)l.heading+=clamp(angle(l.heading,facing),-24*dt,24*dt);
        l.swung=l.lifting;
        l.foot.quaternion.setFromUnitVectors(up,normal);
        l.foot.rotateY(l.heading-facing);
        const ground=terrain.heightAt(x,z,pos.y);
        p.y=(ground-pos.y)/s;
        this.fitSole(l,terrain,s,ground);
        l.shadow.visible=!terrain.soleLight && lift<.023;
        l.shadow.quaternion.copy(l.foot.quaternion);
        l.shadow.position.copy(p).addScaledVector(normal,.0035);
        p.addScaledVector(normal,l.foot.scale.y);
        p.y+=lift;
      }
      l.foot.position.copy(p);
      if(!terrain)l.foot.position.z -= .021;
      // On a descent the lower foot limits pelvis height. Solve the
      // vertical reach before calculating either knee, so the same pelvis
      // and the same two bone lengths serve both legs.
      const side=p.x-l.side*.08;
      const reach=Math.sqrt(Math.max(0,.318**2-side*side-p.z*p.z));
      crouch=Math.max(crouch,.307+this.body.position.y-p.y-reach);
    }
    this.crouch=Math.min(.104,Math.max(crouch,this.crouch*Math.exp(-dt*14)));
    this.body.position.y-=this.crouch;
    for(const l of this.legs){
      const p=l.foot.position;
      const hip = new V(l.side*.08,.307 + this.body.position.y,0);
      const axis = hip.clone().sub(p);
      const bend = Math.sqrt(Math.max(0, .159 ** 2 - axis.lengthSq()/4));
      axis.normalize();
      const knee = p.clone().lerp(hip, .5).addScaledVector(
        new V(0, 0, -1).addScaledVector(axis, axis.z).normalize(), bend);
      this.segment(l.leg, hip, knee);
      this.segment(l.shin, knee, p);
      l.arm.rotation.x += (wave * speed * l.side * .53 - l.arm.rotation.x) * (1-Math.exp(-dt*18));
    }
    // Camera is offset to leave the original subject visible. Limit the boom
    // using the same directional collision shell as the walking controller.
    const boom = this.boom(camera.aspect, yaw);
    if(terrain) {
      const bob=camera.parent.position.y-pos.y;
      const friend=terrain.companion;
      const portrait=1-THREE.MathUtils.smoothstep(camera.aspect,.52,.92);
      const target=friend?.o.visible?portrait*THREE.MathUtils.smoothstep(friend.size,.85,1.85):0;
      const last=terrain.pairLift||0;
      terrain.pairLift=Math.abs(target-last)<.0001 ? target : last+(target-last)*(1-Math.exp(-dt*4));
      const k=terrain.cameraFraction(pos,boom,camera.position.y+bob,dt,yaw,camera.aspect);
      camera.position.x=boom.x*k; camera.position.z=boom.z*k;
      camera.position.y=THREE.MathUtils.lerp(1.02-bob,camera.position.y+terrain.rise,k);
      // A tall barrier behind the walker can lift the lens almost
      // overhead. Keep looking along the trail, with the body lower
      // in the image. This only reframes the existing collision-safe arm.
      const look=terrain.active?.terrain.panelFrame ?
        THREE.MathUtils.smoothstep(terrain.elevation,.49,1.37) : 0;
      const free=1-THREE.MathUtils.smoothstep(terrain.seatOffset?.length()||0,.04,.67);
      const manual=1-THREE.MathUtils.smoothstep(Math.abs(camera.rotation.x),.08,.48);
      camera.rotation.x-=.145+terrain.tilt-.192*look*manual*free;
      const radius=Math.hypot(k*boom.length(),camera.position.y+bob-1.02);
      // A short arm below the bridge rim puts the traveler's head
      // very close to the lens. Open the lens gradually as it retracts.
      // Keep enough of the lower field for the downhill boot, then spend
      // only the remaining angle looking farther along the player's path.
      const under=terrain.active?.terrain.crossing;
      const wide=under ? 1-THREE.MathUtils.smoothstep(radius,1.52,3.58) : 0;
      const gap=terrain.rockRadius==null?0:1-THREE.MathUtils.smoothstep(radius,.87,3.56);
      this.zoom=1-Math.max(.31*wide,.09*terrain.pairLift,(camera.aspect<1?.55:.61)*gap);
      if(terrain.laneRadius!=null){
        // Interpolate the angle, not the zoom ratio. A step at the
        // narrow end should not widen the field twice as fast.
        const close=clamp((3.62-radius)/2.66,0,1);
        // Right against a diagonal brace there may only be enough
        // room above the hood. Use the spare field to show the path.
        const high=THREE.MathUtils.smoothstep(terrain.elevation,.7,1.47);
        const max=THREE.MathUtils.lerp(camera.aspect<1?97:93,101,high);
        const angle=THREE.MathUtils.lerp(camera.fov,max,close);
        this.zoom=Math.min(this.zoom,Math.tan(camera.fov*Math.PI/360)/Math.tan(angle*Math.PI/360));
        camera.rotation.x+=.28*close*manual*high;
      }
      // A lateral step behind a rock cap can lift the arm just as
      // high. Keep some of the onward path above the traveler's head.
      if(under || terrain.active?.terrain.hoodoos){
        const a=terrain.elevation,c=Math.cos(a),s=Math.sin(a);
        const foot=Math.atan2(1.02*c+.19*s,radius+1.02*s-.19*c);
        const field=Math.atan(.81*Math.tan(camera.fov*Math.PI/360)/this.zoom);
        const spare=Math.max(0,field-foot-(a-terrain.tilt-.145));
        camera.rotation.x+=Math.min(spare,.32*THREE.MathUtils.smoothstep(a,.47,1.16))*manual;
      }
      if(radius<.7)root.visible=false;
      // In portrait, the lateral clearance needed under the swing can
      // exceed the half-width of the view. Aim back toward the traveler
      // in camera space without changing movement or the player's yaw.
      const follow=1-THREE.MathUtils.smoothstep(camera.aspect,.62,1.2);
      if(follow && terrain.seatOffset?.x){
        camera.rotateY(.9*follow*Math.atan2(terrain.seatOffset.x*k,radius));
      }
      return;
    }
    const off = pos.clone().sub(room.center).add(boom);
    const k = room.trail?.onDeck ? 1 : (room.wall?.(off.x,off.y,off.z) ?? 1);
    const cameraOffset = off.multiplyScalar(k).add(room.center).sub(pos);
    camera.position.x = cameraOffset.x;
    camera.position.z = cameraOffset.z;
    camera.rotation.x -= .096;
    if (cameraOffset.length() < 1.3*h) root.visible = false;
  }

  segment(mesh, a, b) {
    mesh.position.lerpVectors(a, b, .5);
    mesh.scale.y = (a.distanceTo(b) + .058) / 3.2;
    mesh.quaternion.setFromUnitVectors(up, a.clone().sub(b).normalize());
  }

  dispose() {
    this.root.removeFromParent();
    const resources = new Set();
    this.root.traverse(o => { if (o.isMesh) { resources.add(o.geometry); resources.add(o.material); } });
    resources.forEach(x => x.dispose());
  }
}
