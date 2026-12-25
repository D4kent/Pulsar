// stage.js — Le décor autour du joueur : la piste de verre, le paysage fait de TA musique, les portiques, les astéroïdes.
// L'idée : les colonnes de chaque côté SONT la forme d'onde du morceau. Elles avancent vers toi
// et te dépassent pile au moment où tu entends le son qu'elles représentent.

import {
  Group,
  Mesh,
  InstancedBufferGeometry,
  InstancedBufferAttribute,
  BufferGeometry,
  BufferAttribute,
  PlaneGeometry,
  IcosahedronGeometry,
  DataTexture,
  RGBAFormat,
  UnsignedByteType,
  NearestFilter,
  LinearFilter,
  AdditiveBlending,
  DoubleSide,
  NormalBlending,
  CanvasTexture,
  NoColorSpace,
  RepeatWrapping,
  LinearMipmapLinearFilter,
} from '../../lib/three.min.js';
import { U, mat, clamp, MIRROR } from './core.js';

export const HIT_Z = -0.85; // distance à laquelle un bloc arrive pile sur le temps
const COLS = 100,
  GAP = 0.64,
  LAND_V = 7; // colonnes, écart (m), vitesse du paysage (m/s)

export function instanced(geo, count) {
  const g = new InstancedBufferGeometry();
  g.index = geo.index;
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.instanceCount = count;
  return g;
}

// Petit constructeur de géométrie : on empile des quadrilatères dans un seul objet.
export class Builder {
  constructor(extra = 0) {
    this.p = [];
    this.n = [];
    this.x = [];
    this.extra = extra;
  }
  tri(a, b, c, x = []) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map((q) => q / l);
    for (const q of [a, b, c]) {
      this.p.push(...q);
      this.n.push(...n);
      for (let i = 0; i < this.extra; i++) this.x.push(x[i] ?? 0);
    }
  }
  quad(a, b, c, d, x) {
    this.tri(a, b, c, x);
    this.tri(a, c, d, x);
  }
  box(x0, y0, z0, x1, y1, z1, x) {
    const A = [x0, y0, z0],
      B = [x1, y0, z0],
      C = [x1, y1, z0],
      D = [x0, y1, z0],
      E = [x0, y0, z1],
      F = [x1, y0, z1],
      G = [x1, y1, z1],
      H = [x0, y1, z1];
    this.quad(E, F, G, H, x);
    this.quad(B, A, D, C, x);
    this.quad(A, E, H, D, x);
    this.quad(F, B, C, G, x);
    this.quad(H, G, C, D, x);
    this.quad(A, B, F, E, x);
  }
  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    if (this.extra) g.setAttribute('ex', new BufferAttribute(new Float32Array(this.x), this.extra));
    return g;
  }
}

// Texture de tôles : R = teinte de la plaque, G = joints sombres, B = hublots allumés. Dessinée une fois, partagée partout.
let panelTex = null;
export function panelTexture() {
  if (panelTex) return panelTex;
  const N = 512,
    c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d');
  let s = 77;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  x.fillStyle = '#50ff00';
  x.fillRect(0, 0, N, N);
  const cut = (X, Y, W, H, d) => {
    if (d < 6 && (W > 90 || H > 90 || (W > 30 && H > 30 && r() < 0.62))) {
      if (W > H) {
        const k = Math.round((W * (0.3 + 0.4 * r())) / 4) * 4;
        cut(X, Y, k, H, d + 1);
        cut(X + k, Y, W - k, H, d + 1);
      } else {
        const k = Math.round((H * (0.3 + 0.4 * r())) / 4) * 4;
        cut(X, Y, W, k, d + 1);
        cut(X, Y + k, W, H - k, d + 1);
      }
      return;
    }
    x.fillStyle = `rgb(${Math.round(50 + 130 * r())},255,0)`;
    x.fillRect(X, Y, W, H);
    x.fillStyle = 'rgb(40,70,0)';
    x.fillRect(X, Y, W, 2);
    x.fillRect(X, Y, 2, H);
    x.fillStyle = 'rgb(215,255,0)';
    x.fillRect(X + 2, Y + 2, W - 3, 1);
    if (r() < 0.2 && W > 24 && H > 14)
      for (let i = X + 7; i < X + W - 7; i += 8) {
        if (r() < 0.7) {
          x.fillStyle = 'rgb(255,255,255)';
          x.fillRect(i, Y + Math.round(H / 2), 4, 3);
        }
      }
    else if (r() < 0.25 && H > 20)
      for (let i = Y + 6; i < Y + H - 5; i += 5) {
        x.fillStyle = 'rgb(20,120,0)';
        x.fillRect(X + 6, i, W - 12, 2);
      }
  };
  cut(0, 0, N, N, 0);
  panelTex = new CanvasTexture(c);
  panelTex.colorSpace = NoColorSpace;
  panelTex.wrapS = panelTex.wrapT = RepeatWrapping;
  panelTex.minFilter = LinearMipmapLinearFilter;
  panelTex.anisotropy = 4;
  return panelTex;
}

