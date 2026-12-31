import * as THREE from 'three';
import { World, b2t, evening, time } from './world.js';
import { Collision, Walker, BODY } from './physics.js';
import { Actors } from './actors.js';
import { Story, THREADS } from './story.js';
import { Sfx } from './audio.js';
import { XR } from './xr.js';
import { Studio, Hero } from './studio.js';
import { Trail } from './trail.js';
import { placeName } from './waypost.js';
import { SPAN, LENGTH } from './terrain.js';
import { Landscape, meshPlace } from './landscape.js';
import { setupComparison, referenceSite } from './compare.js';
import { actorPortrait, portraitLens } from './companionview.js';
import { behindCover, updateViewWalk, markViewWalk } from './sightline.js';
import { ridgeView, ridgeFilm } from './ridgeview.js';
import { ridgeTurn } from './ridgeway.js';
import { descentHint } from './descent.js';
import { saddlePath } from './highlands.js';
import { WalkMap } from './walkmap.js';
import { Traveler } from './traveler.js';
import { Examples } from './examples.js';
import { Check } from './check.js';
import { $, label, rich, walkTap } from './ui.js';

const canvas = $('view');
const walkMap=new WalkMap($('walkMap'),$('bMap'));
for(const id of ['bMap','bView','bGround','where','rNext','rPrev','bFilm','edge','lookBack','sightWalk'])walkTap($(id));
$('bMap').onclick=()=>{
  if(!S.photo?.trail?.mesh)return;
  placeDetails(false);
  walkMap.open($('walkMap').hidden);
  canvas.focus();
};
const fail = m => { $('fail').hidden = false; $('fail').textContent = m; };
const ui = {
  thread: i => { $('threads').children[i].style.background = THREADS[i][1]; },
  goal: t => { $('goal').textContent = t; },
  toast: t => { const e = $('toast'); rich(e, t); e.classList.add('on'); clearTimeout(ui.t); ui.t = setTimeout(() => e.classList.remove('on'), Math.max(4200, t.length * 95)); },
};
$('threads').innerHTML = THREADS.map(t => `<li title="${t[0]}"></li>`).join('');

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil:true, powerPreference: 'high-performance' }); }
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
  if (S.photo) {
    if (S.photo.trail?.onDeck) return null;
    const trail=S.photo.trail, h=trail?.companion || S.photo.hero;
    if(!h)return null;
    const from=trail?.mesh ? walker.pos : trail?.localEye || camera.getWorldPosition(new THREE.Vector3());
    if(!h.follow && h.pos.distanceTo(from)>Math.max(6,h.size*8))return null;
    return { text: h.follow ? '제자리로 보내기' : $('edge').hidden ? '함께 가자고 하기' : '주인공 부르기', run() { h.follow = !h.follow; if(h.guide)h.guide.goal=null; h.t = 0; sfx.chime(h.follow ? 1 : 0); } }; }
  const eye = camera.getWorldPosition(new THREE.Vector3()), dir = camera.getWorldDirection(new THREE.Vector3());
  const see = (p, r) => { const v = p.clone().sub(eye), d = v.length(); return d < r && (d < 1 || v.normalize().dot(dir) > .55); };
  if (see(b2t(L.cx, L.y_d + .1, L.z0 + 1.1), 3)) return { text: S.doorTo ? '문 닫기' : '문 열기', run() { S.doorTo = S.doorTo ? 0 : Math.PI / 2; sfx.door(); } };
  if (see(story.loomAt, 3) && !story.weaving) return { text: story.done ? '태피스트리 보기' : '베틀 돌리기', run() { story.done ? ui.toast('다섯 가지 실로 짠 계곡의 풍경이에요.') : story.weave(); } };
  return studio.near(eye, see);
}
function interact() { target()?.run(); }

// ---------------------------------------------------------------- input
function start() {
  if (S.playing || !L) return;
  $('preview').pause();
  $('bBack').hidden = false;
  label('bBack', '월드 목록으로', 'back');
  S.playing = true; $('title').hidden = true; $('hud').hidden = $('tools').hidden = $('place').hidden = false; canvas.focus();
  walker.place(b2t(...L.start)); S.yaw = S.pitch = 0;
}
$('start').onclick = () => { pending?.controller.abort(); loading(''); S.fromVillage = true; start(); lock(); };
const touch = matchMedia('(pointer: coarse)').matches;
function lock() { if (!touch) try { canvas.requestPointerLock()?.catch?.(() => { }); } catch { } }
const turn = (dx, dy) => {
  if(S.photo?.trail)stopLooking(S.photo.trail);
  S.yaw-=dx;
  S.pitch=THREE.MathUtils.clamp(S.pitch-dy,-1.35,1.35);
};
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
addEventListener('keydown', e => { if ($('studio').open || $('guide').open || $('sceneCompare').open) return; if (e.target.closest?.('button') && (e.code === 'Enter' || e.code === 'Space')) return; if (!S.playing) {
    if (e.code === 'Enter') $('walk').click();
    if (examples?.list.length && ['ArrowLeft','ArrowRight'].includes(e.code)) { e.preventDefault(); examples.shift(e.code === 'ArrowLeft' ? -1 : 1); }
    return;
  }
  if (S.photo && !e.repeat && !e.ctrlKey && !e.metaKey) {
    if (e.code === 'KeyM' && S.photo.trail?.mesh) $('bMap').click();
    if (e.code === 'Escape' && !$('walkMap').hidden) walkMap.open(false);
    if (e.code === 'KeyI' && S.photo.trail?.mesh) placeDetails($('surveyNote').hidden);
    if (e.code === 'Escape' && !$('surveyNote').hidden) placeDetails(false);
    if (e.code === 'KeyV') viewpoint();
    if (e.code === 'KeyF' && !e.altKey) lookAtActor();
    if (!$('route').hidden && (e.code === 'KeyQ' || e.code === 'KeyR')) {
      // Q and R stay in route order even when walking back towards Q.
      const reverse=S.photo.trail?.hintDirection===-1;
      const previous=e.code==='KeyQ';
      const trail=S.photo.trail;
      if(trail?.mesh && (trail.explore || trail.active.info.landscape.generated))$(previous?'rPrev':'bMap').click();
      else if(trail?.mesh && trail.hintSide)trail.stop(trail.index+(previous?-1:1)).run();
      else $(previous!==reverse?'rPrev':'rNext').click();
    }
    if (e.code === 'KeyH') home();
  } if (e.ctrlKey || e.metaKey) return; S.keys.add(e.code); if (e.code === 'KeyE' && !e.repeat) interact(); if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); });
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
  const p = S.photo; if (!p) return;
  if(p.trail?.walkMark){p.trail.viewWalk=null;markViewWalk(p.trail);}
  p.trail?.dispose(); S.photo = null; walker.free = null; p.traveler?.dispose(); $('bView').hidden = $('route').hidden = true;
  S.v.set(0,0,0); S.keys.clear(); showFilm(null); document.body.classList.remove('inside');
  p.hidden.forEach(o => { o.visible = true; }); scene.background = p.bg; p.r.dispose(); if (p.hero) { scene.remove(p.hero.o); p.hero.dispose(); } if (p.light) scene.remove(p.light); walker.place(p.pos); S.yaw = p.yaw; smoothY = null;
  walkMap.open(false);$('bMap').hidden=true;
  placeDetails(false);
  $('lookBack').hidden=$('sightWalk').hidden=true;
  $('quest').hidden = $('bTime').hidden = false; $('where').hidden = $('edge').hidden = true;
  label('bBack', '월드 목록으로', 'back'); resize();
  if (back) { if (location.hash) history.replaceState(null, '', location.pathname + location.search); ui.toast('마을로 돌아왔어요.'); canvas.focus(); }
}
// Every entrance, including a Studio world, supersedes the previous request.
let pending, notice;
function begin(id) {
  pending?.controller.abort();
  const controller = new AbortController();
  pending = { id, controller, signal: controller.signal };
  clearTimeout(notice);
  if ($('studio').open) studio.close();
  loading('공간 준비 중');
  return pending;
}
function loading(text) {
  $('wait').hidden = !text;
  $('wait').textContent = text;
}
function problem(message) {
  if (S.playing) ui.toast(message || '이 세계를 열지 못했어요.');
  else {
    $('featureDesc').textContent = message || '이 세계를 열지 못했어요. 다시 시도해 주세요.';
    clearTimeout(notice);
    notice = setTimeout(() => {
      const i = examples.index;
      examples.index = null;
      examples.select(i);
    }, 4300);
  }
}
async function stream(request, stage, info, actorPromise, ringPromise) {
  const {signal, id} = request;
  // Register rejection handlers immediately, including for a failed first stage.
  const settled = p => Promise.resolve(p).then(value => ({value}), error => ({error}));
  const actor = settled(actorPromise), ring = settled(ringPromise);
  let place;
  try { place = await stage; }
  catch (e) {
    actor.then(({value}) => value?.dispose?.());
    throw e;
  }
  const current = () => !signal.aborted && S.photo === place;
  if (current()) {
    loading('');
    if (actorPromise) $('wSub').textContent = '주인공 준비 중';
  }
  const failures = [];
  await Promise.all([
    actor.then(async ({value, error}) => {
      if (!current()) { value?.dispose?.(); return; }
      const trail=place.trail;
      let fitted;
      if(value && trail?.mesh && trail.base.id===id && info.actor?.mesh && info.actor.splats){
        try { fitted=await trail.prepareHero(trail.base,value,signal); }
        catch (e) { error=e; }
        if(!current()){fitted?.dispose();return;}
      }
      if (actorPromise && place.id===id) $('wSub').textContent = place.sub;
      if (error) { failures.push('주인공'); console.warn(error); }
      else if (value) addHero(id, info, value, fitted);
    }),
    ring.then(async ({value, error}) => {
      if (!current()) return;
      try {
        if (error) throw error;
        if (value) await place.r.addRing(value);
      } catch (e) { failures.push('먼 풍경'); console.warn(e); }
    })
  ]);
  if (current()) { place.loaded = true; updateRoute(); }
  if (current() && failures.length) ui.toast(failures.join(' · ') + ' 파일을 읽지 못했어요. 배경은 계속 둘러볼 수 있어요.');
}
let sceneReady;
const streams = { begin, stream, loading, problem, enterWorld, addHero, inside: () => S.photo?.id,
  ready: new Promise(resolve => { sceneReady = resolve; }) };

