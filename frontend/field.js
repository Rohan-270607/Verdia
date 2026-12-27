// Verdia field scene, all round the viewer. Drag to turn 360 degrees, drive(forward, turn) or arrow keys to walk a few steps.
// Usage: const f = createField(canvas); await f.ready; f.set({rain,temp,humidity,nitrogen,growth,soil,land,crop}); f.dispose()
// Plants, soil, grass, trees and sky are made from real photos: plants.js and scenery.js build the shapes, photos/ holds the pictures.
import * as THREE from './vendor/three.module.min.js';
import { Reflector } from './vendor/Reflector.js';
import { PHOTO } from './photos.js';
import { BARK, CARDS, LOOK, ROWS, STEM, TAU, TREES, V3, buildPlant, clamp, hasPhotos, lerp, reseed, rnd, rr } from './plants.js';
import { AIR, AIR_GRID, GRASS, SKY, SOIL_MEAN } from './scene.js';
import { makeScenery } from './scenery.js';

const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const h2 = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x, y) => {
  const i = Math.floor(x),
    j = Math.floor(y);
  let u = x - i,
    v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return lerp(lerp(h2(i, j), h2(i + 1, j), u), lerp(h2(i, j + 1), h2(i + 1, j + 1), u), v);
};
const fbm = (x, y, o = 4) => {
  let a = 0.5,
    s = 0;
  while (o--) {
    s += a * noise(x, y);
    x = x * 2.03 + 17;
    y = y * 2.03 + 9;
    a *= 0.5;
  }
  return s;
};

// ---- field layout: earth bunds between irregular plots ----
const XS = [-108, -84, -62, -45, -30, -16, -2.4, 11, 26, 42, 60, 82, 106],
  ZS = [104, 80, 58, 38, 21, -15, -31, -50, -72, -98],
  CAM = 6;
const lineX = (i, z) => XS[i] + 1.5 * Math.sin(z * 0.05 + (i - 2) * 1.7);
const lineZ = (i, x) => ZS[i] + 1.1 * Math.sin(x * 0.07 + (i - 5) * 2.1);
const Z0 = 3.4,
  X0 = lineX(CAM, Z0) + 0.12,
  YARD = [X0 + 24, Z0 + 26, 8.2]; // start point, and the farmyard behind it
const fromStart = (x, z) => Math.hypot(x - X0, z - Z0);
const bundDist = (x, z) => {
  let d = Math.max(0, Math.hypot(x - YARD[0], z - YARD[1]) - YARD[2]);
  for (let i = 0; i < XS.length; i++) if (Math.abs(x - XS[i]) < 5) d = Math.min(d, Math.abs(x - lineX(i, z)));
  for (let i = 0; i < ZS.length; i++) if (Math.abs(z - ZS[i]) < 5) d = Math.min(d, Math.abs(z - lineZ(i, x)));
  return d;
};
// the crop board at the edge of the path, and the bare corner in front of it
const BZ = Z0 - 5.2,
  BX = lineX(CAM, BZ) + 1.02;
const atBoard = (x, z, room, leaf) => {
  const d = x - lineX(CAM, z),
    t = Z0 - z; // nothing grows between the start point and the board
  return Math.hypot(x - BX, z - BZ) < room || (t > 0.9 && t < 5.45 && d > 0 && d < t * 0.31 + leaf);
};
const plotTone = (x, z) => {
  let a = 0,
    b = 0;
  while (a < XS.length && x > lineX(a, z)) a++;
  while (b < ZS.length && z < lineZ(b, x)) b++;
  return h2(a * 3.1, b * 7.7);
};
const groundY = (x, z) => {
  const d = bundDist(x, z) + (noise(x * 1.7, z * 1.7) - 0.5) * 0.16;
  return -0.11 + (fbm(x * 0.9, z * 0.9, 3) - 0.45) * 0.11 + 0.36 * (1 - smooth(0.2, 0.72, d)) + (noise(x * 6, z * 6) - 0.5) * 0.025;
};
const f3 = a => `vec3(${a.map(v => v.toFixed(4)).join(',')})`;
export const COMMON = /* glsl */ `
precision highp float;
uniform vec3 uFwd;uniform float uTime,uCloud,uHaze,uWet,uRain,uGrowth,uDry,uN,uWind,uArid,uHill,uRipe,uFlood,uPass;uniform mat4 uSM0,uSM1;uniform highp sampler2DShadow uSh0,uSh1;uniform vec2 uHeadAt;uniform vec3 uC0,uC1,uC2,uH0,uH1;
uniform vec3 uSunDir,uSunCol,uAmb,uHor,uSoil,uSpot;uniform vec3 uA[4];uniform vec4 uTurn;uniform vec2 uReach;uniform float uWave;
uniform sampler2D uNoise,uSky,uGrey;
varying vec4 vFog;
float tn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture2D(uNoise,(i+f+.5)/256.).r;}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*tn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.7;a*=.5;}return s;}
// the map: how far the ripple that turns our own crop into the plots of the map has come, for a plant at p
#define START vec2(${X0.toFixed(3)},${Z0.toFixed(1)})
float ripple(vec2 p,float r){return uWave*2.5-min(distance(p,START),190.)*.0062-r*.35;}
// real sky photos: a bright one with clouds and an overcast one
vec3 pano(sampler2D s,float turn,vec3 d,float lod){
  float e=asin(clamp(d.y,-.045,1.));e*=1.-.45*exp(-abs(e)*1.8);
  vec3 t=pow(textureLod(s,vec2(atan(d.x,-d.z)*.15915494+turn,(.5-e*.31830989)/${SKY.sky.rows.toFixed(5)}),lod).rgb,vec3(2.2));return t/max(1.-t,.03);}
vec3 skyAt(vec3 d,float lod){float k=smoothstep(.34,.92,uCloud);vec3 c=vec3(0.);
  if(k<1.)c+=pano(uSky,uTurn.x,d,lod)*vec3(.9,1.,.93)*uTurn.z*(1.-k);if(k>0.)c+=pano(uGrey,uTurn.y,d,max(lod-1.,0.))*uTurn.w*k;return c;}
// light from the whole sky, by the way a surface faces, plus a little thrown up by the soil
vec3 ambient(vec3 n){return uAmb*max(uA[0]+uA[1]*n.y+uA[2]*n.z+uA[3]*n.x,vec3(.04))+uSoil*(uAmb*.3+uSunCol*.10)*max(.5-.5*n.y,0.);}
float shade(sampler2DShadow m,mat4 M,vec3 w,vec2 e){
  vec3 q=(M*vec4(w,1.)).xyz;if(q.x<.002||q.y<.002||q.x>.998||q.y>.998||q.z>1.)return 1.;
  return (texture(m,q+vec3(e.x,e.y*.4,0.))+texture(m,q+vec3(-e.x,-e.y*.4,0.))+texture(m,q+vec3(-e.x*.4,e.y,0.))+texture(m,q+vec3(e.x*.4,-e.y,0.)))*.25;}
// x: shadow of the crop close by, y: shadow of trees and buildings, z: how much x can be trusted here
vec3 sunlight(vec3 w,float b){float n=1.-smoothstep(uSpot.z*.72,uSpot.z*.97,distance(w.xz,uSpot.xy));float on=1.-uCloud*uCloud;
  float a=n>0.?shade(uSh0,uSM0,w+uSunDir*b,vec2(.0005,.0009)):1.;return vec3(mix(1.,a,on),mix(1.,shade(uSh1,uSM1,w+uSunDir*b*5.,vec2(.0005,.0012)),on),n);}
#ifdef VS
void fogAt(vec3 w){vec3 v=w-cameraPosition;float d=length(v);vFog=vec4(skyAt(normalize(vec3(v.x,abs(v.y)*.25+d*.02,v.z)),6.),1.-exp(-pow(d*uHaze,1.15)));}
#endif
vec3 fogged(vec3 c){return mix(c,vFog.rgb,vFog.a);}
// one leaf, stem or fruit: sky light, sunlight, light shining through leaves, and shine. leaf: 1 lets light through
vec3 lit(vec3 c,vec3 N,vec3 V,float ao,float sun,float leaf,float gloss){
  float nl=dot(N,uSunDir),back=pow(max(dot(-V,uSunDir),0.),4.);
  vec3 col=c*ambient(N)*ao+c*c*uSunCol*.42*ao+c*uSunCol*sun*(max(nl,0.)*.82+.03);
  vec3 through=mix(vec3(1.16,.95,.58),vec3(1.05,1.14,.5),smoothstep(1.02,1.5,c.g/max(c.r,.001))); // living leaves glow green, dry ones gold
  col+=leaf*c*through*uSunCol*sun*(max(-nl,0.)*.62+.10)*(.55+1.5*back);
  vec3 H=normalize(V+uSunDir);float nh=max(dot(N,H),0.),F=.04+.96*pow(1.-max(dot(V,H),0.),5.);
  col+=uSunCol*sun*F*(pow(nh,16.)*.3+pow(nh,64.)*.5)*gloss*smoothstep(0.,.12,nl);
  return col+uHor*.05*gloss*ao*pow(1.-max(dot(N,V),0.),3.)*(1.+uWet*1.5);}
// soft cut-out edge that the screen's own smoothing can use
#ifndef VS
float cover(float a,vec2 uv,vec2 size){vec2 x=dFdx(uv*size),y=dFdy(uv*size);float l=.5*log2(max(dot(x,x),dot(y,y))+1e-6);return clamp(mix((a-.45)/max(fwidth(a),.03)+.5,a*1.35,smoothstep(.3,2.2,l)),0.,1.);}
#endif
`;
const OUT = `\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n`;

export const PLANT_VS = `
attribute vec3 aSide,iPos,iVar;attribute vec2 iRot;attribute vec4 aInfo,aUv;varying vec3 vW,vN;varying vec4 vI;varying vec2 vU,vG;
void main(){
  if(uWave>0.&&uPass<1.5&&ripple(iPos.xz,iVar.x)>.5||uPass<.5&&distance(cameraPosition.xz,iPos.xz)+(iVar.x-.5)*uReach.y>uReach.x){gl_Position=vec4(9.,9.,9.,1.);return;}
  float g=clamp(uGrowth+(iVar.y-.5)*.10+(iVar.x-.5)*.05,0.,1.),t=aInfo.x,h=mix(.24,1.,smoothstep(.0,.62,g)),s=iVar.z;
  vec3 p=position;p.xz*=mix(.62,1.,h)*(1.+uDry*.35);p.y*=h*(1.-uDry*.22);
  p.y-=smoothstep(.65,1.,g)*t*t*.05*step(.99,uRipe);
  float vis=aInfo.z>1.5&&aInfo.z<2.5?smoothstep(uHeadAt.x,uHeadAt.y,g)*(1.-uDry*.5):1.;
  mat2 R=mat2(iRot.x,-iRot.y,iRot.y,iRot.x);p.xz=R*p.xz;
  vec3 w=iPos+p*s;
  float gust=tn(iPos.xz*.16-uTime*vec2(.95,.35))*1.3-.32,fl=sin(uTime*(2.6+aInfo.y*2.)+aInfo.y*30.+iPos.x*2.)*.18;
  vec2 wd=vec2(.86,.42)*(gust+fl)*.24*uWind*t*t*s*h*step(uPass,.5);w.xz+=wd;w.y-=dot(wd,wd)*.6;
  vec3 V=normalize(cameraPosition-w),sd=aSide,n=normal;float way=aInfo.w;vU=aUv.xy;
  float d=distance(cameraPosition,w),L=length(aSide)+1e-5,wm=L<.02?max(1.,uPass>.5?.0016/L:d*.00050/L):1.;
  if(way<.5){sd.xz=R*sd.xz;n.xz=R*n.xz;}
  else if(way<1.5){vec3 a=sd/L;a.xz=R*a.xz;vec3 x=normalize(cross(a,V));sd=x*L;n=normalize(V-a*dot(V,a)+x*.95);}
  else{vec3 X=normalize(cross(vec3(0.,1.,0.),V)),Y=cross(V,X);
    if(way<2.5){sd=X*aSide.x+Y*aSide.y;n=normalize(V+(X*normal.x+Y*normal.y)*.7);}
    else{sd.xz=R*sd.xz;n.xz=R*n.xz;vU=aUv.xy+aUv.zw*.95*vec2(dot(n,X),-dot(n,Y));}}
  w+=sd*wm*vis*(aInfo.z<1.5?mix(.62,1.,h):1.)*mix(s,1.,.3);
  vW=w;vN=n;vI=aInfo;vG=vec2(g,iVar.x);
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`;
// colour of one point of a plant: the photo, moved towards the colour for its age, feeding and thirst
export const PLANT_FS = `
varying vec3 vW,vN;varying vec4 vI;varying vec2 vU,vG;uniform sampler2D uMap;uniform vec3 uM0,uM1,uM2,uM3,uStem,uBark;uniform vec2 uPx;
void main(){
  vec4 px=texture2D(uMap,vU);
  if(uPass>.5&&uPass<1.5){if(px.a<.45)discard;gl_FragColor=vec4(1.);return;}
  float a=uPass>1.5?1.:cover(px.a,vU,uPx);if(a<.05||(uPass>1.5&&px.a<.5))discard;
  float t=vI.x,r=vI.y,k=vI.z,g=vG.x,v=vG.y;
  vec3 V=normalize(cameraPosition-vW),N=normalize(vN);if(dot(N,V)<0.&&vI.w<.5)N=-N;
  float ripe=smoothstep(.66,.98,g+(r-.5)*.24+t*.08)*uRipe,young=step(1.2,t);
  vec3 c,d;
  if(k<1.5){
    c=mix(uC0,uC1,smoothstep(.15,.55,g));c=mix(c,vec3(.30,.36,.05),(1.-uN)*.62);
    if(k>.5)c=mix(c*1.25,uStem,.65);
    c=mix(c,uC2*.85,ripe*.9);
    float parch=clamp(uDry*1.15-.25+r*.35*uDry+t*.25*uDry,0.,.93);c=mix(c,vec3(.36,.265,.12),parch);
    c=mix(c,c*vec3(1.28,1.16,.85),min(t,1.)*.45);c=mix(c,c*vec3(1.75,1.55,1.),young);
    d=px.rgb/(k<.5?uM0:uM1);d=mix(vec3(dot(d,vec3(.3,.6,.1))),d,mix(1.,.45,max(ripe,parch)));
    c*=.80+.40*v;c*=.82+.36*fract(r*7.31);
    float tip=smoothstep(.80,1.,fract(r*5.17)*.3+t*.0+max(vI.w,0.)*0.);c=mix(c,vec3(.30,.22,.09),tip*.0);
  }else if(k<2.5){
    float m=smoothstep(.70,.94,g+(r-.5)*.14);c=mix(uH0,uH1,m);d=px.rgb/uM2;d=mix(vec3(dot(d,vec3(.3,.6,.1))),d,mix(.35,1.,m));c*=.82+.36*r;
  }else{c=uBark;d=pow(px.rgb/uM3,vec3(.7));c*=.75+.4*tn(vW.xz*3.+vW.y*2.);}
  c*=min(d,vec3(4.));
  if(k<1.5&&dot(normalize(vN),V)<0.&&vI.w<.5)c*=vec3(1.12,1.08,1.35); // undersides are paler
  if(uPass>1.5){gl_FragColor=vec4(uPass<2.5?sqrt(clamp(c,0.,1.)):N*.5+.5,1.);return;}
  float dist=distance(cameraPosition,vW);
  if(dist<4.5){ // veins and grain catch the light
    float hh=dot(px.rgb,vec3(.3,.6,.1)),q=(k>2.5?.028:.006)*(1.-dist/4.5);vec3 dx=dFdx(vW),dy=dFdy(vW),r1=cross(dy,N),r2=cross(N,dx);float dt=dot(dx,r1);
    vec3 gr=sign(dt)*(dFdx(hh)*r1+dFdy(hh)*r2)*q/max(k<.5?uM0.g:.3,.05);N=normalize(abs(dt)*N-clamp(gr,-abs(dt)*.9,abs(dt)*.9));}
  float ao=k>2.5?mix(.55,.8,min(t*2.,1.)):mix(.10,1.,smoothstep(.02,.88,t));
  vec3 L=sunlight(vW,.035);float sun=k>2.5?mix(.6,L.x,L.z)*L.y:mix(smoothstep(.30,.95,t),max(L.x*mix(.6,1.,min(t,1.)),.38*smoothstep(.5,1.,t)),L.z)*L.y;
  gl_FragColor=vec4(lit(c,N,V,ao,sun,k<1.5?1.:k<2.5?(vI.w>2.5?.03:.25):0.,k>2.5?.15:mix(1.,.45,ripe)),a);${OUT}
}`;

