// sabers.js — Les deux lames. Manche + lame + halo + traînée, le tout en 4 draw calls pour les deux mains.

import {
  Group,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  Matrix4,
  Vector3,
  Quaternion,
  AdditiveBlending,
  DoubleSide,
  DynamicDrawUsage,
} from '../../lib/three.min.js';
import { U, mat, clamp } from './core.js';
import { Builder, instanced } from './stage.js';

export const SABER_STYLES = ['Classique', 'Plasma', 'Cristal', 'Double', 'Flamme', 'Éclair', 'Pointillés'];

function tube(b, rings, sides, x) {
  // révolution d'un profil [z, rayon] autour de l'axe Z
  for (let i = 0; i < rings.length - 1; i++)
    for (let k = 0; k < sides; k++) {
      const a0 = ((k + 0.5) * 2 * Math.PI) / sides,
        a1 = ((k + 1.5) * 2 * Math.PI) / sides,
        [z0, r0, m0] = rings[i],
        [z1, r1] = rings[i + 1];
      const A = [Math.cos(a0) * r0, Math.sin(a0) * r0, z0],
        B = [Math.cos(a1) * r0, Math.sin(a1) * r0, z0],
        C = [Math.cos(a1) * r1, Math.sin(a1) * r1, z1],
        D = [Math.cos(a0) * r1, Math.sin(a0) * r1, z1];
      b.quad(B, A, D, C, [m0 ?? x]);
    }
}

const SEG = 30; // tronçons de traînée