// The ordered gallery and each generated journey form separate circular routes.
function route() {
  const here = S.photo?.id;
  if (!here) return [];
  if (here.startsWith('ex-')) return examples.list.map(x => ({ id: 'ex-' + x.id, title: x.title, run: () => examples.enter(x), prepare: signal => examples.prepare(x, signal) }));
  const mine = studio.list.find(w => w.id === here);
  if (!mine) return [];
  return studio.list.filter(w => (w.world || w.scene) && w.route === mine.route)
    .sort((a,b) => mine.route ? a.stop - b.stop : a.created - b.created)
    .map(w => ({...w, run: () => studio.enter(w), prepare: (signal,mode='source') => studio.prepare(w, signal, mode)}));
}
function updateRoute() {
  const mesh = S.photo?.trail?.mesh;
  const trail=S.photo?.trail;
  if(mesh && (trail.explore || trail.active.info.landscape.generated)){
    $('route').hidden=false;
    trail.namedNext=null;
    return;
  }
  const stops = route().filter(w=>!mesh || w.id===S.photo.id || w.status==='ready');
  const i = stops.findIndex(x=>x.id===S.photo?.id);
  if (mesh) S.photo.trail.reorder(stops);
  $('route').hidden = i < 0 || stops.length < 2;
  if ($('route').hidden) return;
  const next = stops[(i + 1) % stops.length], prev = stops[(i + stops.length - 1) % stops.length];
  $('rName').textContent = next.title.replace(/^산책길 \d+ · /,'');
  if(mesh)S.photo.trail.namedNext=null;
  if(!mesh){
    $('rNext').querySelector('svg').style.transform='';
    $('rPrev').setAttribute('aria-label','이전 세계');
  }
  $('routeNo').textContent = '앞으로 걸으면  ' + ((i + 1) % stops.length + 1) + ' / ' + stops.length;
  $('rPrev').title = '이전 세계 · ' + prev.title + ' (Q)';
  $('rNext').title = '다음 세계 · ' + next.title + ' (R)';
  $('rPrev').onclick = prev.run;
  $('rNext').onclick = next.run;
  const p = S.photo;
  if (p.loaded && !S.xr && !p.trail?.mesh) {
    const ready = stops.filter(x => x.id.startsWith('ex-') || x.status === 'ready');
    if (ready.length < 2 || !ready.some(x => x.id === p.id)) return;
    if (p.trail) { p.trail.reorder(ready); return; }
    p.trail = new Trail({photo:p, walker, scene, renderer, stops:ready, arrive:arriveByFoot, status:trailStatus});
  }
}

const compass=$('rNext').querySelector('svg');
function pathHint(){
  const trail=S.photo?.trail;
  if(!trail?.mesh || $('route').hidden)return;
  // Prefer the actual direction of travel. When stationary, follow the
  // player's gaze with a dead band so looking sideways won't flicker.
  const moving=Math.hypot(S.v.x,S.v.z)>.65;
  const heading=moving ? -S.v.z : Math.cos(S.yaw);
  const lateral=moving ? S.v.x : -Math.sin(S.yaw);
  const origin=trail.slots.get(trail.index).group.position;
  const x=walker.pos.x-origin.x,z=walker.pos.z-origin.z;
  const side=Math.abs(x)>8 && Math.abs(lateral)>Math.abs(heading)*(trail.hintSide?.8:1.18)
    ? Math.sign(lateral):0;
  const direction=Math.abs(heading)>.22 ? Math.sign(heading) : (trail.hintDirection||1);
  const row=trail.index+(side?0:direction),col=trail.column+side;
  const neighbor=trail.columns.get(col)?.get(row)?.cell;
  const hill=trail.active.terrain.paths.lookout;
  const bend=trail.connected && (hill?.exit(x,z,lateral,-heading,trail.bend) ||
    hill?.guide(x,z,lateral,-heading,trail.bend) ||
    ridgeTurn(trail.active.terrain,x,z,side,saddlePath) ||
    descentHint(trail.active.terrain,x,z,side));
  const changed=trail.bend?.label!==bend?.label || trail.bend?.destination!==bend?.destination;
  trail.bend=bend;
  if(changed || trail.namedNext!==neighbor?.id || trail.hintDirection!==direction || trail.hintSide!==side){
    const toward=trail.stop(row,col),away=trail.stop(trail.index-(side?0:direction),trail.column-side);
    const name=bend?.destination || (neighbor?placeName(neighbor.info):toward.title);
    $('rName').textContent=name.replace(/^산책길 \d+ · /,'');
    const offRoute=trail.explore || !!trail.active.info.landscape.generated;
    const map=()=>$('bMap').click();
    $('rNext').title=bend ? (bend.destination || '겹바위 '+bend.label)+' · 지도 보기' : offRoute || toward.generated ? name+' · 지도 보기' : name+(side?'':direction===1?' (R)':' (Q)');
    $('rPrev').title=offRoute || away.generated ? '출발지 방향 보기' : away.title+(side?'':direction===1?' (Q)':' (R)');
    $('rPrev').setAttribute('aria-label',$('rPrev').title);
    $('rNext').onclick=bend || offRoute || toward.generated ? map : toward.run;
    $('rPrev').onclick=offRoute || away.generated ? ()=>{
      stopLooking(trail);
      trail.faceHome=Math.atan2(walker.pos.x-trail.zero.x,walker.pos.z-trail.zero.z);
      ui.toast(placeName(trail.base.info)+' 방향 · '+Math.round(Math.hypot(walker.pos.x-trail.zero.x,walker.pos.z-trail.zero.z))+' m');
    } : away.run;
    trail.hintDirection=direction;trail.hintSide=side;
    trail.namedNext=neighbor?.id;
  }
  const distance=bend ? bend.distance : side ? SPAN/2-side*x : trail.remaining(direction);
  const metres=Math.max(1,Math.ceil(distance));
  const wild=trail.explore || trail.active.info.landscape.generated;
  const along=wild ? (direction>0?'북쪽 길':'남쪽 길') : (direction>0?'다음 장소':'이전 장소');
  const text=(bend?.line?bend.label:bend?bend.label+'로':side?(side>0?'동쪽 길':'서쪽 길'):along)+' · '+metres+' m';
  if($('routeNo').textContent!==text)$('routeNo').textContent=text;
  const angle=Math.round(S.yaw*180/Math.PI+(bend?bend.angle:side?(side>0?0:180):-90*direction));
  if(trail.angle!==angle){compass.style.transform='rotate('+angle+'deg)';trail.angle=angle;}
}

function trailStatus(state) {
  $('route').classList.toggle('near', !!state);
  const t = state === 'wait' ? '앞쪽 풍경을 준비하고 있어요' : state === 'retry' ? '연결을 다시 시도하고 있어요' : '';
  if ($('trailNote').textContent !== t) $('trailNote').textContent = t;
  $('trailNote').hidden = !t;
}

// A change of location updates the caption and original clip only. The rig,
// player, velocities, pressed keys and pointer lock all belong to the walk.
function arriveByFoot(cell) {
  const p = S.photo, { info, id, hero, r } = cell;
  const sub = describePlace(info);
  Object.assign(p, {id, info, hero, r, sub});
  $('wName').textContent = placeName(info);
  $('wSub').textContent = sub;
  placeDetails(!$('surveyNote').hidden);
  showFilm(cell.film);
  if (hero?.again) hero.again();
  if (id.startsWith('ex-')) {
    examples.select(examples.list.findIndex(x => 'ex-' + x.id === id));
    history.replaceState(null,'','#' + id.slice(3));
  } else history.replaceState(null,'','#local-' + (info.landscape?.generated?.origin??id));
  updateRoute();
}