export class Stage extends Group {
  constructor(sky) {
    super();
    this.uSky = sky.uni.uSky;
    this.uni = {
      uWave: { value: null },
      uScroll: { value: 0 },
      uLife: { value: 0.5 },
      uBeatV: { value: 6 },
      uBar: { value: 4 },
      uBar0: { value: 0 },
      uTrack: { value: 1 },
      uGauge: { value: 0 },
      uShow: { value: 1 },
    };
    this.wave = new Uint8Array(COLS * 4);
    this.waveTex = new DataTexture(this.wave, COLS, 1, RGBAFormat, UnsignedByteType);
    this.waveTex.magFilter = LinearFilter;
    this.waveTex.minFilter = NearestFilter;
    this.waveTex.needsUpdate = true;
    this.uni.uWave.value = this.waveTex;
    this.k0 = -1;
    this.buildTrack();
    this.buildColumns();
    this.buildGates();
    this.buildRocks();
    this.buildDust();
    this.buildLasers();
    this.buildShips();
  }

  buildTrack() {
    // Piste + plateforme octogonale, d'un seul tenant : un seul draw call pour tout le sol.
    const b = new Builder(1),
      hw = 1.36,
      y = 0;
    const seg = [1.0, -1, -2, -3.5, -5.5, -8, -12, -18, -28, -44, -66];
    for (let i = 0; i < seg.length - 1; i++)
      b.quad([-hw, y, seg[i]], [hw, y, seg[i]], [hw, y, seg[i + 1]], [-hw, y, seg[i + 1]], [0]);
    for (const s of [-1, 1])
      for (let i = 0; i < seg.length - 1; i++) {
        // rebords
        const a = [s * hw, y, seg[i]],
          c = [s * hw, y, seg[i + 1]],
          a2 = [s * (hw + 0.05), y + 0.05, seg[i]],
          c2 = [s * (hw + 0.05), y + 0.05, seg[i + 1]];
        if (s > 0) b.quad(a, a2, c2, c, [2]);
        else b.quad(a2, a, c, c2, [2]);
      }
    const R = 1.5,
      pts = [];
    for (let i = 0; i < 8; i++) {
      const t = ((i + 0.5) * Math.PI) / 4;
      pts.push([Math.cos(t) * R, 0.012, Math.sin(t) * R]);
    }
    for (let i = 0; i < 8; i++) {
      const p = pts[i],
        q = pts[(i + 1) % 8];
      b.tri([0, 0.012, 0], q, p, [1]);
      b.quad(p, q, [q[0], -0.16, q[2]], [p[0], -0.16, p[2]], [3]);
    }
    const u = {
      uSky: this.uSky,
      uTime: U.uTime,
      uBeat: U.uBeat,
      uKick: U.uKick,
      uAll: U.uAll,
      uLow: U.uLow,
      uColL: U.uColL,
      uColR: U.uColR,
      uAccA: U.uAccA,
      uAccB: U.uAccB,
      uFever: U.uFever,
      uDim: U.uDim,
      uBladeA: U.uBladeA,
      uBladeB: U.uBladeB,
      ...this.uni,
    };
    this.track = new Mesh(
      b.build(),
      mat(
        `in vec3 normal; in float ex; out highp vec3 vP; out highp vec3 vV; flat out float vX; void main(){ vP=position; vX=ex; vV=position-cameraPosition; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
        `uniform highp samplerCube uSky; uniform sampler2D uWave; uniform highp float uBeat,uBeatV,uBar,uBar0,uTime; uniform float uKick,uAll,uLow,uLife,uFever,uDim,uTrack,uGauge; uniform vec3 uColL,uColR,uAccA,uAccB; uniform highp vec4 uBladeA[2],uBladeB[2]; in highp vec3 vP; in highp vec3 vV; flat in float vX;
      float blade(int i){ highp vec3 a=uBladeA[i].xyz,b=uBladeB[i].xyz-a,q=vP-a; highp vec3 d=q-b*clamp(dot(q,b)/max(dot(b,b),.0001),0.,1.); return uBladeA[i].w/(1.+9.*dot(d,d)); }
      float line(highp float d, float w){ highp float f=fwidth(d); return smoothstep(w+f,w-f*.3,abs(d))*min(1.,w/max(f,.0001)+.25); }
      void main(){ highp vec3 v=normalize(vV); vec3 rf=texture(uSky,vec3(v.x,abs(v.y),v.z)).rgb; float fr=.10+.72*pow(1.-abs(v.y),3.5); vec3 c=rf*fr*(1.-.6*uDim)+vec3(.006,.008,.014);
        c+=(uColL*blade(0)+uColR*blade(1))*(.34+.9*fr); // les lames éclairent le sol
        vec3 side=mix(uColL,uColR,smoothstep(-.08,.08,vP.x)); vec3 hot=mix(side,vec3(1.,.78,.32),uFever);
        if(vX<.5){ highp float x=vP.x; float far=smoothstep(-64.,-20.,vP.z); 
          float l=line(abs(x)-.55,.006)*.5+line(x,.007)*.55+line(abs(x)-1.10,.006)*.5; c+=hot*l*(.26+.50*uAll)*far;
          highp float bt=uBeat+(${HIT_Z.toFixed(2)}-vP.z)/uBeatV; highp float q=fract(bt+.5)-.5; float w=line(q*uBeatV,.024); float bar=step(abs(mod(floor(bt+.5)-uBar0+.01,uBar)),.5); 
          c+=mix(hot*.5,vec3(.85)+hot*.3,bar)*w*(.34+.70*bar)*far*step(-60.,vP.z)*(vP.z<${HIT_Z.toFixed(2)}+.02?1.:.25);
          float s=clamp((-vP.z)/${(COLS * GAP).toFixed(1)},0.,1.); float lo=texture(uWave,vec2(s,.5)).r; c+=hot*lo*lo*.34*smoothstep(.55,1.36,abs(x))*far; }
        else if(vX<1.5){ highp vec2 p=vP.xz; highp float r=length(p); highp float a=atan(p.x,-p.y); highp vec2 k=abs(p); highp float oct=max(max(k.x,k.y)*1.0824,(k.x+k.y)*.7654); 
          c+=vec3(.010,.014,.022); float ring=line(oct-1.415,.030); float f=(a+3.14159)/6.28318; float on=step(abs(f-.5)*2.,uLife); vec3 lc=mix(vec3(1.,.12,.10),mix(vec3(1.,.75,.25),uAccA,smoothstep(.3,.6,uLife)),smoothstep(.05,.3,uLife)); c+=ring*(on>.5?lc*1.1:vec3(.05));
          float ring2=line(oct-1.28,.012); c+=ring2*(abs(f-.5)*2.<uGauge?vec3(1.,.80,.35)*(uGauge>.995?1.2+.6*sin(uTime*9.):1.):vec3(.035)); 
          c+=side*(line(p.x+.20,.004)+line(p.x-.20,.004))*.0; float g=(1.-smoothstep(0.,1.2,r)); c+=uAccA*g*g*(.05+.16*uKick); }
        else if(vX<2.5) c=hot*(.42+.62*uAll+.35*uKick)*smoothstep(-66.,-24.,vP.z);
        else c=uAccA*.10+rf*.25;
        o=vec4(c*uTrack,1.); }`,
        u,
        { side: DoubleSide },
      ),
    );
    this.track.frustumCulled = false;
    this.track.renderOrder = 40;
    this.add(this.track);
  }

  buildColumns() {
    const b = new Builder(1),
      w = 0.085,
      d = 0.17;
    // une colonne = un prisme à facettes ; ex = 1 au sommet (pour l'éclairer)
    b.quad([-w, 0, d], [w, 0, d], [w, 1, d], [-w, 1, d]);
    b.quad([-w, 0, -d], [-w, 0, d], [-w, 1, d], [-w, 1, -d]);
    b.quad([w, 0, d], [w, 0, -d], [w, 1, -d], [w, 1, d]);
    b.quad([-w, 1, d], [w, 1, d], [w, 1, -d], [-w, 1, -d], [1]);
    const N = COLS * 6,
      a = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) a.set([i % COLS, Math.floor(i / COLS) % 3, i < COLS * 3 ? -1 : 1], i * 3);
    const g = instanced(b.build(), N);
    g.setAttribute('i', new InstancedBufferAttribute(a, 3));
    const u = {
      ...this.uni,
      uColL: U.uColL,
      uColR: U.uColR,
      uAccA: U.uAccA,
      uAccB: U.uAccB,
      uKick: U.uKick,
      uFever: U.uFever,
      uTime: U.uTime,
      uDim: U.uDim,
    };
    const LED = `in vec3 vC; in highp vec2 vH; flat in float vT; void main(){ highp float y=vH.y*11.; float fw=fwidth(y); float q=abs(fract(y)-.5); float led=mix(smoothstep(.47,.40,q),.86,smoothstep(.25,.7,fw)); if(vT>.5) led=1.; o=vec4(vC*(.30+1.15*vH.x*vH.x)*(.16+.98*led),1.); }`; // des diodes empilées, comme un égaliseur de sono
    const VS = (MIR, POS) =>
      `in vec3 normal; in float ex; in vec3 i; uniform sampler2D uWave; uniform float uScroll,uKick,uFever,uDim,uShow; uniform vec3 uColL,uColR,uAccA,uAccB; out vec3 vC; out highp vec2 vH; flat out float vT;
      ${MIR}void main(){ vec4 s=texelFetch(uWave,ivec2(int(i.x),0),0); float band=i.y<.5?s.r:i.y<1.5?s.g:s.b; float z=-(i.x*${GAP.toFixed(2)}-uScroll)+1.2; float grow=smoothstep(-62.,-34.,z)*uShow; 
        float h=(.05+pow(band,1.55)*(1.0+.62*i.y)*mix(.22,1.,smoothstep(-.4,-4.6,z)))*grow; vec3 p=position; float x=i.z*(2.05+.52*i.y); vec3 w=vec3(x+p.x,-.12+p.y*h,z+p.z); 
        vec3 base=mix(i.z<0.?uColL:uColR,uAccB,.18+.30*i.y); base=mix(base,vec3(1.,.74,.28),uFever*.8); float near=smoothstep(3.2,.0,abs(z+.6)); 
        float sh=.45+.55*max(0.,dot(normal,normalize(vec3(-i.z*.8,.35,.5)))); vC=base*sh*(.10+.62*band)+base*ex*(.35+.9*band)+base*near*.35*band; vC*=(1.-.45*uDim); vH=vec2(p.y,p.y*h); vT=ex; ${POS} }`;
    this.columns = new Mesh(g, mat(VS('', 'gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);'), LED, u, { side: DoubleSide }));
    this.columns.frustumCulled = false;
    this.columns.renderOrder = 30;
    this.add(this.columns);
    // leur reflet dans la piste
    this.mirror = new Mesh(
      g,
      mat(
        VS(
          `out highp vec3 vW; ${MIRROR}`,
          'w.y=-max(w.y,0.)-.004; vW=w; gl_Position=mirrorPos(w); if(z>-1.2||z<-46.) gl_Position=vec4(3.,3.,3.,1.);',
        ),
        `uniform highp vec3 cameraPosition; in vec3 vC; in highp vec2 vH; in highp vec3 vW; void main(){ highp vec3 e=vW-cameraPosition; highp vec3 h=cameraPosition+e*(cameraPosition.y/-e.y); if(abs(h.x)>1.36) discard; float gz=1.-abs(normalize(e).y); o=vec4(vC*(.3+vH.x)*gz*gz*1.05,1.); }`,
        u,
        { side: DoubleSide, blending: AdditiveBlending, transparent: true, depthWrite: false },
      ),
    );
    this.mirror.frustumCulled = false;
    this.mirror.renderOrder = 94;
    this.add(this.mirror);
  }

  buildGates() {
    // Portiques octogonaux : la lumière les parcourt du fond vers toi, un éclair par temps.
    const b = new Builder(1),
      R = 5.4,
      r = 5.16,
      z = 0.16;
    const at = (q, k, zz) => {
      // k entier = un angle de l'octogone ; entre deux angles on suit le bord bien droit
      const k0 = Math.floor(k),
        f = k - k0,
        t0 = ((k0 + 0.5) * Math.PI) / 4,
        t1 = t0 + Math.PI / 4;
      return [(Math.cos(t0) * (1 - f) + Math.cos(t1) * f) * q, (Math.sin(t0) * (1 - f) + Math.sin(t1) * f) * q, zz];
    };
    for (let k = 0; k < 8; k++) {
      b.quad(at(r, k, z), at(R, k, z), at(R, k + 1, z), at(r, k + 1, z), [0]);
      b.quad(at(r, k, -z), at(r, k, z), at(r, k + 1, z), at(r, k + 1, -z), [0]);
      const q = r - 0.012;
      b.quad(at(q, k + 0.06, -0.05), at(q, k + 0.06, 0.05), at(q, k + 0.94, 0.05), at(q, k + 0.94, -0.05), [1]);
      b.quad(
        at(r + 0.09, k + 0.05, z + 0.004),
        at(r + 0.14, k + 0.05, z + 0.004),
        at(r + 0.14, k + 0.95, z + 0.004),
        at(r + 0.09, k + 0.95, z + 0.004),
        [2],
      );
    }
    // blindage extérieur, renforts aux angles, câbles et balises
    for (let k = 0; k < 8; k++) {
      const plate = (k0, k1, r0, r1, z0, z1) => {
        b.quad(at(r0, k + k0, z1), at(r1, k + k0, z1), at(r1, k + k1, z1), at(r0, k + k1, z1), [0]);
        b.quad(at(r0, k + k0, z0), at(r0, k + k0, z1), at(r0, k + k1, z1), at(r0, k + k1, z0), [0]);
        b.quad(at(r0, k + k0, z0), at(r1, k + k0, z0), at(r1, k + k0, z1), at(r0, k + k0, z1), [0]);
        b.quad(at(r0, k + k1, z1), at(r1, k + k1, z1), at(r1, k + k1, z0), at(r0, k + k1, z0), [0]);
      };
      plate(0.1, 0.9, R - 0.03, R + 0.26, -0.42, 0.3);
      plate(0.24, 0.42, R + 0.24, R + 0.44, -0.3, 0.2);
      plate(0.58, 0.76, R + 0.24, R + 0.44, -0.3, 0.2);
      plate(-0.1, 0, r - 0.05, R + 0.36, -0.46, 0.38);
      plate(0, 0.1, r - 0.05, R + 0.36, -0.46, 0.38);
      plate(0.36, 0.64, r - 0.07, r + 0.02, -0.24, 0.24);
      b.quad(
        at(R + 0.08, k + 0.22, 0.305),
        at(R + 0.15, k + 0.22, 0.305),
        at(R + 0.15, k + 0.78, 0.305),
        at(R + 0.08, k + 0.78, 0.305),
        [1],
      );
      b.quad(at(r + 0.1, k - 0.02, 0.385), at(R + 0.2, k - 0.02, 0.385), at(R + 0.2, k, 0.385), at(r + 0.1, k, 0.385), [1]);
      b.quad(at(r + 0.1, k, 0.385), at(R + 0.2, k, 0.385), at(R + 0.2, k + 0.02, 0.385), at(r + 0.1, k + 0.02, 0.385), [1]);
    }
    const n = 9,
      a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) a.set([-6 - i * 7.2, i], i * 2);
    const g = instanced(b.build(), n);
    g.setAttribute('i', new InstancedBufferAttribute(a, 2));
    this.gateUni = {
      uTime: U.uTime,
      uBeat: U.uBeat,
      uKick: U.uKick,
      uAll: U.uAll,
      uAccA: U.uAccA,
      uAccB: U.uAccB,
      uRim: U.uRim,
      uFever: U.uFever,
      uDim: U.uDim,
      uEnergy: U.uEnergy,
      uProg: { value: 0 },
      uSky: U.uSky,
      uPanel: { value: panelTexture() },
      uShow: this.uni.uShow,
    };
    this.gates = new Mesh(
      g,
      mat(
        `in vec3 normal; in float ex; in vec2 i; uniform float uTime,uBeat,uKick,uAll,uFever,uDim,uEnergy,uShow; uniform vec3 uAccA,uAccB,uRim; out vec3 vC; out highp vec3 vP; out vec3 vN; out highp vec3 vV; flat out float vX; flat out float vI;
      void main(){ float s=1.+.10*i.y+.018*uKick; float t=.06*sin(uTime*.23+i.y*.7)+.3927*0.; mat2 m=mat2(cos(t),sin(t),-sin(t),cos(t)); vec3 p=position; vec2 q=m*p.xy*s*mix(.2,1.,uShow); vec3 w=vec3(q.x,q.y+1.55,p.z+i.x);
        float ph=fract(uBeat+i.y*.125); float pulse=exp(-5.*ph)*(.35+.9*uEnergy); vec3 acc=mix(mod(i.y,2.)<.5?uAccA:uAccB,vec3(1.,.74,.28),uFever);
        vec3 body=uRim*(.05+.13*max(0.,dot(normal,normalize(vec3(.3,.6,.6)))))+acc*.05*pulse; vC=ex>.5?acc*(.16+.95*pulse+.25*uAll)*(1.-.5*uDim):body; vX=ex; vI=i.y; vP=position; vN=vec3(m*normal.xy,normal.z); vV=cameraPosition-w; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
        `in vec3 vC; in highp vec3 vP; in vec3 vN; in highp vec3 vV; flat in float vX; flat in float vI; uniform float uProg; uniform vec3 uAccA; uniform highp samplerCube uSky; uniform sampler2D uPanel;
      void main(){ vec3 c=vC; if(vX<.5){ vec3 n=normalize(vN),v=normalize(vV); highp float an=atan(vP.y,vP.x)*3.6; vec3 t=texture(uPanel,vec2(an,abs(vN.z)>.5?length(vP.xy)*.7:vP.z*.7)).rgb; float fr=pow(1.-max(0.,dot(n,v)),4.); vec3 env=texture(uSky,reflect(-v,n)).rgb; c=c*(.35+1.3*t.r)*t.g+env*(.16+.6*t.r+.7*fr)*t.g+uAccA*t.b*.55; } if(vX>1.5&&vI<.5){ float f=atan(-vP.x,-vP.y)/6.28318+.5; c=f<uProg?vec3(1.,.96,.88)*.95:c*.45; } o=vec4(c,1.); }`,
        this.gateUni,
        { side: DoubleSide },
      ),
    );
    this.gates.frustumCulled = false;
    this.gates.renderOrder = 32;
    this.add(this.gates);
  }

  buildRocks() {
    const ico = new IcosahedronGeometry(1, 4),
      p = ico.attributes.position,
      b = new Builder();
    const CRATERS = [
      [0.6, 0.5, 0.62, 0.42],
      [-0.8, 0.2, 0.56, 0.5],
      [0.1, -0.7, 0.7, 0.36],
      [-0.2, 0.9, -0.38, 0.4],
      [0.85, -0.2, -0.48, 0.45],
      [-0.5, -0.5, -0.7, 0.38],
    ];
    const bump = (x, y, z) => {
      const n =
        Math.sin(x * 3.1 + 1.3) * Math.cos(y * 2.7) + 0.6 * Math.sin(z * 5.3 + x * 2.0) + 0.35 * Math.sin(y * 9.1 + z * 7.0);
      let s = 0.86 + 0.17 * n + 0.035 * Math.sin(x * 17 + y * 13) * Math.cos(z * 19 - x * 7);
      for (const [cx, cy, cz, cr] of CRATERS) {
        const d = Math.hypot(x - cx, y - cy, z - cz) / cr;
        if (d < 1.25) s += d < 1 ? -0.1 * (1 - d * d) : 0.03 * (1.25 - d) * 4 * (d - 1) * 4;
      }
      return [x * s, y * s * 0.86, z * s * 1.12];
    };
    for (let i = 0; i < p.count; i += 3) b.tri(...[0, 1, 2].map((k) => bump(p.getX(i + k), p.getY(i + k), p.getZ(i + k))));
    const n = 30,
      a = new Float32Array(n * 4),
      c = new Float32Array(n * 4);
    let s = 99;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1,
        z = -78 * r() + 6,
        far = 9 + 22 * r();
      a.set([side * far, -7 + 19 * r() * r() + (r() < 0.4 ? -4 : 0), z, 0.35 + 2.1 * r() * r()], i * 4);
      c.set([r() - 0.5, r() - 0.5, r() - 0.5, 0.1 + 0.3 * r()], i * 4);
    }
    const g = instanced(b.build(), n);
    g.setAttribute('i', new InstancedBufferAttribute(a, 4));
    g.setAttribute('j', new InstancedBufferAttribute(c, 4));
    this.rocks = new Mesh(
      g,
      mat(
        `in vec3 normal; in vec4 i; in vec4 j; uniform float uTime,uLow; uniform vec3 uRim,uAccA,uAccB; out vec3 vC;
      vec3 rot(vec3 v, vec3 k, float a){ return v*cos(a)+cross(k,v)*sin(a)+k*dot(k,v)*(1.-cos(a)); }
      void main(){ vec3 k=normalize(j.xyz); float a=uTime*j.w+i.z; vec3 n=rot(normal,k,a); float z=mod(i.z+uTime*.9+78.,84.)-78.; vec3 w=rot(position,k,a)*i.w*(1.+.05*uLow)+vec3(i.x,i.y+.5*sin(uTime*.3+i.z),z); vec3 v=normalize(cameraPosition-w);
        float l=max(0.,dot(n,normalize(vec3(-.25,.55,-.45)))), rim=pow(1.-max(0.,dot(n,v)),2.5); float fog=smoothstep(-78.,-46.,z)*smoothstep(6.,-2.,z); vC=(vec3(.055,.052,.062)*(.35+.65*max(0.,n.y))+uRim*l*.42+uAccA*rim*(.10+.22*uLow))*fog; gl_Position=projectionMatrix*viewMatrix*vec4(mix(vec3(i.x,i.y,z),w,fog),1.); }`,
        `in vec3 vC; void main(){ o=vec4(vC,1.); }`,
        { uTime: U.uTime, uLow: U.uLow, uRim: U.uRim, uAccA: U.uAccA, uAccB: U.uAccB },
      ),
    );
    this.rocks.frustumCulled = false;
    this.rocks.renderOrder = 34;
    this.add(this.rocks);
  }

