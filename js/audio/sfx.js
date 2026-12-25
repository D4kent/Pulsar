// sfx.js — La fabrique de bruitages : chaque son est une formule de maths, aucun fichier à télécharger.
// Un son = une liste de nombres entre -1 et 1, 44 100 par seconde. On additionne des sinusoïdes et du bruit filtré,
// et on multiplie par une "enveloppe" qui décroît vite : c'est elle qui donne le côté percussif.

export const SR = 44100;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function synth(dur, f) {
  const n = Math.round(dur * SR),
    x = new Float32Array(n);
  f(x, n);
  let p = 1e-6;
  for (const v of x) p = Math.max(p, Math.abs(v));
  for (let i = 0; i < n; i++) x[i] = (x[i] / p) * 0.9;
  return x;
}
const env = (t, d) => Math.exp(-t / d);
function noiseBand(x, n, lo, hi, amp, gain = 1) {
  // bruit filtré entre deux fréquences (filtres simples à un pôle)
  let a = 0,
    b = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR,
      w = Math.random() * 2 - 1;
    const kh = 1 - Math.exp((-2 * Math.PI * hi) / SR),
      kl = 1 - Math.exp((-2 * Math.PI * lo) / SR);
    a += kh * (w - a);
    b += kl * (a - b);
    x[i] += (a - b) * amp(t) * gain;
  }
}
function tone(x, n, freq, amp, gain = 1, shape = Math.sin) {
  let p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    p += (2 * Math.PI * freq(t)) / SR;
    x[i] += shape(p) * amp(t) * gain;
  }
}
const saw = (p) => {
  const q = (p / (2 * Math.PI)) % 1;
  return 2 * q - 1;
};

