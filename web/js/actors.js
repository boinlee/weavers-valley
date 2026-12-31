// Moving things: the flock of sheep, plus a slot for any animated GLB (for example ActionMeshV2's animated.glb).
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { gltf, loadPacked, b2t } from './world.js';

export class Actors {
  constructor(scene, col, L) { this.scene = scene; this.col = col; this.L = L; this.mixers = []; this.sheep = []; this.splats = []; }

  async load() {
    const g = await loadPacked('assets/actors/sheep.json');
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const spots = [[-6.5, 15], [-8, 21], [-5, 26], [8, 17], [15, 49], [-1, 60]];
    spots.forEach(([x, y], i) => {
      const o = clone(g.scene); o.traverse(m => { if (m.isMesh) { m.material = mat; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
      const s = i % 3 === 2 ? .72 : 1; o.scale.setScalar(s); this.scene.add(o);
      const mixer = new THREE.AnimationMixer(o), act = Object.fromEntries(g.animations.map(a => [a.name, mixer.clipAction(a)]));
      const a = { o, mixer, act, cur: null, home: b2t(x, y), goal: null, wait: 1 + i * 1.3, yaw: i * 1.1 };
      o.position.copy(a.home); this.snap(a); this.play(a, 'Graze'); mixer.update(i * .8); this.sheep.push(a);
    });
    try {
      const list = await fetch('assets/actors/actors.json').then(r => r.ok ? r.json() : []);
      for (const it of list) await this.addAnimated('assets/actors/' + it.file, b2t(...it.position), it);
    } catch (e) { console.warn('actors.json', e); }
  }

  floorY(p, up = 3) { const f = this.col.floor(p.x, p.y + up, p.z, 40); return f ? f.y : null; }
  snap(a) { const y = this.floorY(a.o.position); if (y !== null) a.o.position.y = y - .02; }
  play(a, name) { if (a.cur === name) return; const n = a.act[name]; n.reset().fadeIn(.35).play(); if (a.cur) a.act[a.cur].fadeOut(.35); a.cur = name; n.timeScale = name === 'Walk' ? 1 : .8; }

  update(dt, player) {
    for (const a of this.sheep) {
      a.mixer.update(dt);
      const p = a.o.position, dx = p.x - player.x, dz = p.z - player.z, near = Math.hypot(dx, dz) < 1.7 && Math.abs(p.y - player.y) < 2;
      if (near && !a.goal) { a.goal = p.clone().add(new THREE.Vector3(dx, 0, dz).normalize().multiplyScalar(2.2)); a.wait = 2; }
      if (!a.goal && (a.wait -= dt) < 0) { const r = Math.random; a.goal = a.home.clone().add(new THREE.Vector3((r() - .5) * 5, 0, (r() - .5) * 5)); a.wait = 5 + r() * 9; this.play(a, 'Look'); }
      if (a.goal) {
        const gx = a.goal.x - p.x, gz = a.goal.z - p.z, d = Math.hypot(gx, gz);
        if (d < .15) { a.goal = null; this.play(a, Math.random() < .7 ? 'Graze' : 'Look'); continue; }
        const want = Math.atan2(-gx, -gz); let k = want - a.yaw; k = Math.atan2(Math.sin(k), Math.cos(k)); a.yaw += Math.sign(k) * Math.min(Math.abs(k), 2.2 * dt);
        if (Math.abs(k) < .6) {
          const nx = p.clone(); nx.x -= Math.sin(a.yaw) * .62 * dt; nx.z -= Math.cos(a.yaw) * .62 * dt;
          const before = nx.clone(); this.col.resolve(nx, { radius: .42, height: 1.2, step: .3 });
          if (before.distanceTo(nx) > 1e-3) a.goal = null; else p.copy(nx);
          this.snap(a);
        }
        this.play(a, 'Walk');
      }
      a.o.rotation.y = a.yaw;
    }
    for (const m of this.mixers) m.update(dt);
  }

  // Any GLB: scaled to `height` metres (measured in its first animated pose), feet on the floor, first clip looped.
  async addAnimated(url, at, { height = 1.2, yaw = 0, clip = 0 } = {}) {
    const g = await gltf.loadAsync(url), o = g.scene, holder = new THREE.Group();
    let mixer = null;
    if (g.animations.length) { mixer = new THREE.AnimationMixer(o); mixer.clipAction(g.animations[Math.min(clip, g.animations.length - 1)]).play(); mixer.update(0); }
    o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o, true), size = b.getSize(new THREE.Vector3());
    if (!isFinite(size.y) || size.y <= 0) throw new Error('empty model');
    const s = height / size.y, c = b.getCenter(new THREE.Vector3());
    o.position.sub(new THREE.Vector3(c.x, b.min.y, c.z)); holder.add(o); holder.scale.setScalar(s); holder.rotation.y = yaw; holder.position.copy(at);
    const y = this.floorY(at); if (y !== null) holder.position.y = y;
    o.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; } });
    this.scene.add(holder); if (mixer) this.mixers.push(mixer);
    return { holder, clips: g.animations.length, scale: s };
  }

  // Gaussian splat PLY. Several files (frame_000.ply, ...) become a looping sequence, as ActionMeshV2 writes them.
  // The splats on the screen lag a little behind the scene, because they are put in order elsewhere first. After a place has been left, what is still drawn of it is left out.
  onlyPresent(spark) {
    const draw = spark.onBeforeRender, here = o => { while (o.parent) o = o.parent; return o === this.scene; };
    spark.onBeforeRender = (...a) => { draw.apply(spark, a); if (spark.display?.mapping?.some(m => !here(m.node))) spark.geometry.instanceCount = 0; };
  }
  // A whole-photo scene (NUI/SHARP: OpenCV axes, everything in front of the camera at the origin) is recognised and
  // stood upright at real scale, with the photo's viewpoint at `eye`; a single object is scaled to `height`.
  // `around`: the shell that goes on in every direction (around.js), `ring`: the splats that stand out of it. `baked`: a packed example (tools/pack_example.py) that already has the ring in it and knows how far one may walk.
  async addSplats(files, at, renderer, { height = 1.6, fps = 12, yaw = 0, eye = null, grow = 1, around = null, ring = null, baked = null } = {}) {
    const { SplatMesh, SparkRenderer, SplatEdit, SplatEditSdf } = await import('../vendor/spark.js');
    // minSortIntervalMs: a moving character asks for a new order all the time; 20 a second is plenty
    if (!this.spark) { this.spark = new SparkRenderer({ renderer, minSortIntervalMs: 50 }); this.scene.add(this.spark); this.onlyPresent(this.spark); }
    const holder = new THREE.Group(), inner = new THREE.Group(), frames = [], more = [];
    holder.add(inner);
    for (const f of files) { const m = new SplatMesh({ fileBytes: new Uint8Array(await f.arrayBuffer()), fileName: f.name }); await m.initialized; m.visible = !frames.length; inner.add(m); frames.push(m); }
    const pts = []; let ahead = 0; const n = frames[0].packedSplats?.numSplats ?? frames[0].numSplats, every = Math.max(1, Math.floor(n / 20000));
    if (!baked) frames[0].forEachSplat((i, c) => { if (i % every === 0) { pts.push([c.x, c.y, c.z]); if (c.z > 0) ahead++; } });
    if (!n || (!baked && !pts.length)) throw new Error('empty splat file');
    const pct = (k, q) => { const v = pts.map(p => p[k]).sort((a, b) => a - b); return v[Math.floor((v.length - 1) * q)]; };
    const scenePly = !!baked || files.length === 1 && ahead > pts.length * .995 && pct(2, .5) > .3;
    holder.rotation.y = yaw;
    if (scenePly && eye) { inner.rotation.x = Math.PI; holder.position.copy(eye); holder.scale.setScalar(grow); if (around) { inner.add(around); if (!baked) trim(frames[0], around.userData); } if (ring) { const m = new SplatMesh({ fileBytes: new Uint8Array(await ring.arrayBuffer()), fileName: ring.name }); await m.initialized; inner.add(m); more.push(m); } }
    else {
      const lo = [0, 1, 2].map(k => pct(k, .005)), hi = [0, 1, 2].map(k => pct(k, .995));
      inner.position.set(-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2); holder.scale.setScalar(height / Math.max(hi[1] - lo[1], .01));
      holder.position.copy(at); const y = this.floorY(at); if (y !== null) holder.position.y = y;
    }
    const entry = { frames, fps }; this.scene.add(holder); this.splats.push(entry);
    let disposed = false, edits;
    const addRing = async file => {
      if (disposed) return;
      const m = new SplatMesh({fileBytes: new Uint8Array(await file.arrayBuffer()), fileName: file.name});
      try { await m.initialized; } catch (e) { m.dispose(); throw e; }
      if (disposed) { m.dispose(); return; }
      if (edits) m.edits = edits;
      inner.add(m);
      more.push(m);
    };
    const dispose = () => { disposed = true; this.scene.remove(holder); this.splats = this.splats.filter(s => s !== entry); [...frames, ...more].forEach(m => m.dispose?.()); around?.userData.dispose(); };
    // The shadow under a character: the ground of the place itself gets darker there, whatever its height and slope. Two soft rings, one inside the other.
    const spot = () => {
      const rings = [[1.95, 1.2, .7], [1.15, .85, .55]].map(([k, soft, v]) => { const d = new SplatEditSdf({ type: 'ellipsoid' }); return { k, soft, v, d, e: new SplatEdit({ sdfs: [d] }) }; }); edits = rings.map(x => x.e); for (const m of [...frames, ...more]) m.edits = edits;
      return (p, turn, a, b, dark) => { around?.userData.shade(p, turn, a, b, dark); for (const { k, soft, v, d, e } of rings) { const x = a * k, z = b * k, y = (x + z) / 2; d.position.copy(p).addScalar(1e-4); d.rotation.y = turn; d.scale.set(x, y, z); d.color.setRGB(...[v, v, v * 1.03].map(c => 1 - (1 - c) * dark)); e.softEdge = soft * (x * x + y * y + z * z) / y; } };
    };
    const at_ = new THREE.Vector3(), room = scenePly && eye && around?.userData.room, wall = room ? (x, y, z) => room(around.worldToLocal(at_.set(x, y, z).add(holder.position))) : null;      // a step away from where the film was taken -> how much of it is free
    return { holder, dispose, addRing, spot, wall, frames: frames.length, count: n, scene: scenePly && !!eye, depth: baked?.depth ?? pct(2, .5) * grow, near: baked?.near ?? pct(2, .15) * grow };
  }
  tickSplats(t) { for (const s of this.splats) if (s.frames.length > 1) { const k = Math.floor(t * s.fps) % s.frames.length; s.frames.forEach((m, i) => { m.visible = i === k; }); } }
}

// Outside the film's frame the splats of a place are smeared leftovers: the shell around it takes over there.
function trim(m, { half, top }) {
  const P = m.packedSplats, x = Math.tan(half || 9) || 1e9, y = Math.tan((top || 0) * .995) || 1e9, hide = []; if (!half) return; P.forEachSplat((i, p) => { if (Math.abs(p.x) > x * p.z || Math.abs(p.y) > y * p.z) hide.push(i); });
  for (const i of hide) { const g = P.getSplat(i); P.setSplat(i, g.center, g.scales, g.quaternion, 0, g.color); } P.needsUpdate = true; m.updateVersion?.();
}
