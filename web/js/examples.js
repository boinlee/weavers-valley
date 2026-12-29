// Finished worlds that come with the program: films a few seconds long, already turned into places by studio/. No server, no waiting.
// They appear as playing pictures on the title page and in the dialog; one tap opens the place. #reef in the address does the same.
import { gltf } from './world.js';
import { opened, folded } from './around.js';
import { splatActor } from './splathero.js';

const bytes = s => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < u.length; i++) u[i] = t.charCodeAt(i); return u; };
const GZ = [31, 139, 8, 0, 0, 0, 0, 0, 2, 255];      // the packer leaves this fixed gzip header out
async function grab(url, tick) { // a JSON file, telling how much of it has arrived
  const r = await fetch(url); if (!r.ok) throw new Error('예시 파일을 받지 못했어요. 새로고침해 보세요.');
  const R = r.body.getReader(), parts = []; for (let n = 0; ;) { const { done, value } = await R.read(); if (done) break; parts.push(value); tick(n += value.length); }
  return JSON.parse(await new Blob(parts).text());
}

export class Examples {
  constructor(app) { this.app = app; this.list = []; this.cards = []; }

  async init(...places) {
    try { this.list = await fetch('examples/index.json').then(r => r.ok ? r.json() : []); } catch { this.list = []; }
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, eye = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && !calm) e.target.play().catch(() => { }); else e.target.pause(); }));
    for (const el of places) {
      el.hidden = !this.list.length; const row = el.querySelector('.row');
      row.replaceChildren(...this.list.map(x => {
        const b = document.createElement('button'), v = document.createElement('video'), t = document.createElement('b'), s = document.createElement('span'), f = document.createElement('i'); b.className = 'film'; b.dataset.id = x.id;
        Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'metadata', poster: `examples/${x.id}/poster.jpg` }); if (!x.still) v.src = `examples/${x.id}/film.mp4`; t.textContent = x.title; s.textContent = '들어가기'; f.className = 'fill'; b.append(v, t, s, f); b.onclick = () => this.enter(x); if (el === places[0] && x.around) { b.onpointerenter = e => { if (e.pointerType === 'mouse') this.app.peek(x); }; b.onpointerleave = b.onblur = () => this.app.peek(null); b.onfocus = () => { if (b.matches(':focus-visible')) this.app.peek(x); }; } eye.observe(v); this.cards.push([x.id, b, s, f]); return b;
      }));
    }
    const go = () => { const x = this.list.find(x => '#' + x.id === location.hash); if (x) this.enter(x); }; addEventListener('hashchange', go); return go;
  }
  say(id, text, on, part = 0) { for (const [i, b, s, f] of this.cards) { b.disabled = on; if (i === id) { s.textContent = text; f.style.width = part + '%'; b.classList.toggle('on', on); } } }

  async enter(x) {
    if (this.busy || this.app.inside() === 'ex-' + x.id) return; this.busy = true; const dir = `examples/${x.id}/`, got = {}, tick = k => n => { got[k] = n; const p = Math.min(99, Math.round(100 * Object.values(got).reduce((a, b) => a + b, 0) / x.bytes)); this.say(x.id, `여는 중 ${p}%`, true, p); this.app.loading(`"${x.title}" 세계를 여는 중 ${p}%`); }; tick('info')(0);
    try {
      const [info, place, hero, far, out] = await Promise.all([grab(dir + 'info.json', tick('info')), grab(dir + 'scene.json', tick('scene')), grab(dir + 'hero.json', tick('hero')), x.around ? grab(dir + 'around.json', tick('far')) : null, x.ring ? grab(dir + 'ring.json', tick('ring')) : null]);
      const around = await (far ? opened(far, dir + 'pano.jpg', info.grow).catch(() => folded(dir + 'dome.jpg', x.fov, info.grow)) : folded(dir + 'dome.jpg', x.fov, info.grow)).catch(e => { console.warn('around', e); return null; });
      const actor = hero.glb ? await gltf.parseAsync(bytes(hero.glb).buffer, '') : await splatActor(hero);
      await this.app.enterWorld({ id: 'ex-' + x.id, ply: new File([new Uint8Array(GZ), bytes(place.spz)], 'scene.spz'), info, actor, around, ring: around && out && new File([new Uint8Array(GZ), bytes(out.spz)], 'ring.spz'), baked: info, film: info.still ? { still: true, src: dir + 'poster.jpg', credit: info.credit } : { src: dir + 'film.mp4', credit: info.credit, from: info.film?.[0] || 0, secs: info.film?.[1] || 0 } });
    } catch (e) { console.error(e); this.app.toast(e.message || '이 세계를 열지 못했어요.'); } finally { this.busy = false; this.app.loading(''); this.say(x.id, '들어가기', false); }
  }
}
