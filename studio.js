// Dark photo studio for a black car: procedural softbox environment, graded backdrop, reflective floor with the
// baked shadow of the real geometry. Nothing here is downloaded except the 60 KB shadow map.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

/* ------------------------------------------------------------------ tone curve
   Identity up to 0.72, soft shoulder above: blacks stay black, and the door photo shown inside the 3D scene
   keeps exactly the colours of the video that takes over from it. */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
     color *= toneMappingExposure;
     float p = max( color.r, max( color.g, color.b ) );
     const float s = 0.72;
     if ( p < s ) return color;
     const float d = 1. - s;
     float np = 1. - d * d / ( p + d - s );
     color *= np / p;
     return mix( color, vec3( np ), 1. - 1. / ( 0.15 * ( p - np ) + 1. ) );
   }`);

// A satin floor loses the reflection with distance: in the mirror pass (camera below the floor) every car material
// fades out between 2 and 17 cm, so bright rims do not float on the floor as ghosts. Alpha carries the coverage.
THREE.ShaderChunk.opaque_fragment += `
#ifdef STANDARD
  if ( cameraPosition.y < 0. ) {
    float wy = cameraPosition.y - dot( viewMatrix[ 1 ].xyz, vViewPosition );
    float low = 1. - smoothstep( .02, .17, wy );
    #ifdef OPAQUE
      gl_FragColor *= low;
    #else
      gl_FragColor.a *= low;
    #endif
  }
#endif`;

const DITHER = 'float hash12(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }';
const DITHER_OUT = 'gl_FragColor.rgb += (hash12(gl_FragCoord.xy) - .5) / 170.;';   // breaks up banding in the dark gradients

/* ------------------------------------------------------------------ reflections: softboxes rendered to a PMREM */
export function studioEnvironment(renderer) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(40, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, toneMapped: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vP;
      void main(){
        // a dark room: black paint is black only when there is almost nothing around it to reflect
        float e = vP.y;
        float c = mix(.004, .022, smoothstep(-.22, .06, e));
        c = mix(c, .003, smoothstep(.06, .6, e));
        gl_FragColor = vec4(vec3(c) * vec3(.97, .99, 1.04), 1.);
      }`,
  })));
  // feathered softbox: no hard edges, so curved glass shows a gradient and not ripples
  const box = (w, h, pos, look, power, tint = [1, 1, 1], fx = .12, fy = .45) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uC: { value: new THREE.Vector3(...tint).multiplyScalar(power) }, uF: { value: new THREE.Vector2(fx, fy) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vUv; uniform vec3 uC; uniform vec2 uF;
        void main(){ vec2 d = min(vUv, 1. - vUv); float a = smoothstep(0., uF.x, d.x) * smoothstep(0., uF.y, d.y); gl_FragColor = vec4(uC * a, 1.); }`,
    }));
    m.position.set(...pos); m.lookAt(...look); s.add(m); return m;
  };
  const O = [0, 0.8, 0];
  // overhead bank: one clean sweep over bonnet, roof and shoulders
  box(11, 3.4, [0, 7.5, 0], O, 2.6, [1, .99, .97], .10, .22);
  // crisp long strips: the light line that draws the flank
  box(22, .42, [0, 4.6, 8.5], O, 20, [1, .985, .96], .10, .10);
  box(22, .42, [0, 4.6, -8.5], O, 20, [.96, .985, 1.04], .10, .10);
  // low graded fills that separate sills and bumpers from the floor
  box(16, 1.1, [0, 1.15, 11], O, .38, [.95, .98, 1.05], .2, .48);
  box(16, 1.1, [0, 1.15, -11], O, .38, [.95, .98, 1.05], .2, .48);
  // front and rear cards
  box(5.5, .9, [10.5, 4.4, 0], O, 7, [1, .975, .94], .14, .2);
  box(6, .6, [-10.5, 4.6, 0], O, 9, [.94, .97, 1.05], .14, .2);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0, 0.1, 100).texture;
  pm.dispose();
  return tex;
}

/* ------------------------------------------------------------------ backdrop */
export const HORIZON = 0.008, GLOW = 0.017;
// light on the paper roll along the horizon: brightest behind the car. Floor and backdrop share it, so there is no
// horizon line and no second dark band
const ROLL = `uniform vec3 uTo;
  float roll(vec2 d){ float az = acos(clamp(dot(normalize(d), normalize(uTo.xz + 1e-5)), -1., 1.)); return ${HORIZON.toFixed(4)} + ${GLOW.toFixed(4)} * exp(-az * az / .42); }`;
