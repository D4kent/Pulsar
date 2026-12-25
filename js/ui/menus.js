// menus.js — Tous les écrans. Chaque écran est une fonction qui dessine le panneau et déclare ses boutons.
// Les mêmes écrans s'adaptent au format : large (VR, ordi) ou haut (téléphone tenu droit).

import { INK, DIM, FAINT, LINE, BG, BAD, GOLD, css, icon } from './panel.js';
import {
  VERSION,
  S,
  P,
  set,
  SCHEMA,
  SABER_DEFAULTS,
  PALETTES,
  HIT_SOUNDS,
  MUTATORS,
  TROPHIES,
  mutFactor,
  scoreKey,
  resetAll,
} from '../settings.js';
import { DIFFICULTIES } from '../audio/mapper.js';
import { SABER_STYLES } from '../gfx/sabers.js';
import { WORLDS } from '../gfx/sky.js';
import { clamp } from '../gfx/core.js';

const TABS = [
  ['songs', 'Chansons', 'music'],
  ['mut', 'Mutateurs', 'bolt'],
  ['sabers', 'Sabres', 'saber'],
  ['worlds', 'Mondes', 'globe'],
  ['set', 'Réglages', 'sliders'],
  ['tro', 'Trophées', 'trophy'],
  ['help', 'Aide', 'help'],
];
const NOTES = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const time = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const num = (v) => Math.round(v).toLocaleString('fr-FR').replace(/\s/g, ' ');
const dec = (v, n = 1) => v.toFixed(n).replace('.', ',');
const WORLD_TXT = [
  'Du gaz et des étoiles qui naissent',
  'La lumière se tord autour',
  'Au ras des anneaux',
  'Banquise et aurores boréales',
  'Plein gaz, sans freins',
];
const covers = new Map();

export class Menus {
  constructor(app, panel) {
    this.app = app;
    this.p = panel;
    this.tab = 'songs';
    this.scroll = {};
    this.cat = 'jeu';
    this.from = 0;
    this.practice = false;
    this.speed = 100;
    this.party = null;
    this.ask = null;
  }
  get accA() {
    return this.app.world.a;
  }
  get accB() {
    return this.app.world.b;
  }
  open(tab = this.tab) {
    this.tab = tab;
    this.ask = null;
    this.app.onTab(tab);
    this.p.show((p, W, H) => this.main(p, W, H));
  }
  screen(f) {
    this.p.show(f);
  }
  refresh() {
    this.p.dirty = true;
  }

  // ---------------------------------------------------------------- cadre commun
  main(p, W, H) {
    const tall = H > W,
      c = p.c;
    p.box(4, 4, W - 8, H - 8, BG, css(this.accA, 0.4), 30, 3);
    let y0;
    if (tall) {
      p.text('PULSAR', 40, 82, 52, { w: 800 });
      this.exitBtn(p, W - 40 - 190, 34, 190, 66);
      const w = (W - 60) / TABS.length;
      TABS.forEach(([id, n, ic], i) => {
        const x = 30 + i * w,
          on = this.tab === id;
        if (on) p.box(x + 4, 122, w - 8, 104, css(this.accA, 0.2), css(this.accA, 0.8), 12);
        icon(c, ic, x + w / 2, 160, 21, on ? INK : DIM);
        p.text(n, x + w / 2, 210, 19, { al: 'center', w: 700, col: on ? INK : DIM, max: w - 4 });
        p.spot('tab' + id, x + 2, 120, w - 4, 108, { onClick: () => this.open(id) });
      });
      y0 = 246;
    } else {
      p.text('PULSAR', 44, 82, 50, { w: 800 });
      let x = 268;
      const total = W - x - 226,
        gap = 8;
      p.font(27, 700);
      const ws = TABS.map(([, n]) => c.measureText(n).width + 74),
        sum = ws.reduce((a, b) => a + b, 0) + gap * (TABS.length - 1),
        stack = sum > total;
      TABS.forEach(([id, n, ic], i) => {
        // place juste : icône au-dessus du nom
        const w = stack ? total / TABS.length - 6 : ws[i],
          on = this.tab === id;
        if (on) p.box(x, 24, w, 84, css(this.accA, 0.2), css(this.accA, 0.8), 12);
        if (stack) {
          icon(c, ic, x + w / 2, 51, 15, on ? INK : DIM);
          p.text(n, x + w / 2, 95, Math.min(21, w / 5.3), { w: 700, al: 'center', col: on ? INK : DIM });
        } else {
          icon(c, ic, x + 28, 66, 16, on ? INK : DIM);
          p.text(n, x + 50, 76, 27, { w: 700, col: on ? INK : DIM });
        }
        p.spot('tab' + id, x, 24, w, 84, { onClick: () => this.open(id) });
        x += w + (stack ? 6 : gap);
      });
      this.exitBtn(p, W - 214, 30, 176, 72);
      y0 = 124;
    }
    const R = { x: 40, y: y0, w: W - 80, h: H - y0 - 36, tall };
    ({
      songs: () => this.songs(p, R),
      mut: () => this.mutators(p, R),
      sabers: () => this.sabers(p, R),
      worlds: () => this.worlds(p, R),
      set: () => this.settings(p, R),
      tro: () => this.trophies(p, R),
      help: () => this.help(p, R),
    })[this.tab]();
  }
  exitBtn(p, x, y, w, h) {
    const vr = this.app.inVR;
    p.button('exit', x, y, w, h, vr ? 'Sortir' : this.app.canVR ? 'VR' : 'Accueil', {
      icon: vr ? 'exit' : this.app.canVR ? 'headset' : 'left',
      px: 26,
      onClick: () => this.app.exitOrEnter(),
    });
  }
  scrollbar(p, key, x, y, h, content) {
    // ascenseur : renvoie le décalage à appliquer
    const max = Math.max(0, content - h),
      v = (this.scroll[key] = clamp(this.scroll[key] || 0, 0, max));
    p.scroller = (d) => {
      this.scroll[key] = clamp((this.scroll[key] || 0) + d, 0, max);
    };
    if (max > 0) {
      const bh = Math.max(40, (h * h) / content),
        by = y + (h - bh) * (v / max);
      p.box(x, y, 8, h, FAINT, null, 4);
      p.box(x, by, 8, bh, css(this.accA, 0.9), null, 4);
    }
    return v;
  }
  clip(p, x, y, w, h, f) {
    const c = p.c,
      n = p.spots.length;
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    f();
    c.restore();
    for (let i = n; i < p.spots.length; i++) {
      const s = p.spots[i],
        a = Math.max(s.y, y),
        b = Math.min(s.y + s.h, y + h);
      s.y = a;
      s.h = Math.max(0, b - a);
    }
    p.spots = p.spots.filter((s, i) => i < n || s.h > 12);
  }

