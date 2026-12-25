// crowd.js — Le public : des aliens en soucoupe qui sautent en rythme et s'enflamment avec ton combo.

import { Group, Mesh, InstancedBufferAttribute, IcosahedronGeometry, AdditiveBlending, DoubleSide } from '../../lib/three.min.js';
import { U, mat } from './core.js';
import { Builder, instanced } from './stage.js';

// part : 0 coque, 1 lumières, 2 peau, 3 blanc des yeux, 4 pupille, 5 bras gauche, 6 bras droit, 7 antenne
function lathe(b, prof, sides, part) {
  for (let i = 0; i < prof.length - 1; i++)
    for (let k = 0; k < sides; k++) {
      const a0 = (k * 2 * Math.PI) / sides,
        a1 = ((k + 1) * 2 * Math.PI) / sides,
        [y0, r0, p0] = prof[i],
        [y1, r1] = prof[i + 1];
      b.quad(
        [Math.cos(a1) * r0, y0, Math.sin(a1) * r0],
        [Math.cos(a0) * r0, y0, Math.sin(a0) * r0],
        [Math.cos(a0) * r1, y1, Math.sin(a0) * r1],
        [Math.cos(a1) * r1, y1, Math.sin(a1) * r1],
        [p0 ?? part, 0],
      );
    }
}
function ball(b, cx, cy, cz, rx, ry, rz, det, part) {
  const p = new IcosahedronGeometry(1, det).attributes.position;
  for (let i = 0; i < p.count; i += 3)
    b.tri(...[0, 1, 2].map((k) => [cx + p.getX(i + k) * rx, cy + p.getY(i + k) * ry, cz + p.getZ(i + k) * rz]), [part, 0]);
}

