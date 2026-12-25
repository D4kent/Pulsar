// blocks.js — Tout ce qui arrive vers toi : blocs, mines, murs, rubans… et les morceaux de blocs tranchés.
// Chaque famille d'objets = 1 draw call grâce à l'instancing.

import {
  Group,
  Mesh,
  InstancedBufferAttribute,
  IcosahedronGeometry,
  DynamicDrawUsage,
  DoubleSide,
  FrontSide,
  AdditiveBlending,
  Vector3,
  Quaternion,
  BufferGeometry,
  BufferAttribute,
  PlaneGeometry,
} from '../../lib/three.min.js';
import { U, mat, clamp, MIRROR } from './core.js';
import { Builder, instanced, HIT_Z } from './stage.js';
import { DX, DY, ANY } from '../audio/mapper.js';

export const SIZE = 0.42;

// Ajoute une facette en l'orientant vers l'extérieur (sinon elle est invisible : c'est le "face culling").
function out(b, P, x) {
  const [A, B, C] = P,
    u = B.map((v, i) => v - A[i]),
    w = C.map((v, i) => v - A[i]);
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  if (n[0] * A[0] + n[1] * A[1] + n[2] * A[2] < 0) P = [...P].reverse();
  if (P.length === 4) b.quad(...P, x);
  else b.tri(...P, x);
}

// Cube aux arêtes taillées, comme une pierre. sub = nombre de découpes par face (il en faut pour les débris).
function gem(sub = 1, c = 0.1) {
  const b = new Builder(2),
    h = 0.5,
    k = h - c;
  const ax = [
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [-1, 0, 0],
      [0, 1, 0],
      [0, 0, -1],
    ],
    [
      [0, 0, -1],
      [0, 1, 0],
      [1, 0, 0],
    ],
    [
      [0, 0, 1],
      [0, 1, 0],
      [-1, 0, 0],
    ],
    [
      [1, 0, 0],
      [0, 0, -1],
      [0, 1, 0],
    ],
    [
      [1, 0, 0],
      [0, 0, 1],
      [0, -1, 0],
    ],
  ];
  const P = (a, u, v, w) => [0, 1, 2].map((i) => a[0][i] * u + a[1][i] * v + a[2][i] * w);
  ax.forEach((a, f) => {
    // les 6 faces (la première regarde le joueur)
    for (let i = 0; i < sub; i++)
      for (let j = 0; j < sub; j++) {
        const u0 = -k + (2 * k * i) / sub,
          u1 = -k + (2 * k * (i + 1)) / sub,
          v0 = -k + (2 * k * j) / sub,
          v1 = -k + (2 * k * (j + 1)) / sub;
        b.quad(P(a, u0, v0, h), P(a, u1, v0, h), P(a, u1, v1, h), P(a, u0, v1, h), [0, f === 0 ? 1 : 0]);
      }
  });
  const S = [-1, 1];
  for (let axis = 0; axis < 3; axis++)
    for (const s of S)
      for (const t of S)
        for (let i = 0; i < sub; i++) {
          // 12 arêtes
          const p0 = -k + (2 * k * i) / sub,
            p1 = -k + (2 * k * (i + 1)) / sub,
            o1 = (axis + 1) % 3,
            o2 = (axis + 2) % 3;
          const mk = (p, q, r) => {
            const v = [0, 0, 0];
            v[axis] = p;
            v[o1] = q;
            v[o2] = r;
            return v;
          };
          const A = mk(p0, s * h, t * k),
            B = mk(p1, s * h, t * k),
            C = mk(p1, s * k, t * h),
            D = mk(p0, s * k, t * h);
          out(b, [A, B, C, D], [1, 0]);
        }
  for (const x of S)
    for (const y of S)
      for (const z of S) {
        // 8 coins
        const A = [x * h, y * k, z * k],
          B = [x * k, y * h, z * k],
          C = [x * k, y * k, z * h];
        out(b, [A, B, C], [1, 0]);
      }
  return b.build();
}

function dyn(g, name, n, size) {
  const at = new InstancedBufferAttribute(new Float32Array(n * size), size);
  at.setUsage(DynamicDrawUsage);
  g.setAttribute(name, at);
  return at;
}
function push(at, count) {
  at.clearUpdateRanges();
  at.addUpdateRange(0, count * at.itemSize);
  at.needsUpdate = true;
}

