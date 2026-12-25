// game.js — Les règles : faire arriver les blocs, détecter les coupes, compter les points, déclencher le spectacle.

import { Vector3 } from '../../lib/three.min.js';
import { U, clamp, lerp, smooth, hexToRgb } from '../gfx/core.js';
import { HIT_Z } from '../gfx/stage.js';
import { SIZE, dirAngle, ribbonPoint } from '../gfx/blocks.js';
import { ANY, DIFFICULTIES } from '../audio/mapper.js';
import { S, P, saveProfile, scoreKey, mutFactor } from '../settings.js';
import { Bot } from './bot.js';

const LX = 0.55,
  WHITE = [1, 1, 1],
  GOLD = [1, 0.8, 0.36],
  RED = [1, 0.32, 0.26],
  INK = [0.95, 0.93, 0.88];
const STEPS = [
  [28, 8],
  [12, 4],
  [4, 2],
  [0, 1],
]; // coupes d'affilée → multiplicateur
export const RANKS = [
  [0.93, 'S'],
  [0.84, 'A'],
  [0.72, 'B'],
  [0.58, 'C'],
  [0.4, 'D'],
  [0, 'E'],
];
const TOL = { large: 0.25, normal: 0.47, strict: 0.68 }; // cosinus de l'angle maximal accepté
const HURT = { doux: 0.55, normal: 1, dur: 1.7 };

// Le commentateur. Trois humeurs, à régler dans Affichage.
const SAY = {
  sage: {
    25: 'ÇA CHAUFFE',
    50: 'SOLIDE !',
    100: 'CENT !',
    150: 'INCROYABLE',
    200: 'MAIS QUEL TALENT',
    300: 'EXTRATERRESTRE',
    400: 'LÉGENDAIRE',
    500: 'DIVINITÉ',
    drop: 'DROP !',
    nova: 'SUPERNOVA',
    lost: ['OUPS', 'ALLEZ, ON REPART', 'PAS GRAVE'],
    full: 'SANS FAUTE !',
    words: ['DIVIN', 'PARFAIT', 'PROPRE', 'OK', 'TIMIDE'],
  },
  cru: {
    25: 'ÇA CHAUFFE SA MÈRE',
    50: 'PUTAIN OUAIS',
    100: 'CENT, BORDEL !',
    150: 'T’ES UN MALADE',
    200: 'MAIS NIQUE-LES TOUS',
    300: 'C’EST QUOI CE BRAS ?!',
    400: 'LE BOSS DE LA GALAXIE',
    500: 'DIEU, C’EST TOI ?',
    drop: 'ENVOIE LE PÂTÉ',
    nova: 'SUPERNOVA, MERDE !',
    lost: ['ET MERDE', 'T’AS CHIÉ LÀ', 'REPRENDS-TOI, BORDEL'],
    full: 'SANS UNE PUTAIN DE FAUTE',
    words: ['PUTAIN !', 'NICKEL', 'PROPRE', 'BOF', 'MOLLASSON'],
  },
};
SAY.off = { ...SAY.sage, mute: true };

export class Game {
  constructor(app) {
    this.app = app;
    this.state = 'idle';
    this.H = 1.75;
    this.pops = [];
    this.calls = [];
    this.tmp = new Vector3();
    this.n1 = new Vector3();
    this.bd = new Vector3();
    this.b0 = new Vector3();
    this.b1 = new Vector3();
    this.o = { x: 0, y: 0 };
    this.life = 0.5;
    this.gauge = 0;
    this.nova = 0;
    this.time = 0;
    this.head = new Vector3(0, 1.65, 0);
  }
  X(x) {
    return (x - 1.5) * LX * (S.spread / 100);
  }
  Y(y) {
    return this.H * (0.455 + 0.257 * y);
  }

  // ---------------------------------------------------------------- mise en place
  setup(song, analysis, level, opt = {}) {
    const mir = !!S.mut.miroir !== !!S.lefty,
      FL = [0, 7, 6, 5, 4, 3, 2, 1, 8];
    this.song = song;
    this.a = analysis;
    this.level = level;
    this.opt = opt;
    this.mut = { ...S.mut };
    this.D = DIFFICULTIES[level.difficulty];
    this.rate = (this.mut.turbo ? 1.2 : 1) * (this.mut.ralenti ? 0.8 : 1) * (opt.rate || 1);
    this.V = this.D.njs * (S.speed / 100) * (this.mut.turbo ? 1.08 : 1);
    this.J = this.D.reach * (S.reach / 100);
    this.zHit = HIT_Z + S.offsetZ / 100;
    this.notes = level.notes.map((n) => ({
      ...n,
      x: mir ? 3 - n.x : n.x,
      hand: mir ? 1 - n.hand : n.hand,
      dir: this.mut.sansFleches ? ANY : mir ? FL[n.dir] : n.dir,
      ribbon: n.ribbon && { ...n.ribbon, x1: mir ? 3 - n.ribbon.x1 : n.ribbon.x1, sway: mir ? -n.ribbon.sway : n.ribbon.sway },
      st: 0,
      seed: (n.t * 7.13) % 1,
    }));
    this.mines = level.mines.map((m) => ({ ...m, x: mir ? 3 - m.x : m.x, st: 0 }));
    this.walls = level.walls.map((w) => ({ ...w, x: mir ? 4 - w.x - w.w : w.x }));
    this.scale = this.mut.mini ? 0.66 : this.mut.maxi ? 1.4 : 1;
    this.score = 0;
    this.combo = 0;
    this.best = 0;
    this.run = 0;
    this.mult = 1;
    this.life = 0.55;
    this.gauge = 0;
    this.nova = 0;
    this.novas = 0;
    this.st = { cut: 0, miss: 0, bad: 0, mine: 0, perfect: 0, gold: 0, pts: 0, off: [], speed: 0, dist: 0, hits: 0, wall: 0 };
    this.i0 = 0;
    this.m0 = 0;
    this.w0 = 0;
    this.pops.length = 0;
    this.calls.length = 0;
    this.follow = [];
    this.holds = [];
    this.total = this.notes.length;
    this.maxPts = this.total * 100;
    this.factor = mutFactor();
    this.bot = opt.bot
      ? new Bot(
          this.notes,
          (x) => this.X(x),
          (y) => this.Y(y),
          this.V,
          this.rate,
        )
      : null;
    this.evt = this.buildEvents();
    this.e0 = 0;
    this.kick = 0;
    this.k0 = 0;
    this.said = {};
    this.inWall = 0;
    this.dead = 0;
    this.ended = false;
    this.start = opt.from || 0;
    this.notes.forEach((n) => {
      if (n.t < this.start + 0.4) n.st = 3;
    });
    this.mines.forEach((n) => {
      if (n.t < this.start + 0.4) n.st = 3;
    });
    this.total = this.notes.filter((n) => n.st === 0).length;
    this.app.stage.uni.uBar.value = analysis.perBar;
    this.app.stage.uni.uBar0.value = analysis.firstBar;
    this.app.sabers.hist = [[], []];
  }
  buildEvents() {
    // moments forts du décor, déduits de l'analyse
    const a = this.a,
      ev = [];
    a.sections.forEach((s, i) => {
      if (s.kind === 'montée') ev.push({ t: s.t0, k: 'build', d: s.t1 - s.t0 });
      if (i) ev.push({ t: s.t0, k: a.drops.some((d) => Math.abs(d - s.t0) < 0.05) ? 'drop' : 'section', s });
    });
    return ev.sort((x, y) => x.t - y.t);
  }

