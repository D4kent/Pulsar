// settings.js — Tous les réglages, décrits par un "schéma" : le menu se construit tout seul à partir de cette liste.
// Pour ajouter un réglage : une ligne ici, et on lit S.nom dans le code. C'est tout.
//
// t: 'num' (curseur), 'bool' (interrupteur), 'pick' (choix)   d: valeur par défaut   u: unité

export const VERSION = '1.1.0';

export const SCHEMA = {
  jeu: {
    name: 'Jeu',
    icon: 'saber',
    items: [
      {
        k: 'speed',
        n: 'Vitesse des blocs',
        t: 'num',
        min: 60,
        max: 180,
        st: 5,
        d: 100,
        u: ' %',
        s: 'Plus vite = plus nerveux, la musique ne change pas',
      },
      {
        k: 'reach',
        n: 'Temps de réaction',
        t: 'num',
        min: 70,
        max: 160,
        st: 5,
        d: 100,
        u: ' %',
        s: 'Les blocs apparaissent plus tôt ou plus tard',
      },
      {
        k: 'density',
        n: 'Quantité de blocs',
        t: 'num',
        min: 50,
        max: 160,
        st: 10,
        d: 100,
        u: ' %',
        s: 'Densité du niveau généré',
        regen: 1,
      },
      {
        k: 'focus',
        n: 'Les blocs suivent',
        t: 'pick',
        o: [
          ['tout', 'Tout'],
          ['batterie', 'Batterie'],
          ['melodie', 'Mélodie'],
          ['basse', 'Basse'],
        ],
        d: 'tout',
        s: "Ce que l'algorithme écoute en priorité (Mélodie : voix comprise)",
        regen: 1,
      },
      {
        k: 'walls',
        n: 'Murs',
        t: 'pick',
        o: [
          ['off', 'Aucun'],
          ['normal', 'Normal'],
          ['cardio', 'Cardio'],
        ],
        d: 'normal',
        s: 'Cardio : des squats toutes les deux mesures',
        regen: 1,
      },
      { k: 'mines', n: 'Mines', t: 'bool', d: true, s: 'Les boules à pics à ne surtout pas toucher', regen: 1 },
      {
        k: 'ribbons',
        n: 'Rubans de plasma',
        t: 'bool',
        d: true,
        s: 'Garde la lame dans la traînée sur les notes tenues',
        regen: 1,
      },
      {
        k: 'tolerance',
        n: 'Précision de la direction',
        t: 'pick',
        o: [
          ['large', 'Tranquille'],
          ['normal', 'Normale'],
          ['strict', 'Chirurgicale'],
        ],
        d: 'normal',
        s: 'Angle accepté autour de la flèche',
      },
      {
        k: 'hitbox',
        n: 'Zone de coupe',
        t: 'num',
        min: 70,
        max: 150,
        st: 5,
        d: 100,
        u: ' %',
        s: 'Taille de la zone qui compte autour du bloc',
      },
      {
        k: 'minSpeed',
        n: 'Force minimum',
        t: 'num',
        min: 0,
        max: 200,
        st: 10,
        d: 100,
        u: ' %',
        s: 'À 0 %, un simple effleurement tranche',
      },
      {
        k: 'damage',
        n: 'Punition des ratés',
        t: 'pick',
        o: [
          ['doux', 'Douce'],
          ['normal', 'Normale'],
          ['dur', 'Hardcore'],
        ],
        d: 'normal',
        s: 'Énergie perdue à chaque erreur',
      },
      {
        k: 'autoNova',
        n: 'Supernova automatique',
        t: 'bool',
        d: false,
        s: 'Sinon : serre les deux poignées quand la jauge est pleine',
      },
      { k: 'lefty', n: 'Gaucher', t: 'bool', d: false, s: 'Inverse tout le niveau, et la main du mode Une lame' },
    ],
  },
  audio: {
    name: 'Son',
    icon: 'sound',
    items: [
      { k: 'music', n: 'Volume musique', t: 'num', min: 0, max: 150, st: 5, d: 100, u: ' %' },
      { k: 'sfx', n: 'Volume des effets', t: 'num', min: 0, max: 150, st: 5, d: 80, u: ' %' },
      {
        k: 'latency',
        n: 'Décalage audio',
        t: 'num',
        min: -200,
        max: 300,
        st: 5,
        d: 0,
        u: ' ms',
        s: 'Augmente si le son arrive en retard (casque Bluetooth)',
        act: 'calibrate',
      },
      {
        k: 'onBeat',
        n: 'Coupes calées sur le tempo',
        t: 'bool',
        d: true,
        s: 'Le son du coup tombe pile sur la musique, même si tu tapes en avance',
      },
      { k: 'muffle', n: 'Musique étouffée quand tu rates', t: 'bool', d: true },
      { k: 'whoosh', n: 'Souffle des lames', t: 'num', min: 0, max: 150, st: 10, d: 60, u: ' %' },
      { k: 'preview', n: 'Extrait dans le menu', t: 'bool', d: true },
      { k: 'norm', n: 'Même volume pour tous les morceaux', t: 'bool', d: true },
    ],
  },
  image: {
    name: 'Image',
    icon: 'eye',
    items: [
      {
        k: 'quality',
        n: 'Qualité',
        t: 'pick',
        o: [
          ['auto', 'Auto'],
          ['bas', 'Légère'],
          ['moyen', 'Équilibrée'],
          ['haut', 'Max'],
        ],
        d: 'auto',
        s: 'Auto : baisse les détails si le casque rame',
      },
      {
        k: 'fps',
        n: 'Fréquence du casque',
        t: 'pick',
        o: [
          ['72', '72 Hz'],
          ['80', '80 Hz'],
          ['90', '90 Hz'],
          ['120', '120 Hz'],
        ],
        d: '90',
        s: 'Le 120 Hz du Quest 2 doit être activé dans ses paramètres',
      },
      {
        k: 'scale',
        n: 'Netteté',
        t: 'num',
        min: 70,
        max: 150,
        st: 5,
        d: 120,
        u: ' %',
        s: 'Résolution du rendu. Prise en compte à la prochaine entrée en VR',
      },
      {
        k: 'fov',
        n: 'Allègement des bords',
        t: 'num',
        min: 0,
        max: 100,
        st: 10,
        d: 60,
        u: ' %',
        s: 'Rendu fovéal : moins de détails en périphérie, plus de fluidité',
      },
      { k: 'sky', n: 'Luminosité du ciel', t: 'num', min: 15, max: 130, st: 5, d: 80, u: ' %' },
      {
        k: 'lights',
        n: 'Intensité des lumières',
        t: 'num',
        min: 0,
        max: 130,
        st: 10,
        d: 100,
        u: ' %',
        s: 'Réaction du décor à la musique',
      },
      { k: 'particles', n: 'Étincelles', t: 'num', min: 0, max: 200, st: 10, d: 100, u: ' %' },
      { k: 'debris', n: 'Morceaux de blocs', t: 'bool', d: true },
      { k: 'crowd', n: "Public d'aliens", t: 'bool', d: true },
      { k: 'land', n: 'Paysage sonore', t: 'bool', d: true, s: "Les colonnes en forme d'onde au bord de la piste" },
      { k: 'gates', n: 'Portiques', t: 'bool', d: true },
      { k: 'rocks', n: 'Astéroïdes', t: 'bool', d: true },
      { k: 'beams', n: 'Lasers et projecteurs', t: 'bool', d: true },
      { k: 'mirror', n: 'Reflets sur la piste', t: 'bool', d: true },
      { k: 'ships', n: 'Flotte de vaisseaux', t: 'bool', d: true },
    ],
  },
  confort: {
    name: 'Confort',
    icon: 'body',
    items: [
      {
        k: 'height',
        n: 'Ta taille',
        t: 'num',
        min: 100,
        max: 210,
        st: 1,
        d: 175,
        u: ' cm',
        s: 'Règle la hauteur des blocs',
        act: 'measure',
      },
      { k: 'autoHeight', n: 'Mesurer au lancement', t: 'bool', d: true, s: 'Le casque relève ta taille à chaque partie' },
      {
        k: 'noFlash',
        n: 'Sans flashs',
        t: 'bool',
        d: false,
        s: 'Coupe les éclairs et adoucit les pulsations (photosensibilité)',
      },
      { k: 'still', n: 'Décor immobile', t: 'bool', d: false, s: 'Si le paysage qui défile te donne le mal de mer' },
      { k: 'haptic', n: 'Vibrations', t: 'num', min: 0, max: 100, st: 10, d: 100, u: ' %' },
      {
        k: 'spread',
        n: 'Écartement des blocs',
        t: 'num',
        min: 80,
        max: 120,
        st: 5,
        d: 100,
        u: ' %',
        s: 'Resserre pour les petits bras, écarte pour les grands',
      },
      {
        k: 'offsetZ',
        n: 'Distance des blocs',
        t: 'num',
        min: -30,
        max: 30,
        st: 5,
        d: 0,
        u: ' cm',
        s: 'Où les blocs arrivent par rapport à toi',
      },
      { k: 'pauseBlur', n: 'Pause automatique', t: 'bool', d: true, s: 'Quand tu ouvres le menu du casque' },
    ],
  },
  ecran: {
    name: 'Affichage',
    icon: 'dot',
    items: [
      {
        k: 'hud',
        n: 'Score pendant le jeu',
        t: 'pick',
        o: [
          ['full', 'Complet'],
          ['mini', 'Discret'],
          ['off', 'Caché'],
        ],
        d: 'full',
      },
      {
        k: 'popup',
        n: 'À chaque coupe',
        t: 'pick',
        o: [
          ['points', 'Points'],
          ['mots', 'Mots'],
          ['off', 'Rien'],
        ],
        d: 'points',
      },
      {
        k: 'voice',
        n: 'Commentateur',
        t: 'pick',
        o: [
          ['off', 'Muet'],
          ['sage', 'Poli'],
          ['cru', 'Vulgaire'],
        ],
        d: 'sage',
        s: "Les messages qui t'encouragent, ou qui t'allument",
      },
      { k: 'glyph', n: 'Éclat des flèches', t: 'num', min: 30, max: 130, st: 10, d: 100, u: ' %' },
      { k: 'stats', n: 'Images par seconde', t: 'bool', d: false, s: 'Pour vérifier que ça tourne bien' },
    ],
  },
};

