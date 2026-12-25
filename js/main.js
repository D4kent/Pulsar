// main.js — Le chef d'orchestre : il crée la scène, lit les manettes, fait tourner la boucle et relie tout le monde.
//
// Une "frame" = une image. En VR, il y en a 72 à 120 par seconde, et chaque passage dans loop() en fabrique une.
// Budget sur Quest 2 à 90 Hz : 11 millisecondes, son compris. D'où l'obsession des "draw calls" dans le dossier gfx.

import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  LinearSRGBColorSpace,
  Vector3,
  Quaternion,
  Matrix4,
  Color,
} from '../lib/three.min.js';
import { U, setCol, hexToRgb, clamp, lerp, smooth } from './gfx/core.js';
import { Sky, WORLDS } from './gfx/sky.js';
import { Stage, HIT_Z } from './gfx/stage.js';
import { Blocks } from './gfx/blocks.js';
import { Sabers } from './gfx/sabers.js';
import { Particles, Sprites } from './gfx/fx.js';
import { Crowd } from './gfx/crowd.js';
import { TextLayer, FONT } from './gfx/text.js';
import { Panel } from './ui/panel.js';
import { Menus } from './ui/menus.js';
import { AudioEngine } from './audio/engine.js';
import { Library } from './library.js';
import { Game } from './game/game.js';
import { S, P, set, VERSION, onChange, SCHEMA, PALETTES, MUTATORS, TROPHIES } from './settings.js';

const $ = (id) => document.getElementById(id);
const SFX = [
  'clic',
  'survol',
  'claque',
  'laser',
  'cristal',
  'batterie',
  'bulle',
  'epee',
  'mauvais',
  'rate',
  'bip',
  'go',
  'palier',
  'pret',
  'mine',
  'nova',
  'souffle',
  'gresille',
  'foule',
  'huee',
  'fin',
];
const REGEN = new Set(
  Object.values(SCHEMA)
    .flatMap((g) => g.items)
    .filter((i) => i.regen)
    .map((i) => i.k),
);

class App {
  constructor() {
    this.clock = 0;
    this.last = 0;
    this.inVR = false;
    this.canVR = false;
    this.head = new Vector3(0, 1.65, 0);
    this.hands = [null, null];
    this.btn = [{}, {}];
    this.levels = [];
    this.seeds = {};
    this.queue = Promise.resolve();
    this.token = 0;
    this.pointers = new Map();
    this.mode = 'home';
    this.toastT = 0;
    this.fpsAvg = 90;
    this.slow = 0;
    this.detail = 1;
    this.q = new Quaternion();
    this.v = new Vector3();
    this.v2 = new Vector3();
    this.m = new Matrix4();
    this.yAxis = new Vector3(0, 1, 0);
    this.xAxis = new Vector3(1, 0, 0);
    this.flatCam = 0;
    const r = (this.renderer = new WebGLRenderer({
      canvas: $('view'),
      antialias: true,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    }));
    r.outputColorSpace = LinearSRGBColorSpace; // nos shaders écrivent directement les couleurs de l'écran
    r.setClearColor(0x000000, 1);
    r.xr.enabled = true;
    r.xr.setReferenceSpaceType('local-floor');
    r.info.autoReset = true;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(70, 1, 0.05, 220);
    this.camera.position.set(0, 1.5, 0);
    this.scene.matrixWorldAutoUpdate = true;
    this.sky = new Sky();
    this.stage = new Stage(this.sky);
    this.blocks = new Blocks();
    this.sabers = new Sabers();
    this.particles = new Particles();
    this.sprites = new Sprites();
    this.crowd = new Crowd();
    this.audio = new AudioEngine(S);
    this.lib = new Library();
    this.game = new Game(this);
    this.lowV = 0;
    this.scene.add(this.sky, this.stage, this.crowd, this.blocks, this.sabers, this.particles, this.sprites);
  }

  async boot() {
    await Promise.all([500, 700, 800].map((w) => document.fonts.load(`${w} 40px ${FONT}`))).catch(() => {});
    this.text = new TextLayer();
    this.scene.add(this.text.mesh);
    this.panel = new Panel();
    this.scene.add(this.panel.mesh);
    this.menus = new Menus(this, this.panel);
    onChange((k) => this.applied(k, true));
    this.applyAll();
    this.resize();
    addEventListener('resize', () => this.resize());
    this.bindFlat();
    this.bindDom();
    this.renderer.setAnimationLoop((t, f) => this.loop(t, f));
    try {
      this.canVR = !!navigator.xr && (await navigator.xr.isSessionSupported('immersive-vr'));
    } catch {
      this.canVR = false;
    }
    navigator.xr?.addEventListener?.('devicechange', async () => {
      try {
        this.canVR = await navigator.xr.isSessionSupported('immersive-vr');
        this.home();
      } catch {
        /* pas de VR */
      }
    });
    this.warm = 3;
    this.home();
    await this.lib.open();
    this.home();
    (async () => {
      for (const k of SFX)
        this.lib
          .run({ cmd: 'sfx', name: k })
          .then((x) => this.audio.addSfx(k, x))
          .catch(() => {});
    })();
    await this.select(this.lib.songs[0], true);
    this.startDemo();
    window.pulsarReady = true;
    // Appli installée : toucher l'icône vaut un clic, on a le droit d'entrer en VR tout de suite.
    if (this.canVR && new URLSearchParams(location.search).has('app')) this.enterVR(true);
  }

