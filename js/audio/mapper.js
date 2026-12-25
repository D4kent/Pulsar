// mapper.js — Le chorégraphe.
// Il prend la partition rythmique de analyzer.js et la transforme en blocs à trancher.
// Deux questions, dans l'ordre :
//   QUAND ? → on garde les frappes les plus marquantes, selon la difficulté et l'énergie du passage.
//   OÙ et COMMENT ? → une "recherche en faisceau" (beam search) teste des milliers d'enchaînements
//                     et garde ceux où les bras coulent naturellement d'un bloc au suivant.
//
// Le mot-clé, c'est la PARITÉ : après un coup vers le bas, le poignet est prêt pour un coup vers le haut.
// Un niveau qui respecte la parité se danse ; un niveau qui l'ignore te bousille le poignet.

export const DIFFICULTIES = [
  {
    id: 'facile',
    name: 'Facile',
    njs: 8.5,
    reach: 1.15,
    nps: 1.15,
    gap: 0.42,
    hand: 0.72,
    vmax: 2.6,
    metric: [1, 0.5, 0.18],
    tint: '#7be08a',
  },
  {
    id: 'normal',
    name: 'Normal',
    njs: 10,
    reach: 1.0,
    nps: 1.95,
    gap: 0.26,
    hand: 0.44,
    vmax: 3.8,
    metric: [1, 0.72, 0.3],
    tint: '#5fd0ff',
  },
  {
    id: 'difficile',
    name: 'Difficile',
    njs: 12.2,
    reach: 0.86,
    nps: 3.05,
    gap: 0.185,
    hand: 0.33,
    vmax: 5.8,
    metric: [1, 0.88, 0.55],
    tint: '#ffc24a',
  },
  {
    id: 'expert',
    name: 'Expert',
    njs: 14.8,
    reach: 0.74,
    nps: 4.6,
    gap: 0.112,
    hand: 0.215,
    vmax: 8.5,
    metric: [1, 0.94, 0.78],
    tint: '#ff7a4a',
  },
  {
    id: 'cosmique',
    name: 'Cosmique',
    njs: 17.8,
    reach: 0.66,
    nps: 6.4,
    gap: 0.078,
    hand: 0.15,
    vmax: 13,
    metric: [1, 0.97, 0.9],
    tint: '#ff4fd8',
  },
];

// Directions de coupe : 0=haut puis dans le sens des aiguilles d'une montre, 8 = n'importe laquelle.
const Q = Math.SQRT1_2;
export const DX = [0, Q, 1, Q, 0, -Q, -1, -Q, 0];
export const DY = [1, Q, 0, -Q, -1, -Q, 0, Q, 0];
export const ANY = 8;
const MIRROR_DIR = [0, 7, 6, 5, 4, 3, 2, 1, 8];