  demo() {
    // partie de démonstration, sans le son : l'horloge avance toute seule
    this.silent = true;
    this.app.audio.quiet = true;
    this.state = 'play';
    this.time = this.start - 0.5;
    this.lead = 0;
  }
  begin(delay = 0) {
    this.silent = false;
    this.app.audio.quiet = false;
    const from = this.start;
    this.state = 'play';
    this.lead = from > 0 ? 1.6 : 2.6; // silence de départ, le temps que les premiers blocs arrivent
    this.app.audio.load(this.app.buffer, this.a.playGain);
    this.app.audio.play(from - this.lead * this.rate, this.rate, delay, from > 0 ? 0.8 : 0.03);
    this.time = from - this.lead * this.rate;
  }
  pause() {
    if (this.state !== 'play') return;
    this.state = 'pause';
    this.app.audio.pause();
    this.held = this.time;
  }
  resume() {
    this.state = 'count';
    this.count = 3;
    this.cAt = 3.01;
  }
  fail() {
    this.state = 'fail';
    this.dead = 0;
    this.app.audio.vinylStop(1.7);
    this.app.audio.sfx('huee', { gain: 0.6 });
    this.app.crowd.boo();
    this.app.haptic(0, 1, 300);
    this.app.haptic(1, 1, 300);
  }

  // ---------------------------------------------------------------- à chaque image
  update(dt, now) {
    const { app } = this,
      A = app.audio;
    if (this.state === 'count') {
      // 3, 2, 1 après une pause, puis on repart une seconde plus tôt
      const p = Math.ceil(this.cAt);
      this.cAt -= dt * 1.25;
      const q = Math.ceil(this.cAt);
      if (q !== p && q > 0) {
        this.count = q;
        A.sfx('bip', { gain: 0.8 });
      }
      if (this.cAt <= 0) {
        this.state = 'play';
        A.sfx('go', { gain: 0.6 });
        A.play(this.held + A.latency * this.rate, this.rate, 0, 0.35);
      }
    }
    if (this.state === 'play') {
      if (this.silent) this.time += dt * this.rate;
      else {
        A.tick(now);
        this.time = A.heard();
      }
    }
    if (this.state === 'fail') {
      this.dead += dt;
      this.time += dt * this.rate * Math.max(0, 1 - this.dead / 1.7);
      if (this.dead > 2.4 && !this.ended) {
        this.ended = true;
        app.onEnd(this.result(true));
      }
    }
    if (this.state === 'idle') return;
    const t = this.time,
      live = this.state === 'play';
    if (live) {
      this.blades(dt);
      this.events(t);
      this.finishCuts(t, dt);
      this.hold(dt, t);
      this.wallCheck(dt, t);
      if (this.nova > 0) {
        this.nova -= dt;
        if (this.nova <= 0) {
          this.nova = 0;
          this.gauge = 0;
        } else this.gauge = this.nova / this.novaLen;
      }
    }
    this.draw(t, dt);
    if (live && !this.ended) {
      const last = this.notes[this.notes.length - 1],
        end = Math.min(this.a.duration + 0.2, Math.max((last?.t || 0) + (last?.hold || 0) + 2.2, 0));
      if (t > end) {
        this.ended = true;
        A.fadeOut(1.2);
        app.onEnd(this.silent ? null : this.result(false));
      }
    }
  }

  // Position d'un bloc selon le temps qu'il lui reste (dt en secondes réelles).
  place(n, d) {
    const { V, J } = this;
    let z, p;
    if (d <= J) {
      z = this.zHit - V * d;
      p = clamp(1 - d / J, 0, 1.2);
    } else {
      const u = d - J;
      z = this.zHit - V * J - V * u - 150 * u * u;
      p = 0;
    }
    const q = smooth(0, 0.42, p),
      X = this.X(n.x),
      Y = this.Y(n.y);
    let x = lerp(X * 0.3, X, q),
      y = lerp(this.H * 0.5, Y, q);
    if (this.mut.tornade) {
      const r = 1 - smooth(0.1, 0.72, p),
        a = n.seed * 6.28 + p * 11;
      x += Math.cos(a) * r * 1.1;
      y += Math.sin(a) * r * 0.9;
    }
    if (this.mut.ivres) {
      const r = 1 - smooth(0.55, 0.8, p);
      x += Math.sin(this.time * 5 + n.seed * 20) * 0.34 * r;
      y += Math.cos(this.time * 4.1 + n.seed * 30) * 0.2 * r;
    }
    n.px = x;
    n.py = y;
    n.pz = z;
    n.p = p;
    return n;
  }

