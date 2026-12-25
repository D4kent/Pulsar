// sky.js — Les cinq mondes.
// Un ciel de nébuleuse calculé en direct tuerait le Quest 2. Alors on triche intelligemment :
// on calcule chaque ciel UNE fois, au chargement, dans une "cubemap" (6 photos qui entourent le joueur).
// Ensuite, afficher ce ciel ne coûte presque plus rien. C'est ce qu'on appelle du "baking" (précuisson).

import {
  WebGLCubeRenderTarget,
  Mesh,
  Points,
  BoxGeometry,
  PlaneGeometry,
  BufferGeometry,
  BufferAttribute,
  Scene,
  OrthographicCamera,
  LinearFilter,
  RGBAFormat,
  UnsignedByteType,
  NoColorSpace,
  BackSide,
  DoubleSide,
  AdditiveBlending,
  Vector3,
  Vector4,
  Group,
} from '../../lib/three.min.js';
import { U, mat, NOISE, setCol } from './core.js';

export const WORLDS = [
  { id: 'nebuleuse', name: "Pépinière d'étoiles", a: 0x2fd6c9, b: 0xffb35c, rim: 0x5fd8d0, L: 0xff6a1f, R: 0x22c9ff, stars: 1 },
  { id: 'trounoir', name: 'Trou noir', a: 0xff9a3d, b: 0x6a8dff, rim: 0xffb06a, L: 0xff4d3d, R: 0x3fb8ff, stars: 1 },
  { id: 'geante', name: 'Géante aux anneaux', a: 0xf2c48d, b: 0xb58cff, rim: 0xf0d2ae, L: 0xff5c8a, R: 0x4fe0c4, stars: 0.7 },
  { id: 'lune', name: 'Lune gelée', a: 0x6dffb0, b: 0x7fc4ff, rim: 0xa8e6ff, L: 0xff7a3c, R: 0x55f0ff, stars: 1 },
  { id: 'hyper', name: 'Hyperespace', a: 0x5aa8ff, b: 0xff6fd0, rim: 0x9fc4ff, L: 0xffa21f, R: 0x3ad7ff, stars: 0.5 },
];