// Keep the evidence attached to the current terrain patch, including
// when crossing an edge on foot while the panel is open.
function ridgeNote(trail){
  const sides=trail.active.terrain.paths.heights.sides;
  const profile=sides[0].ridgeway.profile;
  const plans=sides.map(s=>s.face).filter(Boolean);
  const ledges=sides.filter(s=>s.shelf);
  const direction=ledges.length===2?'양쪽':ledges[0]?.sign<0?'서쪽':'동쪽';
  const back=ledges.length?' '+direction+' 돌탑 뒤 오르막은 세 화면에 이어서 보인 지면 '+
    ledges.reduce((n,s)=>n+s.shelf.count,0)+'곳의 굴곡을 본떠 만들었어요.':'';
  const shortcut=sides.some(s=>s.descent)?' 돌탑 뒤에서 골짜기로 내려가는 샛길은 나무와 바위를 피해 새로 냈어요.':'';
  const line=back+shortcut+(profile?' 세 화면에서 추적한 지면 '+profile.count+'곳의 높이 차와 색으로 겹바위 뒷길을 만들었어요.':' 겹바위 뒷길은 새로 냈어요.');
  const face=plans[0];
  if(face?.kind==='ledge')return line+' 바위 앞면과 윗면이 함께 보이는 '+face.count+'곳의 높이와 깊이 차를 참고해 겹바위를 만들었어요.';
  if(face?.kind==='snow')return line+' 눈 덮인 겹바위는 산등성이 양쪽의 굴곡과 밝기를 따서 만들었어요.';
  if(face?.kind==='strip'){
    const count=plans.reduce((n,q)=>n+q.count,0);
    const which=plans.length===2?'양쪽':sides[0].face?'서쪽':'동쪽';
    return line+' 지면 '+count+'곳의 가로 굴곡을 본떠 '+which+' 고개에 겹바위를 만들었어요.'+
      (plans.length===1?' 반대쪽은 단서가 부족해 낮은 바위를 놓았어요.':'');
  }
  return line+' 표지판 너머의 겹바위도 새로 만들었어요.';
}