export function rng(seed) {
  // générateur pseudo-aléatoire : même graine = même niveau, toujours
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ce que chaque main fait naturellement (écrit pour la main droite, on miroite pour la gauche).
// parité 0 = coup "descendant", parité 1 = coup "remontant".
const HAND_DIRS = [
  [
    [4, 0],
    [5, 0.22],
    [3, 0.34],
    [6, 0.8],
  ],
  [
    [0, 0],
    [1, 0.22],
    [7, 0.34],
    [2, 0.8],
  ],
];
// Styles de danse. Chaque phrase musicale (4 mesures) en reçoit un, et le même refrain garde le même.
// dirs : bonus/malus par direction (main droite). lane : par colonne, de l'intérieur vers l'extérieur.
const STYLES = {
  vertical: { min: 0, dirs: { 4: -0.1, 0: -0.1 } },
  large: { min: 0, dirs: {}, lane: { 3: -0.45, 2: 0.25 } },
  escalier: { min: 1, dirs: {}, stairs: 0.55 },
  diagonales: { min: 1, dirs: { 5: -0.95, 1: -0.95, 4: 0.35, 0: 0.35 } },
  eventail: { min: 2, dirs: { 3: -1.05, 7: -1.05, 4: 0.35, 0: 0.35 }, lane: { 3: -0.2 } },
  vague: { min: 2, dirs: { 5: -0.45, 1: -0.45, 3: -0.4, 7: -0.4 }, turn: -0.85 },
  ciseaux: { min: 3, dirs: { 6: -1.5, 2: -1.5, 5: -0.5, 1: -0.5, 4: 0.3, 0: 0.3 }, lane: { 3: -0.15 } },
  croise: { min: 3, dirs: { 5: -0.7, 1: -0.6 }, lane: { 1: -0.75, 0: -0.9 } },
};

const FOCUS = {
  tout: { g: [1, 0.55, 0.6, 1, 0.42], h: 0.75 },
  batterie: { g: [1.15, 0.4, 0.3, 1.15, 0.6], h: 0.12 },
  melodie: { g: [0.35, 0.35, 0.9, 0.3, 0.1], h: 1.35 },
  basse: { g: [1.1, 1.25, 0.3, 0.5, 0.1], h: 0.3 },
};

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const angleGap = (a, b) => {
  const d = Math.abs(a - b) % 8;
  return Math.min(d, 8 - d);
}; // en crans de 45°

// ------------------------------------------------------------------ QUAND : choisir les frappes

function pickEvents(a, D, opt, rand) {
  const { slots: s } = a,
    G = 5,
    n = s.n,
    f = FOCUS[opt.focus] || FOCUS.tout;
  const bar = new Int32Array(n),
    pos = new Int32Array(n),
    raw = new Float32Array(n);
  const nBars = a.barBeat.length;
  let b = 0;
  for (let i = 0; i < n; i++) {
    while (b < nBars - 1 && s.beat[i] >= a.barBeat[b + 1]) b++;
    bar[i] = b;
    pos[i] = Math.round((s.beat[i] - a.barBeat[b] + s.frac[i]) * 24); // 24 crans par temps : couvre droit ET ternaire
    let v = f.h * s.harm[i],
      top = v;
    for (let g = 0; g < G; g++) {
      const x = f.g[g] * s.g[i * G + g];
      v += x;
      if (x > top) top = x;
    }
    raw[i] = 0.62 * top + 0.38 * (v / 1.6);
  }
  // Mesures jumelles : on moyenne leurs reliefs, pour que le même riff donne le même rythme de blocs.
  const twinSum = new Map();
  for (let i = 0; i < n; i++) {
    const key = (a.twin[bar[i]] >= 0 ? a.twin[bar[i]] : bar[i]) * 128 + pos[i],
      e = twinSum.get(key) || { v: 0, n: 0 };
    e.v += raw[i];
    e.n++;
    twinSum.set(key, e);
  }
  const sal = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const e = twinSum.get((a.twin[bar[i]] >= 0 ? a.twin[bar[i]] : bar[i]) * 128 + pos[i]);
    // Poids métrique : plus la subdivision est rapide (en secondes), moins elle est prioritaire dans les niveaux faciles.
    const fr = pos[i] % 24,
      part = fr === 0 ? 1 : fr === 12 ? 2 : fr % 6 === 0 ? 4 : fr % 8 === 0 ? 3 : 8;
    const lvl = clamp(Math.log2(0.46 / (60 / a.bpm / part)), 0, 2),
      k0 = Math.min(1, Math.floor(lvl));
    const m = (D.metric[k0] + (lvl - k0) * (D.metric[k0 + 1] - D.metric[k0])) * (part === 8 ? 0.8 : 1);
    const down = pos[i] === 0 ? 1.16 : pos[i] % 48 === 0 ? 1.05 : 1;
    sal[i] = (0.55 * raw[i] + 0.45 * (e.v / e.n)) * m * down;
  }
  // Une case ne compte que si on entend vraiment une attaque à cet endroit.
  const heard = new Uint8Array(n);
  for (let i = 0, k = 0; i < n; i++) {
    while (k < a.onsets.length && a.onsets[k] < s.t[i] - 0.034) k++;
    heard[i] = (k < a.onsets.length && a.onsets[k] <= s.t[i] + 0.034) || raw[i] > 0.62 ? 1 : 0;
  }
  const chosen = new Uint8Array(n),
    floor = 0.2 + 0.05 * (4 - opt.difficulty);
  const start = Math.max(1.6, 0),
    end = a.duration - 0.9;
  const okGap = (i) => {
    for (let k = i - 1; k >= 0 && s.t[i] - s.t[k] < D.gap - 0.006; k--) if (chosen[k]) return false;
    for (let k = i + 1; k < n && s.t[k] - s.t[i] < D.gap - 0.006; k++) if (chosen[k]) return false;
    return true;
  };
  // Fenêtre par fenêtre (2 mesures) : on trie par relief et on prend jusqu'au quota.
  let i0 = 0;
  while (i0 < n) {
    let i1 = i0;
    while (i1 < n && bar[i1] < bar[i0] + 2) i1++;
    const dur = (i1 < n ? s.t[i1] : a.duration) - s.t[i0];
    const en = (a.barEnergy[bar[i0]] + a.barEnergy[Math.min(nBars - 1, bar[i0] + 1)]) / 2;
    const quota = D.nps * opt.density * (0.42 + 0.9 * en) * dur;
    // Régularité : une case dont les sœurs (même place dans les autres temps) sont fortes gagne un bonus.
    const byPos = new Map();
    for (let i = i0; i < i1; i++) {
      const k = pos[i] % 24,
        e = byPos.get(k) || [0, 0];
      e[0] += sal[i];
      e[1]++;
      byPos.set(k, e);
    }
    const list = [];
    for (let i = i0; i < i1; i++) {
      if (s.t[i] < start || s.t[i] > end) continue;
      const e = byPos.get(pos[i] % 24);
      if (heard[i] && raw[i] > floor * 0.8) list.push([i, 0.8 * sal[i] + 0.2 * (e[0] / e[1]) + rand() * 0.02]);
    }
    list.sort((x, y) => y[1] - x[1]);
    let count = 0;
    for (const [i, v] of list) {
      if (count >= quota || v < floor) break;
      if (okGap(i)) {
        chosen[i] = 1;
        count++;
      }
    }
    i0 = i1;
  }
  const ev = [];
  const strong = [];
  for (let i = 0; i < n; i++) if (chosen[i]) strong.push(raw[i]);
  strong.sort((x, y) => x - y);
  const pct = (p) => strong[clamp(Math.floor(p * (strong.length - 1)), 0, strong.length - 1)] ?? 9;
  const share = [0.05, 0.09, 0.14, 0.17, 0.2][opt.difficulty],
    hiCut = pct(1 - share * 1.6);
  const secStart = a.sections.map((x) => x.t0);
  for (let i = 0; i < n; i++) {
    if (!chosen[i]) continue;
    const g = (k) => s.g[i * G + k],
      t = s.t[i];
    const kick = g(0),
      snare = g(3),
      mel = s.harm[i] * 0.9,
      hat = g(4) * 0.55;
    const kind = Math.max(kick, snare, mel, hat);
    ev.push({
      t,
      bar: bar[i],
      pos: pos[i],
      v: raw[i],
      pan: s.pan[i],
      pitch: s.pitch[i],
      sus: s.sustain[i],
      kind: kind === kick ? 'kick' : kind === snare ? 'snare' : kind === mel ? 'mel' : 'hat',
      accent: raw[i] >= hiCut && pos[i] % (a.bpm < 96 ? 12 : 24) === 0,
      head: secStart.some((x) => Math.abs(x - t) < 0.09),
      two: false,
      hold: 0,
    });
  }
  // Doubles : les deux mains en même temps, seulement sur les gros accents et si les bras ont le temps.
  const need = Math.max(D.hand, 0.2) * 0.98,
    gone = new Set();
  let since = 99;
  for (let i = 0; i < ev.length; i++) {
    if (gone.has(i)) continue;
    const e = ev[i];
    since++;
    if (opt.oneSaber || !(e.head || (e.accent && since > 1 && rand() < 0.7))) continue;
    // Si une petite note colle trop au gros accent, elle s'efface : ça crée une respiration avant l'impact.
    const near = [];
    for (let k = i - 1; k >= 0 && e.t - ev[k].t < need; k--) if (!gone.has(k)) near.push(k);
    for (let k = i + 1; k < ev.length && ev[k].t - e.t < need; k++) near.push(k);
    if (near.some((k) => ev[k].two || ev[k].v > e.v) || near.length > (e.head ? 4 : 2)) continue;
    near.forEach((k) => gone.add(k));
    e.two = true;
    since = 0;
  }
  for (let i = ev.length - 1; i >= 0; i--) if (gone.has(i)) ev.splice(i, 1);
  // Rubans : sur une note tenue, on garde la lame dans une traînée de plasma pendant que l'autre main bosse.
  if (opt.ribbons) {
    let busy = -1,
      cool = 0;
    const minHold = Math.max(0.5, (60 / a.bpm) * 0.9);
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      cool -= 1;
      if (e.two || e.t < busy || cool > 0 || e.sus < minHold || e.kind === 'hat') continue;
      let stop = Math.min(e.t + Math.min(e.sus, 3.2), end);
      if (opt.oneSaber) stop = Math.min(stop, (ev[i + 1]?.t ?? end) - D.hand);
      else
        for (let k = i + 1, last = e.t; k < ev.length && ev[k].t < stop + D.hand; k++) {
          if (ev[k].two || ev[k].t - last < D.hand * 1.08) {
            stop = Math.min(stop, ev[k].t - D.hand * 0.9);
            break;
          }
          last = ev[k].t;
        }
      if (stop - e.t < minHold) continue;
      e.hold = stop - e.t;
      busy = stop;
      cool = 5 - Math.min(3, opt.difficulty);
    }
  }
  return ev;
}

