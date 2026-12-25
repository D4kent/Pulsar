// worker.js — Un "Web Worker" : un deuxième cerveau qui tourne en parallèle.
// L'analyse d'un morceau est lourde ; ici elle ne fige jamais l'image dans le casque.
import { analyze } from './analyzer.js';
import { buildLevel } from './mapper.js';
import { MAKE } from './sfx.js';

onmessage = ({ data }) => {
  const { id, cmd } = data;
  try {
    if (cmd === 'analyze') {
      const a = analyze(data.L, data.R, (f, text) => postMessage({ id, progress: f, text }));
      postMessage({ id, done: a });
    } else if (cmd === 'sfx') {
      const x = MAKE[data.name]();
      postMessage({ id, done: x }, [x.buffer]);
    } else if (cmd === 'level') postMessage({ id, done: buildLevel(data.analysis, data.options) });
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
