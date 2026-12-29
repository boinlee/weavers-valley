import * as THREE from 'three';
import { World, b2t, evening, time } from './world.js';
import { Collision, Walker, BODY } from './physics.js';
import { Actors } from './actors.js';
import { Story, THREADS } from './story.js';
import { Sfx } from './audio.js';
import { XR } from './xr.js';
import { Studio, Hero } from './studio.js';
import { Examples } from './examples.js';
import { Check } from './check.js';
import { $, label, rich } from './ui.js';

const canvas = $('view');
const fail = m => { $('fail').hidden = false; $('fail').textContent = m; };
const ui = {
  thread: i => { $('threads').children[i].style.background = THREADS[i][1]; },
  goal: t => { $('goal').textContent = t; },
  toast: t => { const e = $('toast'); rich(e, t); e.classList.add('on'); clearTimeout(ui.t); ui.t = setTimeout(() => e.classList.remove('on'), Math.max(4200, t.length * 95)); },
};
$('threads').innerHTML = THREADS.map(t => `<li title="${t[0]}"></li>`).join('');

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch { fail('이 브라우저에서 3D(WebGL)를 켤 수 없어요.\n다른 브라우저나 기기에서 열어 주세요.'); throw new Error('no webgl'); }
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.xr.enabled = true;

const scene = new THREE.Scene(), rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(70, 1, .06, 900);
rig.add(camera); scene.add(rig);
const col = new Collision(), walker = new Walker(col), sfx = new Sfx(), world = new World(scene);
const S = { playing: false, yaw: 0, pitch: 0, eve: 0, eveTo: 0, bob: 0, foot: 0, door: 0, doorTo: 0, keys: new Set(), stick: null, look: null, v: new THREE.Vector3(), quality: Math.min(devicePixelRatio || 1, 1.75) };
let story, actors, door, L, xr, studio, examples;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const app = { renderer, rig, scene, camera, walker, interact, onXR(on) { S.xr = on; if (on) start(); else { rig.rotation.set(0, 0, 0); camera.position.set(0, L.eye, 0); resize(); } } };

function resize() { if (renderer.xr.isPresenting) return; const w = innerWidth, h = innerHeight; renderer.setPixelRatio(S.quality); renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = S.photo ? (w < h ? 62 : 50) : w < h ? 82 : 70; camera.updateProjectionMatrix(); }   // a photo world starts filling the screen, like the film did
addEventListener('resize', resize);

// ---------------------------------------------------------------- door + interaction
function setupDoor() {
  const vis = world.nodes.Tower_DoorLeaf, pivot = new THREE.Group();
  // the hinge comes from layout.json: packing moves mesh offsets into the node, so vis.position is not the hinge
  pivot.position.copy(b2t(...L.hinge)); vis.parent.add(pivot); vis.position.sub(pivot.position); pivot.add(vis);
  door = col.addMover(world.doorCol, pivot);
}
function moveDoor(dt) {
  if (S.door === S.doorTo) return;
  const d = Math.sign(S.doorTo - S.door), next = THREE.MathUtils.clamp(S.door + d * dt * 1.5, 0, Math.PI * .5), old = S.door;
  door.pivot.rotation.y = next; // Blender +Z rotation = glTF +Y rotation, same sign (checked in glb-check.md)
  if (col.overlaps(walker.pos, door)) { door.pivot.rotation.y = old; return; } // waits instead of pushing the player
  S.door = Math.abs(next - S.doorTo) < 1e-4 ? S.doorTo : next;
}
function target() { // what E would do right now
  if (!L) return null;
  if (S.photo) { const h = S.photo.hero; if (!h || h.pos.distanceTo(camera.getWorldPosition(new THREE.Vector3())) > Math.max(6, h.size * 8) && !h.follow) return null; return { text: h.follow ? '제자리로 보내기' : $('edge').hidden ? '함께 가자고 하기' : '주인공 부르기', run() { h.follow = !h.follow; h.t = 0; sfx.chime(h.follow ? 1 : 0); } }; }
  const eye = camera.getWorldPosition(new THREE.Vector3()), dir = camera.getWorldDirection(new THREE.Vector3());
  const see = (p, r) => { const v = p.clone().sub(eye), d = v.length(); return d < r && (d < 1 || v.normalize().dot(dir) > .55); };
  if (see(b2t(L.cx, L.y_d + .1, L.z0 + 1.1), 3)) return { text: S.doorTo ? '문 닫기' : '문 열기', run() { S.doorTo = S.doorTo ? 0 : Math.PI / 2; sfx.door(); } };
  if (see(story.loomAt, 3) && !story.weaving) return { text: story.done ? '태피스트리 보기' : '베틀 돌리기', run() { story.done ? ui.toast('다섯 가지 실로 짠 계곡의 풍경이에요.') : story.weave(); } };
  return studio.near(eye, see);
}
function interact() { target()?.run(); }

