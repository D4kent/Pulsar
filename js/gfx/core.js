// core.js — Les bases du rendu : les "uniforms" partagés et une petite fabrique de matériaux.
//
// Vocabulaire :
//  shader   = mini-programme exécuté par la carte graphique (vertex = place les points, fragment = colore les pixels)
//  uniform  = variable envoyée au shader, identique pour tout l'objet (le temps, la couleur du sabre…)
//  draw call = un ordre "dessine ça". Chacun coûte du temps au processeur : sur Quest 2 on en veut le moins possible.
//  instancing = dessiner 60 blocs avec UN SEUL draw call.

import { RawShaderMaterial, GLSL3, Color, Vector3, Vector4, NormalBlending, FrontSide } from '../../lib/three.min.js';

// Ces valeurs sont partagées par TOUS les matériaux : on les change une fois par image, tout le décor suit.
export const U = {
  uTime: { value: 0 },
  uKick: { value: 0 },
  uLow: { value: 0 },
  uMid: { value: 0 },
  uHigh: { value: 0 },
  uAll: { value: 0 },
  uBeat: { value: 0 }, // position dans le morceau, en temps (12.5 = moitié du 13e temps)
  uEnergy: { value: 0.5 }, // intensité du passage (0 calme → 1 drop)
  uFever: { value: 0 }, // mode Supernova (0 → 1)
  uFlash: { value: 0 }, // éclair bref sur les drops
  uDim: { value: 0 }, // obscurité pendant les montées
  uColL: { value: new Color() },
  uColR: { value: new Color() }, // couleurs des sabres
  uAccA: { value: new Color() },
  uAccB: { value: new Color() }, // couleurs du décor
  uRim: { value: new Color() },
  uSky: { value: null }, // le ciel cuit : sert aussi de reflet sur le métal et le verre
  uBladeA: { value: [new Vector4(0, -9, 0, 0), new Vector4(0, -9, 0, 0)] }, // base des lames (w = intensité)
  uBladeB: { value: [new Vector4(0, -9, 0, 0), new Vector4(0, -9, 0, 0)] }, // pointe des lames
  uVpH: { value: 1000 }, // hauteur de l'image en pixels (taille des particules)
};

// Couleurs en espace d'affichage direct : pas de conversion dans les shaders, donc moins de calcul.
export function setCol(uniform, hex) {
  uniform.value.setHex(hex, '');
  return uniform;
}
export function hexToRgb(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

const HEAD_V = `precision highp float; precision highp int;
uniform mat4 modelViewMatrix, projectionMatrix, viewMatrix, modelMatrix; uniform vec3 cameraPosition;
in vec3 position;
`;
const HEAD_F = (p) => `precision ${p} float; precision highp int; out vec4 o;
`;

// Un uniform utilisé par les deux shaders doit avoir la même précision des deux côtés, sinon le GPU refuse :
// on repère les noms partagés et on les passe en "highp" côté fragment.
function matchPrecision(vs, fs) {
  const shared = new Set();
  for (const m of vs.matchAll(/uniform\s+(?:highp\s+|mediump\s+)?\w+\s+([^;]+);/g))
    m[1].split(',').forEach((n) => shared.add(n.trim().replace(/\[.*/, '')));
  return fs.replace(/uniform\s+(highp\s+|mediump\s+)?(\w+)\s+([^;]+);/g, (all, prec, type, names) =>
    names
      .split(',')
      .map((n) => {
        const name = n.trim();
        return `uniform ${shared.has(name.replace(/\[.*/, '')) ? 'highp ' : prec || ''}${type} ${name};`;
      })
      .join(' '),
  );
}

export function mat(vs, fs, uniforms = {}, opt = {}) {
  const { precision = 'mediump', ...rest } = opt;
  fs = matchPrecision(vs, fs);
  return new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: HEAD_V + vs,
    fragmentShader: HEAD_F(precision) + fs,
    uniforms,
    side: FrontSide,
    blending: NormalBlending,
    ...rest,
  });
}

// Miroir : dessine un objet à l'envers sous la piste, mais avec la profondeur de la piste.
// Résultat : un vrai reflet, exact pour chaque œil, sans recalculer toute la scène une deuxième fois.
export const MIRROR = `
vec4 mirrorPos(vec3 w){ vec3 cam=cameraPosition; vec3 pl=cam+(w-cam)*(cam.y/(cam.y-w.y)); vec4 cp=projectionMatrix*viewMatrix*vec4(pl,1.); vec4 q=projectionMatrix*viewMatrix*vec4(w,1.); q.z=(cp.z/cp.w-.00012)*q.w; return q; }
`;

// Bruit : de l'aléatoire "doux", la matière première des nuages et des nébuleuses.
export const NOISE = `
float hash(vec3 p){ p=fract(p*.3183099+vec3(.1,.17,.13)); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
const mat3 ROT=mat3(.00,.80,.60,-.80,.36,-.48,-.60,-.48,.64);
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*noise(p); p=ROT*p*2.03; a*=.5; } return s; }
float fbm3(vec3 p){ float a=.5,s=0.; for(int i=0;i<3;i++){ s+=a*noise(p); p=ROT*p*2.03; a*=.5; } return s; }
float ridge(vec3 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*(1.-abs(noise(p)*2.-1.)); p=ROT*p*2.07; a*=.5; } return s; }
`;

export const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const v4 = (x = 0, y = 0, z = 0, w = 0) => new Vector4(x, y, z, w);
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, f) => a + (b - a) * f;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