  draw(t, dt) {
    const { blocks: B, sprites, text } = this.app,
      far = this.J + 0.42;
    B.begin();
    B.ribUni.uV.value = this.V;
    B.ribUni.uReach.value = this.V * this.J;
    const N = this.notes;
    while (this.i0 < N.length && (N[this.i0].st === 1 || N[this.i0].st >= 2) && N[this.i0].t + (N[this.i0].hold || 0) < t - 1)
      this.i0++;
    for (let i = this.i0; i < N.length; i++) {
      const n = N[i],
        d = (n.t - t) / this.rate;
      if (d > far) break;
      if (n.hold && n.st !== 3 && n.st !== 2) this.drawRibbon(n, t);
      if (n.st !== 0) continue;
      this.place(n, d);
      if (n.pz > 0.16) {
        if (this.state === 'play') this.miss(n);
        continue;
      }
      if (this.state === 'pause' && n.pz > -2.8) continue; // rien devant le menu de pause
      const p = n.p,
        turn = 1 - smooth(0.02, 0.5, p),
        back = Math.sin(clamp(p / 0.5, 0, 1) * Math.PI) * 0.28;
      let ang = n.dir === ANY ? 0 : dirAngle(n.dir);
      ang += (n.hand ? 1 : -1) * (turn * 1.5 - back * turn) + (this.mut.tornade ? (1 - smooth(0.1, 0.7, p)) * 9 : 0);
      const near = smooth(-6.2, -3.4, n.pz),
        a = this.mut.fantome ? (n.dir === ANY ? 1 - 0.9 * near : 1 - near) : clamp((far - d) / 0.12, 0.05, 1);
      if (a < 0.03) continue;
      const hy = this.head.y - 0.1,
        k = smooth(-9, -2, n.pz),
        tx = Math.atan2(hy - n.py, Math.max(1, -n.pz)) * -0.5 * k,
        ty = Math.atan2(this.head.x - n.px, Math.max(1, -n.pz)) * 0.45 * k;
      B.note(
        n.px,
        n.py,
        n.pz,
        ang,
        n.hand,
        n.dir === ANY || this.nova > 0 ? 1 : 0,
        a,
        SIZE * this.scale * (n.final ? 1.35 : 1) * (0.55 + 0.45 * smooth(0, 0.2, p)),
        tx,
        ty,
        n.gold ? 1 : 0,
        0,
      );
    }
    const M = this.mines;
    while (this.m0 < M.length && M[this.m0].t < t - 1) this.m0++;
    for (let i = this.m0; i < M.length; i++) {
      const m = M[i],
        d = (m.t - t) / this.rate;
      if (d > far) break;
      if (m.st) continue;
      m.seed ??= (m.t * 3.7) % 1;
      this.place(m, d);
      if (m.pz < 0.9 && (this.state !== 'pause' || m.pz < -2.8)) B.mine(m.px, m.py, m.pz, m.seed * 9);
    }
    const W = this.walls;
    while (this.w0 < W.length && W[this.w0].t + W[this.w0].d < t - 1) this.w0++;
    for (let i = this.w0; i < W.length; i++) {
      const w = W[i],
        d = (w.t - t) / this.rate;
      if (d > this.J * 1.7) break;
      const len = (w.d / this.rate) * this.V,
        zf = -this.V * d + 0.25,
        y0 = w.y === 2 ? this.H * 0.8 : 0.02,
        y1 = this.H * 1.42;
      if (zf - len > 1.2) continue;
      const al = smooth(this.J * 1.7, this.J * 1.25, d);
      w.box = [this.X(w.x) - LX / 2, this.X(w.x + w.w - 1) + LX / 2, y0, y1, zf - len, zf];
      if (this.state === 'pause' && zf > -2.8) continue;
      B.wall((w.box[0] + w.box[1]) / 2, (y0 + y1) / 2, zf - len / 2, w.box[1] - w.box[0] - 0.04, y1 - y0, len, al);
    }
    B.end(this.state === 'pause' || this.state === 'count' ? 0 : dt);
    if (this.state === 'pause') B.debris.visible = false;
    this.hud(text, dt);
    sprites.update(dt);
  }
  drawRibbon(n, t) {
    const r = n.ribbon,
      d0 = (n.t - t) / this.rate,
      d1 = (n.t + n.hold - t) / this.rate,
      y0 = this.Y(n.y),
      x0 = this.X(n.x);
    if (d1 < -0.05) return;
    this.app.blocks.ribbon(x0, y0, this.X(r.x1), this.Y(r.y1), d0, d1, r.sway, n.hand, n.ok || 0);
  }

