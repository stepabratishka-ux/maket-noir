// Cabin chapter built from Gemini/Veo material instead of the 3D interior:
//   9.38 - 11.6  fly-in video (Veo, first frame = the 3D door shot), scrubbed by scroll. Straight cut in the camera hold.
//   Every change of picture inside the cabin is a short sweep of light (0.1 T), never two pictures on top of each other.
//   11.6 - 12.9  "3D photo": the last video frame redrawn in 2K + depth map; straight cut from the video, then
//                parallax on the cursor and a push-in on scroll
//   12.8  - 18.8  detail shots (Ken Burns) with the callouts
//   18.75 - 21.0  configurator: the 3D photo comes back and is re-trimmed live (masks in cabin_mask.webp)
//   21.0  - 21.5  the photo dims to black first, then the 3D car appears (no double exposure)
import * as THREE from 'three';

const $ = (s) => document.querySelector(s);
const clamp = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
let isTouch = matchMedia('(pointer: coarse)').matches;       // until a real mouse shows up (touchscreen laptops)
addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') isTouch = false; }, { passive: true });

export const CAB = { in: 9.38, vidEnd: 11.6, photoIn: 11.6, photoEnd: 12.9, cfgIn: 18.75, out: 21.0 };
// detail shots: story time of the callout, where the detail sits in the image (x, y) and where its label goes (lx, ly):
// on an empty part of the frame, never on the detail itself
const IMG_ASPECT = 2752 / 1536;
const SHOTS = [
  // four close-ups, 1.5 story units (half a screen of scroll) each
  { id: 'stitch', t: 13.4, x: 0.30, y: 0.52, lx: 0.70, ly: 0.20 },    // quilting on the backrest
  { id: 'table', t: 14.9, x: 0.45, y: 0.52, lx: 0.78, ly: 0.62 },     // chrome strip on the burl walnut
  { id: 'ceiling', t: 16.4, x: 0.56, y: 0.74, lx: 0.76, ly: 0.58 },   // light panel
  { id: 'screen', t: 17.9, x: 0.62, y: 0.32, lx: 0.80, ly: 0.46 },    // partition screen
].map((s) => {
  const call = $('#c-' + s.id);
  return { ...s, shot: $('#s-' + s.id), call, line: call.querySelector('u'), card: call.querySelector('div') };
});

const layer = $('#cabin'), vid = $('#flyin'), cv = $('#photo3d'), band = $('#sweep');
const WIPE = 0.1;                                   // story time of one light sweep
const wipe = (T, a) => clamp((T - a) / WIPE);
const reveal = (el, p) => { const c = p >= 1 ? 'none' : `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0)`; if (el._clip !== c) el.style.clipPath = el._clip = c; };
let mouse = { x: 0, y: 0, tx: 0, ty: 0 };
addEventListener('pointermove', (e) => { mouse.tx = e.clientX / innerWidth - 0.5; mouse.ty = e.clientY / innerHeight - 0.5; }, { passive: true });
// iOS only allows seeking a muted inline video after a user gesture has touched it once
addEventListener('touchstart', () => { vid.play().then(() => vid.pause()).catch(() => {}); }, { once: true, passive: true });