function placeDetails(open=false) {
  const button=$('where'), panel=$('surveyNote'), p=S.photo;
  const data=p?.trail?.mesh && p.info?.landscape;
  button.disabled=!data;
  panel.hidden=!open || !data;
  button.setAttribute('aria-expanded',String(!panel.hidden));
  button.title=data ? '이 장소를 만든 과정 (I)' : '';
  if(panel.hidden)return;
  walkMap.open(false);
  const frames=data.frames?.length||0, tracks=data.tracks||0;
  $('surveyTitle').textContent=placeName(p.info);
  const credit=p.trail.active.film?.credit;
  $('surveyCredit').hidden=!credit;
  $('surveyCredit').textContent=credit||'';
  if(data.generated){
    const {source,row,col}=data.generated;
    const x=col*SPAN,z=row*LENGTH;
    const direction=[x && (x>0?'동쪽 ':'서쪽 ')+Math.abs(x)+' m',z && (z>0?'북쪽 ':'남쪽 ')+Math.abs(z)+' m'].filter(Boolean);
    $('bCompare').hidden=$('bSurveyMap').hidden=true;
    $('surveyFrames').textContent=source+' 장면의 하늘과 지면 색, 빛을 이어받았어요.';
    $('surveyFit').textContent='출발점에서 '+direction.join(', ')+' 떨어진 곳이에요. 거리는 게임 속 좌표를 기준으로 해요.';
    $('surveyFit').textContent+=ridgeNote(p.trail);
    const style=data.generated.district?.h;
    if(style){
      $('surveyFrames').textContent+=style.style==='grove'
        ? ' 세 화면에서 확인한 나무 '+style.count+'그루의 간격과 나뭇잎 색을 참고했어요.'
        : ' 세 화면에서 확인한 판자 이음새 '+style.count+'곳의 간격과 창틀의 색을 참고했어요.';
    }
    if(style?.grain?.patches?.length)$('surveyFrames').textContent+=style.style==='grove'
      ? ' 줄기 표면에도 영상에서 얻은 무늬를 입혔어요.' : ' 마루에서 찾은 나뭇결을 기둥과 난간에도 입혔어요.';
    if(data.generated.sandstone)$('surveyFrames').textContent+=' 바위의 옆면과 윗면은 영상에서 찾은 바위색을 참고했어요.';
    if(data.generated.hoodoo){
      const {snow,stone,banks}=data.generated.hoodoo;
      $('surveyFrames').textContent+=snow?' 세 화면에서 본 눈 능선의 굴곡과 밝기를 참고했어요.':
        ' 세 화면에서 바위 앞면과 윗면이 함께 보이는 '+stone.paired+'곳의 높이와 깊이 차를 참고했어요.';
      if(banks){
        const count=banks.sectors[0].count+banks.sectors[2].count;
        $('surveyFrames').textContent+=' 버섯바위에는 양옆 '+count+'곳, 전망대 바위에는 가운데 '+banks.sectors[1].count+'곳에서 측정한 능선과 눈밭 사이의 간격을 반영했어요.';
      }
      $('surveyMade').textContent='버섯바위 두 개와 남쪽 전망대의 바위, 언덕은 새로 만들었어요. 지도에서 진한 선은 바위 밑동이에요. 전망대에서 방향을 돌리면 세 갈래 내리막을 골라 볼 수 있어요.';
      return;
    }
    if(data.generated.crossing){
      const {paired,roots}=data.generated.crossing.section;
      $('surveyFrames').textContent+=' 세 화면에서 바위 앞면과 윗면을 함께 찾은 '+paired+'곳 중 '+roots+'곳에서 바닥이 닿는 자리도 확인했어요.';
      $('surveyMade').textContent='바위의 폭과 높이 비율을 참고해 화면 밖에 사암 돌다리와 협곡을 만들었어요. 비탈을 오르면 다리 위로, 옆길로 들어가면 그 아래로 걸을 수 있어요.';
      return;
    }
    if(p.trail?.active.terrain.iceColumns){
      if(data.generated.iceRelief)$('surveyFrames').textContent+=' 세 화면에서 찾은 능선의 굴곡과 명암, 호수와 눈의 색을 얼음기둥에 반영했어요.';
      else if(data.climate?.water)$('surveyFrames').textContent+=' 얼음기둥에는 세 화면에서 얻은 호수와 눈의 색을 썼어요.';
      const shelf=data.generated.iceShelf;
      if(shelf)$('surveyFrames').textContent+=' 산등성이와 눈밭 경계가 함께 보이는 '+shelf.pairs+'개 방향에서 두 선의 간격도 쟀어요.';
      $('surveyMade').textContent=shelf
        ? '얼음기둥의 배치와 높이, 두 갈래 길과 뒤쪽 눈 언덕은 영상 바깥에 새로 만들었어요.'
        : '세 얼음기둥과 그 뒤로 이어지는 두 갈래 길은 영상 바깥에 새로 만들었어요.';
      return;
    }
    if(data.generated.district?.bank){
      $('surveyFrames').textContent+=style?.trees?.some(t=>t.envelope) ?
        ' 나무 밑동이 늘어선 순서와 잎이 무성한 부분의 굴곡도 반영했어요.' :
        ' 세 화면에서 나무 밑동이 같은 순서로 이어지는 구간을 찾았어요.';
      $('surveyMade').textContent='영상 바깥에 숲 언덕과 전망대를 만들었어요. 나무 사이의 넓은 틈을 지나면 반대편 비탈로 내려가요.';
      return;
    }
    const feature=style?.style==='grove'?'새 나무와 숲길':style?.style==='timber'?'나무 기둥과 꽃 덩굴, 그늘길':'바위와 길';
    $('surveyMade').textContent='이곳의 지형, '+feature+'은 영상 바깥에 새로 만들었어요. 같은 위치로 돌아오면 같은 모습으로 이어져요.';
    return;
  }
  $('surveyFrames').textContent=frames && tracks ?
    `${frames}개 프레임에서 같은 점 ${tracks.toLocaleString('ko-KR')}개를 추적했어요.` :
    data.survey?.length ? '기준 화면의 색과 깊이를 살폈어요.' : '원본 장면의 색과 분위기를 참고했어요.';
  if(data.grain?.patches?.length){
    const n=data.grain.patches.length;
    $('surveyFrames').textContent+=data.grain.style==='grove' ?
      ' 세 화면에서 일치한 줄기 '+n+'곳의 무늬를 입혔어요.' :
      ' 세 화면에서 마루 판자 '+n+'장의 무늬를 찾아 마루와 울타리에 입혔어요.';
  }
  if(p.info.recoveredWalk)$('surveyFrames').textContent+=' 저장된 영상을 바탕으로 이 산책에서만 보완했어요.';
  const site=referenceSite(p.trail.active);
  $('bCompare').hidden=S.xr || !site || p.id.startsWith('ex-');
  const lit=site?.cap?.filter(q=>q[6]>0).length;
  if(site?.hits){
    const found=site.hits.filter(Boolean).length,feet=site.feet.filter(Boolean).length;
    if(p.trail.active.terrain.landmarks.some(l=>l.kind==='stoneBed'))$('surveyFrames').textContent+=' 바위 옆 낮은 지형은 세 화면에서 높이를 추정했고, 뒤쪽 비탈은 걸을 수 있게 이었어요.';
    if(site.flanks?.length)$('surveyFrames').textContent+=' 세 시점에서 보이는 바위 옆선의 기울기를 맞췄어요.';
    $('surveyFrames').textContent+=' 바위 앞면의 '+site.hits.length+'구간 중 '+found+'곳에서 깊이를, '+feet+'곳에서 땅에 닿는 높이를 추정했어요.';
  }
  const evidence=p.trail.active.terrain.evidence;
  const daylight=p.trail.active.terrain.light?.turf;
  const winter=p.trail.slots.get(p.trail.index)?.ridge?.geometry.userData.crests && data.winter;
  if(winter)$('surveyFrames').textContent+=' 세 화면에서 얼음과 눈의 색을 재고 산비탈의 명암을 살폈어요.';
  if(daylight)$('surveyFrames').textContent+=' 세 화면에서 하늘과 담장 아래 잔디 색을 쟀어요.';
  $('bSurveyMap').hidden=!evidence.survey?.length;
  if(data.vertical){
    $('surveyFrames').textContent+=` 위아래로 움직이는 배경을 추적해 얼음과 눈 ${data.vertical.checked}칸의 높이를 보정했어요.`;
  }
  if(evidence.grass){
    $('surveyFrames').textContent+=' 두 시점 쌍에서 잔디 '+evidence.grass+'칸과 마루 '+evidence.boards+'칸의 높이를 확인했어요.';
  }
  const overlap=evidence.stoneOverlap?.length;
  if(overlap)$('surveyFrames').textContent+=' 바위와 겹치는 '+overlap+'칸은 지면에서 제외했어요.';
  const extraFloor=evidence.reveal;
  if(extraFloor){
    const {outside,covered,checked}=extraFloor;
    const parts=[];
    if(outside)parts.push('기준 화면 밖 '+outside+'칸');
    if(covered)parts.push('가려진 곳 '+covered+'칸');
    if(parts.length)$('surveyFrames').textContent+=' 다른 두 시점에서 '+parts.join(', ')+'을 더 찾았어요.';
    if(checked)$('surveyFrames').textContent+=' 두 번 잰 높이가 비슷한 '+checked+'칸을 보정했어요.';
  }
  const repair=p.trail.active.hero?.feet?.mesh.userData.contactRepair;
  const shapes=[];
  let railNote='',railCompletion='';
  const courtyard=p.trail.active.terrain.courtyard;
  if(courtyard){
    railNote=' 세 화면에서 마루 끝과 그네, 담장 사이의 거리 비율을 쟀어요.';
    railCompletion=' 마루를 넓히고 담장 가운데에 길을 냈어요.';
    const gates=p.trail.active.terrain.gates;
    if(gates?.length){
      const count=courtyard.strips.length;
      railNote+=' 세 프레임에서 담장 가로대와 판자 색을 '+count+'곳에서 확인했어요.';
      const where=gates.length===2?'마당 가운데와 창가 샛길에':gates[0].side?'창가 샛길에':'마당 가운데에';
      railCompletion=' 마루를 넓히고 '+where+' 다가가면 열리는 미닫이문을 만들었어요.';
    }
  }
  if(data.rail?.method==='oblique'){
    const seen=data.rail.anchors.filter(p=>p.checks.length===2).length;
    const remaining=data.rail.anchors.length-seen;
    const extra=data.rail.anchors.filter(p=>p.postFrames?.length===3).length;
    railNote=` 세 화면에서 울타리 기둥 ${seen-extra}개를 확인하고 철사 ${data.rail.levels.length}줄의 간격을 쟀어요.`;
    if(extra)railNote+=` 중간 프레임 두 장을 더 살펴 기둥 ${extra}개를 추가로 확인했어요.`;
    const ends=data.rail.anchors.filter(p=>p.contact).length;
    if(ends)railNote+=' 기둥 '+ends+'개의 밑동과 높이별 굵기를 지형에 맞췄어요.';
    const lines=data.rail.cables?.flatMap(s=>s.lines).filter(Boolean).length;
    if(lines)railNote+=' 철사 '+lines+'구간의 높이와 처짐을 두 시점 이상에서 확인했어요.';
    railCompletion=remaining ? ` 나머지 기둥 ${remaining}개는 울타리 방향에 맞추고 화면 밖까지 이었어요.` :
      ' 화면 밖으로 울타리를 이어 만들었어요.';
    if(lines)railCompletion+=' 가려진 철사는 주변 매듭의 간격에 맞췄어요.';
  }else if(data.rail?.method==='tracked'){
    const {anchors,levels}=data.rail;
    railNote=` 세 화면에서 기둥 ${anchors.length}개의 밑동과 기울기, 철사 ${levels.length}줄의 높이를 맞췄어요. 시점 차이가 작아 울타리까지의 거리는 지면을 기준으로 추정했어요.`;
    const added=p.trail.active.terrain.landmarks.filter(o=>o.oblique)
      .reduce((n,o)=>n+o.posts.filter(q=>!q.pixel).length,0);
    if(added)railCompletion=` 가려진 곳과 화면 밖에 기둥 ${added}개를 더 세우고 주변 철사처럼 늘어지게 이었어요.`;
  }else if(data.rail?.anchors?.length)shapes.push(`울타리 기둥 ${data.rail.anchors.length}개의 위치`);
  if(data.panels)shapes.push('담장의 판자 경계와 가로대 높이');
  const room=p.trail.active.terrain.building?.mark;
  if(data.window)shapes.push((data.window.side<0?'왼쪽':'오른쪽')+
    (room?.panes?' 창틀까지의 거리와 세 화면에서 보이는 두 창의 안쪽 경계':
     room?.registered?' 창틀까지의 거리와 창의 높이·너비':' 창틀의 색과 비율'));
  const planks=p.trail.active.terrain.board?.plane;
  if(planks){
    railNote=' 카메라가 거의 움직이지 않아 세 화면에서 널빤지 이음새 '+planks.seams.length+'개의 방향을 확인해 거리를 추정했어요.';
    railCompletion=' 마루 양옆을 늘리고 잔디까지 완만한 경사를 만들었어요.';
    shapes.push('마루의 폭과 작은 동물의 발이 닿는 위치');
  }else if(data.deck)shapes.push('마루의 경계와 널빤지 간격');
  const frame=p.trail.active.terrain.landmarks.find(o=>o.kind==='swing' && o.tops);
  const seatCount=frame?.hangers.filter(seat=>seat.observed).length;
  if(frame?.registered){
    railNote+=' 그네 윗대와 기둥, 담장 가로대도 같은 시점에 맞췄어요.';
    const gate=p.trail.active.terrain.gates?.[0];
    if(gate){
      const side=gate.inferredSide<0?'왼쪽':'오른쪽';
      railNote+=' 담장 가로대와 판자 색을 세 화면에서 대조했어요.';
      railCompletion+=gate.inferredSide?
        ' 주인공에 가려진 '+side+' 담장은 반대편을 참고해 만들었어요. 다가가면 열리는 미닫이문을 달았어요.':
        ' 담장 가운데 미닫이문을 달고 그네 뒤에 걸을 공간을 남겼어요.';
    }else railCompletion+=' 담장 가운데 길을 내고 그네 뒤에 걸을 공간을 남겼어요.';
  }
  if(frame){
    const count=frame.evidence.filter(Boolean).length;
    shapes.push(`그네 다리 ${count}개의 방향과 가로대 높이`);
    if(seatCount)shapes.push('좌석 '+seatCount+'개의 줄 간격과 높이');
  }else if(data.swing)shapes.push('그네 지지대의 기울기');
  if(data.floorFrame)shapes.push('지면의 기울기');
  const stems=data.grove?.filter(t=>t.checks?.length===2).length||0;
  const crowns=data.grove?.filter(t=>t.envelope).length;
  if(stems){
    shapes.push(`세 화면에서 찾은 나무 ${stems}그루의 밑동`);
    if(crowns)shapes.push(`그중 ${crowns}그루의 잎 윗선과 아래쪽 틈`);
    shapes.push('기준 화면의 줄기 굴곡과 잎 색');
  }else if(data.grove?.length)shapes.push(`나무 ${data.grove.length}그루의 방향`);
  if(data.roundProp)shapes.push('붉은 물체의 위치');
  if(courtyard?.bowl||planks?.bowl)shapes.push('마루 위 그릇의 크기와 동물이 서 있는 위치');
  else if(data.bowl)shapes.push('그릇의 위치와 너비');
  const cycle=p.trail.active.terrain.landmarks.find(o=>o.kind==='tricycle');
  if(planks?.cycle && cycle?.registered)shapes.push('세발자전거 바퀴와 안장, 손잡이의 위치');
  else if(cycle?.registered)shapes.push('세발자전거의 바퀴·안장·손잡이까지의 거리와 차체 크기');
  else if(cycle)shapes.push('세발자전거의 바퀴 한쪽과 안장, 손잡이 위치');
  if(data.objects?.length){
    const tracked=data.objects.filter(o=>o.tracking.kind==='moving').reduce((sum,o)=>sum+o.tracking.tracks,0);
    const bent=data.objects.find(o=>o.tracking.profile);
    shapes.push(bent ? `${bent.tracking.profile.poses.length}개 화면에서 추적점 ${bent.tracking.profile.minTracks}개 이상으로 잰 앞쪽 물체의 높이별 움직임` :
      tracked ? `배경과 따로 움직인 물체의 윤곽과 추적점 ${tracked}개` : '앞쪽 물체의 윤곽');
  }
  if(lit)shapes.push('바위 윗면 '+lit+'곳의 위치와 색');
  if(data.outcrops?.length)shapes.push(site?.hits?'바위 앞면의 굴곡과 모래에 닿는 위치':'낮은 바위의 위치와 앞쪽 윤곽');
  if(winter)shapes.push(`먼 능선 ${data.ridge.angles.length}곳과 앞쪽 눈비탈 ${winter.bank.length}곳의 높낮이`);
  else if(data.ridge)shapes.push('세 화면에 공통으로 보이는 산등성이의 높낮이');
  const frost=p.trail.active.terrain.landmarks.filter(o=>o.kind==='frostStone');
  if(frost.length)shapes.push('눈밭 돌 '+frost.length+'개의 윗선과 상대 거리');
  const berries=data.accents?.filter(q=>q.pixels).reduce((n,q)=>n+q.tips.length,0);
  if(berries)shapes.push(`붉은 열매 ${berries}개의 위치와 크기`);
  else if(data.accents?.length)shapes.push('작은 색점 무리의 위치');
  const mv=p.info.multiview;
  const depth=mv?.applied && mv.method==='wide' && mv.consistent ?
    `두 시점을 대조해 ${mv.consistent.toLocaleString('ko-KR')}곳의 깊이를 보정했어요.` :
    mv?.applied ? '서로 다른 시점에서 깊이를 보정했어요.' :
    data.vertical ? '얼음이 평평하다고 보고 세 화면에서 가까운 곳의 상대 거리를 쟀어요.' :
    data.survey?.length ? '한 시점에서 깊이를 추정했어요.' : '걸을 수 있는 지면을 새로 구성했어요.';
  $('surveyFit').textContent=depth+railNote+(shapes.length ? ' '+shapes.join(', ')+'도 반영했어요.' : '');
  const made=lit?'바위 윗면에서 확인하지 못한 부분과 뒷면, 주변 언덕과 이웃 장소로 가는 길을 만들었어요.' : data.outcrops?.length ?
    '낮은 바위의 윗면과 뒷면, 주변 언덕과 이웃 장소로 가는 길을 만들었어요.' :
    crowns ? '나무까지의 거리를 추정하고 잎의 두께와 뒷면, 나무 사이로 이어지는 길을 만들었어요.' :
    stems ? '장면의 상대 깊이를 산책 크기에 맞추고 가지와 뒷면, 숲길을 만들었어요.' :
    data.grove?.length ?
    '나무 사이의 거리와 뒷모습, 숲 너머로 이어지는 길을 새로 만들었어요.' :
    courtyard || frame?.registered ? '그네의 연결부와 좌석 뒷면을 만들었어요.' :
    seatCount ? '그네를 마루 옆에 놓고 줄 끝의 연결부와 좌석 뒷면을 만들었어요.' :
    frame ? '그네를 산책길 크기에 맞춰 마루 옆에 놓고 가려진 연결부와 좌석을 만들었어요.' :
    data.swing ?
    '가려진 그네 다리와 좌석, 옆길과 주변 언덕을 만들었어요.' :
    data.rail ? '울타리 가운데 길을 내고, 보이지 않는 쪽에 바위와 언덕을 만들었어요.' :
    '주변 언덕과 바위, 이웃 장소로 이어지는 길을 만들었어요.';
  const extra=[];
  if(frame?.registered)extra.push('그네까지의 거리와 가려진 받침 세 곳, 담장까지의 경사');
  else if(frame)extra.push(frame.evidence.includes(false)?'보이지 않은 다리 위치':'다리가 땅에 닿는 위치');
  if(seatCount===1)extra.push('가려진 좌석과 줄');
  if(frost.length)extra.push('눈밭 돌의 두께와 뒷면, 화면 밖으로 이어지는 부분');
  if(berries)extra.push('열매 사이의 앞뒤 간격과 줄기, 잎');
  if(data.ridge)extra.push('산까지의 거리');
  if(winter)extra.push('화면 밖의 눈비탈과 얼음에 비친 모습');
  if(data.panels)extra.push('담장 두께와 뒷면의 버팀대');
  if(daylight)extra.push('햇빛의 방향과 안개 농도');
  if(room && data.grain?.style==='timber')$('surveyFrames').textContent+=' 창고 벽에도 마루의 나뭇결을 썼어요.';
  if(room)extra.push(room.panes?'창틀 두께와 창고의 나머지 벽·출입구·지붕':
    room.registered?'창고의 나머지 벽과 출입구·지붕':'창고의 위치·출입구·지붕');
  if(data.objects?.length)extra.push('물체의 두께와 뒷면');
  if(data.bowl)extra.push('그릇 안쪽');
  if(cycle)extra.push('가려진 바퀴와 자전거의 방향');
  const arch=p.trail.active.terrain.landmarks.some(o=>o.kind==='arch');
  if(p.trail.active.terrain.group.children.some(m=>m.material?.userData?.sandstone))
    extra.push('바위의 옆면과 뒷면에 이어지는 무늬');
  const heights=arch?'양쪽 능선길과 돌탑, 바위 아치':'양쪽 능선길과 돌탑';
  $('surveyMade').textContent=made+railCompletion+' 영상 밖에는 '+heights+', 그 너머로 이어지는 비탈도 만들었어요.'+
    (extra.length ? ' '+extra.join(', ')+' 등은 추정했어요.' : '');
  if(p.trail.connected){
    $('surveyMade').textContent+=' 표지판을 따라 동서로, 겹바위 사이에 낸 돌틈길을 따라 남북으로 걸을 수 있어요.'+ridgeNote(p.trail);
  }
  const appearance=p.trail.active.hero?.o.children[0]?.userData;
  if(appearance?.eyes){
    const {support,frames}=appearance.eyes;
    if(support)$('surveyFit').textContent+=' 영상 '+frames+'장 중 '+support+'장에서 눈동자의 색과 방향을 읽었어요.';
    $('surveyMade').textContent+=support?' 반대쪽 눈과 눈에 비친 빛은 추정했어요.':' 동물의 양쪽 눈 모양을 바탕으로 눈동자를 추정했어요.';
  }
  const coat=appearance?.coat;
  if(coat?.changed){
    const samples=coat.repeated?'여러 화면에서 확인한 털빛':'주변 털빛';
    $('surveyMade').textContent+=' 주인공의 '+coat.frames+'개 자세에서 보이지 않은 뒷면은 '+samples+'으로 채웠어요.';
  }
  if(repair?.tips===2){
    $('surveyFit').textContent+=` 동물의 움직임을 복원한 ${repair.frames}장 중 ${repair.separated}장에서 두 발목이 벌어졌어요.`;
    $('surveyMade').textContent+=' 겹쳐 보인 두 발은 발목의 움직임과 다른 발의 색을 참고해 따로 만들었어요.';
  }
}
const compareScene=setupComparison($('sceneCompare'),(cell,stone,index)=>{
  if(S.photo?.trail?.active!==cell)return;
  placeDetails(false);
  walkMap.open(true,false,{stone,index});
  canvas.focus();
});
$('bCompare').onclick=()=>{
  const t=S.photo?.trail;
  if(S.xr || !referenceSite(t?.active))return;
  S.keys.clear();S.stick=S.look=null;S.v.x=S.v.z=0;
  $('stick').hidden=true;$('stick').firstChild.style.transform='';
  if(document.pointerLockElement===canvas)document.exitPointerLock();
  compareScene(t);
};
$('bSurveyMap').onclick=()=>{
  placeDetails(false);walkMap.open(true,true);canvas.focus();
};
$('where').onclick=()=>placeDetails($('surveyNote').hidden);
addEventListener('pointerdown',e=>{
  if(!$('surveyNote').hidden && !e.target.closest?.('#where,#surveyNote,#sceneCompare'))placeDetails(false);
});


