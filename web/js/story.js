// The small quest: gather five threads, open the tower, weave the tapestry at the loom.
import * as THREE from 'three';
import { b2t } from './world.js';

export const THREADS = [['꼭두서니 빨강', '#c8374a'], ['치자 노랑', '#e39b2d'], ['쪽빛', '#2f7f8c'], ['포도 보라', '#5b4a8a'], ['양털 흰빛', '#efe4cb']];

export class Story {
  constructor(scene, L, ui, sfx) {
    this.scene = scene; this.L = L; this.ui = ui; this.sfx = sfx; this.got = new Set(); this.woven = 0; this.weaving = false; this.done = false;
    const P = L.P, at = [b2t(3.0, (L.y_plaza0 + L.y_plaza1) / 2 + 2.6, 0), b2t(-.75, 1.5, 0), b2t(P[2][0] - .9, P[2][1], P[2][2]), b2t(L.sx_c - 3.4, L.sy1 + 2.4, L.z_top), b2t(L.cx + 1.35, L.y_d - .95, L.bal)];
    this.spools = at.map((p, i) => this.spool(p, THREADS[i][1], i));
    this.loomAt = b2t(L.loom[0], L.loom[1] - .1, L.bal + 1.2);
    this.tapestry();
  }
  spool(p, color, i) {
    const g = new THREE.Group(), wood = new THREE.MeshLambertMaterial({ color: '#8a6238' }), yarn = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: .35 });
    const add = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.castShadow = true; g.add(o); };
    add(new THREE.CylinderGeometry(.13, .13, .035, 14), wood, -.17); add(new THREE.CylinderGeometry(.13, .13, .035, 14), wood, .17);
    for (let k = 0; k < 7; k++) add(new THREE.TorusGeometry(.085, .026, 6, 16).rotateX(Math.PI / 2), yarn, -.13 + k * .043);
    add(new THREE.CylinderGeometry(.07, .07, .3, 10), yarn, 0);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.05, .16, 3.4, 12, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .13, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    beam.position.y = 1; g.add(beam);
    g.position.copy(p); g.position.y += 1.05; g.userData = { i, base: g.position.y }; this.scene.add(g); return g;
  }
  tapestry() {
    const W = this.W = 80, H = this.H = 60, cv = this.cv = document.createElement('canvas'); cv.width = W * 4; cv.height = H * 4;
    this.tex = new THREE.CanvasTexture(cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.magFilter = THREE.NearestFilter;
    const m = this.cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 1.07), new THREE.MeshLambertMaterial({ map: this.tex, side: THREE.DoubleSide, transparent: true, alphaTest: .5 }));
    // the warp runs from (y=-.33,z=1.0) to (y=.33,z=1.86) in loom space (Blender axes)
    const [lx, ly] = this.L.loom, n = new THREE.Vector3(0, .66, .86).normalize();
    m.position.copy(b2t(lx, ly - .012, this.L.bal + 1.44)); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); this.scene.add(m); this.draw(0);
  }
  pixel(x, y) { // the picture: valley, river, bridge, tower
    const C = THREADS.map(t => t[1]), u = x / this.W, v = 1 - y / this.H, wave = Math.sin(u * 9) * .025;
    if (x < 3 || x > this.W - 4 || y < 3 || y > this.H - 4) return C[(x + y) >> 1 & 1 ? 0 : 1];
    if (Math.abs(u - .72) < .05 && v > .42 && v < .76) return (x + y) % 5 === 0 ? C[1] : C[4];
    if (v >= .76 && v < .92 && Math.abs(u - .72) < (.92 - v) * .5) return C[2];
    if (Math.hypot((u - .25) * 1.33, v - .78) < .09) return C[1];
    if (v < .2 + wave) return (y % 3 === 0 && (x + y * 2) % 9 < 5) ? C[4] : C[2];
    const arch = Math.hypot((u - .38) * 1.33, v - .16); if (arch < .2 && arch > .14 && v > .16) return C[4];
    if (v < .36 + wave * 2 + .06 * Math.sin(u * 5 + 1)) return (x * 3 + y) % 7 < 2 ? C[1] : C[3];
    if (v < .46 + .1 * Math.abs(Math.sin(u * 6.3))) return (x + y) % 2 ? C[3] : C[2];
    return (x + y) % 2 ? C[0] : ((y >> 2) % 2 ? C[1] : C[0]);
  }
  draw(k) {
    const x = this.cv.getContext('2d'), rows = Math.floor(this.H * k);
    if (!k) x.clearRect(0, 0, this.cv.width, this.cv.height);
    for (let r = this.drawn || 0; r < rows; r++) { const y = this.H - 1 - r; for (let c = 0; c < this.W; c++) { x.fillStyle = this.pixel(c, y); x.fillRect(c * 4, y * 4, 4, 4); x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(c * 4 + ((c + y) % 2 ? 3 : 0), y * 4, 1, 4); x.fillRect(c * 4, y * 4 + 3, 4, 1); } }
    this.drawn = rows; this.tex.needsUpdate = true;
  }
  collect(i, quiet) {
    if (this.got.has(i)) return; this.got.add(i); this.spools[i].visible = false; this.ui.thread(i);
    if (!quiet) { this.sfx.chime(i); this.ui.toast(`${THREADS[i][0]} 실을 얻었어요 (${this.got.size}/5)`); this.save(); }
    this.goal();
  }
  goal() {
    const L = this.L, n = this.got.size;
    this.ui.goal(this.done ? '태피스트리 완성. 마음껏 둘러보세요.' : n === 5 ? '탑 꼭대기 방의 베틀에서 실을 짜세요.' : ['마을 광장에서 첫 번째 실을 찾아보세요.', '돌다리 위에 실이 있어요.', '숲길이 꺾이는 곳에 실이 있어요.', '계단 위, 탑 앞마당에 실이 있어요.', '탑 문을 열고 발코니까지 올라가 보세요.'][[0, 1, 2, 3, 4].find(i => !this.got.has(i))]);
  }
  save() { try { localStorage.setItem('valley-threads', JSON.stringify([...this.got, ...(this.done ? ['w'] : [])])); } catch { } }
  restore() { try { const a = JSON.parse(localStorage.getItem('valley-threads') || '[]'); a.forEach(i => { if (typeof i === 'number' && i < 5) this.collect(i, true); }); if (a.includes('w')) { this.done = true; this.draw(1); } } catch { } this.goal(); }
  weave() { if (this.got.size < 5) { this.ui.toast(`실이 아직 ${5 - this.got.size}가지 모자라요.`); return; } if (!this.done && !this.weaving) { this.weaving = true; this.ui.toast('베틀이 움직이기 시작했어요.'); } }
  update(dt, t, feet) {
    for (const s of this.spools) if (s.visible) { s.rotation.y = t * 1.3; s.position.y = s.userData.base + Math.sin(t * 2 + s.userData.i) * .06; if (Math.hypot(s.position.x - feet.x, s.position.z - feet.z) < 1.05 && Math.abs(s.userData.base - 1.05 - feet.y) < 1.2) this.collect(s.userData.i); }
    if (this.weaving) { const a = Math.floor(this.woven * 14); this.woven = Math.min(1, this.woven + dt / 9); if (Math.floor(this.woven * 14) !== a) this.sfx.clack(); this.draw(this.woven); if (this.woven === 1) { this.weaving = false; this.done = true; this.save(); this.goal(); this.sfx.finale(); this.ui.toast('계곡의 풍경이 천 위에 떠올랐어요. 발코니에서 저녁 마을을 내려다보세요.'); this.onDone?.(); } }
  }
}
