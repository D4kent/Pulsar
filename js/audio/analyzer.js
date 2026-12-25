// analyzer.js — L'oreille du jeu.
// Entrée : la forme d'onde brute du morceau (gauche + droite). Sortie : tout ce qu'un musicien noterait :
// tempo, position de chaque temps, frappes (kick, caisse claire, charley, basse, mélodie), sections, drops, tonalité.
//
// Les étapes :
//  1. STFT : on découpe le son en tranches de 46 ms et on passe chacune dans une FFT → un spectrogramme.
//  2. HPSS : on sépare le percussif (traits verticaux) du mélodique (traits horizontaux) avec des filtres médians.
//  3. SuperFlux : on mesure ce qui APPARAÎT d'une tranche à l'autre → les attaques ("onsets").
//  4. Tempo : autocorrélation (le son se ressemble-t-il à lui-même X ms plus tard ?), puis affinage au millième.
//  5. Suivi des temps par programmation dynamique, pour les morceaux joués par de vrais humains qui flottent.
//  6. Mesures, sections et drops par auto-similarité.

import { FFT, hann } from './fft.js';

export const ANALYSIS_VERSION = 3;
export const ANALYSIS_SR = 22050;
const N = 1024,
  HOP = 256,
  FPS = ANALYSIS_SR / HOP;
// Décalage mesuré entre une vraie attaque et le pic que voit la STFT (calibré sur des clics synthétiques).
const ONSET_BIAS = -0.001;

// Familles d'instruments, par bande de fréquences.
export const GROUPS = ['kick', 'bas', 'medium', 'claire', 'charley'];
const GROUP_EDGES = [30, 130, 420, 2000, 5200, 10600];

// ------------------------------------------------------------------ petits outils

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export function percentile(arr, p, maxSamples = 20000) {
  const step = Math.max(1, Math.floor(arr.length / maxSamples));
  const s = [];
  for (let i = 0; i < arr.length; i += step) s.push(arr[i]);
  s.sort((a, b) => a - b);
  return s.length ? s[clamp(Math.floor(p * (s.length - 1)), 0, s.length - 1)] : 0;
}

// Moyenne glissante calculée avec une somme cumulée : même coût quelle que soit la largeur.
function movingAverage(x, half) {
  const n = x.length,
    out = new Float32Array(n),
    acc = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) acc[i + 1] = acc[i] + x[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half),
      b = Math.min(n, i + half + 1);
    out[i] = (acc[b] - acc[a]) / (b - a);
  }
  return out;
}

function gaussianSmooth(x, sigma) {
  const r = Math.ceil(sigma * 3),
    k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp(-0.5 * (i / sigma) ** 2);
  const n = x.length,
    out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let j = -r; j <= r; j++) {
      const q = i + j;
      if (q >= 0 && q < n) v += x[q] * k[j + r];
    }
    out[i] = v / sum;
  }
  return out;
}

// Médiane glissante avec un tableau maintenu trié.
function runMedian(src, dst, off, stride, n, win, buf) {
  const h = win >> 1;
  let m = 0;
  const insert = (v) => {
    let i = m++;
    while (i > 0 && buf[i - 1] > v) {
      buf[i] = buf[i - 1];
      i--;
    }
    buf[i] = v;
  };
  const remove = (v) => {
    let i = 0;
    while (i < m - 1 && buf[i] !== v) i++;
    m--;
    for (; i < m; i++) buf[i] = buf[i + 1];
  };
  for (let i = 0; i <= h && i < n; i++) insert(src[off + i * stride]);
  for (let i = 0; i < n; i++) {
    dst[off + i * stride] = m & 1 ? buf[m >> 1] : 0.5 * (buf[(m >> 1) - 1] + buf[m >> 1]);
    if (i - h >= 0) remove(src[off + (i - h) * stride]);
    if (i + h + 1 < n) insert(src[off + (i + h + 1) * stride]);
  }
}

function sampleAt(x, i) {
  if (i <= 0) return x[0] || 0;
  if (i >= x.length - 1) return x[x.length - 1] || 0;
  const k = i | 0,
    f = i - k;
  return x[k] * (1 - f) + x[k + 1] * f;
}

function maxAround(x, center, r) {
  let m = 0;
  for (let i = Math.max(0, center - r), e = Math.min(x.length - 1, center + r); i <= e; i++) if (x[i] > m) m = x[i];
  return m;
}

// Banc de filtres : on regroupe les fréquences par quarts de ton, comme l'oreille.
function makeFilterbank() {
  const binHz = ANALYSIS_SR / N,
    bins = [];
  for (let i = -120; i < 140; i++) {
    const f = 440 * 2 ** (i / 24);
    if (f < 30 || f > 10700) continue;
    const b = Math.round(f / binHz);
    if (!bins.length || b > bins[bins.length - 1]) bins.push(b);
  }
  const bands = [];
  for (let i = 1; i < bins.length - 1; i++) {
    const a = bins[i - 1],
      c = bins[i],
      e = bins[i + 1],
      w = [];
    let sum = 0;
    for (let k = a + 1; k < e; k++) {
      const v = k <= c ? (k - a) / (c - a) : (e - k) / (e - c);
      w.push(v);
      sum += v;
    }
    bands.push({ start: a + 1, w: Float32Array.from(w, (v) => v / sum), hz: c * binHz });
  }
  return bands;
}

// ------------------------------------------------------------------ 1. spectrogramme

function spectrogram(L, R, gain, progress) {
  const bands = makeFilterbank(),
    B = bands.length;
  const T = Math.floor(L.length / HOP) + 1;
  const S = new Float32Array(T * B);
  const G = GROUPS.length;
  const eL = new Float32Array(T * G),
    eR = new Float32Array(T * G);
  const fft = new FFT(N),
    win = hann(N);
  const re = new Float32Array(N),
    im = new Float32Array(N),
    mag = new Float32Array(N / 2);
  const binGroup = new Int8Array(N / 2).fill(-1);
  for (let k = 1; k < N / 2; k++) {
    const hz = (k * ANALYSIS_SR) / N;
    for (let g = 0; g < G; g++) if (hz >= GROUP_EDGES[g] && hz < GROUP_EDGES[g + 1]) binGroup[k] = g;
  }
  for (let t = 0; t < T; t++) {
    const start = t * HOP - N / 2;
    // Astuce : on range la gauche dans la partie réelle et la droite dans l'imaginaire.
    // Une seule FFT donne les deux canaux : deux fois plus rapide.
    for (let i = 0; i < N; i++) {
      const p = start + i;
      if (p >= 0 && p < L.length) {
        re[i] = L[p] * win[i] * gain;
        im[i] = R[p] * win[i] * gain;
      } else {
        re[i] = 0;
        im[i] = 0;
      }
    }
    fft.run(re, im);
    for (let k = 1; k < N / 2; k++) {
      const a = re[k],
        b = im[k],
        c = re[N - k],
        d = im[N - k];
      const lr = a + c,
        li = b - d,
        rr = b + d,
        ri = c - a;
      const pl = 0.25 * (lr * lr + li * li),
        pr = 0.25 * (rr * rr + ri * ri);
      mag[k] = Math.sqrt(0.5 * (pl + pr));
      const g = binGroup[k];
      if (g >= 0) {
        eL[t * G + g] += pl;
        eR[t * G + g] += pr;
      }
    }
    const row = t * B;
    for (let b = 0; b < B; b++) {
      const { start: s, w } = bands[b];
      let v = 0;
      for (let i = 0; i < w.length; i++) v += w[i] * mag[s + i];
      S[row + b] = Math.log10(1 + v);
    }
    if ((t & 1023) === 0) progress(t / T);
  }
  return { S, T, B, bands, eL, eR };
}