function describePlace(info) {
  if(info.landscape?.generated)return '3D 산책 · 새로 만든 풍경';
  if(info.landscape && !new URLSearchParams(location.search).has('source'))
    return '3D 산책' + (info.multiview?.applied ? ' · 다중 시점' : '') + (info.landscape.painted ? ' · AI 확장' : '');
  return (info.still ? '사진' : '영상') + ' · 360°' + (info.multiview?.applied ? ' · 다중 시점' : '');
}
function home() {
  pending?.controller.abort();
  loading('');
  document.exitPointerLock?.();
  if (S.photo) leavePhoto(false);
  S.playing = S.fromVillage = false;
  S.keys.clear();
  S.v.set(0,0,0);
  $('title').hidden = false;
  $('hud').hidden = $('tools').hidden = $('place').hidden = $('route').hidden = true;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  examples?.play();
  examples?.cards[examples.index]?.scrollIntoView({block:'nearest', inline:'nearest'});
  $('walk').focus({preventScroll:true});
}
function applyMeshView(trail) {
  trail.viewChange=false;
  S.photo.traveler.reset();
  // The portrait of a small animal may point almost straight down.
  // Restore the player's own vertical angle before using the other rig.
  if(trail.actorLook)S.pitch=trail.actorLook.pitch;
  stopLooking(trail);
  trail.lookZoom=1;trail.lookPan=0;
  trail.viewWalk=null;
  S.yaw+=trail.pendingYaw||0;
  trail.pendingYaw=0;
  trail.cameraEase=1;
  trail.laneRadius=trail.priorWallGap=undefined;
  trail.wallSight=null;
  trail.cameraTrack=null;
  trail.postSlide=0;
  trail.atSign=false;
  trail.wireRadius=undefined;
  trail.wireSlide=null;
  trail.elevation=null;
}