  // ---------------------------------------------------------------- écran d'accueil (page web)
  home() {
    const mine = this.lib.songs.filter((s) => !s.builtin).length;
    $('vr').hidden = !this.canVR;
    $('flat').className = this.canVR ? 'btn ghost' : 'btn main';
    $('mine').textContent = mine
      ? `${mine} de tes morceaux sont déjà dans le jeu`
      : 'Mets tes MP3 dans le dossier Music du casque, le jeu en fait des niveaux';
    $('ver').textContent = `Version ${VERSION}`;
    $('novr').hidden = this.canVR;
    if (window.self !== window.top)
      $('novr').textContent = 'Version sans casque : glisse le doigt ou la souris sur les blocs pour les couper.';
    this.lib.needsPermission?.().then((n) => {
      $('relink').hidden = !n;
    });
  }
  bindDom() {
    $('vr').onclick = () => this.enterVR();
    $('flat').onclick = () => {
      this.audio.init();
      this.leaveHome();
      this.menus.open('songs');
      this.preview();
    };
    $('files').onclick = () => this.pick();
    $('relink').onclick = () => this.relink();
    $('back').onclick = () => {
      $('import').hidden = true;
      if (this.mode === 'home') $('home').hidden = false;
    };
    $('folder').onclick = () => this.pick();
    $('single').onclick = () => $('fmulti').click();
    $('govr').onclick = () => {
      $('import').hidden = true;
      if (this.canVR) this.enterVR();
      else {
        this.audio.init();
        this.leaveHome();
        this.menus.open('songs');
      }
    };
    const take = (e) => {
      const f = [...e.target.files].map((file) => ({ file }));
      e.target.value = '';
      if (f.length) this.import(() => this.lib.add(f, (...a) => this.step(...a)));
    };
    $('fdir').onchange = take;
    $('fmulti').onchange = take;
    addEventListener('dragover', (e) => e.preventDefault());
    addEventListener('drop', (e) => {
      e.preventDefault();
      const f = [...(e.dataTransfer?.files || [])].map((file) => ({ file }));
      if (f.length) this.import(() => this.lib.add(f, (...a) => this.step(...a)));
    });
  }
  leaveHome() {
    this.mode = 'flat';
    $('home').hidden = true;
    $('import').hidden = true;
    this.audio.quiet = false;
    if (this.game.silent) this.game.state = 'idle';
  }
  // Choisir un dossier : API moderne si elle existe, sinon sélecteur classique, sinon plusieurs fichiers.
  pick() {
    if (window.showDirectoryPicker && window.self === window.top) {
      this.import(() => this.lib.pickFolder((...a) => this.step(...a)));
      return;
    }
    // Sur un téléphone, dans une page intégrée, choisir un dossier marche mal : on prend plusieurs fichiers d'un coup.
    const phone = window.self !== window.top && matchMedia('(pointer:coarse)').matches;
    if ('webkitdirectory' in HTMLInputElement.prototype && !phone && !/iPhone|iPad/.test(navigator.userAgent)) $('fdir').click();
    else $('fmulti').click();
  }
  relink() {
    if (this.inVR) {
      this.renderer.xr.getSession()?.end();
      return;
    }
    this.import(() => this.lib.rescan((...a) => this.step(...a)));
  }
  step(i, n, name) {
    $('istate').textContent = n ? `${i} sur ${n}${name ? ` : ${name}` : ''}` : 'Aucun fichier audio dans ce dossier';
    $('ibar').style.width = n ? `${(100 * i) / n}%` : '0';
  }
  async import(job) {
    $('home').hidden = true;
    $('import').hidden = false;
    $('idone').hidden = true;
    $('ichoose').hidden = true;
    $('istate').textContent = 'Lecture du dossier…';
    $('ibar').style.width = '4%';
    try {
      const r = await job();
      if (!r) throw new Error('Accès refusé');
      const k = r.added.length;
      $('ibar').style.width = '100%';
      $('istate').textContent = k
        ? `${k} morceau${k > 1 ? 'x' : ''} prêt${k > 1 ? 's' : ''} à découper`
        : 'Aucun fichier audio trouvé (MP3, FLAC, OGG, WAV, M4A)';
      $('idone').hidden = !k;
      $('ichoose').hidden = !!k;
      $('govr').textContent = this.canVR ? 'Retourner en VR' : 'Voir mes morceaux';
      if (k) {
        this.menus.scroll.songs = 1e6;
        await this.select(r.added[0]);
      }
      this.menus.refresh();
      this.home();
    } catch (e) {
      $('ichoose').hidden = false;
      $('istate').textContent = e.name === 'AbortError' ? 'Aucun dossier choisi' : `Raté : ${e.message}`;
      $('ibar').style.width = '0';
    }
  }

  // ---------------------------------------------------------------- réglages → rendu
  get world() {
    return WORLDS[this.worldI ?? 0];
  }
  applyAll() {
    this.setWorld(S.world);
    for (const k of ['palette', 'style', 'len', 'glow', 'music', 'quality', 'glyph', 'fov']) this.applied(k);
  }
  setWorld(i) {
    const n = i >= 5 ? Math.floor(Math.random() * 5) : i;
    this.worldI = n;
    if (this.sky.world !== n) this.sky.load(n, this.skySize());
    this.colors();
    this.panel && (this.panel.dirty = true);
  }
  skySize() {
    const q = { bas: 768, moyen: 1024, haut: 2048, auto: 1536 }[S.quality];
    return matchMedia('(pointer:coarse)').matches && !this.inVR && !this.canVR ? Math.min(q, 1024) : q;
  }
  colors() {
    const p = PALETTES.find((q) => q.id === S.palette) || PALETTES[0],
      w = this.world,
      L = p.id === 'monde' ? w.L : p.id === 'perso' ? S.colL : p.L,
      R = p.id === 'monde' ? w.R : p.id === 'perso' ? S.colR : p.R;
    setCol(U.uColL, L);
    setCol(U.uColR, R);
    this.rgbL = hexToRgb(L);
    this.rgbR = hexToRgb(R);
    this.rgbA = hexToRgb(w.a);
    this.rgbB = hexToRgb(w.b);
    this.hexL = L;
    this.hexR = R;
  }
  // live : le joueur vient de toucher ce réglage (et pas juste le chargement de la page).
  applied(k, live) {
    const u = this.sabers.uni,
      big = S.mut.geantes ? 2 : 1;
    if (k === 'world') this.setWorld(S.world);
    if (k === 'palette' || k === 'colL' || k === 'colR') this.colors();
    if (['style', 'len', 'thick', 'glow', 'trail', 'trailLen', 'mut', 'len'].includes(k)) {
      u.uStyle.value = S.style;
      u.uLen.value = (S.len / 100) * big;
      u.uThick.value = (S.thick / 100) * (big > 1 ? 1.8 : 1);
      u.uGlow.value = S.glow / 100;
      u.uTrail.value = S.trail / 100;
      this.sabers.window = 0.085 * (S.trailLen / 100);
    }
    if (k === 'music' || k === 'sfx' || k === 'norm') this.audio.applyVolumes();
    if (k === 'glyph') this.blocks.look.uGlyph.value = S.glyph / 100;
    if (k === 'fov') this.renderer.xr.setFoveation(clamp(S.fov / 100, 0, 1));
    if (k === 'fps') this.setRate();
    if (['quality', 'crowd', 'gates', 'rocks', 'land', 'beams', 'particles', 'mut', 'still', 'mirror', 'ships'].includes(k))
      this.applyQuality();
    if (k === 'preview') {
      if (S.preview) this.preview();
      else if (this.previewing) {
        this.audio.fadeOut();
        this.previewing = false;
      }
    }
    if (live && (REGEN.has(k) || k === 'mut')) {
      this.levels = []; // l'ancien niveau ne correspond plus : il faudra le refaire
      clearTimeout(this.rg);
      this.rg = setTimeout(() => this.buildLevels(), 350);
    }
    this.menus?.refresh();
  }
  applyQuality() {
    const q = S.quality === 'auto' ? this.detail : { bas: 0.35, moyen: 0.7, haut: 1 }[S.quality],
      dark = !!S.mut.noir && this.game.state !== 'idle' && this.mode !== 'home';
    this.crowd.mesh.visible = S.crowd && q > 0.5 && !dark;
    this.crowd.beams.userData.off = !S.beams || q < 0.6 || dark;
    this.stage.gates.visible = S.gates && !dark;
    this.stage.rocks.visible = S.rocks && q > 0.5 && !dark;
    this.stage.columns.visible = S.land && !dark;
    this.stage.mirror.visible = S.land && !dark && q > 0.6 && S.mirror;
    this.blocks.noMirror = q < 0.6 || !S.mirror;
    this.blocks.rich = q > 0.4;
    this.stage.ships.visible = this.stage.jets.visible = q > 0.6 && S.ships && !dark;
    this.stage.lasers.userData.off = !S.beams || q < 0.5 || dark;
    this.stage.dust.visible = q > 0.3 && !dark && !S.still;
    this.particles.amount = (S.particles / 100) * (q < 0.5 ? 0.45 : q < 0.8 ? 0.75 : 1);
    this.sky.stars.visible = q > 0.3;
  }
  setRate() {
    const s = this.renderer.xr.getSession();
    if (!s?.supportedFrameRates) return;
    const want = +S.fps,
      ok = [...s.supportedFrameRates].sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
    s.updateTargetFrameRate?.(ok).catch(() => {});
    this.hz = ok;
  }
  flash(v) {
    if (!S.noFlash) U.uFlash.value = Math.max(U.uFlash.value, v * Math.min(1, S.lights / 100));
  }
  toast(s) {
    this.toastS = s;
    this.toastT = 4.2;
  }
  haptic(h, v, ms) {
    const g = this.hands[h]?.pad,
      a = g?.hapticActuators?.[0];
    if (a?.pulse && S.haptic > 0) a.pulse(clamp(v * (S.haptic / 100), 0, 1), ms);
  }
  onTab(tab) {
    this.showSabers = tab === 'sabers';
  }