// ---------------------------------------------------------------- input
function start() {
  if (S.playing || !L) return; S.playing = true; $('title').hidden = true; $('hud').hidden = $('tools').hidden = $('place').hidden = false; canvas.focus();
  walker.place(b2t(...L.start)); S.yaw = S.pitch = 0;
}
$('start').onclick = () => { start(); lock(); };
const touch = matchMedia('(pointer: coarse)').matches;
function lock() { if (!touch) try { canvas.requestPointerLock()?.catch?.(() => { }); } catch { } }
const turn = (dx, dy) => { S.yaw -= dx; S.pitch = THREE.MathUtils.clamp(S.pitch - dy, -1.35, 1.35); };
addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) turn(e.movementX * .0022, e.movementY * .0022); });
canvas.addEventListener('pointerdown', e => {
  if (!S.playing) return; canvas.focus();
  if (e.pointerType === 'mouse') { if (document.pointerLockElement === canvas) return interact(); lock(); }
  if (e.pointerType !== 'mouse' && e.clientX < innerWidth * .45 && !S.stick) { S.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; const s = $('stick'); s.hidden = false; s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; }
  else S.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
  try { canvas.setPointerCapture(e.pointerId); } catch { }
});
canvas.addEventListener('pointermove', e => {
  if (S.stick?.id === e.pointerId) { let x = (e.clientX - S.stick.x) / 52, y = (e.clientY - S.stick.y) / 52; const l = Math.max(1, Math.hypot(x, y)); S.stick.dx = x / l; S.stick.dy = y / l; $('stick').firstChild.style.transform = `translate(${S.stick.dx * 40}px,${S.stick.dy * 40}px)`; }
  else if (S.look?.id === e.pointerId && document.pointerLockElement !== canvas) { turn((e.clientX - S.look.x) * .0045, (e.clientY - S.look.y) * .0045); S.look.x = e.clientX; S.look.y = e.clientY; }
});
const up = e => { if (S.stick?.id === e.pointerId) { S.stick = null; $('stick').hidden = true; $('stick').firstChild.style.transform = ''; } if (S.look?.id === e.pointerId) S.look = null; };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
addEventListener('keydown', e => { if ($('studio').open) return; if (e.target.closest?.('button') && (e.code === 'Enter' || e.code === 'Space')) return; if (!S.playing) { if (e.code === 'Enter') start(); return; } if (e.ctrlKey || e.metaKey) return; S.keys.add(e.code); if (e.code === 'KeyE' && !e.repeat) interact(); if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); });
addEventListener('keyup', e => S.keys.delete(e.code)); addEventListener('blur', () => S.keys.clear());
$('prompt').onclick = () => { interact(); canvas.focus(); };
const dusk = () => label('bTime', S.eveTo ? '낮으로' : '저녁으로', S.eveTo ? 'sun' : 'moon');
$('bTime').onclick = () => { S.eveTo = S.eveTo ? 0 : 1; dusk(); canvas.focus(); };
$('bSound').onclick = () => { const on = sfx.toggle(); label('bSound', on ? '소리 끄기' : '소리 켜기', on ? 'sound' : 'mute'); $('bSound').setAttribute('aria-pressed', on); canvas.focus(); };
$('bVR').onclick = () => xr.enter().catch(() => ui.toast('VR을 시작하지 못했어요. 헤드셋 연결을 확인해 주세요.'));
$('bLoad').onclick = () => { ui.toast('GLB(움직이는 모델) 또는 Gaussian PLY를 고르세요. 눈앞에 놓입니다.'); $('file').click(); };
$('file').onchange = e => { place([...e.target.files]); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); const f = [...e.dataTransfer.files]; if (f[0] && studio?.media(f[0]) && !$('studio').open) { studio.open(); studio.choose(f[0]); } else if (S.playing) place(f); });      // a film or photo dropped anywhere starts a new world

