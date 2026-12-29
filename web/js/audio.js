// Small synthesised soundscape (no audio files). Starts muted; the button turns it on.
export class Sfx {
  constructor() { this.on = false; }
  toggle() {
    this.on = !this.on;
    if (this.on && !this.ctx) this.init();
    if (this.ctx) { this.on ? this.ctx.resume() : 0; this.master.gain.setTargetAtTime(this.on ? .8 : 0, this.ctx.currentTime, .1); }
    return this.on;
  }
  init() {
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(c.destination);
    const n = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = n;
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.master); s.start(); return g; };
    this.river = loop('bandpass', 620, .5); this.wind = loop('lowpass', 260, .3);
  }
  tone(f, t = 0, len = .8, vol = .12, type = 'sine') { if (!this.on) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), s = c.currentTime + t; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(vol, s + .015); g.gain.exponentialRampToValueAtTime(.0005, s + len); o.connect(g).connect(this.master); o.start(s); o.stop(s + len); }
  burst(f, vol, len) { if (!this.on) return; const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = f; g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(.0005, c.currentTime + len); s.connect(b).connect(g).connect(this.master); s.start(0, Math.random() * 2); s.stop(c.currentTime + len); }
  foot(kind) { this.burst(kind === 'wood' ? 240 : kind === 'grass' ? 1500 : 620, kind === 'grass' ? .1 : .2, .09); }
  chime(i) { [0, 4, 7, 12].forEach((k, j) => this.tone(392 * 2 ** ((k + i * 2) / 12), j * .09, 1.2, .1)); }
  clack() { this.burst(900, .35, .06); this.burst(300, .3, .1); }
  door() { this.burst(180, .5, .5); }
  finale() { [0, 4, 7, 11, 14, 19].forEach((k, j) => this.tone(261.6 * 2 ** (k / 12), j * .16, 3, .09, 'triangle')); }
  update(dt, riverDist, height, eve) {
    if (!this.on) return; const now = this.ctx.currentTime;
    this.river.gain.setTargetAtTime(.5 / (1 + (riverDist / 7) ** 2), now, .3); this.wind.gain.setTargetAtTime(.12 + Math.min(.4, height * .02), now, .5);
    if (Math.random() < dt * (.35 - .3 * eve)) { const f = 2200 + Math.random() * 1600, n = 2 + Math.random() * 3 | 0; for (let i = 0; i < n; i++) this.tone(f * (1 + .12 * (i % 2)), i * .11, .09, .035); }
  }
}
