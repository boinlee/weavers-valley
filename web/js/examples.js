// The title plays just the selected clip. Only the collision shell and the
// foreground are required to walk. Characters and distant splats stream in.
import { gltf } from './world.js';
import { opened, folded } from './around.js';
import { splatActor } from './splathero.js';
import { $, icon, label } from './ui.js';

const notes = {
  llama: '안데스의 푸른 산맥을 따라 라마와 함께 걸어 보세요.',
  penguin: '하얀 눈밭에 첫발을 내디딘 아기 펭귄을 만나요.',
  dog: '햇살이 비치는 마당에서 강아지의 하루를 따라가요.',
  hen: '울타리 너머로 고개를 내민 커다란 닭을 찾아보세요.',
  chick: '노을빛이 내려앉은 마당을 천천히 한 바퀴 돌아요.',
  ice: '얼어붙은 호수 위, 라마가 바라보는 곳으로 걸어가요.',
  rabbit: '숲속에서 빨간 사과를 발견한 토끼를 만나 보세요.',
  bird: '가지에 앉은 작은 새의 눈높이에서 숲을 둘러봐요.',
  reef: '알록달록한 산호 사이로 물고기를 따라 헤엄쳐 보세요.'
};
const number = n => String(n).padStart(2, '0');
const bytes = s => Uint8Array.fromBase64 ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s), c => c.charCodeAt(0));
const file = (j, name) => new File([new Uint8Array([31,139,8,0,0,0,0,0,2,255]), bytes(j.spz)], name + '.spz');

async function grab(url, signal, tick) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error('예시 파일을 받지 못했어요.');
  if (!tick || !r.body) return r.json();
  const reader = r.body.getReader(), chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    tick(n += value.length, Number(r.headers.get('Content-Length')));
  }
  return JSON.parse(await new Blob(chunks).text());
}

export class Examples {
  constructor(app) {
    this.app = app;
    this.list = [];
    this.cards = [];
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;
  }

  async init(home, studio) {
    try { this.list = await fetch('examples/index.json').then(r => r.ok ? r.json() : []); }
    catch { this.list = []; }
    if (!this.list.length) {
      $('featureTitle').textContent = 'Frame to World';
      $('featureDesc').textContent = '마을을 산책하거나 내 영상으로 세계를 만들어 보세요.';
      $('walk').hidden = $('playPreview').hidden = true;
      return () => {};
    }
    for (const el of [home, studio]) {
      el.hidden = false;
      el.querySelector('.row').replaceChildren(...this.list.map((x, i) => {
        const b = document.createElement('button'), pic = new Image(), title = document.createElement('b');
        b.className = 'film';
        b.dataset.id = x.id;
        b.setAttribute('aria-label', x.title + ' 들어가기');
        pic.src = 'examples/' + x.id + '/poster.jpg';
        pic.alt = '';
        pic.loading = 'lazy';
        title.textContent = x.title;
        const tag = document.createElement('span'), fill = document.createElement('i');
        fill.className = 'fill';
        b.append(pic, title, tag, fill);
        if (el === home) {
          tag.textContent = number(i + 1);
          tag.className = 'number';
          const media = icon(x.still ? 'land' : 'film');
          media.classList.add('media');
          b.append(media);
          b.onpointerenter = e => {
            if (e.pointerType === 'mouse') this.hover = setTimeout(() => this.select(i), 180);
          };
          b.onpointerleave = () => clearTimeout(this.hover);
          b.onfocus = () => { if (b.matches(':focus-visible')) this.select(i); };
          this.cards.push(b);
        } else tag.textContent = '들어가기';
        b.onclick = () => { clearTimeout(this.hover); this.select(i); this.enter(x); };
        return b;
      }));
    }
    $('count').textContent = number(this.list.length);
    $('playPreview').onclick = () => { this.calm = !this.calm; this.play(); };
    $('walk').onclick = () => this.enter(this.list[this.index]);
    for (const b of home.querySelectorAll('[data-go]')) b.onclick = () => this.shift(+b.dataset.go);
    this.select(0);
    const go = () => {
      const i = this.list.findIndex(x => '#' + x.id === location.hash);
      if (i >= 0) { this.select(i); this.enter(this.list[i]); }
    };
    addEventListener('hashchange', go);
    return go;
  }

