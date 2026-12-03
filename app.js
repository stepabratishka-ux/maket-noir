import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { plate } from './textures.js';
import { studioEnvironment, backdrop, studioFloor, cabinGeometry } from './studio.js';
import { CAB, cabinUpdate, cabinPreload } from './cabin.js';
import { initConfigurator } from './config.js';
import Lenis from './vendor/lenis.js';
import PATH from './campath.js';

// laptops with a touchscreen report `pointer: coarse` too, so phones are told by width and user agent
const isMobile = matchMedia('(max-width: 760px)').matches || /Android|iPhone|iPad|Mobi/.test(navigator.userAgent);
const narrowMQ = matchMedia('(max-width: 900px)');   // same breakpoint as the CSS layout
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const QS = new URLSearchParams(location.search);
const SNAP = QS.has('snap');                         // debug: no camera smoothing
const $ = (s) => document.querySelector(s);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/* ------------------------------------------------------------------ renderer / scene */
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.CustomToneMapping;      // the curve itself lives in studio.js
renderer.toneMappingExposure = 1;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x000000, 0);                  // the floor mirror reads alpha as "there is a car here"
let dpr = Math.min(devicePixelRatio, isMobile ? 1.5 : 2);
const view = { w: 1, h: 1 };

const scene = new THREE.Scene();
scene.environment = studioEnvironment(renderer);
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 160);
camera.layers.enable(1);                             // layer 1: what the floor mirror must not draw
const sky = backdrop(); sky.layers.set(1); scene.add(sky);
const texLoader = new THREE.TextureLoader();
const shadowTex = texLoader.load('assets/tex/floor_shadow.png', () => wake());
shadowTex.colorSpace = THREE.NoColorSpace;
const floor = studioFloor({ reflect: !isMobile, shadowTex }); scene.add(floor);
const floorU = floor.userData.u;
// one soft light for tyres, rims and the headlamp internals; everything else is lit by the softboxes
const key = new THREE.DirectionalLight(0xfff2e2, 0.55); key.position.set(6, 7, 5); scene.add(key);

// showcase podium: thin champagne ring
const podRing = new THREE.Mesh(new THREE.RingGeometry(3.24, 3.262, 180),
  new THREE.MeshBasicMaterial({ color: 0xc8a46a, transparent: true, opacity: 0, toneMapped: false }));
podRing.rotation.x = -Math.PI / 2; podRing.position.y = 0.004; podRing.layers.set(1); scene.add(podRing);

let carRoot = null;
const nodes = {};
// what is behind the tinted glass: a plain dark volume, always inside the body
const filler = new THREE.Mesh(cabinGeometry(-2.2, 0.27, 0), new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.DoubleSide }));
filler.layers.set(1);

// New cabin seen through the opening door: the Gemini frame (assets/cabin/door.jpg = first frame of the Veo
// fly-in) projected onto a cabin-shaped shell from the exact camera of story time 9.3. At 9.3 the 3D frame equals
// the video's first frame; before that the walls give the photo real parallax while the camera moves in.
const doorProj = new THREE.PerspectiveCamera(38, 1920 / 1080, 0.1, 50);
const doorTex = texLoader.load('assets/cabin/door.jpg', () => wake());
doorTex.colorSpace = THREE.SRGBColorSpace; doorTex.minFilter = THREE.LinearFilter; doorTex.generateMipmaps = false;
const doorUni = { uMap: { value: doorTex }, uVP: { value: new THREE.Matrix4() }, uGain: { value: 1 } };
const newCabin = new THREE.Mesh(cabinGeometry(-2.22, 0.27, 0.78), new THREE.ShaderMaterial({
  uniforms: doorUni, side: THREE.DoubleSide,
  vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `
    varying vec3 vW; uniform sampler2D uMap; uniform mat4 uVP; uniform float uGain;
    void main(){
      vec4 c = uVP * vec4(vW, 1.);
      vec2 uv = clamp(c.xy / c.w * .5 + .5, 0., 1.);
      gl_FragColor = vec4(texture2D(uMap, uv).rgb * uGain * step(0., c.w), 1.);
      #include <colorspace_fragment>
    }`,
}));
newCabin.visible = false; newCabin.layers.set(1);

