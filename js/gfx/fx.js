// fx.js — Étincelles et flashs. Les particules sont simulées PAR la carte graphique : le processeur
// envoie juste "elle est née là, à telle vitesse", et le shader calcule où elle en est. 3200 étincelles, 1 draw call.

import {
  Group,
  Mesh,
  InstancedBufferAttribute,
  AdditiveBlending,
  DynamicDrawUsage,
  PlaneGeometry,
  DoubleSide,
} from '../../lib/three.min.js';
import { U, mat } from './core.js';
import { instanced } from './stage.js';

export class Particles extends Group {
  constructor(cap = 3200) {
    super();
    this.cap = cap;
    this.head = 0;
    this.amount = 1;
    this.lo = Infinity;
    this.hi = -1;
    this.wrap = false;
    const g = instanced(new PlaneGeometry(2, 2), cap),
      at = (n) => {
        const b = new InstancedBufferAttribute(new Float32Array(cap * n), n);
        b.setUsage(DynamicDrawUsage);
        return b;
      };
    this.p = at(3);
    this.v = at(4);
    this.c = at(4);
    this.s = at(3);
    for (let i = 0; i < cap; i++) this.s.array[i * 3 + 1] = 0.001;
    g.setAttribute('p0', this.p);
    g.setAttribute('v', this.v);
    g.setAttribute('c', this.c);
    g.setAttribute('s', this.s);
    this.pts = new Mesh(
      g,
      mat(
        `in vec3 p0; in vec4 v; in vec4 c; in vec3 s; uniform float uTime; out vec2 vP; flat out vec4 vC;
      void main(){ float t=uTime-s.x, f=t/s.y; if(f<0.||f>1.){ gl_Position=vec4(3.,3.,3.,1.); return; } float dr=exp(-t*v.w); vec3 p=p0+v.xyz*(1.-dr)/v.w+vec3(0.,-.5*c.w*t*t,0.); vec3 ve=v.xyz*dr-vec3(0.,c.w*t,0.);
        vec3 e=normalize(cameraPosition-p); vec3 d=ve-e*dot(ve,e); float sp=length(d); d=sp>.01?d/sp:vec3(0.,1.,0.); vec3 sd=cross(d,e); float k=1.-f; float w=s.z*(.30+.45*k); float L=w+min(.20,sp*.022)*k; // chaque étincelle s'étire dans le sens de sa course
        vP=position.xy; vC=vec4(mix(c.rgb,vec3(1.,.97,.9),k*k*.75),k); gl_Position=projectionMatrix*viewMatrix*vec4(p+sd*position.x*w+d*position.y*L,1.); }`,
        `in vec2 vP; flat in vec4 vC; void main(){ float d=dot(vP,vP); if(d>1.) discard; float k=1.-d; o=vec4(vC.rgb*k*k*vC.a*1.9,1.); }`,
        { uTime: U.uTime },
        { blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide },
      ),
    );
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 130;
    this.add(this.pts);
  }
  one(x, y, z, vx, vy, vz, r, g, b, life, size, grav = 3, drag = 2.2) {
    const i = this.head;
    this.head = (i + 1) % this.cap;
    const P = this.p.array,
      V = this.v.array,
      C = this.c.array,
      T = this.s.array,
      a = i * 3,
      q = i * 4;
    P[a] = x;
    P[a + 1] = y;
    P[a + 2] = z;
    V[q] = vx;
    V[q + 1] = vy;
    V[q + 2] = vz;
    V[q + 3] = drag;
    C[q] = r;
    C[q + 1] = g;
    C[q + 2] = b;
    C[q + 3] = grav;
    T[a] = U.uTime.value;
    T[a + 1] = life;
    T[a + 2] = size;
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }
  // Gerbe d'étincelles dans la direction d'un coup.
  burst(p, dir, rgb, n, speed = 4, spread = 0.7, life = 0.5, size = 0.011, grav = 4) {
    n = Math.round(n * this.amount);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1,
        a = Math.random() * 6.283,
        q = Math.sqrt(1 - u * u),
        k = speed * (0.25 + Math.random());
      this.one(
        p.x,
        p.y,
        p.z,
        (dir.x + Math.cos(a) * q * spread) * k,
        (dir.y + Math.sin(a) * q * spread) * k,
        (dir.z + u * spread) * k,
        rgb[0],
        rgb[1],
        rgb[2],
        life * (0.5 + Math.random()),
        size * (0.6 + Math.random() * 0.9),
        grav,
      );
    }
  }
  confetti(n, colors) {
    n = Math.round(n * Math.max(0.4, this.amount));
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1,
        c = colors[i % colors.length];
      this.one(
        s * (2.2 + Math.random()),
        0.4 + Math.random(),
        -3 - Math.random() * 5,
        -s * (0.5 + Math.random() * 3),
        4 + Math.random() * 4.5,
        Math.random() * 3 - 0.5,
        c[0],
        c[1],
        c[2],
        2.2 + Math.random() * 1.6,
        0.03,
        2.4,
        1.2,
      );
    }
  }
  update() {
    if (this.hi < 0) return;
    for (const a of [this.p, this.v, this.c, this.s]) {
      a.clearUpdateRanges();
      a.addUpdateRange(this.lo * a.itemSize, (this.hi - this.lo + 1) * a.itemSize);
      a.needsUpdate = true;
    }
    this.lo = Infinity;
    this.hi = -1;
  }
}