function viewpoint() {
  if (!S.photo) return;
  S.third = !S.third;
  $('bView').setAttribute('aria-pressed', S.third);
  label('bView', S.third ? '1인칭으로' : '여행자 시점', 'person');
  const traveler = S.photo.traveler;
  if(S.photo.trail?.mesh) {
    // Two taps before the next frame cancel. Do not reset planted feet
    // or an extended camera arm for a view that was never displayed.
    S.photo.trail.viewChange=!S.photo.trail.viewChange;
  } else if (traveler && !S.photo.trail?.onDeck) {
    // Keep the lens in the same place while changing the point of control.
    const boom = traveler.boom(camera.aspect, S.yaw);
    if (S.third) walker.pos.sub(boom);
    else walker.pos.add(new THREE.Vector3(camera.position.x, 0, camera.position.z));
    walker.free.lift = 0;
    walker.step(0, 0, 0);
    traveler.reset();
  }
  canvas.focus();
}
$('bView').onclick = viewpoint;
$('bBack').onclick = () => {
  if (S.photo && S.fromVillage) { pending?.controller.abort(); loading(''); leavePhoto(); }
  else home();
};
$('help').onclick = () => $('guide').showModal();
$('guide').querySelector('button').onclick = () => $('guide').close();
// Comparison buttons change purpose while the dialog is open. Their
// current visible text is also their accessible name.
for (const b of document.querySelectorAll('button[id]')) {
  if (b.closest('#compareChoices')) continue;
  if (!b.getAttribute('aria-label') && b.textContent.trim()) b.setAttribute('aria-label', b.textContent.trim());
}


// The film a world was made from, playing in a corner so that one can compare. from/secs: the part that was used. still: it was a photo
// Older journey cut lists use centiseconds. Seek just inside the cut, not
// into the last frame of the preceding shot when the time rounded down.
const filmStart=f=>(f.from||0)+(f.from>0 && f.secs?Math.min(.006,f.secs*.1):0);
const narrowFilm=matchMedia('(max-width:640px), (max-height:500px)');
let filmFrame=null;
function showFilm(f) {
  const e=$('film'),v=e.firstElementChild;
  if(filmFrame!=null)v.cancelVideoFrameCallback(filmFrame);
  filmFrame=null;v.ontimeupdate=v.onloadedmetadata=null;
  if(v.hasAttribute('src')){v.pause();v.removeAttribute('src');v.load();}
  v.removeAttribute('poster');v.style.visibility='';v.loop=true;
  $('bFilm').hidden=!f;e.hidden=true;
  const p=S.photo;
  if(p){
    p.film=f;
    // An automatic comparison clip can compete with the last bytes of
    // a streamed actor. Leave the button available across the whole pass.
    p.filmWait=f && !f.still && p.trail?.mesh && p.info.actor?.file && !p.hero &&
      p.trail.pending.has(p.id) ? performance.now()+1500 : 0;
  }
  if(!f)return;
  e.querySelector('b').textContent=f.still?'원본 사진':'원본 영상';
  e.querySelector('span').textContent=f.credit||'';
  if(S.photo.hero)keepTime(S.photo.hero);
  updateFilm(true);
}

// The side hills and connecting paths are outside the clip. Free the
// narrow view there. Two thresholds avoid chattering as a walker pauses.
function foldFilm(p){
  const t=p.trail;
  if(!t?.mesh || p.pinFilm || !narrowFilm.matches)return false;
  const o=t.slots.get(t.index)?.group.position;
  if(!o)return false;
  // In a compact shoulder view the preview sits over the upper beam.
  // Use the existing exit threshold and respect a manually pinned clip.
  if(t.wallSight?.weight>.48)return true;
  const x=Math.abs(walker.pos.x-o.x),z=Math.abs(walker.pos.z-o.z);
  if(x>7 && z>4 && t.active?.terrain.paths?.heights){
    const u=walker.pos.x-o.x,v=walker.pos.z-o.z;
    const lane=t.active.terrain.paths.heights.flank(u).descent;
    if(lane && lane.distance(u,v)<(p.folded?1.54:1.07))return true;
  }
  return p.folded ? x>11 || z>7.8 : x>14 || z>9.7;
}
function updateFilm(force=false){
  const p=S.photo,f=p?.film;
  if(!f)return;
  if(p.filmWait && (p.hero || p.pinFilm || performance.now()>=p.filmWait || !p.trail.pending.has(p.id)))
    p.filmWait=0;
  const folded=foldFilm(p) || !!p.filmWait;
  if(!force && folded===p.folded)return;
  p.folded=folded;
  const off=!!S.noFilm || folded;
  const e=$('film'),v=e.firstElementChild,b=$('bFilm');
  const name=f.still?'원본 사진':'원본 영상';
  e.hidden=off;
  label(b,name+(off?' 보기':' 숨기기'),off?'film':'min');
  if(off)b.querySelector('span').textContent=name;
  b.setAttribute('aria-pressed',!off);
  $('cinema').classList.toggle('off',off);
  $('wSub').textContent=off && f.credit || p.sub || '';
  if(off){v.pause();return;}
  if(f.still){v.poster=f.src;return;}
  // Only assign a URL if the reference is actually being shown. A walk
  // past several hills need not open any of their preview streams.
  if(!v.hasAttribute('src')){
    const start=filmStart(f);
    v.onloadedmetadata=()=>{
      if(S.photo?.film!==f)return;
      const at=filmPosition(p.hero,f);
      if(at)v.currentTime=at;
    };
    v.src=f.src;
    if(f.secs){
      // An edit rounded to centiseconds can include the first decoded
      // frame of the next shot. Reserve one 24 fps frame plus rounding
      // error when holding a still or looping at the cut.
      const end=(f.from||0)+f.secs-(f.timed?0:Math.min(.05,f.secs*.08));
      // timeupdate may arrive a quarter second late. Inspect presentation
      // timestamps and hold the last in-range frame for the actor's loop.
      const guard=time=>{
        if(v.seeking)return;
        if(time>=end-Math.min(.065,f.secs*.18)){
          if(v.loop)v.currentTime=start;
          else {
            v.pause();
            if(time>=end-.005)v.currentTime=Math.max(start,end-.07);
          }
        }else if(time<(f.from||0)-.05)v.currentTime=start;
      };
      if(v.requestVideoFrameCallback){
        v.style.visibility='hidden';
        const frame=(_,meta)=>{
          if(S.photo?.film!==f)return;
          const t=meta.mediaTime;
          v.style.visibility=t<(f.from||0)-.006 || t>=end-.005?'hidden':'';
          if(!v.style.visibility && t>=start-.006 && t<end-.01)
            S.photo.trail?.active?.terrain?.building?.expose(v,t);
          guard(t);
          filmFrame=v.requestVideoFrameCallback(frame);
        };
        filmFrame=v.requestVideoFrameCallback(frame);
      }else v.ontimeupdate=()=>guard(v.currentTime);
    }
  }else if(p.hero?.mixer.period && f.secs){
    v.currentTime=filmPosition(p.hero,f);
  }
  v.play().catch(()=>{});
}
function filmPosition(hero,f){
  const period=hero?.mixer.period;
  const phase=period && f.secs ? Math.min(hero.mixer.time%period,Math.max(0,f.secs-.12)) : 0;
  return filmStart(f)+phase;
}
function keepTime(hero){
  const f=S.photo?.film,e=$('film'),v=e.firstElementChild;
  if(!f || f.still || !hero.mixer.period)return;
  v.loop=false;
  hero.again=()=>{
    if(S.photo?.film!==f || e.hidden || !v.hasAttribute('src'))return;
    v.currentTime=filmStart(f);
    v.play().catch(()=>{});
  };
}
$('bFilm').onclick=()=>{
  const p=S.photo;
  if(!p?.film)return;
  S.noFilm=!$('film').hidden;
  p.pinFilm=!S.noFilm;
  updateFilm(true);canvas.focus();
};

