// "Video -> world": talks to studio/server.py on this computer, shows progress, hangs finished worlds in the village
// as woven frames, and turns a finished world (Gaussian scene + animated character) into a place you can walk into.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {nextTask} from './preparation.js';
import {restoreEnds} from './rockflank.js';
import {completeCoat} from './coat.js';
import {fitEyes,poseEyes} from './eyes.js';
import {indexLegMeshes} from './legfield.js';
import { loadSky } from './sky-texture.js';
import { gltf, b2t } from './world.js';
import { splatActor } from './splathero.js';
import { opened, folded } from './around.js';
import { $, label, button } from './ui.js';

const STILL = /\.(jpe?g|jfif|png|webp|heic|heif|bmp|avif|tiff?)$/i;
const api = async (path, opt) => { const r = await fetch('api/' + path, opt); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '서버가 응답하지 않아요.'); return j; };
const BUSY = ['queued', 'running'], poster = w => `api/worlds/${w.id}/picked.jpg?v=${w.poster}`;

// The legacy overlay is optional. A stale calibration or a broken
// contour must leave the whole original lake walk usable.
function lakeStones(data,items){
  const v=data.vertical,c=v?.camera;
  const numbers=(a,n)=>Array.isArray(a) && a.length===n && a.every(Number.isFinite);
  if(!v?.snow || !c || data.biome!=='snow' || !Array.isArray(items) ||
      !items.length || items.length>12 || !Array.isArray(v.models) ||
      v.models.length!==2 || !v.models.every(m=>numbers(m,2)))return false;
  const columns=new Set();
  return items.every(item=>{
    const {depth,profile,foot,shifts,color,clipped}=item??{};
    if(!Number.isFinite(depth) || depth<=2 || depth>=10 || !numbers(shifts,2) ||
       !numbers(color,3) || !color.every(n=>n>=0 && n<=255) || !Number.isFinite(foot) ||
       foot>=c.height || ![-1,0,1].includes(clipped) || !Array.isArray(profile) ||
       profile.length<2 || profile.length>21 || !profile.every((p,i)=>numbers(p,2) &&
         p[0]>=0 && p[0]<c.width && p[1]>.67*c.height && p[1]<foot &&
         (!i || p[0]>profile[i-1][0])))return false;
    const key=profile[0][0]+','+foot;
    if(columns.has(key))return false;
    columns.add(key);
    const y=c.eye-(foot-c.height*.5)*depth/c.fy;
    return Math.abs(y+.044)<=.136 && v.models.every(([scale,offset],i)=>
      Math.abs(scale/(shifts[i]-offset)-depth)<depth*.015);
  });
}