// hills: height of near ranges; snow: high Himalayan wall; sun: direction; far: treeline species
const LAND = {
  coast: { hill: 1, trees: 'palms', far: 'broad', arid: 0, haze: 1 },
  delta: { hill: 0.1, trees: 'palms', far: 'broad', arid: 0, haze: 1.15 },
  plains: { hill: 0, trees: 'poplars', far: 'broad', arid: 0.1, haze: 1.25 },
  plateau: { hill: 0.42, trees: 'broad', far: 'broad', arid: 0.4, haze: 0.95 },
  desert: { hill: 0.26, trees: 'acacia', far: 'scrub', arid: 0.92, haze: 1.2 },
  green: { hill: 0.95, trees: 'lush', far: 'broad', arid: 0, haze: 1.1 },
  himalaya: { hill: 0.42, snow: 1, trees: 'conifers', far: 'pines', arid: 0, haze: 0.42, sun: [-0.72, 0.5, 0.22] },
  cold: { hill: 0.5, snow: 1, trees: 'poplars', far: 'scrub', arid: 0.7, haze: 0.3, sun: [-0.72, 0.5, 0.22] },
};

export function createField(canvas, { still = false, corner = true } = {}) {
  // corner: leave a bare corner for the crop board
  reseed(7);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NoToneMapping; // the last pass has a curve of its own, which keeps yellow yellow
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(40, 1, 0.06, 5200),
    plants = new THREE.Group(),
    pictures = new THREE.Group(),
    woods = new THREE.Group();
  scene.add(plants, pictures, woods);
  camera.layers.enable(1);

  // ---- photos ----
  const loading = [],
    allTextures = [];
  const photo = (name, { colour = true, repeat = false, sharp = 1, mips = true } = {}) => {
    let done;
    const wait = new Promise(r => (done = r)),
      t = new THREE.TextureLoader().load(new URL(`./photos/${name}.webp`, import.meta.url).href, done, undefined, () => {
        console.error('photo missing: ' + name);
        done();
      });
    t.flipY = false;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(sharp, renderer.capabilities.getMaxAnisotropy());
    t.generateMipmaps = mips;
    if (!mips) t.minFilter = THREE.LinearFilter;
    t.wait = wait;
    loading.push(wait);
    allTextures.push(t);
    return t;
  };
  const skyTex = photo('sky', { colour: false }),
    greyTex = photo('grey', { colour: false });
  skyTex.wrapS = greyTex.wrapS = THREE.RepeatWrapping;

  const nd = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 256;
  const ntex = new THREE.DataTexture(nd, 256, 256);
  ntex.wrapS = ntex.wrapT = THREE.RepeatWrapping;
  ntex.magFilter = ntex.minFilter = THREE.LinearFilter;
  ntex.needsUpdate = true;
  const C = (r, g, b) => new THREE.Color(r, g, b),
    U = {
      uTime: { value: 0 },
      uCloud: { value: 0.3 },
      uHaze: { value: 0.003 },
      uWet: { value: 0.5 },
      uRain: { value: 0 },
      uGrowth: { value: 0.6 },
      uDry: { value: 0 },
      uN: { value: 0.6 },
      uWind: { value: 1 },
      uArid: { value: 0 },
      uHill: { value: 1 },
      uFlood: { value: 1 },
      uPass: { value: 0 },
      uSM0: { value: new THREE.Matrix4() },
      uSM1: { value: new THREE.Matrix4() },
      uSh0: { value: null },
      uSh1: { value: null },
      uSpot: { value: new THREE.Vector3(X0, Z0, 10) },
      uFwd: { value: new THREE.Vector3(0, 0, -1) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: C(3, 2.4, 1.7) },
      uAmb: { value: C(0.5, 0.6, 0.7) },
      uA: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
      uHor: { value: C(0.7, 0.7, 0.7) },
      uSoil: { value: C(0.2, 0.1, 0.05) },
      uWave: { value: 0 },
      uTurn: { value: new THREE.Vector4(0, 0, 0.42, 0.42) },
      uSky: { value: skyTex },
      uGrey: { value: greyTex },
      uNoise: { value: ntex },
    };
  const mat = (vs, fs, o = {}) =>
    new THREE.ShaderMaterial({
      uniforms: { ...U, ...(o.u || {}) },
      vertexShader: '#define VS\n' + COMMON + vs,
      fragmentShader: COMMON + fs,
      side: o.side ?? THREE.FrontSide,
      transparent: !!o.t,
      depthWrite: o.dw ?? true,
      alphaToCoverage: !!o.cut,
    });
  const add = (g, m, layer = 0, order = 0) => {
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    o.layers.set(layer);
    o.renderOrder = order;
    scene.add(o);
    return o;
  };

  // ---- sky ----
  const sky = add(
    new THREE.SphereGeometry(1200, 48, 24),
    mat(
      `varying vec3 vD;void main(){vD=position;gl_Position=(projectionMatrix*modelViewMatrix*vec4(position,1.)).xyww;}`,
      `varying vec3 vD;void main(){vec3 d=normalize(vD);vec3 c=mix(skyAt(d,0.),skyAt(normalize(vec3(d.x,abs(d.y)*.25+.02,d.z)),6.),exp(-max(d.y,0.)*26.));float s=max(dot(d,uSunDir),0.),k=1.-smoothstep(.2,.8,uCloud);
c+=uSunCol*(pow(s,700.)*.85+pow(s,60.)*.05)*k;gl_FragColor=vec4(c,1.);${OUT}}`,
      { side: THREE.BackSide, dw: false },
    ),
    0,
    10,
  );

  // ---- ground ----
  const uFields = { value: Array.from({ length: 8 }, () => V3(0.08, 0.12, 0.03)) };
  {
    const nx = 480,
      nz = 350,
      out = 9,
      pos = [],
      b = [],
      idx = [];
    for (let j = 0; j <= nz + out; j++)
      for (let i = 0; i <= nx; i++) {
        const R = j > nz ? 315 * Math.pow(1.34, j - nz) : j ? 0.35 * Math.pow(900, (j - 1) / (nz - 1)) : 0,
          a = ((i % nx) / nx) * TAU,
          x = X0 + Math.cos(a) * R,
          z = Z0 + Math.sin(a) * R,
          e = smooth(112, 122, R);
        pos.push(x, lerp(R < 122 ? groundY(x, z) : 0, 0.1, e), z);
        b.push(Math.max(e, R < 122 ? 1 - smooth(0.25, 0.85, bundDist(x, z)) : 1));
        if (i < nx && j < nz + out) {
          const k = j * (nx + 1) + i;
          idx.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(b, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    const o = { repeat: true, sharp: 8 };
    add(
      g,
      mat(
        `attribute float aB;varying float vB;varying vec3 vW,vN;void main(){vW=position;vN=normal;vB=aB;fogAt(vW);gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
        `
varying float vB;varying vec3 vW,vN;uniform sampler2D tSoil,tSoilN,tTurf,tCrack,tCrackN;uniform vec3 uFields[8];
void main(){
  vec3 to=cameraPosition-vW;float dist=length(to);vec3 V=to/dist;float near=1.-smoothstep(6.,34.,dist);
  vec2 p=vW.xz,q=mat2(.8,.6,-.6,.8)*p;
  vec3 a=texture2D(tSoil,p*.55).rgb,b=texture2D(tSoil,q*.19+.37).rgb,d=mix(a,b,.4)/${f3(SOIL_MEAN.soil)};
  vec3 soil=uSoil*mix(vec3(dot(d,vec3(.333))),d,.55)*(.74+.5*fbm(p*.5));
  vec3 nt=texture2D(tSoilN,p*.55).xyz*2.-1.;
  float dry=smoothstep(.05,.75,uDry)*(1.-smoothstep(.2,.7,vB));
  if(dry>.01){vec3 k=texture2D(tCrack,p*.33).rgb/${f3(SOIL_MEAN.crack)},kn=texture2D(tCrackN,p*.33).xyz*2.-1.;float kl=dot(k,vec3(.333));soil=mix(soil,uSoil*1.3*mix(vec3(kl),k,.4)*kl*kl,dry);nt=mix(nt,kn*vec3(1.7,1.7,1.),dry);}
  float g=smoothstep(.36,.60,fbm(p*1.3+4.)+.2*vB)*smoothstep(.08,.6,vB)*(1.-max(uDry*.6,uArid*.78));
  vec3 tf=texture2D(tTurf,q*.5).rgb/${f3(SOIL_MEAN.turf)};
  vec3 c=mix(soil,mix(vec3(.10,.13,.03),vec3(.19,.145,.06),max(uDry,uArid*.5))*mix(vec3(dot(tf,vec3(.333))),tf,.75),g*.88);
  vec3 N=normalize(vN);if(N.y<0.)N=-N;N=normalize(N+vec3(nt.x,0.,-nt.y)*mix(.2,1.,near));
  float wide=smoothstep(113.,121.,distance(p,START));
  if(wide>0.){ // other people's farms, as far as you can see
    vec2 r=mat2(.97,.24,-.24,.97)*p;r+=vec2(tn(r*.011),tn(r*.011+9.))*34.;vec2 u=r/vec2(31.,21.);u.x+=.5*mod(floor(u.y),2.);vec2 id=floor(u),f=fract(u);vec4 h=texture2D(uNoise,(id+.5)/256.);
    vec3 crop=uFields[int(h.r*7.99)]*(.78+.44*h.g);float line=(h.b>.5?r.x:r.y),fade=1.-smoothstep(90.,420.,dist);crop*=1.+.34*sin(line*3.6)*fade+(tn(p*.9)-.5)*.5*fade+(fbm(p*.07)-.5)*.5;
    float rim=min(min(f.x,1.-f.x)*31.,min(f.y,1.-f.y)*21.)+(tn(p*.6)-.5)*.9;c=mix(c,mix(vec3(.085,.115,.03)*(.7+.6*tn(p*.35)),crop,smoothstep(.6,1.3,rim)),wide);N=normalize(mix(N,vec3(0.,1.,0.),wide*.8));}
  float wet=clamp(max(uWet,smoothstep(.10,-.04,vW.y)*(1.-uDry)*mix(.22,1.,uFlood)),0.,1.);
  c=mix(c*1.1,c*.45,wet*(1.-g*.5));
  float dl=max(dot(N,uSunDir),0.);
  vec3 L=sunlight(vW+N*.02,.03);float sun=mix(.30+.70*vB,L.x,L.z)*L.y;
  vec3 col=c*(ambient(N)*(.55+.45*vB)+uSunCol*(dl*1.1+.02+.22*wide)*sun);
  if(wet>.05){vec3 R=reflect(-V,normalize(mix(vec3(0.,1.,0.),N,.55)));R.y=abs(R.y);float F=.03+.6*pow(1.-max(dot(N,V),0.),5.);col+=skyAt(R,5.)*F*wet*(1.-g)*(.35+.65*sun);}
  gl_FragColor=vec4(fogged(col),1.);${OUT}
}`,
        {
          u: {
            uFields,
            tSoil: { value: photo('soil', o) },
            tSoilN: { value: photo('soil_n', { ...o, colour: false }) },
            tTurf: { value: photo('turf', o) },
            tCrack: { value: photo('crack', o) },
            tCrackN: { value: photo('crack_n', { ...o, colour: false }) },
          },
        },
      ),
    );
  }

  // ---- water: true mirrored render, broken up by ripples and rain rings ----
  const waterShader = {
    name: 'water',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
    vertexShader:
      '#define VS\n' +
      COMMON +
      `uniform mat4 textureMatrix;varying vec4 vUv;varying vec3 vW;void main(){vUv=textureMatrix*vec4(position,1.);vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;fogAt(vW);gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader:
      COMMON +
      `uniform sampler2D tDiffuse;varying vec4 vUv;varying vec3 vW;
vec2 rings(vec2 p,float o){vec2 i=floor(p);vec4 r=texture2D(uNoise,(i+o+.5)/256.);float t=fract(uTime*(.8+r.z*.5)+r.w);vec2 q=fract(p)-.5-(r.xy-.5)*.4;float d=length(q),w=t*.46;float a=sin((d-w)*62.)*exp(-pow((d-w)*20.,2.))*(1.-t)*(1.-t);return normalize(q+1e-4)*a*step(r.x*.8+.1,uRain);}
float hh(vec2 p){return tn(p*2.3+uTime*vec2(.35,.22))*.6+tn(p*5.9-uTime*vec2(.42,-.5))*.3+tn(p*14.+uTime*.9)*.1;}
void main(){
  vec3 V=cameraPosition-vW;float dist=length(V);V/=dist;
  float e=.04;vec2 p=vW.xz;
  vec2 n=vec2(hh(p+vec2(e,0.))-hh(p-vec2(e,0.)),hh(p+vec2(0.,e))-hh(p-vec2(0.,e)))/(2.*e)*(.022+.03*uRain+.008*uWind);
  float nr=1.-smoothstep(5.,26.,dist);
  n+=(rings(p*2.1,0.)+rings(p*3.3+7.3,31.)+rings(p*1.4+2.1,77.))*.38*nr;
  n*=1./(1.+dist*.05);
  vec3 N=normalize(vec3(-n.x,1.,-n.y));
  vec2 uv=vUv.xy/vUv.w+n*vec2(.42,.75);
  vec3 r=min(texture2D(tDiffuse,uv).rgb,vec3(9.));
  float F=.025+.975*pow(1.-max(dot(N,V),0.),5.);
  vec3 L=sunlight(vW,.03);vec3 body=(uSoil*.42+vec3(.030,.038,.022))*(uAmb*.5+uSunCol*.12*mix(.6,L.x,L.z)*L.y);
  float a=mix(.62,1.,F);
  vec3 c=mix(body,r,clamp(F*1.15+.06,0.,1.));
  gl_FragColor=vec4(fogged(c),a);${OUT}
}`,
  };
  const water = new Reflector(new THREE.PlaneGeometry(260, 260, 24, 24), {
    textureWidth: 1024,
    textureHeight: 576,
    shader: waterShader,
    clipBias: 0.002,
    multisample: 2,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(X0, 0, Z0);
  water.material.transparent = true;
  water.renderOrder = 2;
  water.frustumCulled = false;
  Object.assign(water.material.uniforms, U);
  scene.add(water);

  // ---- crops. Close by: true 3D plants. Further out: pictures taken of those same plants, always facing you ----
  const CARD_VS = `
attribute vec3 iPos,iVar;uniform vec4 uCard;uniform float uWide,uTall;varying vec2 vU;varying vec3 vW,vR,vF;varying vec3 vT;
void main(){
  bool sh=uPass>.5;vec3 V=sh?uSunDir*50.:cameraPosition-iPos;float dc=length(V.xz);
  if(uWave>0.&&ripple(iPos.xz,iVar.x)>.5||!sh&&cameraPosition.y>.2&&dc+(iVar.x-.5)*uReach.y<=uReach.x){gl_Position=vec4(9.,9.,9.,1.);return;}
  vF=normalize(vec3(V.x,0.,V.z));vR=vec3(vF.z,0.,-vF.x);
  float fl=fract(iVar.x*7.31)<.5?-1.:1.,s=iVar.z,y=position.y*uCard.w,hh=uCard.y*s;
  vec3 w=iPos+vR*position.x*uCard.x*s*uWide+vec3(0.,y*hh,0.);
  if(!sh)w-=vF*y*hh*clamp(V.y/max(dc,1.),0.,1.1)*.55; // lean back a little under a high eye
  float gust=tn(iPos.xz*.16-uTime*vec2(.95,.35))*1.3-.32;w.xz+=vec2(.86,.42)*gust*.2*uWind*y*y*min(hh,1.6)*step(uPass,.5);
  vU=vec2((floor(fract(iVar.x*3.77)*uCard.z)+position.x*fl+.5)/uCard.z,y);vT=vec3(min(position.y*uTall*1.04,1.),fl,iVar.x);vW=w;fogAt(w);
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`;
  const CARD_FS = `
varying vec2 vU;varying vec3 vW,vR,vF,vT;uniform sampler2D uCA,uCN;uniform float uLeafy,uUp;uniform vec2 uPx;
void main(){
  vec4 A=texture2D(uCA,vU);
  if(uPass>.5){if(A.a<.4)discard;gl_FragColor=vec4(1.);return;}
  float a=cover(A.a,vU,uPx);if(a<.05)discard;
  A.rgb/=max(A.a,.004);vec4 B=texture2D(uCN,vU);vec3 n=B.xyz/max(B.a,.004)*2.-1.,N=normalize(vR*n.x*vT.y+vec3(0.,1.,0.)*(n.y+uUp)+vF*n.z),V=normalize(cameraPosition-vW),c=A.rgb*A.rgb;
  float t=vT.x,pt=tn(vW.xz*.22)*.6+tn(vW.xz*.9)*.4;c*=(.84+.32*vT.z)*(.76+.48*pt);
  float ao=mix(.10,1.,smoothstep(.02,.88,t)),sun=mix(.85,smoothstep(.30,.95,t)*.9,uLeafy)*sunlight(vW,.05).y;
  gl_FragColor=vec4(fogged(lit(c,N,V,ao,sun,.78,.6)),a);${OUT}
}`;
  // plants are split into square patches so that only those in view are drawn. All patches of a list share one buffer:
  // hundreds of small ones would freeze the picture for a second when a crop is first shown
  const patches = (list, size, tall) => {
    const m = new Map(),
      data = new Float32Array(list.length * 8);
    for (const o of list) {
      const k = Math.round((o[0] - X0) / size) + ',' + Math.round((o[2] - Z0) / size);
      (m.get(k) || m.set(k, []).get(k)).push(o);
    }
    const buffer = new THREE.InstancedInterleavedBuffer(data, 8);
    let at = 0;
    return [...m.values()].map(l => {
      for (let i = l.length - 1; i > 0; i--) {
        const j = (rnd() * (i + 1)) | 0;
        [l[i], l[j]] = [l[j], l[i]];
      }
      const box = new THREE.Box3(),
        start = at;
      for (const o of l) {
        data.set([o[0], o[1], o[2], Math.cos(o[3]), Math.sin(o[3]), o[4], o[5], o[6]], at * 8);
        at++;
        box.expandByPoint(V3(o[0], o[1], o[2]));
      }
      const ball = box.getBoundingSphere(new THREE.Sphere());
      ball.center.y += tall * 0.5;
      ball.radius += tall * 0.5 + 0.9;
      return { ball, n: l.length, buffer, start };
    });
  };
  const inst = (g, cells, layer, material, group) =>
    cells.map(c => {
      const h = new THREE.InstancedBufferGeometry();
      for (const k in g.attributes) h.setAttribute(k, g.attributes[k]);
      h.setIndex(g.index);
      h.userData = { ...g.userData, n: c.n };
      for (const [n, size, from] of [
        ['iPos', 3, 0],
        ['iRot', 2, 3],
        ['iVar', 3, 5],
      ])
        h.setAttribute(n, new THREE.InterleavedBufferAttribute(c.buffer, size, c.start * 8 + from));
      h.instanceCount = c.n;
      h.boundingSphere = c.ball;
      const o = new THREE.Mesh(h, material);
      o.layers.set(layer);
      group.add(o);
      return o;
    });
  const plane = new THREE.InstancedBufferGeometry();
  plane.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  plane.setIndex([0, 1, 2, 0, 2, 3]);
  // where plants stand: rows in every plot, none on the paths
  const plant = (r0, r1, sx, sz, s0, s1, clear = 0, straight = false) => {
    const list = [];
    for (let z = Z0 + r1; z > Z0 - r1; z -= sz)
      for (let x = X0 - r1; x < X0 + r1; x += sx) {
        const d = fromStart(x, z);
        if (d < r0 || d >= r1 || (clear && d < clear + 1.7)) continue;
        const jit = clear ? 0.1 : 1,
          px = x + (rnd() - 0.5) * sx * 0.45 * jit,
          pz = z + (rnd() - 0.5) * sz * 0.5 * jit;
        if (
          rnd() < 0.02 ||
          bundDist(px, pz) < (clear || 0.6 + rnd() * 0.1) ||
          (corner && atBoard(px, pz, clear ? 2.1 : 0.3, sx > 0.3 || clear ? 0.62 : 0.05))
        )
          continue;
        list.push([
          px,
          groundY(px, pz) - 0.02,
          pz,
          straight ? (rnd() < 0.5 ? 0 : Math.PI) : rnd() * TAU,
          rnd(),
          plotTone(px, pz),
          rr(s0, s1) * (0.82 + 0.36 * noise(px * 0.4, pz * 0.4)),
        ]);
      }
    return list;
  };
  const VARIANTS = 4,
    bakeCam = new THREE.OrthographicCamera(),
    bakeScene = new THREE.Scene();
  bakeCam.layers.enableAll();
  // builds one crop: close plants, a small clump to photograph, and the pictures that stand further out
  function makeCrop(name) {
    reseed(17 + name.length * 31 + name.charCodeAt(0));
    const T = TREES[name],
      [sx, sz] = ROWS[name],
      [w, h, gx, gz] = CARDS[name],
      M = PHOTO[name].mean,
      K = LOOK[name],
      v3 = a => ({ value: V3(...a) }),
      map = photo(name, { sharp: 4 }),
      near = T ? 14.5 : h < 0.5 && !gx ? 13 : h > 1.5 ? 8.4 : 7.2,
      own = {
        uC0: { value: C(...K[0]) },
        uC1: { value: C(...K[1]) },
        uC2: { value: C(...K[2]) },
        uH0: { value: C(...K[3]) },
        uH1: { value: C(...K[4]) },
        uHeadAt: { value: new THREE.Vector2(K[5], K[6]) },
        uRipe: { value: K[7] },
        uReach: { value: new THREE.Vector2(near, T ? 1.6 : 1.4) },
        uMap: { value: map },
        uPx: { value: new THREE.Vector2(...PHOTO[name].size) },
        uM0: v3(M[0]),
        uM1: v3(M[1]),
        uM2: v3(M[2]),
        uM3: v3(M[3]),
        uStem: v3(STEM[name] || [0.1, 0.16, 0.035]),
        uBark: v3(BARK[name] || [0.15, 0.12, 0.09]),
      };
    const leafMat = mat(PLANT_VS, PLANT_FS, { side: THREE.DoubleSide, cut: true, u: own });
    const geos = [0, 1].map(v => buildPlant(name, v));
    const crop = { name, map, own, geos, near: [], cards: [], tall: T ? T[1] : h, w, h };
    const straight = name === 'grapes',
      gap = T ? T[0] : 0;
    // close plants: enough for every place you can walk to
    const all = gx
      ? plant(name === 'maize' || name === 'jute' || name === 'pigeonpeas' ? 1.15 : 0, 9 + near + 0.8, sx, sz, 0.86, 1.06)
      : plant(0, 43, sx, sz, 0.88, 1.08, gap, straight);
    const close = all.filter(o => fromStart(o[0], o[2]) < 9 + near + 0.8);
    patches(close, T ? 8 : 3, crop.tall).forEach((c, i) => crop.near.push(...inst(geos[i % 2], [c], 1, leafMat, plants)));
    crop.trunks = T ? close.map(p => [p[0], p[2], T[2]]) : [];
    // the pictures
    const res = Math.min(T ? 150 : 270, 2040 / (VARIANTS * w), 1000 / h),
      pw = Math.round(w * res),
      ph = Math.round(h * res),
      target = () =>
        new THREE.WebGLRenderTarget(pw * VARIANTS, ph, {
          samples: 4,
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
          magFilter: THREE.LinearFilter,
          anisotropy: 4,
        });
    crop.shot = [target(), target()];
    crop.size = [pw, ph];
    crop.clumps = Array.from({ length: VARIANTS }, (_, v) => {
      const l = [];
      if (!gx) l.push([0, 0, 0, straight ? (v % 2) * Math.PI : rnd() * TAU, rnd(), rnd(), 1]);
      else
        for (let z = -gz * 0.6; z <= gz * 0.6; z += sz)
          for (let x = -w / 2 + sx * 0.7; x <= w / 2 - sx * 0.7; x += sx * 0.92)
            l.push([x + rr(-0.2, 0.2) * sx, 0, z + rr(-0.2, 0.2) * sz, rnd() * TAU, rnd(), rnd(), rr(0.84, 1.04)]);
      const g = new THREE.InstancedBufferGeometry(),
        s = geos[v % 2];
      for (const k in s.attributes) g.setAttribute(k, s.attributes[k]);
      g.setIndex(s.index);
      g.userData = { ...s.userData };
      g.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(l.flatMap(o => [o[0], o[1], o[2]])), 3));
      g.setAttribute('iRot', new THREE.InstancedBufferAttribute(new Float32Array(l.flatMap(o => [Math.cos(o[3]), Math.sin(o[3])])), 2));
      g.setAttribute('iVar', new THREE.InstancedBufferAttribute(new Float32Array(l.flatMap(o => [o[4], o[5], o[6]])), 3));
      g.instanceCount = l.length;
      const o = new THREE.Mesh(g, leafMat);
      o.frustumCulled = false;
      return o;
    });
    const cardMat = wide =>
      mat(CARD_VS, CARD_FS, {
        side: THREE.DoubleSide,
        cut: true,
        u: {
          uCA: { value: crop.shot[0].texture },
          uCN: { value: crop.shot[1].texture },
          uPx: { value: new THREE.Vector2(pw * VARIANTS, ph) },
          uTall: { value: h / geos[0].userData.tall },
          uCard: (crop.uCard ??= { value: new THREE.Vector4(w, h, VARIANTS, 1) }),
          uWide: { value: wide },
          uReach: own.uReach,
          uLeafy: { value: T ? 0.35 : 1 },
          uUp: { value: gx || T || h > 0.5 ? 0.4 : 2 },
        },
      });
    const m1 = cardMat(1),
      m2 = cardMat(T || !gx ? 1.1 : 1.35);
    const mid = gx ? plant(0, 43, gx, gz, 0.92, 1.08) : all,
      far = T ? plant(43, 115, sx * 1.2, sz * 1.2, 0.95, 1.15, gap, straight) : plant(43, 115, (gx || sx) * 2.1, (gz || sz) * 2.1, 1.2, 1.45);
    crop.cards.push(
      ...inst(plane, patches(mid, T ? 14 : 9, crop.tall), 0, m1, pictures),
      ...inst(plane, patches(far, 26, crop.tall), 0, m2, pictures),
    );
    crop.mats = [leafMat, m1, m2];
    return crop;
  }
  // photographs the clumps from the side: once for colour, once for the way each point faces
  function bake(crop) {
    const [pw, ph] = crop.size,
      h = lerp(0.24, 1, smooth(0, 0.62, U.uGrowth.value + 0.06)) * (1 - U.uDry.value * 0.22),
      top = clamp(h * 1.03 + 0.04, 0.2, 1),
      heads = U.uGrowth.value > crop.own.uHeadAt.value.x - 0.08,
      was = renderer.getClearColor(new THREE.Color()),
      wasA = renderer.getClearAlpha();
    crop.uCard.value.w = top;
    Object.assign(bakeCam, { left: -crop.w / 2, right: crop.w / 2, bottom: 0, top: crop.h, near: 1, far: 60 });
    bakeCam.position.set(0, crop.h * 0.55, 30);
    bakeCam.rotation.set(0, 0, 0);
    bakeCam.top = crop.h - crop.h * 0.55;
    bakeCam.bottom = -crop.h * 0.55;
    bakeCam.updateProjectionMatrix();
    bakeCam.updateMatrixWorld();
    renderer.autoClear = false;
    renderer.setClearColor(0, 0);
    crop.shot.forEach((t, i) => {
      U.uPass.value = 2 + i;
      t.scissorTest = false;
      t.viewport.set(0, 0, pw * VARIANTS, ph);
      renderer.setRenderTarget(t);
      renderer.clear();
      crop.clumps.forEach((o, v) => {
        o.geometry.setDrawRange(0, heads ? o.geometry.userData.all : o.geometry.userData.leafEnd);
        t.viewport.set(v * pw, 0, pw, ph);
        t.scissor.set(v * pw, 0, pw, ph);
        t.scissorTest = true;
        renderer.setRenderTarget(t);
        bakeScene.add(o);
        renderer.render(bakeScene, bakeCam);
        bakeScene.remove(o);
      });
    });
    renderer.autoClear = true;
    renderer.setClearColor(was, wasA);
    renderer.setRenderTarget(null);
    U.uPass.value = 0;
  }

  // ---- grass, weeds, straw and fallen leaves, from scanned plants ----
  const G_IDS = [
      'large_a_0',
      'large_a_1',
      'large_b_0',
      'large_b_1',
      'mid_a_0',
      'mid_a_1',
      'mid_b_0',
      'mid_b_1',
      'mid_c_0',
      'mid_c_1',
      'small_a_0',
      'small_a_1',
      'tall_a_0',
      'tall_b_0',
      'tall_c_0',
      'tall_a_0',
    ]
      .map(n => 'grass_' + n)
      .concat(['weed__a_0', 'weed__b_0', 'weed__c_0', 'weed__d_0', 'straw', 'dead1', 'dead2']),
    grassTex = photo('grass', { sharp: 4 }),
    grassMat = mat(
      `
attribute vec3 iPos,iVar;attribute vec2 iRot;uniform vec4 uGR[${G_IDS.length}];uniform vec2 uGS[${G_IDS.length}];varying vec2 vU;varying vec3 vW,vN,vK;varying vec4 vT;uniform vec3 uGM[${G_IDS.length}];
void main(){
  float kind=iVar.y,pl=position.z,flatOn=step(19.5,kind),weed=step(15.5,kind)*(1.-flatOn);int id=int(kind+(weed+flatOn>.5?0.:pl)+.5);
  if(pl>.5&&weed+flatOn>.5){gl_Position=vec4(9.,9.,9.,1.);return;}
  vec4 q=uGR[id];vec2 z=uGS[id]*iVar.z;float x=position.x,y=position.y;vec3 w,V=normalize((uPass>.5&&uPass<1.5?uSunDir*50.:cameraPosition)-iPos);
  if(flatOn>.5){vec2 o=vec2(x*z.x,(y-.5)*z.y);w=iPos+vec3(iRot.x*o.x-iRot.y*o.y,.004+.012*iVar.x*(.5-x),iRot.y*o.x+iRot.x*o.y);vN=normalize(vec3(iVar.x-.5,3.,.2));}
  else if(weed>.5){vec3 X=normalize(cross(vec3(0.,1.,0.),V)),Y=normalize(mix(vec3(0.,1.,0.),cross(V,X),.85));w=iPos+X*x*z.x+Y*(y-.3)*z.y;w.y+=.02;vN=normalize(vec3(0.,1.,0.)+V*.3);}
  else{vec2 D=pl>.5?vec2(-iRot.y,iRot.x):iRot;w=iPos+vec3(D.x*x*z.x,(y-.03)*z.y,D.y*x*z.x);
    float gust=tn(iPos.xz*.16-uTime*vec2(.95,.35))*1.3-.32+sin(uTime*3.+iVar.x*40.)*.12;w.xz+=vec2(.86,.42)*gust*.10*uWind*y*y*step(uPass,.5);vN=normalize(vec3(-D.y,0.,D.x)*sign(dot(vec3(-D.y,0.,D.x),V))*.55+vec3(D.x*x*.9,.75,D.y*x*.9));}
  vU=vec2(mix(q.x,q.z,x+.5),mix(q.w,q.y,y));vK=uGM[id];vT=vec4(y,flatOn,weed,iVar.x);vW=w;fogAt(w);gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`,
      `
varying vec2 vU;varying vec3 vW,vN,vK;varying vec4 vT;uniform sampler2D uGrass;
void main(){
  vec4 px=texture2D(uGrass,vU);if(uPass>.5){if(px.a<.4||vT.y>.5)discard;gl_FragColor=vec4(1.);return;}
  float a=cover(px.a,vU,vec2(1536.,960.));if(a<.05)discard;
  float parch=max(uDry*.85,uArid*.72)*(1.-vT.y);vec3 d=px.rgb/vK,c;
  if(vT.y>.5)c=d*vec3(.27,.205,.11)*mix(1.,.5,uWet);
  else{c=mix(vec3(.062,.108,.02),vec3(.115,.125,.028),fract(vT.w*3.3)*.7);if(vT.z>.5)c=vec3(.062,.112,.022);c=mix(c,vec3(.36,.265,.125),parch*(.75+.25*vT.w));d=mix(vec3(dot(d,vec3(.3,.6,.1))),d,1.-parch*.6);c*=min(d,vec3(3.5))*(.8+.4*vT.w);}
  vec3 V=normalize(cameraPosition-vW),L=sunlight(vW,.03);float ao=vT.y+vT.z>.5?.85:mix(.28,1.,smoothstep(0.,.75,vT.x));
  gl_FragColor=vec4(fogged(lit(c,normalize(vN),V,ao,mix(ao,L.x,L.z)*L.y*(vT.y+vT.z>.5?1.:mix(.45,1.,vT.x)),1.-vT.y,.5)),a);${OUT}
}`,
      {
        side: THREE.DoubleSide,
        cut: true,
        u: {
          uGrass: { value: grassTex },
          uGR: { value: G_IDS.map(n => new THREE.Vector4(...GRASS[n].slice(0, 4))) },
          uGM: { value: G_IDS.map(n => V3(...GRASS[n].slice(4, 7))) },
          uGS: { value: G_IDS.map(n => new THREE.Vector2(GRASS[n][7], GRASS[n][8])) },
        },
      },
    ),
    crossGeo = new THREE.InstancedBufferGeometry();
  crossGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, -0.5, 0, 1, 0.5, 0, 1, 0.5, 1, 1, -0.5, 1, 1], 3),
  );
  crossGeo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const grass = [],
    floor = [];
  const tuft = (l, x, z, s, kinds) => l.push([x, groundY(x, z) - 0.012, z, rnd() * TAU, rnd(), kinds[(rnd() * kinds.length) | 0], s]),
    LOW = [0, 0, 2, 4, 8, 8, 10, 10],
    EDGE = [0, 2, 2, 4, 6, 8, 12, 14],
    patch = (x, z) => smooth(0.36, 0.72, noise(x * 1.6, z * 1.6));
  for (let z = -40; z < 46; z += 0.0085) {
    const near = Math.abs(z - Z0) < 17;
    if (!near && rnd() < 0.6) continue;
    const side = rnd() < 0.5 ? -1 : 1,
      mid = rnd() < 0.2,
      o = mid ? rr(0, 0.24) : rr(0.24, 0.74),
      x = lineX(CAM, z) + side * o,
      k = patch(x, z);
    if (mid ? rnd() < 0.35 + k * 0.5 : rnd() < 0.55 + k * 0.45)
      tuft(grass, x, z, mid ? rr(0.28, 0.55) * (0.6 + k * 0.7) : rr(0.5, 1.05) * (0.65 + 0.6 * k), mid ? LOW : EDGE);
    if (rnd() < 0.03) tuft(grass, lineX(CAM, z) + rr(-0.62, 0.62), z, rr(0.35, 0.8), [16, 17, 18, 19]);
  }
  for (let i = 3; i < 10; i++)
    if (i !== CAM)
      for (let z = -44; z < 48; z += 0.12) {
        const x = lineX(i, z) + rr(-0.68, 0.68);
        if (fromStart(x, z) < 46) tuft(grass, x, z, rr(0.8, 1.5), EDGE);
      }
  for (let i = 2; i < 8; i++)
    for (let x = X0 - 44; x < X0 + 44; x += 0.1) {
      const z = lineZ(i, x) + rr(-0.68, 0.68);
      if (fromStart(x, z) < 46) tuft(grass, x, z, rr(0.8, 1.5), EDGE);
    }
  for (let i = 0; i < 700; i++) {
    const a = rnd() * TAU,
      d = YARD[2] * Math.sqrt(rnd());
    if (d > 4.5) tuft(grass, YARD[0] + Math.cos(a) * d, YARD[1] + Math.sin(a) * d, rr(0.5, 1.2), EDGE);
  }
  // straw and dead leaves on the ground
  for (let i = 0; i < 3000; i++) {
    const d = 13 * Math.pow(rnd(), 0.75),
      a = rnd() * TAU,
      z = Z0 + Math.sin(a) * d,
      x = rnd() < 0.6 ? lineX(CAM, z) + rr(-0.62, 0.62) : X0 + Math.cos(a) * d;
    grass.push([x, groundY(x, z) + 0.004, z, rnd() * TAU, rnd(), rnd() < 0.9 ? 20 : rnd() < 0.5 ? 21 : 22, rr(0.5, 1.25)]);
  }
  inst(crossGeo, patches(grass, 9, 0.3), 0, grassMat, pictures);
  // grass that grows under fruit trees and palms
  let floorCells = null;
  const underTrees = () =>
    (floorCells ??= (() => {
      for (let i = 0; i < 26000; i++) {
        const d = 40 * Math.sqrt(rnd()),
          a = rnd() * TAU,
          x = X0 + Math.cos(a) * d,
          z = Z0 + Math.sin(a) * d;
        if (bundDist(x, z) < 0.6 || rnd() > 0.35 + 0.65 * patch(x * 0.6, z * 0.6)) continue;
        tuft(floor, x, z, rr(0.45, 1.0), rnd() < 0.08 ? [16, 17, 18, 19] : rnd() < 0.12 ? [21, 22] : [0, 0, 2, 4, 6, 8, 10, 14]);
      }
      return inst(crossGeo, patches(floor, 8, 0.3), 0, grassMat, pictures);
    })());
  // clods of earth lying on the ground nearby
  {
    const clods = [];
    for (let i = 0; i < 2600; i++) {
      const d = 12 * Math.pow(rnd(), 0.7),
        a = rnd() * TAU,
        z = Z0 + Math.sin(a) * d,
        x = rnd() < 0.45 ? lineX(CAM, z) + rr(-0.75, 0.75) : X0 + Math.cos(a) * d;
      clods.push([x, groundY(x, z), z, rnd() * TAU, rnd(), rnd(), 0.005 + 0.022 * Math.pow(rnd(), 3.4)]);
    }
    const ico = new THREE.IcosahedronGeometry(1, 1),
      q = ico.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const k = 0.72 + 0.5 * h2(Math.round(q.getX(i) * 9), Math.round(q.getY(i) * 9 + q.getZ(i) * 31));
      q.setXYZ(i, q.getX(i) * k, q.getY(i) * k * 0.72, q.getZ(i) * k);
    }
    ico.computeVertexNormals();
    ico.setIndex([...Array(q.count).keys()]);
    inst(
      ico,
      patches(clods, 7, 0.1),
      1,
      mat(
        `attribute vec3 iPos,iVar;attribute vec2 iRot;varying vec3 vW,vN;varying float vC;void main(){mat2 R=mat2(iRot.x,-iRot.y,iRot.y,iRot.x);vec3 p=position,n=normal;p.xz=R*p.xz;n.xz=R*n.xz;vW=iPos+p*iVar.z;vN=n;vC=iVar.x;gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}`,
        `varying vec3 vW,vN;varying float vC;uniform sampler2D tS;void main(){if(uPass>.5){gl_FragColor=vec4(1.);return;}vec3 N=normalize(vN),L=sunlight(vW,.02),d=texture2D(tS,vW.xz*1.9+vW.y*2.3).rgb/${f3(SOIL_MEAN.soil)};vec3 c=mix(uSoil,vec3(dot(uSoil,vec3(.4))),step(.85,vC)*.6)*(.6+.8*vC)*d*mix(1.12,.48,uWet);gl_FragColor=vec4(c*(ambient(N)*.75+uSunCol*max(dot(N,uSunDir),0.)*.95*L.x*L.y),1.);${OUT}}`,
        { u: { tS: { value: photo('soil', { repeat: true }) } } },
      ),
      plants,
    );
  }

  const crops = {},
    keys = ['', ''];
  let active = null,
    trunks = [];
  const showCrop = c => {
    active = c;
    trunks = c ? c.trunks : [];
    for (const k in crops) for (const o of [...crops[k].near, ...crops[k].cards]) o.visible = crops[k] === c;
    const under = !c || !!TREES[c.name];
    if (under) underTrees();
    floorCells?.forEach(o => (o.visible = under));
    keys[0] = '';
  };
  // a crop is shown once its photos are here
  function useCrop(name) {
    U.uFlood.value = name === 'rice' ? 1 : 0;
    if (!hasPhotos(name)) return showCrop(null);
    const c = (crops[name] ??= makeCrop(name));
    if (c.ready) return showCrop(c);
    if (!active) showCrop(c);
    c.map.wait.then(() => {
      c.ready = true;
      if (goal.crop === name) showCrop(c);
    });
  }

  // ---- the map: every plot becomes a crop grown in this state, drawn with pictures of the finished plants from drone height ----
  const AIR_VS = `
attribute vec3 iPos,iCell;attribute vec4 iSize,iBox;attribute vec2 iPlot;varying vec2 vU;varying vec3 vW,vX,vY,vV,vK;varying vec4 vB;varying vec3 vJ;uniform float uPick;
void main(){
  float q=smoothstep(.42,.86,ripple(iPos.xz,iCell.z));if(q<=.01||(uPass>.5&&iPlot.x<1.5)){gl_Position=vec4(9.,9.,9.,1.);return;} // only trees throw a shadow here
  vec3 V=uPass>.5?uSunDir:normalize(cameraPosition-iPos),X=normalize(cross(vec3(0.,1.,0.),V)),Y=cross(V,X);float se=clamp(V.y,.05,1.),ce=sqrt(1.-se*se),k=(iSize.w*se+iSize.z*ce)/(iSize.w*.6157+iSize.z*.7880),fl=fract(iCell.z*9.7)<.5?-1.:1.;
  float s=q*(.9+.2*fract(iCell.z*5.3)),gust=(tn(iPos.xz*.05-uTime*vec2(.5,.2))-.4)*.25*uWind*position.y*step(uPass,.5);
  vec3 w=iPos+(vec3(0.,iSize.z*.5,0.)+X*(position.x+gust*.12)*iSize.x+Y*position.y*iSize.y*k)*s;
  vU=(iCell.xy+vec2(position.x*fl+.5,.5-position.y))/vec2(${AIR_GRID.map(n => n.toFixed(1)).join(',')});vX=X*fl;vY=Y;vV=V;vB=iBox;vJ=vec3(floor(iPlot.y/20.+.01),mod(iPlot.y,20.),iPlot.x<1.5?iSize.z*.72:-1.);vK=vec3(fract(iPlot.x),step(.5,abs(iPlot.y-uPick))<.5?1.:0.,iCell.z);vW=w;fogAt(w);gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`,
    AIR_FS = `
varying vec2 vU;varying vec3 vW,vX,vY,vV,vK;varying vec4 vB;varying vec3 vJ;uniform sampler2D uAC,uAN;uniform vec2 uPx;
float lx(float x,float i,float z){return x+1.5*sin(z*.05+(i-2.)*1.7);}float lz(float z,float i,float x){return z+1.1*sin(x*.07+(i-5.)*2.1);}
void main(){
  vec4 A=texture2D(uAC,vU);if(uPass>.5){if(A.a<.4)discard;gl_FragColor=vec4(1.);return;}
  float a=cover(A.a,vU,uPx);if(a<.05)discard;
  if(vJ.z>0.){ // plants end where their plot ends
    vec3 r=vW-cameraPosition;vec2 p=(vW+r*(vJ.z-vW.y)/min(r.y,-.01)).xz;float i=floor(vJ.x+.5),j=floor(vJ.y+.5);
    float e=min(min(p.x-lx(vB.x,i,p.y),lx(vB.y,i+1.,p.y)-p.x),min(lz(vB.z,j,p.x)-p.y,p.y-lz(vB.w,j+1.,p.x)));a*=smoothstep(.45,.8,e+(tn(p*2.7)-.5)*.5);if(a<.05)discard;}
  vec3 n=texture2D(uAN,vU).xyz*2.-1.,N=normalize(vX*n.x+vY*n.y+vV*n.z+vec3(0.,.25,0.)),V=normalize(cameraPosition-vW),c=A.rgb*(.78+.44*vK.x)*(.88+.24*vK.z)*(.8+.4*tn(vW.xz*.16));
  c=mix(c,c*vec3(1.5,1.4,1.15)+.02,vK.y);
  gl_FragColor=vec4(fogged(lit(c,N,V,1.,sunlight(vW+vec3(0.,.4,0.),.12).y,.75,.35)),a);${OUT}
}`;
  const inPlot = (x, z) => {
    let i = -1,
      j = -1;
    while (i + 1 < XS.length && x > lineX(i + 1, z)) i++;
    while (j + 1 < ZS.length && z < lineZ(j + 1, x)) j++;
    return i < 0 || j < 0 || i > XS.length - 2 || j > ZS.length - 2 ? -1 : i * 20 + j;
  };
  const map = { on: false, k: 0, wave: 0, high: 1, plots: [], mesh: null, mat: null, land: null, lift: 0, key: '' };
  const PLOTS = [];
  for (let i = 0; i < XS.length - 1; i++)
    for (let j = 0; j < ZS.length - 1; j++) {
      const x = (XS[i] + XS[i + 1]) / 2,
        z = (ZS[j] + ZS[j + 1]) / 2;
      if (fromStart(x, z) < 116) PLOTS.push({ id: i * 20 + j, i, j, x, z });
    }
  // list: [[crop, share]...], most grown first. Bigger crops get more plots, and each crop has one in front of you
  function layPlots(list, here, yaw) {
    const fx = X0 + Math.sin(yaw) * 34,
      fz = Z0 - Math.cos(yaw) * 34,
      home = [inPlot(X0 - 4, Z0), inPlot(X0 + 4, Z0)],
      by = PLOTS.map(p => ({ ...p, d: Math.hypot(p.x - fx, p.z - fz) + (h2(p.i, p.j) - 0.5) * 9 })).sort((a, b) => a.d - b.d),
      at = {},
      names = list.map(l => l[0]).filter(n => AIR[n]);
    for (const p of by) if (home.includes(p.id)) p.crop = at[p.id] = here;
    const first = names.filter(n => n !== here),
      open = by.filter(p => !p.crop && p.d < 78);
    first.forEach((n, i) => {
      const p = open[Math.floor((i * Math.min(open.length, 26)) / first.length)];
      if (p) p.crop = at[p.id] = n;
    });
    const w = names.map(n => Math.pow(list.find(l => l[0] === n)[1], 0.55) + 0.02),
      sum = w.reduce((a, b) => a + b, 0);
    for (const p of by) {
      if (p.crop) continue;
      for (let t = 0; t < 6; t++) {
        let r = h2(p.i * 7.3 + t * 3.1 + 1, p.j * 5.9 + t) * sum,
          k = 0;
        while (k < w.length - 1 && (r -= w[k]) > 0) k++;
        p.crop = names[k];
        if (at[p.id - 20] !== p.crop && at[p.id + 20] !== p.crop && at[p.id - 1] !== p.crop && at[p.id + 1] !== p.crop) break;
      }
      at[p.id] = p.crop;
    }
    return by;
  }
  function buildMap(list, here, land, yaw) {
    list = list.filter(l => AIR[l[0]]);
    if (!list.length) list = [[here, 1]];
    const key = [here, land, list.map(l => l[0]).join('')].join();
    if (key === map.key && map.mesh) return;
    map.key = key;
    reseed(5);
    map.plots = layPlots(list, here, yaw);
    const P = [],
      Q = [],
      S = [],
      R = [],
      O = [];
    let box = [0, 0, 0, 0];
    const put = (name, x, z, tone, id, s = 1) => {
      const a = AIR[name],
        c = a.at[(rnd() * a.at.length) | 0];
      P.push(x, groundY(x, z) - 0.02, z);
      Q.push(c[0], c[1], rnd());
      S.push(a.w * s, a.t * s, a.h * s, a.d * s);
      R.push(tone, id);
      O.push(...box);
    };
    for (const p of map.plots) {
      const a = AIR[p.crop],
        big = p.crop === 'coconut',
        [gx, gz] = big ? [7.4, 7.2] : a.gap,
        tree = big || !!TREES[p.crop],
        tone = h2(p.i * 3.1, p.j * 7.7);
      box = [XS[p.i], XS[p.i + 1], ZS[p.j], ZS[p.j + 1]];
      // pictures of open rows keep the rows' own spacing; closed crops overlap so that no gaps show
      const open = /cotton|tea|melon|chickpea|lentil|pigeonpeas/.test(p.crop),
        ax = tree ? gx : open ? gx * 0.98 : gx * 0.6,
        az = tree ? gz : open ? gz * 0.66 : gz * 0.42;
      for (let z = ZS[p.j] + 1.5; z > ZS[p.j + 1] - 2; z -= az)
        for (let x = XS[p.i] - 2 + rnd() * ax * (open || tree ? 0.2 : 1); x < XS[p.i + 1] + 2; x += ax) {
          const px = x + (tree ? rr(-0.14, 0.14) * gx : open ? 0 : rr(-0.2, 0.2) * ax),
            pz = z + rr(-0.12, 0.12) * az;
          if (tree && (inPlot(px, pz) !== p.id || bundDist(px, pz) < 1.1)) continue;
          put(p.crop, px, pz, tree ? tone * 0.99 + 2 : tone * 0.99, p.id, big ? rr(0.95, 1.35) : 1);
        }
    }
    // trees along the edges of the farms further out
    const kinds = {
      palms: ['coconut', 'ash', 'coconut'],
      poplars: ['poplar', 'ash', 'ash'],
      broad: ['ash', 'ash', 'coconut'],
      acacia: ['acacia'],
      lush: ['ash', 'coconut', 'ash'],
      conifers: ['conifer', 'conifer', 'ash'],
    }[LAND[land].trees];
    for (let i = 0; i < 2600; i++) {
      const a = rnd() * TAU,
        d = 119 + 560 * Math.pow(rnd(), 1.35),
        x = X0 + Math.cos(a) * d,
        z = Z0 + Math.sin(a) * d;
      if (noise(x * 0.021 + 7, z * 0.021) < 0.42 && rnd() < 0.8) continue;
      const k = kinds[(noise(x * 0.012, z * 0.012 + 40) * 0.999 * kinds.length) | 0];
      put(k, x, z, rnd() * 0.99 + 2, -9, rr(0.8, 1.35) * (k === 'coconut' ? 1.25 : 1));
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [n, a, k] of [
      ['iPos', P, 3],
      ['iCell', Q, 3],
      ['iSize', S, 4],
      ['iPlot', R, 2],
      ['iBox', O, 4],
    ])
      g.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(a), k));
    g.instanceCount = P.length / 3;
    if (!map.mesh) {
      map.tex = [photo('air', { sharp: 4 }), photo('air_n', { colour: false, sharp: 2 })];
      map.mat = mat(AIR_VS, AIR_FS, {
        side: THREE.DoubleSide,
        cut: true,
        u: {
          uAC: { value: map.tex[0] },
          uAN: { value: map.tex[1] },
          uPx: { value: new THREE.Vector2(AIR_GRID[0] * 232, AIR_GRID[1] * 232) },
          uPick: { value: -1 },
        },
      });
      map.mesh = new THREE.Mesh(g, map.mat);
      map.mesh.frustumCulled = false;
      woods.add(map.mesh);
    } else {
      map.mesh.geometry.dispose();
      map.mesh.geometry = g;
    }
    const names = list.map(l => l[0]).filter(n => AIR[n]);
    uFields.value.forEach((v, i) => v.set(...AIR[names[i % names.length]].c).lerp(V3(...cur.s), 0.28));
  }

  // ---- the crop board: painted tin on two posts, as on seed plots. The app paints it with the crop's name ----
  const board = (() => {
    const P = [],
      N = [],
      I = [],
      n = V3(X0 - BX, 0, Z0 - BZ)
        .normalize()
        .applyAxisAngle(V3(0, 1, 0), 0.1),
      r = V3(n.z, 0, -n.x),
      up = V3(0, 1, 0).addScaledVector(r, 0.018).normalize(),
      g = V3(BX, groundY(BX, BZ), BZ),
      at = (x, y, z) => g.clone().addScaledVector(r, x).addScaledVector(up, y).addScaledVector(n, z);
    const box = (x0, x1, y0, y1, z0, z1, kind) => {
      for (const [o, a, b, m, k] of [
        [[x0, y0, z1], [x1 - x0, 0, 0], [0, y1 - y0, 0], n, kind || 0],
        [[x1, y0, z0], [x0 - x1, 0, 0], [0, y1 - y0, 0], n.clone().negate(), kind || 1],
        [[x1, y0, z1], [0, 0, z0 - z1], [0, y1 - y0, 0], r, kind || 1],
        [[x0, y0, z0], [0, 0, z1 - z0], [0, y1 - y0, 0], r.clone().negate(), kind || 1],
        [[x0, y1, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], up, kind || 1],
      ])
        for (const [u, v] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ]) {
          const p = at(o[0] + a[0] * u + b[0] * v, o[1] + a[1] * u + b[1] * v, o[2] + a[2] * u + b[2] * v);
          P.push(p.x, p.y, p.z);
          N.push(m.x, m.y, m.z);
          I.push(u, v, k);
        }
    };
    box(-0.54, 0.54, 1.0, 1.756, 0.02, 0.035);
    box(-0.4, -0.345, -0.15, 1.78, -0.035, 0.02, 2);
    box(0.345, 0.4, -0.15, 1.75, -0.035, 0.02, 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(I, 3));
    const m = mat(
        `attribute vec3 aInfo;varying vec3 vW,vN,vI;void main(){vW=position;vN=normal;vI=aInfo;fogAt(vW);gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}`,
        `
varying vec3 vW,vN,vI;uniform sampler2D uSign;
void main(){if(uPass>.5){gl_FragColor=vec4(1.);return;}
vec3 V=normalize(cameraPosition-vW),N=normalize(vN),c=vI.z<.5?texture2D(uSign,vI.xy).rgb:vI.z<1.5?vec3(.22,.21,.23):vec3(.20,.125,.07)*(.6+.8*tn(vec2(vW.y*3.,vI.x*22.)));
float dirt=vI.z<.5?smoothstep(.45,0.,vI.y+.25*tn(vI.xy*9.))*.5+.25*smoothstep(.62,.9,tn(vI.xy*vec2(40.,14.))):.2;
c=mix(c,vec3(.36,.26,.17),dirt*.42);
gl_FragColor=vec4(fogged(lit(c,N,V,1.12,sunlight(vW+N*.06,.03).y,0.,vI.z<1.5?.5:.1)+c*uAmb*.16),1.);${OUT}}`,
        { u: { uSign: { value: null } } },
      ),
      o = new THREE.Mesh(geo, m);
    o.visible = false;
    woods.add(o);
    return o;
  })();
  // ---- trees: palms, shade trees, treeline ----
  const treeTex = photo('trees', { sharp: 4 }),
    treeMat = mat(
      `attribute vec3 aCol;attribute float aSw;attribute vec2 aUv;varying vec3 vW,vN,vC;varying float vL;varying vec2 vU;void main(){vec3 p=position;float b=tn(p.xz*.05-uTime*vec2(.5,.2))-.3;p.xz+=vec2(.85,.4)*aSw*uWind*(b*2.6+sin(uTime*1.7+position.y*1.3+position.x)*.45);p.y+=aSw*uWind*sin(uTime*2.1+position.x*2.)*.25;vW=p;vN=normal;vC=aCol;vL=step(.001,aSw);vU=aUv;fogAt(p);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      `
varying vec3 vW,vN,vC;varying float vL;varying vec2 vU;uniform sampler2D uTree;
void main(){vec4 px=texture2D(uTree,vU);if(uPass>.5){if(px.a<.4)discard;gl_FragColor=vec4(1.);return;}float a=min(cover(px.a,vU,vec2(1920.,1216.))*1.5,1.);if(a<.05)discard;
vec3 V=normalize(cameraPosition-vW),N=normalize(vN);if(vL<.5&&dot(N,V)<0.)N=-N;vec3 c=vC*px.rgb;c=mix(c,c*vec3(1.6,1.08,.8),uDry*.4*vL)*(1.-.25*uWet);
float sh=sunlight(vW+N*.12,.16).y;c*=mix(.82+.36*tn(vW.xz*9.+vW.y*7.),1.,vL);
gl_FragColor=vec4(fogged(lit(c,N,V,1.,mix(.06,1.,sh),vL*.6,.1)),a);${OUT}}`,
      { side: THREE.DoubleSide, cut: true, u: { uTree: { value: treeTex } } },
    ),
    buildTrees = makeScenery({ X0, Z0, YARD, XS, ZS, CAM, lineX, lineZ, groundY, fromStart, h2, noise }),
    hills = {};
  // ---- hills ----
  for (const [z, amp, s, o] of [
    [-400, 62, 0.0042, 3],
    [-620, 135, 0.0031, 19],
    [-900, 235, 0.0024, 47],
  ]) {
    const pos = [],
      idx = [],
      nx = 900,
      ny = 22;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const a = ((i % nx) / nx) * TAU,
          ca = Math.sin(a),
          sa = -Math.cos(a),
          v = j / ny,
          X = ca * -z,
          Z = sa * -z,
          up = 0.3 + 0.95 * smooth(0.3, 0.66, fbm(ca * 1.25 + o, sa * 1.25 + o * 0.7, 3)),
          h = Math.pow(fbm(X * s + o, Z * s + o, 6), 1.7) * 2.1 * amp * up,
          R = -z + v * amp * 1.3 + (fbm(X * 0.013 + o, Z * 0.013 + v * 2.5) - 0.5) * amp * 0.9;
        pos.push(X0 + ca * R, h * v * (1 - 0.14 * fbm(X * 0.02 + Z * 0.02, v * 5 + o)) - 3, Z0 + sa * R);
        if (i < nx && j < ny) {
          const k = j * (nx + 1) + i;
          idx.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    (hills.low ??= []).push(
      add(
        g,
        mat(
          `varying vec3 vW,vN;void main(){vec3 p=position;p.y=(p.y+3.)*uHill-3.;vW=p;vN=normal;fogAt(p);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
          `varying vec3 vW,vN;void main(){float n=fbm(vec2(vW.x+vW.z,vW.y*1.7)*.07)*.6+fbm(vec2(vW.x-vW.z,vW.y*2.)*.31)*.4;vec3 c=mix(mix(vec3(.03,.062,.018),vec3(.12,.13,.05),smoothstep(.3,.65,n)),vec3(.25,.19,.12)*(.6+.7*n),uArid);vec3 N=normalize(vN);vec3 col=c*(ambient(N)+uSunCol*(max(dot(N,uSunDir),0.)*.7+.05));gl_FragColor=vec4(mix(col,vFog.rgb,pow(vFog.a,.6)),1.);${OUT}}`,
          { side: THREE.DoubleSide },
        ),
      ),
    );
  }
  // snow wall for the Himalayan states, built only when needed
  const ridged = (x, y) => {
    let a = 0.5,
      s = 0,
      w = 1;
    for (let i = 0; i < 7; i++) {
      let n = 1 - Math.abs(noise(x, y) * 2 - 1);
      n *= n;
      s += n * a * w;
      w = clamp(n * 1.7);
      x = x * 2.07 + 11;
      y = y * 2.07 + 5;
      a *= 0.5;
    }
    return s;
  };
  hills.build = () => {
    hills.snow = [
      [-700, 175, 0.0052, 5],
      [-980, 450, 0.0031, 23],
    ].map(([z, amp, s, o]) => {
      const pos = [],
        idx = [],
        nx = 1300,
        ny = 76;
      for (let j = 0; j <= ny; j++)
        for (let i = 0; i <= nx; i++) {
          const a = ((i % nx) / nx - 0.5) * TAU,
            ca = Math.sin(a),
            sa = -Math.cos(a),
            v = j / ny,
            R = -z + v * amp * 1.5,
            X = ca * R,
            Z = sa * R,
            wall = 0.16 + 0.84 * (1 - smooth(0.95, 2.1, Math.abs(a))),
            e = Math.pow(v, 0.85) * (0.45 + 0.88 * fbm(X * 0.004 + o, Z * 0.004 + 3, 3)) * wall;
          pos.push(X0 + X, amp * e * (0.35 + 0.95 * ridged(X * s + o, Z * s * 1.15)) - 4, Z0 + Z);
          if (i < nx && j < ny) {
            const k = j * (nx + 1) + i;
            idx.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1);
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return add(
        g,
        mat(
          `varying vec3 vW,vN;void main(){vW=position;vN=normal;fogAt(position);gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
          `varying vec3 vW,vN;void main(){vec3 N=normalize(vN);float n=fbm(vW.xy*.045),m=fbm(vW.xy*.17);vec3 rock=mix(vec3(.10,.095,.09),vec3(.20,.18,.16),m);rock=mix(rock,mix(vec3(.045,.075,.035),vec3(.24,.18,.12),uArid),smoothstep(62.,30.,vW.y+n*30.));float sn=smoothstep(74.,128.,vW.y+(n-.5)*95.)*smoothstep(.30,.56,N.y+(m-.5)*.75);vec3 c=mix(rock,vec3(.66,.71,.79),sn);vec3 col=c*(ambient(N)*.95+uSunCol*max(dot(N,uSunDir),0.)*.62);gl_FragColor=vec4(fogged(col),1.);${OUT}}`,
          { side: THREE.DoubleSide },
        ),
        0,
        -5,
      );
    });
  };
  const trees = {};
  function useLand(name, crop) {
    const L = LAND[name],
      want = crop === 'coconut' ? ['far:' + L.far, 'farm', 'grove', L.trees] : ['far:' + L.far, 'farm', L.trees];
    for (const k of want)
      trees[k] ??= buildTrees(k).map(g => {
        const o = new THREE.Mesh(g, treeMat);
        woods.add(o);
        return o;
      });
    for (const k in trees) trees[k].forEach(o => (o.visible = want.includes(k)));
    if (L.snow && !hills.snow) hills.build();
    hills.snow?.forEach(o => (o.visible = !!L.snow));
    hills.low.forEach((o, i) => (o.visible = L.hill > 0.02 && !(L.snow && i)));
    U.uHill.value = L.hill;
    U.uArid.value = L.arid;
    const d = U.uSunDir.value.set(...(L.sun || [0.36, 0.32, -0.9])).normalize(),
      az = Math.atan2(d.x, -d.z) / TAU;
    U.uTurn.value.x = SKY.sky.sun - az;
    U.uTurn.value.y = SKY.grey.sun - az;
    showMap();
  }
  // what is only there on the ground, and what is only there on the map
  function showMap() {
    const up = map.wave > 0.75;
    board.visible = !up && !!board.material.uniforms.uSign.value;
    if (map.mesh) map.mesh.visible = map.wave > 0;
    for (const k in trees)
      if (k.startsWith('far:') || k === 'grove')
        trees[k].forEach(o => (o.visible = !up && (k === 'grove' ? goal.crop === 'coconut' : k === 'far:' + LAND[goal.land].far)));
    floorCells?.forEach(o => (o.visible = !up && (!active || !!TREES[active.name])));
  }

  // ---- falling rain ----
  const rainMesh = (() => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const n = 5200,
      a = new Float32Array(n * 4);
    for (let i = 0; i < a.length; i++) a[i] = rnd();
    g.setAttribute('iR', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = n;
    return add(
      g,
      mat(
        `attribute vec4 iR;varying float vA;varying vec3 vW;void main(){vec3 b=vec3(30.,11.,30.);vec3 o=iR.xyz*b;o.y-=uTime*(8.5+iR.w*2.);o.x+=uTime*1.1;vec3 c=cameraPosition+vec3(uFwd.x*12.,2.5,uFwd.z*12.);vec3 p=mod(o-c,b)-b*.5+c;float d=distance(p,cameraPosition);vec3 up=normalize(vec3(-.13,1.,0.));vec3 R=normalize(cross(up,p-cameraPosition));p+=up*position.y*(.22+.2*iR.w)+R*position.x*max(.0011,d*.00042);vW=p;vA=step(iR.w,uRain)*smoothstep(.8,2.5,d)*(1.-smoothstep(9.,17.,d))*(.16+.16*iR.x)*(p.y<0.?0.:1.);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
        `varying float vA;varying vec3 vW;void main(){if(vA<.004)discard;gl_FragColor=vec4(uHor*1.25,vA);${OUT}}`,
        { t: true, dw: false, side: THREE.DoubleSide },
      ),
      1,
      5,
    );
  })();
  // ---- sun shadows: one sharp map for the crop nearby, one wide map for trees and the farmhouse ----
  const sunCam = new THREE.OrthographicCamera();
  sunCam.layers.enable(1);
  const shadowMap = (w, h) => {
    const t = new THREE.WebGLRenderTarget(w, h, { generateMipmaps: false }),
      d = (t.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType));
    d.compareFunction = THREE.LessEqualCompare;
    d.minFilter = d.magFilter = THREE.LinearFilter;
    return t;
  };
  const maps = [
      [shadowMap(2560, 1536), 10, 2.2, pictures, 'uSM0', 'uSh0'],
      [shadowMap(2560, 1280), 128, 17, woods, 'uSM1', 'uSh1'],
    ],
    TO_UV = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const blank = shadowMap(2, 2);
  renderer.setRenderTarget(blank);
  renderer.clear();
  renderer.setRenderTarget(null);
  U.uSh0.value = U.uSh1.value = blank.depthTexture;
  function castShadows(i) {
    const [target, R, tall, group, M, tex] = maps[i],
      d = U.uSunDir.value,
      flat = Math.hypot(d.x, d.z),
      c = i ? V3(X0, 0, Z0) : V3(U.uSpot.value.x, 0, U.uSpot.value.y),
      old = [U.uSh0.value, U.uSh1.value];
    Object.assign(sunCam, { left: -R, right: R, bottom: -R * d.y - 0.5, top: R * d.y + tall * flat, near: 1, far: 420 });
    sunCam.position.copy(c).addScaledVector(d, 210);
    sunCam.lookAt(c);
    sunCam.updateProjectionMatrix();
    sunCam.updateMatrixWorld();
    U[M].value.copy(TO_UV).multiply(sunCam.projectionMatrix).multiply(sunCam.matrixWorldInverse);
    U.uSh0.value = U.uSh1.value = blank.depthTexture;
    U.uPass.value = 1;
    renderer.setRenderTarget(target);
    renderer.render(group, sunCam);
    renderer.setRenderTarget(null);
    U.uPass.value = 0;
    [U.uSh0.value, U.uSh1.value] = old;
    U[tex].value = target.depthTexture;
  }
  let lastCast = 0;
  function shadows(force) {
    // redrawn only when the crop, the sun or your place has changed
    if (U.uCloud.value > 0.985 && !force) return;
    const wide = goal.land + (goal.crop === 'coconut') + (map.wave > 0.35) + (map.wave > 0.95);
    if (map.k > 0.02) {
      U.uSpot.value.z = 0.01;
      if (wide !== keys[1]) {
        castShadows(1);
        keys[1] = wide;
      }
      return;
    }
    const T0 = active && TREES[active.name],
      R = T0 ? 17 : 10,
      s = U.uSpot.value,
      far = Math.hypot(camera.position.x - s.x, camera.position.z - s.y) > R * 0.12;
    if (far || s.z !== R) {
      s.set(camera.position.x, camera.position.z, R);
      maps[0][1] = R;
      maps[0][2] = active ? active.tall + 0.6 : 1.4;
      keys[0] = '';
    }
    const a = [active?.name, goal.land, Math.round(cur.growth * 60), Math.round(U.uDry.value * 16), Math.round(U.uN.value * 12), density].join(),
      b = wide;
    if (b !== keys[1]) {
      castShadows(1);
      keys[1] = b;
      keys[0] = '';
    }
    if (a !== keys[0] && (force || far || T - lastCast > 0.3)) {
      if (active) bake(active);
      castShadows(0);
      keys[0] = a;
      lastCast = T;
    }
  }
  // ---- lens: glow around bright light, sun shafts, soft corners, fine grain ----
  const half = { type: THREE.HalfFloatType, depthBuffer: false },
    full = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }),
    glow = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, half));
  const flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  screen.frustumCulled = false;
  const pass = (fs, u) =>
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'precision highp float;varying vec2 vU;' + fs,
      depthTest: false,
      depthWrite: false,
    });
  const pBright = pass(
    `uniform sampler2D a;uniform vec2 e;void main(){vec3 c=vec3(0.);for(int i=0;i<4;i++){vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.);c+=min(texture2D(a,vU+o*e).rgb,vec3(14.));}c*=.25;float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(.85,2.2,l),smoothstep(1.1,3.,l));}`,
    { a: { value: null }, e: { value: new THREE.Vector2() } },
  );
  const pBlur = pass(
    `uniform sampler2D a;uniform vec2 e;void main(){vec4 c=texture2D(a,vU)*.20;float w[5]=float[5](.16,.12,.07,.035,.015);for(int i=0;i<5;i++){vec2 o=e*(float(i)*1.6+1.2);c+=(texture2D(a,vU+o)+texture2D(a,vU-o))*w[i];}gl_FragColor=c;}`,
    { a: { value: null }, e: { value: new THREE.Vector2() } },
  );
  const pRays = pass(
    `uniform sampler2D a;uniform vec3 sun;void main(){float s=0.;vec2 d=(sun.xy-vU)*.034;vec2 p=vU+d*fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.2)))*43758.5);for(int i=0;i<24;i++){s+=texture2D(a,p).a*(1.-float(i)/30.);p+=d;}gl_FragColor=vec4(vec3(s/16.*sun.z),1.);}`,
    { a: { value: null }, sun: { value: V3() } },
  );
  const pFinal = pass(
    `uniform sampler2D a,g1,g2,ry;uniform vec3 tint;uniform float t,k;void main(){vec3 c=min(texture2D(a,vU).rgb,vec3(14.));c+=k*(texture2D(g1,vU).rgb*.03+texture2D(g2,vU).rgb*.035+texture2D(ry,vU).r*tint*.03);c=max(mix(vec3(dot(c,vec3(.2,.7,.1))),c,.94),0.)*vec3(.6,.615,.565);c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);vec2 q=vU-.5;c*=1.-dot(q,q)*.42;gl_FragColor=vec4(c,1.);${OUT}float n=fract(sin(dot(gl_FragCoord.xy+t,vec2(12.9898,78.233)))*43758.5453)-.5;gl_FragColor.rgb+=n*.022;}`,
    { a: { value: null }, g1: { value: null }, g2: { value: null }, ry: { value: null }, tint: { value: V3() }, t: { value: 0 }, k: { value: 1 } },
  );
  const blit = (m, to) => {
    screen.material = m;
    renderer.setRenderTarget(to);
    renderer.render(screen, flatCam);
  };
  function draw(force) {
    shadows(force);
    renderer.setRenderTarget(full);
    renderer.render(scene, camera);
    const info = { ...renderer.info.render };
    const [a, b, c, d] = glow,
      w = a.width,
      h = a.height;
    pBright.uniforms.a.value = full.texture;
    pBright.uniforms.e.value.set(1 / full.width, 1 / full.height);
    blit(pBright, a);
    const p = V3().copy(camera.position).addScaledVector(U.uSunDir.value, 500).project(camera),
      f = V3(0, 0, -1).applyQuaternion(camera.quaternion).dot(U.uSunDir.value);
    pRays.uniforms.a.value = a.texture;
    pRays.uniforms.sun.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, smooth(0.35, 0.8, f) * (1 - U.uCloud.value));
    blit(pRays, d);
    const blur = (from, to, x, y) => {
      pBlur.uniforms.a.value = from.texture;
      pBlur.uniforms.e.value.set(x, y);
      blit(pBlur, to);
    };
    blur(a, b, 1 / w, 0);
    blur(b, a, 0, 1 / h);
    blur(a, b, 4 / w, 0);
    blur(b, c, 0, 4 / h);
    Object.assign(pFinal.uniforms.a, { value: full.texture });
    pFinal.uniforms.g1.value = a.texture;
    pFinal.uniforms.g2.value = c.texture;
    pFinal.uniforms.ry.value = d.texture;
    const q = U.uSunCol.value;
    pFinal.uniforms.tint.value.set(q.r, q.g, q.b);
    pFinal.uniforms.k.value = lerp(0.85, 0.4, map.k);
    pFinal.uniforms.t.value = still ? 0 : ((T * 60) % 97) | 0;
    blit(pFinal, null);
    return info;
  }
  let density = 1; // share of plants drawn, lowered on slow laptops
  // ---- state ----
  const SOIL = {
    alluvial: [0.155, 0.112, 0.07],
    red: [0.285, 0.098, 0.042],
    black: [0.06, 0.05, 0.043],
    sandy: [0.36, 0.27, 0.165],
    laterite: [0.225, 0.078, 0.046],
  };
  const goal = { rain: 78, temp: 27, humidity: 60, nitrogen: 60, growth: 0.6, soil: 'red', land: 'coast', crop: 'rice' },
    cur = { ...goal, s: SOIL.red.slice() };
  const mixc = (u, a, b, t) => u.value.setRGB(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
  const shA = SKY.sky.sh,
    shB = SKY.grey.sh;
  // sky light by direction, turned with the sky photo; 1 for a surface facing up
  const skyLight = k => {
    const at = (s, turn) => {
        const c = Math.cos(turn * TAU),
          n = Math.sin(turn * TAU),
          f = 0.488603,
          q = [0, 1, 2].map(j => [0.282095 * s[0][j], f * s[1][j], f * (-s[3][j] * n - s[2][j] * c), f * (s[3][j] * c - s[2][j] * n)]),
          m = [0, 1, 2].reduce((t, j) => t + q[j][0] + q[j][1], 0) / 3;
        return q.map(r => r.map(v => v / m));
      },
      a = at(shA, U.uTurn.value.x),
      b = at(shB, U.uTurn.value.y);
    U.uA.value.forEach((v, i) => v.set(...[0, 1, 2].map(j => lerp(a[j][i], b[j][i], k) / lerp(a[j][0] + a[j][1], b[j][0] + b[j][1], k))));
  };
  function apply() {
    const r = cur.rain,
      cl = smooth(165, 285, r),
      warm = clamp((cur.temp - 10) / 32);
    U.uCloud.value = lerp(0.16, 1, cl);
    U.uRain.value = smooth(200, 295, r) * 0.95;
    U.uDry.value = 1 - smooth(28, 62, r);
    U.uWet.value = smooth(150, 240, r);
    U.uWind.value = lerp(0.75, 1.7, cl);
    U.uGrowth.value = cur.growth;
    U.uN.value = smooth(5, 75, cur.nitrogen);
    mixc(U.uSunCol, [2.45, lerp(2.4, 2.28, warm), lerp(1.7, 1.3, warm)], [0.26, 0.27, 0.28], cl);
    mixc(U.uAmb, [0.52, 0.61, 0.6], [1.2, 1.3, 1.3], cl);
    mixc(U.uHor, [0.7, lerp(0.75, 0.73, warm), lerp(0.66, 0.54, warm)], [0.46, 0.505, 0.53], cl);
    U.uHaze.value = (lerp(0.0008, 0.0025, smooth(35, 100, cur.humidity)) + 0.0022 * cl) * LAND[goal.land].haze * lerp(1, 0.52, map.k);
    skyLight(smooth(0.34, 0.92, U.uCloud.value));
    U.uTurn.value.z = 0.35;
    U.uTurn.value.w = lerp(0.38, 0.3, cl);
    U.uSoil.value.setRGB(...cur.s);
    if (active) {
      const heads = cur.growth > active.own.uHeadAt.value.x - 0.08,
        R = active.own.uReach.value.x + 1;
      for (const o of active.near) {
        const g = o.geometry,
          c = g.boundingSphere;
        g.setDrawRange(0, heads ? g.userData.all : g.userData.leafEnd); // skip hidden grain
        o.visible = Math.hypot(c.center.x - camera.position.x, c.center.z - camera.position.z) - c.radius < R;
      }
      for (const o of active.cards) o.geometry.instanceCount = Math.ceil(o.geometry.userData.n * density);
    }
    water.position.y = goal.crop === 'rice' ? lerp(-0.19, 0.015, smooth(38, 125, r)) : lerp(-0.2, -0.07, smooth(200, 290, r));
    water.visible = (goal.crop === 'rice' ? r > 30 : r > 205) && map.wave < 0.2;
    rainMesh.visible = U.uRain.value > 0.01;
  } // ---- camera: turn all the way round, walk a few steps any way you face ----
  const HOME = [0.17, -0.085],
    REACH = 9,
    look = { yaw: HOME[0], pitch: HOME[1], ty: HOME[0], tp: HOME[1], x: 0, z: 0, tx: 0, tz: 0, y: null, go: 0, turn: 0, gone: 0 };
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const move = m => {
    look.tx += Math.sin(look.ty) * m;
    look.tz -= Math.cos(look.ty) * m;
    const d = Math.hypot(look.tx, look.tz);
    if (d > REACH) {
      look.tx *= REACH / d;
      look.tz *= REACH / d;
    }
    for (const [x, z, gap] of trunks) {
      const a = X0 + look.tx - x,
        b = Z0 + look.tz - z,
        e = Math.hypot(a, b);
      if (e < gap) {
        look.tx += (a / (e || 1)) * (gap - e);
        look.tz += (b / (e || 1)) * (gap - e);
      }
    }
  };
  const tilt = v => (look.tp = clamp(v, -0.75, 0.55)),
    home = () => {
      Object.assign(look, { ty: HOME[0], tp: HOME[1], yaw: HOME[0], pitch: HOME[1], x: 0, z: 0, tx: 0, tz: 0, y: null });
      if (map.k || map.on) ground0();
    };
  function place(t) {
    const x = X0 + look.x,
      z = Z0 + look.z,
      i = REDUCED || still ? 0 : 1,
      h = Math.max(groundY(x, z), -0.12) * 0.55 + 1.61;
    look.y = look.y === null || still ? h : lerp(look.y, h, 0.08);
    camera.position.set(x + Math.sin(t * 0.13) * 0.06 * i, look.y + Math.sin(t * 0.19) * 0.02 * i + Math.sin(look.gone * 4.4) * 0.018 * i, z);
    camera.rotation.set(look.pitch, -look.yaw + Math.sin(t * 0.11) * 0.008 * i, 0, 'YXZ');
    // on the way up to the map, or down from it
    const base = W < H ? 52 : 40,
      air = W < H ? 58 : 46,
      e = smooth(0, 1, map.k);
    let fov = lerp(base, air, e);
    if (map.k > 0) {
      const back = smooth(0.12, 1, map.k) * 40,
        c = camera.position;
      c.set(
        lerp(c.x, X0, e) - Math.sin(look.yaw) * back,
        lerp(c.y, map.high, e * e * (3 - 2 * e) * 0.4 + e * 0.6),
        lerp(c.z, Z0, e) + Math.cos(look.yaw) * back,
      );
      camera.rotation.x = lerp(look.pitch, (-(air / 2 - 1.6) * Math.PI) / 180, e);
    }
    if (map.land) {
      const l = map.land,
        a = smooth(0, 1, l.t),
        c = camera.position;
      l.from ??= [c.clone(), camera.rotation.x];
      c.lerpVectors(l.from[0], V3(l.x - Math.sin(look.yaw) * 9, 0, l.z + Math.cos(look.yaw) * 9), smooth(0, 0.92, l.t));
      c.y = lerp(l.from[0].y, 2.4, a * a);
      camera.rotation.x = lerp(l.from[1], -0.14, smooth(0.35, 1, l.t));
      fov = lerp(air, base, a);
    }
    if (map.lift > 0.004) {
      camera.position.y += map.lift;
      camera.rotation.x -= map.lift * 0.05;
    }
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    sky.position.copy(camera.position);
    U.uFwd.value.set(Math.sin(look.yaw), 0, -Math.cos(look.yaw));
  }
  let dpr = Math.min(devicePixelRatio || 1, 1.5),
    W = 0,
    H = 0;
  function size() {
    const r = canvas.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = r.width;
    H = r.height;
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    {
      const w = Math.round(W * dpr),
        h = Math.round(H * dpr);
      full.setSize(w, h);
      glow.forEach(g => g.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2)));
    }
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
  }
  // a new size wipes the canvas, so the picture is drawn again before the screen can show it empty
  const ro = new ResizeObserver(() => {
    size();
    if (ready && !document.hidden && canvas.offsetParent) draw();
  });
  ro.observe(canvas.parentElement);
  size();
  useLand('coast', 'rice');
  useCrop('rice');
  let ready = false;
  const loaded = Promise.all(loading).then(() => (ready = true));
  let drag = null;
  const ac = new AbortController(),
    on = (e, f, o = {}) => canvas.addEventListener(e, f, { signal: ac.signal, ...o });
  on('pointerdown', e => {
    drag = [e.clientX, e.clientY, e.clientX, e.clientY];
    map.touched = true;
    canvas.setPointerCapture(e.pointerId);
  });
  on('pointermove', e => {
    if (map.on && !drag && map.k === 1) {
      const p = plotAt(e.clientX, e.clientY);
      map.mat.uniforms.uPick.value = p ? p.id : -1;
      canvas.style.cursor = p ? 'pointer' : '';
    }
    if (!drag) return;
    look.ty -= (e.clientX - drag[0]) * (map.on ? 0.0022 : 0.0034);
    if (map.on) map.high = clamp(map.high + (e.clientY - drag[1]) * 0.09, 26, 78);
    else tilt(look.tp + (e.clientY - drag[1]) * 0.0022);
    drag[0] = e.clientX;
    drag[1] = e.clientY;
  });
  on('pointerup', e => {
    const tapped = drag && Math.hypot(e.clientX - drag[2], e.clientY - drag[3]) < 7;
    drag = null;
    if (!tapped || !map.on || map.k < 1 || map.land) return;
    const p = plotAt(e.clientX, e.clientY);
    if (p) map.tap?.(p);
  });
  on('pointercancel', () => (drag = null));
  on(
    'wheel',
    e => {
      e.preventDefault();
      if (map.on) map.high = clamp(map.high + clamp(e.deltaY, -120, 120) * 0.05, 26, 78);
      else move(clamp(-e.deltaY, -120, 120) * 0.006);
    },
    { passive: false },
  );
  on('keydown', e => {
    const k = {
      ArrowUp: () => (map.on ? (map.high = clamp(map.high - 5, 26, 78)) : move(0.6)),
      ArrowDown: () => (map.on ? (map.high = clamp(map.high + 5, 26, 78)) : move(-0.6)),
      ArrowLeft: () => (look.ty -= 0.14),
      ArrowRight: () => (look.ty += 0.14),
    }[e.key];
    if (k) {
      k();
      e.preventDefault();
    }
  });

  let raf = 0,
    last = 0,
    T = 12,
    acc = 0,
    nf = 0;
  function flight(dt) {
    const was = map.wave,
      q = REDUCED ? 100 : dt;
    if (map.land) {
      map.land.t = Math.min(1, map.land.t + q / 2.3);
    } else if (map.on) {
      map.k = Math.min(1, map.k + q / 3.8);
      if (map.k > 0.3) map.wave = Math.min(1, map.wave + q / 2.6);
    } else if (map.k > 0) {
      map.k = Math.max(0, map.k - q / 2.7);
      map.wave = Math.max(0, map.wave - q / 1.5);
      if (!map.k) keys[0] = '';
    }
    map.lift *= Math.exp(-dt * 2.1);
    U.uWave.value = map.wave;
    if (map.wave !== was) showMap();
  }
  const ground = (x, y) => {
    // the spot on the ground under a point of the picture
    const r = canvas.getBoundingClientRect(),
      o = camera.position,
      d = V3(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2, 0.5)
        .unproject(camera)
        .sub(o);
    return d.y < -0.001 ? [o.x - (d.x * (o.y - 0.8)) / d.y, o.z - (d.z * (o.y - 0.8)) / d.y] : null;
  };
  const plotAt = (x, y) => {
    const g = ground(x, y),
      id = g ? inPlot(...g) : -1;
    return map.plots.find(p => p.id === id) || null;
  };
  function step(dt) {
    const k = 1 - Math.exp(-dt * 2.4),
      k2 = 1 - Math.exp(-dt * 6);
    for (const n of ['rain', 'temp', 'humidity', 'nitrogen', 'growth']) cur[n] += (goal[n] - cur[n]) * k;
    const s = SOIL[goal.soil];
    for (let i = 0; i < 3; i++) cur.s[i] += (s[i] - cur.s[i]) * k;
    look.yaw += (look.ty - look.yaw) * k2;
    look.pitch += (look.tp - look.pitch) * k2;
    if (look.go && !map.on) move(look.go * dt * 1.7);
    look.ty += (look.turn + (map.on && !map.touched && map.k === 1 && !REDUCED ? 0.016 : 0)) * dt;
    flight(dt);
    const px = look.x,
      pz = look.z,
      k3 = 1 - Math.exp(-dt * 4);
    look.x += (look.tx - look.x) * k3;
    look.z += (look.tz - look.z) * k3;
    look.gone += Math.hypot(look.x - px, look.z - pz);
    if (!REDUCED) T += dt;
    U.uTime.value = T;
    apply();
    place(T);
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const gap = (now - last) / 1000,
      dt = Math.min(gap, 0.1);
    last = now;
    if (gap > 0.5) acc = nf = 0; // the browser paused us (hidden tab or pane), so this says nothing about speed
    if (document.hidden || !canvas.offsetParent || !ready) return; // nothing to draw while another menu covers the field
    step(dt);
    draw();
    if (map.land?.done && map.land.t > 0.78) {
      // just above the ground, with the picture still on the canvas
      const done = map.land.done;
      map.land.done = null;
      done();
      last = performance.now();
    }
    // find the sharpest picture that still runs smoothly on this device
    if (T > 13.5 && !map.land && (map.k === 0 || map.k === 1)) {
      acc += dt;
      if (++nf === (tune.step === 'watch' ? 90 : 26)) {
        judge(acc / nf);
        acc = nf = 0;
      }
    }
  }
  const sharpest = dpr,
    LEVELS = [0.7, 0.9, 1.15, 1.5].filter(v => v < sharpest - 0.08).concat(sharpest),
    tune = { at: LEVELS.length - 1, step: 'start', best: 0 };
  function level(i) {
    tune.at = i;
    dpr = LEVELS[i];
    density = i || LEVELS.length < 2 ? 1 : 0.7;
    size();
    water.getRenderTarget().setSize(...(dpr < 1 ? [720, 405] : [1024, 576]));
    draw();
  }
  // slow at full sharpness? Look how fast the simplest picture runs, then go once to the sharpest one that should stay about that fast.
  // Some screens and power savers never go past 30 pictures a second, and there a softer picture would gain nothing.
  function judge(s) {
    const top = LEVELS.length - 1;
    if (tune.step === 'start') {
      if (s < 0.0205 || !tune.at) tune.step = 'watch';
      else {
        tune.full = s;
        tune.step = 'floor';
        level(0);
      }
    } else if (tune.step === 'floor') {
      tune.best = Math.max(0.0235, s * 1.12);
      tune.step = 'watch';
      let to = s > 0.028 && s < 0.0375 && tune.full < s * 1.2 ? top : 0;
      if (!to)
        while (to < top && s + ((tune.full - s) * (LEVELS[to + 1] ** 2 - LEVELS[0] ** 2)) / (LEVELS[top] ** 2 - LEVELS[0] ** 2) <= tune.best) to++;
      if (to) level(to);
    } else if (s > Math.max(0.03, tune.best * 1.35) && tune.at) level(tune.at - 1);
  }
  // straight back on the ground, whatever the map was doing
  const ground0 = () => {
    Object.assign(map, { on: false, k: 0, wave: 0, land: null });
    U.uWave.value = 0;
    canvas.style.cursor = '';
    keys[0] = keys[1] = '';
    showMap();
  };
  const api = {
    // up to the map. crops: [[name, share]...], tap: called with the plot that was tapped
    // builds the map ahead of time, so that lifting off is smooth
    prepare: async crops => {
      if (map.on || map.k || map.land) return;
      buildMap(crops, goal.crop, goal.land, look.yaw);
      showMap();
      await Promise.all(map.tex.map(t => t.wait));
      map.tex.forEach(t => renderer.initTexture(t));
      if (!map.warm) await renderer.compileAsync(map.mesh, camera, scene);
      map.warm = true;
    },
    fly: (crops, tap) => {
      if (map.land) return;
      buildMap(crops, goal.crop, goal.land, look.yaw);
      showMap();
      Object.assign(map, { on: true, high: 44, touched: false, tap });
      map.mat.uniforms.uPick.value = -1;
      return map.tex[0].wait;
    },
    down: () => {
      map.on = false;
      canvas.style.cursor = '';
    },
    // down into a plot. done is called just above the ground: set the new crop there, then call arrive
    land: (plot, done) => {
      if (map.land || !map.on) return;
      map.mat.uniforms.uPick.value = plot.id;
      if (hasPhotos(plot.crop) && !crops[plot.crop]) {
        // build the crop before setting off, so that the flight itself runs smoothly
        const c = (crops[plot.crop] = makeCrop(plot.crop));
        for (const o of [...c.near, ...c.cards]) o.visible = false;
        c.map.wait.then(() => (c.ready = true));
        last = performance.now();
      }
      map.land = { x: plot.x, z: plot.z, t: 0, done };
    },
    arrive: () => {
      const y = look.ty;
      home();
      ground0();
      Object.assign(look, { ty: y, yaw: y, pitch: -0.12 });
      map.lift = REDUCED || still ? 0 : 2.2;
    },
    get flying() {
      return map.land ? 'land' : map.on ? 'up' : map.k > 0 ? 'down' : '';
    },
    // where each plot is on the picture, nearest first
    spots: () => {
      if (!map.on || map.wave < 0.6) return [];
      const v = V3(),
        out = [];
      for (const p of map.plots) {
        v.set(p.x, (TREES[p.crop]?.[1] || CARDS[p.crop]?.[1] || 8) + 0.6, p.z);
        const d = v.distanceTo(camera.position);
        v.project(camera);
        if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) out.push({ ...p, sx: ((v.x + 1) / 2) * W, sy: ((1 - v.y) / 2) * H, far: d });
      }
      return out.sort((a, b) => a.far - b.far);
    },
    // resolves when the photos needed right now are in place
    get ready() {
      return loaded.then(() => Promise.all(loading));
    },
    set: o => {
      const l = goal.land,
        c = goal.crop;
      Object.assign(goal, o);
      if (goal.crop !== c) useCrop(goal.crop);
      if (goal.land !== l || goal.crop !== c) {
        useLand(goal.land, goal.crop);
        acc = nf = 0;
      }
      if (goal.land !== l) home();
    },
    // a new painting for the crop board
    sign: picture => {
      const u = board.material.uniforms.uSign,
        first = !u.value;
      u.value?.dispose();
      u.value = new THREE.CanvasTexture(picture);
      u.value.colorSpace = THREE.SRGBColorSpace;
      u.value.anisotropy = 8;
      if (first) keys[1] = '';
      showMap();
    },
    // hold: drive(1, 0) walks on, drive(0, -1) turns left, drive(0, 0) stops. tap: nudge(1, 0) takes one step
    drive: (go, turn) => {
      look.go = go;
      look.turn = turn;
    },
    nudge: (go, turn) => {
      if (go) move(go * 0.9);
      look.ty += turn * 0.35;
    },
    home,
    snap: () => step(100),
    lookAt: (y, p, w = 0) => {
      look.ty = y;
      look.tp = p;
      look.tx = look.tz = 0;
      move(w);
    },
    render: () => {
      step(100);
      U.uTime.value = T = 20;
      place(T);
      return draw(true);
    },
    // one still picture part of the way up to the map (0 to 1), for checks
    tune,
    test: at => {
      map.touched = true;
      step(100);
      const go = (k, wave) => {
        Object.assign(map, { k, wave, lift: 0 });
        U.uWave.value = wave;
        showMap();
        place(T);
        apply();
        return draw(true);
      };
      go(0, 0);
      return go(at, clamp((at - 0.3) * 1.45));
    },
    dispose: () => {
      cancelAnimationFrame(raf);
      ac.abort();
      ro.disconnect();
      scene.traverse(o => {
        o.geometry?.dispose();
        o.material?.dispose?.();
      });
      water.dispose();
      ntex.dispose();
      allTextures.forEach(t => t.dispose());
      board.material.uniforms.uSign.value?.dispose();
      for (const k in crops) crops[k].shot.forEach(t => t.dispose());
      [full, blank, ...glow, ...maps.map(m => m[0])].forEach(t => {
        t.depthTexture?.dispose();
        t.dispose();
      });
      [pBright, pBlur, pRays, pFinal].forEach(m => m.dispose());
      screen.geometry.dispose();
      renderer.dispose();
    },
  };
  if (!still)
    raf = requestAnimationFrame(t => {
      last = t;
      frame(t);
    });
  return api;
}