// A whole-photo Gaussian scene replaces the village while you are in it: at real scale the houses would hide it.
function enterPhoto(r, hero = null, name = '내 3D 파일', sub = '') {
  leavePhoto(false);
  S.photo = { r, pos: walker.pos.clone(), hidden: scene.children.filter(o => o !== rig && o !== r.holder && o !== actors.spark && o !== hero?.o && o.visible), bg: scene.background, hero, yaw: S.yaw };
  S.photo.hidden.forEach(o => { o.visible = false; }); scene.background = new THREE.Color('#1c1613');
  const reach = Math.min(r.depth * .5, r.near * 1.4);      // a far sky must not let you walk through the things close by and see their empty backs
  walker.free = { center: walker.pos.clone(), r: THREE.MathUtils.clamp(reach, .6, 6), top: THREE.MathUtils.clamp(reach / 2, .4, 3), wall: r.wall };
  $('quest').hidden = $('bTime').hidden = true; $('bBack').hidden = $('where').hidden = false; $('wName').textContent = name; $('wSub').textContent = sub; document.body.classList.add('inside'); resize();
}
function leavePhoto(back = true) {
  const p = S.photo; if (!p) return; S.photo = null; walker.free = null; showFilm(null); document.body.classList.remove('inside');
  p.hidden.forEach(o => { o.visible = true; }); scene.background = p.bg; p.r.dispose(); if (p.hero) { scene.remove(p.hero.o); p.hero.dispose(); } if (p.light) scene.remove(p.light); walker.place(p.pos); S.yaw = p.yaw; smoothY = null;
  $('quest').hidden = $('bTime').hidden = false; $('bBack').hidden = $('where').hidden = $('edge').hidden = true; resize();
  if (back) { ui.toast('마을로 돌아왔어요.'); canvas.focus(); }
}
$('bBack').onclick = () => leavePhoto();

// The film a world was made from, playing in a corner so that one can compare. from/secs: the part that was used. still: it was a photo
function showFilm(f) {
  const e = $('film'), v = e.firstElementChild; $('bFilm').hidden = !f; e.hidden = !f || S.noFilm; v.ontimeupdate = null; v.loop = true; if (f && S.photo) S.photo.film = f; if (S.photo?.hero) keepTime(S.photo.hero);
  if (!f || f.still) { if (v.src) { v.pause(); v.removeAttribute('src'); v.load(); } v.poster = f ? f.src : ''; if (!f) return; }
  else { v.removeAttribute('poster'); v.onloadedmetadata = () => { if (f.from) v.currentTime = f.from; }; v.src = f.src; if (f.secs) v.ontimeupdate = () => { const end = v.currentTime > f.from + f.secs; if (end && !v.loop) v.pause(); else if (end || v.currentTime < f.from - .3) v.currentTime = f.from; }; if (!S.noFilm) v.play().catch(() => { }); }
  e.querySelector('b').textContent = f.still ? '원본 사진' : '원본 영상'; e.querySelector('span').textContent = f.credit || ''; filmButton();
}
function filmButton() { const w = S.photo?.film?.still ? '원본 사진' : '원본 영상'; label('bFilm', w + (S.noFilm ? ' 보기' : ' 숨기기'), S.noFilm ? 'film' : 'min'); $('bFilm').setAttribute('aria-pressed', !S.noFilm); $('cinema').classList.toggle('off', !!S.noFilm); $('wSub').textContent = S.noFilm && S.photo?.film?.credit || S.photo?.sub || ''; }
// The film waits at its end until the character begins again, so both always do the same thing at the same time.
function keepTime(hero) { const f = S.photo?.film, v = $('film').firstElementChild; if (!f || f.still || !hero.mixer.period) return; v.loop = false; hero.again = () => { if (S.photo?.film !== f) return; v.currentTime = f.from || 0; if (!S.noFilm) v.play().catch(() => { }); }; }
$('bFilm').onclick = () => { S.noFilm = !S.noFilm; const e = $('film'), v = e.firstElementChild; e.hidden = S.noFilm; if (v.src) S.noFilm ? v.pause() : v.play().catch(() => { }); filmButton(); canvas.focus(); };

