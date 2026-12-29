// "Video -> world": talks to studio/server.py on this computer, shows progress, hangs finished worlds in the village
// as woven frames, and turns a finished world (Gaussian scene + animated character) into a place you can walk into.
import * as THREE from 'three';
import { gltf, b2t } from './world.js';
import { splatActor } from './splathero.js';
import { opened, folded } from './around.js';
import { $, label, button } from './ui.js';

const STILL = /\.(jpe?g|jfif|png|webp|heic|heif|bmp|avif|tiff?)$/i;
const api = async (path, opt) => { const r = await fetch('api/' + path, opt); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '서버가 응답하지 않아요.'); return j; };
const BUSY = ['queued', 'running'], poster = w => `api/worlds/${w.id}/picked.jpg?v=${w.poster}`;

export class Studio {
  constructor(app) { this.app = app; this.list = []; this.frames = []; this.ready = false; this.sel = null; this.clicks = []; this.asked = this.nth = this.shown = 0; }

  async init() {
    try { const s = await api('studio'); this.ready = s.studio === 1; this.missing = s.missing; } catch { this.ready = false; }
    $('make').hidden = $('bMake').hidden = false;
    $('make').onclick = $('bMake').onclick = () => this.open();
    $('sClose').onclick = () => this.close(); $('studio').addEventListener('cancel', e => { if (e.target !== $('studio')) return; e.preventDefault(); this.close(); });      // the file chooser's own "cancel" bubbles up to here
    $('sNeed').hidden = this.ready && !this.missing.length; $('sWork').hidden = !this.ready || !!this.missing.length;
    if (!this.ready) $('sNeed').textContent = '내 영상이나 사진으로 새 세계를 만드는 것은 노트북에 설치한 버전에서만 됩니다. 3D로 바꾸는 계산을 노트북의 그래픽카드가 하기 때문이에요.';
    else if (this.missing.length) $('sNeed').textContent = `아직 설치되지 않은 것이 있어요: ${this.missing.join(', ')}. 받아 둔 설치 파일(setup_studio9.sh)을 터미널에서 한 번 더 실행해 주세요.`;
    if (!this.ready) return;
    $('sFile').onchange = e => { if (e.target.files[0]) this.choose(e.target.files[0]); e.target.value = ''; };
    const d = $('sDrop'); d.ondragover = e => { e.preventDefault(); d.classList.add('over'); }; d.ondragleave = () => d.classList.remove('over'); d.ondrop = e => { e.preventDefault(); e.stopPropagation(); d.classList.remove('over'); if (e.dataTransfer.files[0]) this.choose(e.dataTransfer.files[0]); };
    const v = $('sVideo'), im = $('sImage');
    $('sStage').onclick = e => { if (!this.size()[0]) return; const b = this.box(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height; if (x < 0 || y < 0 || x > 1 || y > 1 || this.clicks.length >= 12) return; v.pause(); this.clicks.push([x, y]); this.look(); };
    $('sSeek').oninput = e => { v.pause(); v.currentTime = e.target.value / 1000 * (v.duration || 0); this.clear(); }; $('sRedo').onclick = () => this.clear();
    v.ontimeupdate = () => { if (v.duration) $('sSeek').value = v.currentTime / v.duration * 1000; }; v.onerror = () => { if (v.getAttribute('src')) this.convert(); };
    im.onload = () => this.draw(); im.onerror = () => { if (im.getAttribute('src')) this.convert(); }; v.onloadedmetadata = () => { if (!v.videoWidth) this.convert(); this.draw(); }; new ResizeObserver(() => this.draw()).observe($('sStage'));
    $('sPlay').onclick = () => { if (v.paused) { this.clear(); v.play(); } else v.pause(); }; v.onplay = v.onpause = () => label('sPlay', v.paused ? '재생' : '멈춤', v.paused ? 'play' : 'pause');
    $('sGo').onclick = () => this.make('clicked'); $('sAuto').onclick = () => this.make('auto'); $('sLand').onclick = () => this.make('land'); $('sBack').onclick = () => { const s = this.sel; this.show(null); if (s?.fresh) this.act(s, null); };      // a file that was only converted for looking at is not kept
    this.tries(); await this.refresh(); this.poll();
  }

  async tries() { // films that come with the program, to try the whole thing without looking for a video first
    let L = []; try { L = await fetch('films/films.json').then(r => r.ok ? r.json() : []); } catch { } const el = $('sTry'); el.hidden = !L.length;
    el.querySelector('.row').replaceChildren(...L.map(x => {
      const b = document.createElement('button'), v = document.createElement('video'), t = document.createElement('b'), s = document.createElement('span'); const still = STILL.test(x.file); b.className = 'film'; b.title = x.credit || x.title; if (still) v.poster = x.file; else Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'metadata', src: x.file }); t.textContent = x.title; s.textContent = still ? '이 사진 쓰기' : '이 영상 쓰기'; b.append(v, t, s);
      if (!still) { b.onpointerenter = b.onfocus = () => v.play().catch(() => { }); b.onpointerleave = b.onblur = () => v.pause(); }
      b.onclick = async () => { b.disabled = true; try { const r = await fetch(x.file); if (!r.ok) throw new Error('예제를 읽지 못했어요.'); this.choose(new File([await r.blob()], x.title + x.file.match(/\.\w+$/)[0], { type: still ? 'image/jpeg' : 'video/mp4' })); if (x.credit) this.note('원본: ' + x.credit, true); } catch (e) { this.note(e.message); } finally { b.disabled = false; } }; return b;
    }));
  }

  open() { const d = $('studio'); document.exitPointerLock?.(); this.app.pause(true); if (!d.open) d.showModal(); if (this.ready) this.refresh(); }
  close() { $('sVideo').pause(); $('studio').close(); this.app.pause(false); }
  busy() { return this.list.some(w => w.status === 'running'); }
  note(t, fine = false) { $('sNote').textContent = t || ''; $('sNote').classList.toggle('fine', fine); }
  size() { const v = $('sVideo'), i = $('sImage'); return this.sel?.still ? [i.naturalWidth, i.naturalHeight] : [v.videoWidth, v.videoHeight]; }
  box() { const [W, H] = this.size(), s = $('sStage').getBoundingClientRect(), k = Math.min(s.width / W, s.height / H), w = W * k, h = H * k; return { left: s.left + (s.width - w) / 2, top: s.top + (s.height - h) / 2, width: w, height: h, x: (s.width - w) / 2, y: (s.height - h) / 2 }; }
  clear() { this.clicks = []; this.shape = null; this.asked++; this.draw(); }
  draw() { // the clicks, and the outline of what they select
    const s = $('sOver'), [W, H] = this.size(); this.hint(); if (!W) { s.replaceChildren(); return; }
    const b = this.box(); Object.assign(s.style, { left: b.x + 'px', top: b.y + 'px', width: b.width + 'px', height: b.height + 'px' }); s.setAttribute('viewBox', `0 0 ${W} ${H}`); const px = W / Math.max(1, b.width);
    s.innerHTML = (this.shape?.lines || []).map(l => `<polygon points="${l.map(([x, y]) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`).join(' ')}" stroke-width="${3 * px}"/>`).join('') + this.clicks.map(([x, y]) => `<circle cx="${x * W}" cy="${y * H}" r="${6 * px}" stroke-width="${2 * px}"/>`).join('');
  }
  hint() {
    const n = this.clicks.length, s = this.shape; $('sGo').disabled = !n; $('sRedo').hidden = !n;
    $('sTip').textContent = this.turning ? '이 컴퓨터에서 볼 수 있게 바꾸는 중이에요.' : !n ? this.sel?.still ? '움직이게 할 주인공을 눌러 주세요.' : '주인공이 크고 또렷하게 나온 장면에서 멈추고, 주인공을 눌러 주세요.' : s === 'wait' ? '어디까지가 주인공인지 보고 있어요.' : s?.lines ? (s.lines.length ? '노란 선 안이 주인공이에요. 빠진 곳이 있거나 너무 넓게 잡혔으면 주인공의 다른 곳도 눌러 주세요. ' : '여기서는 찾지 못했어요. 다른 곳을 눌러 주세요. ') + (s.lines.length ? s.note : '') : '이 주인공으로 만들까요?';
  }
  async look() { // ask the server what these clicks select; everything still works without an answer
    const v = $('sVideo'), n = ++this.asked; this.shape = 'wait'; this.draw(); let r = null;
    try {
      const im = $('sImage'), [W, H] = this.size(), from = this.sel.still ? im : v; if (!this.sel.still && v.seeking) await new Promise(ok => v.addEventListener('seeked', ok, { once: true })); if (n !== this.asked) return;
      const k = Math.min(1, 1280 / Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k); c.getContext('2d').drawImage(from, 0, 0, c.width, c.height);
      r = await api('look', { method: 'POST', body: JSON.stringify({ image: c.toDataURL('image/jpeg', .92).split(',')[1], points: this.clicks }) });
    } catch (e) { console.warn('look', e.message); }
    if (n === this.asked) { this.shape = r; this.draw(); }
  }

  show(sel) { // null = list, otherwise the picker for one uploaded or finished video or photo
    this.sel = sel; this.turning = false; this.clear(); $('sPick').hidden = !sel; $('sHome').hidden = !!sel; $('sFilms').classList.toggle('off', !!sel); this.note(''); const v = $('sVideo'), im = $('sImage'), still = !!sel?.still; v.hidden = still; im.hidden = !still; $('sCtl').hidden = still;
    v.pause(); if (sel && !still) { v.src = sel.url; v.load(); $('sSeek').value = 0; } else { v.removeAttribute('src'); v.load(); } if (still) im.src = sel.url; else im.removeAttribute('src'); if (sel) api('look', { method: 'POST', body: '{}' }).catch(() => { });
  }
  media(f) { return this.ready && !this.missing.length && (/^(video|image)\//.test(f.type) || STILL.test(f.name) || /\.(mp4|mov|m4v|webm|mkv|avi|wmv|flv|mpe?g|m?ts|3gp|gif)$/i.test(f.name)); }
  choose(file) { this.show({ file, url: URL.createObjectURL(file), still: STILL.test(file.name) || /^image\/(?!gif)/.test(file.type) }); if (/\.gif$/i.test(file.name)) this.convert(); }
  // The browser cannot show this format (an iPhone film or photo, an old AVI, a GIF): the server makes a copy that it can.
  async convert() {
    const s = this.sel; if (!s || s.made || this.turning) return; this.turning = true; this.draw(); for (const b of ['sGo', 'sAuto', 'sLand']) $(b).disabled = true;
    try { const id = await this.upload(s), r = await api(`worlds/${id}/preview`, { method: 'POST', body: '{}' }); if (this.sel !== s) return; this.show({ id, made: true, fresh: true, still: r.still, url: `api/worlds/${id}/${r.file}` }); }
    catch (e) { if (this.sel === s) { this.turning = false; this.draw(); this.note(e.message); } } finally { $('sAuto').disabled = $('sLand').disabled = false; this.hint(); }
  }
  async upload(s) {
    if (!s.id) s.id = (await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('POST', 'api/worlds?name=' + encodeURIComponent(s.file.name)); x.upload.onprogress = e => this.note(`파일을 옮기는 중 ${Math.round(e.loaded / e.total * 100)}%`, true); x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { } x.status < 300 ? ok(j) : no(new Error(j.error || '올리지 못했어요.')); }; x.onerror = () => no(new Error('서버와 연결이 끊겼어요.')); x.send(s.file); })).id; this.note(''); return s.id;
  }

  async make(how) { // clicked: with this character, auto: find one, land: the place alone
    const s = this.sel, v = $('sVideo'), body = how === 'clicked' ? { clicks: this.clicks, time: s.still ? 0 : v.currentTime, lines: this.shape?.lines || [] } : how === 'land' ? { land: true, time: s.still ? 0 : v.currentTime } : {};
    for (const b of ['sGo', 'sAuto', 'sLand']) $(b).disabled = true;
    try { const id = await this.upload(s); await api(`worlds/${id}/start`, { method: 'POST', body: JSON.stringify(body) }); this.show(null); await this.refresh(); } catch (e) { this.note(e.message); } finally { $('sAuto').disabled = $('sLand').disabled = false; this.hint(); }
  }

  async refresh() {
    const n = ++this.nth; let list; try { list = await api('worlds'); } catch (e) { this.note(e.message); return; }
    if (n < this.shown) return; this.shown = n; this.news(this.list, list); this.list = list;      // an older answer may arrive after a newer one
    const ul = $('sList'), old = new Map([...ul.children].map(li => [li.dataset.id, li]));
    $('sEmpty').hidden = this.list.length > 0;
    this.list.forEach((w, i) => {
      let li = old.get(w.id); old.delete(w.id);
      if (!li) { li = document.createElement('li'); li.dataset.id = w.id; li.innerHTML = '<div class="pic"></div><div class="txt"><b></b><p></p><i class="bar"><i></i></i></div><div class="act"></div>'; }
      if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);
      li.querySelector('b').textContent = w.title; const p = w.progress || 0, busy = BUSY.includes(w.status);
      li.querySelector('p').textContent = w.status === 'failed' ? w.error : busy ? `${w.message} (${Math.round(p * 100)}%)` : w.status === 'ready' ? `${Math.max(1, Math.round(w.seconds / 60))}분 만에 완성했어요.${w.note ? ' ' + w.note : ''}` : w.status === 'stopped' ? '멈춰 있어요' : '아직 시작하지 않았어요';
      li.querySelector('.bar').hidden = !busy; li.querySelector('.bar i').style.width = p * 100 + '%'; li.classList.toggle('bad', w.status === 'failed');
      const pic = li.querySelector('.pic'); if (li.dataset.p !== String(w.poster)) { li.dataset.p = w.poster; pic.style.backgroundImage = w.poster ? `url(${poster(w)})` : ''; }
      const acts = [w.world || w.scene ? ['들어가기', () => this.enter(w), { main: 1 }] : null, ['failed', 'stopped'].includes(w.status) ? ['이어서 하기', () => this.act(w, 'resume'), {}] : null, w.old ? ['더 좋게 만들기', () => this.act(w, 'better'), {}] : null, busy ? ['멈추기', () => this.act(w, 'stop'), {}] : null, !busy && w.video ? [w.still ? '주인공 다시 고르기' : '장면 다시 고르기', () => this.show({ id: w.id, still: w.still, made: !!w.preview, url: `api/worlds/${w.id}/${w.preview || w.video}` }), { ic: 'redo', only: 1 }] : null, !busy ? [this.del === w.id ? '정말 지우기' : '지우기', () => { if (this.del === w.id) this.act(w, null); else { this.del = w.id; this.refresh(); setTimeout(() => { this.del = null; this.refresh(); }, 4000); } }, this.del === w.id ? {} : { ic: 'bin', only: 1 }] : null].filter(Boolean);
      const key = acts.map(a => a[0]).join(); if (li.dataset.k !== key) { li.dataset.k = key; li.querySelector('.act').replaceChildren(...acts.map(([t, , o]) => button(t, o))); }
      [...li.querySelector('.act').children].forEach((b, k) => { b.onclick = acts[k][1]; });
    });
    old.forEach(li => li.remove()); this.hang();
  }
  async act(w, what) { try { what ? await api(`worlds/${w.id}/${what}`, { method: 'POST', body: '{}' }) : await api(`worlds/${w.id}`, { method: 'DELETE' }); } catch (e) { this.note(e.message); } this.refresh(); }
  poll() { setInterval(() => { if (this.list.some(w => BUSY.includes(w.status))) this.refresh(); }, 2500); }
  news(before, now) { // tell the player what changed since the last look, whoever asked for it
    for (const w of now) {
      const o = before.find(x => x.id === w.id), here = this.app.inside() === w.id; if (!o) continue;
      if (!o.hero && w.hero && here) this.join(w); else if (o.status !== 'ready' && w.status === 'ready' && !here) this.app.toast(`"${w.title}" 세계가 완성됐어요. 강변에 걸린 천으로 다가가 보세요.`); else if (o.status !== 'failed' && w.status === 'failed') this.app.toast(`"${w.title}" 세계를 만들다 멈췄어요. ${w.error}`);
    }
  }

  hang() { // up to six newest worlds, on the house ends along the riverside
    const L = this.app.L, spots = [-3.4, 3.4, -5.6, 5.6, -7.8, 7.8], want = this.list.filter(w => w.poster && (w.world || w.scene)).slice(0, 6);
    const key = want.map(w => w.id + w.poster).join(); if (this.hung === key) return; this.hung = key;
    this.frames.forEach(f => { this.app.scene.remove(f.g); f.tex.dispose(); }); this.frames = want.map((w, i) => {
      const g = new THREE.Group(), tex = new THREE.TextureLoader().load(poster(w)); tex.colorSpace = THREE.SRGBColorSpace;
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.05, 12, 6), new THREE.MeshBasicMaterial({ map: tex })), wood = new THREE.MeshLambertMaterial({ color: '#6b4a30' }), trim = new THREE.MeshLambertMaterial({ color: ['#c8374a', '#2f7f8c', '#e39b2d', '#5b4a8a'][i % 4] });
      const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
      cloth.position.z = .05; g.add(cloth); add(new THREE.PlaneGeometry(1.9, 1.25), trim, 0, 0, .03); add(new THREE.CylinderGeometry(.045, .045, 2.15, 10).rotateZ(Math.PI / 2), wood, 0, .68, .05); add(new THREE.CylinderGeometry(.03, .03, 1.95, 10).rotateZ(Math.PI / 2), wood, 0, -.66, .05);
      for (let k = 0; k < 13; k++) add(new THREE.ConeGeometry(.045, .16, 5).rotateX(Math.PI), trim, -.84 + k * .14, -.76, .05);
      g.position.copy(b2t(spots[i], L.y_prom + .09, 1.62)); g.rotation.y = Math.PI; this.app.scene.add(g); return { g, tex, w, at: g.position };
    });
  }
  near(eye, see) { const f = this.frames.find(f => see(f.at, 3.6)); return f ? { text: `"${f.w.title}" 세계로 들어가기`, run: () => this.enter(f.w) } : null; }

  async join(w) { // the character arrived while the player was already looking around its place
    let ok = false; try { const base = `api/worlds/${w.id}/`, info = await fetch(base + 'world.json', { cache: 'no-store' }).then(r => r.json()); ok = !!info.actor && this.app.addHero(w.id, info, await actorOf(base, info.actor)); } catch (e) { console.error(e); }
    this.app.toast(ok ? '주인공이 나타났어요!' : '주인공이 완성됐어요. 마을로 돌아갔다가 다시 들어와 보세요.');
  }

  async enter(w) {
    if (this.entering) return; this.entering = true; w = this.list.find(x => x.id === w.id) || w;      // a frame on a wall may be older than the world behind it
    const say = t => { this.note(t); this.app.toast(t); }; say('세계를 펼치고 있어요.');
    try {
      const base = `api/worlds/${w.id}/`, info = w.world ? await fetch(base + 'world.json', { cache: 'no-store' }).then(r => r.json()) : { eye: 1.6, title: w.title, actor: null };
      const r = await fetch(base + 'scene/scene.ply'); if (!r.ok) throw new Error('3D 공간 파일을 읽지 못했어요.');
      const ply = new File([await r.blob()], 'scene.ply'), actor = info.actor ? await actorOf(base, info.actor) : null; let around = null, ring = null;
      try { // everything that lies outside the film's frame
        const a = await fetch(base + 'around/around.json', { cache: 'no-store' }); if (a.ok) { const d = await a.json(); around = await opened(d, base + 'around/' + d.pano, info.grow); if (d.ring) { const q = await fetch(base + 'around/' + d.ring); if (q.ok) ring = new File([await q.blob()], 'ring.spz'); } }
      } catch (e) { console.warn('around', e); } around ||= await folded(base + 'plate_full.png', info.fov || 45, info.grow).catch(() => null);
      if ($('studio').open) this.close(); await this.app.enterWorld({ id: w.id, ply, info, actor, around, ring, film: w.video && (w.still ? { still: true, src: base + (w.preview || w.video) } : { src: base + (w.preview || w.video), from: info.film?.[0] || 0, secs: info.film?.[1] || 0 }) });
      if (!actor && this.list.find(x => x.id === w.id)?.hero && this.app.inside() === w.id) this.join(w);      // it was finished while the place was loading
    } catch (e) { console.error(e); say(e.message || '이 세계를 열지 못했어요.'); } finally { this.entering = false; }
  }
}

