// engine.js — Le son : lecture de la musique, horloge ultra précise, et tous les bruitages fabriqués par calcul.

import { SR } from './sfx.js';
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export class AudioEngine {
  constructor(S) {
    this.S = S;
    this.ctx = null;
    this.ahead = 0;
    this.buf = {};
    this.src = null;
    this.rate = 1;
    this.playing = false;
    this.smooth = 0;
    this.lastNow = 0;
    this.offset = 0;
    this.t0 = 0;
  }

  // Les navigateurs interdisent le son tant que l'utilisateur n'a pas touché l'écran : on appelle init() dans un clic.
  init() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume();
      return this.ctx;
    }
    const c = (this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
    this.master = c.createDynamicsCompressor();
    this.master.threshold.value = -4;
    this.master.ratio.value = 12;
    this.master.attack.value = 0.002;
    this.master.release.value = 0.12;
    this.master.connect(c.destination);
    this.lp = c.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 20000;
    this.lp.Q.value = 0.6;
    this.music = c.createGain();
    this.fade = c.createGain();
    this.music.connect(this.fade).connect(this.lp).connect(this.master);
    this.fx = c.createGain();
    this.fx.connect(this.master);
    this.applyVolumes();
    this.bank?.forEach(([k, x]) => this.addSfx(k, x));
    this.bank = null;
    return c;
  }
  // Les bruitages arrivent du worker dès le chargement de la page ; ils attendent ici que le son soit autorisé.
  addSfx(k, x) {
    if (!this.ctx) {
      (this.bank ||= []).push([k, x]);
      return;
    }
    const b = this.ctx.createBuffer(1, x.length, SR);
    b.copyToChannel(x, 0);
    this.buf[k] = b;
    if (this.buf.souffle && this.buf.gresille) this.startLoops();
  }
  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime((this.S.music / 100) * (this.gain || 1), t, 0.02);
    this.fx.gain.setTargetAtTime((this.S.sfx / 100) * 0.62, t, 0.02);
  }

  startLoops() {
    // souffle des lames (une boucle par main) + grésillement quand les lames se croisent
    if (this.loops) return;
    const c = this.ctx;
    this.loops = [];
    const mk = (b, pan) => {
      const s = c.createBufferSource(),
        g = c.createGain(),
        f = c.createBiquadFilter(),
        p = c.createStereoPanner();
      s.buffer = this.buf[b];
      s.loop = true;
      g.gain.value = 0;
      f.type = 'bandpass';
      f.frequency.value = 500;
      f.Q.value = b === 'souffle' ? 1.2 : 0.3;
      p.pan.value = pan;
      s.connect(f).connect(g).connect(p).connect(this.fx);
      s.start(0, Math.random());
      return { g: g.gain, f: f.frequency, p: p.pan };
    };
    this.loops.push(mk('souffle', -0.5), mk('souffle', 0.5), mk('gresille', 0));
  }
  swing(i, speed, x) {
    const l = this.loops?.[i];
    if (!l || this.quiet || (l.n = (l.n || 0) + 1) % 3) return;
    /* 30 fois par seconde suffisent */ const t = this.ctx.currentTime,
      v = clamp((speed - 2.2) / 11, 0, 1);
    l.g.setTargetAtTime(v * v * 0.55 * (this.S.whoosh / 100), t, 0.02);
    l.f.setTargetAtTime(320 + 1500 * v, t, 0.02);
    l.p.setTargetAtTime(clamp(x * 0.9, -1, 1), t, 0.03);
  }
  sizzle(v) {
    const l = this.loops?.[2];
    if (!l || l.last === v) return;
    l.last = v;
    l.g.setTargetAtTime(v * 0.35, this.ctx.currentTime, 0.02);
    l.f.value = 3200;
  }

  // Joue un bruitage. when = instant exact (horloge audio) ; sinon tout de suite.
  sfx(name, { gain = 1, rate = 1, pan = 0, when = 0 } = {}) {
    const c = this.ctx,
      b = this.buf[name];
    if (!c || !b || this.quiet || this.S.sfx <= 0) return;
    const s = c.createBufferSource(),
      g = c.createGain();
    s.buffer = b;
    s.playbackRate.value = rate;
    g.gain.value = gain;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      s.connect(g).connect(p).connect(this.fx);
    } else s.connect(g).connect(this.fx);
    s.start(Math.max(when, 0));
  }

  // ---------------------------------------------------------------- musique
  load(buffer, gain = 1) {
    this.stop();
    this.buffer = buffer;
    this.gain = this.S.norm ? gain : 1;
    this.applyVolumes();
  }
  play(offset = 0, rate = 1, delay = 0, fadeIn = 0.02) {
    this.stop();
    const c = this.ctx;
    if (!c || !this.buffer) return;
    if (c.state !== 'running') c.resume();
    const s = (this.src = c.createBufferSource());
    s.buffer = this.buffer;
    s.playbackRate.value = rate;
    s.connect(this.music);
    const at = c.currentTime + Math.max(0.06, delay),
      pre = Math.max(0, -offset);
    this.fade.gain.cancelScheduledValues(0);
    this.fade.gain.setValueAtTime(0.0001, c.currentTime);
    this.fade.gain.setValueAtTime(0.0001, at + pre / rate);
    this.fade.gain.linearRampToValueAtTime(1, at + pre / rate + fadeIn);
    s.start(at + pre / rate, Math.max(0, offset));
    this.t0 = at;
    this.offset = offset;
    this.rate = rate;
    this.playing = true;
    this.smooth = this.raw();
    this.lastNow = performance.now();
    this.stopped = false;
    this.lp.frequency.cancelScheduledValues(0);
    this.lp.frequency.value = 20000;
  }
  raw() {
    return this.offset + (this.ctx.currentTime - this.t0) * this.rate;
  }
  get latency() {
    const c = this.ctx;
    if (!c) return 0;
    const l = c.outputLatency || c.baseLatency || 0;
    return clamp(l, 0, 0.3) + this.S.latency / 1000;
  }

  // L'horloge du son avance par petits paquets ; celle de l'écran est fluide. On suit l'écran et on corrige
  // doucement vers le son : les blocs glissent sans à-coups ET restent calés à la milliseconde.
  tick(now) {
    if (!this.playing) return this.smooth;
    const r = this.raw(),
      dt = clamp((now - this.lastNow) / 1000, 0, 0.25);
    this.lastNow = now;
    const guess = this.smooth + dt * this.rate,
      err = r - guess;
    this.smooth = Math.abs(err) > 0.06 ? r : guess + err * 0.07;
    return this.smooth;
  }
  heard() {
    return this.smooth + (this.ahead - this.latency) * this.rate;
  } // ce que tu entendras quand cette image s'affichera
  when(songTime) {
    return this.t0 + (songTime - this.offset) / this.rate;
  } // instant du morceau → horloge audio
  pause() {
    if (!this.playing) return;
    this.held = this.smooth;
    this.stop();
    this.smooth = this.held;
  }
  stop() {
    if (this.src) {
      try {
        this.src.stop();
      } catch {
        /* déjà arrêté */
      }
      this.src.disconnect();
      this.src = null;
    }
    this.playing = false;
  }
  fadeOut(sec = 0.4) {
    if (!this.src) return;
    const c = this.ctx,
      s = this.src;
    this.fade.gain.cancelScheduledValues(0);
    this.fade.gain.setValueAtTime(this.fade.gain.value, c.currentTime);
    this.fade.gain.linearRampToValueAtTime(0.0001, c.currentTime + sec);
    this.src = null;
    this.playing = false;
    setTimeout(
      () => {
        try {
          s.stop();
          s.disconnect();
        } catch {
          /* déjà arrêté */
        }
      },
      sec * 1000 + 60,
    );
  }
  vinylStop(sec = 1.6) {
    // la platine qu'on coupe : la vitesse tombe à zéro
    if (!this.src) return;
    const c = this.ctx,
      s = this.src;
    s.playbackRate.cancelScheduledValues(0);
    s.playbackRate.setValueAtTime(this.rate, c.currentTime);
    s.playbackRate.linearRampToValueAtTime(0.02, c.currentTime + sec);
    this.src = null;
    this.playing = false;
    setTimeout(() => {
      try {
        s.stop();
        s.disconnect();
      } catch {
        /* déjà arrêté */
      }
    }, sec * 1000);
  }
  muffle(on, sec = 0.05) {
    if (!this.ctx) return;
    this.lp.frequency.setTargetAtTime(on ? 650 : 20000, this.ctx.currentTime, on ? sec : 0.22);
  }
}