const SKY_FN = `
${NOISE}
float dust(vec3 d, float s, float cut){ vec3 p=d*s; vec3 i=floor(p); float h=hash(i); vec3 c=i+.5+.6*(vec3(hash(i+7.1),hash(i+3.3),hash(i+9.7))-.5);
  float r=length(p-c); return h>cut ? smoothstep(.22,.0,r)*fract(h*91.7) : 0.; }
vec3 starfield(vec3 d){ float a=dust(d,95.,.965)*.55+dust(d.zxy,150.,.955)*.4+dust(d.yzx,48.,.985); return a*mix(vec3(1.,.82,.66),vec3(.72,.85,1.),hash(floor(d*20.))); }
vec3 milky(vec3 d, vec3 n){ float b=dot(d,n); float band=exp(-b*b*16.); float c=fbm(d*3.1+4.); float k=ridge(d*4.3+1.7); return band*(vec3(.20,.17,.20)*smoothstep(.3,.75,c)+vec3(.10,.09,.13))*(1.-.75*smoothstep(.62,.86,k)*exp(-b*b*60.)); }

// 1 — Pépinière d'étoiles : gaz turquoise et or, poussières sombres, amas de bébés étoiles.
vec3 nebuleuse(vec3 d){
  vec3 C=normalize(vec3(-.14,.30,-1.)); float ang=acos(clamp(dot(d,C),-1.,1.));
  vec3 p=d*1.15+vec3(2.3,.4,1.1);
  vec3 q=vec3(fbm(p*1.6),fbm(p*1.6+5.2),fbm(p*1.6+9.7))-.5; vec3 r=p+1.35*q;
  vec3 q2=vec3(fbm(r*3.1+1.),fbm(r*3.1+4.),fbm(r*3.1+8.))-.5; vec3 u=r+.42*q2;
  float g=fbm(u*2.1), fil=ridge(u*2.7+1.3), w=fbm(u*1.2+7.);
  float cav=smoothstep(.10,.62,ang+.55*(w-.5));                    // cavité creusée par les jeunes étoiles
  float reach=exp(-ang*1.25); float light=reach*1.55+.05;
  vec3 teal=vec3(.04,.44,.52), gold=vec3(1.,.50,.13), rust=vec3(.62,.13,.06), deep=vec3(.010,.018,.040);
  float shell=smoothstep(.44,.66,g)*cav, wisp=pow(smoothstep(.62,.90,fil),1.6);
  vec3 c=deep+starfield(d)*(1.-.8*shell);
  c+=teal*light*(.55*smoothstep(.36,.70,w)+.75*wisp)*(1.-.5*shell);
  c+=shell*light*mix(rust,gold,smoothstep(.50,.78,g+.25*wisp+.22*reach))*(.55+1.5*wisp);
  float dk=smoothstep(.50,.72,fbm(u*1.7+3.3))*smoothstep(1.55,.35,ang)*cav; c*=1.-.88*dk;      // piliers de poussière
  float rimL=smoothstep(.40,.52,fbm(u*1.7+3.3))*(1.-smoothstep(.52,.64,fbm(u*1.7+3.3)))*cav; c+=gold*rimL*light*light*.30;
  c+=vec3(1.,.92,.80)*(exp(-ang*6.5)*.55+exp(-ang*2.6)*.10);
  c+=dust(d,34.,.90)*smoothstep(.95,.1,ang)*vec3(.9,.96,1.)*1.7+dust(d,60.,.94)*smoothstep(.8,.05,ang)*vec3(1.,.9,.75);
  return c;
}

// 2 — Trou noir : on suit chaque rayon de lumière et on le courbe avec la gravité (lentille gravitationnelle).
vec3 disque(vec3 p, vec3 dir){ float r=length(p.xz); float a=atan(p.z,p.x); float in0=smoothstep(2.7,3.6,r)*smoothstep(12.5,6.,r);
  float s=fbm3(vec3(r*2.6,a*1.2+16./r,1.7))*.65+.5*noise(vec3(r*9.,a*3.+30./r,3.)); vec3 tint=mix(vec3(1.,.93,.80),vec3(1.,.36,.07),smoothstep(3.1,9.5,r));
  vec3 v=normalize(vec3(-p.z,0.,p.x)); float dop=pow(1.+.34*dot(v,-dir),2.6); return tint*in0*(.10+s*s)*3.1*dop*pow(3.4/r,1.05); }
vec3 trounoir(vec3 d){
  vec3 c0=normalize(vec3(.10,.27,-1.)); vec3 f=c0, rt=normalize(cross(f,vec3(.22,1.,0.))), up=cross(rt,f);
  vec3 dir=vec3(dot(d,rt),dot(d,up),-dot(d,f)); vec3 pos=vec3(0.,1.55,16.5); vec3 d0=d; vec3 c=vec3(0.); vec3 L=cross(pos,dir); float h2=dot(L,L); float hit=0.;
  float cosA=dot(d,c0); if(cosA>.42){
    vec3 x=pos, v=dir;
    for(int i=0;i<220;i++){ float r2=dot(x,x), r=sqrt(r2); if(r<1.){ hit=1.; break; } if(r>34.&&dot(x,v)>0.) break;
      float dt=clamp(.07*(r-.6),.035,.8); vec3 a=-1.5*h2*x/(r2*r2*r); vec3 nx=x+v*dt; v+=a*dt; 
      if(x.y*nx.y<0.){ float k=x.y/(x.y-nx.y); vec3 q=mix(x,nx,k); c+=disque(q,normalize(v))*(1.-.35*min(1.,dot(c,vec3(.33)))); } x=nx; }
    dir=normalize(v); d=normalize(mix(d0,rt*dir.x+up*dir.y-f*dir.z,smoothstep(.42,.74,cosA)));
  }
  vec3 bg=starfield(d)*1.1+milky(d,normalize(vec3(.35,.9,.25)))*vec3(.72,.62,.78)*1.05;
  float g=fbm(d*2.2+7.); bg+=vec3(.05,.018,.012)*smoothstep(.45,.8,g)+vec3(.007,.007,.016);
  float glow=exp(-7.*acos(clamp(dot(normalize(d),c0),-1.,1.))); return c+bg*(1.-hit)+vec3(1.,.5,.2)*glow*.10*(1.-hit);
}

// 3 — Géante gazeuse et ses anneaux, vue depuis le plan des anneaux.
float sph(vec3 o, vec3 d, vec3 c, float r){ vec3 q=o-c; float b=dot(q,d), k=dot(q,q)-r*r, h=b*b-k; return h<0.?-1.:-b-sqrt(h); }
float anneau(float r){ float s=.55+.45*noise(vec3(r*42.,3.,1.)); s*=.45+.55*noise(vec3(r*11.,7.,2.)); s*=smoothstep(1.32,1.42,r)*smoothstep(2.65,2.5,r); s*=1.-.92*smoothstep(.03,.0,abs(r-2.03)); return s; }
vec3 geante(vec3 d){
  vec3 C=vec3(-1.55,.34,-3.0); float R=1.0; vec3 sun=normalize(vec3(.75,.42,.35)); vec3 ax=normalize(vec3(.30,1.,.16));
  vec3 c=starfield(d)+vec3(.010,.012,.028); float n=fbm(d*2.+2.); c+=vec3(.10,.045,.12)*smoothstep(.42,.85,n)*.7+milky(d,normalize(vec3(-.5,.7,.5)))*vec3(.9,.8,1.15);
  float t=sph(vec3(0.),d,C,R); float tr=-1.; float den=dot(d,ax); vec3 pr=vec3(0.); if(abs(den)>1e-4){ tr=dot(C,ax)/den; pr=d*tr-C; }
  vec3 pc=vec3(0.); float pa=0.;
  if(t>0.){ vec3 p=d*t, N=normalize(p-C); float lat=dot(N,ax); vec3 e=normalize(cross(ax,vec3(0,0,1))); vec3 g=cross(e,ax); float lon=atan(dot(N,g),dot(N,e));
    float turb=fbm(vec3(lat*9.,lon*2.2,1.))-.5; float b=lat*13.+turb*2.3; float s=.5+.5*sin(b*1.7), s2=.5+.5*sin(b*4.1+1.); float f=fbm(vec3(lat*30.+turb*5.,lon*5.,4.));
    vec3 A=vec3(.98,.86,.68),B=vec3(.74,.46,.32),D=vec3(.52,.36,.47); pc=mix(mix(B,A,s),D,s2*.42)*(.72+.5*f);
    vec2 sp=vec2(lon+1.25,lat+.30)*vec2(1.,2.1); float eye=smoothstep(.30,.05,length(sp)+.08*turb); pc=mix(pc,vec3(.88,.40,.24)*(.7+.6*f),eye*.85);
    float l=max(0.,dot(N,sun)); float sh=1.; vec3 q=p-C; float k=-dot(q,ax)/dot(sun,ax); if(k>0.){ float rr=length(q+sun*k); sh=1.-.75*anneau(rr); }
    pc*=.028+1.18*pow(l,.85)*sh; float fr=pow(1.-max(0.,dot(N,-d)),3.); pc+=vec3(1.,.72,.5)*fr*l*.55; pa=1.; c=pc; }
  if(tr>0.){ float r=length(pr); float a=anneau(r); if(!(t>0.&&t<tr)){ vec3 q=pr; float bs=dot(q,sun); float sh=1.; if(bs<0.&&length(q-sun*bs)<R) sh=.06; vec3 rc=mix(vec3(.96,.82,.66),vec3(.66,.60,.74),smoothstep(1.4,2.6,r)); c=mix(c,rc*(.95*sh),a*.88); } }
  float m=sph(vec3(0.),d,vec3(2.3,1.25,-3.4),.13); if(m>0.){ vec3 N=normalize(d*m-vec3(2.3,1.25,-3.4)); float cr=fbm(N*7.); c=vec3(.75,.72,.70)*(.02+max(0.,dot(N,normalize(vec3(.2,.5,.6))))*(.6+.6*cr)); }
  return c;
}

// 4 — Lune gelée : une banquise craquelée sous les pieds, des aurores au-dessus.
vec3 lune(vec3 d){
  vec3 night=mix(vec3(.010,.022,.055),vec3(.02,.06,.11),exp(-abs(d.y)*5.)); vec3 c;
  vec3 J=normalize(vec3(.62,.44,-1.)); 
  if(d.y>-.012){ c=night+starfield(d)*smoothstep(-.01,.12,d.y);
    float az=atan(d.x,-d.z), el=asin(clamp(d.y,-1.,1.)); vec3 ac=vec3(0.);
    for(int k=0;k<5;k++){ float fk=float(k); float x=az*(1.15+.22*fk)+fk*2.3; float wob=noise(vec3(x*1.7,fk*3.1,2.))+.35*noise(vec3(x*5.3,fk,7.)); float base=.10+.085*fk+.24*(wob-.62);
      float env=smoothstep(.34,.74,noise(vec3(x*.85+4.,fk*5.,9.))); float ray=.35+.65*noise(vec3(x*17.,fk*2.,el*1.2))*(.55+.9*noise(vec3(x*61.,fk,el*2.))); float h=(el-base)/(.13+.06*fk);
      float body=smoothstep(-.09,.05,h)*exp(-max(h,0.)*1.55); vec3 tint=mix(vec3(.10,1.,.50),mix(vec3(.10,.55,.85),vec3(.70,.20,.80),smoothstep(.8,2.2,h)),smoothstep(.15,1.3,h)); ac+=tint*body*env*ray*(1.05-.12*fk); }
    c+=ac*.82*smoothstep(-.01,.05,d.y)+vec3(.02,.13,.09)*exp(-el*3.2);
    float t=sph(vec3(0.),d,J*6.,1.05); if(t>0.){ vec3 N=normalize(d*t-J*6.); float lat=N.y*.95+N.x*.25; float tb=fbm(vec3(lat*8.,N.x*3.,2.))-.5; float s=.5+.5*sin(lat*22.+tb*5.); vec3 g=mix(vec3(.30,.46,.66),vec3(.75,.86,.95),s); float l=max(0.,dot(N,normalize(vec3(-.6,.55,.55)))); c=g*(.012+.95*pow(l,.9))+vec3(.45,.75,1.)*pow(1.-max(0.,dot(N,-d)),3.)*l*.6; }
    float hz=fbm(vec3(d.x*5.,d.z*5.,2.))*.075+fbm(vec3(d.x*19.,d.z*19.,5.))*.022-.030; if(d.y<hz){ float s=fbm(vec3(d.x*30.,d.y*60.,d.z*30.)); c=mix(vec3(.035,.085,.13),vec3(.26,.44,.56),smoothstep(.42,.72,s))*(.55+.45*smoothstep(-.01,hz,d.y)); }
  } else { vec2 p=d.xz/-d.y; float far=length(p); float k=ridge(vec3(p*.55,2.)), k2=ridge(vec3(p*1.9,6.)); float crack=smoothstep(.70,.86,k)*exp(-far*.045)+.5*smoothstep(.74,.9,k2)*exp(-far*.12);
    float s=fbm(vec3(p*1.4,3.)); c=mix(vec3(.030,.075,.12),vec3(.16,.30,.40),smoothstep(.3,.75,s)); c=mix(c,vec3(.008,.05,.085),crack*.85); c+=vec3(.05,.45,.45)*pow(crack,4.)*.16; 
    float refl=noise(vec3(p.x*.35,p.y*.12,9.)); c+=vec3(.04,.36,.20)*refl*refl*refl*.42*exp(-far*.03); c=mix(c,vec3(.03,.075,.125),1.-exp(-far*.035)); }
  return c;
}

// 5 — Hyperespace : le fond ; les traits de vitesse sont ajoutés en direct.
vec3 hyper(vec3 d){ float a=acos(clamp(-d.z,-1.,1.)); vec3 p=vec3(normalize(d.xy+1e-4)*1.6,a*.7); float n=fbm(p*2.3+1.), m=fbm(p*vec3(6.,6.,1.)+5.);
  vec3 c=vec3(.008,.012,.045)+vec3(.05,.14,.42)*smoothstep(.35,.8,n)*(.35+.65*exp(-a*.7)); c+=vec3(.42,.12,.38)*smoothstep(.5,.82,m)*.55*smoothstep(.1,1.2,a); c+=vec3(.75,.88,1.)*exp(-a*7.)*.75+vec3(.22,.40,.95)*exp(-a*2.4)*.35; return c; }
`;