  // ---------------------------------------------------------------- les lames
  blades(dt) {
    const { sabers: SB, audio: A } = this.app,
      t = this.time;
    if (dt <= 0) return;
    for (let h = 0; h < 2; h++) {
      const s = SB.state[h];
      if (!s.on) {
        A.swing(h, 0, 0);
        continue;
      }
      A.swing(h, s.speed, s.tip.x);
      this.st.dist += Math.min(s.speed, 40) * dt;
      if (s.speed < 45 && s.speed > this.st.speed) this.st.speed = s.speed;
      const reach = Math.ceil(clamp(s.tip.distanceTo(s.pTip) / 0.09, 1, 14));
      for (let i = this.i0; i < this.notes.length; i++) {
        const n = this.notes[i];
        if ((n.t - t) / this.rate > 0.42) break;
        if (n.st !== 0 || n.pz === undefined || n.pz < -3 || n.pz > 0.35) continue;
        this.tryCut(n, h, s, reach, (n.t - t) / this.rate);
      }
      for (let i = this.m0; i < this.mines.length; i++) {
        const m = this.mines[i];
        if ((m.t - t) / this.rate > 0.3) break;
        if (!m.st && m.pz !== undefined && this.touch(m.px, m.py, m.pz, 0, s, reach, 0.13, 0.13, 0.13)) this.boom(m, h);
      }
    }
    // Les lames se croisent : ça grésille et ça vibre.
    const a = SB.state[0],
      b = SB.state[1];
    let clash = 0;
    if (a.on && b.on) {
      const d = segDist(a.base, a.tip, b.base, b.tip, this.tmp);
      if (d < 0.035) {
        clash = 1;
        const c = this.tmp;
        if (Math.random() < 0.5) this.app.particles.burst(c, { x: 0, y: 0.5, z: 0.4 }, [1, 0.95, 0.8], 5, 2.6, 1, 0.3, 0.008);
        this.app.haptic(0, 0.35, 18);
        this.app.haptic(1, 0.35, 18);
      }
    }
    A.sizzle(clash);
    // Une lame qui racle la piste laisse une gerbe d'étincelles.
    for (let h = 0; h < 2; h++) {
      const s = SB.state[h];
      if (s.on && s.tip.y < 0.03 && s.base.y > 0 && Math.abs(s.tip.x) < 1.5) {
        const f = clamp(s.base.y / Math.max(0.01, s.base.y - s.tip.y), 0, 1);
        this.tmp.copy(s.base).lerp(s.tip, f);
        this.app.particles.burst(
          this.tmp,
          { x: s.vel.x * 0.08, y: 0.7, z: s.vel.z * 0.08 },
          h ? this.app.rgbR : this.app.rgbL,
          3,
          2.4,
          0.6,
          0.35,
          0.009,
        );
        this.app.haptic(h, 0.18, 14);
      }
    }
  }

