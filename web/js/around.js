// What lies all around a place: a painted panorama, bent to the distance of every direction (studio/step2_paint.py and step2_around.py).
// The ground under one's feet, walls, hills and the sky are there whichever way one looks, and shift as they should when one walks.
// Posts, grass and whatever else stands out come as splats on top of it. Without those files the picture itself is folded round (folded()).
import * as THREE from 'three';

const raw = s => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < u.length; i++) u[i] = t.charCodeAt(i); return u; };
const picture = async src => { const i = new Image(); i.src = src; await i.decode(); return i; };

// map: a picture 360 degrees wide and 180 high. d: around.json. Axes as in scene.ply: x right, y down, z forward, the film's camera at the origin.
export function shell(map, d = {}) {
  const far = d.far || 400, step = d.depth && matchMedia('(pointer: coarse)').matches ? 2 : 1, w = d.w || 96, h = d.h || 48, C = Math.floor(w / step), R = Math.floor(h / step) + 2, P = new Float32Array((C + 1) * R * 3), U = new Float32Array((C + 1) * R * 2), I = new Uint32Array(C * (R - 1) * 6);
  const T = d.table ? (i, j) => Math.min(far, Math.exp(d.lo + d.table[j * w + i % w] / 65535 * (d.hi - d.lo))) : () => far;
  for (let r = 0, n = 0; r < R; r++) {
    const top = r === 0, low = r === R - 1, j = Math.min(h - 1, Math.max(0, (r - 1) * step)), pit = top ? Math.PI / 2 : low ? -Math.PI / 2 : Math.PI / 2 - (j + .5) / h * Math.PI; let pole = 0; if (top || low) { for (let i = 0; i < C; i++) pole += T(i * step, top ? 0 : h - 1); pole /= C; }
    for (let i = 0; i <= C; i++, n++) { const u = (i * step + .5) / w, yaw = u * 2 * Math.PI - Math.PI, t = pole || T(i * step, j), c = Math.cos(pit); P[n * 3] = Math.sin(yaw) * c * t; P[n * 3 + 1] = -Math.sin(pit) * t; P[n * 3 + 2] = Math.cos(yaw) * c * t; U[n * 2] = u; U[n * 2 + 1] = .5 + pit / Math.PI; }
  }
  for (let r = 0, k = 0; r < R - 1; r++) for (let i = 0; i < C; i++) { const a = r * (C + 1) + i, b = a + C + 1; I[k++] = a; I[k++] = b; I[k++] = a + 1; I[k++] = a + 1; I[k++] = b; I[k++] = b + 1; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(new THREE.BufferAttribute(I, 1));
  map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping; map.anisotropy = 8; const foot = { value: new THREE.Vector4(0, 0, 0, 0) }, size = { value: new THREE.Vector3(1, 1, 0) };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: map }, foot, size }, vertexShader: 'varying vec2 vUv; varying vec3 vAt; void main() { vUv = uv; vec4 p = modelMatrix * vec4(position, 1.); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `uniform sampler2D map; uniform vec4 foot; uniform vec3 size; varying vec2 vUv; varying vec3 vAt;
      void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.);
        #include <colorspace_fragment>
        if (foot.w > 0.) { vec3 d = vAt - foot.xyz; float s = sin(size.z), c = cos(size.z); float r = length(vec3((c * d.x - s * d.z) / size.x, 2. * d.y / (size.x + size.y), (s * d.x + c * d.z) / size.y)); gl_FragColor.rgb *= mix(vec3(1.), vec3(.6, .6, .615), foot.w * smoothstep(2.1, .35, r)); } }` }));
  m.renderOrder = -20; m.frustumCulled = false;
  m.userData = { half: d.half, top: d.top, room: d.table ? room(T, w, h) : null, shade(p, turn, a, b, dark) { foot.value.set(p.x, p.y, p.z, dark); size.value.set(a, b, turn); }, dispose() { g.dispose(); m.material.dispose(); map.dispose(); } }; return m;
}

// How far one may walk: four fifths of the way to the nearest ground, hill or wall in that direction, so that nobody walks into a hill and sees its empty inside.
// Cells of 5 degrees, each as near as the nearest of its neighbours. room(T, w, h)(p): p in the shell's own axes -> 1, or how much p has to shrink.
function room(T, w, h) {
  const a = 72, b = 36, N = new Float32Array(a * b).fill(Infinity), M = new Float32Array(a * b).fill(Infinity);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const n = Math.floor(j / h * b) * a + Math.floor(i / w * a); N[n] = Math.min(N[n], T(i, j)); }
  for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) for (let v = Math.max(0, y - 1); v <= Math.min(b - 1, y + 1); v++) for (let u = x - 1; u <= x + 1; u++) M[y * a + x] = Math.min(M[y * a + x], N[v * a + (u + a) % a]);
  return p => {
    const r = p.length(); if (r < 1e-6) return 1; const u = (Math.atan2(p.x, p.z) / (2 * Math.PI) + .5) * a - .5 + a, v = Math.min(b - 1, Math.max(0, (.5 + Math.asin(p.y / r) / Math.PI) * b - .5)), i = Math.floor(u), j = Math.min(b - 2, Math.floor(v)), s = u - i, t = v - j;
    const at = (y, x) => M[y * a + x % a], m = (at(j, i) * (1 - s) + at(j, i + 1) * s) * (1 - t) + (at(j + 1, i) * (1 - s) + at(j + 1, i + 1) * s) * t; return Math.min(1, .8 * m / r);
  };
}

// around.json and its picture
export async function opened(d, src, grow = 1) { // grow: how much the place is enlarged; the camera sees 900 m
  const [img, table] = await Promise.all([picture(src), new Response(new Blob([raw(d.depth)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()]); const t = new THREE.Texture(img); t.needsUpdate = true; return shell(t, { ...d, far: 560 / grow, table: new Uint16Array(table) });
}

// The simplest way to close the circle, for a world made before its surroundings were painted: the picture goes on as its own mirror image,
// sky and ground are repeated from the bands at its upper and lower edge, softer the farther away. The same rules as close() in studio/panorama.py.
export async function folded(src, fov, grow = 1) {
  const img = await picture(src), px = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(4, Math.round(w)); c.height = Math.max(4, Math.round(h)); const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height); return { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data }; };
  const k = Math.min(1, 1280 / Math.max(img.width, img.height)), L = [px(img.width * k, img.height * k), px(img.width * k / 6, img.height * k / 6), px(img.width * k / 32, img.height * k / 32)], small = px(48, 90), W = 2048, H = 1024, vf = fov * Math.PI / 180, f = .5 / Math.tan(vf / 2), asp = img.width / img.height, half = Math.atan(asp / 2 / f) * .995;
  const strip = up => { const at = (r, c, i) => small.d[((up ? r : 89 - r) * 48 + c) * 4 + i], ref = []; for (let c = 0; c < 48; c++) for (let i = 0; i < 3; i++) ref.push((at(0, c, i) + at(1, c, i) + at(2, c, i) + at(3, c, i)) / 4); let r = 0; for (; r < 45; r++) { const e = []; for (let c = 0; c < 48; c++) e.push(Math.max(...[0, 1, 2].map(i => Math.abs(at(r, c, i) - ref[c * 3 + i])))); e.sort((a, b) => a - b); if (e[38] > 26) break; } return Math.min(.36, Math.max(.05, r * .01)); }, up = strip(true), down = strip(false);
  const n = Math.max(2, 2 * Math.round(Math.PI / (2 * half * 1.35))), wide = (2 * Math.PI - 2 * half) / (n - 1), o = new Uint8ClampedArray(W * H * 4), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, c = [0, 0, 0];
  const pick = (g, x, y, w) => { if (w <= 0) return; x = Math.min(g.w - 1.001, Math.max(0, x * g.w - .5)); y = Math.min(g.h - 1.001, Math.max(0, y * g.h - .5)); const a = x | 0, b = y | 0, u = x - a, v = y - b, q = (b * g.w + a) * 4, r = q + g.w * 4; for (let i = 0; i < 3; i++) c[i] += w * ((g.d[q + i] * (1 - u) + g.d[q + 4 + i] * u) * (1 - v) + (g.d[r + i] * (1 - u) + g.d[r + 4 + i] * u) * v); };
  for (let i = 0; i < W; i++) {
    let y = ((i + .5) / W * 2 * Math.PI - Math.PI - half) % (2 * Math.PI); if (y < 0) y += 2 * Math.PI; let a; if (y >= (n - 1) * wide) a = y - 2 * Math.PI + half; else { const s = Math.min(n - 2, Math.floor(y / wide)); let t = y / wide - s; if (s % 2 === 0) t = 1 - t; a = (2 * t - 1) * half; }
    const ca = Math.cos(a), top = Math.atan(.5 / f * ca) * .99, X = Math.tan(a) * f / asp + .5;
    for (let j = 0; j < H; j++) { const p = Math.PI / 2 - (j + .5) / H * Math.PI, over = Math.max(0, Math.abs(p) - top); let q = p; if (over) { const reach = 2 * top * (p > 0 ? up : down), m = over % (2 * reach); q = Math.sign(p) * (top - Math.min(m, 2 * reach - m)); } const Y = .5 - Math.tan(q) / ca * f, m1 = sm(0, .3, over), m2 = sm(.25, .9, over); c[0] = c[1] = c[2] = 0; pick(L[0], X, Y, (1 - m1) * (1 - m2)); pick(L[1], X, Y, m1 * (1 - m2)); pick(L[2], X, Y, m2); const z = (j * W + i) * 4; o[z] = c[0]; o[z + 1] = c[1]; o[z + 2] = c[2]; o[z + 3] = 255; }
  }
  const e = document.createElement('canvas'); e.width = W; e.height = H; e.getContext('2d').putImageData(new ImageData(o, W, H), 0, 0); return shell(new THREE.CanvasTexture(e), { half, top: vf / 2, far: 300 / grow });
}