// ------------------------------------------------------------------ 2. séparation percussif / harmonique

function separate({ S, T, B }, progress) {
  const H = new Float32Array(T * B),
    P = new Float32Array(T * B),
    buf = new Float32Array(32);
  for (let b = 0; b < B; b++) {
    runMedian(S, H, b, B, T, 19, buf);
    if ((b & 15) === 0) progress((b / B) * 0.6);
  }
  for (let t = 0; t < T; t++) runMedian(S, P, t * B, 1, B, 17, buf);
  for (let i = 0; i < S.length; i++) {
    const h = H[i] * H[i],
      p = P[i] * P[i],
      tot = h + p + 1e-9;
    H[i] = (S[i] * h) / tot; // partie tenue : voix, nappes, notes
    P[i] = (S[i] * p) / tot; // partie frappée : batterie, attaques
  }
  progress(1);
  return { H, P };
}

// ------------------------------------------------------------------ 3. SuperFlux

// Différence positive avec la tranche d'il y a `lag` images. Le maximum sur 3 bandes voisines
// évite de confondre un vibrato (la note qui tremble) avec une nouvelle note.
function superflux(S, T, B, lag, from = 0, to = B) {
  const out = new Float32Array(T);
  for (let t = lag; t < T; t++) {
    const row = t * B,
      ref = (t - lag) * B;
    let sum = 0;
    for (let b = from; b < to; b++) {
      let m = S[ref + b];
      if (b > 0 && S[ref + b - 1] > m) m = S[ref + b - 1];
      if (b < B - 1 && S[ref + b + 1] > m) m = S[ref + b + 1];
      const d = S[row + b] - m;
      if (d > 0) sum += d;
    }
    out[t] = sum / (to - from);
  }
  return out;
}

// On enlève le bruit de fond local pour ne garder que ce qui dépasse, puis on met à l'échelle.
function sharpen(x, half = 14) {
  const avg = movingAverage(x, half),
    out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = Math.max(0, x[i] - avg[i]);
  const ref =
    percentile(
      out.filter((v) => v > 0),
      0.97,
    ) || 1;
  for (let i = 0; i < x.length; i++) out[i] = Math.min(1.6, out[i] / ref);
  return out;
}

function pickPeaks(x, delta, minGap) {
  const avg = movingAverage(x, 9),
    peaks = [];
  let last = -1e9;
  for (let t = 2; t < x.length - 2; t++) {
    const v = x[t];
    if (v < delta || v < avg[t] + delta) continue;
    if (v < x[t - 1] || v < x[t + 1] || v < x[t - 2] || v < x[t + 2]) continue;
    if (t - last < minGap) {
      if (v > x[Math.round(peaks[peaks.length - 1])]) {
        peaks.pop();
      } else continue;
    }
    const a = x[t - 1],
      c = x[t + 1],
      den = a - 2 * v + c;
    peaks.push(t + (den < 0 ? clamp((0.5 * (a - c)) / den, -0.5, 0.5) : 0));
    last = t;
  }
  return peaks;
}

// ------------------------------------------------------------------ 4. tempo

function tempoCandidates(o) {
  const T = o.length,
    maxLag = Math.ceil(FPS * 4.2),
    win = Math.round(FPS * 12),
    hop = Math.round(FPS * 4);
  const acf = new Float64Array(maxLag + 1);
  for (let s = 0; s < Math.max(1, T - win / 2); s += hop) {
    const e = Math.min(T, s + win);
    let e0 = 0;
    for (let i = s; i < e; i++) e0 += o[i] * o[i];
    if (e0 < 1e-3) continue;
    const local = new Float64Array(maxLag + 1);
    for (let lag = 8; lag <= maxLag; lag++) {
      let v = 0;
      for (let i = s + lag; i < e; i++) v += o[i] * o[i - lag];
      local[lag] = v / Math.max(1, e - s - lag);
    }
    const norm = e0 / (e - s);
    for (let lag = 0; lag <= maxLag; lag++) acf[lag] += local[lag] / norm;
  }
  const at = (lag) => (lag > maxLag - 1 ? 0 : Math.max(sampleAt(acf, lag), sampleAt(acf, lag - 0.7), sampleAt(acf, lag + 0.7)));
  const sal = [];
  for (let bpm = 62; bpm <= 205; bpm += 0.25) {
    const p = (60 / bpm) * FPS;
    // Peigne : un vrai tempo se retrouve aussi à 2, 3 et 4 temps de distance.
    const v = at(p) + 0.9 * at(2 * p) + 0.45 * at(3 * p) + 0.9 * at(4 * p) + 0.35 * at(p / 2);
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 128) / 0.62) ** 2);
    sal.push({ bpm, v: v * prior });
  }
  const peaks = sal.filter((c, i) => (!i || c.v >= sal[i - 1].v) && (i === sal.length - 1 || c.v >= sal[i + 1].v));
  peaks.sort((a, b) => b.v - a.v);
  const out = peaks.slice(0, 5);
  for (const m of [2, 0.5, 1.5, 2 / 3, 4 / 3, 0.75]) {
    const bpm = out[0].bpm * m;
    if (bpm >= 62 && bpm <= 205 && !out.some((c) => Math.abs(c.bpm / bpm - 1) < 0.03)) out.push({ bpm, v: 0 });
  }
  return out;
}

// Amplitude de la composante périodique à la fréquence f (en battements/seconde).
function periodicity(o, f) {
  let total = 0;
  for (const [h, w] of [
    [1, 1],
    [2, 0.7],
    [4, 0.35],
  ]) {
    const dw = (2 * Math.PI * f * h) / FPS,
      cd = Math.cos(dw),
      sd = Math.sin(dw);
    let c = 1,
      s = 0,
      x = 0,
      y = 0;
    for (let t = 0; t < o.length; t++) {
      x += o[t] * c;
      y += o[t] * s;
      const nc = c * cd - s * sd;
      s = s * cd + c * sd;
      c = nc;
      if ((t & 1023) === 0) {
        const r = 1 / Math.hypot(c, s);
        c *= r;
        s *= r;
      }
    }
    total += w * Math.hypot(x, y);
  }
  return total;
}