// Réglages de l'onglet Sabres.
export const SABER_DEFAULTS = {
  palette: 'monde',
  colL: 0xff6a1f,
  colR: 0x22c9ff,
  style: 0,
  len: 100,
  thick: 100,
  glow: 100,
  trail: 100,
  trailLen: 100,
  angle: 0,
  grip: 0,
  hit: 'claque',
};

export const PALETTES = [
  { id: 'monde', name: 'Celles du monde' },
  { id: 'braise', name: 'Braise et plasma', L: 0xff6a1f, R: 0x22c9ff },
  { id: 'neon', name: 'Néon', L: 0xff2f92, R: 0x2dffb3 },
  { id: 'citron', name: 'Citron et raisin', L: 0xffd21f, R: 0x9a5cff },
  { id: 'jungle', name: 'Jungle', L: 0x7dff3a, R: 0xff8a2b },
  { id: 'glace', name: 'Glace et sang', L: 0xff3344, R: 0xbfeaff },
  { id: 'bonbon', name: 'Bonbon', L: 0xff8ad4, R: 0x7ad0ff },
  { id: 'dalton', name: 'Daltonien', L: 0xffb000, R: 0x3f7dff },
  { id: 'perso', name: 'Les miennes' },
];
export const HIT_SOUNDS = [
  ['claque', 'Claque'],
  ['laser', 'Laser'],
  ['cristal', 'Cristal'],
  ['batterie', 'Clap'],
  ['bulle', 'Bulle'],
  ['epee', 'Épée'],
  ['muet', 'Muet'],
];