const BAKE_FS = `uniform vec4 uTile; uniform float uFace, uWorld; in vec2 vUv;
${SKY_FN}
void main(){ vec2 s=(uTile.xy+vUv*uTile.zw)*2.-1.; vec3 d;
  if(uFace<.5) d=vec3(1.,-s.y,-s.x); else if(uFace<1.5) d=vec3(-1.,-s.y,s.x); else if(uFace<2.5) d=vec3(s.x,1.,s.y);
  else if(uFace<3.5) d=vec3(s.x,-1.,-s.y); else if(uFace<4.5) d=vec3(s.x,-s.y,1.); else d=vec3(-s.x,-s.y,-1.);
  d=normalize(d); vec3 c = uWorld<.5?nebuleuse(d):uWorld<1.5?trounoir(d):uWorld<2.5?geante(d):uWorld<3.5?lune(d):hyper(d);
  c=1.-exp(-c*1.25); // compression douce des hautes lumières
  float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)+fract(sin(dot(gl_FragCoord.yx,vec2(39.346,11.135)))*24634.6345)-1.;
  o=vec4(pow(c,vec3(.80))+n/255.,1.); }`; // le léger bruit évite les bandes visibles dans les dégradés sombres

export class Sky extends Group {
  constructor() {
    super();
    this.queue = [];
    this.target = null;
    this.world = -1;
    this.bakeScene = new Scene();
    this.bakeCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.bakeMat = mat(
      'in vec2 uv; out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      BAKE_FS,
      { uTile: { value: new Vector4(0, 0, 1, 1) }, uFace: { value: 0 }, uWorld: { value: 0 } },
      { precision: 'highp', depthTest: false, depthWrite: false },
    );
    const quad = new Mesh(new PlaneGeometry(2, 2), this.bakeMat);
    quad.frustumCulled = false;
    this.bakeScene.add(quad);

    this.uni = {
      uSky: U.uSky,
      uFade: { value: 0 },
      uHyper: { value: 0 },
      uTime: U.uTime,
      uFever: U.uFever,
      uKick: U.uKick,
      uAll: U.uAll,
      uFlash: U.uFlash,
      uDim: U.uDim,
      uBright: { value: 1 },
      uAccA: U.uAccA,
    };
    // Le ciel est dessiné APRÈS les objets opaques, collé au fond : on ne calcule que les pixels encore vides.
    const m = mat(
      `out vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }`,
      `uniform highp samplerCube uSky; uniform float uFade,uHyper,uFever,uKick,uAll,uFlash,uDim,uBright; uniform highp float uTime; uniform vec3 uAccA; in highp vec3 vD;
      float h1(highp float n){ return fract(sin(n)*43758.547); }
      vec3 streaks(highp vec3 d, highp float sp){ highp float a=atan(d.y,d.x)*18.; highp float r=acos(clamp(-d.z,-1.,1.)); vec3 c=vec3(0.);
        for(int k=0;k<2;k++){ highp float aa=a*(1.+float(k)*1.7)+float(k)*13.; highp float id=floor(aa); float rnd=h1(id*7.13+float(k)*31.); float w=abs(fract(aa)-.5); highp float z=1./(tan(min(r,1.5)*.5)+.02); float ph=fract(z*.16*(.6+rnd)+uTime*sp*(.55+rnd)+rnd*9.);
          float t=smoothstep(.60,.96,ph)*smoothstep(1.,.965,ph)*smoothstep(.42,.02,w)*step(.45,h1(id*3.7+float(k))); c+=t*mix(vec3(.55,.75,1.),vec3(1.,.72,.92),rnd)*smoothstep(.04,.5,r); } return c; }
      void main(){ highp vec3 d=normalize(vD); vec3 c=texture(uSky,d).rgb; float warp=max(uHyper,uFever); 
        c*=(.86+.14*uKick+.12*uAll)*(1.-.62*uDim);
        if(warp>.01){ vec3 s=streaks(d,mix(.55,1.15,uFever)); c+=s*warp*(.45+.55*uAll); c=mix(c,c*vec3(1.25,1.02,.80)+vec3(.10,.05,.0),uFever*.7); }
        c+=uAccA*uFlash*.55; o=vec4(c*uFade*uBright,1.); }`,
      this.uni,
      { side: BackSide, depthWrite: false, depthFunc: 3 },
    );
    this.dome = new Mesh(new BoxGeometry(2, 2, 2), m);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 90;
    this.add(this.dome);
    this.buildStars();
  }