function fitConstantGrid(o, smooth, bpm0) {
  const dur = o.length / FPS;
  let f0 = bpm0 / 60,
    span = 0.02 * f0,
    best = f0;
  const scan = (center, half, step) => {
    let bf = center,
      bv = -1;
    for (let f = center - half; f <= center + half; f += step) {
      const v = periodicity(o, f);
      if (v > bv) {
        bv = v;
        bf = f;
      }
    }
    return bf;
  };
  const df = 0.3 / dur;
  best = scan(f0, span, Math.max(df, span / 60));
  best = scan(best, Math.max(df, span / 60), df / 8);
  let period = FPS / best; // en images
  // Phase : le décalage qui aligne le mieux la grille sur les attaques.
  let phase = 0,
    bv = -1;
  for (let p = 0; p < period; p += 0.25) {
    let v = 0;
    for (let x = p; x < smooth.length; x += period) v += sampleAt(smooth, x);
    if (v > bv) {
      bv = v;
      phase = p;
    }
  }
  // Affinage : régression linéaire robuste sur les pics réellement entendus près de chaque temps.
  for (let iter = 0; iter < 4; iter++) {
    let sw = 0,
      sx = 0,
      sy = 0,
      sxx = 0,
      sxy = 0;
    const tol = iter < 2 ? 5 : 3;
    for (let k = 0, x = phase; x < smooth.length; k++, x = phase + k * period) {
      const c = Math.round(x);
      let m = 0,
        at = -1;
      for (let i = Math.max(1, c - tol); i <= Math.min(smooth.length - 2, c + tol); i++)
        if (smooth[i] > m && smooth[i] >= smooth[i - 1] && smooth[i] >= smooth[i + 1]) {
          m = smooth[i];
          at = i;
        }
      if (at < 0 || m < 0.12) continue;
      const a = smooth[at - 1],
        b = smooth[at],
        d = smooth[at + 1],
        den = a - 2 * b + d;
      const y = at + (den < 0 ? (0.5 * (a - d)) / den : 0);
      const w = Math.min(1, m) * Math.exp(-0.5 * ((y - x) / 2) ** 2);
      sw += w;
      sx += w * k;
      sy += w * y;
      sxx += w * k * k;
      sxy += w * k * y;
    }
    const den = sw * sxx - sx * sx;
    if (sw < 6 || Math.abs(den) < 1e-6) break;
    const np = (sw * sxy - sx * sy) / den;
    if (Math.abs(np / period - 1) > 0.004) break;
    period = np;
    phase = (sy - period * sx) / sw;
  }
  while (phase >= period) phase -= period;
  while (phase < 0) phase += period;
  return { period, phase };
}

// Un bon tempo a de l'énergie SUR les temps et moins entre les temps.
function gridQuality(smooth, period, phase) {
  let on = 0,
    off = 0,
    n = 0;
  for (let x = phase; x < smooth.length; x += period) {
    on += sampleAt(smooth, x);
    off += sampleAt(smooth, x + period * 0.5);
    n++;
  }
  let mean = 0;
  for (let i = 0; i < smooth.length; i++) mean += smooth[i];
  mean /= smooth.length;
  return { on: on / n / (mean + 1e-6), off: off / n / (mean + 1e-6) };
}

// Écart médian, par fenêtre de 16 temps, entre la grille parfaite et ce qu'on entend.
function gridDrift(smooth, period, phase) {
  const wins = [];
  const count = Math.floor((smooth.length - phase) / period);
  for (let k0 = 0; k0 < count; k0 += 8) {
    const ds = [];
    for (let k = k0; k < Math.min(count, k0 + 16); k++) {
      const x = phase + k * period,
        c = Math.round(x);
      let m = 0,
        at = -1;
      const r = Math.round(period * 0.24);
      for (let i = Math.max(1, c - r); i <= Math.min(smooth.length - 2, c + r); i++) {
        const v = smooth[i] * (1 - (0.35 * Math.abs(i - x)) / r);
        if (smooth[i] >= smooth[i - 1] && smooth[i] >= smooth[i + 1] && v > m) {
          m = v;
          at = i;
        }
      }
      if (at >= 0 && m > 0.2) ds.push((at - x) / FPS);
    }
    if (ds.length >= 5) {
      ds.sort((a, b) => a - b);
      wins.push(ds[ds.length >> 1]);
    }
  }
  if (!wins.length) return { bad: 1, wins };
  return { bad: wins.filter((d) => Math.abs(d) > 0.022).length / wins.length, wins };
}

// Suivi des temps par programmation dynamique : à chaque instant on retient le meilleur "temps précédent".
function trackBeats(o, period, tight) {
  const T = o.length,
    C = new Float32Array(T),
    prev = new Int32Array(T).fill(-1);
  for (let t = 0; t < T; t++) {
    const p = period[t];
    let best = 0,
      arg = -1;
    for (let d = Math.max(2, Math.floor(p * 0.55)); d <= p * 1.8 && t - d >= 0; d++) {
      const v = C[t - d] - tight * Math.log(d / p) ** 2;
      if (v > best) {
        best = v;
        arg = t - d;
      }
    }
    C[t] = o[t] + best;
    prev[t] = arg;
  }
  let end = T - 1,
    bv = -1;
  for (let t = Math.max(0, T - Math.round(period[T - 1] * 1.5)); t < T; t++)
    if (C[t] > bv) {
      bv = C[t];
      end = t;
    }
  const beats = [];
  for (let t = end; t >= 0; t = prev[t]) {
    beats.push(t);
    if (prev[t] < 0) break;
  }
  return beats.reverse();
}

function localTempo(o, p0) {
  // Tempo local : autocorrélation sur 8 s, limitée à ±18 % du tempo global, puis lissage.
  const T = o.length,
    win = Math.round(FPS * 8),
    hop = Math.round(FPS * 1.5),
    pts = [];
  for (let s = 0; s < Math.max(1, T - win / 2); s += hop) {
    const e = Math.min(T, s + win);
    let bp = p0,
      bv = -1;
    for (let p = p0 * 0.82; p <= p0 * 1.18; p += 0.2) {
      let v = 0;
      for (const m of [1, 2, 4]) {
        const lag = p * m,
          k = Math.floor(lag),
          f = lag - k;
        let a = 0;
        for (let i = s + k + 1; i < e; i++) a += o[i] * (o[i - k] * (1 - f) + o[i - k - 1] * f);
        v += a / Math.max(1, e - s - k);
      }
      v *= Math.exp(-0.5 * (Math.log(p / p0) / 0.1) ** 2);
      if (v > bv) {
        bv = v;
        bp = p;
      }
    }
    pts.push({ t: (s + e) / 2, p: bp });
  }
  const med = pts.map((_, i) => {
    const w = pts
      .slice(Math.max(0, i - 2), i + 3)
      .map((q) => q.p)
      .sort((a, b) => a - b);
    return w[w.length >> 1];
  });
  const out = new Float32Array(T);
  let j = 0;
  for (let t = 0; t < T; t++) {
    while (j < pts.length - 1 && pts[j + 1].t < t) j++;
    const a = pts[j],
      b = pts[Math.min(pts.length - 1, j + 1)];
    const f = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    out[t] = med[j] * (1 - f) + med[Math.min(med.length - 1, j + 1)] * f;
  }
  return out;
}

