// The self-test page (?check). While studio/check.py turns the example films into worlds it shows the times of every step;
// afterwards it walks into each finished world on this very screen, measures loading time and frame rate, and collects page errors.
import { $ } from './ui.js';
const wait = ms => new Promise(ok => setTimeout(ok, ms)), next = () => new Promise(ok => requestAnimationFrame(ok));
const STEPS = [['cut', '오려 내기'], ['scene', '배경'], ['paint', '사방 그리기'], ['around', '사방 3D'], ['splat', '몸'], ['character', '예비 몸'], ['move', '움직임'], ['dress', '색']];
const clock = s => { s = Math.max(0, Math.round(s)); return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`; };
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const api = async (path, body) => { const r = await fetch('api/check' + path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }); if (!r.ok) throw new Error('서버가 응답하지 않아요.'); return r.json(); };

export class Check {
  constructor() { this.errors = []; this.shots = {}; }

  // First half, before anything 3D is loaded: the models need all the memory of the graphics card, so the page stays a plain table until every world is made.
  async before() {
    if (!new URLSearchParams(location.search).has('check')) return; let v;
    try { v = await api(''); if (!v.on && !v.ended) v = await api('/start', {}); } catch { return; }      // no result yet, or the program was closed halfway: start over. No server: the ordinary page
    const note = x => { const t = String(x?.message || x).slice(0, 300); if (this.errors.length < 8 && !this.errors.includes(t)) this.errors.push(t); }, say = console.error; this.ready = true;
    addEventListener('error', e => note(e.message || '파일 하나를 읽지 못했어요.')); addEventListener('unhandledrejection', e => note(e.reason)); console.error = (...a) => { say(...a); note(a.map(x => x?.message || x).join(' ')); };
    document.addEventListener('visibilitychange', () => { this.hid = true; }); $('cStop').onclick = () => { $('cStop').disabled = this.stopped = true; api('/stop', {}).catch(() => { }); };
    this.panel(true); this.draw(v);
    while (v.on && !v.made) { await wait(1500); try { v = await api(''); this.draw(v); } catch { $('cSay').textContent = '프로그램이 꺼졌어요. 터미널 창을 확인해 주세요.'; } }
  }
  panel(on) { $('check').hidden = !on; this.app?.pause(on); }

  // Second half, with the page running: walk into everything, then show the result.
  async init(app) {
    if (!this.ready) return; this.app = app; this.panel(true); $('cAgain').onclick = async () => { $('cAgain').disabled = true; await api('/start', {}); location.reload(); }; $('cClose').onclick = () => { this.panel(false); history.replaceState(null, '', location.pathname); };
    let v = await api(''); if (v.on && !v.page.done && !this.stopped) { await app.studio.refresh(); await this.walk(v.rows.filter(r => r.status === 'ready')); }
    for (let i = 0; i < 20; i++) { v = await api(''); if (!v.on) break; await wait(500); } this.panel(true); this.finish(v);
  }

  draw(v) {
    const R = v.rows || [], now = v.now, busy = R.find(r => r.status === 'running'); $('cGpu').textContent = v.gpu || '그래픽카드를 찾지 못했어요.';
    $('cSay').textContent = v.missing?.length ? `설치되지 않은 것이 있어요: ${v.missing.join(', ')}` : v.made ? '세계는 다 만들었어요. 이제 하나씩 들어가 봅니다.' : busy ? `${busy.name}: ${busy.message} · 시작한 지 ${clock(now - v.started)}` : `시작한 지 ${clock(now - v.started)}`;
    $('cStop').hidden = v.made; const T = $('cRows'); T.replaceChildren(...R.map(r => {
      const tr = el('tr'), sum = {}, p = r.page || {}, live = r.steps.at(-1); const col = s => s.name === 'mend' ? 'scene' : s.name; for (const s of r.steps) sum[col(s)] = (sum[col(s)] || 0) + (s.secs ?? Math.max(0, now - s.since)); const name = el('th', r.name); name.scope = 'row'; if (this.shots[r.world]) { const i = new Image(); i.src = this.shots[r.world]; i.alt = ''; name.prepend(i); } tr.append(name);
      for (const [k] of STEPS) tr.append(el('td', k in sum ? clock(sum[k]) : '–', r.status === 'running' && live && col(live) === k && live.code === undefined ? 'now' : ''));
      const total = r.status === 'running' ? r.steps.reduce((a, s) => a + (s.secs ?? Math.max(0, now - s.since)), 0) : r.secs, word = { ready: '정상', failed: '오류', stopped: '멈춤', running: `${Math.round(r.progress * 100)}%`, queued: '차례 기다림' }[r.status] || '–', bad = r.status === 'failed' || p.errors?.length || r.tail?.length;
      tr.append(el('td', total ? clock(total) : '–', 'sum'), el('td', r.vram ? `${r.vram.toLocaleString()} MiB` : '–'), el('td', p.load ? `${p.load.toFixed(1)}초` : '–'), el('td', p.fps ? `${Math.round(p.fps)} FPS` : '–'), el('td', bad && r.status === 'ready' ? p.errors?.length ? '화면 오류' : '일부 대신함' : word, bad ? 'bad' : r.status === 'ready' ? 'good' : '')); return tr;
    }));
    const L = []; for (const r of R) { if (r.status === 'failed' || r.tail?.length) L.push(`${r.name}: ${r.error || r.note || '한 단계가 안 되어 다른 방법으로 완성했어요.'}`, ...(r.tail || []).map(x => '   ' + x)); for (const e of r.page?.errors || []) L.push(`${r.name} 화면: ${e}`); }
    for (const [k, p] of Object.entries(v.page || {})) if (!R.some(r => r.world === k)) for (const e of p.errors || []) L.push(`${p.note || k}: ${e}`); $('cLog').hidden = !L.length; $('cLog').textContent = L.join('\n');
    const more = Object.entries(v.page || {}).filter(([k, p]) => !R.some(r => r.world === k) && p.note).map(([, p]) => `${p.note} ${[p.load && p.load.toFixed(1) + '초', p.fps && Math.round(p.fps) + ' FPS'].filter(Boolean).join(', ')}${p.size ? ` (${p.size})` : ''}`); if (v.setup?.length) more.push('설치 ' + clock(v.setup.reduce((a, s) => a + +s[1], 0))); $('cMore').textContent = more.join(' · ');
    return L.length;
  }
  finish(v) {
    this.draw(v); const bad = (v.rows || []).filter(r => r.status === 'failed' || r.page?.errors?.length || r.tail?.length).length + Object.values(v.page || {}).filter(p => p.note && p.errors?.length).length + (v.missing?.length ? 1 : 0);
    $('cTitle').textContent = bad ? `시험 끝: 문제가 ${bad}곳에서 나왔어요` : (v.rows || []).some(r => r.status === 'stopped') ? '시험을 중간에 멈췄어요' : '시험 끝: 오류가 없어요'; $('cSay').textContent = `모두 ${clock((v.ended || v.now) - v.started)} 걸렸어요. 이 화면을 찍어 보내 주세요. 같은 내용이 ${v.file} 에도 있어요.`; $('cStop').hidden = true; $('cAgain').hidden = $('cClose').hidden = false;
  }

  // ------------------------------------------------------------ walking through on this screen
  async rate(secs) { // real frames while looking about and stepping sideways, with the same keys a player uses
    const S = this.app.S, y0 = S.yaw, t = []; let a = 0;
    for (; ;) { const n = await next(); a ||= n; t.push(n); const k = (n - a) / 1000 / secs; if (k >= 1 && t.length > 3) break; S.yaw = y0 + .5 * Math.sin(k * Math.PI * 2); S.keys.delete('KeyA'); S.keys.delete('KeyD'); S.keys.add(k % .5 < .25 ? 'KeyD' : 'KeyA'); }
    S.keys.delete('KeyA'); S.keys.delete('KeyD'); S.yaw = y0; const d = t.slice(1).map((x, i) => x - t[i]).sort((x, y) => x - y); return { fps: 1000 * d.length / (t.at(-1) - t[0]), low: 1000 / d[Math.floor((d.length - 1) * .95)], secs: (t.at(-1) - t[0]) / 1000 };
  }
  shot() { const { renderer, scene, camera } = this.app, c = document.createElement('canvas'); renderer.render(scene, camera); c.width = 192; c.height = 108; const g = renderer.domElement, k = Math.max(192 / g.width, 108 / g.height), w = g.width * k, h = g.height * k; c.getContext('2d').drawImage(g, (192 - w) / 2, (108 - h) / 2, w, h); return c.toDataURL('image/jpeg', .8); }
  async visit(key, note, go, secs) {
    const tell = t => { $('wait').hidden = false; $('wait').textContent = t; }; tell(`시험 중: ${note}`); const n = key === 'village' ? 0 : this.errors.length, r = { key, note };      // what went wrong while the page was loading belongs to the village
    for (let k = 0; k < 3; k++) { // measured again when the window was hidden or the screen went dark meanwhile: a hidden window draws nothing
      while (document.visibilityState !== 'visible') await wait(500); this.hid = false; const t0 = performance.now();
      try { await go(); await next(); await next(); r.load = (performance.now() - t0) / 1000; if (secs) { tell(`시험 중: ${note}, 화면 속도 재는 중`); Object.assign(r, await this.rate(secs)); this.shots[key] = this.shot(); } } catch (e) { console.error(e); break; }
      if (!this.hid) break; this.app.leave();
    }
    const { renderer, S } = this.app, gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); if (key === 'village') { r.size = `${renderer.domElement.width}x${renderer.domElement.height}, ${gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)}`; delete r.load; } r.scale = S.quality; r.errors = this.errors.slice(n); await api('/seen', r);
  }
  async walk(rows) {
    const { app } = this; this.panel(false); app.start();
    await this.visit('village', '마을', async () => { }, 5);
    for (const r of rows) await this.visit(r.world, r.name, async () => { const w = app.studio.list.find(w => w.id === r.world); await app.studio.enter(w); if (app.inside() !== r.world) throw new Error('세계가 열리지 않았어요.'); if (!app.S.photo.hero) throw new Error('주인공이 나타나지 않았어요.'); }, 7);
    for (const x of app.examples.list) await this.visit('ex-' + x.id, `완성된 예시 ${x.title}`, async () => { await app.examples.enter(x); if (app.inside() !== 'ex-' + x.id) throw new Error('예시가 열리지 않았어요.'); }, 4);
    app.leave(); const x = app.examples.list[0];
    if (x) for (const [k, t] of [['look1', '주인공 눌러 고르기 (처음)'], ['look2', '주인공 눌러 고르기 (다음부터)']]) await this.visit(k, t, () => this.look(x));
    $('wait').hidden = true; await api('/seen', { key: 'done' });
  }
  async look(x) { // what happens when someone presses the character in the picker
    const i = new Image(); i.src = `examples/${x.id}/poster.jpg`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0);
    const r = await fetch('api/look', { method: 'POST', body: JSON.stringify({ image: c.toDataURL('image/jpeg', .92).split(',')[1], points: [x.at || [.5, .5]] }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); if (!j.lines?.length) throw new Error('누른 곳에서 주인공을 찾지 못했어요.');
  }
}
