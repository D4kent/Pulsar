// library.js — Ta discothèque. Les morceaux restent DANS le casque : rien n'est envoyé sur Internet.
// Le stockage utilise IndexedDB, la petite base de données intégrée au navigateur.

import { ANALYSIS_SR, ANALYSIS_VERSION } from './audio/analyzer.js';

const AUDIO = /\.(mp3|ogg|oga|opus|wav|flac|m4a|aac|webm|mp4|wma|aif|aiff)$/i;
export const BUILTIN = [
  {
    id: 'pulsar-decollage',
    name: 'Décollage',
    artist: 'PULSAR',
    url: 'audio/decollage',
    duration: 162.5,
    bpm: 126,
    tint: 0x2fd6c9,
    style: 'House',
  },
  {
    id: 'pulsar-disco',
    name: 'Disco Trou Noir',
    artist: 'PULSAR',
    url: 'audio/disco',
    duration: 157.1,
    bpm: 118,
    tint: 0xffb35c,
    style: 'Nu-disco',
  },
  {
    id: 'pulsar-asteroides',
    name: "Ceinture d'astéroïdes",
    artist: 'PULSAR',
    url: 'audio/asteroides',
    duration: 151.5,
    bpm: 174,
    tint: 0x9a7cff,
    style: 'Drum and bass',
  },
  {
    id: 'pulsar-supernova',
    name: 'Supernova',
    artist: 'PULSAR',
    url: 'audio/supernova',
    duration: 143.3,
    bpm: 150,
    tint: 0xff5c8a,
    style: 'Trance',
  },
];