  // Le segment de lame balayé entre deux images touche-t-il la boîte du bloc ? On teste plusieurs positions intermédiaires,
  // sinon un coup très rapide "sauterait" par-dessus le bloc entre deux images (effet tunnel).
  touch(x, y, z, ang, s, steps, hx, hy, hz) {
    const c = Math.cos(-ang),
      k = Math.sin(-ang),
      A = s.pBase,
      B = s.base,
      C = s.pTip,
      D = s.tip;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      let x0 = A.x + (B.x - A.x) * f - x,
        y0 = A.y + (B.y - A.y) * f - y,
        x1 = C.x + (D.x - C.x) * f - x,
        y1 = C.y + (D.y - C.y) * f - y,
        w;
      const z0 = A.z + (B.z - A.z) * f - z,
        z1 = C.z + (D.z - C.z) * f - z;
      if (ang) {
        w = x0 * c - y0 * k;
        y0 = x0 * k + y0 * c;
        x0 = w;
        w = x1 * c - y1 * k;
        y1 = x1 * k + y1 * c;
        x1 = w;
      }
      SPAN[0] = 0;
      SPAN[1] = 1;
      if (slab(x0, x1, hx) && slab(y0, y1, hy) && slab(z0, z1, hz)) return true;
    }
    return false;
  }

  tryCut(n, h, s, steps, d) {
    const free = this.nova > 0 || this.app.anyColor,
      right = n.hand === h || free,
      any = n.dir === ANY || this.nova > 0;
    const ang = any ? 0 : dirAngle(n.dir),
      k = this.scale * (S.hitbox / 100) * (n.final ? 1.3 : 1),
      zz = 0.34 + 0.012 * this.V;
    if (right) {
      if (!this.touch(n.px, n.py, n.pz, ang, s, steps, (any ? 0.33 : 0.37) * k, (any ? 0.33 : 0.29) * k, zz)) return;
      const min = 1.7 * (S.minSpeed / 100),
        vx = s.vel.x,
        vy = s.vel.y,
        vl = Math.hypot(vx, vy);
      if (vl < min && s.speed < min * 1.6) return; // trop mou : la lame traverse sans couper
      if (!any) {
        const ca = Math.cos(-ang),
          sa = Math.sin(-ang),
          ly = vx * sa + vy * ca;
        if (-ly / Math.max(vl, 1e-3) < TOL[S.tolerance]) {
          if (d > 0.1) return;
          return this.badCut(n, h, 'SENS !');
        }
      } // en avance : c'est juste l'élan, on pardonne
      this.goodCut(n, h, s);
    } else if (d < 0.16 && s.speed > 2.4 && this.touch(n.px, n.py, n.pz, ang, s, steps, 0.18 * k, 0.18 * k, 0.2))
      this.badCut(n, h, 'COULEUR !');
  }

  goodCut(n, h, s) {
    const { app } = this,
      t = this.time,
      nm = this.n1.crossVectors(s.dir, s.vel).normalize();
    n.st = 1;
    if (n.hold) this.holds.push({ n, h, tick: 0, got: 0, all: 0 });
    const off = Math.abs(this.tmp.set(n.px, n.py, n.pz).sub(s.base).dot(nm)),
      wall = performance.now() / 1000;
    const pre = app.sabers.sweep(h, app.clock - 0.45, app.clock, nm),
      amp = clamp(pre / 1.35, 0, 1),
      prec = clamp(1.12 - off / 0.21, 0, 1);
    this.run++;
    this.combo++;
    if (this.combo > this.best) this.best = this.combo;
    const step = STEPS.find(([k]) => this.run >= k)[1];
    if (step > this.mult) {
      this.mult = step;
      app.audio.sfx('palier', { gain: 0.5, rate: 0.8 + step * 0.07 });
    }
    const mult = this.mult * (this.nova > 0 ? 2 : 1) * (n.gold ? 3 : 1);
    this.st.cut++;
    this.st.hits++;
    if (n.gold) this.st.gold++;
    if (this.st.off.length < 4000) this.st.off.push(t - n.t);
    this.life = Math.min(1, this.life + (n.gold ? 0.06 : 0.012));
    if (this.nova <= 0) this.addGauge(0.011 + (n.gold ? 0.14 : 0));
    const pop = {
      x: n.px,
      y: n.py,
      z: n.pz - 0.15,
      vx: n.px * 0.25,
      vy: 0.55,
      t: 0,
      life: 0.75,
      s: 50 * amp + 25 * prec,
      rgb: WHITE,
      size: 0.15,
      gold: n.gold,
    };
    if (S.popup !== 'off') this.pops.push(pop);
    if (this.pops.length > 14) this.pops.shift();
    this.follow.push({ h, nm: nm.clone(), at: app.clock, base: 50 * amp + 25 * prec, mult, pop });
    if (this.dbg) this.dbg.push([amp, prec]);
    // --- le spectacle
    const rgb = n.gold ? GOLD : this.nova > 0 ? [1, 0.75, 0.3] : n.hand ? app.rgbR : app.rgbL,
      v = this.b0.copy(s.vel).multiplyScalar(0.12);
    v.clampLength(0, 1.3);
    const pos = this.b1.set(n.px, n.py, n.pz);
    if (S.debris)
      app.blocks.slice(
        pos,
        n.dir === ANY ? 0 : dirAngle(n.dir),
        nm,
        clamp(this.tmp.copy(s.base).sub(pos).dot(nm), -0.12, 0.12),
        rgb,
        s.vel.clone().clampLength(0, 9),
        SIZE * this.scale * (n.final ? 1.35 : 1),
      );
    app.particles.burst(pos, v, rgb, n.gold ? 90 : 26 + 22 * amp, 3.2 + 2.4 * amp, 0.75, 0.42, 0.0095);
    if (n.gold) app.particles.burst(pos, { x: 0, y: 0.6, z: 0 }, [1, 0.95, 0.7], 50, 3.5, 1, 0.9, 0.012, 2);
    app.sprites.add1(0, n.px, n.py, n.pz - 0.06, 0.24 + 0.14 * prec, rgb, 0.14);
    if (prec > 0.75 && amp > 0.85) app.sprites.add1(1, n.px, n.py, n.pz, 0.62, rgb, 0.34);
    if (n.final) {
      app.sprites.add1(1, n.px, n.py, n.pz, 3.2, GOLD, 1);
      app.sprites.add1(0, n.px, n.py, n.pz - 0.4, 1.2, WHITE, 0.4);
      app.particles.confetti(160, [app.rgbL, app.rgbR, GOLD, WHITE]);
    }
    app.sabers.state[h].hot = 1;
    app.haptic(h, 0.55 + 0.45 * amp, n.gold ? 90 : 42);
    this.cutSound(n, h, amp);
    const m = this.combo;
    if (m === 25 || m === 50 || (m >= 100 && m % 50 === 0)) {
      const w = SAY[S.voice];
      if (w[m]) this.call(w[m], GOLD);
      else if (m % 100 === 0) this.call(`COMBO ${m}`, GOLD);
      if (m >= 50) app.audio.sfx('foule', { gain: 0.32 });
    }
  }

  cutSound(n, h, amp) {
    const { audio: A } = this.app;
    if (S.hit === 'muet' || !A.ctx || this.silent) return;
    // Calé sur le tempo : si tu coupes un poil en avance, le son attend la vraie note.
    const at = A.when(n.t),
      wait = at - A.ctx.currentTime,
      when = S.onBeat && wait > 0.003 && wait < 0.13 ? at : 0;
    let rate = 1 + (h ? 0.05 : -0.05) + (Math.random() - 0.5) * 0.05;
    if (S.hit === 'cristal') {
      // accordé : on joue une note de l'accord entendu à cet instant
      const b = this.beatIndex(n.t),
        c = this.a.chroma,
        top = [...Array(12).keys()].sort((x, y) => c[b * 12 + y] - c[b * 12 + x]);
      rate = 2 ** (((top[h ? 1 : 0] ?? 0) - 0) / 12) * (n.y === 2 ? 2 : 1) * 0.9999;
    }
    A.sfx(S.hit, { gain: 0.55 + 0.4 * amp, rate, pan: n.px * 0.7, when });
  }
  beatIndex(t) {
    const b = this.a.beats;
    let lo = 0,
      hi = b.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (b[m] <= t) lo = m;
      else hi = m - 1;
    }
    return lo;
  }
  beatPos(t) {
    const b = this.a.beats,
      i = this.beatIndex(t),
      len = (b[i + 1] ?? b[i] + 60 / this.a.bpm) - b[i];
    return i + (t - b[i]) / len;
  }

  finishCuts(t) {
    // après la coupe, on mesure l'accompagnement du geste pendant 0,2 s
    for (let i = this.follow.length - 1; i >= 0; i--) {
      const f = this.follow[i],
        post = this.app.sabers.sweep(f.h, f.at, f.at + 0.22, f.nm),
        pts = Math.round(f.base + 25 * clamp(post / 0.8, 0, 1));
      f.pop.s = Math.max(f.pop.s, pts);
      f.pop.rgb = pts >= 90 ? GOLD : pts >= 70 ? INK : [0.7, 0.72, 0.76];
      f.pop.size = 0.11 + 0.05 * (pts / 100);
      if (this.app.clock - f.at > 0.2) {
        this.dbg?.push([0, 0, clamp(post / 0.8, 0, 1)]);
        this.score += pts * f.mult;
        this.st.pts += pts;
        if (pts >= 90) this.st.perfect++;
        if (this.nova <= 0) this.addGauge(0.009 * (pts / 100));
        this.follow.splice(i, 1);
      }
    }
  }
  addGauge(v) {
    const was = this.gauge;
    this.gauge = Math.min(1, this.gauge + v);
    if (was < 1 && this.gauge >= 1) {
      this.app.audio.sfx('pret', { gain: 0.5 });
      if (S.autoNova || this.bot || !this.app.inVR) this.goNova();
      else this.call('SERRE LES DEUX POIGNÉES !', GOLD, 2.4);
    }
  }
  goNova() {
    if (this.nova > 0 || this.gauge < 1 || this.state !== 'play') return;
    this.novaLen = clamp(((60 / this.a.bpm) * 16) / this.rate, 6, 11);
    this.nova = this.novaLen;
    this.novas++;
    this.app.audio.sfx('nova', { gain: 0.8 });
    this.call(SAY[S.voice].nova, GOLD, 1.8);
    this.app.flash(1);
    this.app.haptic(0, 1, 220);
    this.app.haptic(1, 1, 220);
    this.app.sprites.add1(1, 0, 1.3, -3, 5, GOLD, 0.9);
    this.app.particles.confetti(80, [GOLD, WHITE]);
  }

  // ---------------------------------------------------------------- les erreurs
  breakCombo(hurt) {
    const was = this.combo;
    this.combo = 0;
    this.run = 0;
    this.mult = this.mult > 1 ? this.mult / 2 : 1;
    this.run = STEPS.find(([, m]) => m === this.mult)[0];
    if (this.nova <= 0) {
      this.life -= hurt * HURT[S.damage] * [0.55, 0.75, 1, 1.1, 1.2][this.level.difficulty];
      this.gauge = Math.max(0, this.gauge - 0.03);
    }
    if (S.muffle) {
      this.app.audio.muffle(true);
      clearTimeout(this.mt);
      this.mt = setTimeout(() => this.app.audio.muffle(false), 190);
    }
    if (was >= 30) {
      this.app.crowd.boo();
      const l = SAY[S.voice].lost;
      this.call(l[Math.floor(Math.random() * l.length)], RED, 1);
    }
    if (this.mut.fragile && !this.bot) this.life = 0;
    if (this.life <= 0) {
      this.life = 0;
      if (!this.mut.increvable && !this.bot && !this.opt.practice) this.fail();
    }
  }
  miss(n) {
    n.st = 2;
    this.st.miss++;
    this.app.audio.sfx('rate', { gain: 0.45, pan: n.px * 0.6 });
    this.pops.push({ x: n.px, y: n.py, z: -1.7, vx: 0, vy: -0.3, t: 0, life: 0.5, str: 'RATÉ', rgb: RED, size: 0.1 });
    this.breakCombo(0.085);
  }
  badCut(n, h, why) {
    n.st = 2;
    this.st.bad++;
    const s = this.app.sabers.state[h];
    this.app.audio.sfx('mauvais', { gain: 0.6, pan: n.px * 0.6 });
    this.app.haptic(h, 1, 130);
    if (S.debris)
      this.app.blocks.slice(
        this.b1.set(n.px, n.py, n.pz),
        0,
        this.n1.crossVectors(s.dir, s.vel).normalize(),
        0,
        [0.35, 0.35, 0.4],
        s.vel.clone().clampLength(0, 5),
        SIZE * this.scale,
      );
    this.pops.push({ x: n.px, y: n.py, z: n.pz, vx: 0, vy: 0.3, t: 0, life: 0.7, str: why, rgb: RED, size: 0.11 });
    this.breakCombo(0.095);
  }
  boom(m, h) {
    m.st = 1;
    this.st.mine++;
    this.app.audio.sfx('mine', { gain: 0.9, pan: m.px * 0.6 });
    this.app.haptic(h, 1, 260);
    const p = this.b1.set(m.px, m.py, m.pz);
    this.app.particles.burst(p, { x: 0, y: 0.2, z: 0.2 }, [1, 0.45, 0.12], 90, 5, 1, 0.6, 0.014, 2);
    this.app.sprites.add1(0, m.px, m.py, m.pz, 1.1, [1, 0.6, 0.3], 0.3);
    this.app.sprites.add1(1, m.px, m.py, m.pz, 1.3, [1, 0.35, 0.15], 0.5);
    this.breakCombo(0.13);
  }
  hold(dt, t) {
    // rubans : la lame est-elle restée dedans ?
    for (let i = this.holds.length - 1; i >= 0; i--) {
      const q = this.holds[i],
        n = q.n,
        u = (t - n.t) / n.hold;
      if (u >= 1) {
        const f = q.all ? q.got / q.all : 0,
          pts = Math.round(60 * f);
        this.score += pts * this.mult;
        if (f > 0.7) {
          this.addGauge(0.03);
          this.pops.push({
            x: this.o.x,
            y: this.o.y,
            z: this.zHit,
            vx: 0,
            vy: 0.5,
            t: 0,
            life: 0.7,
            str: `+${pts}`,
            rgb: n.hand ? this.app.rgbR : this.app.rgbL,
            size: 0.13,
          });
        }
        n.ok = 0;
        this.holds.splice(i, 1);
        continue;
      }
      ribbonPoint(this.X(n.x), this.Y(n.y), this.X(n.ribbon.x1), this.Y(n.ribbon.y1), n.ribbon.sway, clamp(u, 0, 1), this.o);
      const s = this.app.sabers.state[q.h],
        p = this.tmp.set(this.o.x, this.o.y, this.zHit),
        d = pointSeg(p, s.base, s.tip),
        on = d < 0.27;
      q.all += dt;
      if (on) {
        q.got += dt;
        q.tick -= dt;
        if (q.tick <= 0) {
          q.tick = 0.05;
          this.app.haptic(q.h, 0.28, 32);
          this.app.particles.burst(p, { x: 0, y: 0.3, z: 0.8 }, n.hand ? this.app.rgbR : this.app.rgbL, 3, 2.2, 0.8, 0.35, 0.008);
        }
      }
      n.ok = lerp(n.ok || 0, on ? 1 : 0, Math.min(1, dt * 14));
      this.app.sprites.frame(
        3,
        p.x,
        p.y,
        p.z,
        on ? 0.16 : 0.2,
        on ? WHITE : n.hand ? this.app.rgbR : this.app.rgbL,
        on ? 0.9 : 0.55,
      );
    }
  }
  wallCheck(dt, t) {
    let hit = false;
    const h = this.head;
    if (!this.bot && this.app.inVR)
      for (let i = this.w0; i < this.walls.length; i++) {
        const b = this.walls[i].box;
        if (!b || (this.walls[i].t - t) / this.rate > 0.4) continue;
        if (h.x > b[0] - 0.07 && h.x < b[1] + 0.07 && h.y > b[2] - 0.05 && h.y < b[3] && h.z > b[4] - 0.05 && h.z < b[5] + 0.05)
          hit = true;
      }
    if (hit) {
      if (!this.inWall) {
        this.app.audio.sfx('mauvais', { gain: 0.5, rate: 0.6 });
        this.st.wall++;
        this.combo = 0;
        this.run = 0;
        this.mult = 1;
      }
      this.inWall += dt;
      this.app.audio.muffle(true);
      this.app.haptic(0, 0.6, 20);
      this.app.haptic(1, 0.6, 20);
      this.life -= 0.32 * dt * HURT[S.damage];
      if (this.life <= 0) {
        this.life = 0;
        if (!this.mut.increvable && !this.opt.practice) this.fail();
      }
    } else if (this.inWall) {
      this.inWall = 0;
      this.app.audio.muffle(false);
    }
  }

  // ---------------------------------------------------------------- décor, HUD, messages
  events(t) {
    while (this.e0 < this.evt.length && this.evt[this.e0].t <= t) {
      const e = this.evt[this.e0++];
      if (t - e.t > 0.5) continue;
      if (e.k === 'build') this.build = e;
      else this.build = null;
      if (e.k === 'drop') {
        this.app.flash(1);
        if (!SAY[S.voice].mute) this.call(SAY[S.voice].drop, GOLD, 1.1);
        this.app.sprites.add1(1, 0, 1.4, -6, 9, this.app.rgbA, 1.1);
        this.app.particles.confetti(90, [this.app.rgbL, this.app.rgbR, this.app.rgbA]);
        this.app.audio.sfx('foule', { gain: 0.3 });
      } else if (e.k === 'section' && e.s.energy > 0.6) {
        this.app.flash(0.35);
        this.app.sprites.add1(1, 0, 1.4, -8, 7, this.app.rgbB, 0.9);
      }
    }
  }
  call(s, rgb = INK, life = 1.35) {
    if (S.hud === 'off') return;
    this.calls.length = 0;
    this.calls.push({ s, rgb, t: 0, life });
  }

  hud(T, dt) {
    if (this.silent) {
      this.pops.length = this.calls.length = 0;
      return;
    } // démo de l'accueil : pas de score
    const z = -6.4,
      full = S.hud === 'full',
      live = this.state !== 'fail';
    if (S.hud !== 'off') {
      const L = [-2.3, 2.42, z, 0.3],
        R = [2.3, 2.42, z, -0.3],
        c = this.combo;
      this.cp = lerp(this.cp ?? 0, 0, Math.min(1, dt * 9));
      if (c !== this.lc) {
        if (c > (this.lc || 0)) this.cp = 1;
        this.lc = c;
      }
      T.text(c, L[0], L[1], L[2], 0.46 + 0.05 * this.cp, INK, 0.96, 0.5, L[3], 0, 0.1);
      T.text('combo', L[0], L[1], L[2], 0.16, INK, 0.6, 0.5, L[3], 0, -0.3);
      const m = this.mult * (this.nova > 0 ? 2 : 1);
      T.text(`×${m}`, R[0], R[1], R[2], 0.5, this.nova > 0 ? GOLD : INK, 0.96, 0.5, R[3], 0, 0.1);
      const st = STEPS.findIndex(([, k]) => k === this.mult),
        nx = STEPS[st - 1],
        fr = nx ? clamp((this.run - STEPS[st][0]) / (nx[0] - STEPS[st][0]), 0, 1) : 1;
      T.bar(R[0], R[1], R[2], R[3], -0.36, -0.25, 0.72, 0.045, INK, 0.16);
      if (fr > 0) T.bar(R[0], R[1], R[2], R[3], -0.36, -0.25, 0.72 * fr, 0.045, this.nova > 0 ? GOLD : this.app.rgbA, 0.95);
      if (full) {
        T.text(
          Math.round(this.score * this.factor)
            .toLocaleString('fr-FR')
            .replace(/\s/g, ' '),
          0,
          3.55,
          -8.4,
          0.5,
          INK,
          0.95,
          0.5,
          0,
        );
        const acc = this.st.pts / Math.max(1, (this.st.hits + this.st.miss + this.st.bad) * 100),
          rk = RANKS.find(([a]) => acc >= a)[1];
        if (this.st.hits + this.st.miss > 4)
          T.text(`${(acc * 100).toFixed(1).replace('.', ',')} %   ${rk}`, 0, 3.55, -8.4, 0.2, INK, 0.62, 0.5, 0, 0, -0.42);
      }
      if (this.gauge >= 1 && this.nova <= 0 && this.state === 'play') {
        const b = 0.6 + 0.4 * Math.sin(U.uTime.value * 9);
        T.text('SUPERNOVA PRÊTE', 0, 0.42, -3.1, 0.13, GOLD, b, 0.5, 0);
      }
      if (this.life < 0.22 && live && !this.mut.increvable)
        T.text('ÉNERGIE BASSE', 0, 0.25, -2.6, 0.1, RED, 0.55 + 0.45 * Math.sin(U.uTime.value * 11), 0.5, 0);
    }
    if (this.state === 'count') T.text(this.count, 0, 1.6, -3, 0.9, INK, 1, 0.5, 0);
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const c = this.calls[i];
      c.t += dt;
      if (c.t > c.life) {
        this.calls.splice(i, 1);
        continue;
      }
      const f = c.t / c.life,
        pop = 1 + 0.5 * Math.exp(-c.t * 14);
      T.text(
        c.s,
        0,
        2.62,
        -6.6,
        Math.min(0.36, 3.4 / T.width(c.s, 1)) * pop,
        c.rgb,
        Math.min(1, c.t * 14) * (f > 0.7 ? (1 - f) / 0.3 : 1),
        0.5,
        0,
      );
    }
    let k = 0;
    const w = SAY[S.voice].words;
    for (const p of this.pops) {
      p.t += dt;
      if (p.t > p.life) continue;
      const f = p.t / p.life,
        z1 = Math.min(p.z, -1.75) - 2.1 * f - 0.25;
      T.text(
        p.str ?? (S.popup === 'mots' ? w[p.s >= 96 ? 0 : p.s >= 88 ? 1 : p.s >= 74 ? 2 : p.s >= 55 ? 3 : 4] : Math.round(p.s)),
        p.x + p.vx * f,
        p.y + p.vy * f * (1 - 0.35 * f),
        z1,
        p.size * (1 + 0.35 * Math.exp(-p.t * 22)) * (1 + 0.5 * f),
        p.rgb,
        1 - f * f,
        0.5,
        0,
      );
      this.pops[k++] = p;
    }
    this.pops.length = k;
  }

  result(failed) {
    const s = this.st,
      n = s.hits + s.miss + s.bad,
      acc = n ? s.pts / (n * 100) : 0,
      score = Math.round(this.score * this.factor),
      full = !failed && !s.miss && !s.bad && !s.mine && s.hits > 0;
    const rank = failed ? '—' : RANKS.find(([a]) => acc >= a)[1],
      r = {
        failed,
        score,
        acc,
        rank,
        best: this.best,
        cut: s.hits,
        miss: s.miss,
        bad: s.bad,
        mine: s.mine,
        perfect: s.perfect,
        full,
        total: this.total,
        speed: s.speed * 3.6,
        km: s.dist / 1000,
        novas: this.novas,
        diff: this.level.difficulty,
        song: this.song,
        bot: !!this.bot,
        practice: !!this.opt.practice,
        fresh: [],
      };
    const off = s.off.slice().sort((a, b) => a - b);
    r.off = off.length ? off[off.length >> 1] * 1000 : 0;
    if (!this.bot) {
      const q = P.stats;
      q.cuts += s.hits;
      q.perfect += s.perfect;
      q.miss += s.miss + s.bad;
      q.km += r.km;
      q.best = Math.max(q.best, this.best);
      q.nova += this.novas;
      q.speed = Math.max(q.speed, r.speed);
      q.mines += s.mine;
      q.gold += s.gold;
      q.time += Math.max(0, this.time - this.start);
      if (!failed) q.songs++;
      if (!failed && !this.opt.practice && score > 0) {
        const k = scoreKey(this.song.id, this.level.difficulty),
          old = P.scores[k];
        r.old = old?.score || 0;
        if (!old || score > old.score) {
          P.scores[k] = { score, rank, acc, best: this.best, full };
          r.record = true;
        }
      }
      this.app.checkTrophies(r);
      saveProfile();
      if (full) this.call(SAY[S.voice].full, GOLD, 3);
    }
    return r;
  }
}