const BODY = `
vec3 blockColor(float hand, vec3 cL, vec3 cR, float fever, float t, float seed){ vec3 c=hand<.5?cL:cR; vec3 f=.55+.45*cos(6.2831*(t*.45+seed*.17+vec3(0.,.33,.67))); return mix(c,mix(vec3(1.,.66,.14),f,.42),fever); }
`;

const ROTM = `mat3 turn(float a, float x, float y){ float s=sin(a),k=cos(a),cx=cos(x),sx=sin(x),cy=cos(y),sy=sin(y); return mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy)*mat3(1.,0.,0.,0.,cx,sx,0.,-sx,cx)*mat3(k,s,0.,-s,k,0.,0.,0.,1.); }`;

export class Blocks extends Group {
  constructor() {
    super();
    this.cap = 96;
    const col = { uColL: U.uColL, uColR: U.uColR, uTime: U.uTime, uKick: U.uKick, uFever: U.uFever, uRim: U.uRim, uSky: U.uSky };
    this.look = { uGlyph: { value: 1 }, uGhost: { value: 0 } };

    // --- blocs
    const g = instanced(gem(1), 0);
    this.a = dyn(g, 'a', this.cap, 4);
    this.b = dyn(g, 'b', this.cap, 4);
    this.c = dyn(g, 'c', this.cap, 4);
    this.notes = new Mesh(
      g,
      mat(
        `in vec3 normal; in vec2 ex; in vec4 a; in vec4 b; in vec4 c; uniform float uTime,uFever; uniform vec3 uColL,uColR; out vec3 vN; out highp vec3 vV; out highp vec3 vL; out highp vec3 vP; flat out vec4 vB; flat out vec4 vC; flat out vec3 vCol; flat out vec2 vX; ${BODY}
      ${ROTM}
      void main(){ mat3 m=turn(a.w,c.x,c.y);
        vec3 w=m*(position*b.w)+a.xyz; vN=m*normal; vV=cameraPosition-w; vL=vV*m; vP=position; vB=b; vC=c; vX=ex; vCol=blockColor(b.x,uColL,uColR,uFever,uTime,a.x+a.y); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
        `in vec3 vN; in highp vec3 vV; in highp vec3 vL; in highp vec3 vP; flat in vec4 vB; flat in vec4 vC; flat in vec3 vCol; flat in vec2 vX; uniform highp float uTime; uniform float uKick,uGlyph; uniform vec3 uRim; uniform highp samplerCube uSky;
      float seg(highp vec2 p, vec2 a, vec2 b){ highp vec2 q=p-a, r=b-a; return length(q-r*clamp(dot(q,r)/dot(r,r),0.,1.)); }
      float glyph(highp vec2 q, float any){ if(any>.5){ float r=length(q); return min(abs(r-.185)-.036,r-.060); } highp vec2 p=vec2(abs(q.x),q.y); float run=.55+.45*sin(uTime*9.+3.); return min(seg(p,vec2(0.,-.235),vec2(.255,.005))-.052,seg(p,vec2(0.,.020),vec2(.185,.195))-.028+.012*(1.-run)); }
      void main(){
        if(vB.z<.99){ highp ivec2 q=ivec2(gl_FragCoord.xy)&3; float d=float((q.x*2+q.y*5+((q.x^q.y)&1)*7)%16)/16.; if(d>=vB.z) discard; }
        vec3 n=normalize(vN), v=normalize(vV); float nv=max(0.,dot(n,v)); float l=.5+.5*dot(n,normalize(vec3(-.35,.75,.55))); float fr=pow(1.-nv,3.);
        vec3 env=texture(uSky,reflect(-v,n)).rgb;                       // le ciel se reflète dans le bloc
        vec3 hi=mix(vCol,vec3(1.,.80,.34),vC.z); vec3 c;
        if(vX.x>.5){ c=mix(hi,vec3(1.),.24)*(.62+.46*l)+hi*.16*uKick+env*(.35+.9*fr); }
        else { c=vCol*(.13+.22*l*l)+env*(.16+.95*fr)+vCol*fr*.45;       // carrosserie : verre teinté
          if(vX.y>.5){                                                  // face avant : vitre, avec du relief derrière
            highp vec2 k=vL.xy/max(vL.z,.12); highp vec2 p1=vP.xy-k*.035, p2=vP.xy-k*.17, p3=vP.xy-k*.34;
            float r=length(p3); c=vCol*(.10+.34*exp(-r*r*9.)*(1.+.7*uKick));                                  // cœur d'énergie, au fond
            highp vec2 g=abs(fract(p2*7.+.5)-.5); float ln=smoothstep(.09,.0,min(g.x,g.y)); c+=vCol*ln*.17*smoothstep(.52,.30,max(abs(p2.x),abs(p2.y)));  // grille holographique
            float dS=glyph(p2,vB.y); c+=hi*smoothstep(.05,-.02,dS)*.20*uGlyph;                                 // écho de la flèche, en profondeur
            float d=glyph(p1,vB.y), aa=.014; c+=hi*exp(-max(d,0.)*13.)*.62*uGlyph; c=mix(c,mix(vec3(1.,.985,.95),vec3(1.,.90,.55),vC.z),smoothstep(aa,-aa,d)*uGlyph);
            float gl=smoothstep(.10,.0,abs(vP.x*.8+vP.y-.34)); c+=env*(.10+.5*fr)+vec3(.10)*gl; }                // reflet de la vitre
        }
        c+=uRim*fr*.12; c=mix(c,vec3(1.),vC.w); o=vec4(c,1.); }`,
        { ...col, ...this.look },
      ),
    );
    this.notes.frustumCulled = false;
    this.notes.renderOrder = 5;
    this.add(this.notes);

    // Reflet des blocs sur la piste
    this.mirror = new Mesh(
      g,
      mat(
        `in vec3 normal; in vec2 ex; in vec4 a; in vec4 b; in vec4 c; uniform float uTime,uFever; uniform vec3 uColL,uColR; out highp vec3 vW; out vec3 vK; out highp vec2 vP; flat out vec2 vX; flat out float vA; ${BODY} ${ROTM} ${MIRROR}
      void main(){ mat3 m=turn(a.w,c.x,c.y); vec3 w=m*(position*b.w)+a.xyz; float h=w.y; w.y=-w.y-.004; vW=w; vP=position.xy; vX=ex; vA=b.y; vec3 k=mix(blockColor(b.x,uColL,uColR,uFever,uTime,a.x+a.y),vec3(1.,.80,.34),c.z); vK=k*(ex.x>.5?1.05:.20)*b.z*exp(-max(h,0.)*.85); gl_Position=mirrorPos(w); if(a.z>-.35||a.y<.1) gl_Position=vec4(3.,3.,3.,1.); }`,
        `in highp vec3 vW; in vec3 vK; in highp vec2 vP; flat in vec2 vX; flat in float vA; void main(){ highp vec3 e=vW-cameraPosition; highp vec3 h=cameraPosition+e*(cameraPosition.y/-e.y); if(abs(h.x)>1.36) discard; float gz=1.-abs(normalize(e).y); vec3 c=vK; if(vX.y>.5) c+=vK*2.6*exp(-dot(vP,vP)*14.); o=vec4(c*(.22+1.15*gz*gz),1.); }`.replace(
          'void main',
          'uniform highp vec3 cameraPosition; void main',
        ),
        col,
        { blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide },
      ),
    );
    this.mirror.frustumCulled = false;
    this.mirror.renderOrder = 95;
    this.add(this.mirror);

    // Halo lumineux derrière chaque bloc : l'effet "bloom" (débordement de lumière) sans son coût énorme en VR
    const hg = instanced(new PlaneGeometry(2, 2), 0);
    hg.setAttribute('a', this.a);
    hg.setAttribute('b', this.b);
    hg.setAttribute('c', this.c);
    this.halo = new Mesh(
      hg,
      mat(
        `in vec4 a; in vec4 b; in vec4 c; uniform float uTime,uFever,uKick; uniform vec3 uColL,uColR; out vec2 vP; flat out vec3 vK; ${BODY}
      void main(){ vec3 e=normalize(a.xyz-cameraPosition); vec3 p=a.xyz+e*b.w*.55; vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); vP=position.xy; float near=smoothstep(-.6,-2.6,a.z); vK=mix(blockColor(b.x,uColL,uColR,uFever,uTime,a.x+a.y),vec3(1.,.72,.25),c.z)*(.40+.28*uKick+.35*c.z)*b.z*(.25+.75*near); gl_Position=projectionMatrix*viewMatrix*vec4(p+(r*position.x+u*position.y)*b.w*1.45,1.); }`,
        `in vec2 vP; flat in vec3 vK; void main(){ float r=length(vP); float k=max(0.,1.-r); o=vec4(vK*k*k,1.); }`,
        { ...col, uKick: U.uKick },
        { blending: AdditiveBlending, transparent: true, depthWrite: false },
      ),
    );
    this.halo.frustumCulled = false;
    this.halo.renderOrder = 101;
    this.add(this.halo);

    // --- mines : boules de pics
    const ico = new IcosahedronGeometry(0.5, 0),
      p = ico.attributes.position,
      mb = new Builder(1);
    for (let i = 0; i < p.count; i += 3) {
      const v = [0, 1, 2].map((q) => [p.getX(i + q), p.getY(i + q), p.getZ(i + q)]);
      const m = [0, 1, 2].map((q) => [0, 1, 2].map((d) => (v[q][d] + v[(q + 1) % 3][d]) * 0.5 * 0.86));
      mb.tri(m[0], m[1], m[2], [1]);
      for (let q = 0; q < 3; q++)
        mb.tri(
          v[q].map((x) => x * 1.42),
          m[q],
          m[(q + 2) % 3],
          [0],
        );
    }
    const mg = instanced(mb.build(), 0);
    this.ma = dyn(mg, 'a', 32, 4);
    this.mines = new Mesh(
      mg,
      mat(
        `in vec3 normal; in float ex; in vec4 a; uniform float uTime; out vec3 vN; out vec3 vV; out float vE; flat out float vS; void main(){ float t=uTime*1.3+a.w; vec3 k=normalize(vec3(.3,1.,.4+.3*sin(a.w))); float c=cos(t),s=sin(t); vec3 p=position*${(SIZE * 0.94).toFixed(3)}; p=p*c+cross(k,p)*s+k*dot(k,p)*(1.-c); vec3 n=normal*c+cross(k,normal)*s+k*dot(k,normal)*(1.-c); vec3 w=p+a.xyz; vN=n; vV=cameraPosition-w; vE=ex; vS=length(position); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
        `in vec3 vN; in vec3 vV; in float vE; flat in float vS; uniform float uTime,uKick; uniform vec3 uRim; void main(){ vec3 n=normalize(vN),v=normalize(vV); float l=max(0.,dot(n,normalize(vec3(-.3,.8,.5)))); float fr=pow(1.-max(0.,dot(n,v)),3.); float p=.65+.35*sin(uTime*7.); vec3 c=vec3(.055,.05,.06)+vec3(.34,.32,.36)*l*l+uRim*fr*.35; c=mix(c,vec3(1.,.13,.07)*(p+.35*uKick)+vec3(1.,.5,.2)*fr*.4,vE); o=vec4(c,1.); }`,
        { uTime: U.uTime, uKick: U.uKick, uRim: U.uRim },
      ),
    );
    this.mines.frustumCulled = false;
    this.mines.renderOrder = 6;
    this.add(this.mines);

    // --- murs d'énergie
    const wb = new Builder();
    wb.box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5);
    const wg = instanced(wb.build(), 0);
    this.wa = dyn(wg, 'a', 12, 4);
    this.wb = dyn(wg, 'b', 12, 3);
    this.walls = new Mesh(
      wg,
      mat(
        `in vec3 normal; in vec4 a; in vec3 b; out highp vec3 vP; out vec3 vN; flat out vec3 vB; flat out float vA; void main(){ vP=position*b; vN=normal; vB=b; vA=a.w; gl_Position=projectionMatrix*viewMatrix*vec4(vP+a.xyz,1.); }`,
        `in highp vec3 vP; in vec3 vN; flat in vec3 vB; flat in float vA; uniform highp float uTime; uniform float uKick; 
      void main(){ vec3 e=vB*.5-abs(vP); vec3 an=abs(vN); vec2 d=an.x>.5?e.yz:an.y>.5?e.xz:e.xy; float m=min(d.x,d.y); highp vec2 q=an.x>.5?vP.yz:an.y>.5?vP.xz:vP.xy; 
        float ed=smoothstep(.030,.012,m); float gl=exp(-m*7.); highp float s=fract((q.x+q.y)*1.7-uTime*.55); float st=smoothstep(.0,.06,s)*smoothstep(.5,.44,s);
        vec3 c=vec3(.80,.22,1.); float al=(.13+.13*st+.38*gl+.10*uKick); vec3 k=mix(c*(.55+.5*st),vec3(1.,.86,1.),ed); o=vec4(k,min(1.,(al+ed))*vA); }`,
        { uTime: U.uTime, uKick: U.uKick },
        { transparent: true, depthWrite: false },
      ),
    );
    this.walls.frustumCulled = false;
    this.walls.renderOrder = 100;
    this.add(this.walls);