// ------------------------------------------------------------------ les murs (choisis avant les notes, qui s'y adaptent)

function pickWalls(a, ev, opt, rand) {
  const walls = [];
  if (opt.walls === 'off') return walls;
  const beat = 60 / a.bpm,
    cardio = opt.walls === 'cardio',
    nBars = a.barBeat.length;
  const every = cardio ? 2 : [16, 12, 8, 8, 8][opt.difficulty];
  const inside = (t0, t1) => ev.filter((e) => e.t > t0 - 0.3 && e.t < t1 + 0.25);
  let last = -9,
    side = rand() < 0.5 ? 0 : 1,
    flavour = 0;
  for (let b = 4; b < nBars - 2; b++) {
    if (b - last < every) continue;
    const t = a.barT[b],
      len = clamp(beat * (cardio ? 1.5 : 1), 0.4, 0.9);
    const evs = inside(t, t + len);
    if (evs.some((e) => e.two || e.hold) || evs.length > (opt.difficulty >= 3 ? 5 : 3)) continue;
    const pick = cardio ? flavour % 3 : flavour % 4;
    if (cardio ? pick < 2 : pick === 1) walls.push({ t, d: len, x: 0, w: 4, y: 2, kind: 'accroupi' });
    else if (pick === 3 || (pick === 0 && opt.difficulty === 0)) {
      const long = clamp((a.barT[b + 1] - t) * 2, 1.5, 5);
      walls.push({ t, d: long, x: side ? 3 : 0, w: 1, y: 0, kind: 'flanc' });
    } else {
      walls.push({ t, d: len, x: side ? 2 : 0, w: 2, y: 0, kind: 'esquive' });
      const t2 = t + Math.max(beat * 2, 1.1),
        e2 = inside(t2, t2 + len);
      if (opt.difficulty > 0 && !e2.some((e) => e.two || e.hold) && e2.length <= 4)
        walls.push({ t: t2, d: len, x: side ? 0 : 2, w: 2, y: 0, kind: 'esquive' });
    }
    side ^= 1;
    flavour++;
    last = b;
  }
  return walls;
}