// Accept only the missing shaft that the local solver measured. A cached
// patch must never replace a later survey, a different post or its wires.
function restorePosts({rail,frames},near){
  const numbers=(a,n)=>Array.isArray(a) && a.length===n && a.every(Number.isFinite);
  if(!near || rail?.method!=='oblique' || rail.postVersion || rail.camera?.basis ||
     !numbers(near.frames,2) || near.frames[0]===near.frames[1] || !Array.isArray(near.posts) ||
     !near.frames.every(n=>Number.isInteger(n) && n>=0 && !frames.includes(n)))return false;
  let changed=false;
  for(const patch of near.posts){
    const {pixel,prior,fields}=patch??{};
    if(!numbers(pixel,3) || !numbers(prior,3))continue;
    const post=rail.anchors.find(q=>q.pixel.every((v,i)=>v===pixel[i]));
    if(!post || post.contact || post.checks.length>=2 ||
       ![post.x,post.z,post.height].every((v,i)=>prior[i]===v))continue;
    const {postFrames,checks,contact,x,z,height,lean,ties}=fields??{};
    if(!numbers(postFrames,3) || ![frames[0],...near.frames].every((n,i)=>postFrames[i]===n) ||
       !Array.isArray(checks) || checks.length!==2 || !checks.every(q=>numbers(q,2)) ||
       !numbers(contact?.rows,3) || !Array.isArray(contact.shape) || contact.shape.length!==10 ||
       !contact.shape.every(q=>numbers(q,4) && q[2]>0 && q[2]<=.2 && [0,2,3].includes(q[3])) ||
       ![x,z,height,lean,contact.u,contact.y].every(Number.isFinite) ||
       Math.abs(x-post.x)>Math.max(.055,post.radius) || z!==post.z || height<.68 || height>2.1 ||
       (post.ties && (!numbers(ties,rail.levels.length) ||
         !ties.every((v,i)=>v>=.055 && v<=.968 && (!i || v>ties[i-1])))))continue;
    Object.assign(post,{x,z,height,lean,contact,postFrames,checks,tracked:true});
    if(post.ties)post.ties=ties;
    delete post.tieOrigin;
    changed=true;
  }
  return changed;
}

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
    $('sGo').onclick = () => this.make('clicked'); $('sJourney').onclick = () => this.make('journey'); $('sAuto').onclick = () => this.make('auto'); $('sLand').onclick = () => this.make('land'); $('sBack').onclick = () => { const s = this.sel; this.show(null); if (s?.fresh) this.act(s, null); };      // a file that was only converted for looking at is not kept
    this.tries(); await this.refresh(); this.poll();
  }

  async tries() { // films that come with the program, to try the whole thing without looking for a video first
    let L = []; try { L = await fetch('films/films.json').then(r => r.ok ? r.json() : []); } catch { } const el = $('sTry'); el.hidden = !L.length;
    el.querySelector('.row').replaceChildren(...L.map(x => {
      const b = document.createElement('button'), v = document.createElement('video'), t = document.createElement('b'), s = document.createElement('span'); const still = STILL.test(x.file); b.className = 'film'; b.title = x.credit || x.title; if (still) v.poster = x.file; else Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'none', src: x.file }); t.textContent = x.title; s.textContent = still ? '이 사진 쓰기' : '이 영상 쓰기'; b.append(v, t, s);
      if (!still) {
        const movie = x.file.split('/').pop().split('.')[0];
        const id = movie === 'fish' ? 'reef' : movie;
        if (this.app.hasExample(id)) v.poster = 'examples/' + id + '/poster.jpg';
        else v.preload = 'metadata';
        b.onpointerenter = b.onfocus = () => v.play().catch(() => { }); b.onpointerleave = b.onblur = () => v.pause(); }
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
    const n = this.clicks.length, s = this.shape, busy = !!this.sel?.sending || this.turning;
    for (const id of ['sAuto', 'sJourney', 'sLand']) $(id).disabled = busy;
    $('sBack').disabled = !!this.sel?.sending;
    $('sGo').disabled = busy || !n; $('sRedo').hidden = !n;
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
    this.sel = sel; this.turning = false; this.clear(); $('sPick').hidden = !sel; $('sHome').hidden = !!sel; $('sFilms').classList.toggle('off', !!sel); this.note(''); const v = $('sVideo'), im = $('sImage'), still = !!sel?.still; v.hidden = still; im.hidden = !still; $('sCtl').hidden = still; $('sJourney').hidden = still || !!(sel?.id && !sel?.fresh);
    v.pause(); if (sel && !still) { v.src = sel.url; v.load(); $('sSeek').value = 0; } else { v.removeAttribute('src'); v.load(); } if (still) im.src = sel.url; else im.removeAttribute('src'); if (sel) api('look', { method: 'POST', body: '{}' }).catch(() => { });
  }
  media(f) { return this.ready && !this.missing.length && (/^(video|image)\//.test(f.type) || STILL.test(f.name) || /\.(mp4|mov|m4v|webm|mkv|avi|wmv|flv|mpe?g|m?ts|3gp|gif)$/i.test(f.name)); }
  choose(file) { this.show({ file, url: URL.createObjectURL(file), still: STILL.test(file.name) || /^image\/(?!gif)/.test(file.type) }); if (/\.gif$/i.test(file.name)) this.convert(); }
  // The browser cannot show this format (an iPhone film or photo, an old AVI, a GIF): the server makes a copy that it can.
  async convert() {
    const s = this.sel; if (!s || s.made || s.sending || this.turning) return; this.turning = true; this.draw();
    try { const id = await this.upload(s), r = await api(`worlds/${id}/preview`, { method: 'POST', body: '{}' }); if (this.sel !== s) return; this.show({ id, made: true, fresh: true, still: r.still, url: `api/worlds/${id}/${r.file}` }); }
    catch (e) { if (this.sel === s) { this.turning = false; this.draw(); this.note(e.message); } }
  }
  async upload(s) {
    if (!s.id) s.id = (await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('POST', 'api/worlds?name=' + encodeURIComponent(s.file.name)); x.upload.onprogress = e => this.note(`파일을 옮기는 중 ${Math.round(e.loaded / e.total * 100)}%`, true); x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { } x.status < 300 ? ok(j) : no(new Error(j.error || '올리지 못했어요.')); }; x.onerror = () => no(new Error('서버와 연결이 끊겼어요.')); x.send(s.file); })).id; this.note(''); return s.id;
  }

  async make(how) { // clicked: with this character, auto: find one, land: the place alone
    const s = this.sel;
    if (!s || s.sending || this.turning) return;
    const v = $('sVideo'), body = how === 'clicked' ? { clicks: this.clicks, time: s.still ? 0 : v.currentTime, lines: this.shape?.lines || [] } : how === 'land' ? { land: true, time: s.still ? 0 : v.currentTime } : {};
    s.sending = true;
    this.hint();
    try { const id = await this.upload(s); const journey = how === 'journey';
      if (journey && this.sel === s) this.note('영상에서 서로 다른 장면을 찾고 있어요.', true);
      const result = await api(`worlds/${id}/${journey ? 'journey' : 'start'}`, { method: 'POST', body: JSON.stringify(body) });
      if (this.sel === s) this.show(null);
      await this.refresh();
      if (journey && !this.sel) this.note(result.ids.length === 1 ? '한 장면을 찾았어요. 세계를 만들고 있어요.' : `${result.ids.length}개 장면을 순서대로 만들고 있어요. 완성된 세계부터 연결돼요.`, true);
    } catch (e) {
      if (this.sel === s) this.note(e.message);
    } finally {
      s.sending = false;
      this.hint();
    }
  }

  async refresh() {
    const n = ++this.nth; let list; try { list = await api('worlds'); } catch (e) { this.note(e.message); return; }
    if (n < this.shown) return; this.shown = n; this.news(this.list, list); this.list = list; this.app.updateRoute();      // an older answer may arrive after a newer one
    const latest=list.find(w=>w.mesh && w.status==='ready');
    const first=latest?.route ? list.find(w=>w.route===latest.route && w.stop===0 && w.mesh && w.status==='ready') || latest : latest;
    const roam=$('roam');
    roam.hidden=!first;
    if(first){
      roam.title=first.title;
      roam.onclick=()=>this.enter(first);
    }else roam.onclick=null;
    const ul = $('sList'), old = new Map([...ul.children].map(li => [li.dataset.id, li]));
    $('sEmpty').hidden = this.list.length > 0;
    this.list.forEach((w, i) => {
      let li = old.get(w.id); old.delete(w.id);
      if (!li) { li = document.createElement('li'); li.dataset.id = w.id; li.innerHTML = '<div class="pic"></div><div class="txt"><b></b><p></p><i class="bar"><i></i></i></div><div class="act"></div>'; }
      if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);
      li.querySelector('b').textContent = w.title; const p = w.progress || 0, busy = BUSY.includes(w.status);
      li.querySelector('p').textContent = w.status === 'failed' ? w.error : busy ? `${w.message} (${Math.round(p * 100)}%)` : w.status === 'ready' ? `${w.mesh ? '3D 산책 · ' : ''}${Math.max(1, Math.round(w.seconds / 60))}분 만에 완성했어요.${w.note ? ' ' + w.note : ''}` : w.status === 'stopped' ? '멈춰 있어요' : '아직 시작하지 않았어요';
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
      if (!o.hero && w.hero && here) this.join(w); else if (o.status !== 'ready' && w.status === 'ready' && !here) this.app.toast(`"${w.title}" 세계가 완성됐어요. 내 세계에서 들어갈 수 있어요.`); else if (o.status !== 'failed' && w.status === 'failed') this.app.toast(`"${w.title}" 세계를 만들다 멈췄어요. ${w.error}`);
    }
  }

  hang() { // up to six newest worlds, on the house ends along the riverside
    const L = this.app.L, spots = [-3.4, 3.4, -5.6, 5.6, -7.8, 7.8], want = this.list.filter(w => w.poster && (w.world || w.scene)).slice(0, 6);
    const key = want.map(w => w.id + w.poster).join(); if (this.hung === key) return; this.hung = key;
    this.frames.forEach(f => { this.app.removeFrame(f.g); f.g.traverse(m => { m.geometry?.dispose(); m.material?.dispose(); }); f.tex.dispose(); }); this.frames = want.map((w, i) => {
      const g = new THREE.Group(), tex = new THREE.TextureLoader().load(poster(w)); tex.colorSpace = THREE.SRGBColorSpace;
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.05, 12, 6), new THREE.MeshBasicMaterial({ map: tex })), wood = new THREE.MeshLambertMaterial({ color: '#6b4a30' }), trim = new THREE.MeshLambertMaterial({ color: ['#c8374a', '#2f7f8c', '#e39b2d', '#5b4a8a'][i % 4] });
      const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
      cloth.position.z = .05; g.add(cloth); add(new THREE.PlaneGeometry(1.9, 1.25), trim, 0, 0, .03); add(new THREE.CylinderGeometry(.045, .045, 2.15, 10).rotateZ(Math.PI / 2), wood, 0, .68, .05); add(new THREE.CylinderGeometry(.03, .03, 1.95, 10).rotateZ(Math.PI / 2), wood, 0, -.66, .05);
      for (let k = 0; k < 13; k++) add(new THREE.ConeGeometry(.045, .16, 5).rotateX(Math.PI), trim, -.84 + k * .14, -.76, .05);
      g.position.copy(b2t(spots[i], L.y_prom + .09, 1.62)); g.rotation.y = Math.PI; this.app.addFrame(g); return { g, tex, w, at: g.position };
    });
  }
  near(eye, see) { const f = this.frames.find(f => see(f.at, 3.6)); return f ? { text: `"${f.w.title}" 세계로 들어가기`, run: () => this.enter(f.w) } : null; }

  async join(w) { // the character arrived while the player was already looking around its place
    const session = this.app.session(); let ok = false; try { const base = `api/worlds/${w.id}/`, info = await fetch(base + 'world.json', { cache: 'no-store' }).then(r => r.json()); if (!info.actor) return;
      if(w.meshReverse && info.actor.splats)info.actor.meshReverse??=true;
      const actor = await (session?.trail?.mesh ? meshActor(base, info.actor) : actorOf(base, info.actor));
      if (this.app.session() !== session) { actor.dispose?.(); return; }
      ok = this.app.addHero(w.id, info, actor); } catch (e) { console.error(e); }
    if (this.app.session() === session) this.app.toast(ok ? '주인공이 나타났어요!' : '주인공이 완성됐어요. 마을로 돌아갔다가 다시 들어와 보세요.');
  }

  async prepare(w, signal, mode) {
    const base = `api/worlds/${w.id}/`;
    const get = async path => {
      const r = await fetch(base + path, { signal, cache:path==='world.json'||path==='walk-detail.json'?'default':'no-store' });
      if (!r.ok) throw new Error('이 세계의 파일을 읽지 못했어요.');
      return r;
    };
    const meshView=mode==='mesh' || (mode!=='source' && !new URLSearchParams(location.search).has('source'));
    const detail=w.walkDetail && meshView && w.world ? get('walk-detail.json').then(r=>r.json()).catch(()=>null) : null;
    const info = w.world ? await (await get('world.json')).json() : { title:w.title };
    if (mode === 'mesh' || (meshView && info.landscape)) {
      // An older neighbour can still share the continuous ground. Keep the
      // provenance empty instead of claiming multi-frame measurements for it.
      info.landscape ??= {seed:parseInt(w.id.slice(0,8),16), biome:'meadow',scale:1,
        ground:[136,146,95],sky:[145,181,203],survey:[],posts:[],frames:[],tracks:0};
      if(w.meshReverse && info.actor?.splats)info.actor.meshReverse??=true;
      const limit=mode==='mesh' ? this.app.session?.()?.trail?.renderer?.capabilities?.maxTextureSize : 0;
      const [sky, extra]=await Promise.all([loadSky(base,info.landscape,signal,limit),detail]);
      if(signal?.aborted){sky.dispose();signal.throwIfAborted();}
      const d=info.landscape;
      if(extra && d.seed===extra.seed && d.frames?.length===3 && extra.frames?.length===3 &&
         d.frames.every((n,i)=>extra.frames[i]===n)){
        if(!d.surfaceVersion && !d.grain){
          if(extra.landscape)info.landscape=extra.landscape;
          else if(extra.habitat)Object.assign(d,{habitat:extra.habitat,grain:extra.grain});
          info.recoveredWalk=!!(extra.landscape || extra.habitat);
        }
        const fixed=extra.fixedYard,obj=d.objects?.[0];
        if(fixed && !d.fixedVersion && !d.courtyard && d.deck && d.panels && obj?.tracking &&
           d.objects.length===1 && d.deck.edge===fixed.edge &&
           fixed.rows?.length===4 && fixed.rows.every((x,i)=>x===d.panels.rows[i]) &&
           fixed.box?.length===4 && fixed.box.every((x,i)=>x===obj.box[i])){
          if(fixed.playground && !d.playground && (d.deck.plane || fixed.plane) &&
             (obj.tracking.profile || fixed.profile)){
            if(fixed.profile && !obj.tracking.profile)obj.tracking.profile=fixed.profile;
            d.deck.plane??=fixed.plane;
            d.playground=fixed.playground;
            if(fixed.film && !info.filmTimed && fixed.film[0]===info.film?.[0] &&
               Math.abs(fixed.film[1]-info.film[1])<.15){
              info.film=fixed.film;
              info.filmTimed=true;
            }
            info.recoveredWalk=true;
          }else if(fixed.run && d.playground?.fence && !d.playground.fence.runVersion && !d.playground.fence.run){
            d.playground.fence.run=fixed.run;
            info.recoveredWalk=true;
          }
        }
        if(!d.frostStones && lakeStones(d,extra.frostStones)){
          d.frostStones=extra.frostStones;
          info.recoveredWalk=true;
        }
        if(restoreEnds(d,extra.rockEnds))info.recoveredWalk=true;
        if(restorePosts(d,extra.postViews))info.recoveredWalk=true;
        const fence=d.courtyard?.fence;
        if(extra.fenceRun && fence && !fence.runVersion && !fence.run){
          fence.run=extra.fenceRun;
          info.recoveredWalk=true;
        }
        const wall=d.courtyard?.window;
        if(extra.panes && wall && !wall.paneVersion && !wall.panes){
          wall.panes=extra.panes;
          info.recoveredWalk=true;
        }
        if(extra.crowns && !d.crownVersion){
          for(const tree of d.grove||[]){
            if(tree.envelope || !extra.crowns[tree.u])continue;
            tree.envelope=extra.crowns[tree.u];
            info.recoveredWalk=true;
          }
        }
      }
      const film = w.video && {src:base+(w.preview || w.video), still:w.still, credit:info.credit,
        from:info.film?.[0] || 0, secs:info.film?.[1] || 0, timed:!!info.filmTimed};
      return {id:w.id,sky,film,info,signal,extras:transfer=>({
        actor:info.actor && meshActor(base,info.actor,signal,true,transfer)
      })};
    }
    const surroundings = async () => {
      try {
        const d = await (await get('around/around.json')).json();
        return { around:await opened(d, base + 'around/' + d.pano, info.grow), ring:d.ring };
      } catch {
        signal.throwIfAborted();
        return { around:await folded(base + 'plate_full.png', info.fov || 45, info.grow) };
      }
    };
    let packed = info.packed;
    const foreground = async () => {
      if (packed) {
        try { return await (await get('scene/scene.spz')).blob(); }
        catch { signal.throwIfAborted(); packed = false; }
      }
      return (await get('scene/scene.ply')).blob();
    };
    const [blob, shell] = await Promise.all([foreground(), surroundings()]);
    const film = w.video && {src:base + (w.preview || w.video), still:w.still, credit:info.credit,
      from:info.film?.[0] || 0, secs:info.film?.[1] || 0, timed:!!info.filmTimed};
    return { id:w.id, ply:new File([blob], packed ? 'scene.spz' : 'scene.ply'),
      baked:packed ? info : null, info, around:shell.around, film, signal, extras() {
      const actor = info.actor && actorOf(base, info.actor, signal);
      const ring = shell.ring && get('around/' + shell.ring).then(r => r.blob()).then(b => new File([b], 'ring.spz'));
      return {actor, ring};
    }};
  }

  async enter(w) {
    if (this.entering?.id === w.id) return;
    w = this.list.find(x => x.id === w.id) || w;
    const request = this.app.begin(w.id);
    const { signal } = request;
    this.entering = request;
    try {
      const data = await this.prepare(w, signal);
      if (signal.aborted) { data.around?.userData.dispose(); data.sky?.dispose(); return; }
      const stage = this.app.enterWorld(data);
      const {actor, ring} = data.extras();
      await this.app.stream(request, stage, data.info, actor, ring);
      if (!signal.aborted && !actor && this.list.find(x => x.id === w.id)?.hero && this.app.inside() === w.id) this.join(w);
    } catch (e) {
      if (!signal.aborted) { console.error(e); this.app.problem(e.message); }
    } finally {
      if (this.entering === request) this.entering = null;
      if (!signal.aborted) this.app.loading('');
    }
  }
}