  // ---------------------------------------------------------------- chansons
  songs(p, R) {
    const { app } = this,
      L = app.lib.songs,
      c = p.c,
      tall = R.tall;
    const A = tall ? { x: R.x, y: R.y, w: R.w, h: Math.round(R.h * 0.4) } : { x: R.x, y: R.y, w: Math.round(R.w * 0.43), h: R.h };
    const B = tall
      ? { x: R.x, y: R.y + A.h + 24, w: R.w, h: R.h - A.h - 24 }
      : { x: R.x + A.w + 36, y: R.y, w: R.w - A.w - 36, h: R.h };
    const aw = Math.min(360, A.w - 250),
      idx = L.length > 24;
    p.text(`${L.length} morceau${L.length > 1 ? 'x' : ''}`, A.x + 4, A.y + 44, 27, { w: 700, col: DIM, max: A.w - aw - 90 });
    p.button('rnd', A.x + A.w - aw - 74, A.y, 64, 64, '', {
      icon: 'shuffle',
      px: 27,
      onClick: () => {
        const k = Math.floor(Math.random() * L.length);
        this.scroll.songs = k * 90 - 200;
        app.select(L[k]);
      },
    });
    p.button('add', A.x + A.w - aw, A.y, aw, 64, aw > 320 ? 'Ajouter mes chansons' : 'Ajouter', {
      icon: 'folder',
      px: 26,
      onClick: () => app.addSongs(),
    });
    const y0 = A.y + 80,
      h = A.h - 80,
      rh = 90,
      lw = A.w - (idx ? 62 : 20),
      v = this.scrollbar(p, 'songs', A.x + A.w - 8, y0, h, L.length * rh);
    this.clip(p, A.x, y0, A.w - 18, h, () =>
      L.forEach((s, i) => {
        const y = y0 + i * rh - v;
        if (y < y0 - rh || y > y0 + h) return;
        const on = app.sel === s;
        p.box(A.x, y + 3, lw, rh - 8, on ? css(this.accA, 0.2) : 'rgba(243,239,230,.045)', on ? css(this.accA, 0.9) : null, 12);
        this.cover(p, s, A.x + 12, y + 13, 62);
        const best = P.scores[scoreKey(s.id, S.difficulty)],
          tw = lw - (best ? 160 : 100);
        p.text(s.name, A.x + 90, y + 43, 29, { w: 700, max: tw });
        p.text(
          [s.artist, s.duration ? time(s.duration) : null, s.bpm ? `${Math.round(s.bpm)} BPM` : null, s.style]
            .filter(Boolean)
            .join('  ·  '),
          A.x + 90,
          y + 73,
          21,
          { col: DIM, max: tw },
        );
        if (best) p.text(best.rank, A.x + lw - 38, y + 58, 40, { w: 800, al: 'center', col: best.rank === 'S' ? GOLD : INK });
        p.spot('song' + s.id, A.x, y + 3, lw, rh - 8, {
          onClick: () => {
            this.from = 0;
            app.select(s);
          },
        });
      }),
    );
    if (idx) {
      // grande discothèque : index alphabétique pour sauter directement à une lettre
      const first = new Map();
      L.forEach((s, i) => {
        if (s.builtin) return;
        const k = s.name.normalize('NFD')[0]?.toUpperCase() || '#',
          q = /[A-Z]/.test(k) ? k : '#';
        if (!first.has(q)) first.set(q, i);
      });
      const E = [...first],
        st = Math.min(40, h / E.length);
      E.forEach(([k, i], j) => {
        const y = y0 + j * st;
        p.text(k, A.x + A.w - 32, y + st * 0.75, Math.min(24, st * 0.9), { w: 700, al: 'center', col: DIM });
        p.spot('L' + k, A.x + A.w - 52, y, 38, st, {
          onClick: () => {
            this.scroll.songs = i * rh;
          },
        });
      });
    }
    this.detail(p, B, tall);
  }
  cover(p, s, x, y, n) {
    const c = p.c;
    let im = covers.get(s.id);
    if (s.cover && !im) {
      im = new Image();
      im.onload = () => this.refresh();
      im.src = s.cover;
      covers.set(s.id, im);
    }
    if (im?.complete && im.naturalWidth) {
      c.save();
      p.cut(x, y, n, n, 9);
      c.clip();
      c.drawImage(im, x, y, n, n);
      c.restore();
      return;
    }
    let h = 0;
    for (const ch of s.id) h = (h * 31 + ch.charCodeAt(0)) % 360;
    const col = s.tint ? css(s.tint) : `hsl(${h} 75% 62%)`;
    p.box(x, y, n, n, 'rgba(0,0,0,.45)', null, 9);
    c.fillStyle = col;
    for (let i = 0; i < 7; i++) {
      const a = 0.25 + 0.7 * Math.abs(Math.sin(h + i * 1.7 + s.name.length));
      c.fillRect(x + 9 + (i * (n - 18)) / 7, y + n / 2 - n * 0.36 * a, (n - 18) / 7 - 2.5, n * 0.72 * a);
    }
  }
  wave(p, x, y, w, h, a, seek) {
    // la forme d'onde analysée, avec les sections et les drops
    const c = p.c;
    p.box(x, y, w, h, 'rgba(0,0,0,.42)', LINE, 12);
    if (!a) return;
    const q = a.wave,
      n = q.amp.length,
      iw = w - 20,
      mid = y + h * 0.42,
      amp = h * 0.36,
      [r, g, b] = [this.accB, this.accA, 0xf3efe6];
    for (let i = 0; i < iw; i += 3) {
      const k = Math.floor((i / iw) * n),
        v = (q.amp[k] / 255) * amp,
        l = q.low[k] / 255,
        m = q.mid[k] / 255,
        t = q.high[k] / 255;
      let yy = mid - v;
      const past = this.from && (i / iw) * a.duration < this.from;
      c.globalAlpha = past ? 0.25 : 1;
      for (const [f, col] of [
        [t, b],
        [m, g],
        [l, r],
      ]) {
        const hh = v * f;
        c.fillStyle = css(col, 0.95);
        c.fillRect(x + 10 + i, yy, 2, hh);
        c.fillRect(x + 10 + i, 2 * mid - yy - hh, 2, hh);
        yy += hh;
      }
    }
    c.globalAlpha = 1;
    const sy = y + h - 34,
      X = (t) => x + 10 + (t / a.duration) * iw,
      col = {
        drop: BAD,
        refrain: css(this.accA, 0.85),
        montée: GOLD,
        couplet: 'rgba(243,239,230,.42)',
        calme: 'rgba(120,160,220,.5)',
        intro: 'rgba(243,239,230,.2)',
        outro: 'rgba(243,239,230,.2)',
        corps: 'rgba(243,239,230,.3)',
      };
    for (const s of a.sections) {
      const x0 = X(s.t0),
        x1 = X(s.t1);
      c.fillStyle = col[s.kind];
      c.fillRect(x0 + 1, sy, x1 - x0 - 2, 5);
      if (x1 - x0 > 74) p.text(s.kind, x0 + 4, sy + 24, 17, { col: DIM, w: 500, max: x1 - x0 - 8 });
    }
    for (const d of a.drops) {
      c.fillStyle = BAD;
      c.fillRect(X(d) - 1.5, y + 8, 3, h - 44);
    }
    if (seek) {
      if (this.from) {
        c.fillStyle = INK;
        c.fillRect(X(this.from) - 2, y + 4, 4, h - 40);
      }
      p.spot('seek', x + 2, y + 2, w - 4, h - 4, {
        onDrag: (f) => {
          const t = clamp((f * w - 10) / iw, 0, 0.96) * a.duration;
          this.from = f < 0.015 ? 0 : a.barT.reduce((m, q2) => (Math.abs(q2 - t) < Math.abs(m - t) ? q2 : m), 0);
        },
        x0: x,
        w0: w,
      });
    }
  }
  detail(p, B, tall) {
    const { app } = this,
      s = app.sel,
      a = app.selA,
      c = p.c;
    if (!s) {
      p.text('Choisis un morceau', B.x, B.y + 60, 40, { w: 700 });
      return;
    }
    let y = B.y;
    p.text(s.name, B.x, y + 46, 46, { w: 800, max: B.w - (s.builtin ? 0 : 90) });
    if (!s.builtin)
      p.button('del', B.x + B.w - 74, y, 74, 60, '', {
        icon: 'trash',
        px: 26,
        stroke: this.ask === s ? BAD : LINE,
        col: this.ask === s ? BAD : INK,
        onClick: () => {
          if (this.ask === s) {
            this.ask = null;
            app.removeSong(s);
          } else {
            this.ask = s;
            app.toast('Appuie encore pour retirer ce morceau du jeu (le fichier reste dans ton casque)');
          }
        },
      });
    const facts = [
      s.artist,
      a ? `${dec(a.bpm, a.bpm % 1 > 0.05 && a.bpm % 1 < 0.95 ? 1 : 0)} BPM` : null,
      a ? `${NOTES[a.key.tonic]} ${a.key.minor ? 'mineur' : 'majeur'}` : null,
      a ? time(a.duration) : null,
      a && a.drops.length ? `${a.drops.length} drop${a.drops.length > 1 ? 's' : ''}` : null,
    ]
      .filter(Boolean)
      .join('  ·  ');
    p.text(facts || 'Pas encore analysé', B.x, y + 84, 25, { col: DIM, max: B.w - 90 });
    y += 104;
    const wh = tall ? 190 : Math.min(210, B.h * 0.24);
    this.wave(p, B.x, y, B.w, wh, a, this.practice);
    if (!a) {
      const j = app.job;
      if (j && j.song === s) {
        p.text(j.text || 'Analyse…', B.x + B.w / 2, y + wh / 2 - 12, 28, { al: 'center', w: 700 });
        p.box(B.x + 60, y + wh / 2 + 14, B.w - 120, 14, FAINT, null, 6);
        p.box(B.x + 60, y + wh / 2 + 14, Math.max(14, (B.w - 120) * j.f), 14, css(this.accA), null, 6);
      } else
        p.text(app.selErr || 'Chargement…', B.x + B.w / 2, y + wh / 2 + 8, 26, {
          al: 'center',
          col: app.selErr ? BAD : DIM,
          max: B.w - 40,
        });
      if (app.selErrPerm)
        p.button('perm', B.x + B.w / 2 - 190, y + wh / 2 + 30, 380, 60, 'Redonner l’accès', {
          px: 26,
          onClick: () => app.relink(),
        });
    }
    y += wh + 18;
    const n = 5,
      gap = 10,
      w = (B.w - gap * (n - 1)) / n;
    DIFFICULTIES.forEach((d, i) => {
      const lv = app.levels[i],
        on = S.difficulty === i;
      p.button('diff' + i, B.x + i * (w + gap), y, w, 86, d.name, {
        px: Math.min(28, w / 5.6),
        on,
        hex: parseInt(d.tint.slice(1), 16),
        sub: lv ? `★ ${dec(lv.stats.stars)}`.replace('★', '') : '…',
        onClick: () => app.setDifficulty(i),
      });
    });
    y += 104;
    const lv = app.levels[S.difficulty],
      best = P.scores[scoreKey(s.id, S.difficulty)],
      mf = mutFactor(),
      mc = MUTATORS.filter((m) => S.mut[m.k]).length;
    p.text(
      lv
        ? `${lv.stats.count} blocs, ${dec(lv.stats.nps)} par seconde${lv.mines.length ? `, ${lv.mines.length} mines` : ''}${lv.walls.length ? `, ${lv.walls.length} murs` : ''}`
        : 'Le niveau se génère…',
      B.x,
      y + 26,
      25,
      { col: DIM, max: B.w },
    );
    y += 42;
    if (!this.practice) {
      p.text(best ? `Record : ${num(best.score)}, rang ${best.rank}` : 'Pas encore de record', B.x, y + 26, 25, {
        w: 700,
        col: best ? INK : DIM,
        max: B.w,
      });
      y += 44;
    }
    if (mc && !this.practice) {
      p.text(`${mc} mutateur${mc > 1 ? 's' : ''} : score ×${dec(mf, 2)}`, B.x, y + 24, 24, { col: GOLD, w: 700, max: B.w });
      y += 38;
    }
    if (this.practice) {
      p.text('Vitesse', B.x, y + 38, 26, { w: 700 });
      p.slider(
        'spd',
        B.x + 130,
        y,
        B.w - 130 - 130,
        (this.speed - 50) / 100,
        `${this.speed} %`,
        (f) => {
          this.speed = Math.round((50 + f * 100) / 5) * 5;
        },
        this.accA,
      );
      y += 62;
      p.text(
        this.from
          ? `Départ à ${time(this.from)}. Clique sur la forme d'onde pour le déplacer.`
          : "Clique sur la forme d'onde pour choisir où tu démarres.",
        B.x,
        y + 20,
        22,
        { col: DIM, max: B.w },
      );
    }
    // --- aperçu du niveau : blocs de la main gauche vers le bas, de la droite vers le haut
    const free = B.y + B.h - 112 - 24 - y;
    if (free > 86 && lv && a && !this.practice) this.density(p, B.x, y + 10, B.w, Math.min(free - 10, 210), lv, a);
    // --- barre du bas
    const bh = 112,
      by = B.y + B.h - bh,
      pw = tall ? B.w * 0.42 : B.w * 0.4,
      bw = (B.w - pw - 12 * 2) / 2,
      sh = (bh - 10) / 2,
      opt = { px: bw < 220 ? 22 : 24 },
      ic = (n) => (bw < 220 ? null : n);
    p.button('play', B.x, by, pw, bh, this.party ? `Joueur ${this.party.turn + 1}` : 'Jouer', {
      fill: css(this.accA),
      icon: 'play',
      px: 44,
      k: 20,
      off: !lv,
      onClick: () =>
        app.play({
          practice: this.practice,
          rate: this.practice ? this.speed / 100 : 1,
          from: this.practice ? this.from : 0,
          party: this.party,
        }),
    });
    const bx = B.x + pw + 12;
    p.button('bot', bx, by, bw, sh, "Regarder l'IA", {
      ...opt,
      icon: ic('eye'),
      off: !lv,
      onClick: () => app.play({ bot: true, from: this.practice ? this.from : 0 }),
    });
    p.button('regen', bx + bw + 12, by, bw, sh, 'Autre version', {
      ...opt,
      icon: ic('refresh'),
      off: !a,
      onClick: () => app.reroll(),
    });
    p.button('prac', bx, by + sh + 10, bw, sh, 'Entraînement', {
      ...opt,
      icon: ic('sliders'),
      on: this.practice,
      hex: this.accB,
      onClick: () => {
        this.practice = !this.practice;
        if (!this.practice) this.from = 0;
      },
    });
    const np = this.party ? this.party.n : 1;
    p.button('party', bx + bw + 12, by + sh + 10, bw, sh, np > 1 ? `${np} joueurs` : 'Solo', {
      ...opt,
      icon: ic('users'),
      on: np > 1,
      hex: this.accB,
      onClick: () => {
        const k = np >= 6 ? 1 : np + 1;
        this.party = k > 1 ? { n: k, turn: 0, scores: [] } : null;
        if (k === 2) app.toast('Mode soirée : chacun son tour sur le même niveau, on se passe le casque');
      },
    });
  }