// ------------------------------------------------------------------ OÙ et COMMENT : la chorégraphie

function choreograph(a, ev, walls, D, opt, rand) {
  const diff = opt.difficulty,
    BEAM = 22,
    INF = 1e6;
  const cross1 = [INF, INF, 1.25, 0.75, 0.55][diff],
    cross2 = [INF, INF, INF, 2.3, 1.6][diff];
  const face = [INF, INF, 2.4, 1.7, 1.2][diff]; // blocs devant le nez : ils cachent les suivants
  const diag = [INF, 0.6, 0.05, 0, 0][diff],
    sideways = [INF, 1.5, 0.45, 0.2, 0.15][diff];
  const rowCost = [
    [0, 0.75, 1.7],
    [0, 0.45, 0.75],
    [0, 0.2, 0.18],
    [0, 0.12, 0.08],
    [0, 0.08, 0.05],
  ][diff];
  const resetTime = [1.0, 1.05, 1.15, 1.2, 1.2][diff];
  const committed = new Map();
  const sectionOf = (t) => {
    let k = 0;
    while (k < a.sections.length - 1 && a.sections[k + 1].t0 <= t + 0.05) k++;
    return k;
  };
  const seen = {},
    mirrorSec = a.sections.map((s) => {
      const c = (seen[s.label] = (seen[s.label] || 0) + 1);
      return c % 2 === 0;
    });

  // Un style par phrase de 4 mesures. La clé (section + numéro de phrase) garantit que le refrain se danse pareil.
  const pool = Object.entries(STYLES).filter(([, v]) => v.min <= diff),
    styleOf = new Map();
  const styleAt = (bar) => {
    const sec = a.sections.findIndex((q) => bar >= q.barA && bar < q.barB),
      q = a.sections[Math.max(0, sec)];
    const key = `${q.label}:${((bar - q.barA) >> 2) % 4}`;
    if (!styleOf.has(key)) {
      const prev = [...styleOf.values()].slice(pool.length > 3 ? -2 : -1);
      const choice = pool.filter(([k]) => !prev.includes(k));
      styleOf.set(key, choice[Math.floor(rand() * choice.length)][0]);
    }
    return STYLES[styleOf.get(key)];
  };

  const blocked = (x, y, t) => {
    for (const w of walls) {
      if (t < w.t - 0.32 || t > w.t + w.d + 0.2) continue;
      if (w.kind === 'accroupi') {
        if (y === 2) return true;
      } else if (x >= w.x && x < w.x + w.w) return true;
      if (w.kind === 'esquive' && (w.x === 0 ? x === 1 || x === 0 : x === 2 || x === 3)) return true;
    }
    return false;
  };

  // Coût d'UN coup d'une main, sachant ce que cette main vient de faire. Plus c'est bas, plus c'est naturel.
  const cost1 = (st, e, h, x, y, d, par, base, noise) => {
    const me = st.h[h],
      ot = st.h[1 - h];
    let c = base + noise + rowCost[y];
    const xr = h ? x : 3 - x; // on raisonne toujours comme si c'était la main droite
    if (opt.oneSaber) c += [0.35, 0.05, 0, 0.12][xr];
    else c += xr === 2 ? 0 : xr === 3 ? 0.1 : xr === 1 ? cross1 : cross2;
    const sty = e.style,
      dr = h ? d : MIRROR_DIR[d];
    c += sty.dirs[dr] || 0;
    if (sty.lane) c += sty.lane[xr] || 0;
    if (sty.stairs) c += par === 0 ? (y === 0 ? 0 : sty.stairs * 0.6) : y === 2 ? -sty.stairs * 0.4 : sty.stairs * 0.6;
    if (y === 1 && (x === 1 || x === 2)) c += face;
    if (d & 1) c += diag;
    else if (d === 2 || d === 6) c += sideways;
    if (c >= INF) return INF;
    const gap = e.t - me.t;
    if (gap < D.hand - 0.004 || e.t < me.busy + 0.1) return INF;
    const relaxed = gap > resetTime;
    if (me.par >= 0 && me.par === par && !relaxed) return INF; // parité cassée : interdit
    if (me.par >= 0 && me.par === par) c += 0.35;
    if (relaxed && par === 1) c += 0.3; // au repos, on commence plutôt vers le bas
    if (me.par >= 0 && !relaxed) {
      const turn = angleGap((me.d + 4) % 8, d); // 0 = demi-tour parfait
      c += [0, 0.1, 0.85, 3, 6][turn] * clamp(0.42 / gap, 0.35, 2.2);
      if (turn === 1 && sty.turn) c += sty.turn;
    }
    // Trajet entre la fin du coup précédent et le début de celui-ci.
    const ex = me.x + DX[me.d] * 0.85,
      ey = me.y + DY[me.d] * 0.85,
      nx = x - DX[d] * 0.85,
      ny = y - DY[d] * 0.85;
    if (me.par >= 0) {
      const v = Math.hypot(nx - ex, (ny - ey) * 0.9) / Math.max(0.08, gap);
      if (v > D.vmax * 1.7 && gap < 0.8) return INF;
      c += 0.9 * (v / D.vmax) ** 2;
    }
    // Relations avec l'autre main : pas de blocs superposés, pas de poignées qui se cognent.
    const dt = e.t - ot.t;
    if (dt > 0.001 && dt < 0.42) {
      if (ot.x === x && ot.y === y) c += dt < 0.16 ? 5 : 1;
      if (
        dt < 0.26 &&
        Math.abs(ot.x - x) === 1 &&
        ot.y === y &&
        DX[ot.d] * Math.sign(x - ot.x) > 0.5 &&
        DX[d] * Math.sign(ot.x - x) > 0.5
      )
        c += 3;
      if (h ? ot.x > x : ot.x < x) c += 0.7;
    }
    // La musique décide : graves en bas, aigus en haut, son à droite → bloc à droite.
    const want = e.kind === 'kick' ? 0 : e.kind === 'snare' ? (e.v > 0.9 ? 2 : 1) : e.kind === 'mel' ? e.pitch * 2 : 1.6;
    c += (e.kind === 'mel' ? 0.34 : 0.24) * Math.abs(y - want) * (diff ? 1 : 0.3);
    if (e.kind === 'kick' && par === 1) c += 0.12;
    if (Math.abs(e.pan) > 0.18 && diff > 1) c += 0.16 * Math.abs(x - (1.5 + 1.7 * e.pan));
    // Un peu de variété : on évite de resservir trois fois le même coup.
    if (me.prev && me.prev[0] === x && me.prev[1] === y && me.prev[2] === d) c += [0.1, 0.16, 0.34, 0.4, 0.4][diff] * me.rep;
    // Riff déjà entendu : on reprend la même choré (ou son miroir la deuxième fois).
    const ref = e.ref?.[h];
    if (ref) {
      if (ref[0] === x && ref[1] === y && ref[2] === d) c -= 1.15;
      else if (ref[2] === d) c -= 0.45;
    } else if (e.ref) c += 0.55;
    if (blocked(x, y, e.t)) c += 60;
    return c;
  };

  const options = (st, e, h, keep) => {
    const out = [],
      me = st.h[h],
      relaxed = e.t - me.t > resetTime;
    for (let par = 0; par < 2; par++) {
      if (!relaxed && me.par === par) continue;
      for (const [d0, dc] of HAND_DIRS[par]) {
        const d = h ? d0 : MIRROR_DIR[d0];
        for (let x = 0; x < 4; x++)
          for (let y = 0; y < 3; y++) {
            const c = cost1(st, e, h, x, y, d, par, dc, e.noise[(x * 3 + y) * 8 + d] * 0.3);
            if (c < 200) out.push({ h, x, y, d, par, c });
          }
      }
    }
    out.sort((p, q) => p.c - q.c);
    return out.length > keep ? out.slice(0, keep) : out;
  };

  const step = (st, e, moves, c) => {
    const h = [st.h[0], st.h[1]];
    let run = st.run,
      bal = st.bal;
    for (const m of moves) {
      const o = h[m.h],
        same = o.prev && o.prev[0] === m.x && o.prev[1] === m.y && o.prev[2] === m.d;
      h[m.h] = {
        x: m.x,
        y: m.y,
        d: m.d,
        par: m.par,
        t: e.t,
        busy: e.hold ? e.t + e.hold : -1,
        prev: o.last,
        last: [m.x, m.y, m.d],
        rep: same ? o.rep + 1 : 1,
      };
      bal += m.h ? 1 : -1;
    }
    run = moves.length > 1 ? 0 : st.lastH === moves[0].h ? run + 1 : 0;
    return { h, c, run, bal, lastH: moves.length > 1 ? -1 : moves[0].h, from: st, e, moves };
  };

  const fresh = (h) => ({ x: h ? 2 : 1, y: 0, d: 4, par: -1, t: -9, busy: -1, prev: null, last: null, rep: 1 });
  let beam = [{ h: [fresh(0), fresh(1)], c: 0, run: 0, bal: 0, lastH: -1, from: null, e: null, moves: null }];
  const out = [];
  const flush = () => {
    const path = [];
    for (let s = beam[0]; s && s.e; s = s.from) path.push(s);
    path.reverse();
    for (const s of path) {
      for (const m of s.moves) {
        out.push({
          t: s.e.t,
          x: m.x,
          y: m.y,
          hand: m.h,
          dir: m.d,
          par: m.par,
          hold: s.e.hold || 0,
          v: s.e.v,
          kind: s.e.kind,
          head: s.e.head,
          two: s.moves.length > 1,
        });
        const key = s.e.bar * 128 + s.e.pos,
          rec = committed.get(key) || [null, null];
        rec[m.h] = [m.x, m.y, m.d];
        committed.set(key, rec);
      }
    }
    beam = [{ ...beam[0], c: 0, from: null, e: null, moves: null }];
  };

  let window = ev.length ? ev[0].bar >> 1 : 0;
  for (const e of ev) {
    if (e.bar >> 1 !== window) {
      flush();
      window = e.bar >> 1;
    }
    // Référence de choré : la mesure jumelle déjà posée.
    const tw = a.twin[e.bar];
    e.ref = null;
    if (tw >= 0) {
      const r = committed.get(tw * 128 + e.pos);
      if (r) {
        const mir = !opt.oneSaber && diff > 1 && mirrorSec[sectionOf(e.t)];
        const flip = (q) => q && [3 - q[0], q[1], MIRROR_DIR[q[2]]];
        e.ref = mir ? [flip(r[1]), flip(r[0])] : r;
      }
    }
    e.noise = Array.from({ length: 96 }, rand);
    e.style = styleAt(e.bar);
    const next = [];
    for (const st of beam) {
      if (e.two) {
        const L = options(st, e, 0, 9),
          R = options(st, e, 1, 9);
        for (const l of L)
          for (const r of R) {
            if (l.x >= r.x) continue;
            let c = st.c + l.c + r.c;
            if (l.y !== r.y) c += diff < 3 ? 2.5 : 0.5;
            if (l.par !== r.par) c += diff < 3 ? 2 : 0.4;
            // Deux coups vers l'intérieur en même temps : les manettes se cogneraient. Interdit, sauf en diagonale et bien écartés.
            const inL = DX[l.d] > 0.5,
              inR = DX[r.d] < -0.5,
              gapX = r.x - l.x;
            if (inL && inR) {
              if (l.d === 2 || r.d === 6 || gapX < 3) continue;
              c += 1.4;
            } else if (gapX === 1 && (inL || inR)) {
              if (l.d === 2 || r.d === 6) continue;
              c += 4;
            }
            if (l.d === MIRROR_DIR[r.d]) c -= 0.25; // symétrie = coup satisfaisant
            next.push(step(st, e, [l, r], c));
          }
        if (!L.length || !R.length) {
          for (const m of L.concat(R)) next.push(step(st, e, [m], st.c + m.c + 3));
        }
      } else {
        for (let h = opt.oneSaber ? 1 : 0; h < 2; h++) {
          for (const m of options(st, e, h, 12)) {
            let c = st.c + m.c;
            if (!opt.oneSaber) {
              if (st.lastH === h) c += 0.5 + 0.7 * st.run;
              c += 0.06 * Math.max(0, h ? st.bal : -st.bal);
            }
            next.push(step(st, e, [m], c));
          }
        }
      }
    }
    if (!next.length) continue; // impossible proprement : on saute la note plutôt que de tordre un poignet
    next.sort((p, q) => p.c - q.c);
    // On garde des états variés : inutile d'avoir 22 copies de la même position.
    const kept = [],
      tags = new Set();
    for (const s of next) {
      const tag = `${s.h[0].x}${s.h[0].y}${s.h[0].d}|${s.h[1].x}${s.h[1].y}${s.h[1].d}|${s.lastH}`;
      if (tags.has(tag)) continue;
      tags.add(tag);
      kept.push(s);
      if (kept.length >= BEAM) break;
    }
    beam = kept;
  }
  flush();
  return out;
}