// Mutateurs : ils changent les règles d'une partie. m = coefficient appliqué au score.
export const MUTATORS = [
  { k: 'sansFleches', n: 'Sans flèches', s: 'Coupe dans le sens que tu veux', i: 'dot', m: 0.7 },
  { k: 'increvable', n: 'Increvable', s: 'Impossible de perdre', i: 'heart', m: 0.6 },
  { k: 'uneLame', n: 'Une seule lame', s: "Tout d'une main", i: 'one', m: 1 },
  { k: 'fantome', n: 'Blocs fantômes', s: "Ils s'effacent en approchant", i: 'ghost', m: 1.12 },
  { k: 'turbo', n: 'Turbo', s: 'Musique et blocs à 120 %', i: 'fast', m: 1.2, x: ['ralenti'] },
  { k: 'ralenti', n: 'Au ralenti', s: 'Tout à 80 %, façon vinyle', i: 'left', m: 0.6, x: ['turbo'] },
  { k: 'mini', n: 'Mini-blocs', s: 'Vise bien', i: 'small', m: 1.12, x: ['maxi'] },
  { k: 'maxi', n: 'Maxi-blocs', s: 'Durs à louper', i: 'big', m: 0.75, x: ['mini'] },
  { k: 'fragile', n: 'Mort subite', s: 'Un seul raté et c’est fini', i: 'skull', m: 1.2, x: ['increvable'] },
  { k: 'miroir', n: 'Miroir', s: 'La gauche passe à droite', i: 'mirror', m: 1 },
  { k: 'geantes', n: 'Lames géantes', s: 'Deux mètres chacune', i: 'hammer', m: 0.6 },
  { k: 'disco', n: 'Disco', s: 'Les couleurs tournent sans arrêt', i: 'disco', m: 1.02 },
  { k: 'noir', n: 'Dans le noir', s: 'Plus de décor, juste les blocs', i: 'eye', m: 1.05 },
  { k: 'tornade', n: 'Tornade', s: 'Les blocs arrivent en vrille', i: 'refresh', m: 1.12 },
  { k: 'ivres', n: 'Blocs bourrés', s: 'Ils ne marchent pas droit', i: 'wave', m: 1.1 },
  { k: 'champ', n: 'Champ de mines', s: 'Trois fois plus de mines', i: 'bolt', m: 1.12 },
];

