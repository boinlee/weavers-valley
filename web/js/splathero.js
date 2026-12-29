// A character made of Gaussian splats, moved by bones: hero.json from studio/step5_dress.py. It stands in for a loaded glTF in class Hero.
// Fur, feathers and soft edges look like the place around them, because both are made of the same thing.
import * as THREE from 'three';

const raw = s => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < u.length; i++) u[i] = t.charCodeAt(i); return u; };
const GZ = [31, 139, 8, 0, 0, 0, 0, 0, 2, 255];      // the fixed gzip header that the writer leaves out

export async function splatActor(j) {
  const { SplatMesh, SplatSkinning } = await import('../vendor/spark.js'), buf = await new Response(new Blob([new Uint8Array(GZ), raw(j.data)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = j.count, B = j.bones, F = j.frames; let at = 0; const take = (T, k) => { const a = new T(buf.slice(at, at + k * T.BYTES_PER_ELEMENT)); at += k * T.BYTES_PER_ELEMENT; return a; };
  const pos = take(Uint16Array, n * 3), size = take(Uint8Array, n * 3), rot = take(Uint8Array, n * 3), col = take(Uint8Array, n * 3), al = take(Uint8Array, n), bone = take(Uint8Array, n * 4), wt = take(Uint8Array, n * 3), Q = take(Float32Array, F * B * 4), P = take(Float32Array, F * B * 3);
  const c = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion(), k = new THREE.Color(), d = [0, 1, 2].map(a => (j.hi[a] - j.lo[a]) / 65535);
  const mesh = new SplatMesh({ constructSplats: to => { for (let i = 0; i < n; i++) {
    c.set(j.lo[0] + pos[i] * d[0], j.lo[1] + pos[n + i] * d[1], j.lo[2] + pos[2 * n + i] * d[2]); s.set(Math.exp(size[i] / 16 - 12), Math.exp(size[n + i] / 16 - 12), Math.exp(size[2 * n + i] / 16 - 12));
    const x = (rot[i] - 128) / 127, y = (rot[n + i] - 128) / 127, z = (rot[2 * n + i] - 128) / 127; q.set(x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))).normalize(); k.setRGB(col[i] / 255, col[n + i] / 255, col[2 * n + i] / 255, THREE.LinearSRGBColorSpace); to.pushSplat(c, s, q, al[i] / 255, k);
  } } }); await mesh.initialized;
  const sk = new SplatSkinning({ mesh, numSplats: n, numBones: B }), I = new THREE.Vector4(), W = new THREE.Vector4(), one = new THREE.Quaternion(), zero = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const a = wt[i] / 255, b = wt[n + i] / 255, e = wt[2 * n + i] / 255; sk.setSplatBones(i, I.set(bone[i], bone[n + i], bone[2 * n + i], bone[3 * n + i]), W.set(a, b, e, Math.max(0, 1 - a - b - e))); } sk.skinTexture.needsUpdate = true;
  for (let b = 0; b < B; b++) sk.setRestQuatPos(b, one, zero);      // a bone here is a whole movement: x' = R x + t
  mesh.skinning = sk; mesh.updateGenerator(); const scene = new THREE.Group(); scene.add(mesh);
  // Between two frames every bone goes round the point it really turns about (dual quaternions), so that even a large change of pose does not pull the body apart.
  const half = (i, m) => { const g = (i * B + m) * 4, v = (i * B + m) * 3, [x, y, z, w] = Q.subarray(g, g + 4), a = P[v] / 2, b = P[v + 1] / 2, e = P[v + 2] / 2; return [x, y, z, w, a * w + b * z - e * y, b * w + e * x - a * z, e * w + a * y - b * x, -a * x - b * y - e * z]; };
  const mix = (a, b, u) => { // from frame a to frame b
    for (let m = 0; m < B; m++) {
      const g = half(a, m), h = u ? half(b, m) : g, sg = g[0] * h[0] + g[1] * h[1] + g[2] * h[2] + g[3] * h[3] < 0 ? -u : u, [x, y, z, w, i, j, k, l] = g.map((v, n) => v * (1 - u) + h[n] * sg), L = x * x + y * y + z * z + w * w, f = 2 / L;
      sk.setBoneQuatPos(m, q.set(x, y, z, w).normalize(), c.set(f * (w * i - l * x + y * k - z * j), f * (w * j - l * y + z * i - x * k), f * (w * k - l * z + x * j - y * i)));
    } sk.updateBones();
  };
  // How far is it from the last pose back to the first? The farther, the longer the way back is allowed to take.
  const mid = new Float32Array(B * 3), num = new Float32Array(B); for (let i = 0; i < n; i += 7) { const b = bone[i]; num[b]++; for (let a = 0; a < 3; a++) mid[b * 3 + a] += j.lo[a] + pos[a * n + i] * d[a]; }
  let gap = 0, all = 0; for (let b = 0; b < B; b++) if (num[b]) { const at = f => c.fromArray(mid, b * 3).divideScalar(num[b]).applyQuaternion(q.fromArray(Q, (f * B + b) * 4)).add(s.fromArray(P, (f * B + b) * 3)).clone(); gap += at(F - 1).distanceTo(at(0)) * num[b]; all += num[b]; } gap /= Math.max(1, all) * (j.hi[1] - j.lo[1]);
  // The movement runs forward only, in step with the film; then the body goes softly back to the first pose and it begins again.
  const duration = Math.max(.001, (F - 1) / j.fps), ease = F < 2 ? 0 : Math.min(.55, .14 + 2.4 * gap), player = { time: 0, shown: -1, lag: .016, period: duration + ease, setTime(t) { this.time = t; const T = this.period, x = ((t % T) + T) % T, f = Math.min(F - 1, x * j.fps), a = Math.floor(f); if (x <= duration) mix(a, Math.min(F - 1, a + 1), f - a); else { const u = (x - duration) / ease; mix(F - 1, 0, u * u * (3 - 2 * u)); } }, update(dt) { // every new pose makes the viewer work through all splats of the place again: 30 a second on a quick machine, fewer where frames are slow
    this.time += dt; this.lag += (dt - this.lag) * .1; if (this.time - this.shown > (this.lag > .04 ? this.lag * 3 : .03)) { this.shown = this.time; this.setTime(this.time); }
  } }; player.setTime(0);
  return { splat: true, scene, mesh, player, animations: [{ duration }], size: new THREE.Vector3(j.hi[0] - j.lo[0], j.hi[1] - j.lo[1], j.hi[2] - j.lo[2]), count: n, dispose() { mesh.dispose(); sk.skinTexture.dispose(); sk.boneTexture.dispose(); } };
}