// The Studio walk rig has a flat skeleton with one position and rotation
// channel per joint. Prime Three's own cache in batches, leaving the normal
// loader responsible for transforms, attributes, interpolation and extras.
function streamingLoader(signal,entry){
  return new GLTFLoader().setMeshoptDecoder(gltf.meshoptDecoder).register(parser=>({
    name:'StudioWalk',
    async beforeRoot(){
      const {nodes,animations}=parser.json;
      const clip=animations?.[0],count=nodes?.length-2;
      if(!nodes || count<256 || animations?.length!==1 || clip.parameters ||
        clip.channels.length!==2*count ||
        !nodes.slice(2).every((n,i)=>n.name==='joint_'+i && !n.children && n.mesh==null))return;
      const pause=async()=>{await nextTask(entry);signal?.throwIfAborted();};
      for(let j=2;j<nodes.length;j+=256){
        await pause();
        const pending=[];
        for(let i=j;i<Math.min(j+256,nodes.length);i++){
          pending.push(parser.getDependency('node',i));
          for(const k of [i-2,i-2+count])
            pending.push(parser.getDependency('accessor',clip.samplers[clip.channels[k].sampler].output));
        }
        await Promise.all(pending);
      }
      await pause();
      await parser.getDependencies('scene');
      await pause();
    }
  }));
}