function findBeats(o, duration) {
  const T = o.length,
    smooth = gaussianSmooth(o, 1.1);
  const cands = tempoCandidates(o);
  let best = null;
  for (const c of cands) {
    const g = fitConstantGrid(o, smooth, c.bpm),
      bpm = (60 * FPS) / g.period;
    if (bpm < 58 || bpm > 215) continue;
    const q = gridQuality(smooth, g.period, g.phase);
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 126) / 0.55) ** 2);
    // Si l'entre-deux est aussi chargé que le temps, on est sans doute deux fois trop lent.
    const score = (q.on - 0.45 * q.off) * prior * (1 + 0.25 * (c.v / (cands[0].v || 1)));
    if (!best || score > best.score) best = { ...g, bpm, score, q };
  }
  if (!best) best = { period: FPS / 2, phase: 0, bpm: 120, score: 0, q: { on: 0, off: 0 } };

  const drift = gridDrift(smooth, best.period, best.phase);
  let constant = drift.bad < 0.22;
  if (constant) {
    // La plupart des morceaux produits sur ordi ont un BPM rond : on s'y cale si ça colle aussi bien.
    for (const r of [1, 2, 10]) {
      const round = Math.round(best.bpm * r) / r;
      if (Math.abs(round - best.bpm) > 0.035) continue;
      const period = (60 * FPS) / round;
      let bp = best.phase,
        bv = -1;
      for (let p = best.phase - 3; p <= best.phase + 3; p += 0.1) {
        let v = 0;
        for (let x = p < 0 ? p + period : p; x < smooth.length; x += period) v += sampleAt(smooth, x);
        if (v > bv) {
          bv = v;
          bp = p;
        }
      }
      if (gridDrift(smooth, period, bp < 0 ? bp + period : bp).bad <= drift.bad + 0.03) {
        best.period = period;
        best.phase = bp < 0 ? bp + period : bp;
        best.bpm = round;
        break;
      }
    }
  }
  let beats = [];
  if (constant) {
    // Grille élastique : un vieux vinyle ou une bande dérive un peu. On corrige la dérive lente (> 6 ms),
    // mais on ne touche à rien si la grille est déjà parfaite (cas des morceaux faits sur ordi).
    const w = drift.wins,
      dev = w.map((d, i) => {
        const s = 0.25 * (w[i - 1] ?? d) + 0.5 * d + 0.25 * (w[i + 1] ?? d);
        return Math.sign(s) * Math.max(0, Math.abs(s) - 0.006) * 1.25;
      });
    const at = (k) => {
      const q = clamp((k - 8) / 8, 0, dev.length - 1),
        i = Math.floor(q);
      return dev.length ? dev[i] + (q - i) * ((dev[i + 1] ?? dev[i]) - dev[i]) : 0;
    };
    for (let k = 0, x = best.phase; x < smooth.length; k++, x = best.phase + k * best.period)
      beats.push(x / FPS - ONSET_BIAS + at(k));
  } else {
    const fine = gaussianSmooth(o, 1.4),
      raw = trackBeats(fine, localTempo(o, best.period), 90);
    // Chaque temps est recalé sur le pic exact, puis lissé avec ses voisins (droite des moindres carrés).
    const pos = raw.map((t) => {
      let at = t;
      for (let i = Math.max(1, t - 3); i <= Math.min(T - 2, t + 3); i++) if (fine[i] > fine[at]) at = i;
      const a = fine[at - 1] || 0,
        b = fine[at],
        c = fine[at + 1] || 0,
        den = a - 2 * b + c;
      return { x: at + (den < 0 ? clamp((0.5 * (a - c)) / den, -0.5, 0.5) : 0), w: 0.08 + Math.min(1.5, b) };
    });
    beats = pos.map((_, i) => {
      let sw = 0,
        sx = 0,
        sy = 0,
        sxx = 0,
        sxy = 0;
      for (let k = Math.max(0, i - 2); k <= Math.min(pos.length - 1, i + 2); k++) {
        const x = k - i,
          w = pos[k].w * Math.exp(-0.35 * x * x);
        sw += w;
        sx += w * x;
        sy += w * pos[k].x;
        sxx += w * x * x;
        sxy += w * x * pos[k].x;
      }
      const den = sw * sxx - sx * sx;
      return (den > 1e-6 ? (sxx * sy - sx * sxy) / den : pos[i].x) / FPS - ONSET_BIAS;
    });
    const gaps = beats
      .slice(1)
      .map((b, i) => b - beats[i])
      .sort((a, b) => a - b);
    if (gaps.length) best.bpm = 60 / gaps[gaps.length >> 1];
  }
  // On prolonge la grille jusqu'aux deux bouts du morceau.
  const step = 60 / best.bpm;
  while (beats.length && beats[0] - step > -0.05) beats.unshift(beats[0] - step);
  while (beats.length && beats[beats.length - 1] + step < duration) beats.push(beats[beats.length - 1] + step);
  beats = beats.filter((b) => b > -0.06).map((b) => Math.max(0, b));
  return { beats, bpm: best.bpm, constant, confidence: clamp((best.q.on - 1) / 4, 0, 1), drift: drift.bad };
}

// ------------------------------------------------------------------ 5. harmonie

function chromagram(L, R, gain) {
  const n = 4096,
    hop = 1024,
    T = Math.floor(L.length / hop) + 1;
  const fft = new FFT(n),
    win = hann(n),
    re = new Float32Array(n),
    im = new Float32Array(n);
  const C = new Float32Array(T * 12);
  const pc = new Int8Array(n / 2).fill(-1),
    wt = new Float32Array(n / 2);
  for (let k = 8; k < n / 2; k++) {
    const hz = (k * ANALYSIS_SR) / n;
    if (hz < 55 || hz > 2100) continue;
    const midi = 69 + 12 * Math.log2(hz / 440),
      r = Math.round(midi);
    pc[k] = ((r % 12) + 12) % 12;
    wt[k] = Math.exp(-0.5 * ((midi - r) / 0.28) ** 2) * Math.exp(-0.5 * (Math.log2(hz / 330) / 1.6) ** 2);
  }
  const mono = (p) => (p >= 0 && p < L.length ? (L[p] + R[p]) * 0.5 * gain : 0);
  for (let t = 0; t < T; t += 2) {
    const s0 = t * hop - n / 2,
      s1 = s0 + hop;
    for (let i = 0; i < n; i++) {
      re[i] = mono(s0 + i) * win[i];
      im[i] = mono(s1 + i) * win[i];
    }
    fft.run(re, im);
    for (let k = 8; k < n / 2; k++) {
      if (pc[k] < 0) continue;
      const a = re[k],
        b = im[k],
        c = re[n - k],
        d = im[n - k];
      const m0 = 0.5 * Math.hypot(a + c, b - d),
        m1 = 0.5 * Math.hypot(b + d, c - a);
      C[t * 12 + pc[k]] += Math.sqrt(m0) * wt[k];
      if (t + 1 < T) C[(t + 1) * 12 + pc[k]] += Math.sqrt(m1) * wt[k];
    }
  }
  return { C, T, fps: ANALYSIS_SR / hop };
}

