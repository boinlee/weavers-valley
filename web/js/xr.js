// WebXR: left stick walks, right stick left/right snap-turns, right stick forward aims a teleport arc
// (release to go), trigger interacts. Smooth walking darkens the edge of view to reduce sickness.
import * as THREE from 'three';
import { BODY } from './physics.js';

export class XR {
  constructor(app) {
    this.app = app; const { renderer, rig, scene } = app;
    this.snapReady = true; this.aim = false; this.trig = false;
    this.hands = [0, 1].map(i => {
      const c = renderer.xr.getController(i); rig.add(c);
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(.022, .1, 4, 10).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#c8374a' })); c.add(m);
      c.addEventListener('connected', e => { c.userData.src = e.data; }); c.addEventListener('disconnected', () => { c.userData.src = null; }); return c;
    });
    this.arc = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 40), 3)), new THREE.LineBasicMaterial({ color: '#ffe0a0' }));
    this.arc.frustumCulled = false; this.arc.visible = false; scene.add(this.arc);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(.22, .3, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe0a0', side: THREE.DoubleSide, depthTest: false, transparent: true })); this.ring.visible = false; scene.add(this.ring);
    this.vig = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { k: { value: 0 } }, vertexShader: 'varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 v;uniform float k;void main(){gl_FragColor=vec4(.05,.03,.02,k*smoothstep(.42,.8,length(v)));}' }));
    this.vig.position.z = -.6; this.vig.renderOrder = 999; this.vig.visible = false; app.camera.add(this.vig);
  }
  async supported() { try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); } catch { return false; } }
  async enter() {
    const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    this.app.renderer.xr.setReferenceSpaceType('local-floor'); await this.app.renderer.xr.setSession(s);
    this.app.onXR(true); s.addEventListener('end', () => { this.vig.visible = this.arc.visible = this.ring.visible = false; this.app.onXR(false); });
  }
  head(out) { return this.app.camera.getWorldPosition(out); }
  update(dt) {
    const { rig, walker, camera } = this.app, col = walker.col; let mx = 0, my = 0, tx = 0, ty = 0, trig = false, aimer = this.hands[1];
    for (const h of this.hands) { const src = h.userData.src, gp = src?.gamepad; if (!gp) continue; const a = gp.axes, x = a[2] ?? a[0] ?? 0, y = a[3] ?? a[1] ?? 0; if (src.handedness === 'left') { mx = x; my = y; } else { tx = x; ty = y; aimer = h; } trig = trig || gp.buttons[0]?.pressed; }
    const dz = v => Math.abs(v) < .18 ? 0 : v; mx = dz(mx); my = dz(my);
    // the body follows the real head: physical steps are collided too
    const head = this.head(new THREE.Vector3()), off = new THREE.Vector3(head.x - rig.position.x, 0, head.z - rig.position.z);
    const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; if (f.lengthSq() < 1e-6) f.set(0, 0, -1); f.normalize();
    const v = f.clone().multiplyScalar(-my).add(new THREE.Vector3(-f.z, 0, f.x).multiplyScalar(mx)).multiplyScalar(2.0);
    walker.pos.x = head.x; walker.pos.z = head.z; walker.step(dt, v.x, v.z);
    rig.position.set(walker.pos.x - off.x, walker.pos.y, walker.pos.z - off.z);
    const k = this.vig.material.uniforms.k; k.value += ((v.lengthSq() > .01 ? .85 : 0) - k.value) * Math.min(1, dt * 8); this.vig.visible = k.value > .02;
    if (Math.abs(tx) > .7 && Math.abs(tx) > Math.abs(ty) && this.snapReady) { this.snapReady = false; this.turn(-Math.sign(tx) * Math.PI / 6); }
    if (Math.abs(tx) < .3) this.snapReady = true;
    if (ty < -.6 && !this.aim && !walker.free) this.aim = true;
    if (this.aim) { const t = this.arcTo(aimer, col); if (ty > -.25) { this.aim = false; this.arc.visible = this.ring.visible = false; if (t) this.teleport(t); } }
    if (trig && !this.trig) this.app.interact(); this.trig = trig;
  }
  turn(a) { const { rig } = this.app, h = this.head(new THREE.Vector3()); rig.position.sub(h).applyAxisAngle(new THREE.Vector3(0, 1, 0), a).add(h); rig.rotation.y += a; rig.updateMatrixWorld(true); }
  teleport(t) { const { rig, walker } = this.app, h = this.head(new THREE.Vector3()); rig.position.x += t.x - h.x; rig.position.z += t.z - h.z; rig.position.y = t.y; walker.place(t); rig.updateMatrixWorld(true); }
  arcTo(hand, col) {
    const p = hand.getWorldPosition(new THREE.Vector3()), v = new THREE.Vector3(0, 0, -1).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(7.5), a = this.arc.geometry.attributes.position; let hit = null;
    for (let i = 0; i < 40; i++) {
      a.setXYZ(i, p.x, p.y, p.z); if (hit) continue;
      const q = p.clone().addScaledVector(v, .04); v.y -= 9.8 * .04; const h = col.blocked(p, q); if (h) { hit = h; p.copy(h.point); } else p.copy(q);
    }
    a.needsUpdate = true; this.arc.visible = true; let ok = null;
    if (hit && Math.abs(hit.face.normal.y) > .75) { const s = hit.point.clone(), r = s.clone(); col.resolve(r, BODY); const f = col.floor(r.x, r.y + .4, r.z, .8); if (f && f.n.y > .75 && r.distanceTo(s) < .6) { r.y = f.y; ok = r; } }
    this.ring.visible = !!ok; if (ok) this.ring.position.copy(ok).y += .03; this.arc.material.color.set(ok ? '#ffe0a0' : '#c8374a'); return ok;
  }
}
