// panel.js — La boîte à outils des menus. Un menu = une image dessinée en 2D (canvas) collée sur un écran courbe dans l'espace.
// Chaque bouton dessiné enregistre une "zone sensible" (hotspot) ; le pointeur laser regarde dans quelle zone il tombe.
// Le même code sert en VR (laser), sur ordi (souris) et sur téléphone (doigt).

import {
  Mesh,
  BufferGeometry,
  BufferAttribute,
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  DoubleSide,
  Vector3,
  Vector4,
} from '../../lib/three.min.js';
import { U, mat, clamp } from '../gfx/core.js';
import { FONT } from '../gfx/text.js';

export const INK = '#f3efe6',
  DIM = 'rgba(243,239,230,.62)',
  FAINT = 'rgba(243,239,230,.14)',
  LINE = 'rgba(243,239,230,.24)',
  BG = 'rgba(7,11,20,.93)',
  BAD = '#ff5a4d',
  GOLD = '#ffc65a';
export const css = (hex, a = 1) => `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;

export class Panel {
  constructor() {
    this.W = 1664;
    this.H = 1024;
    this.curved = true;
    this.dirty = true;
    this.spots = [];
    this.hover = null;
    this.drag = null;
    this.screen = null;
    this.canvas = document.createElement('canvas');
    this.c = this.canvas.getContext('2d');
    this.uni = {
      uT: { value: null },
      uHov: { value: new Vector4(0, 0, 0, 0) },
      uCol: U.uAccA,
      uAlpha: { value: 0 },
      uPx: { value: new Vector4(this.W, this.H, 0, 0) },
      uCur: { value: new Vector4(-1, -1, -1, -1) },
      uColL: U.uColL,
      uColR: U.uColR,
    };
    this.mesh = new Mesh(
      new BufferGeometry(),
      mat(
        `in vec2 uv; out highp vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        `in highp vec2 vU; uniform sampler2D uT; uniform highp vec4 uHov,uPx,uCur; uniform vec3 uCol,uColL,uColR; uniform float uAlpha;
      void main(){ vec4 t=texture(uT,vU); highp vec2 p=vec2(vU.x,1.-vU.y)*uPx.xy; vec3 c=t.rgb/max(t.a,.001);
        if(uHov.z>0.){ highp vec2 h=uHov.zw*.5, q=abs(p-uHov.xy-h)-h; float cut=max(max(q.x,q.y),(q.x+q.y+14.)*.7071); float ins=smoothstep(1.,-1.,cut); float ed=smoothstep(4.5,2.,abs(cut+2.)); c+=vec3(1.)*.085*ins; c=mix(c,vec3(1.,.985,.94),ed*.9); }
        float d1=length(p-uCur.xy), d2=length(p-uCur.zw); c=mix(c,vec3(1.),smoothstep(9.,6.,d1)*step(0.,uCur.x)); c=mix(c,uColL,smoothstep(4.,2.,d1)*step(0.,uCur.x)); c=mix(c,vec3(1.),smoothstep(9.,6.,d2)*step(0.,uCur.z)); c=mix(c,uColR,smoothstep(4.,2.,d2)*step(0.,uCur.z));
        o=vec4(c,t.a*uAlpha); }`,
        this.uni,
        { transparent: true, depthWrite: false, depthTest: false, side: DoubleSide, precision: 'highp' },
      ),
    );
    this.mesh.renderOrder = 200;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.target = 0;
    this.R = 2.35;
    this.width = 2.45;
    this.y = 1.42;
    this.resize(this.W, this.H, true);
  }

  // curved : écran cylindrique autour du joueur (VR). Sinon panneau plat de `width` mètres.
  // W et H sont des unités de mise en page ; k = finesse de l'image (1.2 = 20 % de pixels en plus).
  resize(W, H, curved, width, dist, y, k = 1) {
    W = Math.round(W);
    H = Math.round(H);
    this.k = k;
    const cw = Math.round(W * k),
      ch = Math.round(H * k);
    if (width) this.width = width;
    if (dist) this.R = dist;
    if (y !== undefined) this.y = y;
    this.curved = curved;
    this.mesh.material.depthTest = curved; // en VR, tes sabres doivent passer devant le menu
    this.W = W;
    this.H = H;
    this.uni.uPx.value.set(W, H, 0, 0);
    if (cw !== this.canvas.width || ch !== this.canvas.height || !this.tex) {
      this.canvas.width = cw;
      this.canvas.height = ch;
      this.tex?.dispose();
      this.tex = new CanvasTexture(this.canvas);
      this.tex.colorSpace = NoColorSpace;
      this.tex.generateMipmaps = true;
      this.tex.minFilter = LinearMipmapLinearFilter;
      this.tex.magFilter = LinearFilter;
      this.tex.anisotropy = 4;
      this.tex.premultiplyAlpha = true;
      this.uni.uT.value = this.tex;
    }
    const n = curved ? 28 : 1,
      p = [],
      u = [],
      ix = [],
      h = (this.width * H) / W;
    for (let i = 0; i <= n; i++) {
      const f = i / n,
        a = ((f - 0.5) * this.width) / this.R,
        x = curved ? Math.sin(a) * this.R : (f - 0.5) * this.width,
        z = curved ? -Math.cos(a) * this.R : -this.R;
      p.push(x, h / 2, z, x, -h / 2, z);
      u.push(f, 1, f, 0);
      if (i < n) {
        const q = i * 2;
        ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(u), 2));
    g.setIndex(ix);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.h = h;
    this.mesh.position.y = this.y;
    this.dirty = true;
  }

  // Intersection rayon / panneau → coordonnées en pixels du canvas, ou null.
  hit(o, d) {
    const yaw = this.mesh.rotation.y,
      c = Math.cos(-yaw),
      s = Math.sin(-yaw);
    const ox0 = o.x - this.mesh.position.x,
      oz0 = o.z - this.mesh.position.z,
      ox = ox0 * c + oz0 * s,
      oz = -ox0 * s + oz0 * c,
      dx = d.x * c + d.z * s,
      dz = -d.x * s + d.z * c;
    let t, u;
    if (this.curved) {
      const a = dx * dx + dz * dz,
        b = ox * dx + oz * dz,
        k = ox * ox + oz * oz - this.R * this.R,
        q = b * b - a * k;
      if (q < 0 || a < 1e-6) return null;
      t = (-b + Math.sqrt(q)) / a;
      const x = ox + dx * t,
        z = oz + dz * t;
      if (t < 0 || z > 0) return null;
      u = (Math.atan2(x, -z) * this.R) / this.width + 0.5;
    } else {
      if (dz >= -1e-5) return null;
      t = (-this.R - oz) / dz;
      if (t < 0) return null;
      u = (ox + dx * t) / this.width + 0.5;
    }
    const v = 0.5 - (o.y + d.y * t - this.y) / this.h;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    return { x: u * this.W, y: v * this.H, t };
  }

  spotAt(p) {
    for (let i = this.spots.length - 1; i >= 0; i--) {
      const s = this.spots[i];
      if (p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h) return s;
    }
    return null;
  }

  // Renvoie true si le survol vient de changer (pour le petit clic + la vibration).
  point(p) {
    const s = p && this.spotAt(p),
      h = s && !s.passive ? s : null,
      changed = (h?.id || null) !== (this.hover?.id || null);
    this.hover = h;
    const v = this.uni.uHov.value;
    if (h) v.set(h.x, h.y, h.w, h.h);
    else v.set(0, 0, 0, 0);
    return changed && !!h;
  }
  press(p) {
    const s = this.spotAt(p);
    if (!s) return false;
    if (s.onDrag) {
      this.drag = s;
      s.onDrag(clamp((p.x - s.x0) / s.w0, 0, 1), true);
      this.dirty = true;
      return true;
    }
    if (s.onScroll) {
      this.scrollDrag = { s, y: p.y, moved: 0 };
    }
    if (s.onClick) {
      this.pending = s;
      this.pendAt = { x: p.x, y: p.y };
      return true;
    }
    return !!s.onScroll;
  }
  move(p) {
    if (this.drag) {
      this.drag.onDrag(clamp((p.x - this.drag.x0) / this.drag.w0, 0, 1), false);
      this.dirty = true;
      return;
    }
    if (this.scroller && this.pendAt && Math.abs(p.y - this.pendAt.y) > 18) {
      this.pending = null;
      this.scrollFrom = this.scrollFrom ?? p.y;
    }
    if (this.scrollFrom !== undefined && this.scrollFrom !== null && this.scroller) {
      this.scroller(this.scrollFrom - p.y);
      this.scrollFrom = p.y;
      this.dirty = true;
    }
  }
  release(p) {
    const d = this.drag;
    this.drag = null;
    this.scrollFrom = null;
    const s = this.pending;
    this.pending = null;
    this.pendAt = null;
    if (d) {
      d.onDone?.();
      this.dirty = true;
      return false;
    }
    if (s && p && this.spotAt(p)?.id === s.id) {
      this.dirty = true;
      s.onClick(p);
      return true;
    }
    return false;
  }
  scroll(dy) {
    if (this.scroller) {
      this.scroller(dy);
      this.dirty = true;
    }
  }

  show(screen) {
    this.screen = screen;
    this.scroller = null;
    this.target = 1;
    this.dirty = true;
  }
  hide() {
    this.target = 0;
  }

  update(dt) {
    const a = this.uni.uAlpha;
    a.value += (this.target - a.value) * Math.min(1, dt * 10);
    if (Math.abs(a.value - this.target) < 0.01) a.value = this.target;
    this.mesh.visible = a.value > 0.01;
    if (this.dirty && this.screen && this.target) this.draw();
  }

  draw() {
    this.dirty = false;
    this.spots = [];
    this.scroller = null;
    const c = this.c;
    c.setTransform(this.k, 0, 0, this.k, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    c.globalAlpha = 1;
    c.textBaseline = 'alphabetic';
    this.screen(this, this.W, this.H);
    this.tex.needsUpdate = true;
    if (this.hover) {
      const h = this.spots.find((s) => s.id === this.hover.id);
      const v = this.uni.uHov.value;
      if (h) {
        this.hover = h;
        v.set(h.x, h.y, h.w, h.h);
      } else {
        this.hover = null;
        v.set(0, 0, 0, 0);
      }
    }
  }

  // ---------------------------------------------------------------- dessin
  cut(x, y, w, h, k = 14) {
    // rectangle aux coins coupés : la signature visuelle du jeu
    const c = this.c;
    k = Math.min(k, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + k, y);
    c.lineTo(x + w - k, y);
    c.lineTo(x + w, y + k);
    c.lineTo(x + w, y + h - k);
    c.lineTo(x + w - k, y + h);
    c.lineTo(x + k, y + h);
    c.lineTo(x, y + h - k);
    c.lineTo(x, y + k);
    c.closePath();
  }
  box(x, y, w, h, fill, stroke, k, lw = 2) {
    this.cut(x, y, w, h, k);
    if (fill) {
      this.c.fillStyle = fill;
      this.c.fill();
    }
    if (stroke) {
      this.c.strokeStyle = stroke;
      this.c.lineWidth = lw;
      this.c.stroke();
    }
  }
  font(px, w = 500) {
    this.c.font = `${w} ${px}px ${FONT}, system-ui, sans-serif`;
  }
  text(s, x, y, px, o = {}) {
    // o : col, w (graisse), al (alignement), max (largeur, coupe avec …)
    const c = this.c;
    this.font(px, o.w || 500);
    c.fillStyle = o.col || INK;
    c.textAlign = o.al || 'left';
    s = String(s);
    if (o.max && c.measureText(s).width > o.max) {
      while (s.length > 1 && c.measureText(s + '…').width > o.max) s = s.slice(0, -1);
      s = s.trimEnd() + '…';
    }
    c.fillText(s, x, y);
    return c.measureText(s).width;
  }
  wrap(s, x, y, px, max, o = {}) {
    this.font(px, o.w || 500);
    const c = this.c,
      words = String(s)
        .replace(/ ([:;!?»])/g, '\u00a0$1')
        .replace(/« /g, '«\u00a0')
        .split(' ');
    let line = '',
      n = 0;
    const lh = o.lh || px * 1.32;
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (c.measureText(t).width > max && line) {
        this.text(line, x, y + n * lh, px, o);
        line = w;
        n++;
      } else line = t;
    }
    this.text(line, x, y + n * lh, px, o);
    return (n + 1) * lh;
  }
  spot(id, x, y, w, h, o) {
    this.spots.push({ id, x, y, w, h, ...o });
  }

  button(id, x, y, w, h, label, o = {}) {
    const on = o.on,
      col = o.col || INK,
      fill = o.fill || (on ? css(o.hex ?? 0xf3efe6, 0.92) : FAINT);
    this.box(x, y, w, h, fill, o.stroke === undefined ? (on || o.fill ? null : LINE) : o.stroke, o.k ?? 14);
    const ink = o.fill || on ? '#0a0e18' : col,
      px = o.px || 30;
    this.c.globalAlpha = o.off ? 0.38 : 1;
    let tx = x + w / 2;
    if (o.icon) {
      const iw = px * 1.05;
      this.font(px, 700);
      const tw = label ? this.c.measureText(label).width : 0;
      const total = iw + (label ? px * 0.4 + tw : 0);
      icon(this.c, o.icon, x + w / 2 - total / 2 + iw / 2, y + h / 2, px * 0.5, o.ink || ink);
      tx = x + w / 2 + (label ? (iw + px * 0.4) / 2 : 0);
    }
    if (label)
      this.text(label, tx, y + h / 2 + px * 0.35 - (o.sub ? px * 0.42 : 0), px, {
        w: 700,
        al: 'center',
        col: o.ink || ink,
        max: w - 12 - (o.icon ? px * 1.4 : 0),
      });
    if (o.sub)
      this.text(o.sub, x + w / 2, y + h / 2 + px * 0.72, px * 0.68, { w: 500, al: 'center', col: o.ink || ink, max: w - 20 });
    this.c.globalAlpha = 1;
    if (!o.off && o.onClick) this.spot(id, x, y, w, h, { onClick: o.onClick });
  }
  toggle(id, x, y, on, onClick, hex) {
    // interrupteur
    const w = 104,
      h = 52;
    this.box(x, y, w, h, on ? css(hex, 0.95) : FAINT, on ? null : LINE, 14);
    this.box(on ? x + w - 50 : x + 6, y + 6, 44, h - 12, on ? '#0a0e18' : 'rgba(243,239,230,.75)', null, 11);
    this.spot(id, x - 8, y - 10, w + 16, h + 20, { onClick });
  }
  slider(id, x, y, w, f, label, onDrag, hex, onDone) {
    const c = this.c,
      h = 56,
      cy = y + h / 2;
    this.box(x, cy - 7, w, 14, FAINT, null, 6);
    if (f > 0) this.box(x, cy - 7, Math.max(8, w * f), 14, css(hex, 0.95), null, 6);
    this.box(x + w * f - 15, y + 6, 30, h - 12, INK, null, 9);
    if (label) this.text(label, x + w + 28, cy + 11, 30, { w: 700 });
    this.spot(id, x - 20, y - 8, w + 40, h + 16, { onDrag, onDone, x0: x, w0: w });
    c.globalAlpha = 1;
  }
}

