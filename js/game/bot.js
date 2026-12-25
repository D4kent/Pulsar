// bot.js — L'IA qui joue toute seule : pour la démo, pour te montrer un niveau, et pour tester que tout niveau est faisable.
import { Vector3, Quaternion, Matrix4 } from '../../lib/three.min.js';
import { DX, DY, ANY } from '../audio/mapper.js';
import { ribbonPoint } from '../gfx/blocks.js';
import { HIT_Z } from '../gfx/stage.js';
import { clamp } from '../gfx/core.js';

const UP = new Vector3(0, 1, 0);

export class Bot {
  constructor(notes, X, Y, V, rate) {
    // X, Y : fonctions case → mètres ; V : vitesse des blocs
    this.X = X;
    this.Y = Y;
    this.V = V;
    this.rate = rate;
    const twin = new Set(notes.filter((n) => n.tower).map((n) => `${n.t}|${n.hand}`));
    this.side = [0, 1].map((h) => {
      const list = notes.filter((n) => n.hand === h && !n.tower).map((n) => ({ ...n }));
      let par = 0;
      return list.map((n, i) => {
        let d = n.dir;
        if (d === ANY) {
          par ^= 1;
          d = par ? 4 : 0;
        } else par = n.par === 0 ? 1 : 0;
        return {
          t: n.t,
          x: X(n.x),
          y: Y(n.y),
          dx: DX[d],
          dy: DY[d],
          end: n.t + (n.hold || 0),
          n,
          tower: twin.has(`${n.t}|${n.hand}`),
          prev: i ? list[i - 1].t + (list[i - 1].hold || 0) : -9,
          next: list[i + 1]?.t ?? 1e9,
        };
      });
    });
    this.i = [0, 0];
    this.p = new Vector3();
    this.q = new Vector3();
    this.hand = new Vector3();
    this.m = new Matrix4();
    this.quat = new Quaternion();
    this.dir = new Vector3();
    this.o = { x: 0, y: 0 };
    this.idle = [new Vector3(X(0.6), Y(0.3), HIT_Z), new Vector3(X(2.4), Y(0.3), HIT_Z)];
  }
  // Où la lame doit traverser le plan des blocs à l'instant t.
  target(h, t, out) {
    const L = this.side[h];
    let i = this.i[h];
    if (i && L[i - 1] && t < L[i - 1].t) i = 0;
    while (
      i < L.length &&
      t > L[i].end + (L[i].n.hold ? 0.02 : clamp(Math.min(L[i].t - L[i].prev, L[i].next - L[i].end) * 0.44, 0.045, 0.17))
    )
      i++;
    this.i[h] = i;
    const a = L[i],
      b = L[i - 1];
    const half = (k) => clamp(Math.min(k.t - k.prev, k.next - k.end) * 0.44, 0.045, k.tower ? 0.075 : 0.17),
      wide = (k) => Math.max(k.tower ? 1.05 : 0, 0.55 + 6 * (half(k) - 0.045)),
      REACH = a ? wide(a) : 0.7,
      RB = b ? wide(b) : 0.7; // plus il a le temps, plus le geste est ample
    const id = this.idle[h];
    if (!a) {
      const f = b ? clamp((t - b.end - 0.17) / 0.6, 0, 1) : 1,
        e = f * f * (3 - 2 * f),
        sx = b ? (b.n.hold ? b.ex : b.x + b.dx * RB) : id.x,
        sy = b ? (b.n.hold ? b.ey : b.y + b.dy * RB) : id.y;
      return out.set(sx + (id.x - sx) * e, sy + (id.y - sy) * e, HIT_Z);
    }
    const w = half(a);
    if (a.n.hold && t > a.t) {
      ribbonPoint(
        a.x,
        a.y,
        this.X(a.n.ribbon.x1),
        this.Y(a.n.ribbon.y1),
        a.n.ribbon.sway,
        clamp((t - a.t) / a.n.hold, 0, 1),
        this.o,
      );
      a.ex = this.o.x;
      a.ey = this.o.y;
      return out.set(this.o.x, this.o.y, HIT_Z);
    }
    if (t > a.t - w) {
      const s = REACH * clamp((t - a.t) / w, -1, 1.02);
      return out.set(a.x + a.dx * s, a.y + a.dy * s, HIT_Z - clamp((this.V * (a.t - t)) / this.rate, 0, 0.55));
    }
    const from = b ? b.end + (b.n.hold ? 0 : half(b)) : a.t - 1.2,
      to = a.t - w;
    const sx = b ? (b.n.hold ? (b.ex ?? b.x) : b.x + b.dx * RB) : id.x,
      sy = b ? (b.n.hold ? (b.ey ?? b.y) : b.y + b.dy * RB) : id.y,
      ex = a.x - a.dx * REACH,
      ey = a.y - a.dy * REACH;
    if (to - from > 1.4) {
      // longue pause : on revient au repos puis on réarme
      const mid = to - 0.7;
      if (t < mid) {
        const f = clamp((t - from) / 0.6, 0, 1),
          e = f * f * (3 - 2 * f);
        return out.set(sx + (id.x - sx) * e, sy + (id.y - sy) * e, HIT_Z);
      }
      const f = clamp((t - mid) / 0.7, 0, 1),
        e = f * f * (3 - 2 * f);
      return out.set(id.x + (ex - id.x) * e, id.y + (ey - id.y) * e, HIT_Z);
    }
    const f = clamp((t - from) / Math.max(0.02, to - from), 0, 1),
      e = f * f * (3 - 2 * f),
      dx = ex - sx,
      dy = ey - sy;
    return out.set(sx + dx * e, sy + dy * e, HIT_Z);
  }
  pose(h, t, H) {
    // renvoie {pos, quat} de la main
    const p = this.target(h, t, this.p),
      s = h ? 1 : -1;
    this.hand.set(p.x * 0.42 + s * 0.13, H * 0.62 + (p.y - H * 0.66) * 0.5, -0.16);
    this.dir.copy(p).sub(this.hand).normalize();
    this.m.lookAt(this.hand, this.q.copy(this.hand).add(this.dir), UP);
    this.quat.setFromRotationMatrix(this.m);
    return { pos: this.hand, quat: this.quat };
  }
}