const KRUM_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KRUM_MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function detectKey(mean) {
  const corr = (prof, k) => {
    let mx = 0,
      my = 0;
    for (let i = 0; i < 12; i++) {
      mx += mean[i];
      my += prof[i];
    }
    mx /= 12;
    my /= 12;
    let sxy = 0,
      sxx = 0,
      syy = 0;
    for (let i = 0; i < 12; i++) {
      const x = mean[(i + k) % 12] - mx,
        y = prof[i] - my;
      sxy += x * y;
      sxx += x * x;
      syy += y * y;
    }
    return sxy / Math.sqrt(sxx * syy + 1e-9);
  };
  let best = { tonic: 0, minor: false, score: -2 };
  for (let k = 0; k < 12; k++) {
    const M = corr(KRUM_MAJ, k),
      m = corr(KRUM_MIN, k);
    if (M > best.score) best = { tonic: k, minor: false, score: M };
    if (m > best.score) best = { tonic: k, minor: true, score: m };
  }
  return best;
}

// ------------------------------------------------------------------ 6. mesures et sections

function findMeter(beats, acc, snare) {
  // Vote : quelle phase met les accents (grosse caisse, changement d'accord) sur le premier temps ?
  const nb = beats.length;
  const scoreOf = (m) => {
    let best = { phase: 0, v: -1e9 };
    for (let ph = 0; ph < m; ph++) {
      let on = 0,
        n = 0,
        off = 0,
        no = 0;
      for (let b = 0; b < nb; b++) {
        const r = (((b - ph) % m) + m) % m;
        if (r === 0) {
          on += acc[b];
          n++;
        } else {
          off += acc[b];
          no++;
        }
      }
      let v = on / Math.max(1, n) - off / Math.max(1, no);
      if (m === 4) {
        let s13 = 0,
          s24 = 0,
          k = 0;
        for (let b = 0; b < nb; b++) {
          const r = (((b - ph) % 4) + 4) % 4;
          if (r & 1) {
            s24 += snare[b];
            k++;
          } else s13 += snare[b];
        }
        v += 0.5 * ((s24 - s13) / Math.max(1, k));
      }
      if (v > best.v) best = { phase: ph, v };
    }
    return best;
  };
  const four = scoreOf(4),
    three = scoreOf(3);
  // Autocorrélation des accents (moyenne retirée) : reviennent-ils tous les 3 temps ou tous les 4 ?
  let mean = 0;
  for (let b = 0; b < nb; b++) mean += acc[b] / nb;
  const ac = (lag) => {
    let v = 0,
      n = 0,
      e = 1e-6;
    for (let b = lag; b < nb; b++) {
      v += (acc[b] - mean) * (acc[b - lag] - mean);
      e += (acc[b] - mean) ** 2;
      n++;
    }
    return n ? v / e : 0;
  };
  const a3 = ac(3) + ac(6) + ac(9),
    a4 = ac(4) + ac(8) + 0.5 * (ac(2) + ac(12));
  const waltz = a3 > a4 + 0.04 && three.v > four.v * 1.5 && three.v > 0.12;
  return waltz ? { perBar: 3, phase: three.phase } : { perBar: 4, phase: four.phase };
}

function cosine(a, b, n, i, j) {
  let d = 0,
    x = 0,
    y = 0;
  for (let k = 0; k < n; k++) {
    const p = a[i * n + k],
      q = b[j * n + k];
    d += p * q;
    x += p * p;
    y += q * q;
  }
  return d / Math.sqrt(x * y + 1e-9);
}

function findSections(feat, D, bars, energy, low) {
  const n = bars.length - 1;
  if (n < 10) return [{ a: 0, b: n }];
  const sim = new Float32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) sim[i * n + j] = sim[j * n + i] = cosine(feat, feat, D, i, j);
  // Noyau en damier : grand quand AVANT se ressemble, APRÈS se ressemble, et que les deux diffèrent.
  const nov = new Float32Array(n);
  for (const [K, w] of [
    [4, 0.6],
    [8, 0.4],
  ]) {
    const tmp = new Float32Array(n);
    let mx = 1e-6;
    for (let c = 2; c < n - 1; c++) {
      let v = 0,
        tw = 0;
      for (let i = -K; i < K; i++)
        for (let j = -K; j < K; j++) {
          const p = c + i,
            q = c + j;
          if (p < 0 || q < 0 || p >= n || q >= n) continue;
          const g = Math.exp(-((i + 0.5) ** 2 + (j + 0.5) ** 2) / (K * K));
          v += i < 0 === j < 0 ? g * sim[p * n + q] : -g * sim[p * n + q];
          tw += g;
        }
      tmp[c] = Math.max(0, v / tw);
      if (tmp[c] > mx) mx = tmp[c];
    }
    for (let c = 0; c < n; c++) nov[c] += (w * tmp[c]) / mx;
  }
  for (let c = 2; c < n - 1; c++) {
    const de = Math.abs(energy[c] - energy[c - 1]) + 0.7 * Math.abs(low[c] - low[c - 1]);
    nov[c] += 0.35 * Math.min(1, de * 2);
  }
  const cuts = [0];
  const order = [...nov.keys()]
    .filter((c) => nov[c] > 0.28 && nov[c] >= (nov[c - 1] || 0) && nov[c] >= (nov[c + 1] || 0))
    .sort((a, b) => nov[b] - nov[a]);
  // Les vraies sections tombent presque toujours toutes les 4 ou 8 mesures.
  for (const c of order) {
    const near = cuts.reduce((m, x) => Math.min(m, Math.abs(x - c)), 1e9);
    const grid = cuts.some((x) => Math.abs(x - c) % 4 === 0);
    if (near >= 4 && n - c >= 2 && (grid || nov[c] > 0.62)) cuts.push(c);
  }
  cuts.sort((a, b) => a - b);
  cuts.push(n);
  const out = [];
  for (let i = 0; i < cuts.length - 1; i++) out.push({ a: cuts[i], b: cuts[i + 1] });
  // Étiquettes : deux sections qui se ressemblent portent la même lettre.
  const leaders = [];
  for (const s of out) {
    const f = new Float32Array(D);
    for (let b = s.a; b < s.b; b++) for (let k = 0; k < D; k++) f[k] += feat[b * D + k] / (s.b - s.a);
    let bi = -1,
      bv = 0.72;
    leaders.forEach((l, i) => {
      const v = cosine(f, l, D, 0, 0);
      if (v > bv) {
        bv = v;
        bi = i;
      }
    });
    if (bi < 0) {
      leaders.push(f);
      bi = leaders.length - 1;
    }
    s.label = bi;
  }
  return out;
}

// ------------------------------------------------------------------ chef d'orchestre