export function backdrop() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(70, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { uTo: { value: new THREE.Vector3(0, 0, -1) }, uGlow: { value: 1 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vP; uniform float uGlow; ${ROLL} ${DITHER}
      void main(){
        vec3 d = normalize(vP);
        float e = max(d.y, 0.);
        float up = .25 + .75 * exp(-pow(e / .24, 2.));
        gl_FragColor = vec4(vec3(roll(d.xz) * up * uGlow) * vec3(.97, .985, 1.03), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        ${DITHER_OUT}
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}

/* ------------------------------------------------------------------ floor: gradient pool + baked shadow + soft mirror */
export function studioFloor({ reflect, shadowTex }) {
  const extra = {
    tShadow: { value: shadowTex }, uSpin: { value: 0 }, uPod: { value: 0 }, uReflect: { value: reflect ? 1 : 0 },
    uTo: { value: new THREE.Vector3(0, 0, -1) }, uGlow: { value: 1 },
  };
  const frag = `
    uniform sampler2D tShadow; uniform float uSpin, uPod, uReflect, uGlow;
    ${reflect ? 'uniform sampler2D tDiffuse; varying vec4 vUv;' : ''}
    varying vec3 vW; ${ROLL} ${DITHER}
    void main(){
      vec2 p = vW.xz; float r = length(p);
      vec3 far = vec3(roll(p - cameraPosition.xz)) * vec3(.97, .985, 1.03);
      vec3 pool = vec3(.026, .0264, .0275) + vec3(.012, .010, .006) * uPod;
      vec3 col = mix(pool, far, smoothstep(.6, 11., r)) * uGlow;
      // baked occlusion of the car, turning with it
      float c = cos(uSpin), s = sin(uSpin);
      vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
      vec2 suv = vec2(q.x / 9. + .5, .5 - q.y / 5.);
      vec2 e = min(suv, 1. - suv);
      float k = smoothstep(0., .14, min(e.x, e.y));
      float sh = mix(1., texture2D(tShadow, clamp(suv, 0., 1.)).r, k);
      col *= mix(.02, 1., sh * sh);
      ${reflect ? `
      vec2 uv = vUv.xy / vUv.w;
      vec4 rf = vec4(0.);
      // distance from the car's footprint (car frame): the mirror blurs and dies away with it, like a satin floor
      float fd = length(max(abs(q) - vec2(2.35, .85), 0.));
      float bl = mix(.35, 2.2, smoothstep(0., 1.6, fd));
      float j = hash12(gl_FragCoord.xy) * 6.283;
      for (int i = 0; i < 14; i++) {
        float a = float(i) * 2.39996 + j, rad = sqrt(float(i) / 14.);
        vec2 o = vec2(cos(a), sin(a)) * rad * vec2(.0032, .0062) * bl;
        rf += min(texture2D(tDiffuse, uv + o), vec4(1.5, 1.5, 1.5, 1.));
      }
      rf /= 14.;
      vec3 V = normalize(cameraPosition - vW);
      float fres = mix(.10, .36, pow(1. - clamp(V.y, 0., 1.), 3.));
      float near = pow(1. - smoothstep(0., .85, fd), 2.);
      float kr = clamp(fres * 1.15 * near * uReflect, 0., 1.);
      col = col * (1. - kr * rf.a) + rf.rgb * kr;` : ''}
      gl_FragColor = vec4(col, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      ${DITHER_OUT}
    }`;
  const geo = new THREE.CircleGeometry(60, 96);
  let mesh;
  if (reflect) {
    const shader = {
      name: 'StudioFloor',
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, ...extra },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vUv = textureMatrix * vec4(position, 1.); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: frag,
    };
    mesh = new Reflector(geo, { textureWidth: 640, textureHeight: 400, clipBias: 0.002, multisample: 0, shader });
    // Reflector clones the uniforms: hand out the live ones
    mesh.userData.u = mesh.material.uniforms;
    mesh.userData.u.tShadow.value = shadowTex;
  } else {
    mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: extra,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: frag,
    }));
    mesh.userData.u = mesh.material.uniforms;
  }
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/* ------------------------------------------------------------------ cabin volume: follows the tumblehome of the body
   Cross-section in (z, y), z towards the open door (+). Used for the dark filler behind the glass and, with the
   straight far wall, for the projected door photo. */
export function cabinGeometry(x0, x1, farWall) {
  const side = [[0.865, 0.54], [0.90, 0.95], [0.845, 1.20], [0.80, 1.45], [0.755, 1.62], [0.69, 1.76]];
  const prof = [...side, ...(farWall ? [[-farWall, 1.76], [-farWall, 0.54]] : side.map(([z, y]) => [-z, y]).reverse())];
  const pos = [], n = prof.length;
  const tri = (...v) => v.forEach((p) => pos.push(...p));
  for (let i = farWall ? side.length - 1 : 0; i < n; i++) {        // the photo box is open on the door side
    const [az, ay] = prof[i], [bz, by] = prof[(i + 1) % n];
    tri([x0, ay, az], [x0, by, bz], [x1, by, bz], [x0, ay, az], [x1, by, bz], [x1, ay, az]);
  }
  for (const x of [x0, x1]) for (let i = 1; i < n - 1; i++) tri([x, prof[0][1], prof[0][0]], [x, prof[i][1], prof[i][0]], [x, prof[i + 1][1], prof[i + 1][0]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