  shift(dir) {
    this.select((this.index + dir + this.list.length) % this.list.length);
    this.cards[this.index].scrollIntoView({block: 'nearest', inline: 'nearest', behavior: this.calm ? 'auto' : 'smooth'});
  }

  select(i) {
    if (i === this.index) return;
    clearTimeout(this.hover);
    this.index = i;
    const x = this.list[i], video = $('preview');
    this.cards.forEach((b, k) => {
      b.classList.toggle('near', k === i);
      b.setAttribute('aria-current', k === i ? 'true' : 'false');
    });
    $('featureTitle').textContent = x.title;
    $('featureDesc').textContent = notes[x.id] || '한 걸음 옮길 때마다 달라지는 풍경을 만나 보세요.';
    $('edition').textContent = 'WORLD ' + number(i + 1);
    $('playPreview').hidden = x.still;
    video.pause();
    video.removeAttribute('src');
    video.poster = x.still && x.id === 'penguin' ? 'films/penguin.jpg' : 'examples/' + x.id + '/poster.jpg';
    video.style.objectPosition = ({penguin:'30%', ice:'34%', reef:'32%', chick:'24%'})[x.id] || '50% 42%';
    video.load();
    this.play();
  }

  play() {
    const v = $('preview'), x = this.list[this.index];
    if (!x || x.still) return;
    if (!this.calm && !$('title').hidden && !$('studio').open) {
      if (!v.hasAttribute('src')) v.src = 'examples/' + x.id + '/film.mp4';
      v.play().catch(() => {});
    } else v.pause();
    label('playPreview', this.calm ? '미리보기 재생' : '미리보기 멈추기', this.calm ? 'play' : 'pause');
  }

  // Prepare a neighbouring place without changing the active walk or its UI.
  async prepare(x, signal, progress) {
    const dir = 'examples/' + x.id + '/';
    const get = (name, tick) => grab(dir + name + '.json', signal, tick);
    const metadata = get('info');
    const shell = metadata.then(async info => {
      if (x.around) {
        try { return await opened(await get('around'), dir + 'pano.jpg', info.grow); }
        catch (e) { signal.throwIfAborted(); console.warn('around', e); }
      }
      return folded(dir + 'dome.jpg', x.fov, info.grow);
    });
    const [info, around, place] = await Promise.all([metadata, shell, get('scene', progress)]);
    const film = { src: dir + (info.still ? 'poster.jpg' : 'film.mp4'), still: info.still,
      credit: info.credit, from: info.film?.[0] || 0, secs: info.film?.[1] || 0, timed: !!info.filmTimed };
    return { id:'ex-' + x.id, ply:file(place, 'scene'), info, around, baked:info, film, signal, extras() {
      const actor = info.actor && get('hero').then(j => j.glb ? gltf.parseAsync(bytes(j.glb).buffer, '') : splatActor(j));
      const ring = x.ring && get('ring').then(j => file(j, 'ring'));
      return {actor, ring};
    }};
  }

  async enter(x) {
    const id = 'ex-' + x.id;
    if (this.app.inside() === id || this.request?.id === id) return;
    clearTimeout(this.hover);
    const request = this.app.begin(id);
    const {signal} = request;
    this.request = request;
    this.busy = true;
    const card = this.cards[this.list.indexOf(x)];
    let last = -1;
    const progress = (n, total) => {
      const percent = total ? Math.min(95, Math.floor(n / total * 95)) : 0;
      if (percent === last || signal.aborted) return;
      last = percent;
      if (card) card.querySelector('.fill').style.width = percent + '%';
      this.app.loading(x.title + ' · 공간 준비 중 ' + (percent ? percent + '%' : ''));
    };
    progress(0, 0);
    try {
      const data = await this.prepare(x, signal, progress);
      await this.app.ready;
      if (signal.aborted) { data.around.userData.dispose(); return; }
      const stage = this.app.enterWorld(data);
      const {actor, ring} = data.extras();
      await this.app.stream(request, stage, data.info, actor, ring);
    } catch (e) {
      if (!signal.aborted) { console.error(e); this.app.problem(e.message); }
    } finally {
      if (this.request === request) { this.busy = false; this.request = null; }
      if (!signal.aborted) this.app.loading('');
      if (card) card.querySelector('.fill').style.width = '0';
    }
  }
}