export function analyze(L, R, onProgress = () => {}) {
  const duration = L.length / ANALYSIS_SR;
  const say = (base, span, text) => (f) => onProgress(base + span * f, text);

  // Volume : on ramène tous les morceaux à une force comparable avant l'analyse.
  const blocks = [];
  let peak = 1e-6;
  for (let i = 0; i + 2048 <= L.length; i += 2048) {
    let e = 0;
    for (let k = 0; k < 2048; k++) {
      const a = L[i + k],
        b = R[i + k];
      e += a * a + b * b;
      if (a > peak) peak = a;
      else if (-a > peak) peak = -a;
      if (b > peak) peak = b;
      else if (-b > peak) peak = -b;
    }
    blocks.push(Math.sqrt(e / 4096));
  }
  const loud = percentile(blocks, 0.85) || 0.1;
  const gain = 0.16 / Math.max(loud, 1e-4);

  const spec = spectrogram(L, R, gain, say(0, 0.42, 'Découpage en fréquences'));
  const { S, T, B, bands, eL, eR } = spec,
    G = GROUPS.length;
  const { H, P } = separate(spec, say(0.42, 0.2, 'Séparation batterie / mélodie'));
  onProgress(0.62, 'Repérage de chaque attaque');

  const edge = GROUP_EDGES.map((hz) => {
    let i = bands.findIndex((b) => b.hz >= hz);
    return i < 0 ? B : i;
  });
  const fluxAll = superflux(S, T, B, 2);
  const fluxPerc = superflux(P, T, B, 2);
  const group = [];
  for (let g = 0; g < G; g++)
    group.push(sharpen(superflux(g < 2 ? S : g === 2 ? S : P, T, B, 2, edge[g], Math.max(edge[g] + 1, edge[g + 1]))));
  const harmFlux = sharpen(superflux(H, T, B, 7, edge[1], edge[4]), 22);
  const all = sharpen(fluxAll),
    perc = sharpen(fluxPerc);

  // Courbe d'attaques pour le tempo : la batterie d'abord, avec un coup de pouce aux graves.
  const o = new Float32Array(T);
  for (let t = 0; t < T; t++) o[t] = 0.75 * perc[t] + 0.45 * all[t] + 0.7 * group[0][t] + 0.3 * group[3][t];
  const lvl = movingAverage(o, Math.round(FPS * 4));
  for (let t = 0; t < T; t++) o[t] = Math.min(2.2, o[t] / (0.12 + lvl[t] * 2.2));

  onProgress(0.68, 'Recherche du tempo');
  const beat = findBeats(o, duration),
    { beats } = beat,
    nb = beats.length;
  const frame = (sec) => Math.round((sec + ONSET_BIAS) * FPS);

  onProgress(0.78, 'Écoute des accords');
  const chroma = chromagram(L, R, gain);
  const beatChroma = new Float32Array(nb * 12),
    meanChroma = new Float32Array(12);
  for (let b = 0; b < nb; b++) {
    const a = Math.floor(beats[b] * chroma.fps),
      e = Math.max(a + 1, Math.floor((beats[b + 1] ?? duration) * chroma.fps));
    let norm = 0;
    for (let t = a; t < Math.min(e, chroma.T); t++) for (let k = 0; k < 12; k++) beatChroma[b * 12 + k] += chroma.C[t * 12 + k];
    for (let k = 0; k < 12; k++) norm += beatChroma[b * 12 + k] ** 2;
    norm = Math.sqrt(norm) + 1e-6;
    for (let k = 0; k < 12; k++) {
      beatChroma[b * 12 + k] /= norm;
      meanChroma[k] += beatChroma[b * 12 + k];
    }
  }
  // Une note qui sonne contient aussi sa quinte (3e harmonique) : on retire ce fantôme avant de deviner la tonalité.
  const cleanChroma = Float32Array.from(meanChroma, (v, k) => Math.max(0, v - 0.42 * meanChroma[(k + 5) % 12]));
  const key = detectKey(cleanChroma);

  // Accents par temps → mesures.
  const acc = new Float32Array(nb),
    snare = new Float32Array(nb),
    kickB = new Float32Array(nb),
    chg = new Float32Array(nb),
    jump = new Float32Array(nb);
  const eAll = new Float32Array(T),
    eLow = new Float32Array(T),
    eHigh = new Float32Array(T),
    eMid = new Float32Array(T);
  for (let t = 0; t < T; t++) {
    const p = (g) => eL[t * G + g] + eR[t * G + g];
    eLow[t] = p(0);
    eMid[t] = p(1) + p(2);
    eHigh[t] = p(3) + p(4);
    eAll[t] = eLow[t] + eMid[t] + eHigh[t];
  }
  const meanIn = (x, a, b) => {
    let v = 0;
    const s = clamp(Math.round(a * FPS), 0, T - 1),
      e = clamp(Math.round(b * FPS), s + 1, T);
    for (let t = s; t < e; t++) v += x[t];
    return v / (e - s);
  };
  const dB = (x) => 10 * Math.log10(x + 1e-3);
  for (let b = 0; b < nb; b++) {
    const f = frame(beats[b]);
    kickB[b] = maxAround(group[0], f, 2);
    snare[b] = Math.min(1.2, maxAround(group[3], f, 2) * 0.7 + maxAround(group[1], f, 2) * 0.3 - 0.35 * kickB[b]);
    if (b >= 2 && b < nb - 1) {
      let d = 0;
      for (let k = 0; k < 12; k++) {
        const before = beatChroma[(b - 1) * 12 + k] + beatChroma[(b - 2) * 12 + k],
          after = beatChroma[b * 12 + k] + beatChroma[(b + 1) * 12 + k];
        d += Math.abs(after - before);
      }
      chg[b] = d / 2;
      jump[b] = Math.abs(dB(meanIn(eLow, beats[b], beats[b] + 1)) - dB(meanIn(eLow, beats[b] - 1, beats[b])));
    }
  }
  const cRef = percentile(chg, 0.92) || 1,
    jRef = Math.max(6, percentile(jump, 0.97));
  for (let b = 0; b < nb; b++)
    acc[b] =
      0.45 * kickB[b] +
      0.75 * Math.min(1.3, chg[b] / cRef) +
      0.9 * Math.min(1.2, (jump[b] / jRef) ** 2) +
      0.25 * maxAround(all, frame(beats[b]), 2);
  const meter = findMeter(beats, acc, snare);
  const { perBar } = meter,
    firstBar = meter.phase % perBar;

  onProgress(0.84, 'Structure : couplets, montées, drops');
  // Bornes des mesures (en indices de temps), en gardant une éventuelle mesure incomplète au début.
  const barBeats = [];
  if (firstBar > 0) barBeats.push(0);
  for (let b = firstBar; b < nb; b += perBar) barBeats.push(b);
  const barT = barBeats.map((b) => beats[b]);
  barT.push(duration);
  const nBars = barBeats.length;
  const NB = 18,
    D = NB + 12 + 2,
    feat = new Float32Array(nBars * D);
  const eBar = new Float32Array(nBars),
    lBar = new Float32Array(nBars);
  for (let i = 0; i < nBars; i++) {
    const a = clamp(Math.round(barT[i] * FPS), 0, T - 1),
      e = clamp(Math.round(barT[i + 1] * FPS), a + 1, T);
    for (let t = a; t < e; t++) for (let b = 0; b < B; b++) feat[i * D + Math.floor((b * NB) / B)] += S[t * B + b] / (e - a);
    for (let b = barBeats[i]; b < (barBeats[i + 1] ?? nb); b++)
      for (let k = 0; k < 12; k++) feat[i * D + NB + k] += beatChroma[b * 12 + k] / perBar;
    eBar[i] = dB(meanIn(eAll, barT[i], barT[i + 1]));
    lBar[i] = dB(meanIn(eLow, barT[i], barT[i + 1]));
    feat[i * D + NB + 12] = eBar[i];
    feat[i * D + NB + 13] = lBar[i];
  }
  for (let k = 0; k < D; k++) {
    let m = 0,
      v = 0;
    for (let i = 0; i < nBars; i++) m += feat[i * D + k] / nBars;
    for (let i = 0; i < nBars; i++) v += (feat[i * D + k] - m) ** 2 / nBars;
    const sd = Math.sqrt(v) + 1e-4,
      w = k < NB ? 1 : k < NB + 12 ? 0.75 : 1.6;
    for (let i = 0; i < nBars; i++) feat[i * D + k] = (w * (feat[i * D + k] - m)) / sd;
  }
  // Énergie ressentie, de 0 (calme) à 1 (ça tabasse) : volume + densité d'attaques.
  const busy = new Float32Array(nBars);
  for (let i = 0; i < nBars; i++) busy[i] = meanIn(all, barT[i], barT[i + 1]) + 0.6 * meanIn(group[0], barT[i], barT[i + 1]);
  const scale = (x) => {
    const lo = percentile(x, 0.08),
      hi = Math.max(lo + 1e-3, percentile(x, 0.92));
    return (v) => clamp((v - lo) / (hi - lo), 0, 1);
  };
  const sE = scale(eBar.map((v) => Math.max(v, percentile(eBar, 0.95) - 26))),
    sL = scale(lBar.map((v) => Math.max(v, percentile(lBar, 0.95) - 26))),
    sB = scale(busy);
  const dyn = clamp((percentile(eBar, 0.92) - percentile(eBar, 0.08)) / 7, 0.25, 1);
  const energy = new Float32Array(nBars),
    lowN = new Float32Array(nBars);
  for (let i = 0; i < nBars; i++) {
    const raw = 0.42 * sE(eBar[i]) + 0.28 * sL(lBar[i]) + 0.3 * sB(busy[i]);
    energy[i] = 0.62 + (raw - 0.62) * dyn; // un morceau très compressé varie peu : on ne l'invente pas
    lowN[i] = sL(lBar[i]) * dyn;
  }
  const secs = findSections(feat, D, [...barT], energy, lowN);
  const sections = secs.map((s) => {
    let e = 0,
      l = 0;
    for (let b = s.a; b < s.b; b++) {
      e += energy[b];
      l += lowN[b];
    }
    const n = Math.max(1, s.b - s.a);
    return { t0: barT[s.a], t1: barT[s.b], barA: s.a, barB: s.b, label: s.label ?? 0, energy: e / n, low: l / n, kind: 'corps' };
  });
  const drops = [],
    top = Math.max(...sections.map((s) => s.energy));
  sections.forEach((s, i) => {
    const prev = sections[i - 1],
      next = sections[i + 1];
    const rise = prev ? s.energy - prev.energy : 0,
      lowRise = prev ? s.low - prev.low : 0;
    if (i === 0 && s.energy < top - 0.12) s.kind = 'intro';
    else if (i === sections.length - 1 && s.energy < top - 0.12) s.kind = 'outro';
    else if (s.energy > top - 0.1) s.kind = 'refrain';
    else if (s.energy < 0.38) s.kind = 'calme';
    else s.kind = 'couplet';
    if (prev && s.energy > top - 0.14 && (lowRise > 0.42 || rise > 0.3)) {
      s.kind = 'drop';
      drops.push(s.t0);
    }
    if (next && next.energy > top - 0.14 && next.low - s.low > 0.42 && i > 0) s.kind = 'montée';
  });

  // ---------------------------------------------------------------- la partition rythmique : les "cases" possibles
  onProgress(0.9, 'Partition rythmique');
  const onsetFrames = pickPeaks(all, 0.1, 3);
  const extra = [];
  for (let g = 0; g < G; g++) for (const p of pickPeaks(group[g], 0.28, 4)) extra.push(p);
  for (const p of extra) if (!onsetFrames.some((q) => Math.abs(q - p) < 3.2)) onsetFrames.push(p);
  onsetFrames.sort((a, b) => a - b);

  // Pour chaque mesure : jeu droit (4 cases par temps) ou ternaire (3 par temps) ?
  const beatPos = (sec) => {
    let lo = 0,
      hi = nb - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (beats[m] <= sec) lo = m;
      else hi = m - 1;
    }
    const len = (beats[lo + 1] ?? beats[lo] + 60 / beat.bpm) - beats[lo];
    return lo + (sec - beats[lo]) / len;
  };
  const straight = new Float32Array(nBars),
    triple = new Float32Array(nBars);
  const barOfBeat = new Int32Array(nb);
  for (let i = 0; i < nBars; i++) for (let b = barBeats[i]; b < (barBeats[i + 1] ?? nb); b++) barOfBeat[b] = i;
  for (const p of onsetFrames) {
    const pos = beatPos(p / FPS - ONSET_BIAS),
      fr = pos - Math.floor(pos);
    if (pos < 0 || fr < 0.12 || fr > 0.88) continue;
    const w = Math.min(1, all[Math.round(p)] || 0),
      near = (list) => Math.max(...list.map((x) => Math.exp(-(((fr - x) / 0.05) ** 2))));
    const bar = barOfBeat[Math.min(nb - 1, Math.floor(pos))];
    straight[bar] += w * near([0.25, 0.5, 0.75]);
    triple[bar] += w * near([1 / 3, 2 / 3]);
  }
  let sumS = 0,
    sumT = 0;
  for (let i = 0; i < nBars; i++) {
    sumS += straight[i];
    sumT += triple[i];
  }
  const swing = sumT > sumS * 1.12;

  const st = [],
    sb = [],
    sf = [],
    sg = [],
    sp = [],
    spit = [],
    ssus = [],
    sh = [];
  const pitchRaw = [];
  for (let b = 0; b < nb; b++) {
    const t0 = beats[b],
      t1 = beats[b + 1] ?? t0 + 60 / beat.bpm,
      bar = barOfBeat[b];
    const tri = swing ? triple[bar] * 1.15 >= straight[bar] : triple[bar] > straight[bar] * 1.5 + 0.8;
    const div = (tri ? 3 : 4) * (beat.bpm < 96 ? 2 : 1); // tempo lent : on découpe plus fin
    for (let k = 0; k < div; k++) {
      const t = t0 + ((t1 - t0) * k) / div;
      if (t > duration - 0.15) break;
      const f = frame(t);
      st.push(t);
      sb.push(b);
      sf.push(k / div);
      for (let g = 0; g < G; g++) sg.push(maxAround(group[g], f, 2));
      const hm = maxAround(harmFlux, f + 3, 3);
      sh.push(hm);
      // Panoramique : l'attaque vient-elle plutôt de la gauche ou de la droite ?
      let dl = 0,
        dr = 0;
      for (let g = 1; g < G; g++) {
        const pre = clamp(f - 3, 0, T - 1) * G + g,
          post = clamp(f + 1, 0, T - 1) * G + g;
        dl += Math.max(0, Math.sqrt(eL[post]) - Math.sqrt(eL[pre]));
        dr += Math.max(0, Math.sqrt(eR[post]) - Math.sqrt(eR[pre]));
      }
      sp.push(clamp((dr - dl) / (dr + dl + 1e-3), -1, 1));
      // Hauteur : la bande tenue qui monte le plus, entre 180 Hz et 4 kHz.
      let bv = 0,
        bb = -1;
      const post = clamp(f + 5, 0, T - 1) * B,
        pre = clamp(f - 5, 0, T - 1) * B;
      for (let q = edge[1] + 3; q < edge[4]; q++) {
        const v = H[post + q] * (0.4 + 0.6 * Math.max(0, H[post + q] - H[pre + q]) * 4);
        if (v > bv) {
          bv = v;
          bb = q;
        }
      }
      pitchRaw.push(bb < 0 ? 0 : bb);
      // Tenue : combien de temps cette note reste-t-elle au-dessus de 62 % de son niveau ?
      let len = 0;
      if (bb >= 0 && hm > 0.16) {
        const ref = H[post + bb] * 0.62;
        let q = clamp(f + 5, 0, T - 1);
        while (
          q < T - 1 &&
          Math.max(H[q * B + bb], H[q * B + Math.max(0, bb - 1)], H[q * B + Math.min(B - 1, bb + 1)]) > ref &&
          q - f < FPS * 6
        )
          q++;
        len = (q - f) / FPS;
      }
      ssus.push(len);
    }
  }
  const pLo = percentile(pitchRaw, 0.08),
    pHi = Math.max(pLo + 4, percentile(pitchRaw, 0.92));
  for (const v of pitchRaw) spit.push(clamp((v - pLo) / (pHi - pLo), 0, 1));

  // Empreinte rythmique de chaque mesure : deux mesures identiques recevront la même chorégraphie.
  const nSlots = st.length,
    FP = 16 * 4,
    fp = new Float32Array(nBars * FP);
  for (let i = 0; i < nSlots; i++) {
    const bar = barOfBeat[sb[i]],
      pos = Math.round((sb[i] - barBeats[bar] + sf[i]) * 4);
    if (pos > 15) continue;
    for (let c = 0; c < 3; c++)
      fp[bar * FP + pos * 4 + c] = Math.max(
        fp[bar * FP + pos * 4 + c],
        c === 0 ? sg[i * G] : c === 1 ? sg[i * G + 3] : sg[i * G + 2],
      );
    fp[bar * FP + pos * 4 + 3] = Math.max(fp[bar * FP + pos * 4 + 3], 0.8 * sh[i]);
  }
  const twin = new Int32Array(nBars).fill(-1),
    leaders = [];
  for (let i = 0; i < nBars; i++) {
    let bv = 0.9,
      bi = -1;
    for (const l of leaders) {
      if ((i - l) % 2) continue;
      const v = cosine(fp, fp, FP, i, l);
      if (v > bv) {
        bv = v;
        bi = l;
      }
    }
    if (bi >= 0) twin[i] = bi;
    else leaders.push(i);
  }

  // ---------------------------------------------------------------- enveloppes pour la lumière (50 par seconde)
  onProgress(0.96, 'Synchronisation des lumières');
  const ENV = 50,
    nEnv = Math.ceil(duration * ENV) + 1;
  const envOf = (x, decay, half) => {
    const db = new Float32Array(T);
    for (let t = 0; t < T; t++) db[t] = Math.sqrt(x[t]);
    const ref = percentile(db, 0.97) || 1,
      out = new Uint8Array(nEnv);
    let v = 0;
    for (let i = 0; i < nEnv; i++) {
      const c = Math.round((i / ENV) * FPS);
      let m = 0;
      for (let q = Math.max(0, c - half); q <= Math.min(T - 1, c + half); q++) if (db[q] > m) m = db[q];
      v = Math.max(Math.min(1, m / ref), v * decay);
      out[i] = Math.round(v * 255);
    }
    return out;
  };
  const env = {
    fps: ENV,
    low: envOf(eLow, 0.86, 1),
    mid: envOf(eMid, 0.9, 1),
    high: envOf(eHigh, 0.84, 1),
    all: envOf(eAll, 0.95, 4),
  };

  // Forme d'onde colorée pour l'affichage (graves / médiums / aigus).
  const W = 1000,
    wave = { low: new Uint8Array(W), mid: new Uint8Array(W), high: new Uint8Array(W), amp: new Uint8Array(W) };
  const refA = Math.sqrt(percentile(eAll, 0.98)) || 1;
  for (let i = 0; i < W; i++) {
    const a = Math.floor((i / W) * T),
      e = Math.max(a + 1, Math.floor(((i + 1) / W) * T));
    let l = 0,
      m = 0,
      h = 0,
      pk = 0;
    for (let t = a; t < e; t++) {
      l += eLow[t];
      m += eMid[t];
      h += eHigh[t];
      if (eAll[t] > pk) pk = eAll[t];
    }
    const tot = l + m * 2.2 + h * 9 + 1e-6;
    wave.low[i] = (255 * l) / tot;
    wave.mid[i] = (255 * m * 2.2) / tot;
    wave.high[i] = (255 * h * 9) / tot;
    wave.amp[i] = Math.min(255, (255 * Math.sqrt(pk)) / refA);
  }

  // Extrait à écouter dans le menu : le début du passage le plus énergique.
  const best = sections.reduce((a, s) => (s.energy > a.energy + 0.02 && s.t0 < duration - 12 ? s : a), sections[0]);
  const kicks = pickPeaks(group[0], 0.35, 8).map((p) => Math.max(0, p / FPS - ONSET_BIAS));

  // Volume de lecture : on vise le même niveau perçu pour tous les morceaux, sans jamais saturer.
  const playGain = Math.min(0.2 / Math.max(loud, 1e-4), 1 / peak, 4);

  onProgress(1, 'Analyse terminée');
  return {
    v: ANALYSIS_VERSION,
    duration,
    bpm: beat.bpm,
    constant: beat.constant,
    confidence: beat.confidence,
    beats: Float32Array.from(beats),
    perBar,
    firstBar,
    swing,
    barT: Float32Array.from(barT),
    barBeat: Int32Array.from(barBeats),
    barEnergy: energy,
    twin,
    sections,
    drops,
    kicks: Float32Array.from(kicks),
    key: { tonic: key.tonic, minor: key.minor },
    chroma: Uint8Array.from(beatChroma, (v) => Math.round(clamp(v, 0, 1) * 255)),
    slots: {
      n: nSlots,
      t: Float32Array.from(st),
      beat: Int32Array.from(sb),
      frac: Float32Array.from(sf),
      g: Float32Array.from(sg),
      harm: Float32Array.from(sh),
      pan: Float32Array.from(sp),
      pitch: Float32Array.from(spit),
      sustain: Float32Array.from(ssus),
    },
    onsets: Float32Array.from(onsetFrames, (p) => p / FPS - ONSET_BIAS),
    env,
    wave,
    preview: Math.max(0, best.t0 - 0.05),
    playGain,
  };
}