  // ---------------------------------------------------------------- morceaux et niveaux
  async select(song, quiet) {
    if (!song) return;
    const t = ++this.token;
    this.sel = song;
    this.selA = null;
    this.selErr = null;
    this.selErrPerm = false;
    this.levels = [];
    if (this.previewing) {
      this.audio.fadeOut(0.25);
      this.previewing = false;
    }
    this.menus.refresh();
    const a = await this.lib.analysis(song);
    if (t !== this.token) return;
    if (a) {
      this.selA = a;
      this.menus.refresh();
      this.buildLevels();
    }
    if (quiet) return;
    this.queue = this.queue
      .catch(() => {})
      .then(async () => {
        // un seul décodage à la fois, sinon la mémoire du casque explose
        if (t !== this.token) return;
        await new Promise((r) => setTimeout(r, 260));
        if (t !== this.token) return;
        try {
          this.job = { song, f: 0, text: '' };
          const r = await this.lib.prepare(song, this.audio.ctx || new OfflineAudioContext(1, 1, 44100), (f, text) => {
            if (this.job?.song === song) {
              this.job.f = f;
              this.job.text = text;
              this.menus.refresh();
            }
          });
          this.job = null;
          if (t !== this.token) return;
          if (!this.selA) {
            this.selA = r.analysis;
            this.buildLevels();
          }
          this.menus.refresh();
          this.preview();
        } catch (e) {
          this.job = null;
          if (t === this.token) {
            this.selErr = e.message;
            this.selErrPerm = !!e.permission;
            this.menus.refresh();
          }
        }
      });
  }
  options(i) {
    return {
      difficulty: i,
      density: S.density / 100,
      focus: S.focus,
      seed: this.seeds[this.sel.id] || 1,
      mines: S.mines,
      walls: S.walls,
      ribbons: S.ribbons,
      oneSaber: !!S.mut.uneLame,
      mineRate: S.mut.champ ? 3 : 1,
    };
  }
  async buildLevels() {
    // d'abord la difficulté choisie, puis les autres pour afficher leurs étoiles
    const a = this.selA,
      id = (this.lt = {});
    if (!a) return;
    this.levels = [];
    for (const i of [S.difficulty, 0, 1, 2, 3, 4]) {
      if (this.levels[i]) continue;
      const l = await this.lib.level(a, this.options(i)).catch(() => null);
      if (this.lt !== id) return;
      this.levels[i] = l;
      this.menus.refresh();
    }
  }
  setDifficulty(i) {
    set('difficulty', i);
  }
  reroll() {
    this.seeds[this.sel.id] = (this.seeds[this.sel.id] || 1) + 1;
    this.buildLevels();
    this.toast('Nouvelle chorégraphie sur le même morceau');
  }
  removeSong(s) {
    this.lib.remove(s);
    this.select(this.lib.songs[0]);
  }
  daily() {
    const d = new Date(),
      k = d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate(),
      L = this.lib.songs,
      q = {},
      r = (n, s) => Math.floor(Math.abs(Math.sin(k * 12.9898 + s * 78.233) * 43758.5453) % n),
      pool = MUTATORS.filter((m) => !['increvable', 'ralenti', 'geantes', 'maxi'].includes(m.k));
    for (let i = 0; i < 3; i++) this.menus.addMut(q, pool[r(pool.length, i + 1)]);
    set('mut', q);
    this.menus.open('songs');
    this.select(L[r(L.length, 9)]);
    this.toast(
      `Défi du jour : ${Object.keys(q)
        .map((m) => MUTATORS.find((x) => x.k === m).n)
        .join(', ')}`,
    );
  }
  preview() {
    if (!S.preview || !this.audio.ctx || this.game.state !== 'idle' || !this.sel || (this.mode === 'home' && !this.inVR)) return;
    const c = this.lib.cache.get(this.sel.id);
    if (!c) {
      if (!this.job) this.select(this.sel);
      return;
    }
    this.audio.load(c.buffer, c.analysis.playGain * 0.55);
    this.audio.play(c.analysis.preview, 1, 0, 0.9);
    this.previewing = true;
    this.pvEnd = Math.min(c.analysis.duration - 1, c.analysis.preview + 24);
    this.pvA = c.analysis;
  }