/* ------------------------------------------------------------------ depth "3D photo" */
const r3 = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: false });
r3.setPixelRatio(Math.min(devicePixelRatio, 1.5));
const sc3 = new THREE.Scene(), cam3 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const tl = new THREE.TextureLoader();
const photo = tl.load('assets/cabin/cabin.webp', (t) => { uni.uImgAspect.value = t.image.width / t.image.height; });
photo.colorSpace = THREE.SRGBColorSpace;
const depth = tl.load('assets/cabin/cabin_depth.webp');
const mask = tl.load('assets/cabin/cabin_mask.webp');
const opt = tl.load('assets/cabin/cabin_opt.webp'), optMask = tl.load('assets/cabin/cabin_optmask.webp');
opt.colorSpace = THREE.SRGBColorSpace;
for (const t of [photo, depth, mask, opt, optMask]) { t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
function warm() {                                     // each texture goes to the GPU in its own idle slot
  const all = [photo, depth, mask, opt, optMask];
  if (all.some((t) => !t.image)) { setTimeout(warm, 600); return; }      // not everything has arrived yet
  const left = all.filter((t) => !t.userData.warm);
  if (!left.length) { r3.compile(sc3, cam3); return; }
  r3.initTexture(left[0]); left[0].userData.warm = 1; idle(warm, { timeout: 1500 });
}
setTimeout(warm, 1500);
// leather: colour * gain, gamma of the shading; wood: colour * gain; k = how much of the recolouring is applied
const look = (lr, lg, lb, lgain, lgamma, wr, wg, wb, wgain, k) => ({
  a: new THREE.Vector4(lr * lgain, lg * lgain, lb * lgain, lgamma), b: new THREE.Vector4(wr * wgain, wg * wgain, wb * wgain, k) });
const LOOKS = {
  matterhorn: look(0, 0, 0, 0, 1, 0, 0, 0, 0, 0),                                   // as photographed
  everest: look(0.80, 0.69, 0.53, 0.52, 0.80, 0.020, 0.018, 0.017, 0.6, 1),         // cream leather, black lacquer
  dome: look(0.86, 0.85, 0.82, 0.62, 0.72, 0.055, 0.040, 0.032, 0.8, 1),            // white leather, smoked wood
};
const uni = {
  uOpt: { value: opt }, uOptM: { value: optMask }, uScr: { value: 0 }, uCur: { value: 0 },
  uMask: { value: mask }, uWipe: { value: 1 }, uLight: { value: 1 }, uDim: { value: 1 }, uOff: { value: 0 }, uSplit: { value: 1 }, uFit: { value: 0 },
  uA0: { value: LOOKS.matterhorn.a }, uB0: { value: LOOKS.matterhorn.b }, uA1: { value: LOOKS.matterhorn.a }, uB1: { value: LOOKS.matterhorn.b },
  uMap: { value: photo }, uDepth: { value: depth },
  uMouse: { value: new THREE.Vector2() }, uPush: { value: 0 }, uOver: { value: 0.9 },
  uAspect: { value: innerWidth / innerHeight }, uImgAspect: { value: IMG_ASPECT },
};
sc3.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: uni,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uMap, uDepth, uMask, uOpt, uOptM; uniform float uScr, uCur;
    uniform vec4 uA0, uB0, uA1, uB1; uniform float uWipe, uLight, uDim, uOff, uSplit, uFit;
    vec3 dress(vec3 c, vec3 m, float L, vec4 A, vec4 B){
      vec3 l = A.rgb * pow(max(L, 1e-4) / .18, A.a), w = B.rgb * (L / .05);
      return mix(mix(c, l, m.r * B.a), w, m.g * B.a);
    }
    uniform vec2 uMouse; uniform float uPush, uAspect, uImgAspect, uOver;
    void main(){
      // cover-fit the image, with a little overscan so parallax never shows the edge. At the cut from the video there is
      // no overscan and no parallax (the frame equals the video's last frame); both grow in over the first half T.
      // uSplit < 1: the photo fills only the left part of the screen (configurator), the rest is the page background
      float asp = uAspect * uSplit;
      vec2 s = asp > uImgAspect ? vec2(1., uImgAspect / asp) : vec2(asp / uImgAspect, 1.);
      // in the narrow left field cover-fit would cut both seats: show 80% of the width instead, letterboxed
      s = mix(s, vec2(.8, .8 * uImgAspect / asp), uFit);
      vec2 base = (vec2(vUv.x / uSplit, vUv.y) - .5) * s * uOver + .5 + vec2(uOff, 0.);
      // depth: 1 = near. Near pixels move more with the cursor and grow more on the push-in (dolly feel).
      vec2 uv = base;
      for (int i = 0; i < 5; i++) {
        float d = texture2D(uDepth, uv).r;
        uv = .5 + (base - .5) / (1. + uPush * (.06 + .16 * d)) - uMouse * (d - .35) * .45 * (1. - uOver);
      }
      vec3 c = texture2D(uMap, uv).rgb, m = texture2D(uMask, uv).rgb;
      // options: R = the partition screen switched on, G = the windows with the curtains open
      vec2 om = texture2D(uOptM, uv).rg;
      c = mix(c, texture2D(uOpt, uv).rgb, max(om.r * uScr, om.g * uCur));
      float L = dot(c, vec3(.2126, .7152, .0722));
      // the new trim arrives as a soft light wave from left to right
      float edge = uWipe * 1.3 - .15 - vUv.x;
      vec3 o = mix(dress(c, m, L, uA0, uB0), dress(c, m, L, uA1, uB1), smoothstep(-.12, 0., edge));
      o *= 1. + .9 * exp(-edge * edge / .0025) * step(.001, uWipe) * step(uWipe, .999);
      // ceiling panels off: dark panels, dimmer and warmer cabin
      o = mix(o * mix(vec3(.65, .60, .545), vec3(1.), uLight), o * mix(.03, 1., uLight), m.b);
      // the photo's right edge melts into the page background (#050506) before the panel's field
      float keep = uSplit > .999 ? 1. : smoothstep(uSplit, uSplit - .06, vUv.x);
      keep *= mix(1., smoothstep(0., .07, uv.y) * smoothstep(1., .93, uv.y) * smoothstep(0., .04, uv.x), uFit);
      // fine static grain instead of the old CSS overlay; also breaks up banding in the dark vignette
      float gr = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
      gl_FragColor = vec4((mix(vec3(.0015, .0015, .0018), o, keep) + gr * (.012 + .02 * dot(o, vec3(.33)))) * uDim, 1.);
      #include <colorspace_fragment>
    }`,
})));
let split = 1;                                         // share of the width left of the configurator panel
const cfgEl = $('#config');
function size3() {
  const w = layer.clientWidth || innerWidth, h = layer.clientHeight || innerHeight; r3.setSize(w, h, false); uni.uAspect.value = w / h;
  const side = w > 900 || (w > h && h <= 500);            // the panel stands beside the photo (also a phone held sideways)
  split = side && cfgEl ? lim((cfgEl.getBoundingClientRect().left - 28) / w, 0.5, 1) : 1;
}
addEventListener('resize', size3);

/* ------------------------------------------------------------------ configurator hooks */
let wipeT0 = -1e9, lightT = 1;
export function cabinStyle(id) {
  uni.uA0.value = uni.uA1.value; uni.uB0.value = uni.uB1.value;
  uni.uA1.value = LOOKS[id].a; uni.uB1.value = LOOKS[id].b;
  uni.uWipe.value = 0; wipeT0 = performance.now();
}
export function cabinLight(on) { lightT = on ? 1 : 0; }
const optT = { screen: 1, curtains: 0 }, optV = { screen: 0, curtains: 0 };   // curtains: share of the open-curtain picture
export function cabinOption(id, on) { if (id === 'screen') optT.screen = on ? 1 : 0; if (id === 'curtains') optT.curtains = on ? 0 : 1; }
// heavy material is fetched only after the first screen is up
export function cabinPreload() {
  vid.preload = 'auto'; vid.src = vid.dataset.src; vid.load();
  for (const s of SHOTS) s.shot.style.backgroundImage = `url(${s.shot.dataset.bg})`;
}

// portrait screens see a quarter of a 16:9 frame: pan the picture so the detail is in view
const lim = (v, a, b) => Math.max(a, Math.min(b, v));
const railRoom = 130;                                         // chapter rail on the right edge
const panX = (s, W, iw, narrow) => (narrow && iw > W ? lim((s.x * iw - W / 2) / (iw - W), 0, 1) : 0.5);
size3();

/* ------------------------------------------------------------------ per frame */
let lastSeek = -1;
// returns how much the cabin layer covers the screen (1 = the 3D scene can skip rendering)
export function cabinUpdate(T, now, sec) {
  // straight cut in (the 3D camera holds the video's first frame) and out (the photo has gone dark, so has the studio)
  const cover = T >= CAB.in && T < CAB.out + 0.2 ? 1 : 0;
  layer.style.opacity = cover;
  layer.style.visibility = cover > 0.001 ? 'visible' : 'hidden';
  if (cover <= 0.001) { for (const s of SHOTS) s.call.style.opacity = 0; return 0; }

  // fly-in video, frame chosen by scroll position
  const photoK = T >= CAB.photoIn ? 1 : 0;
  vid.style.opacity = photoK < 1 ? 1 : 0;
  let sweep = 0;                                          // the light sweep in progress, 0..1
  if (photoK < 1) {
    // The video's first frame is the 16:9 3D shot at T 9.3. On screens that are not 16:9 the 3D camera widens
    // its view (app.js keeps the horizontal FOV on portrait), so a cover-fitted video would jump in ~2x on phones.
    // Start the video at the 3D framing and grow it to cover during the first part of the fly-in.
    const W = innerWidth, H = innerHeight;
    const P = Math.min(1.9, Math.max(1, 1.05 / (W / H)));          // same widening as app.js
    // on-screen height of the 16:9 frame: H / P in the 3D shot, max(H, W*9/16) once cover-fitted
    const h0 = H / P, h1 = Math.max(H, W * 9 / 16);
    const hh = h0 + (h1 - h0) * ease(clamp((T - CAB.in) / ((CAB.vidEnd - CAB.in) * 0.55)));
    // a box of that frame height (clipped to the screen) with object-fit: cover shows the frame at height hh.
    // Box size rather than a CSS transform: a scaled <video> was composited off-centre in some Chrome builds.
    const bw = Math.min(W, hh * 16 / 9), bh = Math.min(H, hh);
    Object.assign(vid.style, { width: bw + 'px', height: bh + 'px', left: (W - bw) / 2 + 'px', top: (H - bh) / 2 + 'px' });
  }
  if (vid.readyState >= 1 && vid.duration && photoK < 1) {
    const ct = clamp((T - CAB.in) / (CAB.vidEnd - CAB.in)) * (vid.duration - 0.05);
    if (Math.abs(ct - lastSeek) > 1 / 60 && !vid.seeking) { vid.currentTime = ct; lastSeek = ct; }
  }

  // 3D photo
  const cfgK = clamp((T - CAB.cfgIn) / 0.25);               // the photo returns over the last detail shot
  const cfgW = wipe(T, CAB.cfgIn), cvW = cfgW > 0 ? cfgW : photoK;
  cv.style.opacity = cvW > 0 ? 1 : 0; cv.style.zIndex = cfgW > 0 ? 3 : 0; reveal(cv, cvW);
  if (cvW > 0 && cvW < 1) sweep = cvW;
  if ((photoK > 0 && T < CAB.photoEnd + 0.4) || cfgK > 0) {
    if (isTouch) { mouse.tx = Math.sin(now / 2600) * 0.35; mouse.ty = Math.sin(now / 3700) * 0.12; }
    const follow = 1 - Math.exp(-sec * 3.7);
    mouse.x += (mouse.tx - mouse.x) * follow; mouse.y += (mouse.ty - mouse.y) * follow;
    uni.uMouse.value.set(mouse.x, -mouse.y);
    uni.uOver.value = cfgK > 0 ? 0.9 : 1 - 0.1 * ease(clamp((T - CAB.photoIn) / 0.5));
    uni.uPush.value = cfgK > 0 ? (split < 1 ? 0.06 : 0.2 + 0.2 * clamp((T - CAB.cfgIn) / (CAB.out - CAB.cfgIn))) : ease(clamp((T - CAB.photoIn) / (CAB.photoEnd - CAB.photoIn)));
    uni.uDim.value = 1 - ease(clamp((T - CAB.out) / 0.2));
    uni.uSplit.value = cfgK > 0 ? 1 - (1 - split) * ease(cfgK) : 1;   // the photo makes room for the panel
    uni.uFit.value = cfgK > 0 && split < 1 ? ease(cfgK) : 0;
    uni.uWipe.value = clamp((now - wipeT0) / 1100);
    uni.uLight.value += (lightT - uni.uLight.value) * (1 - Math.exp(-sec * 5));
    for (const k in optV) optV[k] += (optT[k] - optV[k]) * (1 - Math.exp(-sec * 5));
    const inCfg = cfgK > 0 ? ease(cfgK) : 0;              // the photo after the video stays exactly the video's last frame
    uni.uScr.value = optV.screen * inCfg; uni.uCur.value = optV.curtains * inCfg;
    r3.render(sc3, cam3);
  }

  // detail shots: each is uncovered by a sweep of light over the previous one (later shots sit on top), slow Ken Burns push
  const W = layer.clientWidth || innerWidth, H = layer.clientHeight || innerHeight, narrow = W <= 900 && H > 500;   // sideways phones place labels like desktop
  SHOTS.forEach((s, i) => {
    const a = s.t - 0.5, next = SHOTS[i + 1];
    const w = wipe(T, a), gone = next ? wipe(T, next.t - 0.5) >= 1 : cfgW >= 1;
    const o = w > 0 && !gone ? 1 : 0;
    if (o && w < 1) sweep = w;
    reveal(s.shot, w);
    const u = clamp((T - a) / 1.5);
    const k = 1.1 - 0.08 * u;
    s.shot.style.opacity = o;
    s.shot.style.transform = `scale(${k})`;
    const pan = `${(panX(s, W, Math.max(W / IMG_ASPECT, H) * IMG_ASPECT, narrow) * 100).toFixed(2)}% 50%`;
    if (s.pan !== pan) s.shot.style.backgroundPosition = s.pan = pan;
    // callout follows the detail inside the cover-fitted, scaled image
    const co = clamp((T - s.t + 0.62) / 0.2) * clamp((s.t + 0.82 - T) / 0.2);
    s.call.style.opacity = co;
    if (co > 0) {
      const ih = Math.max(W / IMG_ASPECT, H), iw = ih * IMG_ASPECT, p = panX(s, W, iw, narrow);
      const at = (u, v) => [W / 2 + (u * iw - (iw - W) * p - W / 2) * k, H / 2 + (v - 0.5) * ih * k];
      const [px, py] = at(s.x, s.y), x = lim(px, 24, W - 24), y = lim(py, 96, H - 24);
      const cw = s.card.offsetWidth, ch = s.card.offsetHeight;
      let cx, cy, ex, ey;                                     // label corner and the end of the leader line, from the point
      if (narrow) {                                           // phone: the label hangs under the point
        cx = lim(x - cw / 2, 16, W - 16 - cw) - x; cy = lim(H * 0.66 - y, 72, H - 150 - ch - y);     // clear of the note and the button below
        ex = 0; ey = cy;
        if (y + cy + ch > H - 150) { cy = -72 - ch; ey = -72; }  // a point low on the screen: the label goes above it
      } else {
        const [tx, ty] = at(s.lx, s.ly);
        cx = lim(tx, 24, W - railRoom - cw) - x; cy = lim(ty - ch / 2, 110, H - 120 - ch) - y;
        ex = cx; ey = cy + ch / 2;
      }
      s.call.style.transform = `translate(${x}px, ${y}px)`;
      s.card.style.transform = `translate(${cx}px, ${cy}px)`;
      s.line.style.width = Math.max(0, Math.hypot(ex, ey) - 6) + 'px';
      s.line.style.transform = `rotate(${Math.atan2(ey, ex)}rad) translateX(6px)`;
    }
  });
  // the band of light rides on the edge of the reveal and hides it
  band.style.opacity = sweep > 0 ? Math.sin(sweep * Math.PI).toFixed(3) : 0;
  if (sweep > 0) band.style.transform = `translateX(${(sweep * W).toFixed(1)}px)`;
  return cover;
}