// Formes lumineuses plates tournées vers l'œil : 0 étoile de flash, 1 onde de choc, 2 halo doux, 3 viseur de ruban.
export class Sprites extends Group {
  constructor(cap = 40) {
    super();
    this.cap = cap;
    this.list = [];
    this.extra = [];
    this.calm = false;
    const g = instanced(new PlaneGeometry(2, 2), 0),
      at = () => {
        const b = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
        b.setUsage(DynamicDrawUsage);
        return b;
      };
    this.a = at();
    this.b = at();
    g.setAttribute('a', this.a);
    g.setAttribute('b', this.b);
    this.mesh = new Mesh(
      g,
      mat(
        `in vec4 a; in vec4 b; uniform float uTime; out vec2 vP; flat out vec4 vB; void main(){ vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); vP=position.xy; vB=b; gl_Position=projectionMatrix*viewMatrix*vec4(a.xyz+(r*position.x+u*position.y)*a.w,1.); }`,
        `in vec2 vP; flat in vec4 vB; void main(){ float ty=floor(vB.w); float k=fract(vB.w)*1.0101; float r=length(vP); if(r>1.) discard; float i;
        if(ty<.5){ float s=max(0.,1.-abs(vP.x*vP.y)*26.)*(1.-r); i=(s*1.1+pow(1.-r,3.)*1.4)*k; } else if(ty<1.5){ float q=1.-k; float w=.05+.12*k; i=smoothstep(w,0.,abs(r-(.25+.72*q)))*k; } else if(ty<2.5) i=pow(1.-r,2.)*k; else { i=smoothstep(.09,.0,abs(r-.72))*k+smoothstep(.16,0.,r)*k; }
        o=vec4(vB.rgb*i,1.); }`,
        { uTime: U.uTime },
        { blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide },
      ),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 125;
    this.add(this.mesh);
  }
  add1(type, x, y, z, size, rgb, life) {
    if (this.list.length >= this.cap - 6) return;
    const g = this.calm ? (type ? 0.5 : 0.15) : type ? 1 : 0.6; // « Sans flashs » : les éclats deviennent de simples lueurs
    this.list.push({ type, x, y, z, size, rgb: [rgb[0] * g, rgb[1] * g, rgb[2] * g], life, t: 0 });
  }
  frame(type, x, y, z, size, rgb, k) {
    this.extra.push({ type, x, y, z, size, rgb, k });
  } // pour une seule image
  update(dt) {
    let n = 0;
    const A = this.a.array,
      B = this.b.array;
    const put = (s, k) => {
      if (n >= this.cap) return;
      const i = n++ * 4;
      A[i] = s.x;
      A[i + 1] = s.y;
      A[i + 2] = s.z;
      A[i + 3] = s.size;
      B[i] = s.rgb[0];
      B[i + 1] = s.rgb[1];
      B[i + 2] = s.rgb[2];
      B[i + 3] = s.type + Math.min(0.99, Math.max(0, k));
    };
    let k = 0;
    for (const s of this.list) {
      s.t += dt;
      if (s.t < s.life) {
        put(s, 1 - s.t / s.life);
        this.list[k++] = s;
      }
    }
    this.list.length = k;
    for (const s of this.extra) put(s, s.k);
    this.extra.length = 0;
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n)
      for (const a of [this.a, this.b]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * 4);
        a.needsUpdate = true;
      }
  }
}
