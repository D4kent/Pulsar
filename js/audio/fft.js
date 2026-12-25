// fft.js — Transformée de Fourier rapide (FFT, "Fast Fourier Transform").
// Elle prend un petit bout de son (une forme d'onde) et dit quelles fréquences il contient.
// C'est la brique de base de toute l'analyse : sans elle, impossible de distinguer un kick d'un charley.

export class FFT {
  constructor(n) {
    if (n & (n - 1)) throw new Error('La taille de la FFT doit être une puissance de 2');
    this.n = n;
    // Tables précalculées ("lookup tables") : on évite de refaire des milliers de cos/sin par image.
    this.cos = new Float32Array(n / 2);
    this.sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r >>> 0;
    }
  }

  // Transformée complexe "en place" : re et im sont remplacés par le résultat.
  run(re, im) {
    const { n, cos, sin, rev } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1,
        step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0, tw = 0; k < half; k++, tw += step) {
          const a = start + k,
            b = a + half;
          const c = cos[tw],
            s = sin[tw];
          const xr = re[b] * c + im[b] * s;
          const xi = im[b] * c - re[b] * s;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }
}

// Fenêtre de Hann : adoucit les bords de chaque tranche de son pour éviter les fausses fréquences.
export function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}