// ------------------------------------------------------------------ finitions

// Tours : deux blocs empilés dans l'axe du coup, tranchés d'un seul geste. Le kif des gros accents.
function addTowers(notes, D, opt, rand) {
  if (opt.difficulty < 2) return notes;
  const extra = [],
    chance = [0, 0, 0.16, 0.3, 0.38][opt.difficulty];
  const vs = notes.map((n) => n.v).sort((x, y) => x - y),
    cut = vs[Math.floor(vs.length * 0.8)] ?? 9;
  notes.forEach((n, i) => {
    if (n.hold || n.v < cut || rand() > chance || n.dir === 2 || n.dir === 6) return;
    const near = notes.filter((m, k) => k !== i && Math.abs(m.t - n.t) < Math.max(0.22, D.hand * 1.15));
    if (near.some((m) => m.hand === n.hand)) return;
    const x = n.x + Math.round(DX[n.dir] * 1.2),
      y = n.y + Math.round(DY[n.dir] * 1.2);
    const x0 = n.x - Math.round(DX[n.dir] * 1.2),
      y0 = n.y - Math.round(DY[n.dir] * 1.2);
    const free = (p, q) =>
      p >= 0 &&
      p < 4 &&
      q >= 0 &&
      q < 3 &&
      !(q === 1 && (p === 1 || p === 2) && opt.difficulty < 4) &&
      !near.some((m) => m.x === p && Math.abs(m.y - q) < 2);
    if (free(x, y)) extra.push({ ...n, x, y, tower: true });
    else if (free(x0, y0)) extra.push({ ...n, x: x0, y: y0, tower: true });
  });
  return notes.concat(extra).sort((p, q) => p.t - q.t || p.hand - q.hand);
}