const KEY = 'pulsar.reglages.v1';
export const defaults = () => {
  const d = { world: 0, difficulty: 1, mut: {}, party: 1, ...SABER_DEFAULTS };
  for (const g of Object.values(SCHEMA)) for (const i of g.items) d[i.k] = i.d;
  return d;
};
export const S = defaults();
if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) S.noFlash = true;
try {
  Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}'));
} catch {
  /* stockage indisponible : on garde les valeurs par défaut */
}

const listeners = new Set();
export const onChange = (f) => listeners.add(f);
let timer = 0;
export function set(k, v) {
  S[k] = v;
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
    } catch {
      /* tant pis */
    }
  }, 300);
  listeners.forEach((f) => f(k, v));
}
export function resetAll() {
  Object.assign(S, defaults());
  set('world', 0);
}
export const mutFactor = () => MUTATORS.reduce((m, q) => (S.mut[q.k] ? m * q.m : m), 1);

// ------------------------------------------------------------------ scores, statistiques, trophées
const SK = 'pulsar.scores.v1';
export const P = {
  scores: {},
  stats: { cuts: 0, perfect: 0, miss: 0, songs: 0, km: 0, best: 0, nova: 0, speed: 0, time: 0, mines: 0, gold: 0 },
  trophies: {},
};
try {
  const p = JSON.parse(localStorage.getItem(SK) || '{}');
  Object.assign(P.scores, p.scores);
  Object.assign(P.stats, p.stats);
  Object.assign(P.trophies, p.trophies);
} catch {
  /* rien à relire */
}
export const saveProfile = () => {
  try {
    localStorage.setItem(SK, JSON.stringify(P));
  } catch {
    /* tant pis */
  }
};
export const scoreKey = (id, diff) => `${id}|${diff}`;

export const TROPHIES = [
  { k: 'premier', n: 'Premier sang', s: 'Trancher ton premier bloc', f: (s) => s.cuts / 1 },
  { k: 'mille', n: 'Boucher', s: '1 000 blocs tranchés', f: (s) => s.cuts / 1000 },
  { k: 'dixmille', n: 'Broyeur industriel', s: '10 000 blocs tranchés', f: (s) => s.cuts / 10000 },
  { k: 'cent', n: 'Centurion', s: 'Un combo de 100', f: (s) => s.best / 100 },
  { k: 'cinqcents', n: 'Inarrêtable', s: 'Un combo de 500', f: (s) => s.best / 500 },
  { k: 'chirurgien', n: 'Chirurgien', s: '500 coupes parfaites', f: (s) => s.perfect / 500 },
  { k: 'nova', n: 'Astronome', s: 'Déclencher 10 Supernovas', f: (s) => s.nova / 10 },
  { k: 'marathon', n: 'Marathonien', s: '42 km parcourus par tes lames', f: (s) => s.km / 42 },
  { k: 'eclair', n: 'Flash', s: 'Une lame à 70 km/h', f: (s) => s.speed / 70 },
  { k: 'melomane', n: 'Mélomane', s: 'Finir 25 morceaux', f: (s) => s.songs / 25 },
  { k: 'or', n: "Chercheur d'or", s: 'Trancher 50 blocs dorés', f: (s) => s.gold / 50 },
  { k: 'kamikaze', n: 'Démineur raté', s: 'Taper dans 25 mines', f: (s) => s.mines / 25 },
  { k: 'sansfaute', n: 'Zéro déchet', s: 'Un morceau sans rien rater' },
  { k: 'cosmique', n: 'Cosmonaute', s: 'Finir un morceau en Cosmique' },
  { k: 'divin', n: 'Rang S', s: 'Décrocher un S' },
  { k: 'dj', n: 'Maison de disques', s: 'Jouer 5 de tes propres morceaux' },
  { k: 'masochiste', n: 'Masochiste', s: 'Finir avec 5 mutateurs activés' },
  { k: 'touriste', n: 'Grand voyageur', s: 'Un morceau dans chaque monde' },
];