async function meshActor(base,a,signal,streaming=false,transfer) {
  if(!a.file) return actorOf(base,a,signal);
  const download={signal:transfer?.signal??signal};
  let response=await fetch(base+(a.mesh || a.file),download);
  const walking=response.ok && a.mesh && a.splats;
  if(!response.ok && a.mesh)response=await fetch(base+a.file,download);
  if(!response.ok)throw new Error('주인공 메시를 읽지 못했어요.');
  const bytes=await response.arrayBuffer();
  transfer?.complete(response.url);
  // Parsing, paint workers and rig binding must never get ahead of the
  // walkable surface, even when a cached body arrives immediately.
  if(transfer?.ground)await transfer.ground;
  signal?.throwIfAborted();
  const entry=!transfer;
  const loader=streaming && walking ? streamingLoader(signal,entry) : gltf;
  const g=await loader.parseAsync(bytes,base);
  const paint=new AbortController();
  g.dispose=()=>{
    paint.abort();
    g.scene.traverse(o=>{
      if(!o.isMesh)return;
      o.geometry.dispose(); o.skeleton?.dispose();
      for(const m of [].concat(o.material)){m.map?.dispose();m.dispose();}
    });
  };
  if(streaming)await nextTask(entry);
  if(walking && !signal?.aborted){
    const tag=response.headers.get('ETag');
    indexLegMeshes(g.scene,response.url,tag);
    const stop=()=>paint.abort();
    signal?.addEventListener('abort',stop,{once:true});
    // Capture the unmodified source poses here, then let the actor start
    // walking immediately. Only unseen colours arrive asynchronously.
    g.coat=completeCoat(g,a,paint.signal,tag && [response.url,tag])
      .finally(()=>signal?.removeEventListener('abort',stop));
  }
  if(streaming && !signal?.aborted)await nextTask(entry);
  if(signal?.aborted){g.dispose();signal.throwIfAborted();}
  return g;
}