function addMines(a, notes, walls, opt, rand) {
  const mines = [];
  const boost = opt.mineRate || 1;
  if (!opt.mines || (opt.difficulty < 1 && boost < 2)) return mines;
  const rate = [0.01, 0.014, 0.036, 0.06, 0.085][opt.difficulty] * boost,
    s = a.slots;
  let last = -9;
  for (let i = 0; i < s.n; i++) {
    const t = s.t[i];
    if (t < 6 || t > a.duration - 2 || (s.frac[i] !== 0 && s.frac[i] !== 0.5) || t - last < 0.35) continue;
    if (rand() > rate * 1.6) continue;
    const near = notes.filter((n) => n.t - t < 0.5 && t - (n.t + n.hold) < 0.36);
    const safe = (x, y) => {
      if (walls.some((w) => t > w.t - 0.4 && t < w.t + w.d + 0.3)) return false;
      return near.every((n) => {
        const pts = [
          [n.x, n.y],
          [n.x - DX[n.dir] * 1.3, n.y - DY[n.dir] * 1.3],
          [n.x + DX[n.dir] * 1.3, n.y + DY[n.dir] * 1.3],
        ];
        return pts.every(([p, q]) => Math.hypot(p - x, q - y) > 1.1);
      });
    };
    const cells = [
      [0, 0],
      [3, 0],
      [0, 1],
      [3, 1],
      [0, 2],
      [3, 2],
      [1, 2],
      [2, 2],
      [1, 0],
      [2, 0],
    ].filter(([x, y]) => safe(x, y));
    if (!cells.length) continue;
    const [x, y] = cells[Math.floor(rand() * cells.length)];
    mines.push({ t, x, y });
    if (rand() < 0.45 && safe(3 - x, y)) mines.push({ t, x: 3 - x, y });
    last = t;
  }
  return mines;
}