  buildStars(n = 1500) {
    const p = new Float32Array(n * 3),
      a = new Float32Array(n * 4);
    let s = 4321;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) {
      const y = r() * 1.7 - 0.7,
        t = r() * 6.2832,
        q = Math.sqrt(Math.max(0, 1 - y * y));
      p.set([Math.cos(t) * q, Math.min(1, y), Math.sin(t) * q], i * 3);
      const big = r() ** 9,
        w = r();
      a.set([0.0011 + 0.0042 * big, 0.35 + 0.65 * r(), r() * 6.28, w], i * 4);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p, 3));
    g.setAttribute('a', new BufferAttribute(a, 4));
    this.starUni = { uTime: U.uTime, uVpH: U.uVpH, uHigh: U.uHigh, uAmt: { value: 1 }, uDim: U.uDim };
    this.stars = new Points(
      g,
      mat(
        `in vec4 a; out vec4 vC; uniform float uTime,uVpH,uHigh,uAmt,uDim;
      void main(){ vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; float tw=.72+.28*sin(uTime*(1.+2.*a.y)+a.z); 
        gl_PointSize=max(1.6,a.x*uVpH*(1.+.55*uHigh)); vC=vec4(mix(vec3(1.,.80,.62),vec3(.68,.84,1.),a.w)*a.y*tw*(1.+.6*uHigh)*uAmt*(1.-.4*uDim),1.); }`,
        `in vec4 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; float d=dot(q,q); if(d>1.) discard; float k=(1.-d); float s=max(0.,1.-7.*abs(q.x*q.y))*k*k; o=vec4(vC.rgb*(k*k*k*1.4+s*.35),1.); }`,
        this.starUni,
        { blending: AdditiveBlending, transparent: true, depthWrite: false },
      ),
    );
    this.stars.frustumCulled = false;
    this.stars.renderOrder = 1;
    this.add(this.stars);
  }

  // Prépare la cuisson d'un monde : la surface est découpée en tuiles, une ou plusieurs par image, sans bloquer l'affichage.
  load(index, size = 1024) {
    const w = WORLDS[index];
    setCol(U.uAccA, w.a);
    setCol(U.uAccB, w.b);
    setCol(U.uRim, w.rim);
    this.starUni.uAmt.value = w.stars;
    this.wantHyper = w.id === 'hyper' ? 1 : 0;
    if (this.world === index && this.size === size) return;
    this.world = index;
    this.size = size;
    this.next?.dispose();
    this.next = new WebGLCubeRenderTarget(size, {
      format: RGBAFormat,
      type: UnsignedByteType,
      colorSpace: NoColorSpace,
      generateMipmaps: false,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    });
    this.queue = [];
    const n = Math.max(4, Math.round(size / 256)); // tuiles de 256 px : jamais assez grosses pour figer l'image
    for (const face of [5, 0, 1, 2, 3, 4])
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) this.queue.push([face, x / n, y / n, 1 / n]);
    this.total = this.queue.length;
  }

  get ready() {
    return !this.queue.length && !!this.target;
  }

  // À appeler à chaque image : cuit quelques tuiles, puis bascule sur le nouveau ciel en fondu.
  bake(renderer, count = 1) {
    if (!this.queue.length) return false;
    const xr = renderer.xr.enabled,
      prev = renderer.getRenderTarget(),
      auto = renderer.autoClear;
    renderer.xr.enabled = false;
    renderer.autoClear = false;
    for (let i = 0; i < count && this.queue.length; i++) {
      const [face, x, y, s] = this.queue.shift(),
        px = this.size;
      this.bakeMat.uniforms.uFace.value = face;
      this.bakeMat.uniforms.uWorld.value = this.world;
      this.bakeMat.uniforms.uTile.value.set(x, y, s, s);
      this.next.viewport.set(x * px, y * px, s * px, s * px);
      this.next.scissor.set(x * px, y * px, s * px, s * px);
      this.next.scissorTest = true;
      renderer.setRenderTarget(this.next, face);
      renderer.render(this.bakeScene, this.bakeCam);
    }
    renderer.setRenderTarget(prev);
    renderer.xr.enabled = xr;
    renderer.autoClear = auto;
    if (!this.queue.length) {
      this.target?.dispose();
      this.target = this.next;
      this.next = null;
      this.uni.uSky.value = this.target.texture;
      this.uni.uFade.value = 0;
    }
    return true;
  }

  update(dt) {
    this.uni.uFade.value = Math.min(1, this.uni.uFade.value + dt * 1.2);
    this.uni.uHyper.value += (this.wantHyper - this.uni.uHyper.value) * Math.min(1, dt * 3);
  }
}