// A world made from a video: the Gaussian place plus its moving character, opened in front of the viewer.
function lightHero(hero) { scene.add(hero.o); S.photo.light = new THREE.HemisphereLight('#fff', '#9a8f80', 2.2); scene.add(S.photo.light); }
function addHero(id, info, actor, fitted) {
  const p=S.photo,trail=p?.trail;
  // A slow first download can finish after we have already crossed into
  // the next place. Keep it with its own cell, without stealing focus.
  if(trail?.mesh && p.id!==id && trail.base.id===id && !trail.base.hero){
    trail.attach(trail.base,fitted ?? new Hero(actor,info.actor,info,trail.zero,trail.base.r),!!fitted);
    trail.base.hero.o.visible=[...trail.allSlots()].some(slot=>slot.cell===trail.base);
    return true;
  }
  if(!p || p.id!==id || p.hero){actor.dispose?.();return false;}
  p.hero=fitted ?? new Hero(actor,info.actor,info,p.eye,p.r);
  if(trail?.mesh){
    trail.attach(trail.active,p.hero,!!fitted);
    if(!$('surveyNote').hidden)placeDetails(true);
    actor.coat?.then(()=>{
      if(S.photo===p && p.id===id && actor.scene.userData.coat && !$('surveyNote').hidden)
        placeDetails(true);
    });
  }else lightHero(p.hero);
  keepTime(p.hero);p.hero.again?.();sfx.chime(2);
  return true;
}
async function enterWorld({ id, ply, info, actor, around, ring, baked, film, signal, sky }) {
  if ($('studio').open) studio.close();

  const at = (S.photo ? S.photo.pos : S.playing ? walker.pos : b2t(...L.start)).clone();
  const eye = at.clone().add(new THREE.Vector3(0, L.eye, 0));
  const r = sky ? meshPlace(sky) : await actors.addSplats([ply], at, renderer, { yaw: 0, eye, grow: info.grow || 1, around, ring, baked });
  if (signal?.aborted) { r.dispose(); actor?.dispose?.(); return; }
  if (!S.playing) { S.fromVillage = false; start(); }
  if (S.photo) leavePhoto(false);
  walker.place(at);
  S.v.set(0, 0, 0);
  S.keys.clear();
  const keep = S.yaw;
  S.yaw = S.pitch = 0;
  const sub = describePlace(info);
  enterPhoto(r, null, sky?placeName(info):info.title, sub);
  Object.assign(S.photo, { yaw: keep, id, eye, sub, info });
  if (actor) addHero(id, info, actor);
  showFilm(film);
  if (id?.startsWith('ex-')) {
    history.replaceState(null, '', '#' + id.slice(3));
    const i = examples.list.findIndex(x => 'ex-' + x.id === id);
    if (i >= 0) examples.select(i);
  }
  else if (id && /^[0-9a-f]{12}$/.test(id)) history.replaceState(null, '', '#local-' + id);
  else if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  updateRoute();
  $('bView').hidden = false;
  label('bBack', S.fromVillage ? '마을로 돌아가기' : '월드 목록으로', 'back');
  if (S.third === undefined) S.third = true;
  S.photo.traveler = new Traveler(walker.free, eye, info);
  if(sky) {
    S.photo.trail=new Landscape({photo:S.photo,walker,renderer,
      stops:route().filter(w=>w.id===id || w.status==='ready'),arrive:arriveByFoot,status:trailStatus});
    smoothY=null;
    $('bMap').hidden=false;
    placeDetails(false);
    updateRoute();
  } else if (S.third && !S.xr) walker.place(S.photo.traveler.spawn(camera.aspect));
  if (!sky && camera.aspect < 1 && info.actor) {
    const [x,,z] = info.actor.track[0];
    S.yaw = .72 * Math.atan2(-x, -z);
    if (S.third && !S.xr) walker.place(S.photo.traveler.spawn(camera.aspect, S.yaw));
  }
  $('bView').setAttribute('aria-pressed', S.third);
  label('bView', S.third ? '1인칭으로' : '여행자 시점', 'person');
  return S.photo;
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
  const sp = (S.photo ? Math.min(1, walker.free.r / 4) * .74 : 1) * (k.has('ShiftLeft') || k.has('ShiftRight') || (S.stick && l > .97) ? 5.2 : 3.0), s = Math.sin(S.yaw), c = Math.cos(S.yaw);
  return [(x * c + z * s) * sp, (z * c - x * s) * sp];
}
function trunks(p) { if (walker.free) return; for (const [x, y, r] of L.trunks) { const dx = p.x - x, dz = p.z + y, d = Math.hypot(dx, dz), m = r + BODY.radius; if (d < m && d > 1e-4) { p.x = x + dx / d * m; p.z = -y + dz / d * m; } } }
function step(dt, vx, vz) { // one simulation step; also what the automatic tests drive
  const k = 1 - Math.exp(-dt * (S.photo && !vx && !vz ? 28 : 13)); S.v.x += (vx - S.v.x) * k; S.v.z += (vz - S.v.z) * k;
  const ox = walker.pos.x, oz = walker.pos.z;
  if ((S.xr && !S.photo?.trail?.mesh) || !S.photo?.trail?.move(dt, S.v.x, S.v.z)) walker.step(dt, S.v.x, S.v.z);
  trunks(walker.pos);
  const d = Math.hypot(walker.pos.x - ox, walker.pos.z - oz); S.bob += d;
  if (S.bob - S.foot > 1.5) { S.foot = S.bob; const p = walker.pos, inT = Math.hypot(p.x - L.cx, p.z + L.cy) < L.R; sfx.foot(inT && p.y > L.z0 + .3 ? 'wood' : -p.z > L.S / 2 + 1 && !inT ? 'grass' : 'stone'); }
}
function common(dt) {
  if (S.photo) { actors.tickSplats(time.value); if (!S.photo.trail || S.xr) S.photo.hero?.update(dt, camera.getWorldPosition(new THREE.Vector3()), S.yaw); for (const m of actors.mixers) m.update(dt); return; }
  moveDoor(dt); story.update(dt, time.value, walker.pos); actors.update(dt, walker.pos); actors.tickSplats(time.value);
  S.eve += Math.sign(S.eveTo - S.eve) * Math.min(Math.abs(S.eveTo - S.eve), dt / 5); world.setEvening(S.eve);
}
// Use the lens that actually drew the character. Camera pitch and a
// shortened shoulder arm can put it inside the image even when the
// walker's compass bearing is outside the original field of view.
// Portrait layouts stack a variable-height film caption above the
// direction marker. Avoid forcing a geometry read on every game frame.
if(typeof ResizeObserver!=='undefined'){
  new ResizeObserver(([entry])=>{
    $('edge').style.setProperty('--film-height',Math.ceil(entry.contentRect.height)+'px');
  }).observe($('cinema'));
}
const guidePoint=new THREE.Vector3();
// Frame the settled pose once. Tracking a moving target every frame
// would feed the camera direction back into the follower's next goal.
function stopLooking(trail){
  trail.actorLook=trail.faceHome=trail.facePitch=null;
}
function lookAtActor(){
  const trail=S.photo?.trail,h=trail?.companion || S.photo?.hero;
  if(!trail?.mesh || !h?.o.visible || S.xr || trail.onDeck)return;
  trail.viewWalk=null;
  if(trail.actorLook){
    const {yaw,pitch}=trail.actorLook;
    trail.actorLook=null;trail.faceHome=yaw;trail.facePitch=pitch;
    canvas.focus({preventScroll:true});
    return;
  }
  const focus=h.o.position.clone();
  if(!S.third && h.eyes?.anchors && h.feet){
    const mesh=h.feet.mesh,point=new THREE.Vector3();
    const eyes=new THREE.Vector3();
    for(const i of h.eyes.anchors)eyes.add(mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld));
    focus.lerp(eyes.multiplyScalar(.5),.68);
  }
  const dir=focus.clone().sub(S.third?walker.pos:trail.localEye);
  const gap=Math.hypot(dir.x,dir.z);
  if(gap<.08)return;
  const frame=S.third?null:actorPortrait(h,trail.localEye,camera,focus);
  const broad=THREE.MathUtils.smoothstep(h.size,.65,2.4);
  trail.actorLook={hero:h,from:walker.pos.clone(),yaw:S.yaw+(trail.pendingYaw||0),
    pitch:S.pitch,frame,broad,follow:h.follow};
  // Leave space beside the hood. The arm still uses its collision and
  // turn-rate limits during this orbit.
  const offset=S.photo.traveler.shoulder*Math.asin(Math.min(.81,(.72+.84*broad)/gap));
  trail.faceHome=frame?.yaw??(Math.atan2(-dir.x,-dir.z)+offset);
  trail.facePitch=frame?.pitch??null;
  canvas.focus({preventScroll:true});
}
$('edge').onclick=$('lookBack').onclick=lookAtActor;
const sightWalk=$('sightWalk');
sightWalk.onclick=()=>{
  const route=S.photo?.trail?.viewWalk;
  if(route?.ready)lookAtActor();
  else if(route)$('bMap').click();
};
function walkingHint(trail,h,dt){
  if(!trail?.mesh || !h?.o.visible || S.xr || trail.onDeck){
    if(trail)trail.viewWalk=null;
    sightWalk.hidden=true;
    return false;
  }
  const route=updateViewWalk(trail,h,dt,L.eye,S.third);
  if(route==='blocked')ui.toast('시야가 가려져 있어요. 조금 돌아서 보세요.');
  if(!route || route==='blocked'){
    sightWalk.hidden=true;
    return false;
  }
  const {to,distance,ready}=route;
  const name=h.follow?'동행':'주인공';
  const text=ready?name+' 보기':(route.next?'굽이까지 ':'보이는 곳 ')+distance.toFixed(1)+' m';
  if(sightWalk.querySelector('span').textContent!==text){
    label(sightWalk,text,ready?'person':'go');
    if(!ready){
      sightWalk.title=text+' · 지도 보기';
      sightWalk.setAttribute('aria-label',sightWalk.title);
    }
  }
  const angle=S.yaw+Math.atan2(to.z-walker.pos.z,to.x-walker.pos.x);
  sightWalk.querySelector('svg').style.transform=ready?'':'rotate('+Math.round(angle*180/Math.PI)+'deg)';
  sightWalk.classList.toggle('ready',ready);
  sightWalk.hidden=false;
  return true;
}
function aside(now,dt) {
  const trail=S.photo?.trail,h=trail?.companion || S.photo?.hero,e=$('edge');
  const back=$('lookBack');
  const hide=!trail?.actorLook || !!S.xr || !!trail?.onDeck;
  if(back.hidden!==hide)back.hidden=hide;
  if(walkingHint(trail,h,dt) || !back.hidden){e.hidden=true;return;}
  if (!h || S.xr || trail?.onDeck || h.o?.visible===false) { e.hidden=true; return; }
  const mesh=!!trail?.mesh;
  const v=guidePoint.copy(mesh?h.o.position:h.pos).applyMatrix4(camera.matrixWorldInverse);
  const half=Math.max(0,-v.z)/camera.projectionMatrix.elements[0];
  const margin=mesh ? h.size*(e.hidden?.26:.13) : Math.max(0,-v.z)*.11;
  // A short animal directly ahead can be completely below eye level.
  // In that case offer the same touch action on the free side of the film.
  const inside=v.z<0 && Math.abs(v.x)<half+margin;
  const height=-v.z/camera.projectionMatrix.elements[5];
  const vertical=mesh && inside && Math.abs(v.y)>height+h.size*(e.hidden?.46:.27);
  const covered=mesh && inside && !vertical && behindCover(trail,h,now);
  e.hidden=inside && !vertical && !covered;
  if(e.hidden)return;
  // Avoid flipping sides on tiny changes of bearing directly behind.
  const left=Math.abs(v.x)<.045 && v.z>0 ? e.classList.contains('l') : v.x<0;
  const direction=vertical?(v.y<0?'down':'up'):'';
  const cls=covered?'l walk cover':vertical?'l walk '+direction:(left?'l':'r')+(mesh?' walk':'');
  if(e.className!==cls)e.className=cls;
  const tag=e.querySelector('span');
  const distance=Math.hypot(h.pos.x-walker.pos.x,h.pos.z-walker.pos.z);
  const label=covered?(h.follow?'동행 찾기':'주인공 찾기'):mesh && h.follow ? '동행 '+Math.max(1,Math.round(distance))+' m' : '주인공';
  const where=vertical?(v.y<0?'아래쪽 ':'위쪽 '):'';
  const title=covered?label+' (F)':mesh?where+label+' 바라보기 (F)':label;
  if(e.disabled===mesh || e.title!==title){
    e.disabled=!mesh;
    tag.textContent=label;
    e.title=title;
    e.setAttribute('aria-label',e.title);
  }
}
let last = 0, smoothY = null, slow = 0;
function frame(now) {
  const raw = (now - last) / 1000, dt = Math.min(.1, raw || 0); last = now;
  if (!L || !S.playing || S.paused && studio?.busy()) return; // leave the graphics card to the models while the dialog is up
  // The comparison is a single still. Keep the frame clock current but
  // don't animate, stream or render the obscured world under the dialog.
  if(!S.xr && $('sceneCompare').open)return;
  if(S.photo?.trail?.viewChange)applyMeshView(S.photo.trail);
  if (S.xr) {
    if(S.photo?.trail?.actorLook)stopLooking(S.photo.trail);
    xr.update(dt);
  }
  else {
    if (!S.manual && !S.paused) { if (walker.free) walker.free.lift = (S.keys.has('Space') ? 1 : 0) - (S.keys.has('KeyC') ? 1 : 0); step(dt, ...wish()); }
    const p = walker.pos; smoothY = smoothY === null || Math.abs(smoothY - p.y) > 1 ? p.y : smoothY + (p.y - smoothY) * (1 - Math.exp(-dt * 16));
    const trail=S.photo?.trail;
    const look=trail?.actorLook;
    if(look && (!look.hero.o.visible || look.follow!==look.hero.follow ||
        look.from.distanceToSquared(p)>.0025 || trail.onDeck))stopLooking(trail);
    if(trail?.faceHome!=null){
      const diff=trail.faceHome-S.yaw-(trail.pendingYaw||0);
      const angle=Math.atan2(Math.sin(diff),Math.cos(diff));
      const amount=3.4*Math.min(dt,.05);
      S.yaw+=THREE.MathUtils.clamp(angle,-amount,amount);
      if(Math.abs(angle)<=amount)trail.faceHome=null;
    }
    if(trail?.facePitch!=null){
      const amount=1.8*Math.min(dt,.05),diff=trail.facePitch-S.pitch;
      S.pitch+=THREE.MathUtils.clamp(diff,-amount,amount);
      if(Math.abs(diff)<=amount)trail.facePitch=null;
    }
    if(S.third && S.photo?.trail?.mesh)S.yaw=S.photo.trail.sweepYaw(p,S.yaw,camera.aspect,dt,L.eye+smoothY-p.y);
    rig.position.set(p.x, smoothY, p.z); camera.position.set(0, L.eye + (reduced || S.photo ? 0 : Math.sin(S.bob * 4.2) * .018 * Math.min(1, S.v.length() / 3)), 0); camera.rotation.set(S.pitch, S.yaw, 0, 'YXZ');
  }
  S.photo?.traveler?.update(dt, walker.pos, S.yaw, camera, S.third && !S.xr);
  let zoom=!S.xr && S.photo?.trail?.mesh
    ? ridgeView(S.photo.trail,camera,walker.pos,S.yaw,S.pitch,S.third,dt,S.third ? S.photo.traveler.zoom??1 : 1) : 1;
  if(!S.xr && S.photo?.trail?.mesh)zoom=portraitLens(S.photo.trail,camera,zoom,dt);
  const film=S.third && !S.xr ? ridgeFilm(S.photo?.trail,camera,walker.pos,S.yaw) : 0;
  if(camera.zoom!==zoom || camera.filmOffset!==film){
    camera.filmOffset=film;camera.zoom=zoom;camera.updateProjectionMatrix();
  }
  common(dt); updateFilm(); pathHint(); walkMap.draw(S.photo?.trail,S.yaw,now); scene.updateMatrixWorld();
  const focus = walker.pos; if (S.photo) time.value += dt; else world.update(dt, focus);
  sfx.update(dt, Math.max(0, Math.abs(focus.z) - L.S / 2), focus.y, S.eve);
  const t = target(), b = $('prompt'); b.hidden = !t; if (t && b.dataset.t !== t.text) { b.dataset.t = t.text; rich(b, (touch ? '' : '[E]') + t.text); }
  if(S.photo?.trail?.mesh){
    const t=S.photo.trail;
    if(S.xr || t.onDeck)t.viewWalk=null;
    if(t.viewWalk || t.walkMark)markViewWalk(t);
  }
  if (S.photo?.trail && (!S.xr || S.photo.trail.mesh)) S.photo.trail.draw(camera, dt, S.yaw);
  else renderer.render(scene, camera);
  if (S.photo?.traveler?.root.visible && !S.xr && !S.photo.trail?.mesh) S.photo.traveler.draw(renderer, camera);
  aside(now,dt);
  // drop resolution when the device cannot keep up
  if (!S.xr && raw > 0 && raw < 1) { slow = slow * .97 + raw * .03; if (slow > .036 && S.quality > .7 && now - (S.qAt || 0) > 2500 && !S.manual) { S.quality = Math.max(.7, S.quality * .82); S.qAt = now; resize(); } }
}