async function actorOf(base, a, signal) {
  if (a.splats) try { const r = await fetch(base + a.splats, { cache: 'no-store', signal }); if (r.ok) return await splatActor(await r.json()); } catch (e) { signal?.throwIfAborted(); console.warn('splat hero', e); }
  if (!a.file) throw new Error('주인공 파일을 읽지 못했어요.');
  return gltf.loadAsync(base + a.file);
}

// The character of a video world: replays its motion along the path it took in the video, swims back when the clip ends,
// and can be asked to come along with the player.
// Motion reconstruction may pad the end of a short video, or use the
// last frame first to separate overlapping limbs. Match the uniform joint
// keys to real source frames. Never change arbitrary imported animations.
export function alignMeshClip(clip,actor,fps){
  const n=actor.track?.length??0;
  if(n<2 || !(fps>0) || !clip?.tracks.length || !actor.splats)return;
  const tracks=clip.tracks;
  if(!tracks.every(t=>/^joint_\d+\.(position|quaternion)$/.test(t.name) &&
     t.times.length>=n && t.times.subarray(0,n).every((time,i)=>Math.abs(time-i/fps)<.0002)))return;
  const reverse=!!actor.meshReverse;
  if(!reverse && clip.duration<=(n-1)/fps+.0002)return;
  for(const t of tracks){
    const size=t.getValueSize();
    t.times=t.times.subarray(0,n);
    const values=t.values.subarray(0,n*size);
    if(reverse){
      const data=new Float32Array(values.length);
      for(let i=0;i<n;i++)for(let j=0;j<size;j++)data[i*size+j]=values[(n-1-i)*size+j];
      t.values=data;
    }else t.values=values;
  }
  clip.duration=(n-1)/fps;
}