/* ------------------------------------------------------------------ car materials (the source has roughness 1 / metalness 0 everywhere) */
const D = THREE.DoubleSide;
const MATS = {
  Mountain_Crystal_White_Metallic: () => flakes(new THREE.MeshPhysicalMaterial({ color: 0x070708, metalness: 0.85, roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.03, side: D })),
  // dark tint: you can just make out that there is a volume behind it
  Windows: () => new THREE.MeshPhysicalMaterial({ color: 0x020203, metalness: 0, roughness: 0.02, ior: 1.5, transparent: true, opacity: 0.86, side: D, forceSinglePass: true, envMapIntensity: 0.55 }),
  WindowsTrims1: () => new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.12, side: D }),
  ChromeTrims1: () => new THREE.MeshStandardMaterial({ color: 0xc9cbd0, metalness: 1, roughness: 0.2, envMapIntensity: 0.95, side: D }),
  Mirrors: () => new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 1, roughness: 0.03, side: D }),
  Rims1: () => new THREE.MeshStandardMaterial({ color: 0xaeb1b6, metalness: 1, roughness: 0.26, envMapIntensity: 1.25, side: D }),
  Rims2: () => new THREE.MeshPhysicalMaterial({ color: 0x08080a, metalness: 0.4, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.1, side: D }),
  DarkSilver: () => new THREE.MeshStandardMaterial({ color: 0x4a4c50, metalness: 1, roughness: 0.24, side: D }),
  Grille1: () => new THREE.MeshPhysicalMaterial({ color: 0x0a0a0b, roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.2, side: D }),
  Grille2: () => new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.5, side: D }),
  Black1: () => new THREE.MeshPhysicalMaterial({ color: 0x060607, roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.2, side: D }),
  HeadLightsBase: () => new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, metalness: 0.3, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08, side: D }),
  // clear lamp glass: almost only its reflection is visible
  HeadLightsGlass: () => new THREE.MeshPhysicalMaterial({ color: 0x0a0b0d, roughness: 0.02, ior: 1.5, transparent: true, opacity: 0.16, depthWrite: false, side: D, forceSinglePass: true, envMapIntensity: 1.6 }),
  DRLs: () => new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.25, emissive: 0xe8f0ff, emissiveIntensity: 1.15, side: D }),
  // tail lamps: dark red lens with a reflection, dim glowing guides inside instead of one flat orange patch
  BrakeLightsGlass: () => new THREE.MeshPhysicalMaterial({ color: 0x1c0103, roughness: 0.03, ior: 1.5, transparent: true, opacity: 0.5, depthWrite: false, side: D, forceSinglePass: true, envMapIntensity: 1.2 }),
  RedMain1: () => new THREE.MeshStandardMaterial({ color: 0x3a0204, roughness: 0.25, emissive: 0xd01008, emissiveIntensity: 0.55, side: D }),
  DarkRed: () => new THREE.MeshPhysicalMaterial({ color: 0x240204, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, side: D }),
  Reflectors: () => new THREE.MeshPhysicalMaterial({ color: 0x4a0305, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, side: D }),
  Calipers: () => new THREE.MeshStandardMaterial({ color: 0x26272a, metalness: 0.6, roughness: 0.45, side: D }),
  UnderCarrier: () => new THREE.MeshStandardMaterial({ color: 0x020202, roughness: 0.95, envMapIntensity: 0.12, side: D }),
  Interior: () => new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.75, envMapIntensity: 0.35, side: D }),
  Default_Material: () => new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.7, envMapIntensity: 0.4, side: D }),
  X_plate: () => new THREE.MeshPhysicalMaterial({ map: plate(), roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.6 }),
  X_jamb: () => new THREE.MeshStandardMaterial({ color: 0x030304, roughness: 0.7, envMapIntensity: 0.12, side: D }),
  X_sill: () => new THREE.MeshStandardMaterial({ color: 0x9a9ca0, metalness: 1, roughness: 0.32, side: D }),
  X_glow: () => new THREE.MeshBasicMaterial({ color: 0xf4ead8, toneMapped: false, side: D }),
};
// Metallic base coat under a smooth lacquer: every 2 mm cell of the body (car metres, no UVs needed) gets its own tilt
// and brightness. Below one pixel the cells would shimmer, so they fade out with their size on screen.
function flakes(m) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFl;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFl = position * length(modelMatrix[0].xyz);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vFl;
      vec3 hash33(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec3 flP = vFl * 520., flH = hash33(floor(flP));
      float flW = max(length(dFdx(flP)), length(dFdy(flP))), flK = 1. - smoothstep(.35, 1.3, flW);
      normal = normalize(normal + (flH - .5) * .3 * flK);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      material.specularColor *= 1. + flK * (step(.965, flH.x) * 3. - .1);`);
  };
  return m;
}
const matCache = {};
function carMaterial(m) {
  const n = (m.name || '').replace('M_2020_Mercedes_Benz_EQV_', '');
  if (!MATS[n]) {                                  // textured tyres and brake discs keep their maps
    m.side = D;
    if (/Tires/.test(n)) { m.roughness = 0.85; m.color.set(0x777777); m.envMapIntensity = 0.5; }
    if (/Rotor/.test(n)) { m.metalness = 0.9; m.roughness = 0.38; }
    return m;
  }
  if (!matCache[n]) { matCache[n] = MATS[n](); matCache[n].name = n; }
  return matCache[n];
}
// planar plate UVs from the plate's own footprint (the model ships without UVs for untextured parts)
function plateUV(mesh) {
  const pos = mesh.geometry.attributes.position, uv = new Float32Array(pos.count * 2), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    const front = v.x > 0, cy = front ? 0.502 : 0.769;
    uv[i * 2] = front ? (0.25 - v.z) / 0.5 : (v.z + 0.25) / 0.5;
    uv[i * 2 + 1] = 1 - (v.y - cy + 0.0675) / 0.135;
  }
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/* ------------------------------------------------------------------ load */
const bar = $('#load-bar'), pct = $('#load-pct');
let shown = 0;
const progress = (k) => { shown = Math.max(shown, k); bar.style.transform = `scaleX(${shown})`; pct.textContent = Math.round(shown * 100) + '%'; };
// a background tab gets no animation frames: the timer keeps loading from getting stuck there
const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 80); });
// plain .glb with real progress; hosts that do not serve .glb (the artifact) get the same bytes as a JS module
async function modelBytes() {
  try {
    const res = await fetch('assets/vclass.glb');
    if (!res.ok) throw new Error(res.status);
    const total = +res.headers.get('content-length') || 2.6e6, rd = res.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      parts.push(value); got += value.length; progress(0.05 + 0.75 * Math.min(1, got / total));
    }
    const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    if (new TextDecoder().decode(out.subarray(0, 4)) !== 'glTF') throw new Error('not a glb');
    return out.buffer;
  } catch (e) {
    progress(0.3);
    const { default: b64 } = await import('./assets/vclass.glb.js');
    const s = atob(b64), u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  }
}
async function load() {
  progress(0.05);
  const buf = await modelBytes();
  progress(0.82); await nextFrame();
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(buf, '');
  progress(0.9); await nextFrame();
  const root = carRoot = gltf.scene;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.name) nodes[o.name] = o;
    if (!o.isMesh) return;
    if (o.material.name === 'X_plate') plateUV(o);
    o.material = carMaterial(o.material);
    if (o.material.transparent) o.renderOrder = /Windows/.test(o.material.name) ? 1 : 2;
  });
  root.add(filler); scene.add(root); scene.add(newCabin);
  buildKeys(); aimDoorProjector(); resize();
  newCabin.visible = true; pose(0);                 // compile every program before the curtains open
  if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
  const seen = new Set();
  scene.traverse((o) => { for (const m of [].concat(o.material || [])) for (const v of Object.values(m)) if (v && v.isTexture && !seen.has(v)) { seen.add(v); renderer.initTexture(v); } });
  progress(1); await nextFrame();
  ready();
}
// the model did not load: the static page with the form (З-6) instead of a stuck loader
load().catch((err) => { console.error(err); document.documentElement.classList.add('nogl'); document.body.classList.add('loaded'); if (lenis) lenis.destroy(); });

/* ------------------------------------------------------------------ story: keyframes in "viewport units" of scroll */
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const E = {                                         // speed ramps: slow-fast-slow, no velocity jump at the keys
  lin: (t) => t,
  io: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  ramp: (t) => t * t * t * t * (35 - 84 * t + 70 * t * t - 20 * t * t * t),
  out: (t) => 1 - Math.pow(1 - t, 3),
};
let KEYS = [];
function buildKeys() {
  KEYS = [
    { t: 0.0, p: V(7.9, 0.95, 5.6), l: V(0.1, 0.78, 0), f: 34, e: 'io' },
    { t: 1.0, p: V(10.6, 2.9, 4.4), l: V(0.0, 1.15, 0), f: 30, e: 'lin' },         // showcase: car turns on the podium
    { t: 3.0, p: V(10.6, 2.9, 4.4), l: V(0.0, 1.15, 0), f: 30, e: 'io' },
    { t: 4, p: V(7.6, 0.85, 5.2), l: V(0.2, 0.8, 0), f: 30, e: 'io' },
    { t: 5, p: V(3.75, 0.95, 1.65), l: V(2.25, 0.85, 0.55), f: 34, e: 'ramp' },    // headlamp
    { t: 6, p: V(-0.1, 1.05, 12.4), l: V(-0.1, 0.9, 0), f: 30, e: 'ramp' },        // side
    { t: 7, p: V(-5.9, 2.3, 4.5), l: V(-0.6, 0.8, 0), f: 32, e: 'ramp' },          // rear 3/4
    { t: 8, p: V(0.6, 1.35, 4.6), l: V(-0.6, 1.0, 0.6), f: 34, e: 'io' },          // at the door
    { t: 9.3, p: V(-0.4, 1.32, 3.0), l: V(-0.55, 1.08, -0.7), f: 38, e: 'lin' },   // lined up with the opening: first frame of the video
    { t: 9.45, p: V(-0.4, 1.32, 3.0), l: V(-0.55, 1.08, -0.7), f: 38, e: 'io' },   // held still: the cut to the video happens in here
    { t: 10.3, p: V(-0.42, 1.28, 0.50), l: V(-1.65, 1.0, -0.12), f: 56, e: 'io' }, // under the video layer from here to CAB.out
    { t: 20.9, p: V(2.2, 1.35, 5.6), l: V(-0.3, 0.9, 0.2), f: 34, e: 'out' },      // exit: the closed car, alone in the dark studio
    { t: 22.3, p: V(8.6, 1.72, 10.0), l: V(0.0, 0.72, 0), f: 30, e: 'lin' },         // beside the form, the lights on
    { t: 23.0, p: V(8.6, 1.72, 10.0), l: V(0.0, 0.72, 0), f: 30, e: 'lin' },
  ];
}
export const TOTAL = 23;
// sideways framing per key, in screen widths: + moves the car right (copy on the left), - moves it left (card on the right)
const FR = [[0, 0.15], [1, -0.16], [3, -0.16], [4, 0.13], [5, 0.10], [6, 0.09], [7, 0.12], [8, 0.06], [9.3, 0], [21.2, 0], [22.3, -0.25], [30, -0.25]];
// М-2: on portrait phones the frame is narrow; at the 3/4 views (T 4 front, T 7 rear) the lens widens a little to keep the car whole
const FRP = [[0, 1], [3.2, 1], [4, 1.16], [4.6, 1], [6.3, 1], [7, 1.18], [7.7, 1], [30, 1]];
function frameShift(T, tab = FR) {
  const FR = tab;
  let i = 0; while (i < FR.length - 2 && T > FR[i + 1][0]) i++;
  const [t0, a] = FR[i], [t1, b] = FR[i + 1];
  return a + (b - a) * E.io(clamp((T - t0) / (t1 - t0)));
}
// Catmull-Rom through key positions, local easing per segment
function cr(out, p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return out.set(0, 0, 0).addScaledVector(p0, -0.5 * t3 + t2 - 0.5 * t)
    .addScaledVector(p1, 1.5 * t3 - 2.5 * t2 + 1).addScaledVector(p2, -1.5 * t3 + 2 * t2 + 0.5 * t).addScaledVector(p3, 0.5 * t3 - 0.5 * t2);
}
const SMP = { p: new THREE.Vector3(), l: new THREE.Vector3(), f: 30 };   // one result object, reused every frame

/* К-2: the fly-around, showcase (T 3) to the door frame (T 9.3), is one curve drawn in Blender (3d/cam_path.py ->
   campath.js). Distance along it is a monotone cubic of T through the key times (Fritsch-Carlson), with zero speed only
   at the two ends where the camera holds: it slows near the headlamp, the side and the rear, but never stops. */
const PN = PATH.p.length / 3, PLEN = new Float32Array(PN);
for (let i = 1; i < PN; i++) PLEN[i] = PLEN[i - 1] + Math.hypot(PATH.p[3 * i] - PATH.p[3 * i - 3], PATH.p[3 * i + 1] - PATH.p[3 * i - 2], PATH.p[3 * i + 2] - PATH.p[3 * i - 1]);
const PT = PATH.T, PS = PT.map((_, k) => PLEN[k * PATH.res]), PD = PT.map(() => 0);
{
  const h = (k) => PT[k + 1] - PT[k], m = (k) => (PS[k + 1] - PS[k]) / h(k);
  for (let k = 1; k < PT.length - 1; k++) {
    const a = m(k - 1), b = m(k), w1 = 2 * h(k) + h(k - 1), w2 = h(k) + 2 * h(k - 1);
    PD[k] = a * b > 0 ? (w1 + w2) / (w1 / a + w2 / b) : 0;
  }
}
function pathAt(T) {
  let k = 0; while (k < PT.length - 2 && T > PT[k + 1]) k++;
  const h = PT[k + 1] - PT[k], t = clamp((T - PT[k]) / h), t2 = t * t, t3 = t2 * t;
  const s = (2 * t3 - 3 * t2 + 1) * PS[k] + (t3 - 2 * t2 + t) * h * PD[k] + (-2 * t3 + 3 * t2) * PS[k + 1] + (t3 - t2) * h * PD[k + 1];
  let lo = 0, hi = PN - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (PLEN[mid] <= s) lo = mid; else hi = mid; }
  const u = clamp((s - PLEN[lo]) / Math.max(1e-6, PLEN[hi] - PLEN[lo])), P = PATH.p, L = PATH.l;
  SMP.p.set(P[3 * lo] + (P[3 * hi] - P[3 * lo]) * u, P[3 * lo + 1] + (P[3 * hi + 1] - P[3 * lo + 1]) * u, P[3 * lo + 2] + (P[3 * hi + 2] - P[3 * lo + 2]) * u);
  SMP.l.set(L[3 * lo] + (L[3 * hi] - L[3 * lo]) * u, L[3 * lo + 1] + (L[3 * hi + 1] - L[3 * lo + 1]) * u, L[3 * lo + 2] + (L[3 * hi + 2] - L[3 * lo + 2]) * u);
  SMP.f = PATH.f[lo] + (PATH.f[hi] - PATH.f[lo]) * u;
  return SMP;
}
function sample(T) {
  if (T >= PT[0] && T <= PT[PT.length - 1]) return pathAt(T);
  const k = KEYS; let i = 0;
  while (i < k.length - 2 && T > k[i + 1].t) i++;
  const a = k[i], b = k[i + 1];
  // a hold (two equal keys) is exact: a spline through them would still drift along the neighbours' tangents
  if (a.p.equals(b.p) && a.l.equals(b.l)) { SMP.p.copy(a.p); SMP.l.copy(a.l); SMP.f = a.f; return SMP; }
  const e = E[a.e](clamp((T - a.t) / (b.t - a.t)));
  const g = (j) => k[clamp(j, 0, k.length - 1)];
  // the inside key must not bend the exit path
  const pre = a.t >= 20.9 ? a : g(i - 1);
  cr(SMP.p, pre.p, a.p, b.p, g(i + 2).p, e); cr(SMP.l, pre.l, a.l, b.l, g(i + 2).l, e); SMP.f = a.f + (b.f - a.f) * e;
  return SMP;
}
function aimDoorProjector() {
  const s = sample(9.3);
  doorProj.position.copy(s.p); doorProj.lookAt(s.l); doorProj.updateMatrixWorld(); doorProj.updateProjectionMatrix();
  doorUni.uVP.value.multiplyMatrices(doorProj.projectionMatrix, doorProj.matrixWorldInverse);
}

/* ------------------------------------------------------------------ overlays bound to story time */
const chapters = [...document.querySelectorAll('[data-in]')];
const rail = [...document.querySelectorAll('.rail i')];
const RAIL = [0, 1, 4, 8, 10.3, CAB.cfgIn + 0.2, CAB.out + 0.35];
const fade = (T, a, b, w = 0.25) => clamp(Math.min((T - a) / w, (b - T) / w));

/* ------------------------------------------------------------------ state, input */
const state = { T: 0, target: 0, yaw: 0, pitch: 0, yawT: 0, pitchT: 0, started: false };
let awakeUntil = 0;
function wake(ms = 400) { awakeUntil = Math.max(awakeUntil, performance.now() + ms); }
const maxScroll = () => document.documentElement.scrollHeight - innerHeight;
/* К-5: the page is 15 screens (.scroll 1600vh). Screen -> story time, one row per chapter:
   title 0-1, showcase 1-3, fly-around 3-6, door 6-7, fly-in video 7-9, cabin 9-10, details 10-12, configurator 12-14, form 14-15 */
const SCR = [[0, 0], [1, 1], [3, 3], [6, 8], [7, 9.45], [9, 11.6], [10, 12.9], [12, 18.75], [13.5, 20.7], [14, 21.3], [15, 23]];
const SCREENS = 15;
const lerpTab = (tab, x, a, b) => {
  let i = 0; while (i < tab.length - 2 && x > tab[i + 1][a]) i++;
  const p = tab[i], q = tab[i + 1];
  return p[b] + (q[b] - p[b]) * clamp((x - p[a]) / (q[a] - p[a]));
};
const tOfS = (s) => lerpTab(SCR, s, 0, 1), sOfT = (t) => lerpTab(SCR, t, 1, 0);
const scrollT = () => (maxScroll() > 0 ? tOfS((scrollY / maxScroll()) * SCREENS) : 0);
const yOfT = (t) => (sOfT(t) / SCREENS) * maxScroll();

// smooth wheel (Lenis, driven from the frame loop); touch keeps the native scroll
const lenis = reduce ? null : new Lenis({ lerp: 0.08, smoothWheel: true, wheelMultiplier: 0.9, autoRaf: false });
if (lenis) lenis.stop();                            // no wheel scrolling under the loader

// К-4: a long jump does not fly through every chapter: the screen goes dark, T is set at once, the screen opens again
const veil = $('#veil');
let jumping = false;
export function jump(t, smooth = true) {
  const go = () => {
    if (lenis) lenis.scrollTo(yOfT(t), { immediate: true, force: true }); else scrollTo({ top: yOfT(t), behavior: 'auto' });
    state.target = state.T = t; wake(1500);
  };
  if (!smooth || reduce) return go();
  if (Math.abs(t - state.T) < 1.5) { if (lenis) lenis.scrollTo(yOfT(t), { duration: 1.1 }); else scrollTo({ top: yOfT(t), behavior: 'smooth' }); return; }
  if (jumping) return;
  jumping = true; veil.classList.add('on');
  setTimeout(() => { go(); requestAnimationFrame(() => requestAnimationFrame(() => { veil.classList.remove('on'); jumping = false; })); }, 360);
}
addEventListener('scroll', () => { state.target = scrollT(); }, { passive: true });
let drag = null;
addEventListener('pointerdown', (e) => { if (e.target.closest('button, a, input, label, form, .config, .spec, .cta')) return; drag = { x: e.clientX, y: e.clientY, yaw: state.yawT, pitch: state.pitchT }; });
addEventListener('pointermove', (e) => {
  if (drag) {
    state.yawT = clamp(drag.yaw - (e.clientX - drag.x) * 0.006, -0.45, 0.45);
    state.pitchT = clamp(drag.pitch + (e.clientY - drag.y) * 0.003, -0.15, 0.18);
  } else if (e.pointerType === 'mouse') {
    state.yawT = (e.clientX / innerWidth - 0.5) * -0.12; state.pitchT = (e.clientY / innerHeight - 0.5) * 0.05;
  }
});
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointercancel', () => { drag = null; });
document.querySelectorAll('[data-jump]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); jump(+a.dataset.jump); }));

/* ------------------------------------------------------------------ size */
// measured from the canvas box, not innerHeight: on phones the two differ while the address bar slides
function resize() {
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
  view.w = w; view.h = h;
  renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
  camera.aspect = w / h;
  if (floor.getRenderTarget) { const k = Math.min(1, 900 / w); floor.getRenderTarget().setSize(Math.round(w * k), Math.round(h * k)); }
  wake();
}
new ResizeObserver(resize).observe(canvas);

/* ------------------------------------------------------------------ intro */
function ready() {
  document.body.classList.add('loaded');
  setTimeout(() => document.body.classList.add('open'), reduce ? 0 : 1100);
  const qt = QS.get('t');
  if (qt !== null) { jump(+qt, false); document.body.classList.add('open'); }
  state.target = state.T = scrollT();
  state.started = true; wake(3000); if (lenis) lenis.start();
  adaptFrom = performance.now() + 6000;             // ignore the jank of decoding the video and photos
  setTimeout(cabinPreload, 600);                    // video and photos only after the first screen is up
}

/* ------------------------------------------------------------------ pose everything for story time T */
const UP = new THREE.Vector3(0, 1, 0), OFF = new THREE.Vector3(), AX = new THREE.Vector3();
function pose(T) {
  const s = sample(T);
  const inside = T > 9.9 && T < CAB.out;
  // orbit offset around the look target. The cursor lets go of the camera before the door shot (T 9.2), so the 3D frame
  // is exactly the first frame of the video at the cut, and takes it back after the cabin.
  const k = T < CAB.out ? 1 - E.io(clamp((T - 8.4) / 0.8)) : E.io(clamp((T - CAB.out - 0.3) / 0.8));
  const off = OFF.copy(s.p).sub(s.l).applyAxisAngle(UP, state.yaw * k);
  off.applyAxisAngle(AX.crossVectors(off, UP).normalize(), state.pitch * k);
  camera.position.copy(s.l).add(off);
  camera.position.y = Math.max(0.25, camera.position.y);
  camera.lookAt(s.l);
  // keyframes are framed for landscape; on portrait screens keep (most of) the horizontal field of view
  const aspect = view.w / view.h;
  const portrait = clamp(1.05 / aspect, 1, 1.9);
  const widen = aspect < 1 ? frameShift(T, FRP) : 1;
  camera.fov = Math.min(80, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(s.f) / 2) * portrait * widen)));
  // cinematic framing (FR): from the door on everything is centred (the opening at T 9.3 is the first frame of the fly-in video)
  const sc = fade(T, 0.7, 3.3, 0.35);
  const doorK = clamp((T - 8.45) / 0.7);
  const shift = narrowMQ.matches ? 0 : frameShift(T) * view.w;
  // phones: text sits at the bottom, so the car moves up
  // wide screens, last screen: the car goes down between the heading and the addresses
  const lift = narrowMQ.matches ? (1 - doorK) * (sc * 0.10 + (1 - sc) * 0.06) * view.h : -E.io(clamp((T - 21.2) / 1.1)) * 0.09 * view.h;
  camera.setViewOffset(view.w, view.h, -shift, lift, view.w, view.h);
  sky.position.copy(camera.position);
  sky.material.uniforms.uTo.value.set(-off.x, 0, -off.z); floorU.uTo.value.copy(sky.material.uniforms.uTo.value);

  // showcase: one full turn on the podium between T 1 and 3
  const spin = T > 1 && T < 3 ? E.io((T - 1) / 2) * Math.PI * 2 : 0;
  if (carRoot) carRoot.rotation.y = spin;
  floorU.uSpin.value = spin; floorU.uPod.value = sc;
  podRing.material.opacity = sc * 0.85; podRing.visible = sc > 0.01;

  // sliding door: opens for the fly-in, closed again on the exit
  const d = T < CAB.out - 1 ? clamp((T - 8.15) / 1.0) : 0;
  if (nodes.door_slide) nodes.door_slide.position.set(-1.0 * E.io(clamp((d - 0.18) / 0.82)), 0, 0.085 * E.out(clamp(d / 0.18)));
  // while the door opens (until the video covers the screen) the opening shows the new cabin
  const newIn = T > 8.1 && T < 9.6;
  newCabin.visible = newIn; filler.visible = !newIn;
  doorUni.uGain.value = E.io(clamp(d / 0.35));       // the light comes on as the door cracks open

  // after the cabin the studio is dark: first the car's own daytime lights, then the top bank, then the full studio
  const lamp = T < CAB.out + 0.1 ? 1 : 0.03 + 0.42 * E.io(clamp((T - 21.34) / 0.08)) + 0.55 * E.io(clamp((T - 21.52) / 0.12));
  renderer.toneMappingExposure = lamp;
  const drl = matCache.DRLs;                         // exposure scales them too: divided out so they glow in the dark
  if (drl) drl.emissiveIntensity = 1.15 * (T < CAB.out + 0.1 ? 1 : E.io(clamp((T - 21.22) / 0.06))) / lamp;
  return inside;
}

/* ------------------------------------------------------------------ loop */
// smoothing that does not depend on the refresh rate: share of the distance covered in dt seconds
const ease = (dt, k) => 1 - Math.exp(-dt * k);
let lastKey = '', slow = 0, fast = 0, prevNow = 0, lastNow = 0, rendered = false, adaptFrom = Infinity;
function frame(now) {
  requestAnimationFrame(frame);
  if (!state.started) return;                        // the loader keeps the main thread to itself
  const sec = Math.min(0.1, Math.max(0, now - lastNow) / 1000); lastNow = now;
  if (lenis) lenis.raf(now);
  state.T += (state.target - state.T) * (reduce || SNAP ? 1 : ease(sec, isMobile ? 5.3 : 14));
  if (Math.abs(state.target - state.T) < 0.0004) state.T = state.target;
  const turn = ease(sec, 3.7);
  state.yaw += (state.yawT - state.yaw) * turn; state.pitch += (state.pitchT - state.pitch) * turn;
  const T = state.T;
  const inside = pose(T);

  for (const c of chapters) {
    const o = Math.round(fade(T, c._in ??= +c.dataset.in, c._out ??= +c.dataset.out, c._w ??= +(c.dataset.w || 0.25)) * 1000) / 1000;
    if (o === c._o) continue;
    c._o = o;
    c.style.opacity = o; c.style.visibility = o > 0.01 ? 'visible' : 'hidden';
    c.style.transform = `translateY(${(1 - o) * 18}px)`;
    c.classList.toggle('live', o > 0.6);
  }
  rail.forEach((r, i) => r.classList.toggle('on', T >= RAIL[i] - 0.3 && (i === RAIL.length - 1 || T < RAIL[i + 1] - 0.3)));
  const cover = cabinUpdate(T, now, sec);
  document.body.classList.toggle('inside', inside);

  // render only when something on screen moves
  const stamp = [T, state.yaw, state.pitch, view.w, view.h, dpr].map((v) => v.toFixed(4)).join();
  const move = stamp !== lastKey; lastKey = stamp;
  const formCovers = narrowMQ.matches && T > TOTAL - 0.25;   // on wide screens the car stays beside the form
  if (cover < 0.999 && !formCovers && (move || now < awakeUntil)) {
    renderer.render(scene, camera);
    // adaptive quality: drop resolution, then the floor mirror, if frames are slow
    if (rendered && prevNow && now > adaptFrom && document.hasFocus() && !document.hidden) {
      const dt = now - prevNow;
      if (dt < 120) { if (dt > 34) { slow++; fast = 0; } else if (++fast > 12) slow = 0; }
      if (slow > 40 && !SNAP) {
        slow = 0;
        if (dpr > 0.85) { dpr = Math.max(0.8, dpr * 0.8); resize(); }
        else if (floorU.uReflect.value) { floorU.uReflect.value = 0; floor.onBeforeRender = () => {}; }
      }
    }
    rendered = true;
  } else rendered = false;
  prevNow = now;
}
requestAnimationFrame(frame);
initConfigurator();
if (QS.has('debug')) window.__dbg = { THREE, scene, camera, renderer, nodes, matCache, floor, state, sky, TOTAL, sOfT, tOfS, SCREENS, yOfT, jump, go: (t) => jump(t, false) };
