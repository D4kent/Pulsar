// text.js — Le texte dans l'espace (score, combo, "PARFAIT"…).
// Toutes les lettres sont dessinées une fois dans une grande image, l'"atlas". Ensuite chaque lettre
// affichée n'est qu'un petit rectangle qui pointe au bon endroit de l'atlas : tout le texte = 1 draw call.

import {
  Mesh,
  InstancedBufferAttribute,
  PlaneGeometry,
  DataTexture,
  CanvasTexture,
  LinearMipmapLinearFilter,
  LinearFilter,
  DynamicDrawUsage,
  DoubleSide,
  NoColorSpace,
} from '../../lib/three.min.js';
import { mat } from './core.js';
import { instanced } from './stage.js';

const CHARS =
  ' !"#%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]_abcdefghijklmnopqrstuvwxyz|~°×«»…·àâäçéèêëîïôöùûüÿœÀÂÇÉÈÊËÎÏÔÙÛÜŒ’–';
export const FONT = 'Oxanium';

export class TextLayer {
  constructor(cap = 420) {
    this.cap = cap;
    this.n = 0;
    const size = 1024,
      px = 92,
      cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c = cv.getContext('2d');
    c.fillStyle = '#000';
    c.fillRect(0, 0, size, size);
    c.fillStyle = '#fff';
    c.textBaseline = 'alphabetic';
    c.font = `700 ${px}px ${FONT}, system-ui, sans-serif`;
    this.map = {};
    let x = 6,
      y = 6;
    const row = 112;
    c.fillRect(size - 40, size - 40, 36, 36);
    this.solid = [(size - 26) / size, (size - 26) / size, (size - 18) / size, (size - 18) / size];
    for (const ch of CHARS) {
      const w = Math.ceil(c.measureText(ch).width);
      if (x + w + 14 > size) {
        x = 6;
        y += row;
      }
      c.fillText(ch, x + 4, y + 84);
      this.map[ch] = {
        uv: [x / size, y / size, (x + w + 8) / size, (y + row - 6) / size],
        u0: x / size,
        v0: y / size,
        u1: (x + w + 8) / size,
        v1: (y + row - 6) / size,
        w: (w + 8) / px,
        h: (row - 6) / px,
        adv: w / px,
        top: 84 / px,
      };
      x += w + 14;
    }
    const tex = new CanvasTexture(cv);
    tex.flipY = false;
    tex.colorSpace = NoColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.magFilter = LinearFilter;
    tex.anisotropy = 4;
    const g = instanced(new PlaneGeometry(1, 1), 0),
      at = () => {
        const b = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
        b.setUsage(DynamicDrawUsage);
        return b;
      };
    this.a = at();
    this.b = at();
    this.u = at();
    this.c = at();
    g.setAttribute('a', this.a);
    g.setAttribute('b', this.b);
    g.setAttribute('u', this.u);
    g.setAttribute('c', this.c);
    this.mesh = new Mesh(
      g,
      mat(
        `in vec4 a; in vec4 b; in vec4 u; in vec4 c; out vec2 vU; flat out vec4 vC; void main(){ vec2 q=position.xy+vec2(.5,.5); vec2 l=b.xy+vec2(q.x*b.z,-(1.-q.y)*b.w); float s=sin(a.w),k=cos(a.w); vec3 w=a.xyz+vec3(l.x*k,l.y,-l.x*s); vU=vec2(mix(u.x,u.z,q.x),mix(u.y,u.w,1.-q.y)); vC=c; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
        `in vec2 vU; flat in vec4 vC; uniform sampler2D uT; void main(){ float a=texture(uT,vU).r; a=smoothstep(.12,.82,a); o=vec4(vC.rgb,a*vC.a); if(o.a<.01) discard; }`,
        { uT: { value: tex } },
        { transparent: true, depthWrite: false, depthTest: true, side: DoubleSide },
      ),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 140;
  }
  begin() {
    this.n = 0;
  }
  put(x, y, z, yaw, lx, ly, w, h, uv, r, g, b, a) {
    if (this.n >= this.cap) return;
    const i = this.n++ * 4,
      A = this.a.array,
      B = this.b.array,
      V = this.u.array,
      C = this.c.array; // écriture directe : aucun tableau jetable, donc pas de ramasse-miettes en plein jeu
    A[i] = x;
    A[i + 1] = y;
    A[i + 2] = z;
    A[i + 3] = yaw;
    B[i] = lx;
    B[i + 1] = ly;
    B[i + 2] = w;
    B[i + 3] = h;
    V[i] = uv[0];
    V[i + 1] = uv[1];
    V[i + 2] = uv[2];
    V[i + 3] = uv[3];
    C[i] = r;
    C[i + 1] = g;
    C[i + 2] = b;
    C[i + 3] = a;
  }
  width(s, size, space = 0) {
    let w = 0;
    for (const ch of s) w += ((this.map[ch] || this.map['?']).adv + space) * size;
    return w;
  }
  // align : 0 gauche, 0.5 centre, 1 droite. size = hauteur du texte en mètres.
  text(s, x, y, z, size, rgb, alpha = 1, align = 0.5, yaw = 0, dx = 0, dy = 0, space = 0) {
    s = String(s);
    let lx = dx - this.width(s, size, space) * align;
    for (const ch of s) {
      const m = this.map[ch] || this.map['?'];
      if (ch !== ' ')
        this.put(
          x,
          y,
          z,
          yaw,
          lx - 0.04 * size,
          dy + m.top * size - 0.36 * size,
          m.w * size,
          m.h * size,
          m.uv,
          rgb[0],
          rgb[1],
          rgb[2],
          alpha,
        );
      lx += (m.adv + space) * size;
    }
  }
  bar(x, y, z, yaw, dx, dy, w, h, rgb, alpha) {
    this.put(x, y, z, yaw, dx, dy, w, h, this.solid, rgb[0], rgb[1], rgb[2], alpha);
  }
  end() {
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n)
      for (const b of [this.a, this.b, this.u, this.c]) {
        b.clearUpdateRanges();
        b.addUpdateRange(0, this.n * 4);
        b.needsUpdate = true;
      }
  }
}