const req = (r) =>
  new Promise((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

export class Library {
  constructor() {
    this.songs = BUILTIN.map((s) => ({ ...s, builtin: true }));
    this.cache = new Map();
    this.db = null;
    this.jobs = new Map();
    this.jid = 0;
  }

  async open() {
    try {
      const r = indexedDB.open('pulsar', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('songs', { keyPath: 'id' });
        d.createObjectStore('analysis');
        d.createObjectStore('misc');
      };
      this.db = await req(r);
      const list = await req(this.db.transaction('songs').objectStore('songs').getAll());
      list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      this.songs = list.concat(this.songs.filter((s) => s.builtin)); // tes morceaux d'abord
      this.dir = await req(this.db.transaction('misc').objectStore('misc').get('dossier')).catch(() => null);
      navigator.storage?.persist?.().catch(() => {}); // demande au navigateur de ne pas effacer ta discothèque
    } catch (e) {
      console.warn('Stockage indisponible, la discothèque ne sera pas gardée :', e);
    }
    return this;
  }
  put(store, val, key) {
    if (!this.db) return Promise.resolve();
    return req(this.db.transaction(store, 'readwrite').objectStore(store).put(val, key)).catch((e) => {
      console.warn('Écriture impossible', e);
      throw e;
    });
  }
  get(store, key) {
    return this.db ? req(this.db.transaction(store).objectStore(store).get(key)) : Promise.resolve(null);
  }

  // Ajoute des fichiers. handle = lien direct vers le fichier du casque (évite de le copier).
  async add(entries, onStep = () => {}) {
    const good = entries.filter((e) => AUDIO.test(e.file.name) || /^audio\//.test(e.file.type)),
      out = [];
    // S'il y a la place, on copie les morceaux dans le jeu : plus jamais d'autorisation à redonner. Sinon, on garde un lien.
    const total = good.reduce((m, e) => m + e.file.size, 0),
      est = await navigator.storage?.estimate?.().catch(() => null),
      room = est ? est.quota - est.usage : 2e9,
      copy = total < 4e9 && total < room * 0.6;
    for (let i = 0; i < good.length; i++) {
      const { file, handle } = good[i],
        id = `${file.name}|${file.size}`;
      onStep(i, good.length, file.name);
      const old = this.songs.find((s) => s.id === id);
      if (old) {
        if (!old.blob) {
          if (copy) {
            old.blob = file;
            delete old.handle;
          } else if (handle) old.handle = handle;
          await this.put('songs', old).catch(() => {});
        }
        out.push(old);
        continue;
      }
      const tags = await readTags(file).catch(() => ({}));
      const base = file.name
          .replace(/\.[^.]+$/, '')
          .replace(/_/g, ' ')
          .trim(),
        cut = base.match(/^(?:\d+[\s.-]+)?(.+?)\s+-\s+(.+)$/);
      const song = {
        id,
        name: tags.title || (cut ? cut[2] : base.replace(/^\d+[\s.-]+/, '')),
        artist: tags.artist || (cut ? cut[1] : ''),
        size: file.size,
        type: file.type,
        added: Date.now(),
        cover: tags.cover || null,
      };
      if (copy || !handle) song.blob = file;
      else song.handle = handle;
      // Plus de place, ou lien refusé par le navigateur : on tente l'autre méthode.
      try {
        await this.put('songs', song);
      } catch {
        if (handle) {
          if (song.blob) {
            delete song.blob;
            song.handle = handle;
          } else {
            delete song.handle;
            song.blob = file;
          }
          await this.put('songs', song).catch(() => {});
        }
      }
      this.songs.push(song);
      out.push(song);
    }
    onStep(good.length, good.length, '');
    const mine = this.songs.filter((s) => !s.builtin).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    this.songs = mine.concat(this.songs.filter((s) => s.builtin));
    return { added: out, skipped: entries.length - good.length };
  }

  // Parcourt un dossier entier, sous-dossiers compris.
  async walk(dir, depth = 0, out = []) {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'directory') {
        if (depth < 4 && !name.startsWith('.')) await this.walk(h, depth + 1, out);
      } else if (AUDIO.test(name)) {
        try {
          out.push({ file: await h.getFile(), handle: h });
        } catch {
          /* fichier illisible */
        }
      }
      if (out.length >= 1500) break;
    }
    return out;
  }
  async pickFolder(onStep) {
    // sélecteur de dossier moderne (Chromium 132+ sur Android, donc le navigateur du Quest à jour)
    const dir = await window.showDirectoryPicker({ id: 'musique', mode: 'read', startIn: 'music' });
    this.dir = dir;
    await this.put('misc', dir, 'dossier').catch(() => {});
    return this.add(await this.walk(dir), onStep);
  }
  async rescan(onStep) {
    // relit le dossier déjà lié pour trouver les nouveautés
    if (!this.dir) return null;
    if ((await this.dir.requestPermission?.({ mode: 'read' })) === 'denied') return null;
    return this.add(await this.walk(this.dir), onStep);
  }
  async needsPermission() {
    try {
      return (
        !!this.dir &&
        this.songs.some((s) => s.handle && !s.blob) &&
        (await this.dir.queryPermission?.({ mode: 'read' })) !== 'granted'
      );
    } catch {
      return false;
    }
  }

  async remove(song) {
    this.songs = this.songs.filter((s) => s !== song);
    this.cache.delete(song.id);
    if (this.db) {
      const t = this.db.transaction(['songs', 'analysis'], 'readwrite');
      t.objectStore('songs').delete(song.id);
      t.objectStore('analysis').delete(song.id);
    }
  }

  async bytes(song) {
    if (song.builtin) {
      const r = await fetch(song.url + '.mp3');
      if (!r.ok) throw new Error('Morceau introuvable');
      return r.arrayBuffer();
    }
    if (song.blob) return song.blob.arrayBuffer();
    if (song.handle) {
      if (song.handle.queryPermission && (await song.handle.queryPermission({ mode: 'read' })) !== 'granted') {
        const e = new Error('Le navigateur redemande l’accès à ton dossier');
        e.permission = true;
        throw e;
      }
      return (await song.handle.getFile()).arrayBuffer();
    }
    throw new Error('Fichier introuvable');
  }

  // ---------------------------------------------------------------- travail en arrière-plan
  worker() {
    if (!this.w) {
      this.w = new Worker(new URL('./audio/worker.js', import.meta.url), { type: 'module' });
      this.w.onmessage = ({ data }) => {
        const j = this.jobs.get(data.id);
        if (!j) return;
        if (data.progress !== undefined) j.step?.(data.progress, data.text);
        else {
          this.jobs.delete(data.id);
          if (data.error) j.no(new Error(data.error));
          else j.ok(data.done);
        }
      };
      this.w.onerror = (e) => {
        for (const j of this.jobs.values()) j.no(new Error(e.message || 'Le calcul a planté'));
        this.jobs.clear();
        this.w = null;
      };
    }
    return this.w;
  }
  run(msg, step, transfer = []) {
    const id = ++this.jid;
    return new Promise((ok, no) => {
      this.jobs.set(id, { ok, no, step });
      this.worker().postMessage({ id, ...msg }, transfer);
    });
  }

  // Décode + analyse (ou relit l'analyse déjà faite). step(avancement 0→1, texte)
  async prepare(song, ctx, step = () => {}) {
    const hit = this.cache.get(song.id);
    if (hit) return hit;
    step(0.02, 'Lecture du fichier');
    const raw = await this.bytes(song);
    step(0.08, 'Décodage du son');
    let buffer;
    try {
      buffer = await ctx.decodeAudioData(raw);
    } catch {
      throw new Error('Format audio illisible par ce navigateur');
    }
    if (buffer.duration < 12) throw new Error('Morceau trop court (12 secondes minimum)');
    if (buffer.duration > 1260) throw new Error('Morceau trop long (21 minutes maximum)');
    let a = await this.analysis(song);
    if (!a) {
      step(0.16, "Lecture de la forme d'onde");
      const n = Math.ceil(buffer.duration * ANALYSIS_SR),
        off = new OfflineAudioContext(2, n, ANALYSIS_SR),
        src = off.createBufferSource();
      src.buffer = buffer;
      src.connect(off.destination);
      src.start();
      const small = await off.startRendering(),
        L = small.getChannelData(0).slice(),
        R = small.getChannelData(1).slice();
      a = await this.run({ cmd: 'analyze', L, R }, (f, t) => step(0.2 + 0.78 * f, t), [L.buffer, R.buffer]);
      await this.put('analysis', a, song.id).catch(() => {});
    }
    if (!song.builtin && (song.duration !== a.duration || song.bpm !== a.bpm)) {
      song.duration = a.duration;
      song.bpm = a.bpm;
      this.put('songs', song).catch(() => {});
    }
    const out = { buffer, analysis: a };
    this.cache.set(song.id, out);
    while (this.cache.size > 2) this.cache.delete(this.cache.keys().next().value); // un morceau décodé pèse ~100 Mo : on n'en garde que deux
    step(1, 'Prêt');
    return out;
  }
  async analysis(song) {
    const c = this.cache.get(song.id);
    if (c) return c.analysis;
    const a = await this.get('analysis', song.id).catch(() => null);
    if (a?.v === ANALYSIS_VERSION) return a;
    if (song.builtin) {
      try {
        const r = await fetch(song.url + '.json');
        if (r.ok) {
          const b = unpack(await r.json());
          if (b.v === ANALYSIS_VERSION) return b;
        }
      } catch {
        /* on analysera */
      }
    }
    return null;
  }
  level(analysis, options) {
    return this.run({ cmd: 'level', analysis, options });
  }
}

// L'analyse des morceaux intégrés est livrée avec le jeu, compactée en JSON.
const TYPES = { f: Float32Array, i: Int32Array, u: Uint8Array };
export function unpack(o) {
  if (Array.isArray(o)) return o.map(unpack);
  if (o && typeof o === 'object') {
    if (o.$) {
      if (o.$ === 'u') {
        const s = atob(o.d),
          u = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
        return u;
      }
      return TYPES[o.$].from(o.d, (v) => v / (o.k || 1));
    }
    const r = {};
    for (const k in o) r[k] = unpack(o[k]);
    return r;
  }
  return o;
}

// ------------------------------------------------------------------ étiquettes des fichiers (titre, artiste, pochette)
async function readTags(file) {
  const buf = new Uint8Array(await file.slice(0, Math.min(file.size, 900000)).arrayBuffer()),
    v = new DataView(buf.buffer),
    str = (o, n) => String.fromCharCode(...buf.subarray(o, o + n));
  const out = {};
  let pic = null;
  const vorbis = (o) => {
    const u = (p) => v.getUint32(p, true);
    let p = o;
    p += 4 + u(p);
    const n = u(p);
    p += 4;
    for (let i = 0; i < Math.min(n, 60) && p + 4 < buf.length; i++) {
      const l = u(p);
      p += 4;
      if (l < 4000) {
        const t = new TextDecoder().decode(buf.subarray(p, p + l)),
          e = t.indexOf('='),
          k = t.slice(0, e).toUpperCase();
        if (k === 'TITLE') out.title ||= t.slice(e + 1);
        if (k === 'ARTIST') out.artist ||= t.slice(e + 1);
      }
      p += l;
    }
  };
  if (str(0, 3) === 'ID3') {
    const ver = buf[3],
      syn = (o) => (buf[o] << 21) | (buf[o + 1] << 14) | (buf[o + 2] << 7) | buf[o + 3],
      end = Math.min(buf.length, 10 + syn(6));
    let p = 10;
    if (buf[5] & 64) p += ver === 4 ? syn(10) : v.getUint32(10) + 4;
    const text = (o, n) => {
      const e = buf[o],
        d = buf.subarray(o + 1, o + n);
      const s =
        e === 1
          ? new TextDecoder(d[0] === 0xfe ? 'utf-16be' : 'utf-16le').decode(d[0] >= 0xfe ? d.subarray(2) : d)
          : e === 2
            ? new TextDecoder('utf-16be').decode(d)
            : e === 3
              ? new TextDecoder().decode(d)
              : new TextDecoder('windows-1252').decode(d);
      return s.split('\0')[0].trim();
    };
    while (p + 10 < end) {
      const two = ver === 2,
        id = str(p, two ? 3 : 4),
        n = two ? (buf[p + 3] << 16) | (buf[p + 4] << 8) | buf[p + 5] : ver === 4 ? syn(p + 4) : v.getUint32(p + 4);
      p += two ? 6 : 10;
      if (!/^[A-Z0-9]+$/.test(id) || n <= 0) break;
      if (id === 'TIT2' || id === 'TT2') out.title = text(p, n);
      else if (id === 'TPE1' || id === 'TP1') out.artist = text(p, n);
      else if ((id === 'APIC' || id === 'PIC') && p + n <= buf.length) {
        for (let q = p; q < p + 600 && q < p + n; q++)
          if ((buf[q] === 0xff && buf[q + 1] === 0xd8) || (buf[q] === 0x89 && buf[q + 1] === 0x50)) {
            pic = buf.subarray(q, p + n);
            break;
          }
      }
      p += n;
    }
  } else if (str(0, 4) === 'fLaC') {
    let p = 4;
    for (;;) {
      const last = buf[p] & 128,
        ty = buf[p] & 127,
        n = (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3];
      p += 4;
      if (ty === 4) vorbis(p);
      if (ty === 6 && p + n <= buf.length) {
        let q = p + 4;
        q += 4 + v.getUint32(q);
        q += 4 + v.getUint32(q) + 16;
        pic = buf.subarray(q + 4, q + 4 + v.getUint32(q));
      }
      p += n;
      if (last || p + 4 >= buf.length) break;
    }
  } else if (str(0, 4) === 'OggS') {
    const s = new TextDecoder('latin1').decode(buf.subarray(0, 60000));
    let i = s.indexOf('\x03vorbis');
    if (i >= 0) vorbis(i + 7);
    else {
      i = s.indexOf('OpusTags');
      if (i >= 0) vorbis(i + 8);
    }
  } else if (str(4, 4) === 'ftyp') {
    const scan = (a, b) => {
      let p = a;
      while (p + 8 <= b && p + 8 <= buf.length) {
        let n = v.getUint32(p);
        const k = str(p + 4, 4);
        if (n < 8) break;
        const e = Math.min(b, p + n);
        if (['moov', 'udta', 'ilst'].includes(k)) scan(p + 8, e);
        else if (k === 'meta') scan(p + 12, e);
        else if (k === '\xa9nam') out.title = new TextDecoder().decode(buf.subarray(p + 24, e));
        else if (k === '\xa9ART') out.artist = new TextDecoder().decode(buf.subarray(p + 24, e));
        else if (k === 'covr' && e <= buf.length) pic = buf.subarray(p + 24, e);
        p += n;
      }
    };
    scan(0, buf.length);
  }
  if (pic && pic.length > 200) {
    try {
      const bmp = await createImageBitmap(new Blob([pic]), { resizeWidth: 200, resizeHeight: 200, resizeQuality: 'high' });
      const c = document.createElement('canvas');
      c.width = c.height = 200;
      c.getContext('2d').drawImage(bmp, 0, 0);
      out.cover = c.toDataURL('image/jpeg', 0.8);
    } catch {
      /* pochette illisible */
    }
  }
  if (out.title === '') delete out.title;
  return out;
}