  density(p, x, y, w, h, lv, a) {
    const n = 90,
      L = new Float32Array(n),
      Q = new Float32Array(n),
      c = p.c,
      mid = y + h * 0.5;
    for (const k of lv.notes) {
      const i = Math.min(n - 1, Math.floor((k.t / a.duration) * n));
      (k.hand ? Q : L)[i]++;
    }
    const top = Math.max(3, ...L, ...Q),
      bw = w / n;
    for (let i = 0; i < n; i++) {
      const r = (Q[i] / top) * (h * 0.46),
        l = (L[i] / top) * (h * 0.46);
      c.fillStyle = css(this.app.hexR, 0.9);
      c.fillRect(x + i * bw, mid - 2 - r, bw - 3, r);
      c.fillStyle = css(this.app.hexL, 0.9);
      c.fillRect(x + i * bw, mid + 2, bw - 3, l);
    }
    c.fillStyle = 'rgba(200,70,255,.9)';
    for (const k of lv.walls) c.fillRect(x + (k.t / a.duration) * w, mid - h * 0.5, 4, 8);
    c.fillStyle = BAD;
    for (const k of lv.mines) c.fillRect(x + (k.t / a.duration) * w, mid + h * 0.5 - 6, 4, 6);
  }

  // ---------------------------------------------------------------- mutateurs
  mutators(p, R) {
    const n = R.tall ? 2 : 4,
      g = 14,
      rows = MUTATORS.length / n,
      top = 86,
      w = (R.w - g * (n - 1)) / n,
      h = Math.min(190, (R.h - top - g * rows) / rows);
    p.text(`Score ×${dec(mutFactor(), 2)}`, R.x + 4, R.y + 52, 40, { w: 800, col: GOLD });
    const bw = R.tall ? 176 : 236;
    [
      ['clear', 'Tout enlever', 'close', () => set('mut', {})],
      [
        'rand',
        'Au pif',
        'shuffle',
        () => {
          const q = {};
          for (let i = 0; i < 3; i++) this.addMut(q, MUTATORS[Math.floor(Math.random() * MUTATORS.length)]);
          set('mut', q);
        },
      ],
      ['daily', 'Défi du jour', 'calendar', () => this.app.daily()],
    ].forEach(([id, l, ic, f], i) =>
      p.button(id, R.x + R.w - (3 - i) * (bw + 10) + 10, R.y, bw, 64, l, { icon: ic, px: R.tall ? 20 : 25, onClick: f }),
    );
    MUTATORS.forEach((m, i) => {
      const x = R.x + (i % n) * (w + g),
        y = R.y + top + Math.floor(i / n) * (h + g),
        on = !!S.mut[m.k];
      p.box(x, y, w, h, on ? css(this.accA, 0.24) : 'rgba(243,239,230,.05)', on ? css(this.accA) : LINE, 16, on ? 4 : 2);
      icon(p.c, m.i, x + 44, y + 46, 21, on ? css(this.accA) : INK);
      p.text(m.n, x + 80, y + 55, 26, { w: 700, max: w - 88 });
      p.wrap(m.s, x + 22, y + h - (h > 150 ? 62 : 44), 21, w - 100, { col: DIM, lh: 26 });
      if (m.m !== 1) p.text(`×${dec(m.m, 2)}`, x + w - 18, y + h - 20, 23, { al: 'right', w: 700, col: m.m > 1 ? GOLD : DIM });
      p.spot('m' + m.k, x, y, w, h, {
        onClick: () => {
          const q = { ...S.mut };
          if (q[m.k]) delete q[m.k];
          else this.addMut(q, m);
          set('mut', q);
        },
      });
    });
  }
  addMut(q, m) {
    q[m.k] = 1;
    for (const o of MUTATORS) if (q[o.k] && (m.x?.includes(o.k) || (o.x?.includes(m.k) && o !== m))) delete q[o.k];
  }