export function buildLevel(a, options = {}) {
  const opt = {
    difficulty: 1,
    density: 1,
    focus: 'tout',
    seed: 1,
    mines: true,
    walls: 'normal',
    ribbons: true,
    oneSaber: false,
    ...options,
  };
  const D = DIFFICULTIES[opt.difficulty],
    rand = rng(opt.seed * 7919 + opt.difficulty * 104729 + Math.round(a.duration * 100));
  const conf = opt.oneSaber ? { ...D, gap: Math.max(D.gap, D.hand), nps: D.nps * 0.62 } : D;
  const ev = pickEvents(a, conf, opt, rand);
  const walls = pickWalls(a, ev, opt, rand);
  let notes = choreograph(a, ev, walls, conf, opt, rand);
  notes = addTowers(notes, conf, opt, rand);
  const mines = addMines(a, notes, walls, opt, rand);

  // Blocs dorés (bonus) : le premier de chaque grande section, et le tout dernier du morceau.
  let gold = 0;
  for (const n of notes)
    if (n.head && !n.hold && !n.tower && gold < 12) {
      n.gold = true;
      gold++;
    }
  const tail = notes[notes.length - 1];
  if (tail) {
    tail.gold = true;
    tail.final = true;
    tail.hold = 0;
  }

  // Courbe des rubans : la lame suit une trajectoire douce vers une case voisine.
  for (const n of notes) {
    if (!n.hold) continue;
    const dir = n.hand ? 1 : -1,
      side = n.hand ? [2, 3] : [0, 1];
    const tx = clamp(n.x + (rand() < 0.5 ? dir : 0), side[0], side[1]),
      ty = clamp(n.y + (n.y === 0 ? 1 : n.y === 2 ? -1 : rand() < 0.5 ? 1 : -1), 0, 2);
    n.ribbon = {
      x1: opt.difficulty ? tx : n.x,
      y1: opt.difficulty ? ty : n.y,
      sway: opt.difficulty > 1 ? (rand() - 0.5) * 0.9 : 0,
    };
    n.dir = opt.difficulty < 2 ? n.dir : n.dir;
  }

  // Note de difficulté sur 10 (affichée dans le menu) : densité, pics, vitesse.
  const span = notes.length ? notes[notes.length - 1].t - notes[0].t : 1;
  let peak = 0;
  for (let i = 0, j = 0; i < notes.length; i++) {
    while (notes[i].t - notes[j].t > 4) j++;
    peak = Math.max(peak, (i - j + 1) / 4);
  }
  const nps = notes.length / Math.max(1, span);
  return {
    difficulty: opt.difficulty,
    njs: D.njs,
    reach: D.reach,
    notes,
    mines,
    walls,
    stats: { count: notes.length, nps, peak, stars: clamp(0.55 * nps + 0.32 * peak + (D.njs - 8) * 0.16, 0.4, 10) },
  };
}