  // ---------------------------------------------------------------- jouer
  async play(o) {
    this.audio.init();
    if (this.starting) return;
    this.starting = true;
    const song = this.sel;
    try {
      if (this.previewing) {
        this.audio.fadeOut(0.3);
        this.previewing = false;
      }
      this.menus.loading(song);
      if (!this.lib.cache.has(song.id)) this.job = { song, f: 0.02, text: '' };
      const r = await this.lib.prepare(song, this.audio.ctx, (f, text) => {
        this.job = { song, f, text };
        this.menus.refresh();
      });
      this.job = null;
      this.selA = r.analysis;
      const lv = this.levels[S.difficulty] || (await this.lib.level(r.analysis, this.options(S.difficulty)));
      if (!lv?.notes.length) throw new Error("Je n'ai rien trouvé à trancher dans ce morceau");
      this.levels[S.difficulty] = lv;
      this.buffer = r.buffer;
      if (S.world >= 5) this.setWorld(5);
      this.game.H = this.inVR ? (S.autoHeight ? clamp(this.head.y + 0.11, 0.95, 2.15) : S.height / 100) : 1.75;
      this.anyColor = !this.inVR && !o.bot;
      this.playOpt = o;
      this.game.setup(song, r.analysis, lv, o);
      this.applied('mut');
      this.menusOpen = false;
      this.panel.hide();
      this.game.begin(0.25);
      this.applyQuality();
      this.crowd.hype = 0.4;
      this.sky.ready || this.sky.bake(this.renderer, 99);
    } catch (e) {
      this.job = null;
      this.menus.open('songs');
      this.selErr = e.message;
      this.selErrPerm = !!e.permission;
      this.toast(e.message);
    }
    this.starting = false;
  }
  replay() {
    this.play({ ...this.playOpt, party: this.menus.party });
  }
  next() {
    const L = this.lib.songs,
      i = (L.indexOf(this.sel) + 1) % L.length;
    this.select(L[i], true).then(() => this.play({}));
  }
  pauseGame() {
    if (this.game.state === 'play' && !this.game.silent) {
      this.game.pause();
      this.menus.pause();
      this.audio.sfx('clic');
    }
  }
  resume() {
    this.panel.hide();
    this.game.resume();
  }
  toMenu() {
    this.audio.stop();
    this.audio.muffle(false);
    this.game.state = 'idle';
    this.game.pops.length = 0;
    this.applyQuality();
    this.colors();
    this.blocks.begin();
    this.menus.open('songs');
    this.preview();
  }
  onEnd(r) {
    if (!r) {
      this.startDemo();
      return;
    }
    if (!r.failed) {
      this.audio.sfx('fin', { gain: 0.7 });
      this.audio.sfx('foule', { gain: 0.5 });
      this.particles.confetti(r.rank === 'S' || r.record ? 220 : 90, [this.rgbL, this.rgbR, this.rgbA, [1, 0.85, 0.4]]);
    }
    setTimeout(
      () => {
        this.game.state = 'idle';
        this.applyQuality();
        this.menus.results(r);
      },
      r.failed ? 200 : 900,
    );
  }
  checkTrophies(r) {
    const st = P.stats,
      T = P.trophies,
      give = (k) => {
        if (!T[k]) {
          T[k] = Date.now();
          r.fresh.push(TROPHIES.find((t) => t.k === k));
        }
      };
    for (const t of TROPHIES) if (t.f && t.f(st) >= 1) give(t.k);
    if (r.failed || r.practice) return;
    if (r.full) give('sansfaute');
    if (r.diff === 4) give('cosmique');
    if (r.rank === 'S') give('divin');
    if (Object.keys(S.mut).length >= 5) give('masochiste');
    st.worlds = { ...(st.worlds || {}), [this.worldI]: 1 };
    if (Object.keys(st.worlds).length >= 5) give('touriste');
    if (!r.song.builtin) {
      st.own = { ...(st.own || {}), [r.song.id]: 1 };
      if (Object.keys(st.own).length >= 5) give('dj');
    }
  }
  async startDemo() {
    // derrière l'accueil, l'IA joue en silence
    if (this.mode !== 'home' || this.inVR) return;
    const b = this.lib.songs.filter((s) => s.builtin),
      song = b[(this.demoN = (this.demoN ?? -1) + 1) % b.length];
    const a = await this.lib.analysis(song);
    if (!a || this.mode !== 'home') return;
    const lv = await this.lib.level(a, { difficulty: 2, seed: 3, walls: 'off' }).catch(() => null);
    if (!lv || this.mode !== 'home' || this.inVR) return;
    this.game.H = 1.75;
    this.anyColor = false;
    const mut = S.mut;
    S.mut = {};
    this.game.setup(song, a, lv, { bot: true, from: a.preview });
    S.mut = mut;
    this.game.demo();
  }

  // ---------------------------------------------------------------- calibrage du son
  action(a) {
    if (a === 'measure') {
      set('height', Math.round((this.head.y + 0.11) * 100));
      set('autoHeight', false);
      this.toast(`Taille relevée : ${S.height} cm`);
    }
    if (a === 'calibrate') {
      this.audio.init();
      if (this.previewing) {
        this.audio.fadeOut(0.2);
        this.previewing = false;
      }
      const c = (this.cal = { t0: this.audio.ctx.currentTime + 0.9, step: 0.6, taps: [], value: null });
      for (let i = 0; i < 60; i++) this.audio.sfx('bip', { gain: 1, when: c.t0 + i * c.step });
      c.stop = this.audio.fx.gain.value;
      this.menus.calibrate(c);
    }
  }
  tap() {
    const c = this.cal;
    if (!c || c.value !== null) return;
    const t = this.audio.ctx.currentTime - c.t0,
      k = Math.round(t / c.step);
    if (k < 0) return;
    c.taps.push((t - k * c.step) * 1000);
    this.haptic(0, 0.4, 15);
    this.haptic(1, 0.4, 15);
    if (c.taps.length >= 12) {
      const s = c.taps.slice(2).sort((a, b) => a - b),
        auto = clamp(this.audio.ctx.outputLatency || this.audio.ctx.baseLatency || 0, 0, 0.3) * 1000;
      c.value = Math.round((s[s.length >> 1] - auto) / 5) * 5;
    }
    this.menus.refresh();
  }
  endCalibrate() {
    this.cal = null;
    const c = this.audio;
    c.fx.disconnect();
    c.fx = c.ctx.createGain();
    c.fx.connect(c.master);
    c.loops = null;
    c.startLoops();
    c.applyVolumes();
    this.menus.cat = 'audio';
    this.menus.open('set');
  }