// ------------------------------------------------------------------ géométrie
// Test segment / boîte, axe par axe ("slab method") : SPAN garde la portion du segment encore dans la boîte.
const SPAN = new Float64Array(2);
function slab(p, q, h) {
  const d = q - p;
  if (Math.abs(d) < 1e-6) return Math.abs(p) <= h;
  let a = (-h - p) / d,
    b = (h - p) / d;
  if (a > b) {
    const w = a;
    a = b;
    b = w;
  }
  if (a > SPAN[0]) SPAN[0] = a;
  if (b < SPAN[1]) SPAN[1] = b;
  return SPAN[0] <= SPAN[1];
}
function pointSeg(p, a, b) {
  const x = b.x - a.x,
    y = b.y - a.y,
    z = b.z - a.z,
    t = clamp(((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / (x * x + y * y + z * z + 1e-9), 0, 1);
  return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t, p.z - a.z - z * t);
}
const _u = new Vector3(),
  _v = new Vector3(),
  _w = new Vector3();
function segDist(a, b, c, d, mid) {
  // distance entre deux segments (les deux lames)
  const u = _u.subVectors(b, a),
    v = _v.subVectors(d, c),
    w = _w.subVectors(a, c),
    A = u.dot(u),
    B = u.dot(v),
    C = v.dot(v),
    D = u.dot(w),
    E = v.dot(w),
    q = A * C - B * B;
  let s = q < 1e-6 ? 0 : clamp((B * E - C * D) / q, 0, 1);
  const t = clamp((B * s + E) / C, 0, 1);
  s = clamp((B * t - D) / A, 0, 1);
  mid.copy(a).addScaledVector(u, s);
  const x = mid.x - (c.x + v.x * t),
    y = mid.y - (c.y + v.y * t),
    z = mid.z - (c.z + v.z * t);
  return Math.hypot(x, y, z);
}