// Three measures a skinned rig twice on entry: once in world space for
// its stride scale and once in local space for draw ordering. Walk the
// posed vertices once, in source order, while the model is still detached.
function* rigSize(scene){
  const parts=[];
  scene.traverse(o=>{if(o.geometry)parts.push(o);});
  const m=parts[0];
  if(parts.length!==1 || !m.isSkinnedMesh || m.isInstancedMesh || !m.geometry.attributes.position)
    return new THREE.Box3().setFromObject(scene,true).getSize(new THREE.Vector3());
  const point=new THREE.Vector3(),box=new THREE.Box3(),sphere=new THREE.Sphere();
  const count=m.geometry.attributes.position.count;
  for(let first=0;first<count;first+=4096){
    const end=Math.min(count,first+4096);
    for(let i=first;i<end;i++){
      m.getVertexPosition(i,point);
      sphere.expandByPoint(point);
      box.expandByPoint(point.applyMatrix4(m.matrixWorld));
    }
    yield 'actor-bounds';
  }
  m.boundingSphere??=sphere;
  return box.getSize(point);
}

export class Hero {
  constructor(g,a,info,eye,place){
    const steps=this.build(g,a,info,eye,place);
    while(!steps.next().done){ /* synchronous callers need the pose now */ }
  }
  static *prepare(g,a,info,eye,place){
    const hero=Object.create(Hero.prototype);
    yield* hero.build(g,a,info,eye,place);
    return hero;
  }
  *build(g,a,info,eye,place){
    this.a = a; this.fps = info.fps || 12; this.eye = eye.clone(); this.o = new THREE.Group(); const s = a.scale; g.scene.scale.setScalar(s); g.scene.rotation.y = a.yaw; this.o.add(g.scene); if (a.shade) this.shadow = place?.spot?.();
    if (!g.splat) g.scene.traverse(m => { if (m.isMesh) { m.frustumCulled = false; for (const k of [].concat(m.material)) { if (k.map) { k.emissiveMap = k.map; k.emissive = new THREE.Color('#fff'); k.emissiveIntensity = .78; k.color.setScalar(.35); k.map.anisotropy = 8; } } } });
    if(place?.mesh && !g.splat){
      alignMeshClip(g.animations[0],a,this.fps);
      yield 'actor-eyes';
      this.eyes=fitEyes(g.scene,a);
    }
    yield 'actor-bind';
    this.mixer=g.player || new THREE.AnimationMixer(g.scene);
    this.dispose=()=>g.dispose?.();
    const clip=this.clip=g.animations[0];
    if(clip && !g.splat){
      const action=this.mixer.clipAction(clip);
      yield 'actor-pose';
      action.setLoop(THREE.LoopPingPong,Infinity).play();
      this.mixer.update(0);
    }
    g.scene.updateMatrixWorld(true);
    let extent;
    if(g.splat)extent=g.size.clone().multiplyScalar(s);
    else if(place?.mesh && a.mesh && a.splats)extent=yield* rigSize(g.scene);
    else extent=new THREE.Box3().setFromObject(g.scene,true).getSize(new THREE.Vector3());
    this.size=extent.length()/1.7;
    this.path=a.track.map(p=>new THREE.Vector3(...p).add(eye));
    let len = 0; for (let i = 1; i < this.path.length; i++) len += this.path[i].distanceTo(this.path[i - 1]); this.len = len; this.span = Math.max(.1, (this.path.length - 1) / this.fps); this.t = 0; this.turn = 0; this.follow = false; this.pos = this.path[0].clone(); this.o.position.copy(this.pos);
    const d = this.path.at(-1).clone().sub(this.path[0]); this.moves = d.length() > .35 * this.size; this.dir = Math.atan2(d.x, d.z);
  }
  at(k) { const f = Math.min(1, Math.max(0, k)) * (this.path.length - 1), i = Math.min(this.path.length - 2, Math.floor(f)); return this.path.length < 2 ? this.path[0].clone() : this.path[i].clone().lerp(this.path[i + 1], f - i); }
  update(dt, player, yaw) {
    const P = this.mixer.period;
    const old = this.mixer.time;
    this.t += dt;
    const ground = !!this.a.shade;
    const to = player.clone();
    let want = 0, speed = 1, turnLimit = Infinity;
    if (this.follow) {
      const front = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      to.addScaledVector(front, Math.max(1.5, this.size * 1.9))
        .addScaledVector(new THREE.Vector3(-front.z, 0, front.x), .45*this.size);
      if (ground) to.y = this.path[0].y;
      const distance = to.distanceTo(this.pos);
      // Catch up smoothly on long runs. A speed based only on the source
      // actor's size lets small companions fall outside streamed terrain.
      const pace = THREE.MathUtils.clamp(1.45*this.size,2.35,3.8);
      const limit = THREE.MathUtils.lerp(pace,5.25,THREE.MathUtils.smoothstep(distance,1.1,4.3));
      const move = this.guide ? this.guide.advance(this.pos,to,dt,limit,.05*this.size,player) : to.sub(this.pos);
      const travel = this.guide ? move.length() : Math.min(Math.max(0, distance - .05*this.size) * (1 - Math.exp(-dt*4)), dt*this.size*1.35);
      if (!this.guide && travel > 0) this.pos.addScaledVector(move, travel/distance);
      if (this.moves && ground) speed = Math.min(1.6, travel/Math.max(.0001, dt*this.len/this.span));
      // A camera following an animal can leave almost no root motion
      // in its recorded path, even though its legs are still striding.
      // Ease out the source stride when the guide actually comes to rest.
      if (this.feet && ground) {
        const pace=travel/Math.max(.001,dt);
        speed*=THREE.MathUtils.smoothstep(pace,.045,.58);
      }
      if(this.feet?.heading!=null){
        // A short sideways yield must not spin a planted body in place.
        // Limit the angle both by elapsed time and distance actually walked.
        const groundStep=Math.hypot(move.x,move.z);
        turnLimit=Math.min(dt*4.5,groundStep*4/this.feet.height);
        want=groundStep>dt*.16 ? Math.atan2(move.x,move.z)-this.feet.heading : this.turn;
      }else want = this.moves ? (distance > .16*this.size && travel>.00001 ? Math.atan2(move.x, move.z) - this.dir : this.turn)
        : Math.atan2(player.x-this.pos.x, player.z-this.pos.z) - Math.atan2(this.eye.x-this.path[0].x, this.eye.z-this.path[0].z);
      this.returning = true;
    }
    this.mixer.update(dt*speed);
    poseEyes(this.eyes,this.mixer.time,this.span,dt,speed<.045);
    if (P && Math.floor(old/P) !== Math.floor(this.mixer.time/P)) this.again?.();
    if (!this.follow) {
      if (P) {
        // Use the pose that was actually submitted, not a separately smoothed clock.
        const time = this.mixer.shown >= 0 ? this.mixer.shown : this.mixer.time;
        const n = Math.floor(time / P), x = time - n*P;
        const duration = Math.min(this.span, this.clip.duration);
        const f = Math.min(1, x / duration);
        const u = THREE.MathUtils.clamp((x-duration) / Math.max(.001, P-duration), 0, 1);
        const ease = u*u*(3-2*u);
        to.copy(this.at(f));
        if (this.moves) {
          if (n % 2) {
            const start = this.path[0], end = this.path.at(-1);
            to.x = start.x + end.x - to.x;
            to.z = start.z + end.z - to.z;
          }
          to.y += (this.path[0].y - this.path.at(-1).y)*ease;
          want = (n % 2 + ease) * Math.PI;
        } else to.lerp(this.path[0], ease);
      } else {
        const k = (this.mixer.time % (2*this.span)) / this.span;
        to.copy(this.at(k > 1 ? 2-k : k));
      }
      if (this.returning) {
        if (this.guide) this.guide.advance(this.pos,to,dt,Math.max(3.65,this.size*1.85));
        else this.pos.lerp(to, 1 - Math.exp(-dt*6));
        if (this.pos.distanceTo(to) < .035*this.size || (!this.guide && this.t > 1.1)) this.returning = false;
      } else this.pos.copy(to);
    }
    const diff = Math.atan2(Math.sin(want-this.turn), Math.cos(want-this.turn));
    const rotation=diff*(this.follow || this.returning ? 1 - Math.exp(-dt*6) : 1);
    this.turn+=THREE.MathUtils.clamp(rotation,-turnLimit,turnLimit);
    this.o.position.copy(this.pos);
    this.o.rotation.set(0,this.turn,0);
    if (this.shadow) { // stays on the ground under the feet, fades when the character leaves it
      const { at, r } = this.a.shade, s = this.a.scale, up = this.pos.y - this.path[0].y, a = this.turn + this.a.yaw, p = new THREE.Vector3(at[0] * s, 0, at[2] * s).applyAxisAngle(new THREE.Vector3(0, 1, 0), a).add(this.pos); p.y = this.path[0].y + at[1] * s;
      this.shadow(p, a, r[0] * s, r[1] * s, Math.max(0, 1 - Math.max(0, Math.abs(up) - .25 * this.size) / (.4 * this.size)));
    }
  }
}