// The character: made of splats when the newer steps have run, otherwise the painted model.
async function actorOf(base, a) {
  if (a.splats) try { const r = await fetch(base + a.splats, { cache: 'no-store' }); if (r.ok) return await splatActor(await r.json()); } catch (e) { console.warn('splat hero', e); }
  return gltf.loadAsync(base + a.file);
}

// The character of a video world: replays its motion along the path it took in the video, swims back when the clip ends,
// and can be asked to come along with the player.
export class Hero {
  constructor(g, a, info, eye, place) {
    this.a = a; this.fps = info.fps || 12; this.eye = eye.clone(); this.o = new THREE.Group(); const s = a.scale; g.scene.scale.setScalar(s); g.scene.rotation.y = a.yaw; this.o.add(g.scene); if (a.shade) this.shadow = place?.spot?.();
    if (!g.splat) g.scene.traverse(m => { if (m.isMesh) { m.frustumCulled = false; for (const k of [].concat(m.material)) { if (k.map) { k.emissiveMap = k.map; k.emissive = new THREE.Color('#fff'); k.emissiveIntensity = .78; k.color.setScalar(.35); k.map.anisotropy = 8; } } } });
    this.mixer = g.player || new THREE.AnimationMixer(g.scene); this.dispose = () => g.dispose?.(); const c = g.animations[0]; this.clip = c; if (c && !g.splat) { const act = this.mixer.clipAction(c); act.setLoop(THREE.LoopPingPong, Infinity).play(); this.mixer.update(0); }
    g.scene.updateMatrixWorld(true); this.size = (g.splat ? g.size.clone().multiplyScalar(s) : new THREE.Box3().setFromObject(g.scene, true).getSize(new THREE.Vector3())).length() / 1.7; this.path = a.track.map(p => new THREE.Vector3(...p).add(eye));
    let len = 0; for (let i = 1; i < this.path.length; i++) len += this.path[i].distanceTo(this.path[i - 1]); this.len = len; this.span = Math.max(.1, (this.path.length - 1) / this.fps); this.t = 0; this.turn = 0; this.follow = false; this.pos = this.path[0].clone(); this.o.position.copy(this.pos);
    const d = this.path.at(-1).clone().sub(this.path[0]); this.moves = d.length() > .35 * this.size; this.dir = Math.atan2(d.x, d.z);
  }
  at(k) { const f = Math.min(1, Math.max(0, k)) * (this.path.length - 1), i = Math.min(this.path.length - 2, Math.floor(f)); return this.path.length < 2 ? this.path[0].clone() : this.path[i].clone().lerp(this.path[i + 1], f - i); }
  update(dt, player, yaw) {
    const round = Math.floor(this.mixer.time / this.mixer.period); this.mixer.update(dt); if (Math.floor(this.mixer.time / this.mixer.period) !== round && this.mixer.period) this.again?.(); const ease = 1 - Math.exp(-dt * 3); let want = 0, to;
    if (this.follow) {
      const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), side = new THREE.Vector3(-f.z, 0, f.x); to = player.clone().addScaledVector(f, Math.max(1.3, this.size * 1.5)).addScaledVector(side, .35 * this.size); to.y += Math.sin(this.t * 1.3) * .06; this.t += dt;
      const v = to.clone().sub(this.pos), l = v.length(); this.pos.addScaledVector(v, Math.min(1, dt * Math.min(1.6, 3 / Math.max(.5, l)))); want = l > .5 ? Math.atan2(v.x, v.z) - this.dir : yaw; if (!this.moves) want = Math.atan2(player.x - this.pos.x, player.z - this.pos.z) - Math.atan2(this.eye.x - this.path[0].x, this.eye.z - this.path[0].z);
    } else {
      this.t += dt; const P = this.mixer.period; let k, back, u = 0;
      if (P) { const n = Math.floor(this.mixer.time / P), x = this.mixer.time - n * P; k = Math.min(1, x / this.span); u = Math.max(0, x - this.span) / Math.max(.001, P - this.span); back = this.moves && n % 2 > 0; to = this.at(back ? 1 - k : k); if (!this.moves && u) to.lerp(this.path[0], u * u * (3 - 2 * u)); if (back) k += 1; else if (this.moves && u) want = Math.PI; }      // every round the film begins again too; one that walks away turns round at the end and walks back
      else { const T = this.span * 2; k = (this.t % T) / this.span; back = k > 1; to = this.at(back ? 2 - k : k); }
      if (back && this.moves) { const u = Math.sin((k - 1) * Math.PI); to.addScaledVector(to.clone().sub(this.eye).normalize(), u * this.size * (P ? .22 : .5)); want = P && k >= 2 ? 0 : Math.PI; }   // comes back a little farther away
      this.pos.lerp(to, 1 - Math.exp(-dt * 6));
    }
    const d = Math.atan2(Math.sin(want - this.turn), Math.cos(want - this.turn)); this.turn += d * ease; this.o.position.copy(this.pos); this.o.rotation.y = this.turn;
    if (this.shadow) { // stays on the ground under the feet, fades when the character leaves it
      const { at, r } = this.a.shade, s = this.a.scale, up = this.pos.y - this.path[0].y, a = this.turn + this.a.yaw, p = new THREE.Vector3(at[0] * s, 0, at[2] * s).applyAxisAngle(new THREE.Vector3(0, 1, 0), a).add(this.pos); p.y = this.path[0].y + at[1] * s;
      this.shadow(p, a, r[0] * s, r[1] * s, Math.max(0, 1 - Math.max(0, Math.abs(up) - .25 * this.size) / (.4 * this.size)));
    }
  }
}