export class Crowd extends Group {
  constructor() {
    super();
    const b = new Builder(2);
    lathe(
      b,
      [
        [-0.26, 0.05],
        [-0.22, 0.42],
        [-0.05, 0.98, 1],
        [0.03, 1.0],
        [0.13, 0.62],
        [0.16, 0.5],
        [0.08, 0.44],
      ],
      14,
      0,
    );
    ball(b, 0, 0.42, 0, 0.33, 0.4, 0.3, 1, 2);
    ball(b, -0.13, 0.52, 0.235, 0.105, 0.125, 0.07, 1, 3);
    ball(b, 0.13, 0.52, 0.235, 0.105, 0.125, 0.07, 1, 3);
    ball(b, -0.12, 0.51, 0.295, 0.045, 0.06, 0.025, 0, 4);
    ball(b, 0.12, 0.51, 0.295, 0.045, 0.06, 0.025, 0, 4);
    for (const s of [-1, 1]) {
      b.box(s * 0.3 - 0.045, 0.3, -0.045, s * 0.3 + 0.045, 0.72, 0.045, [s < 0 ? 5 : 6, 0]);
      ball(b, s * 0.3, 0.76, 0, 0.085, 0.085, 0.085, 0, s < 0 ? 5 : 6);
      b.box(s * 0.13 - 0.012, 0.78, -0.012, s * 0.13 + 0.012, 0.99, 0.012, [2, 0]);
      ball(b, s * 0.13, 1.02, 0, 0.045, 0.045, 0.045, 0, 7);
    }
    const n = 20,
      a = new Float32Array(n * 4),
      c = new Float32Array(n * 4);
    this.n = n;
    let s = 1234;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const skins = [
      [0.42, 0.95, 0.42],
      [0.78, 0.5, 1],
      [1, 0.62, 0.3],
      [0.35, 0.85, 0.95],
      [1, 0.45, 0.62],
      [0.95, 0.88, 0.35],
    ];
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1,
        k = i >> 1;
      a.set(
        [side * (4.4 + 0.9 * (k % 3) + r() * 0.8), 0.75 + 1.05 * (k % 3) + r() * 0.5, -4.2 - k * 3.1 - r(), 0.62 + r() * 0.34],
        i * 4,
      );
      c.set([...skins[Math.floor(r() * skins.length)], r()], i * 4);
    }
    const g = instanced(b.build(), n);
    g.setAttribute('a', new InstancedBufferAttribute(a, 4));
    g.setAttribute('c', new InstancedBufferAttribute(c, 4));
    this.uni = {
      uTime: U.uTime,
      uBeat: U.uBeat,
      uAccA: U.uAccA,
      uAccB: U.uAccB,
      uRim: U.uRim,
      uKick: U.uKick,
      uAll: U.uAll,
      uFever: U.uFever,
      uHype: { value: 0.4 },
      uSad: { value: 0 },
      uShow: { value: 1 },
      uDim: U.uDim,
      uSky: U.uSky,
    };
    this.mesh = new Mesh(
      g,
      mat(
        `in vec3 normal; in vec2 ex; in vec4 a; in vec4 c; uniform float uTime,uBeat,uHype,uSad,uShow,uFever; out vec3 vN; out vec3 vV; flat out float vX; flat out vec4 vC; out float vA;
      mat2 r2(float t){ float s=sin(t),k=cos(t); return mat2(k,s,-s,k); }
      void main(){ vec3 p=position, n=normal; float ph=c.w*.5; float bt=abs(sin(3.14159*(uBeat*mix(.5,1.,step(.5,uHype))+ph))); float part=ex.x; float alien=step(1.5,part); float sq=1.+.16*(bt-.5)*uHype; 
        if(alien>.5){ if(part>4.5&&part<6.5){ float sd=part<5.5?-1.:1.; float ang=sd*(mix(2.5,.35,clamp(uHype*1.15-uSad,0.,1.))-.5*sin(uBeat*6.28318+c.w*6.)*uHype); vec2 q=p.xy-vec2(sd*.28,.32); q=r2(-ang)*q; p.xy=q+vec2(sd*.28,.32); n.xy=r2(-ang)*n.xy; } p.y=.05+(p.y-.05)*sq; p.xz*=2.-sq; p.y+=.24*bt*uHype-.12*uSad; if(part>2.5&&part<4.5) p.y=mix(p.y,.5,uSad*.25); }
        float roll=.16*sin(uBeat*3.14159*.5+c.w*6.28)*(.4+uHype); p.xy=r2(roll)*p.xy; n.xy=r2(roll)*n.xy; float yaw=atan(-a.x,-a.z*.55)+.0; mat2 y=r2(-yaw); p.xz=y*p.xz; n.xz=y*n.xz;
        vec3 w=p*a.w+vec3(a.x*(1.+(1.-uShow)*2.),a.y+.18*sin(uTime*.8+c.w*20.)+.10*bt*uHype,a.z); vN=n; vV=cameraPosition-w; vX=part; vC=c; vA=atan(position.x,position.z); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
        `in vec3 vN; in vec3 vV; flat in float vX; flat in vec4 vC; in float vA; uniform float uKick,uAll,uBeat,uDim; uniform vec3 uAccA,uAccB,uRim; uniform highp samplerCube uSky;
      void main(){ vec3 n=normalize(vN),v=normalize(vV); float l=.5+.5*dot(n,normalize(vec3(-.2,.9,.45))); float fr=pow(1.-max(0.,dot(n,v)),2.5); vec3 c;
        vec3 env=texture(uSky,reflect(-v,n)).rgb; float sp=pow(max(0.,dot(reflect(-v,n),normalize(vec3(-.2,.9,.45)))),18.); if(vX<.5) c=vec3(.10,.11,.13)*l+env*(.45+.8*fr)+uRim*fr*.35+vec3(.30)*pow(l,12.); else if(vX<1.5){ float k=step(.5,fract(vA*1.2732+floor(uBeat*2.)*.5)); c=mix(uAccA,uAccB,step(.5,vC.w))*(.18+k*(.55+.6*uKick)); }
        else if(vX<2.5||(vX>4.5&&vX<6.5)) c=vC.rgb*(.16+.60*l)+vC.rgb*fr*.7+vec3(.45)*sp; else if(vX<3.5) c=vec3(.95)*(.55+.45*l); else if(vX<4.5) c=vec3(.02)+env*.5+vec3(.9)*sp; else c=vC.rgb*.4+vec3(1.,.9,.6)*(.3+.7*uKick);
        o=vec4(c*(.72+.28*uAll)*(1.-.5*uDim),1.); }`,
        this.uni,
      ),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.add(this.mesh);

    // Projecteurs accrochés aux soucoupes : ils s'allument dans les passages costauds.
    const q = new Builder(1);
    q.quad([-1, 0, 0], [1, 0, 0], [1, 1, 0], [-1, 1, 0]);
    const m = 12,
      d = new Float32Array(m * 4);
    for (let i = 0; i < m; i++) d.set([a[i * 4], a[i * 4 + 1], a[i * 4 + 2], i], i * 4);
    const bg = instanced(q.build(), m);
    bg.setAttribute('a', new InstancedBufferAttribute(d, 4));
    this.beamUni = { ...this.uni, uBeam: { value: 0 }, uFlash: U.uFlash };
    this.beams = new Mesh(
      bg,
      mat(
        `in float ex; in vec4 a; uniform float uTime,uBeat,uBeam,uShow; uniform vec3 uAccA,uAccB; out vec2 vP; flat out vec3 vC; void main(){ float sd=sign(a.x); float t=uBeat*.7854+a.w*.9; vec3 o0=vec3(a.x,a.y+.1,a.z); vec3 dir=normalize(vec3(-sd*(.25+.5*sin(t)),1.15+.3*sin(t*.7+a.w),-.35+.45*cos(t*.8))); float L=15.; vec3 p=o0+dir*position.y*L; vec3 s=normalize(cross(dir,cameraPosition-p)); p+=s*position.x*(.05+position.y*1.05); vP=position.xy; float on=step(.5,fract(floor(uBeat+a.w*.5)*.5+.25)); vC=mix(mod(a.w,2.)<.5?uAccA:uAccB,vec3(1.),.12)*uBeam*mix(.35,1.,on)*uShow; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
        `in vec2 vP; flat in vec3 vC; void main(){ float x=1.-abs(vP.x); float i=x*x*(1.-vP.y)*(1.-vP.y); o=vec4(vC*i*.42,1.); }`,
        this.beamUni,
        { blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide },
      ),
    );
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 112;
    this.add(this.beams);
    this.hype = 0.4;
    this.sad = 0;
  }
  boo() {
    this.sad = 1;
  }
  update(dt, hype, energy) {
    this.hype += (hype - this.hype) * Math.min(1, dt * 2.5);
    this.sad = Math.max(0, this.sad - dt * 1.1);
    this.uni.uHype.value = Math.max(0.1, this.hype - this.sad * 0.8);
    this.uni.uSad.value = this.sad;
    const t = energy > 0.58 ? (energy - 0.58) * 2.3 : 0;
    this.beamUni.uBeam.value += (Math.max(t, U.uFever.value) - this.beamUni.uBeam.value) * Math.min(1, dt * 3);
    this.beams.visible = this.beamUni.uBeam.value > 0.02;
  }
}