  // ---------------------------------------------------------------- VR
  async enterVR(auto = false) {
    this.audio.init();
    if (this.entering || this.inVR) return;
    this.entering = true;
    try {
      const xr = this.renderer.xr;
      xr.setFramebufferScaleFactor(S.scale / 100);
      xr.setFoveation(S.fov / 100);
      const s = await navigator.xr.requestSession('immersive-vr', {
        requiredFeatures: ['local-floor'],
        optionalFeatures: ['layers', 'bounded-floor', 'hand-tracking'],
      });
      this.leaveHome();
      this.game.state = this.game.silent ? 'idle' : this.game.state;
      this.game.silent = false;
      this.inVR = true;
      this.wantCenter = 2;
      s.addEventListener('end', () => this.leftVR());
      s.addEventListener('selectstart', () => this.audio.ctx?.state === 'suspended' && this.audio.ctx.resume()); // le navigateur attend un geste pour ouvrir le son
      s.addEventListener('visibilitychange', () => {
        if (s.visibilityState !== 'visible' && S.pauseBlur) this.pauseGame();
      });
      await xr.setSession(s);
      this.setRate();
      const base = xr.getReferenceSpace(); // si tu recentres avec le bouton Meta, on repart de l'origine du casque
      base.addEventListener?.('reset', () => {
        xr.setReferenceSpace(base);
        this.sabers.state.forEach((q) => {
          q.fresh = true;
        });
      });
      this.warm = 3;
      this.panel.resize(1340, 880, true, 2.6, 2.3, 1.42, 1.2);
      this.setWorld(S.world);
      this.menus.open('songs');
      if (!this.previewing) this.preview();
    } catch (e) {
      this.inVR = false;
      this.mode = 'home';
      $('home').hidden = false;
      $('err').textContent = `La VR n'a pas voulu démarrer : ${e.message}`;
      $('err').hidden = auto; // lancement automatique refusé : le bouton « Entrer en VR » est là
    }
    this.entering = false;
  }
  leftVR() {
    this.inVR = false;
    this.audio.ahead = 0;
    this.hands = [null, null];
    this.btn = [{}, {}];
    if (this.game.state === 'play') this.game.pause();
    this.audio.stop();
    this.previewing = false;
    this.game.state = 'idle';
    this.mode = 'home';
    this.panel.hide();
    setTimeout(() => this.resize(), 60); // une fois que Three.js a rendu la main sur l'écran normal
    if (this.forFiles) {
      this.forFiles = false;
      $('import').hidden = false;
      $('ichoose').hidden = false;
      $('idone').hidden = true;
      $('istate').textContent = 'Choisis le dossier où sont tes chansons';
      $('ibar').style.width = '0';
    } else $('home').hidden = false;
    this.home();
    this.startDemo();
  }
  exitOrEnter() {
    if (this.inVR) this.renderer.xr.getSession()?.end();
    else if (this.canVR) this.enterVR();
    else {
      this.audio.fadeOut(0.3);
      this.previewing = false;
      this.panel.hide();
      this.mode = 'home';
      $('home').hidden = false;
      this.home();
      this.startDemo();
    }
  }
  addSongs() {
    if (this.inVR) this.menus.filesInVR();
    else this.pick();
  }
  leaveForFiles() {
    this.forFiles = true;
    this.renderer.xr.getSession()?.end();
  }
  recenter() {
    this.wantCenter = 1;
  }

  readXR(frame) {
    const xr = this.renderer.xr,
      s = xr.getSession(),
      ref = xr.getReferenceSpace();
    if (!s || !ref) return;
    // L'image calculée maintenant s'affichera dans ~2 frames : on avance la musique d'autant pour rester synchro.
    const pd = frame.predictedDisplayTime;
    this.audio.ahead = pd ? clamp((pd - performance.now()) / 1000, 0, 0.06) : 1.7 / (this.hz || 90);
    const vp = frame.getViewerPose(ref);
    if (vp) {
      const p = vp.transform.position;
      this.head.set(p.x, p.y, p.z);
      this.headQ = vp.transform.orientation;
    }
    if (this.wantCenter && vp && this.headQ) {
      // on tourne et on déplace l'origine du monde sous le joueur
      const o = this.headQ,
        yaw = Math.atan2(2 * (o.w * o.y + o.x * o.z), 1 - 2 * (o.y * o.y + o.x * o.x));
      xr.setReferenceSpace(
        ref.getOffsetReferenceSpace(
          new XRRigidTransform(
            { x: this.head.x, y: 0, z: this.head.z },
            { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
          ),
        ),
      );
      this.wantCenter--;
      this.sabers.state.forEach((q) => {
        q.fresh = true;
      });
      return;
    }
    const seen = [false, false];
    for (const bare of [false, true])
      for (const src of s.inputSources) {
        // les manettes d'abord ; les mains nues seulement s'il n'y en a pas
        const h = src.handedness === 'left' ? 0 : src.handedness === 'right' ? 1 : -1;
        if (h < 0 || !!src.hand !== bare || seen[h]) continue;
        const ray = frame.getPose(src.targetRaySpace, ref),
          grip = src.gripSpace ? frame.getPose(src.gripSpace, ref) : null;
        if (!ray) continue;
        const H = (this.hands[h] ||= { pos: new Vector3(), quat: new Quaternion(), ro: new Vector3(), rd: new Vector3() });
        seen[h] = true;
        H.pad = src.gamepad;
        const p = (grip || ray).transform.position,
          o = ray.transform.orientation;
        H.quat.set(o.x, o.y, o.z, o.w);
        if (S.angle) H.quat.multiply(this.q.setFromAxisAngle(this.xAxis, (S.angle * Math.PI) / 180));
        H.rd.set(0, 0, -1).applyQuaternion(H.quat);
        H.pos.set(p.x, p.y, p.z).addScaledVector(H.rd, S.grip / 100 - 0.02);
        H.ro.copy(H.pos);
        const g = src.gamepad,
          b = this.btn[h],
          on = (i) => !!g?.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.6),
          now = { trig: on(0), grip: on(1), a: on(4), b: on(5), stick: g?.axes[3] || 0 };
        b.down = now.trig && !b.trig;
        b.up = !now.trig && b.trig;
        b.menu = (now.b && !b.b) || (now.a && !b.a && this.game.state !== 'play');
        b.menuB = now.b && !b.b;
        Object.assign(b, now);
      }
    for (let h = 0; h < 2; h++)
      if (!seen[h]) {
        this.hands[h] = null;
        this.btn[h] = {};
      }
  }
  xrInput(dt) {
    const p = this.panel,
      playing = this.game.state === 'play' || this.game.state === 'count' || this.game.state === 'fail';
    if (playing) {
      if (this.btn.some((b) => b.menuB)) this.pauseGame();
      if (this.btn[0].grip && this.btn[1].grip) this.game.goNova();
      p.uni.uCur.value.set(-1, -1, -1, -1);
      return;
    }
    const hits = this.hands.map((h) => (h ? p.hit(h.ro, h.rd) : null));
    p.uni.uCur.value.set(hits[0]?.x ?? -1, hits[0]?.y ?? -1, hits[1]?.x ?? -1, hits[1]?.y ?? -1);
    for (let h = 0; h < 2; h++)
      if (this.btn[h].down) {
        this.lead = h;
        if (this.cal) this.tap();
      }
    if (hits[this.lead ?? 1] === null && hits[1 - (this.lead ?? 1)]) this.lead = 1 - (this.lead ?? 1);
    const L = this.lead ?? 1,
      hit = hits[L],
      b = this.btn[L];
    const lh = this.hands[L];
    if (p.target && hit && lh)
      for (let i = 1; i <= 9; i++) {
        const k = 0.2 + (hit.t - 0.25) * (i / 10);
        this.sprites.frame(
          2,
          lh.ro.x + lh.rd.x * k,
          lh.ro.y + lh.rd.y * k,
          lh.ro.z + lh.rd.z * k,
          0.012,
          L ? this.rgbR : this.rgbL,
          0.9,
        );
      }
    if (p.target) {
      if (p.point(hit)) {
        this.audio.sfx('survol', { gain: 0.35 });
        this.haptic(L, 0.18, 12);
      }
      if (b.down && hit && p.press(hit)) {
        this.audio.sfx('clic', { gain: 0.5 });
        this.haptic(L, 0.5, 22);
      } else if (b.trig && hit) {
        if (p.drag || p.scroller) p.move(hit);
      }
      if (b.up) p.release(hit);
      const st = this.btn.reduce((m, q) => (Math.abs(q.stick || 0) > Math.abs(m) ? q.stick : m), 0);
      if (Math.abs(st) > 0.25) p.scroll(st * dt * 1500);
    }
    if (this.game.state === 'pause' && this.btn.some((q) => q.menuB)) this.resume();
  }