// A world made from a video: the Gaussian place plus its moving character, opened in front of the viewer.
function lightHero(hero) { scene.add(hero.o); S.photo.light = new THREE.HemisphereLight('#fff', '#9a8f80', 2.2); scene.add(S.photo.light); }
function addHero(id, info, actor) { const p = S.photo; if (!p || p.id !== id) return false; if (p.hero) return true; p.hero = new Hero(actor, info.actor, info, p.eye, p.r); lightHero(p.hero); keepTime(p.hero); sfx.chime(2); return true; }
async function enterWorld({ id, ply, info, actor, around, ring, baked, film }) {
  if ($('studio').open) studio.close(); start(); if (S.photo && touch) leavePhoto(false);      // a phone may not have room for two places at once; elsewhere one stays in the old place until the new one is ready
  const at = (S.photo ? S.photo.pos : walker.pos).clone(), eye = at.clone().add(new THREE.Vector3(0, L.eye, 0)), r = await actors.addSplats([ply], at, renderer, { yaw: 0, eye, grow: info.grow || 1, around, ring, baked });
  const hero = actor ? new Hero(actor, info.actor, info, eye, r) : null;
  if (S.photo) leavePhoto(false); const keep = S.yaw; S.yaw = 0; S.pitch = 0;
  const sub = info.still ? '사진으로 만든 360도 세계' : '영상으로 만든 360도 세계'; enterPhoto(r, hero, info.title, sub); Object.assign(S.photo, { yaw: keep, id, eye, sub }); if (hero) lightHero(hero); showFilm(film);
  ui.toast(!hero && !info.land ? '배경 세계예요. 주인공은 완성되면 나타나요.' : touch ? '화면 왼쪽을 밀면 걷고, 오른쪽을 밀면 둘러봐요. 뒤도 돌아보세요.' : '화면을 누르고 마우스로 둘러보세요. [W A S D] 걷기 [Space] 위로 [C] 아래로');
}

async function place(files) { // the viewer's own files, put 2.5 m in front of the player
  const f = camera.getWorldDirection(new THREE.Vector3()); f.y = 0; f.normalize();
  const at = walker.pos.clone().addScaledVector(f, 2.5), ply = files.filter(x => /\.ply$/i.test(x.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })), glb = files.filter(x => /\.gl(b|tf)$/i.test(x.name)), out = [];
  if (!ply.length && !glb.length) { ui.toast('GLB 또는 PLY 파일만 놓을 수 있어요.'); return out; }
  try {
    for (const g of glb) { const u = URL.createObjectURL(g); try { const r = await actors.addAnimated(u, at, { yaw: S.yaw }); out.push(r); ui.toast(r.clips ? '모델을 놓았어요. 애니메이션을 재생합니다.' : '모델을 놓았어요. 애니메이션은 없는 파일이에요.'); } finally { URL.revokeObjectURL(u); } }
    if (ply.length) { ui.toast('Gaussian PLY를 읽는 중이에요.'); const r = await actors.addSplats(ply, at, renderer, { yaw: S.yaw, eye: camera.getWorldPosition(new THREE.Vector3()) }); out.push(r); if (r.scene) enterPhoto(r); ui.toast(r.scene ? '사진 속 공간이에요. 사진을 찍은 자리에서 조금씩 움직여 보세요.' : `Gaussian을 놓았어요. (${r.count.toLocaleString()}개${r.frames > 1 ? `, ${r.frames}프레임` : ''})`); }
  } catch (e) { console.error(e); ui.toast('이 파일은 읽을 수 없어요. 형식을 확인해 주세요.'); }
  return out;
}