export class Sabers extends Group {
  constructor() {
    super();
    this.M = [new Matrix4(), new Matrix4()];
    this.uni = {
      uM: { value: this.M },
      uLen: { value: 1 },
      uThick: { value: 1 },
      uGlow: { value: 1 },
      uStyle: { value: 0 },
      uOn: { value: [1, 1] },
      uHot: { value: [0, 0] },
      uColL: U.uColL,
      uColR: U.uColR,
      uTime: U.uTime,
      uKick: U.uKick,
      uFever: U.uFever,
      uRim: U.uRim,
      uSky: U.uSky,
      uTrail: { value: 1 },
    };
    const VC = `uniform mat4 uM[2]; uniform vec3 uColL,uColR; uniform float uLen,uThick,uOn[2],uHot[2]; flat out vec3 vC; flat out float vOn; flat out float vHot; `;
    const VI = `mat4 m=uM[gl_InstanceID]; vC=gl_InstanceID==0?uColL:uColR; vOn=uOn[gl_InstanceID]; vHot=uHot[gl_InstanceID]; `;

    const h = new Builder(1); // ex : 0 métal, 1 lumière
    tube(
      h,
      [
        [0.135, 0.004],
        [0.13, 0.017],
        [0.112, 0.019, 1],
        [0.106, 0.0165],
        [0.095, 0.0155],
        [0.02, 0.0155],
        [0.012, 0.0185, 1],
        [0.004, 0.0185],
        [-0.022, 0.0205],
        [-0.036, 0.0245],
        [-0.05, 0.0235],
        [-0.053, 0.016, 1],
        [-0.056, 0.008],
      ],
      8,
      0,
    );
    for (let i = 0; i < 5; i++)
      tube(
        h,
        [
          [0.088 - i * 0.0145, 0.0154],
          [0.086 - i * 0.0145, 0.0178],
          [0.079 - i * 0.0145, 0.0178],
          [0.077 - i * 0.0145, 0.0154],
        ],
        8,
        0,
      );
    this.hilts = new Mesh(
      instanced(h.build(), 2),
      mat(
        `in vec3 normal; in float ex; ${VC} out vec3 vN; out vec3 vV; out float vE; void main(){ ${VI} vec4 w=m*vec4(position,1.); vN=mat3(m)*normal; vV=cameraPosition-w.xyz; vE=ex; gl_Position=projectionMatrix*viewMatrix*w; if(vOn<.01) gl_Position=vec4(2.,2.,2.,1.); }`,
        `in vec3 vN; in vec3 vV; in float vE; flat in vec3 vC; flat in float vOn; flat in float vHot; uniform vec3 uRim; uniform highp samplerCube uSky; void main(){ vec3 n=normalize(vN),v=normalize(vV); float l=max(0.,dot(n,normalize(vec3(-.3,.85,.4)))); vec3 r=reflect(-v,n); float sp=pow(max(0.,r.y*.6+.4),6.); vec3 c=vec3(.05,.052,.06)+vec3(.30,.31,.34)*l+vec3(.9)*sp*.30+texture(uSky,r).rgb*.75+vC*vOn*.10+uRim*pow(1.-max(0.,dot(n,v)),3.)*.5; o=vec4(mix(c,vC*1.1+.15,vE),1.); }`,
        this.uni,
      ),
    );
    this.hilts.frustumCulled = false;
    this.hilts.renderOrder = 2;
    this.add(this.hilts);

    const c = new Builder(1);
    tube(
      c,
      [
        [-0.05, 0.0092],
        [-0.965, 0.0088],
        [-0.99, 0.006],
        [-1.0, 0.001],
      ],
      8,
      0,
    );
    this.cores = new Mesh(
      instanced(c.build(), 2),
      mat(
        `in vec3 normal; in float ex; ${VC} uniform float uStyle; void main(){ ${VI} vec3 p=position; p.xy*=uThick; p.z=-.05+(p.z+.05)*uLen*vOn; vec4 w=m*vec4(p,1.); gl_Position=projectionMatrix*viewMatrix*w; if(vOn<.01||uStyle>2.5) gl_Position=vec4(2.,2.,2.,1.); }`,
        `flat in vec3 vC; flat in float vOn; flat in float vHot; void main(){ o=vec4(mix(vC,vec3(1.),.80+.2*vHot),1.); }`,
        this.uni,
      ),
    );
    this.cores.frustumCulled = false;
    this.cores.renderOrder = 3;
    this.add(this.cores);

    // Halo : un ruban toujours tourné vers l'œil, coloré par la distance à l'axe de la lame.
    const g = new BufferGeometry(),
      gp = [],
      gi = [],
      G = 10;
    for (let i = 0; i <= G; i++) gp.push(-1, i / G, 0, 1, i / G, 0);
    for (let i = 0; i < G; i++) gi.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setAttribute('position', new BufferAttribute(new Float32Array(gp), 3));
    g.setIndex(gi);
    this.glow = new Mesh(
      instanced(g, 2),
      mat(
        `${VC} uniform float uGlow; out highp vec2 vP; flat out float vL; void main(){ ${VI} float L=.95*uLen*vOn, W=.17; vec3 a=(m*vec4(0.,0.,-.05,1.)).xyz, ax=normalize(mat3(m)*vec3(0.,0.,-1.)); float s=mix(-.09,L+.09,position.y); vec3 c=a+ax*s; vec3 sd=normalize(cross(ax,cameraPosition-c)+1e-5); vP=vec2(position.x*W,s); vL=L; gl_Position=projectionMatrix*viewMatrix*vec4(c+sd*position.x*W,1.); if(vOn<.01) gl_Position=vec4(2.,2.,2.,1.); }`,
        `in highp vec2 vP; flat in float vL; flat in vec3 vC; flat in float vOn; flat in float vHot; uniform highp float uTime; uniform float uStyle,uGlow,uThick,uFever,uKick;
      float h(highp float n){ return fract(sin(n)*43758.5); } float ns(highp float x){ highp float i=floor(x); float f=fract(x); f=f*f*(3.-2.*f); return mix(h(i),h(i+1.),f); }
      void main(){ highp float s=vP.y, x=vP.x; float r=.0092*uThick; float amp=1.; highp float t=uTime; float cs=clamp(s,0.,vL); float cut=0.; 
        if(uStyle<.5){} else if(uStyle<1.5){ r*=1.1+.75*(ns(s*26.-t*17.)-.35); amp=.85+.5*ns(s*40.+t*23.); }
        else if(uStyle<2.5){ float k=fract(s*15.); r*=1.25-.5*abs(k-.5); amp=.7+.9*step(.86,ns(s*60.+floor(t*12.)*7.)); }
        else if(uStyle<3.5){ x=abs(x)-.0135*uThick; r*=.55; }
        else if(uStyle<4.5){ float g=s/vL; x+=(ns(s*14.-t*13.)-.5)*.055*g; r*=mix(1.9,.35,g)*(1.+.7*(ns(s*31.-t*24.)-.5)); amp=.9+.4*ns(s*20.-t*20.); }
        else if(uStyle<5.5){ highp float k=floor(t*26.); highp float q=s*17.; x+=(mix(h(floor(q)+k*3.1),h(floor(q)+1.+k*3.1),fract(q))-.5)*.045; r*=.5; amp=1.15; }
        else { float k=fract(s*11.-t*2.2); cut=smoothstep(.62,.66,k)*(1.-smoothstep(.96,1.,k)); }
        float d=length(vec2(x,s-cs)); float e=max(0.,d-r); vec3 col=mix(vC,vec3(1.,.80,.36),uFever*.55);
        float g1=exp(-e*62.), g2=exp(-e*24.), g3=exp(-e*10.5); float edge=smoothstep(.17,.06,abs(vP.x))*smoothstep(-.09,-.02,s)*smoothstep(vL+.09,vL+.03,s);
        vec3 c=col*(g1*.95+g2*.30*uGlow*(1.+.25*uKick)+g3*.17*uGlow+vHot*g2*.6)*amp; c+=vec3(1.)*smoothstep(r,r*.35,d)*.95; c*=1.-cut; o=vec4(c*edge,1.); }`,
        this.uni,
        { blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide },
      ),
    );
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 120;
    this.add(this.glow);

    // Traînées : la surface balayée par la lame ces dernières millisecondes.
    const n = (SEG + 1) * 2 * 2,
      t = new BufferGeometry();
    this.tp = new Float32Array(n * 3);
    this.ta = new Float32Array(n * 3);
    t.setAttribute('position', new BufferAttribute(this.tp, 3).setUsage(DynamicDrawUsage));
    t.setAttribute('a', new BufferAttribute(this.ta, 3).setUsage(DynamicDrawUsage));
    const ti = [];
    for (let k = 0; k < 2; k++)
      for (let i = 0; i < SEG; i++) {
        const q = (k * (SEG + 1) + i) * 2;
        ti.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    t.setIndex(ti);
    this.trail = new Mesh(
      t,
      mat(
        `in vec3 a; uniform vec3 uColL,uColR; out vec3 vA; flat out vec3 vC; void main(){ vA=a; vC=a.z<.5?uColL:uColR; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
        `in vec3 vA; flat in vec3 vC; uniform float uTrail,uFever; void main(){ float k=1.-vA.x; float s=vA.y; vec3 c=mix(vC,vec3(1.,.8,.4),uFever*.5); float e=k*k*(.10+.55*s*s*s)+pow(k,5.)*smoothstep(.80,1.,s)*.6; o=vec4((c+vec3(.35)*pow(k,8.)*s)*e*uTrail,1.); }`,
        this.uni,
        { blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide },
      ),
    );
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 118;
    this.add(this.trail);

    this.hist = [[], []]; // historique : {t, b (base), e (pointe), d (direction)}
    this.window = 0.09;
    this.state = [0, 1].map(() => ({
      on: 1,
      base: new Vector3(),
      tip: new Vector3(),
      pBase: new Vector3(),
      pTip: new Vector3(),
      dir: new Vector3(0, 0, -1),
      vel: new Vector3(),
      speed: 0,
      fresh: true,
      hot: 0,
    }));
    this.v = new Vector3();
    this.one = new Vector3(1, 1, 1);
  }

  // Place une lame. pos/quat = la main ; la lame part vers -Z.
  set(i, pos, quat, dt, time) {
    const s = this.state[i],
      L = this.uni.uLen.value;
    s.pBase.copy(s.base);
    s.pTip.copy(s.tip);
    this.M[i].compose(pos, quat, this.one);
    s.dir.set(0, 0, -1).applyQuaternion(quat);
    s.base.copy(pos).addScaledVector(s.dir, 0.05);
    s.tip.copy(pos).addScaledVector(s.dir, 0.05 + 0.95 * L);
    if (s.fresh) {
      s.pBase.copy(s.base);
      s.pTip.copy(s.tip);
      s.fresh = false;
      this.hist[i].length = 0;
    }
    const d = Math.max(dt, 1 / 240);
    s.vel.copy(s.tip).sub(s.pTip).divideScalar(d);
    s.speed = s.vel.length();
    const H = this.hist[i];
    const e = H.length >= 40 ? H.pop() : { t: 0, b: new Vector3(), e: new Vector3(), d: new Vector3() }; // on recycle la plus vieille entrée
    e.t = time;
    e.b.copy(s.base);
    e.e.copy(s.tip);
    e.d.copy(s.dir);
    H.unshift(e);
  }

  update(time, dt) {
    for (let i = 0; i < 2; i++) {
      const s = this.state[i];
      s.hot = Math.max(0, s.hot - dt * 5);
      this.uni.uHot.value[i] = s.hot;
      this.uni.uOn.value[i] = s.on;
      const glow = s.on * (0.55 + 1.6 * s.hot) * this.uni.uGlow.value; // la lame éclaire la piste, encore plus au moment d'une coupe
      U.uBladeA.value[i].set(s.base.x, s.base.y, s.base.z, glow);
      U.uBladeB.value[i].set(s.tip.x, s.tip.y, s.tip.z, glow);
    }
    let k = 0;
    const P = this.tp,
      A = this.ta;
    for (let i = 0; i < 2; i++) {
      const H = this.hist[i],
        show = this.state[i].on > 0.5 && this.uni.uTrail.value > 0.01 && H.length > 1,
        oldest = show ? H[H.length - 1].t : 0;
      let q = 0;
      for (let j = 0; j <= SEG; j++, k += 6) {
        // On rééchantillonne l'historique à pas de temps régulier, en arrondissant les angles entre deux images (Catmull-Rom).
        let age = j / SEG;
        const target = time - age * this.window;
        if (!show) {
          P[k + 1] = P[k + 4] = -9;
          age = 1;
        } else {
          while (q < H.length - 2 && H[q + 1].t > target) q++;
          const a = H[q],
            b = H[q + 1],
            p = H[q ? q - 1 : 0],
            n = H[Math.min(H.length - 1, q + 2)],
            f = a.t > b.t ? clamp((a.t - target) / (a.t - b.t), 0, 1) : 0,
            f2 = f * f,
            f3 = f2 * f;
          const w0 = 0.5 * (-f + 2 * f2 - f3),
            w1 = 0.5 * (2 - 5 * f2 + 3 * f3),
            w2 = 0.5 * (f + 4 * f2 - 3 * f3),
            w3 = 0.5 * (f3 - f2);
          const ex = p.e.x * w0 + a.e.x * w1 + b.e.x * w2 + n.e.x * w3,
            ey = p.e.y * w0 + a.e.y * w1 + b.e.y * w2 + n.e.y * w3,
            ez = p.e.z * w0 + a.e.z * w1 + b.e.z * w2 + n.e.z * w3;
          const bx = p.b.x * w0 + a.b.x * w1 + b.b.x * w2 + n.b.x * w3,
            by = p.b.y * w0 + a.b.y * w1 + b.b.y * w2 + n.b.y * w3,
            bz = p.b.z * w0 + a.b.z * w1 + b.b.z * w2 + n.b.z * w3;
          P[k] = bx + (ex - bx) * 0.12;
          P[k + 1] = by + (ey - by) * 0.12;
          P[k + 2] = bz + (ez - bz) * 0.12;
          P[k + 3] = ex;
          P[k + 4] = ey;
          P[k + 5] = ez;
          if (target < oldest) age = 1;
        }
        A[k] = A[k + 3] = age;
        A[k + 1] = 0;
        A[k + 4] = 1;
        A[k + 2] = A[k + 5] = i;
      }
    }
    this.trail.geometry.attributes.position.needsUpdate = true;
    this.trail.geometry.attributes.a.needsUpdate = true;
  }

  // Angle parcouru par la lame avant (ou après) un instant, dans le plan du coup : c'est l'ampleur du geste.
  sweep(i, from, to, normal) {
    const H = this.hist[i];
    let sum = 0;
    const c = this.v;
    for (let k = 0; k < H.length - 1; k++) {
      if (H[k].t > to + 1e-4) continue;
      if (H[k + 1].t < from) break;
      c.crossVectors(H[k + 1].d, H[k].d);
      const s = c.dot(normal);
      if (s <= 0.0005) {
        if (sum > 0.05) break;
        else continue;
      }
      sum += Math.asin(clamp(c.length(), 0, 1));
    }
    return sum;
  }
}