  // ---------------------------------------------------------------- souris et doigts
  bindFlat() {
    const c = this.renderer.domElement,
      ray = (e) => {
        const r = c.getBoundingClientRect();
        this.v
          .set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, 0.5)
          .unproject(this.camera);
        this.v.sub(this.camera.position).normalize();
        return { o: this.camera.position, d: this.v };
      };
    const hit = (e) => {
        const q = ray(e);
        return this.panel.hit(q.o, q.d);
      },
      plane = (e) => {
        const { o, d } = ray(e),
          t = (HIT_Z - o.z) / d.z;
        return { x: o.x + d.x * t, y: o.y + d.y * t };
      };
    c.addEventListener('pointerdown', (e) => {
      if (this.inVR) return;
      c.setPointerCapture?.(e.pointerId);
      this.audio.init();
      if (this.cal) this.tap();
      if (this.panel.target) {
        const p = hit(e);
        this.panel.point(p);
        if (p && this.panel.press(p)) this.audio.sfx('clic', { gain: 0.4 });
      } else {
        this.pointers.set(e.pointerId, { ...plane(e), id: e.pointerId, down: true });
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (this.inVR) return;
      if (this.panel.target) {
        const p = hit(e);
        if (this.panel.drag || this.panel.pending || this.panel.scrollFrom) {
          if (p) this.panel.move(p);
        } else if (e.pointerType === 'mouse') {
          this.panel.point(p);
          c.style.cursor = this.panel.hover ? 'pointer' : 'default';
        }
      } else {
        c.style.cursor = 'crosshair';
        const q = this.pointers.get(e.pointerId);
        if (q || e.pointerType === 'mouse') this.pointers.set(e.pointerId, { ...plane(e), id: e.pointerId, down: e.buttons > 0 });
      }
    });
    const up = (e) => {
      if (this.inVR) return;
      if (this.panel.target) this.panel.release(hit(e));
      if (e.pointerType !== 'mouse') this.pointers.delete(e.pointerId);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.panel.scroll(e.deltaY);
      },
      { passive: false },
    );
    $('pause').onclick = () => this.pauseGame();
    addEventListener('keydown', (e) => {
      if (this.inVR || this.mode === 'home') return;
      if (e.key === 'Escape' || e.key === 'p') {
        if (this.game.state === 'play') this.pauseGame();
        else if (this.game.state === 'pause') this.resume();
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (this.game.state === 'play') this.game.goNova();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.inVR) {
        this.pauseGame();
        if (this.previewing) {
          this.audio.stop();
          this.previewing = false;
        }
      }
    });
  }
  flatHands() {
    // sans casque, le doigt ou la souris tient la lame ; sa couleur suit le prochain bloc
    const L = [...this.pointers.values()],
      g = this.game,
      out = [null, null];
    if (!L.length) return out;
    const mk = (p, h) => {
      const s = h ? 1 : -1;
      this.v.set(p.x * 0.45 + s * 0.16, g.H * 0.55, 0.12);
      const pos = this.v.clone();
      this.m.lookAt(pos, this.v2.set(p.x, p.y, HIT_Z), this.yAxis);
      return { pos, quat: new Quaternion().setFromRotationMatrix(this.m) };
    };
    if (L.length > 1) {
      const [a, b] = L[0].x < L[1].x ? L : [L[1], L[0]];
      out[0] = mk(a, 0);
      out[1] = mk(b, 1);
      return out;
    }
    const n = g.notes?.slice(g.i0, g.i0 + 24).find((q) => q.st === 0);
    if (n && n.t - g.time < 0.55) this.fh = n.hand;
    const h = this.fh ?? 1;
    out[h] = mk(L[0], h);
    return out;
  }
  resize() {
    if (this.renderer.xr.isPresenting) return;
    const w = innerWidth,
      h = innerHeight,
      a = w / h;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    const c = this.camera;
    c.aspect = a;
    c.fov = a < 0.8 ? 84 : a < 1.2 ? 74 : 62;
    c.updateProjectionMatrix();
    const d = 1.6,
      vis = 2 * d * Math.tan((c.fov * Math.PI) / 360),
      H = a < 1 ? Math.round(clamp(900 / a, 1300, 1960)) : Math.round(clamp(h * 1.25, 860, 1100)),
      W = Math.round(H * a) > 1900 ? 1900 : Math.round(H * a),
      k = W / H;
    this.panel.resize(W, H, false, Math.min(vis * a, vis * k) * 0.985, d, 1.5);
    this.panel.dirty = true;
  }

  // ---------------------------------------------------------------- la boucle
  loop(ts, frame) {
    const now = performance.now(),
      raw = (now - (this.last || now)) / 1000,
      dt = clamp(raw, 0, 0.05);
    this.last = now;
    this.frame(now, dt, frame, raw);
  }
  frame(now, dt, frame, raw = dt) {
    this.clock += dt;
    U.uTime.value += dt;
    const g = this.game,
      r = this.renderer;
    if (this.inVR && frame) this.readXR(frame);
    if (this.sky.queue.length) this.sky.bake(r, this.inVR ? 2 : 6);
    this.sky.update(dt);

    // --- les lames
    const playing = g.state !== 'idle',
      hands = this.inVR ? this.hands : g.bot ? null : this.flatHands(),
      one = playing && g.mut?.uneLame,
      only = S.lefty !== !!g.mut?.miroir ? 0 : 1;
    for (let h = 0; h < 2; h++) {
      const s = this.sabers.state[h];
      let pose = g.bot && playing ? g.bot.pose(h, g.time, g.H) : hands?.[h];
      if (one && h !== only && (g.bot || this.inVR)) pose = null;
      const menu = !playing || g.state === 'pause',
        want = !pose ? 0 : this.inVR && menu && !this.showSabers ? 0.16 : !this.inVR && menu ? 0 : 1;
      s.on = want === 0 ? 0 : lerp(s.on < 0.02 ? 0.02 : s.on, want, Math.min(1, dt * 12));
      if (!pose) {
        s.fresh = true;
        s.speed = 0;
        continue;
      }
      this.sabers.set(h, pose.pos, pose.quat, dt, this.clock);
    }
    g.head.copy(this.inVR ? this.head : this.camera.position);
    if (this.inVR) this.xrInput(dt);
    this.text.begin();
    g.update(dt, now);
    this.sabers.update(this.clock, dt);
    this.mood(dt, now);
    this.particles.update();
    if (!playing) {
      this.blocks.begin();
      if (this.warm > 0) this.warmUp();
      this.blocks.end(dt);
      this.sprites.update(dt);
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      const y = this.panel.target ? this.panel.y - this.panel.h / 2 + (this.inVR ? -0.09 : 0.07) : 1.1,
        z = this.panel.target ? -this.panel.R + 0.05 : -2.2,
        k = this.inVR ? 0.062 : Math.min(0.05, (this.panel.width * 0.9) / this.text.width(this.toastS, 1));
      this.text.mesh.material.depthTest = false;
      this.text.mesh.renderOrder = 210;
      this.text.text(this.toastS, 0, y, z, k, [1, 0.86, 0.5], Math.min(1, this.toastT * 2), 0.5);
    } else {
      this.text.mesh.renderOrder = 140;
      this.text.mesh.material.depthTest = true;
    }
    if (S.stats) {
      this.fpsAvg = lerp(this.fpsAvg, 1 / Math.max(0.001, raw), 0.04);
      this.text.text(`${Math.round(this.fpsAvg)} images/s`, 0, 0.2, -2.4, 0.07, [0.7, 0.9, 0.7], 0.9, 0.5);
    }
    const pb = !this.inVR && this.mode === 'flat' && g.state === 'play';
    if (pb !== this.pbOn) {
      this.pbOn = pb;
      $('pause').hidden = !pb;
    }
    this.text.end();
    if (!this.inVR) this.flatCamera(dt);
    this.panel.update(dt);
    this.watch(raw);
    U.uVpH.value = this.inVR
      ? r.xr.getBaseLayer?.()?.textureHeight || r.xr.getBaseLayer?.()?.framebufferHeight || 1800
      : r.domElement.height;
    r.render(this.scene, this.camera);
  }

  // Préchauffage : on dessine une fois chaque type d'objet derrière le joueur. La carte graphique compile ses shaders
  // maintenant, pendant le menu, au lieu de figer l'image au premier mur ou au premier ruban.
  warmUp() {
    this.warm--;
    const B = this.blocks,
      z = 30;
    B.note(0, 1, z, 0, 0, 0, 0.5, 0.4, 0, 0, 0, 0);
    B.mine(0, 1, z, 0);
    B.wall(0, 1, z, 1, 1, 1, 1);
    B.ribbon(0, 1, 0, 1, -4, -3.9, 0, 0, 0);
    if (!B.pieces.length) B.slice(this.v.set(0, 1, z), 0, this.v2.set(1, 0, 0), 0, [1, 1, 1], new Vector3());
    this.sprites.frame(0, 0, 1, z, 0.1, [1, 1, 1], 0.5);
    this.crowd.beams.visible = true;
  }

  // Le décor respire avec la musique : tout vient de l'analyse, rien n'est deviné en direct.
  mood(dt, now) {
    const g = this.game,
      live = g.state !== 'idle',
      a = live ? g.a : this.previewing ? this.pvA : null;
    let t = g.time;
    if (!live && this.previewing) {
      this.audio.tick(now);
      t = this.audio.heard();
      if (t > this.pvEnd) {
        this.audio.fadeOut(1.2);
        this.previewing = false;
        setTimeout(() => {
          if (this.game.state === 'idle' && this.panel.target && !this.cal) this.preview();
        }, 1800);
      }
    }
    this.sprites.calm = S.noFlash;
    const L = (S.lights / 100) * (S.noFlash ? 0.55 : 1),
      e = a?.env,
      i = e ? Math.round(t * e.fps) : -1,
      ok = e && i >= 0 && i < e.low.length,
      hold = g.state === 'pause' || g.state === 'count',
      soft = S.noFlash ? 0.12 : 0.6,
      to = (u, v) => {
        u.value += (v * L - u.value) * (v * L > u.value ? soft : soft * 0.5);
      };
    const idle = 0.28 + 0.14 * Math.sin(this.clock * 0.9);
    to(U.uLow, ok && !hold ? e.low[i] / 255 : idle);
    to(U.uMid, ok && !hold ? e.mid[i] / 255 : idle);
    to(U.uHigh, ok && !hold ? e.high[i] / 255 : idle * 0.6);
    to(U.uAll, ok && !hold ? e.all[i] / 255 : idle);
    if (a && live) {
      let k = false;
      while (g.k0 < a.kicks.length && a.kicks[g.k0] <= t) {
        k = t - a.kicks[g.k0] < 0.1;
        g.k0++;
      }
      if (k) U.uKick.value = L;
      let b = 0;
      while (b < a.barT.length - 2 && a.barT[b + 1] <= t) b++;
      U.uEnergy.value = lerp(U.uEnergy.value, a.barEnergy[b] ?? 0.4, Math.min(1, dt * 2));
      U.uBeat.value = g.beatPos(t);
      this.stage.uni.uBeatV.value = (g.V * 60) / a.bpm / g.rate;
    } else {
      U.uEnergy.value = lerp(U.uEnergy.value, 0.35, dt);
      U.uBeat.value = a ? ((t - a.beats[0]) * a.bpm) / 60 : this.clock * 1.2;
      this.stage.uni.uBeatV.value = 5;
      if (a && Math.floor(U.uBeat.value) !== this.pb) {
        this.pb = Math.floor(U.uBeat.value);
        U.uKick.value = 0.6 * L;
      }
    }
    U.uKick.value *= Math.exp(-dt * (S.noFlash ? 4 : 8));
    U.uFlash.value *= Math.exp(-dt * 3.4);
    const bd = live && g.build && t < g.build.t + g.build.d ? smooth(0, 1, (t - g.build.t) / g.build.d) : 0;
    U.uDim.value = lerp(U.uDim.value, bd * 0.85 * Math.min(1, L), Math.min(1, dt * (bd ? 4 : 14)));
    const fv = live && g.nova > 0 ? smooth(0, 0.6, g.nova) : 0;
    U.uFever.value = lerp(U.uFever.value, fv, Math.min(1, dt * 6));
    const noir = live && g.mut?.noir,
      sky = this.sky.uni.uBright;
    sky.value = lerp(sky.value, noir ? 0.02 : (S.sky / 100) * (this.panel.target && !live ? 0.8 : 1), Math.min(1, dt * 4));
    this.sky.stars.visible = !noir && this.detail > 0.3;
    if (live && g.mut?.disco) {
      const h = (this.clock * 0.07) % 1;
      U.uColL.value.setHSL(h, 1, 0.56);
      U.uColR.value.setHSL((h + 0.45) % 1, 1, 0.56);
      this.rgbL = U.uColL.value.toArray();
      this.rgbR = U.uColR.value.toArray();
    }
    const st = this.stage,
      u = st.uni;
    st.follow(e, live ? t : this.previewing ? t : this.clock * 0.25, hold ? 0 : dt, U.uEnergy.value, S.still);
    if (!e) this.idleLand();
    u.uLife.value = lerp(u.uLife.value, live ? g.life : 1, Math.min(1, dt * 6));
    u.uGauge.value = live ? g.gauge : 0;
    u.uTrack.value = lerp(u.uTrack.value, noir ? 0.25 : 1, Math.min(1, dt * 4));
    st.gateUni.uProg.value = live ? clamp(t / g.a.duration, 0, 1) : 0;
    const hype = live ? clamp(0.32 + g.combo / 90 + 0.35 * U.uEnergy.value + (g.nova > 0 ? 0.5 : 0), 0, 1.15) : 0.42;
    this.crowd.update(dt, hype, live ? U.uEnergy.value : 0);
    if (this.crowd.beams.userData.off) this.crowd.beams.visible = false;
    const la = st.laserUni.uAmt,
      want = live && !hold ? clamp((U.uEnergy.value - 0.35) * 1.9, 0, 1) * L * (1 - U.uDim.value) + U.uFever.value * 0.6 : 0;
    la.value = lerp(la.value, want * (S.noFlash ? 0.4 : 1), Math.min(1, dt * 3));
    st.lasers.visible = !st.lasers.userData.off && (la.value > 0.01 || this.warm > 0);
  }
  idleLand() {
    const w = this.stage.wave;
    for (let i = 0; i < w.length; i += 4) {
      const x = (this.stage.k0 + i / 4) * 0.35;
      w[i] = 70 + 60 * Math.sin(x);
      w[i + 1] = 80 + 60 * Math.sin(x * 0.7 + 1);
      w[i + 2] = 60 + 50 * Math.sin(x * 1.3 + 2);
    }
    this.stage.waveTex.needsUpdate = true;
  }
  flatCamera(dt) {
    const c = this.camera,
      play = this.game.state !== 'idle',
      menu = this.panel.target && !this.game.silent;
    this.flatCam = lerp(this.flatCam, (play && !menu) || this.mode === 'home' ? 1 : 0, Math.min(1, dt * 5));
    const k = this.flatCam,
      tall = c.aspect < 0.8,
      home = this.mode === 'home';
    c.position.set(
      home ? 0.25 * Math.sin(this.clock * 0.21) : 0,
      lerp(1.5, tall ? 1.95 : 1.72, k),
      lerp(0, tall ? 1.5 : 0.85, k),
    );
    c.rotation.set(lerp(0, tall ? -0.16 : -0.09, k), home ? 0.05 * Math.sin(this.clock * 0.21) : 0, 0);
  }
  watch(raw) {
    // qualité automatique : si le casque rate des images trop longtemps, on allège le décor
    if (S.quality !== 'auto' || !this.inVR || this.game.state !== 'play' || raw > 0.2) return;
    const goal = 1 / (this.hz || 90);
    this.slow = lerp(this.slow, raw > goal * 1.45 ? 1 : 0, 0.01);
    if (this.slow > 0.16 && this.detail > 0.3) {
      this.detail = this.detail > 0.8 ? 0.7 : this.detail > 0.55 ? 0.45 : 0.3;
      this.slow = 0;
      this.applyQuality();
      this.renderer.xr.setFoveation(1);
    }
  }
}

const app = (window.pulsar = new App());
app.boot().catch((e) => {
  console.error(e);
  $('err').textContent = `Démarrage impossible : ${e.message}`;
  $('err').hidden = false;
});
if ('serviceWorker' in navigator && location.protocol === 'https:' && window.self === window.top)
  navigator.serviceWorker.register('sw.js').catch(() => {});