export const MAKE = {
  claque: () =>
    synth(0.2, (x, n) => {
      noiseBand(x, n, 900, 9000, (t) => env(t, 0.022), 1.5);
      tone(
        x,
        n,
        (t) => 190 + 900 * env(t, 0.012),
        (t) => env(t, 0.045),
        0.9,
      );
      noiseBand(x, n, 3000, 14000, (t) => env(t, 0.004), 1.4);
    }),
  laser: () =>
    synth(0.26, (x, n) => {
      tone(
        x,
        n,
        (t) => 160 + 3000 * env(t, 0.035),
        (t) => env(t, 0.075),
        0.8,
        saw,
      );
      tone(
        x,
        n,
        (t) => 90 + 1400 * env(t, 0.03),
        (t) => env(t, 0.06),
        0.6,
      );
      noiseBand(x, n, 2000, 12000, (t) => env(t, 0.006), 0.8);
    }),
  cristal: () =>
    synth(0.7, (x, n) => {
      for (const [m, g, d] of [
        [1, 1, 0.22],
        [2.01, 0.5, 0.15],
        [3.98, 0.35, 0.07],
        [6.02, 0.2, 0.035],
      ])
        tone(
          x,
          n,
          () => 523.25 * m,
          (t) => env(t, d) * Math.min(1, t * 900),
          g,
        );
      noiseBand(x, n, 4000, 14000, (t) => env(t, 0.004), 0.7);
    }),
  batterie: () =>
    synth(0.3, (x, n) => {
      for (const d of [0, 0.011, 0.022])
        noiseBand(x, n, 900, 6000, (t) => (t < d ? 0 : env(t - d, d === 0.022 ? 0.07 : 0.006)), 1);
    }),
  bulle: () =>
    synth(0.16, (x, n) => {
      tone(
        x,
        n,
        (t) => 320 + 900 * Math.min(1, t / 0.07),
        (t) => env(t, 0.04) * Math.min(1, t * 400),
      );
    }),
  epee: () =>
    synth(0.45, (x, n) => {
      noiseBand(x, n, 2500, 11000, (t) => env(t, 0.05) * Math.min(1, t * 90), 1.6);
      for (const f of [2350, 3170, 4720, 6100])
        tone(
          x,
          n,
          () => f,
          (t) => env(t, 0.11),
          0.22,
        );
    }),
  mauvais: () =>
    synth(0.28, (x, n) => {
      tone(
        x,
        n,
        (t) => 150 - (60 * t) / 0.28,
        (t) => env(t, 0.1),
        0.8,
        saw,
      );
      noiseBand(x, n, 200, 1500, (t) => env(t, 0.05), 1.2);
    }),
  rate: () =>
    synth(0.3, (x, n) => {
      tone(
        x,
        n,
        (t) => 130 * env(t, 0.25) + 40,
        (t) => env(t, 0.09),
      );
      noiseBand(x, n, 100, 700, (t) => env(t, 0.05), 1.2);
    }),
  mine: () =>
    synth(1.1, (x, n) => {
      noiseBand(x, n, 40, 1400, (t) => env(t, 0.26), 2.4);
      tone(
        x,
        n,
        (t) => 38 + 90 * env(t, 0.07),
        (t) => env(t, 0.3),
        1.2,
      );
      noiseBand(x, n, 2000, 9000, (t) => env(t, 0.03), 1.2);
    }),
  pret: () =>
    synth(0.75, (x, n) => {
      [0, 4, 7, 12, 16].forEach((s, i) => {
        const d = i * 0.075;
        tone(
          x,
          n,
          () => 440 * 2 ** (s / 12),
          (t) => (t < d ? 0 : env(t - d, 0.16)),
          0.5,
        );
      });
    }),
  nova: () =>
    synth(2.2, (x, n) => {
      noiseBand(x, n, 60, 5200, (t) => Math.min(1, t * 7) * env(t, 0.55), 1.7);
      tone(
        x,
        n,
        (t) => 45 + 240 * env(t, 0.16),
        (t) => env(t, 0.6),
        1.2,
      );
      [0, 7, 12, 19].forEach((s) =>
        tone(
          x,
          n,
          (t) => 220 * 2 ** (s / 12) * (1 + 0.002 * Math.sin(t * 30)),
          (t) => env(t, 0.7) * Math.min(1, t * 12),
          0.22,
          saw,
        ),
      );
    }),
  palier: () =>
    synth(0.32, (x, n) => {
      tone(
        x,
        n,
        () => 880,
        (t) => env(t, 0.07),
        0.6,
      );
      tone(
        x,
        n,
        () => 1318.5,
        (t) => (t < 0.06 ? 0 : env(t - 0.06, 0.1)),
        0.7,
      );
    }),
  clic: () =>
    synth(0.07, (x, n) => {
      tone(
        x,
        n,
        (t) => 1500 - 5000 * t,
        (t) => env(t, 0.014),
      );
      noiseBand(x, n, 2000, 9000, (t) => env(t, 0.003), 0.6);
    }),
  survol: () =>
    synth(0.03, (x, n) => {
      tone(
        x,
        n,
        () => 1900,
        (t) => env(t, 0.006),
      );
    }),
  bip: () =>
    synth(0.16, (x, n) => {
      tone(
        x,
        n,
        () => 660,
        (t) => env(t, 0.05),
      );
    }),
  go: () =>
    synth(0.5, (x, n) => {
      tone(
        x,
        n,
        () => 1320,
        (t) => env(t, 0.15),
      );
      tone(
        x,
        n,
        () => 880,
        (t) => env(t, 0.15),
        0.6,
      );
    }),
  foule: () =>
    synth(2.6, (x, n) => {
      for (const [lo, hi, g] of [
        [380, 900, 2],
        [1000, 2100, 1.3],
        [2400, 4200, 0.6],
      ])
        noiseBand(
          x,
          n,
          lo,
          hi,
          (t) => Math.min(1, t * 3.2) * env(Math.max(0, t - 0.7), 0.65) * (0.75 + 0.25 * Math.sin(t * 21 + lo)),
          g,
        );
      for (let k = 0; k < 9; k++) {
        const s = Math.random() * 1.1,
          f = 1300 + Math.random() * 1500,
          d = 0.16 + Math.random() * 0.2;
        tone(
          x,
          n,
          (t) => f * (1 + 0.28 * Math.sin(clamp((t - s) / d, 0, 1) * 3)),
          (t) => (t < s || t > s + d ? 0 : Math.sin(((t - s) / d) * Math.PI)),
          0.05,
        );
      }
    }),
  huee: () =>
    synth(1.5, (x, n) => {
      for (let k = 0; k < 7; k++) {
        const f = 105 + 16 * k;
        tone(
          x,
          n,
          (t) => f * (1 - 0.12 * t) * (1 + 0.012 * Math.sin(t * 29 + k)),
          (t) => Math.min(1, t * 5) * env(Math.max(0, t - 0.6), 0.3),
          0.3,
          saw,
        );
      }
      let a = 0;
      for (let i = 0; i < n; i++) {
        a += 0.075 * (x[i] - a);
        x[i] = a;
      }
    }),
  fin: () =>
    synth(1.9, (x, n) => {
      [
        [0, 0],
        [4, 0.11],
        [7, 0.22],
        [12, 0.33],
        [16, 0.5],
        [19, 0.5],
        [24, 0.5],
      ].forEach(([s, d]) => {
        tone(
          x,
          n,
          () => 392 * 2 ** (s / 12),
          (t) => (t < d ? 0 : env(t - d, 0.4) * Math.min(1, (t - d) * 150)),
          0.4,
        );
        tone(
          x,
          n,
          () => 784 * 2 ** (s / 12),
          (t) => (t < d ? 0 : env(t - d, 0.2)),
          0.14,
        );
      });
    }),
  souffle: () =>
    synth(2, (x, n) => {
      noiseBand(x, n, 250, 1600, () => 1, 1);
      const f = 2000;
      for (let i = 0; i < f; i++) {
        const k = i / f;
        x[i] = x[i] * k + x[n - f + i] * (1 - k);
      }
    }),
  gresille: () =>
    synth(1, (x, n) => {
      noiseBand(x, n, 1500, 9000, (t) => 0.5 + 0.5 * Math.sign(Math.sin(t * 760) + Math.sin(t * 431)), 1);
      tone(
        x,
        n,
        () => 120,
        () => 0.5,
        0.6,
        saw,
      );
    }),
};