  buildLasers() {
    // Éventails de lasers au bout de la piste : ils pivotent sur la mesure et claquent sur la grosse caisse.
    const b = new Builder(1);
    b.quad([-1, 0, 0], [1, 0, 0], [1, 1, 0], [-1, 1, 0]);
    const n = 28,
      a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1,
        k = i >> 1,
        grp = Math.floor(k / 7);
      a.set([side * (5 + grp * 5), -1.6, -20 - grp * 17, k % 7], i * 4);
    }
    const g = instanced(b.build(), n);
    g.setAttribute('i', new InstancedBufferAttribute(a, 4));
    this.laserUni = {
      uTime: U.uTime,
      uBeat: U.uBeat,
      uKick: U.uKick,
      uAccA: U.uAccA,
      uAccB: U.uAccB,
      uColL: U.uColL,
      uColR: U.uColR,
      uAmt: { value: 0 },
    };
    this.lasers = new Mesh(
      g,
      mat(
        `in vec4 i; uniform float uBeat,uKick,uAmt; uniform vec3 uAccA,uAccB,uColL,uColR; out vec2 vP; flat out vec3 vC;
      void main(){ float sd=sign(i.x), f=i.w/6.-.5; float bar=floor(uBeat/4.); float ph=fract(uBeat/4.); float e=ph*ph*(3.-2.*ph); float mode=mod(bar,3.);
        float open=mode<.5?mix(.15,1.25,e):mode<1.5?mix(1.25,.35,e):.7+.5*sin(uBeat*1.5708); float sway=sin((bar+e)*1.9+i.z*.1)*.45; float an=1.5708+sd*(-.30)+f*open*1.5+sway*sd;
        vec3 dir=normalize(vec3(cos(an),sin(an),.18+.22*sin(uBeat*.3927+i.w*.4))); vec3 p=i.xyz+dir*position.y*48.; vec3 s=normalize(cross(dir,cameraPosition-p)); p+=s*position.x*(.17+.16*position.y); vP=position.xy;
        vC=mix(i.x<0.?uColL:uColR,mod(bar,2.)<.5?uAccA:uAccB,.35)*uAmt*(.45+1.1*uKick); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
        `in vec2 vP; flat in vec3 vC; void main(){ float x=abs(vP.x); float k=pow(1.-x,3.)*.55+smoothstep(.24,.05,x)*.8; o=vec4((vC+vec3(.4)*length(vC)*smoothstep(.16,.0,x))*k*(1.-vP.y)*(1.-vP.y*.5),1.); }`,
        this.laserUni,
        { blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide },
      ),
    );
    this.lasers.frustumCulled = false;
    this.lasers.renderOrder = 111;
    this.add(this.lasers);
  }

  buildShips() {
    // Une flotte de cargos qui croise au loin. part : 0 coque, 1 réacteur
    const b = new Builder(1);
    const wedge = (z0, w0, h0, z1, w1, h1, y = 0, x = 0) => {
      const A = (w, h, z) => [
        [x - w, y - h, z],
        [x + w, y - h, z],
        [x + w, y + h, z],
        [x - w, y + h, z],
      ];
      const p = A(w0, h0, z0),
        q = A(w1, h1, z1); // p = avant (−Z), q = arrière
      b.quad(q[0], q[1], q[2], q[3], [0]);
      b.quad(p[1], p[0], p[3], p[2], [0]);
      b.quad(p[0], q[0], q[3], p[3], [0]);
      b.quad(q[1], p[1], p[2], q[2], [0]);
      b.quad(q[3], q[2], p[2], p[3], [0]);
      b.quad(p[0], p[1], q[1], q[0], [0]);
    };
    wedge(-3.4, 0.12, 0.05, -1.2, 0.5, 0.2);
    wedge(-1.2, 0.5, 0.2, 1.5, 0.72, 0.3);
    wedge(1.5, 0.72, 0.3, 2.2, 0.5, 0.24);
    wedge(-0.6, 0.2, 0.05, 1.5, 0.34, 0.24, 0.42);
    wedge(0.5, 0.12, 0.12, 1.2, 0.2, 0.2, 0.82);
    wedge(0.72, 0.42, 0.03, 0.9, 0.42, 0.03, 0.94);
    for (const s of [-1, 1]) {
      wedge(-0.9, 0.08, 0.06, 2.0, 0.2, 0.2, -0.12, s * 1.05);
      wedge(0.1, 0.3, 0.03, 1.2, 0.36, 0.05, -0.08, s * 0.8);
      for (let k = 0; k < 4; k++) wedge(-0.8 + k * 0.55, 0.1, 0.09, -0.5 + k * 0.55, 0.1, 0.09, 0.02, s * (0.52 + k * 0.05));
    }
    const jet = (x, y, z, r) => {
      for (let k = 0; k < 10; k++) {
        const t0 = (k * Math.PI) / 5,
          t1 = ((k + 1) * Math.PI) / 5;
        b.tri([x, y, z], [x + Math.cos(t0) * r, y + Math.sin(t0) * r, z], [x + Math.cos(t1) * r, y + Math.sin(t1) * r, z], [1]);
      }
    };
    for (const s of [-1, 1]) {
      jet(s * 0.24, 0, 2.22, 0.18);
      jet(s * 1.05, -0.12, 2.02, 0.17);
    }
    const n = 7,
      a = new Float32Array(n * 4),
      c = new Float32Array(n * 2);
    const P = [
      [-24, 7, 0.1, 3.4],
      [30, 13, 0.32, 4.6],
      [-46, 19, 0.55, 8],
      [19, -7, 0.7, 2.6],
      [58, 5, 0.86, 9],
      [-17, -9, 0.45, 2.2],
      [-34, 2, 0.93, 3],
    ];
    P.forEach((q, i) => {
      a.set(q, i * 4);
      c.set([0.7 + 0.12 * ((i * 5) % 7), i], i * 2);
    });
    const VS = (
      MORE,
    ) => `in vec3 normal; in float ex; in vec4 i; in vec2 j; uniform float uTime; out highp vec3 vP; out vec3 vN; out highp vec3 vV; flat out float vX; out float vF;
      void main(){ float f=fract(i.z+uTime*.0105*j.x); float z=mix(26.,-170.,f); vec3 q=position; ${MORE} float r=.10*sin(uTime*.2+j.y*2.); mat2 m=mat2(cos(r),sin(r),-sin(r),cos(r)); q.xy=m*q.xy; vec3 n=normal; n.xy=m*n.xy; vec3 w=q*i.w+vec3(i.x,i.y+.6*sin(uTime*.17+j.y),z);
        vP=position; vN=n; vV=cameraPosition-w; vX=ex; vF=smoothstep(1.,.8,f)*smoothstep(0.,.05,f); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
    const g = instanced(b.build(), n);
    g.setAttribute('i', new InstancedBufferAttribute(a, 4));
    g.setAttribute('j', new InstancedBufferAttribute(c, 2));
    const u = {
      uTime: U.uTime,
      uKick: U.uKick,
      uRim: U.uRim,
      uAccA: U.uAccA,
      uAccB: U.uAccB,
      uSky: U.uSky,
      uPanel: { value: panelTexture() },
    };
    this.ships = new Mesh(
      g,
      mat(
        VS(''),
        `in highp vec3 vP; in vec3 vN; in highp vec3 vV; flat in float vX; in float vF; uniform float uKick; uniform vec3 uRim,uAccA,uAccB; uniform highp samplerCube uSky; uniform sampler2D uPanel;
      void main(){ vec3 n=normalize(vN),v=normalize(vV); vec3 a=abs(vN); highp vec2 q=a.x>.6?vP.zy:a.y>.6?vP.xz:vP.xy; vec3 t=texture(uPanel,q*.55).rgb; float l=max(0.,dot(n,normalize(vec3(-.25,.65,-.35)))); float fr=pow(1.-max(0.,dot(n,v)),3.);
        vec3 c=((vec3(.05,.052,.06)+uRim*.34*l)*(.4+1.1*t.r)+texture(uSky,reflect(-v,n)).rgb*(.12+.5*fr)+uRim*fr*.12)*t.g+mix(vec3(1.,.80,.50),uAccA,.35)*t.b*1.1; if(vX>.5) c=mix(uAccB,vec3(1.),.65)*(1.+.3*uKick); vec3 bg=texture(uSky,-v).rgb*.8; o=vec4(mix(bg,c,vF),1.); }`,
        u,
        { side: DoubleSide },
      ),
    );
    this.ships.frustumCulled = false;
    this.ships.renderOrder = 36;
    this.add(this.ships);
    // traînées des réacteurs
    const tb = new Builder(1);
    for (const [x, y, z, r] of [
      [-0.24, 0, 2.2, 0.17],
      [0.24, 0, 2.2, 0.17],
      [-1.05, -0.12, 2, 0.16],
      [1.05, -0.12, 2, 0.16],
    ])
      for (let k = 0; k < 3; k++) {
        const t = (k * Math.PI) / 3,
          cx = Math.cos(t) * r,
          cy = Math.sin(t) * r;
        tb.quad(
          [x - cx, y - cy, z],
          [x + cx, y + cy, z],
          [x + cx * 0.3, y + cy * 0.3, z + 3.4],
          [x - cx * 0.3, y - cy * 0.3, z + 3.4],
          [z],
        );
      }
    const tg = instanced(tb.build(), n);
    tg.setAttribute('i', g.getAttribute('i'));
    tg.setAttribute('j', g.getAttribute('j'));
    this.jets = new Mesh(
      tg,
      mat(
        VS(''),
        `in highp vec3 vP; in vec3 vN; in highp vec3 vV; flat in float vX; in float vF; uniform float uKick; uniform vec3 uAccB; void main(){ float k=clamp(1.-(vP.z-vX)/3.4,0.,1.); o=vec4((uAccB+vec3(.5)*k*k)*k*k*k*.34*(1.+.5*uKick)*vF,1.); }`,
        u,
        { side: DoubleSide, blending: AdditiveBlending, transparent: true, depthWrite: false },
      ),
    );
    this.jets.frustumCulled = false;
    this.jets.renderOrder = 109;
    this.add(this.jets);
  }

  buildDust() {
    // Traits de poussière qui défilent : c'est eux qui donnent la sensation de vitesse.
    const b = new Builder(1);
    b.quad([-1, 0, 0], [1, 0, 0], [1, 0, -1], [-1, 0, -1]);
    const n = 90,
      a = new Float32Array(n * 4);
    let s = 7;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) {
      const t = r() * 6.28,
        q = 3.4 + 7 * r();
      a.set([Math.cos(t) * q, 1.4 + Math.sin(t) * q * 0.8, r() * 60, r()], i * 4);
    }
    const g = instanced(b.build(), n);
    g.setAttribute('i', new InstancedBufferAttribute(a, 4));
    this.dustUni = {
      uTime: U.uTime,
      uGo: { value: 0 },
      uLen: { value: 0.6 },
      uAccA: U.uAccA,
      uAccB: U.uAccB,
      uAll: U.uAll,
      uFever: U.uFever,
      uShow: this.uni.uShow,
    };
    this.dust = new Mesh(
      g,
      mat(
        `in float ex; in vec4 i; uniform float uGo,uLen,uAll,uFever,uShow; uniform vec3 uAccA,uAccB; out vec3 vC; out float vS;
      void main(){ float z=mod(i.z+uGo*(.7+.6*i.w),60.)-54.; vec3 c=vec3(i.xy,z); vec3 dir=vec3(0.,0.,1.); vec3 side=normalize(cross(dir,cameraPosition-c)); vec3 w=c+side*position.x*(.006+.006*i.w)*(1.+uFever)+dir*position.z*uLen*(.6+i.w); 
        vS=-position.z; vC=mix(uAccA,mix(uAccB,vec3(1.),.4),i.w)*(.12+.5*uAll)*smoothstep(-54.,-30.,z)*uShow; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
        `in vec3 vC; in float vS; void main(){ float a=vS*(1.-vS)*4.; o=vec4(vC*a,1.); }`,
        this.dustUni,
        { blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide },
      ),
    );
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 110;
    this.add(this.dust);
  }

  // Cale le paysage sur le morceau : env = enveloppes calculées par l'analyse (50 valeurs par seconde).
  // still : décor immobile (confort). Les colonnes ne bougent plus, c'est l'onde qui les traverse.
  follow(env, t, dt, energy, still) {
    const pos = (t * LAND_V) / GAP,
      k0 = still ? pos : Math.floor(pos);
    this.uni.uScroll.value = still ? 0 : (pos - k0) * GAP;
    if (k0 !== this.k0) {
      this.k0 = k0;
      const w = this.wave,
        off = Math.round(1.2 / GAP);
      for (let i = 0; i < COLS; i++) {
        const sec = ((k0 + i - off) * GAP) / LAND_V,
          e = Math.round(sec * (env?.fps || 50));
        const ok = env && e >= 0 && e < env.low.length;
        w[i * 4] = ok ? env.low[e] : 0;
        w[i * 4 + 1] = ok ? env.mid[e] : 0;
        w[i * 4 + 2] = ok ? env.high[e] : 0;
        w[i * 4 + 3] = ok ? env.all[e] : 0;
      }
      this.waveTex.needsUpdate = true;
    }
    this.dustUni.uGo.value += still ? 0 : dt * (3 + 13 * energy * energy + 26 * U.uFever.value);
    this.dustUni.uLen.value = clamp(0.35 + 1.5 * energy + 3.5 * U.uFever.value, 0.3, 5);
  }
}