// ---------------------------------------------------------------- simulation
function wish() {
  const k = S.keys, h = c => k.has(c) ? 1 : 0;
  let x = h('KeyD') + h('ArrowRight') - h('KeyA') - h('ArrowLeft'), z = h('KeyS') + h('ArrowDown') - h('KeyW') - h('ArrowUp');
  if (S.stick) { x += S.stick.dx; z += S.stick.dy; }
  const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l; }
  const sp = k.has('ShiftLeft') || k.has('ShiftRight') || (S.stick && l > .97) ? 5.2 : 3.0, s = Math.sin(S.yaw), c = Math.cos(S.yaw);
  return [(x * c + z * s) * sp, (z * c - x * s) * sp];
}
function trunks(p) { if (walker.free) return; for (const [x, y, r] of L.trunks) { const dx = p.x - x, dz = p.z + y, d = Math.hypot(dx, dz), m = r + BODY.radius; if (d < m && d > 1e-4) { p.x = x + dx / d * m; p.z = -y + dz / d * m; } } }
function step(dt, vx, vz) { // one simulation step; also what the automatic tests drive
  const k = 1 - Math.exp(-dt * 11); S.v.x += (vx - S.v.x) * k; S.v.z += (vz - S.v.z) * k;
  const ox = walker.pos.x, oz = walker.pos.z;
  walker.step(dt, S.v.x, S.v.z); trunks(walker.pos);
  const d = Math.hypot(walker.pos.x - ox, walker.pos.z - oz); S.bob += d;
  if (S.bob - S.foot > 1.5) { S.foot = S.bob; const p = walker.pos, inT = Math.hypot(p.x - L.cx, p.z + L.cy) < L.R; sfx.foot(inT && p.y > L.z0 + .3 ? 'wood' : -p.z > L.S / 2 + 1 && !inT ? 'grass' : 'stone'); }
}
function common(dt) {
  if (S.photo) { actors.tickSplats(time.value); S.photo.hero?.update(dt, camera.getWorldPosition(new THREE.Vector3()), S.yaw); for (const m of actors.mixers) m.update(dt); return; }
  moveDoor(dt); story.update(dt, time.value, walker.pos); actors.update(dt, walker.pos); actors.tickSplats(time.value);
  S.eve += Math.sign(S.eveTo - S.eve) * Math.min(Math.abs(S.eveTo - S.eve), dt / 5); world.setEvening(S.eve);
}
// In a place that goes on all around, the character may be behind one's back: a small sign at the edge tells on which side.
function aside() {
  const h = S.photo?.hero, e = $('edge'); if (!h || S.xr) { e.hidden = true; return; }
  const v = h.pos.clone().sub(camera.getWorldPosition(new THREE.Vector3())), a = Math.atan2(Math.sin(Math.atan2(-v.x, -v.z) - S.yaw), Math.cos(Math.atan2(-v.x, -v.z) - S.yaw)), half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect); e.hidden = Math.abs(a) < half + .1; e.className = a > 0 ? 'l' : 'r';
}
// On the title page, the place behind a card comes up all around the words and turns slowly: this is what one walks into.
const view = { k: 0, on: false, turn: 0, pics: new Map(), mesh: null };
function peek(x, auto = false) {
  if (!auto) view.hand = x ? Infinity : performance.now() + 5000; clearTimeout(view.t); for (const b of document.querySelectorAll('#films .film')) b.classList.toggle('near', b.dataset.id === x?.id); if (!x) { view.id = null; view.t = setTimeout(() => { view.on = false; }, auto ? 0 : 260); return; }
  let t = view.pics.get(x.id); const show = () => { if (view.id !== x.id || S.playing || !t.every(p => p.image)) return; const u = view.mesh.material.uniforms, v = Math.tan(x.fov * Math.PI / 360); [u.map.value, u.front.value] = t; u.size.value.set(v * t[1].image.width / t[1].image.height, v); view.on = true; view.turn = 0; }; view.id = x.id;
  if (!view.mesh) { view.mesh = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, uniforms: { map: { value: null }, front: { value: null }, size: { value: new THREE.Vector2() }, k: { value: 0 }, turn: { value: 0 } }, vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * viewMatrix * (vec4(position, 0.) + vec4(cameraPosition, 1.)); }',
    fragmentShader: `uniform sampler2D map, front; uniform vec2 size; uniform float k, turn; varying vec3 d; void main() { vec3 n = normalize(d); float a = atan(n.x, -n.z) + turn, z = cos(a) * length(n.xz); vec3 c = texture2D(map, vec2(fract(a / 6.2831853 + .5), asin(n.y) / 3.1415927 + .5)).rgb;
      vec2 q = vec2(sin(a) * length(n.xz), n.y) / max(z, .001) / size; c = mix(c, texture2D(front, q * .5 + .5).rgb, z > 0. ? smoothstep(1., .94, max(abs(q.x), abs(q.y))) : 0.); gl_FragColor = vec4(c, k);      // the film's own frame in the middle, sharp
      #include <colorspace_fragment>
    }` })); view.mesh.frustumCulled = false; view.mesh.renderOrder = 999; scene.add(view.mesh); }
  if (t) { show(); return; } const L = new THREE.TextureLoader(); t = ['pano', 'dome'].map(f => { const p = L.load(`examples/${x.id}/${f}.jpg`, () => show()); p.colorSpace = THREE.SRGBColorSpace; p.generateMipmaps = false; p.minFilter = THREE.LinearFilter; return p; }); view.pics.set(x.id, t);
}
function tour(list) { // left alone, the title page shows one place after the other, then the village again
  const W = [null, ...list.filter(x => x.around)]; let i = 0; if (reduced || W.length < 2 || navigator.connection?.saveData) return; const go = () => { if (S.playing || $('studio').open || document.visibilityState !== 'visible' || performance.now() < (view.hand || 0)) return; i = (i + 1) % W.length; peek(W[i], true); }; setTimeout(go, 2500); setInterval(go, 9500);
}
function peeking(dt) {
  const m = view.mesh; if (!m) return; view.k = S.playing ? 0 : view.k + ((view.on ? 1 : 0) - view.k) * (1 - Math.exp(-dt * 5)); m.visible = view.k > .004; if (!m.visible) return; if (!reduced) view.turn += dt * .055;
  const d = camera.getWorldDirection(new THREE.Vector3()); m.material.uniforms.k.value = view.k; m.material.uniforms.turn.value = view.turn - Math.atan2(d.x, -d.z);
}
let last = 0, smoothY = null, slow = 0;
function frame(now) {
  const raw = (now - last) / 1000, dt = Math.min(.1, raw || 0); last = now;
  if (!L || S.paused && studio?.busy()) return; // leave the graphics card to the models while the dialog is up
  if (S.xr) { xr.update(dt); }
  else if (S.playing) {
    if (!S.manual && !S.paused) { if (walker.free) walker.free.lift = (S.keys.has('Space') ? 1 : 0) - (S.keys.has('KeyC') ? 1 : 0); step(dt, ...wish()); }
    const p = walker.pos; smoothY = smoothY === null || Math.abs(smoothY - p.y) > 1 ? p.y : smoothY + (p.y - smoothY) * (1 - Math.exp(-dt * 16));
    rig.position.set(p.x, smoothY, p.z); camera.position.set(0, L.eye + (reduced || S.photo ? 0 : Math.sin(S.bob * 4.2) * .018 * Math.min(1, S.v.length() / 3)), 0); camera.rotation.set(S.pitch, S.yaw, 0, 'YXZ');
  } else { // title view: slow drift over the river toward the tower
    const t = reduced ? 0 : now * .00006; rig.position.copy(b2t(-13.5 + Math.sin(t) * 1.5, -5.2, 3.4)); camera.position.set(0, 0, 0); camera.lookAt(b2t(1.5, 34, 7.5));
  }
  common(dt); peeking(dt); scene.updateMatrixWorld();
  const focus = S.playing ? walker.pos : b2t(0, 6, 0); world.update(dt, focus);
  sfx.update(dt, Math.max(0, Math.abs(focus.z) - L.S / 2), focus.y, S.eve);
  const t = S.playing ? target() : null, b = $('prompt'); b.hidden = !t; if (t && b.dataset.t !== t.text) { b.dataset.t = t.text; rich(b, (touch ? '' : '[E]') + t.text); } aside();
  renderer.render(scene, camera);
  // drop resolution when the device cannot keep up
  if (!S.xr && raw > 0 && raw < 1) { slow = slow * .97 + raw * .03; if (slow > .036 && S.quality > .7 && now - (S.qAt || 0) > 2500 && !S.manual) { S.quality = Math.max(.7, S.quality * .82); S.qAt = now; resize(); } }
}