(async () => {
  const check = new Check(); await check.before();
  try {
    resize();
    examples = new Examples(streams);
    const library = examples.init($('films'), $('sFilms'));
    $('homeProgress').hidden = false;
    await world.load(k => { $('bar').style.width = k * 100 + '%'; });
    L = world.L; col.setStatic(world.col); setupDoor(); walker.place(b2t(...L.start));
    story = new Story(scene, L, ui, sfx); story.onDone = () => { S.eveTo = 1; dusk(); }; story.restore();
    actors = new Actors(scene, col, L); await actors.load();
    studio = new Studio({ scene, L, toast: ui.toast, ...streams, updateRoute, session: () => S.photo,
      hasExample: id => examples.list.some(x => x.id === id),
      addFrame(g) { scene.add(g); if (S.photo) { g.visible = false; S.photo.hidden.push(g); } },
      removeFrame(g) { scene.remove(g); if (S.photo) S.photo.hidden = S.photo.hidden.filter(x => x !== g); },
      pause: on => { S.paused = on; if (on) $('preview').pause(); else examples.play(); S.keys.clear(); if (!on && S.playing) canvas.focus(); } }); await studio.init();
    const linked = await library;
    $('homeProgress').hidden = true; $('walk').disabled = false;
    if(!location.hash.startsWith('#local-'))import('../vendor/spark.js').catch(() => {}); // warm the decoder while choosing a scene
    camera.position.set(0, L.eye, 0); world.setEvening(0);
    xr = new XR(app); if (await xr.supported()) $('bVR').hidden = false;
    $('bar').style.width = '100%'; $('start').disabled = false; $('startText').textContent = '마을로 가기';
    renderer.setAnimationLoop(frame);
    sceneReady();
    linked();
    const openLocal = () => {
      const item = studio.list.find(w => '#local-' + w.id === location.hash && (w.scene || w.world));
      if (item && item.id !== S.photo?.id) studio.enter(item);
    };
    addEventListener('hashchange', openLocal);
    openLocal();
    for (const b of document.querySelectorAll('#studio .turns button')) b.onclick = () => { const r = b.closest('.films').querySelector('.row'); r.scrollBy({ left: b.dataset.go * r.clientWidth * .8, behavior: reduced ? 'auto' : 'smooth' }); };
    check.init({ S, start, studio, examples, renderer, scene, camera, inside: () => S.photo?.id, leave: () => leavePhoto(false), pause: on => { S.paused = on; S.keys.clear(); } }).catch(e => { console.error(e); ui.toast('자동 시험을 시작하지 못했어요. ' + e.message); });
    window.valley = { THREE, S, L, world, col, walker, story, actors, app, xr, door, step, common, place, start, studio, examples, check, enterWorld, interact, target, b2t, evening }; // for tests and tinkering in the console
  } catch (e) { console.error(e); fail(location.protocol === 'file:' ? '파일을 직접 열면 브라우저가 3D 데이터를 막습니다.\n앱 메뉴에서 Frame to World를 실행하세요.' : '월드를 불러오지 못했어요.\n새로고침해 보세요. (' + e.message + ')'); }
})();