// Icônes dessinées au trait (la police n'en a pas).
export function icon(c, name, x, y, s, col = INK) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.strokeStyle = c.fillStyle = col;
  c.lineWidth = 0.2;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const P = (...p) => {
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) i ? c.lineTo(p[i], p[i + 1]) : c.moveTo(p[i], p[i + 1]);
  };
  const S = () => c.stroke(),
    F = () => c.fill(),
    A = (x1, y1, r, a = 0, b = 6.2832) => {
      c.beginPath();
      c.arc(x1, y1, r, a, b);
    };
  (
    ({
      play() {
        P(-0.55, -0.8, 0.85, 0, -0.55, 0.8);
        c.closePath();
        F();
      },
      pause() {
        c.fillRect(-0.6, -0.75, 0.42, 1.5);
        c.fillRect(0.18, -0.75, 0.42, 1.5);
      },
      plus() {
        P(-0.75, 0, 0.75, 0);
        S();
        P(0, -0.75, 0, 0.75);
        S();
      },
      folder() {
        P(-0.9, 0.65, -0.9, -0.6, -0.25, -0.6, 0, -0.35, 0.9, -0.35, 0.9, 0.65);
        c.closePath();
        S();
      },
      music() {
        P(-0.35, 0.55, -0.35, -0.65, 0.65, -0.8, 0.65, 0.4);
        S();
        A(-0.58, 0.58, 0.25);
        F();
        A(0.42, 0.43, 0.25);
        F();
      },
      sliders() {
        for (const [q, k] of [
          [-0.6, 0.3],
          [0, -0.35],
          [0.6, 0.1],
        ]) {
          P(-0.85, q, 0.85, q);
          S();
          A(k, q, 0.2);
          F();
        }
      },
      saber() {
        P(-0.75, 0.75, -0.3, 0.3);
        c.lineWidth = 0.34;
        S();
        c.lineWidth = 0.16;
        P(-0.3, 0.3, 0.85, -0.85);
        S();
        P(-0.55, 0.15, -0.15, 0.55);
        S();
      },
      trophy() {
        P(-0.5, -0.8, 0.5, -0.8, 0.42, -0.1, 0, 0.25, -0.42, -0.1);
        c.closePath();
        S();
        P(0, 0.25, 0, 0.65);
        S();
        P(-0.4, 0.8, 0.4, 0.8);
        S();
        P(-0.5, -0.6, -0.85, -0.6, -0.7, -0.1, -0.42, -0.1);
        S();
        P(0.5, -0.6, 0.85, -0.6, 0.7, -0.1, 0.42, -0.1);
        S();
      },
      help() {
        A(0, 0, 0.88);
        S();
        A(0, -0.2, 0.28, 3.3, 7.3);
        S();
        P(0.05, 0.08, 0, 0.3);
        S();
        A(0, 0.56, 0.1);
        F();
      },
      bolt() {
        P(0.15, -0.9, -0.5, 0.15, 0, 0.15, -0.15, 0.9, 0.5, -0.2, 0, -0.2);
        c.closePath();
        F();
      },
      star() {
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i & 1 ? 0.4 : 0.92,
            a = (i * Math.PI) / 5 - Math.PI / 2;
          c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.closePath();
        F();
      },
      check() {
        P(-0.7, 0.05, -0.2, 0.55, 0.75, -0.55);
        c.lineWidth = 0.26;
        S();
      },
      close() {
        P(-0.6, -0.6, 0.6, 0.6);
        S();
        P(0.6, -0.6, -0.6, 0.6);
        S();
      },
      up() {
        P(-0.7, 0.35, 0, -0.4, 0.7, 0.35);
        S();
      },
      down() {
        P(-0.7, -0.35, 0, 0.4, 0.7, -0.35);
        S();
      },
      left() {
        P(0.35, -0.7, -0.4, 0, 0.35, 0.7);
        S();
      },
      right() {
        P(-0.35, -0.7, 0.4, 0, -0.35, 0.7);
        S();
      },
      refresh() {
        A(0, 0, 0.68, -0.6, 4.4);
        S();
        P(0.3, -0.75, 0.62, -0.36, 0.95, -0.7);
        S();
      },
      eye() {
        c.beginPath();
        c.moveTo(-0.9, 0);
        c.quadraticCurveTo(0, -0.95, 0.9, 0);
        c.quadraticCurveTo(0, 0.95, -0.9, 0);
        S();
        A(0, 0, 0.27);
        F();
      },
      exit() {
        P(0.1, -0.8, -0.75, -0.8, -0.75, 0.8, 0.1, 0.8);
        S();
        P(-0.25, 0, 0.85, 0);
        S();
        P(0.5, -0.35, 0.85, 0, 0.5, 0.35);
        S();
      },
      trash() {
        P(-0.75, -0.55, 0.75, -0.55);
        S();
        P(-0.55, -0.55, -0.45, 0.8, 0.45, 0.8, 0.55, -0.55);
        S();
        P(-0.25, -0.8, 0.25, -0.8);
        S();
      },
      mirror() {
        P(0, -0.85, 0, 0.85);
        S();
        P(-0.3, -0.5, -0.85, 0.5, -0.3, 0.5);
        c.closePath();
        S();
        P(0.3, -0.5, 0.85, 0.5, 0.3, 0.5);
        c.closePath();
        F();
      },
      ghost() {
        c.beginPath();
        c.arc(0, -0.15, 0.62, Math.PI, 0);
        c.lineTo(0.62, 0.75);
        c.lineTo(0.3, 0.45);
        c.lineTo(0, 0.75);
        c.lineTo(-0.3, 0.45);
        c.lineTo(-0.62, 0.75);
        c.closePath();
        S();
        A(-0.22, -0.15, 0.1);
        F();
        A(0.22, -0.15, 0.1);
        F();
      },
      heart() {
        c.beginPath();
        c.moveTo(0, 0.75);
        c.bezierCurveTo(-1.3, -0.1, -0.7, -1.05, 0, -0.35);
        c.bezierCurveTo(0.7, -1.05, 1.3, -0.1, 0, 0.75);
        F();
      },
      skull() {
        A(0, -0.15, 0.66, 2.6, 6.8);
        S();
        P(-0.5, 0.3, -0.4, 0.75, 0.4, 0.75, 0.5, 0.3);
        S();
        A(-0.26, -0.08, 0.16);
        F();
        A(0.26, -0.08, 0.16);
        F();
      },
      dot() {
        A(0, 0, 0.68);
        S();
        A(0, 0, 0.24);
        F();
      },
      one() {
        P(-0.3, -0.45, 0.1, -0.8, 0.1, 0.8);
        c.lineWidth = 0.28;
        S();
      },
      fast() {
        P(-0.8, -0.6, 0, 0, -0.8, 0.6);
        S();
        P(0.05, -0.6, 0.85, 0, 0.05, 0.6);
        S();
      },
      small() {
        c.strokeRect(-0.3, -0.3, 0.6, 0.6);
        P(-0.9, -0.9, -0.5, -0.5);
        S();
        P(0.9, 0.9, 0.5, 0.5);
        S();
        P(0.9, -0.9, 0.5, -0.5);
        S();
        P(-0.9, 0.9, -0.5, 0.5);
        S();
      },
      big() {
        c.strokeRect(-0.75, -0.75, 1.5, 1.5);
      },
      hammer() {
        c.fillRect(-0.7, -0.8, 1.4, 0.6);
        P(0, -0.2, 0, 0.85);
        c.lineWidth = 0.3;
        S();
      },
      disco() {
        A(0, 0.1, 0.66);
        S();
        P(0, -0.9, 0, -0.56);
        S();
        P(-0.62, 0.1, 0.62, 0.1);
        S();
        P(0, -0.56, 0, 0.76);
        S();
      },
      shuffle() {
        P(-0.85, -0.45, -0.35, -0.45, 0.35, 0.45, 0.85, 0.45);
        S();
        P(-0.85, 0.45, -0.35, 0.45, 0.35, -0.45, 0.85, -0.45);
        S();
      },
      wave() {
        c.beginPath();
        for (let i = 0; i <= 24; i++) {
          const q = -0.9 + i * 0.075;
          c.lineTo(q, Math.sin(i * 0.9) * 0.6 * Math.sin((i / 24) * Math.PI));
        }
        S();
      },
      users() {
        A(-0.35, -0.35, 0.3);
        S();
        A(-0.35, 0.95, 0.6, 3.6, 5.8);
        S();
        A(0.42, -0.2, 0.24);
        S();
        A(0.45, 0.9, 0.48, 4, 5.9);
        S();
      },
      headset() {
        c.strokeRect(-0.85, -0.4, 1.7, 0.95);
        P(-0.2, 0.55, 0, 0.3, 0.2, 0.55);
        S();
        A(0, -0.3, 0.8, 3.5, 5.9);
        S();
      },
      globe() {
        A(0, 0, 0.82);
        S();
        P(-0.8, 0, 0.8, 0);
        S();
        c.beginPath();
        c.ellipse(0, 0, 0.36, 0.82, 0, 0, 6.3);
        S();
      },
      sound() {
        P(-0.8, -0.28, -0.4, -0.28, 0.05, -0.7, 0.05, 0.7, -0.4, 0.28, -0.8, 0.28);
        c.closePath();
        F();
        A(0.1, 0, 0.45, -0.9, 0.9);
        S();
        A(0.1, 0, 0.8, -0.9, 0.9);
        S();
      },
      hand() {
        P(-0.5, 0.8, -0.6, 0, -0.35, 0, -0.2, 0.3, -0.2, -0.75);
        S();
        P(-0.2, -0.75, 0.05, -0.75, 0.05, -0.05);
        S();
        P(0.05, -0.3, 0.55, -0.15, 0.6, 0.35, 0.45, 0.8);
        S();
      },
      body() {
        A(0, -0.62, 0.24);
        S();
        P(0, -0.35, 0, 0.25);
        S();
        P(-0.55, -0.1, 0.55, -0.1);
        S();
        P(-0.35, 0.85, 0, 0.25, 0.35, 0.85);
        S();
      },
      fire() {
        c.beginPath();
        c.moveTo(0, -0.9);
        c.quadraticCurveTo(0.75, -0.1, 0.55, 0.4);
        c.quadraticCurveTo(0.35, 0.9, 0, 0.9);
        c.quadraticCurveTo(-0.65, 0.85, -0.55, 0.15);
        c.quadraticCurveTo(-0.4, 0.2, -0.3, 0.25);
        c.quadraticCurveTo(-0.25, -0.5, 0, -0.9);
        F();
      },
      calendar() {
        c.strokeRect(-0.75, -0.6, 1.5, 1.35);
        P(-0.75, -0.2, 0.75, -0.2);
        S();
        P(-0.35, -0.85, -0.35, -0.45);
        S();
        P(0.35, -0.85, 0.35, -0.45);
        S();
      },
    })[name] || (() => {})
  )();
  c.restore();
}