(async () => {
  const check = new Check(); await check.before();
  try {
    resize();
    await world.load(k => { $('bar').style.width = k * 100 + '%'; });
    L = world.L; col.setStatic(world.col); setupDoor(); walker.place(b2t(...L.start));
    story = new Story(scene, L, ui, sfx); story.onDone = () => { S.eveTo = 1; dusk(); }; story.restore();
    actors = new Actors(scene, col, L); await actors.load();
    studio = new Studio({ scene, L, toast: ui.toast, enterWorld, addHero, inside: () => S.photo?.id, pause: on => { S.paused = on; S.keys.clear(); if (!on && S.playing) canvas.focus(); } }); await studio.init();
    examples = new Examples({ enterWorld, peek, toast: ui.toast, inside: () => S.photo?.id, loading: t => { $('wait').hidden = !t; $('wait').textContent = t; } }); const linked = await examples.init($('films'), $('sFilms'));
    camera.position.set(0, L.eye, 0); world.setEvening(0);
    xr = new XR(app); if (await xr.supported()) $('bVR').hidden = false;
    $('bar').style.width = '100%'; $('start').disabled = false; $('startText').textContent = '마을로 들어가기';
    renderer.setAnimationLoop(frame); linked(); tour(examples.list);
    for (const b of document.querySelectorAll('.turns button')) b.onclick = () => { const r = b.closest('.films').querySelector('.row'); r.scrollBy({ left: b.dataset.go * r.clientWidth * .8, behavior: reduced ? 'auto' : 'smooth' }); };
    check.init({ S, start, studio, examples, renderer, scene, camera, inside: () => S.photo?.id, leave: () => leavePhoto(false), pause: on => { S.paused = on; S.keys.clear(); } }).catch(e => { console.error(e); ui.toast('자동 시험을 시작하지 못했어요. ' + e.message); });
    window.valley = { THREE, S, L, world, col, walker, story, actors, app, xr, door, step, common, place, start, studio, examples, check, enterWorld, interact, target, b2t, evening }; // for tests and tinkering in the console
  } catch (e) { console.error(e); fail(location.protocol === 'file:' ? '파일을 직접 열면 브라우저가 3D 데이터를 막습니다.\n앱 메뉴에서 Frame to World를 실행하세요.' : '월드를 불러오지 못했어요.\n새로고침해 보세요. (' + e.message + ')'); }
})();