    // --- rubans de plasma
    const SEG = 44,
      rp = [],
      idx = [];
    for (let i = 0; i <= SEG; i++) rp.push(-1, i / SEG, 0, 1, i / SEG, 0);
    for (let i = 0; i < SEG; i++) {
      const q = i * 2;
      idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
    const rg0 = new BufferGeometry();
    rg0.setAttribute('position', new BufferAttribute(new Float32Array(rp), 3));
    rg0.setIndex(idx);
    const rg = instanced(rg0, 0);
    this.ra = dyn(rg, 'a', 8, 4);
    this.rb = dyn(rg, 'b', 8, 4);
    this.rc = dyn(rg, 'c', 8, 4);
    this.ribUni = { uV: { value: 10 }, uReach: { value: 10 } };
    this.ribbons = new Mesh(
      rg,
      mat(
        `in vec4 a; in vec4 b; in vec4 c; uniform float uV,uReach; uniform vec3 uColL,uColR; out vec2 vU; out float vF; flat out vec3 vC; flat out float vH; out float vT;
      vec3 path(float u){ float e=u*u*(3.-2.*u); vec2 d=b.xy-a.xy; vec2 p=mix(a.xy,b.xy,e)+vec2(c.x*.35,abs(c.x)*.12)*sin(3.14159*u); return vec3(p,${HIT_Z.toFixed(2)}-uV*(a.z+(a.w-a.z)*u)); }
      void main(){ float u=position.y; vec3 p=path(u), q=path(min(1.,u+.02)), r=path(max(0.,u-.02)); vec3 t=normalize(q-r+vec3(0.,0.,1e-4)); vec3 s=normalize(cross(t,cameraPosition-p)); float w=.085+.03*b.w; vec3 x=p+s*position.x*w; vU=vec2(position.x,u); vT=p.z; vF=smoothstep(-uReach-2.,-uReach+2.,p.z)*smoothstep(.15,-.35,p.z); vC=b.z<.5?uColL:uColR; vH=b.w; gl_Position=projectionMatrix*viewMatrix*vec4(x,1.); }`,
        `in vec2 vU; in float vF; flat in vec3 vC; flat in float vH; in highp float vT; uniform highp float uTime; void main(){ float x=abs(vU.x); float core=smoothstep(.34,.0,x); float edge=smoothstep(.16,.0,abs(x-.84)); float fl=.6+.4*sin(vT*9.+uTime*22.); vec3 c=vC*(.30*(1.-x)+.62*edge+core*(.35+.35*fl))+vec3(1.)*core*core*(.16+.75*vH); o=vec4(c*vF*(.85+.7*vH),1.); }`,
        { uColL: U.uColL, uColR: U.uColR, uTime: U.uTime, ...this.ribUni },
        { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide },
      ),
    );
    this.ribbons.frustumCulled = false;
    this.ribbons.renderOrder = 104;
    this.add(this.ribbons);

    // --- débris : deux moitiés par bloc tranché
    this.dcap = 48;
    const dg = instanced(gem(4), 0);
    this.da = dyn(dg, 'a', this.dcap, 4);
    this.dq = dyn(dg, 'q', this.dcap, 4);
    this.dp = dyn(dg, 'pl', this.dcap, 4);
    this.dc = dyn(dg, 'c', this.dcap, 4);
    this.debris = new Mesh(
      dg,
      mat(
        `in vec3 normal; in vec2 ex; in vec4 a; in vec4 q; in vec4 pl; in vec4 c; out vec3 vN; out vec3 vV; out float vK; out float vE; out highp vec3 vQ; flat out vec4 vC;
      vec3 rot(vec4 q, vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
      void main(){ vec3 p=position; vec3 n=normal; float d=dot(p,pl.xyz)-pl.w; vK=0.; 
        if(d>0.){ p-=pl.xyz*d; n=pl.xyz; vK=1.; } // les points du mauvais côté sont plaqués sur le plan de coupe : la tranche se referme toute seule
        vQ=p; vec3 w=rot(q,p*a.w)+a.xyz; vN=rot(q,n); vV=cameraPosition-w; vE=ex.x; vC=c; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
        `in vec3 vN; in vec3 vV; in float vK; in float vE; in highp vec3 vQ; flat in vec4 vC; uniform highp samplerCube uSky; void main(){ vec3 n=normalize(vN); vec3 env=texture(uSky,reflect(-normalize(vV),n)).rgb; float l=.5+.5*dot(n,normalize(vec3(-.35,.75,.55))); float fr=pow(1.-max(0.,dot(n,normalize(vV))),3.); float age=vC.w; vec3 c=vC.rgb*(.18+.42*l*l+fr*.5)+vC.rgb*vE*.35*(1.-age); c+=env*(.30+.6*fr); float k=smoothstep(.85,1.,vK); highp vec3 gq=abs(fract(vQ*6.)-.5); float cell=smoothstep(.12,.02,min(gq.x,min(gq.y,gq.z))); float heat=smoothstep(.30,.56,max(abs(vQ.x),max(abs(vQ.y),abs(vQ.z)))); float k0=1.-age; vec3 hot=mix(vC.rgb,vec3(1.,.97,.9),.42*k0*k0*k0*k0); c=mix(c,(hot*(.30+.55*heat+.38*cell)+vec3(1.,.8,.5)*heat*heat*k0*.35+env*.25)*(1.-.45*age),k); o=vec4(c,1.); }`,
        { uSky: U.uSky },
        { side: DoubleSide },
      ),
    );
    this.debris.frustumCulled = false;
    this.debris.renderOrder = 7;
    this.add(this.debris);
    this.pieces = [];
    this.tmpV = new Vector3();
    this.tmpQ = new Quaternion();
  }

  begin() {
    this.n = 0;
    this.m = 0;
    this.w = 0;
    this.r = 0;
  }

  // hand : 0 gauche, 1 droite ; dir : 0-7 ou 8 (n'importe) ; alpha : 1 = visible
  note(x, y, z, angle, hand, any, alpha, scale, tiltX, tiltY, gold, flash) {
    if (this.n >= this.cap) return;
    const i = this.n++ * 4;
    const A = this.a.array,
      B = this.b.array,
      C = this.c.array;
    A[i] = x;
    A[i + 1] = y;
    A[i + 2] = z;
    A[i + 3] = angle;
    B[i] = hand;
    B[i + 1] = any;
    B[i + 2] = alpha;
    B[i + 3] = scale;
    C[i] = tiltX;
    C[i + 1] = tiltY;
    C[i + 2] = gold;
    C[i + 3] = flash;
  }
  mine(x, y, z, seed) {
    if (this.m >= 32) return;
    const i = this.m++ * 4,
      A = this.ma.array;
    A[i] = x;
    A[i + 1] = y;
    A[i + 2] = z;
    A[i + 3] = seed;
  }
  wall(x, y, z, sx, sy, sz, alpha) {
    if (this.w >= 12) return;
    const i = this.w++;
    const A = this.wa.array,
      B = this.wb.array;
    A[i * 4] = x;
    A[i * 4 + 1] = y;
    A[i * 4 + 2] = z;
    A[i * 4 + 3] = alpha;
    B[i * 3] = sx;
    B[i * 3 + 1] = sy;
    B[i * 3 + 2] = sz;
  }
  ribbon(x0, y0, x1, y1, d0, d1, sway, hand, held) {
    if (this.r >= 8) return;
    const i = this.r++ * 4,
      A = this.ra.array,
      B = this.rb.array,
      C = this.rc.array;
    A[i] = x0;
    A[i + 1] = y0;
    A[i + 2] = d0;
    A[i + 3] = d1;
    B[i] = x1;
    B[i + 1] = y1;
    B[i + 2] = hand;
    B[i + 3] = held;
    C[i] = sway;
  }

  // Tranche un bloc : crée deux moitiés qui s'envolent de part et d'autre de la lame.
  slice(pos, angle, normal, offset, rgb, push3, scale = SIZE) {
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle),
      inv = q.clone().invert();
    const nl = normal.clone().applyQuaternion(inv);
    for (const s of [1, -1]) {
      if (this.pieces.length >= this.dcap) this.pieces.shift();
      const side = normal.clone().multiplyScalar(-s);
      this.pieces.push({
        p: pos.clone().addScaledVector(side, 0.02),
        q: q.clone(),
        s: scale * 0.96,
        pl: [nl.x * s, nl.y * s, nl.z * s, (offset * s) / scale],
        c: rgb,
        t: 0,
        life: 0.6,
        // les morceaux partent toujours au loin : jamais dans la figure du joueur, même si la lame tire vers lui
        v: new Vector3(push3.x, push3.y, Math.min(0, push3.z))
          .multiplyScalar(0.2)
          .addScaledVector(side, 1.9 + Math.random() * 0.9)
          .add(new Vector3((Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.5, -5 - Math.random() * 2.5)),
        w: new Vector3((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5, s * -3.4 + (Math.random() - 0.5) * 3),
      });
    }
  }

  end(dt) {
    this.notes.geometry.instanceCount = this.n;
    if (this.n) {
      push(this.a, this.n);
      push(this.b, this.n);
      push(this.c, this.n);
    }
    this.halo.geometry.instanceCount = this.n;
    this.notes.visible = this.n > 0;
    this.halo.visible = this.n > 0 && this.rich !== false;
    this.mirror.visible = this.halo.visible && !this.noMirror;
    this.mines.geometry.instanceCount = this.m;
    if (this.m) push(this.ma, this.m);
    this.mines.visible = this.m > 0;
    this.walls.geometry.instanceCount = this.w;
    if (this.w) {
      push(this.wa, this.w);
      push(this.wb, this.w);
    }
    this.walls.visible = this.w > 0;
    this.ribbons.geometry.instanceCount = this.r;
    if (this.r) {
      push(this.ra, this.r);
      push(this.rb, this.r);
      push(this.rc, this.r);
    }
    this.ribbons.visible = this.r > 0;
    // Physique très simple des débris : vitesse + gravité + rotation.
    const P = this.pieces,
      A = this.da.array,
      Q = this.dq.array,
      L = this.dp.array,
      C = this.dc.array;
    let k = 0;
    for (let i = 0; i < P.length; i++) {
      const o = P[i];
      o.t += dt;
      if (o.t >= o.life) continue;
      o.v.y -= 7 * dt;
      o.p.addScaledVector(o.v, dt);
      const w = o.w.length() * dt;
      if (w > 1e-5) o.q.premultiply(this.tmpQ.setFromAxisAngle(this.tmpV.copy(o.w).normalize(), w));
      const f = o.t / o.life,
        // ils rétrécissent très vite au début : la vue se dégage avant le bloc suivant
        s = o.s * (1 - 0.38 * Math.min(1, f / 0.22)) * (f > 0.4 ? 1 - ((f - 0.4) / 0.6) ** 2 : 1);
      const j = k * 4;
      A[j] = o.p.x;
      A[j + 1] = o.p.y;
      A[j + 2] = o.p.z;
      A[j + 3] = s;
      Q[j] = o.q.x;
      Q[j + 1] = o.q.y;
      Q[j + 2] = o.q.z;
      Q[j + 3] = o.q.w;
      L.set(o.pl, j);
      C[j] = o.c[0];
      C[j + 1] = o.c[1];
      C[j + 2] = o.c[2];
      C[j + 3] = f;
      P[k++] = o;
    }
    P.length = k;
    this.debris.geometry.instanceCount = k;
    this.debris.visible = k > 0;
    if (k) {
      push(this.da, k);
      push(this.dq, k);
      push(this.dp, k);
      push(this.dc, k);
    }
  }
}

// Angle de rotation du bloc pour que sa flèche pointe dans la direction de coupe.
export function dirAngle(d) {
  return d === ANY ? 0 : Math.atan2(DX[d], -DY[d]);
}

// Position du centre d'un ruban à l'avancement u (0 → 1). Même formule que dans le shader.
export function ribbonPoint(x0, y0, x1, y1, sway, u, out) {
  const e = u * u * (3 - 2 * u),
    s = Math.sin(Math.PI * u);
  out.x = x0 + (x1 - x0) * e + sway * 0.35 * s;
  out.y = y0 + (y1 - y0) * e + Math.abs(sway) * 0.12 * s;
  return out;
}