  // ---------------------------------------------------------------- sabres
  sabers(p, R) {
    const { app } = this,
      col = R.tall ? R.w : (R.w - 50) / 2;
    let x = R.x,
      y = R.y;
    const head = (t) => {
      p.text(t, x, y + 32, 28, { w: 700, col: DIM });
      y += 50;
    };
    head('Couleurs');
    const n = 3,
      g = 12,
      w = (col - g * (n - 1)) / n,
      h = 84;
    PALETTES.forEach((q, i) => {
      const xx = x + (i % n) * (w + g),
        yy = y + Math.floor(i / n) * (h + g),
        on = S.palette === q.id,
        a = q.id === 'monde' ? app.world.L : q.id === 'perso' ? S.colL : q.L,
        b = q.id === 'monde' ? app.world.R : q.id === 'perso' ? S.colR : q.R;
      p.box(xx, yy, w, h, on ? css(this.accA, 0.2) : 'rgba(243,239,230,.05)', on ? css(this.accA) : LINE, 12, on ? 4 : 2);
      p.box(xx + 14, yy + 14, (w - 34) / 2, 24, css(a), null, 6);
      p.box(xx + 20 + (w - 34) / 2, yy + 14, (w - 34) / 2, 24, css(b), null, 6);
      p.text(q.name, xx + w / 2, yy + 68, 21, { al: 'center', w: 700, max: w - 16 });
      p.spot('pal' + q.id, xx, yy, w, h, { onClick: () => set('palette', q.id) });
    });
    y += 3 * (h + g) + 6;
    if (S.palette === 'perso') {
      for (const [k, l] of [
        ['colL', 'Gauche'],
        ['colR', 'Droite'],
      ]) {
        p.text(l, x, y + 38, 24, { w: 700 });
        this.hue(p, k, x + 110, y, col - 110);
        y += 60;
      }
      y += 4;
    }
    head('Lame');
    const m = 4,
      sw = (col - g * (m - 1)) / m;
    SABER_STYLES.forEach((q, i) =>
      p.button('sty' + i, x + (i % m) * (sw + g), y + Math.floor(i / m) * 68, sw, 58, q, {
        px: 22,
        on: S.style === i,
        hex: this.accA,
        onClick: () => set('style', i),
      }),
    );
    y += 2 * 68 + 8;
    head('Son des coupes');
    HIT_SOUNDS.forEach(([k, l], i) =>
      p.button('hit' + k, x + (i % m) * (sw + g), y + Math.floor(i / m) * 68, sw, 58, l, {
        px: 22,
        on: S.hit === k,
        hex: this.accB,
        onClick: () => {
          set('hit', k);
          app.audio.init();
          app.audio.sfx(k, { gain: 0.9 });
          if (k === 'cristal') app.toast('Cristal : chaque coupe joue une note de l’accord du morceau');
        },
      }),
    );
    if (!R.tall) {
      x = R.x + col + 50;
      y = R.y;
    } else y += 2 * 68 + 16;
    const L = [
        ['len', 'Longueur', 50, 180, 5, ' %'],
        ['thick', 'Épaisseur', 40, 260, 10, ' %'],
        ['glow', 'Halo', 0, 220, 10, ' %'],
        ['trail', 'Traînée', 0, 200, 10, ' %'],
        ['trailLen', 'Durée de la traînée', 30, 250, 10, ' %'],
        ['angle', 'Inclinaison', -45, 60, 1, '°'],
        ['grip', 'Avancer dans la main', -8, 12, 1, ' cm'],
      ],
      rh = R.tall ? 62 : 84;
    for (const [k, l, a, b, st, u] of L) {
      p.text(l, x, y + 36, 26, { w: 700, max: 280 });
      p.slider(
        k,
        x + 290,
        y,
        col - 290 - 130,
        (S[k] - a) / (b - a),
        `${S[k]}${u}`,
        (f) => set(k, Math.round((a + f * (b - a)) / st) * st),
        this.accA,
      );
      y += rh;
    }
    p.button('sreset', x, y + 6, 340, 58, 'Remettre comme avant', {
      px: 24,
      icon: 'refresh',
      onClick: () => Object.entries(SABER_DEFAULTS).forEach(([k, v]) => set(k, v)),
    });
    if (!R.tall)
      p.wrap(
        app.inVR
          ? 'Tes deux sabres sont déjà réglés comme ça : agite-les pour voir.'
          : 'En VR, tu verras tes sabres changer en direct dans tes mains.',
        x,
        y + 112,
        23,
        col,
        { col: DIM },
      );
  }
  hue(p, k, x, y, w) {
    const c = p.c,
      h = 34,
      g = c.createLinearGradient(x, 0, x + w, 0);
    for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, `hsl(${i * 30} 100% 58%)`);
    p.box(x, y + 12, w, h, null, null, 8);
    c.fillStyle = g;
    c.fill();
    const f = this.hueOf(S[k]);
    p.box(x + w * f - 13, y + 4, 26, h + 16, css(S[k]), INK, 8, 4);
    p.spot('hue' + k, x - 10, y, w + 20, h + 24, {
      onDrag: (q) => {
        const [r, gg, b] = [0, 8, 4].map((n) => {
          const t = (n + q * 12) % 12,
            a = 0.42;
          return Math.round(255 * (0.58 - a * Math.max(-1, Math.min(t - 3, 9 - t, 1))));
        });
        set(k, (r << 16) | (gg << 8) | b);
      },
      x0: x,
      w0: w,
    });
  }
  hueOf(v) {
    const r = (v >> 16) & 255,
      g = (v >> 8) & 255,
      b = v & 255,
      m = Math.max(r, g, b),
      d = m - Math.min(r, g, b) || 1;
    return (((m === r ? (g - b) / d : m === g ? 2 + (b - r) / d : 4 + (r - g) / d) + 6) % 6) / 6;
  }

  // ---------------------------------------------------------------- mondes
  worlds(p, R) {
    const n = R.tall ? 1 : 3,
      g = 18,
      h = R.tall ? (R.h - 5 * g) / 6 : (R.h - g) / 2,
      w = (R.w - g * (n - 1)) / n;
    [...WORLDS, { name: 'Surprise', a: this.accB, b: this.accA }].forEach((q, i) => {
      const x = R.x + (i % n) * (w + g),
        y = R.y + Math.floor(i / n) * (h + g),
        on = S.world === i,
        c = p.c,
        im = q.id && this.thumb(q.id);
      c.save();
      p.cut(x, y, w, h, 20);
      c.clip();
      if (im?.complete && im.naturalWidth) {
        const k = Math.max(w / im.width, h / im.height);
        c.drawImage(im, x + (w - im.width * k) / 2, y + (h - im.height * k) / 2, im.width * k, im.height * k);
      } else {
        const gr = c.createLinearGradient(x, y, x + w, y + h);
        gr.addColorStop(0, css(q.a, 0.4));
        gr.addColorStop(0.55, 'rgba(8,12,22,.6)');
        gr.addColorStop(1, css(q.b, 0.4));
        c.fillStyle = gr;
        c.fillRect(x, y, w, h);
      }
      const sh = c.createLinearGradient(0, y + h * 0.35, 0, y + h);
      sh.addColorStop(0, 'rgba(5,7,13,0)');
      sh.addColorStop(0.75, 'rgba(5,7,13,.86)');
      c.fillStyle = sh;
      c.fillRect(x, y, w, h);
      c.restore();
      p.box(x, y, w, h, null, on ? INK : LINE, 20, on ? 6 : 2);
      p.text(q.name, x + 28, y + h - (R.tall ? 56 : 60), R.tall ? 36 : 34, { w: 800, max: w - 50 });
      p.text(i < 5 ? WORLD_TXT[i] : 'Au hasard à chaque morceau', x + 28, y + h - 24, 21, {
        col: 'rgba(243,239,230,.8)',
        max: w - 50,
      });
      if (on) {
        p.box(x + w - 78, y + 22, 54, 48, INK, null, 12);
        icon(c, 'check', x + w - 51, y + 46, 17, '#0a0e18');
      }
      if (i === 5) icon(c, 'shuffle', x + 66, y + 66, 32);
      p.spot('w' + i, x, y, w, h, { onClick: () => set('world', i) });
    });
  }
  thumb(id) {
    let im = covers.get('monde' + id);
    if (!im) {
      im = new Image();
      im.onload = () => this.refresh();
      im.src = `icons/monde-${id}.jpg`;
      covers.set('monde' + id, im);
    }
    return im;
  }

  // ---------------------------------------------------------------- réglages
  settings(p, R) {
    const cats = Object.entries(SCHEMA),
      tall = R.tall,
      cw = tall ? 0 : 268;
    let y = R.y;
    cats.forEach(([k, g], i) => {
      const on = this.cat === k;
      if (tall) {
        const w = (R.w - 40) / cats.length;
        p.button('cat' + k, R.x + i * (w + 10), R.y, w, 66, g.name, {
          px: 22,
          on,
          hex: this.accA,
          onClick: () => {
            this.cat = k;
          },
        });
      } else
        p.button('cat' + k, R.x, R.y + i * 82, cw, 72, g.name, {
          px: 28,
          icon: g.icon,
          on,
          hex: this.accA,
          onClick: () => {
            this.cat = k;
          },
        });
    });
    if (!tall) {
      p.button('recenter', R.x, R.y + R.h - 154, cw, 68, 'Recentrer', {
        px: 25,
        icon: 'dot',
        off: !this.app.inVR,
        onClick: () => this.app.recenter(),
      });
      p.button('reset', R.x, R.y + R.h - 74, cw, 68, this.ask === 'reset' ? 'Sûr ?' : 'Tout remettre', {
        px: 25,
        icon: 'refresh',
        stroke: this.ask === 'reset' ? BAD : LINE,
        onClick: () => {
          if (this.ask === 'reset') {
            this.ask = null;
            resetAll();
          } else this.ask = 'reset';
        },
      });
    }
    const x = R.x + (tall ? 0 : cw + 40),
      w = R.w - (tall ? 0 : cw + 40),
      y0 = R.y + (tall ? 86 : 0),
      h = R.h - (tall ? 86 : 0),
      items = SCHEMA[this.cat].items,
      rh = tall ? 128 : 98,
      v = this.scrollbar(p, 'set' + this.cat, x + w - 8, y0, h, items.length * rh);
    this.clip(p, x - 6, y0, w - 8, h, () =>
      items.forEach((it, i) => {
        y = y0 + i * rh - v;
        if (y < y0 - rh || y > y0 + h) return;
        const iw = w - 34;
        if (i) {
          p.c.fillStyle = FAINT;
          p.c.fillRect(x, y, iw, 2);
        }
        const ctl = tall ? iw : iw * 0.54,
          cx = tall ? x : x + iw - ctl,
          cy = tall ? y + 62 : y + (rh - 56) / 2,
          lw = tall ? iw - 130 : iw - ctl - 24;
        p.text(it.n, x, y + (tall ? 40 : it.s ? 36 : 60), 28, { w: 700, max: lw });
        if (it.s && !tall) p.wrap(it.s, x, y + 65, 20, lw, { col: DIM, lh: 23 });
        if (it.t === 'bool')
          p.toggle(it.k, x + iw - 112, tall ? y + 14 : y + (rh - 52) / 2, S[it.k], () => set(it.k, !S[it.k]), this.accA);
        else if (it.t === 'num') {
          const bw = it.act ? 150 : 0;
          if (it.act)
            p.button('act' + it.k, cx, cy - 2, bw - 14, 58, it.act === 'calibrate' ? 'Régler' : 'Mesurer', {
              px: 23,
              off: it.act === 'measure' && !this.app.inVR,
              onClick: () => this.app.action(it.act),
            });
          p.slider(
            it.k,
            cx + bw + 14,
            cy,
            ctl - bw - 14 - 150,
            (S[it.k] - it.min) / (it.max - it.min),
            `${S[it.k]}${it.u || ''}`,
            (f) => set(it.k, Math.round((it.min + f * (it.max - it.min)) / it.st) * it.st),
            this.accA,
          );
        } else {
          const g = 8,
            bw = (ctl - g * (it.o.length - 1)) / it.o.length;
          it.o.forEach(([k, l], j) =>
            p.button(it.k + k, cx + j * (bw + g), cy - 2, bw, 60, l, {
              px: Math.min(24, bw / 6.4),
              on: S[it.k] === k,
              hex: this.accA,
              onClick: () => set(it.k, k),
            }),
          );
        }
      }),
    );
  }

  // ---------------------------------------------------------------- trophées et stats
  trophies(p, R) {
    const s = P.stats,
      st = [
        ['Blocs tranchés', num(s.cuts)],
        ['Meilleur combo', num(s.best)],
        ['Lames', `${dec(s.km)} km`],
        ['Pointe', `${Math.round(s.speed)} km/h`],
        ['Temps de jeu', s.time > 3600 ? `${dec(s.time / 3600)} h` : `${Math.round(s.time / 60)} min`],
      ],
      k = R.tall ? 3 : 5,
      sw = R.w / k;
    st.forEach(([l, v], i) => {
      const x = R.x + (i % k) * sw,
        y = R.y + Math.floor(i / k) * 92;
      p.text(v, x, y + 46, 42, { w: 800 });
      p.text(l, x, y + 76, 21, { col: DIM });
    });
    const n = R.tall ? 2 : 3,
      g = 14,
      y0 = R.y + (R.tall ? 200 : 106),
      rows = Math.ceil(TROPHIES.length / n),
      w = (R.w - g * (n - 1)) / n,
      h = (R.h - (y0 - R.y) - g * (rows - 1)) / rows;
    TROPHIES.forEach((t, i) => {
      const x = R.x + (i % n) * (w + g),
        y = y0 + Math.floor(i / n) * (h + g),
        ok = !!P.trophies[t.k],
        f = t.f ? clamp(t.f(s), 0, 1) : ok ? 1 : 0;
      p.box(x, y, w, h, ok ? 'rgba(255,198,90,.14)' : 'rgba(243,239,230,.04)', ok ? 'rgba(255,198,90,.7)' : LINE, 14);
      icon(p.c, 'trophy', x + 44, y + h / 2, 21, ok ? GOLD : 'rgba(243,239,230,.3)');
      p.text(t.n, x + 84, y + h / 2 - 6, 26, { w: 700, col: ok ? INK : DIM, max: w - 100 });
      p.text(t.s, x + 84, y + h / 2 + 24, 20, { col: DIM, max: w - 100 });
      if (!ok && t.f && f > 0) {
        p.box(x + 84, y + h - 16, w - 104, 6, FAINT, null, 3);
        p.box(x + 84, y + h - 16, (w - 104) * f, 6, GOLD, null, 3);
      }
    });
  }

  // ---------------------------------------------------------------- aide
  help(p, R) {
    const T = [
      [
        'saber',
        'Trancher',
        'Chaque lame a sa couleur. Tranche les blocs de la même couleur, dans le sens de la flèche. Un grand geste franc rapporte jusqu’à 100 points.',
      ],
      [
        'bolt',
        'Supernova',
        'Les belles coupes remplissent la jauge dorée à tes pieds. Quand elle est pleine, serre les deux poignées : points doublés, et tout se coupe dans tous les sens.',
      ],
      ['wave', 'Rubans', 'Sur une note tenue, garde la lame dans la traînée lumineuse jusqu’au bout.'],
      [
        'skull',
        'Mines et murs',
        'Ne touche pas les boules à pics. Penche-toi pour éviter les murs violets, accroupis-toi quand ils passent en hauteur.',
      ],
      [
        'folder',
        'Tes chansons',
        'Copie-les dans le dossier Music du casque, puis « Ajouter mes chansons ». Le jeu trouve le tempo, la batterie, la mélodie et les drops, et en tire cinq niveaux.',
      ],
      [
        'pause',
        'Commandes',
        `Gâchette : valider. Joystick : défiler. Bouton B ou Y en pleine partie : pause. Bouton Meta maintenu : recentrer la vue. Version ${VERSION}.`,
      ],
    ];
    const n = R.tall ? 1 : 2,
      g = 22,
      rows = T.length / n,
      w = (R.w - g * (n - 1)) / n,
      h = (R.h - g * (rows - 1)) / rows;
    T.forEach(([ic, t, s], i) => {
      const x = R.x + (i % n) * (w + g),
        y = R.y + Math.floor(i / n) * (h + g);
      p.box(x, y, w, h, 'rgba(243,239,230,.05)', null, 16);
      icon(p.c, ic, x + 46, y + 44, 21, css(this.accA));
      p.text(t, x + 84, y + 54, 30, { w: 800 });
      p.wrap(s, x + 26, y + 96, R.tall ? 25 : 23, w - 50, { col: 'rgba(243,239,230,.84)', lh: R.tall ? 33 : 30 });
    });
  }

  // ---------------------------------------------------------------- écrans de partie
  box(p, W, H, w, h) {
    const x = (W - w) / 2,
      y = (H - h) / 2;
    p.box(x, y, w, h, BG, css(this.accA, 0.5), 30, 3);
    return { x, y, w, h };
  }
  loading(song) {
    this.screen((p, W, H) => {
      const B = this.box(p, W, H, Math.min(W - 40, 980), 380),
        j = this.app.job,
        f = j?.f ?? 0.02,
        a = this.app.selA;
      p.text(song.name, W / 2, B.y + 80, 44, { al: 'center', w: 800, max: B.w - 80 });
      p.text(j?.text || 'On prépare le niveau', W / 2, B.y + 130, 28, { al: 'center', col: DIM });
      const bx = B.x + 60,
        bw = B.w - 120,
        n = 60,
        c = p.c;
      for (let i = 0; i < n; i++) {
        const on = i / n < f,
          v = 0.2 + 0.8 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23 + 1));
        c.fillStyle = on ? css(i % 3 ? this.accA : this.accB) : FAINT;
        const h = 110 * v;
        c.fillRect(bx + (i * bw) / n, B.y + 240 - h / 2, bw / n - 5, h);
      }
      p.text(`${Math.round(f * 100)} %`, W / 2, B.y + 346, 26, { al: 'center', w: 700 });
    });
  }
  pause() {
    const { app } = this;
    this.screen((p, W, H) => {
      const B = this.box(p, W, H, Math.min(W - 40, 880), 620),
        x = B.x + 60,
        w = B.w - 120;
      p.text('Pause', W / 2, B.y + 96, 60, { al: 'center', w: 800 });
      p.button('go', x, B.y + 136, w, 112, 'Reprendre', {
        fill: css(this.accA),
        icon: 'play',
        px: 42,
        onClick: () => app.resume(),
      });
      const h = (w - 16) / 2;
      p.button('again', x, B.y + 264, h, 84, 'Recommencer', { icon: 'refresh', px: 28, onClick: () => app.replay() });
      p.button('quit', x + h + 16, B.y + 264, h, 84, 'Quitter', { icon: 'exit', px: 28, onClick: () => app.toMenu() });
      let y = B.y + 380;
      for (const [k, l, a, b, st, u] of [
        ['music', 'Musique', 0, 150, 5, ' %'],
        ['sfx', 'Effets', 0, 150, 5, ' %'],
        ['latency', 'Décalage audio', -200, 300, 5, ' ms'],
      ]) {
        p.text(l, x, y + 38, 26, { w: 700 });
        p.slider(
          k,
          x + 250,
          y,
          w - 250 - 140,
          (S[k] - a) / (b - a),
          `${S[k]}${u}`,
          (f) => set(k, Math.round((a + f * (b - a)) / st) * st),
          this.accA,
        );
        y += 70;
      }
    });
  }
  results(r) {
    const { app } = this,
      party = this.party;
    if (party && !r.bot && !r.practice) {
      party.scores[party.turn] = r.score;
    }
    const last = party && party.turn >= party.n - 1;
    const cru = S.voice === 'cru';
    this.screen((p, W, H) => {
      const tall = H > W,
        B = this.box(p, W, H, Math.min(W - 20, 1180), tall ? 1180 : 860),
        x = B.x + 60,
        w = B.w - 120,
        c = p.c;
      let y = B.y;
      p.text(
        r.failed
          ? cru
            ? 'T’as explosé en vol, putain'
            : 'Explosé en vol'
          : r.bot
            ? "L'IA a fini son numéro"
            : r.full
              ? 'Sans faute !'
              : r.song.name,
        x,
        y + 88,
        50,
        { w: 800, max: w - (tall ? 0 : 240) },
      );
      p.text(`${r.song.name}  ·  ${DIFFICULTIES[r.diff].name}${r.practice ? '  ·  entraînement' : ''}`, x, y + 130, 25, {
        col: DIM,
        max: w - 240,
      });
      const col = { S: GOLD, A: css(0x7be08a), B: css(0x5fd0ff), C: INK, D: DIM, E: DIM }[r.rank] || BAD;
      if (r.failed) icon(c, 'skull', B.x + B.w - 150, y + 150, 76, BAD);
      else p.text(r.rank, B.x + B.w - 150, y + 210, 220, { al: 'center', w: 800, col });
      p.text(num(r.score), x, y + 230, 88, { w: 800 });
      p.text(
        r.record
          ? r.old
            ? `Nouveau record ! Avant : ${num(r.old)}`
            : 'Premier score enregistré'
          : r.old
            ? `Ton record : ${num(r.old)}`
            : '',
        x,
        y + 272,
        26,
        { col: GOLD, w: 700 },
      );
      const st = [
          ['Précision', `${dec(r.acc * 100)} %`],
          ['Meilleur combo', num(r.best)],
          ['Tranchés', `${r.cut} / ${r.cut + r.miss + r.bad}`],
          ['Parfaits', num(r.perfect)],
          ['Ratés', num(r.miss + r.bad)],
          ['Pointe', `${Math.round(r.speed)} km/h`],
        ],
        k = tall ? 2 : 3,
        cw = w / k;
      st.forEach(([l, v], i) => {
        const xx = x + (i % k) * cw,
          yy = y + 310 + Math.floor(i / k) * 98;
        p.text(v, xx, yy + 44, 42, { w: 800 });
        p.text(l, xx, yy + 74, 22, { col: DIM });
      });
      y += 310 + Math.ceil(6 / k) * 98 + 8;
      if (r.fresh.length) {
        p.box(x, y, w, 70, 'rgba(255,198,90,.14)', 'rgba(255,198,90,.6)', 14);
        icon(c, 'trophy', x + 40, y + 35, 18, GOLD);
        p.text(`Trophée : ${r.fresh.map((t) => t.n).join(', ')}`, x + 74, y + 45, 27, { w: 700, max: w - 90 });
        y += 86;
      }
      if (party && !r.bot) {
        p.text(
          party.scores
            .map((s, i) => [i, s])
            .sort((a, b) => b[1] - a[1])
            .map(([i, s], q) => `${q + 1}. Joueur ${i + 1} : ${num(s)}`)
            .join('     '),
          x,
          y + 34,
          26,
          { w: 700, max: w, col: last ? GOLD : INK },
        );
        y += 56;
      }
      const by = B.y + B.h - 150,
        h = 100,
        g = 16;
      if (party && !last && !r.bot) {
        p.button('next', x, by, w * 0.6 - g, h, `Au tour du joueur ${party.turn + 2}`, {
          fill: css(this.accA),
          icon: 'users',
          px: 32,
          onClick: () => {
            party.turn++;
            app.replay();
          },
        });
        p.button('menu', x + w * 0.6, by, w * 0.4, h, 'Arrêter là', {
          px: 28,
          onClick: () => {
            this.party = null;
            app.toMenu();
          },
        });
      } else {
        p.button('again', x, by, w * 0.42 - g, h, r.failed ? 'Revanche' : 'Rejouer', {
          fill: css(this.accA),
          icon: 'refresh',
          px: 36,
          onClick: () => {
            if (party) this.party = { n: party.n, turn: 0, scores: [] };
            app.replay();
          },
        });
        p.button('nxt', x + w * 0.42, by, w * 0.29 - g, h, 'Suivant', { icon: 'fast', px: 28, onClick: () => app.next() });
        p.button('menu', x + w * 0.71, by, w * 0.29, h, 'Menu', {
          icon: 'music',
          px: 28,
          onClick: () => {
            if (party) this.party = null;
            app.toMenu();
          },
        });
      }
    });
  }
  calibrate(c) {
    // tape la gâchette en rythme avec le bip : on mesure le retard du son
    this.screen((p, W, H) => {
      const B = this.box(p, W, H, Math.min(W - 40, 900), 560);
      p.text('Décalage audio', W / 2, B.y + 84, 46, { al: 'center', w: 800 });
      p.wrap(
        `Ferme les yeux et appuie ${this.app.inVR ? 'sur la gâchette' : 'ici'} pile sur chaque bip.`,
        B.x + 60,
        B.y + 144,
        28,
        B.w - 120,
        { col: DIM },
      );
      const n = c.taps.length;
      for (let i = 0; i < 12; i++)
        p.box(B.x + 60 + (i * (B.w - 120)) / 12, B.y + 230, (B.w - 120) / 12 - 8, 40, i < n ? css(this.accA) : FAINT, null, 8);
      p.text(c.value === null ? `${n} sur 12` : `${c.value > 0 ? '+' : ''}${c.value} ms`, W / 2, B.y + 360, 64, {
        al: 'center',
        w: 800,
      });
      p.spot('tap', B.x + 40, B.y + 200, B.w - 80, 200, { onClick: () => {}, passive: true });
      p.button('cok', B.x + 60, B.y + 440, (B.w - 140) / 2, 84, c.value === null ? 'Annuler' : 'Recommencer', {
        px: 28,
        onClick: () => (c.value === null ? this.app.endCalibrate() : this.app.action('calibrate')),
      });
      p.button('cset', B.x + 80 + (B.w - 140) / 2, B.y + 440, (B.w - 140) / 2, 84, 'Garder', {
        px: 28,
        fill: css(this.accA),
        off: c.value === null,
        onClick: () => {
          set('latency', c.value);
          this.app.endCalibrate();
        },
      });
    });
  }
  filesInVR() {
    this.screen((p, W, H) => {
      const B = this.box(p, W, H, Math.min(W - 40, 960), 520);
      icon(p.c, 'folder', W / 2, B.y + 92, 44, css(this.accA));
      p.text('Ajouter tes chansons', W / 2, B.y + 196, 46, { al: 'center', w: 800 });
      p.wrap(
        "Le casque n'ouvre ses fichiers qu'en dehors de la VR. On sort une seconde, tu choisis ton dossier, et tu reviens : tes morceaux seront dans la liste.",
        B.x + 70,
        B.y + 250,
        27,
        B.w - 140,
        { col: DIM, lh: 38 },
      );
      const w = (B.w - 140 - 16) / 2;
      p.button('fback', B.x + 70, B.y + 400, w, 88, 'Plus tard', { px: 28, onClick: () => this.open('songs') });
      p.button('fgo', B.x + 86 + w, B.y + 400, w, 88, 'Choisir mon dossier', {
        px: 28,
        fill: css(this.accA),
        icon: 'folder',
        onClick: () => this.app.leaveForFiles(),
      });
    });
  }
}
