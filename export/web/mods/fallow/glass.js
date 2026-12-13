// Fallow Crossing's glass (2026-12-13, user: "consider adding something like glass textures, that look realistic and see
// through"). Before, every pane (room windows, the shop fronts, the pumps' dial windows) was an opaque grey-blue box, so
// the pumps' digits behind it never showed. Now the map's `fallow_glass` material is patched at the mod's setup, before
// the engine batches the map (instance-cull.js clones the source material and chains this onBeforeCompile):
//   see-through   blended with premultiplied alpha: a nearly clear pane head on, a mirror at a grazing angle (Schlick
//                 fresnel), so the room or the dials behind read through it
//   reflection    the sky dome's own colours (look.js uniforms: zenith, horizon, clouds, sun) along the reflected ray,
//                 a darker band low down for the facades across the street, the ground below the horizon, a sun glint
//   grime         a faint film of dirt in world space, so panes are not perfectly clean
//   rain          beads and running drops when weather.js says it is wet (uniform wet), and the flash of lightning
// The sash windows' room pictures (`fallow_winat`, opaque) get the same reflection over the picture, a stronger one.
// The panes cast no shadow (the sun into the rooms). Debug: kino.fallowGlass = { mats, U }; ?noGlass leaves it all out.
import * as THREE from 'three';

const GLSL_SKY = `
uniform vec3 gZen, gHor, gSun, gSunCol, gCLit, gCDark; uniform float gSunI, gCover, gWet, gTime, gFlash;
uniform sampler2D gRoof; uniform vec2 gRoofMin, gRoofSize;
varying vec3 vGW;
float gH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gH(i), gH(i + vec2(1.0, 0.0)), f.x), mix(gH(i + vec2(0.0, 1.0)), gH(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 gSky(vec3 r){
  float y = r.y, cl = clamp(0.85 - gCover, 0.0, 1.0) * 0.9;
  vec3 s = mix(gHor, gZen, sqrt(clamp(y, 0.0, 1.0)));
  s = mix(s, mix(gCDark, gCLit, 0.4), cl * smoothstep(0.02, 0.3, y));
  s = mix(s, gHor * 0.22, smoothstep(0.32, 0.0, y) * 0.72);
  s = mix(s, gHor * 0.12, smoothstep(0.0, -0.08, y));
  s += gSunCol * gSunI * pow(max(dot(r, gSun), 0.0), 700.0) * 9.0;
  return s + vec3(0.55, 0.6, 0.75) * gFlash; }
// rain on the pane: still beads and drops running down, in the pane's plane (u along it, y up); 0..1 cover, and a tilt
float gRain(vec3 p, vec3 nw, float fade, out vec2 tilt){
  tilt = vec2(0.0); if (gWet < 0.01 || fade <= 0.0) return 0.0;
  vec2 q = vec2(abs(nw.x) > abs(nw.z) ? p.z : p.x, p.y);
  vec2 c = q * 1.3, ci = floor(c), cf = fract(c) - 0.5; float h = gH(ci), h2 = gH(ci + 7.1);
  vec2 o = vec2(h - 0.5, h2 - 0.5) * 0.5; float r = 0.1 + 0.16 * h2;
  float bead = step(h, gWet * 0.55) * smoothstep(r, r * 0.55, length(cf - o));
  tilt += (cf - o) * bead * 2.0;
  float col = floor(q.x * 0.45), fx = fract(q.x * 0.45) - 0.5, sp = 0.08 + 0.1 * gH(vec2(col, 3.3));
  float yy = q.y * 0.07 + gTime * sp + gH(vec2(col, 9.1)), fy = fract(yy) - 0.5;
  float wob = fx + 0.06 * sin(q.y * 0.6 + col);
  float head = smoothstep(0.16, 0.08, length(vec2(wob * 1.4, fy * 3.0)));
  float trail = smoothstep(0.035, 0.0, abs(wob)) * smoothstep(-0.02, 0.0, -fy) * smoothstep(-0.45, -0.05, fy) * 0.55;
  float run = step(gH(vec2(col, 1.7)), gWet * 0.8) * max(head, trail);
  tilt += vec2(wob, fy) * head * 3.0;
  return clamp(bead + run, 0.0, 1.0) * fade; }
`;

export function setupFallowGlass(api, look) {
  const { world } = api, K = (globalThis.kino ??= {});
  const out = { mats: [], U: null };
  if (new URLSearchParams(location.search).has('noGlass')) return out;
  const S = look?.skyU;
  const U = out.U = { gZen: S?.zen ?? { value: new THREE.Color(.16, .32, .64) }, gHor: S?.hor ?? { value: new THREE.Color(.56, .64, .74) },
    gSun: S?.sunDir ?? { value: new THREE.Vector3(0, 1, 0) }, gSunCol: S?.sunCol ?? { value: new THREE.Color(1, .9, .8) }, gSunI: S?.sunI ?? { value: 1 },
    gCLit: S?.cLit ?? { value: new THREE.Color(.9, .9, .9) }, gCDark: S?.cDark ?? { value: new THREE.Color(.5, .5, .5) }, gCover: S?.cover ?? { value: .5 },
    gWet: { value: 0 }, gTime: { value: 0 }, gFlash: { value: 0 }, gRoof: { value: null }, gRoofMin: { value: new THREE.Vector2() }, gRoofSize: { value: new THREE.Vector2(1, 1) } };   // shared objects: look.js and weather.js drive them
  const patch = (m, clear) => {
    if (m.userData.fallowGlass) return; m.userData.fallowGlass = true;
    if (clear) { m.transparent = true; m.depthWrite = false; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
      m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; m.roughness = .08; m.metalness = 0; m.color.multiplyScalar(.6); }
    else { m.roughness = Math.min(m.roughness, .2); }
    const prev = m.onBeforeCompile, ownKey = Object.hasOwn(m, 'customProgramCacheKey') ? m.customProgramCacheKey.bind(m) : null, prevSrc = String(prev ?? '');
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r); Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW;')
        .replace('#include <project_vertex>', `#include <project_vertex>
  { vec4 gw = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    gw = batchingMatrix * gw;
  #endif
  #ifdef USE_INSTANCING
    gw = instanceMatrix * gw;
  #endif
    vGW = (modelMatrix * gw).xyz; }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + GLSL_SKY)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
  { vec3 Vv = normalize(vViewPosition), Nv = normalize(normal); if (dot(Nv, Vv) < 0.0) Nv = -Nv;
    vec3 nw = inverseTransformDirection(Nv, viewMatrix); float dist = length(vViewPosition);
    float gTop = texture2D(gRoof, (vGW.xz + normalize(nw.xz + 1e-4) * 30.0 - gRoofMin) / gRoofSize).r;   // the roof map just outside the pane: under a canopy or awning it stays dry
    vec2 tilt; float rain = gRain(vGW, nw, smoothstep(700.0, 150.0, dist) * smoothstep(-8.0, 8.0, vGW.y - gTop), tilt);
    vec3 tw = abs(nw.x) > abs(nw.z) ? vec3(0.0, tilt.y, tilt.x) : vec3(tilt.x, tilt.y, 0.0), Nr = normalize(Nv + (viewMatrix * vec4(tw * 0.5, 0.0)).xyz);
    float ndv = clamp(dot(Nr, Vv), 0.0, 1.0);
    vec3 R = inverseTransformDirection(reflect(-Vv, Nr), viewMatrix), sky = gSky(R);
    float grime = smoothstep(0.5, 0.95, gN(vec2(vGW.x + vGW.z, vGW.y * 1.6) * 0.06) * 0.6 + gN(vec2(vGW.x - vGW.z, vGW.y) * 0.31) * 0.4);
  ${clear ? `float F = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
    float a = clamp(0.07 + F * 0.9 + grime * 0.22 + rain * 0.35, 0.0, 1.0);
    gl_FragColor = vec4(outgoingLight * (0.1 + grime * 0.6 + rain * 0.2) + sky * (F + rain * 0.25) * (1.0 - grime * 0.4), a);` :
    `float F = 0.07 + 0.93 * pow(1.0 - ndv, 4.0);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, sky, clamp(F * (1.0 - grime * 0.5) + rain * 0.3, 0.0, 0.9));`}
  }`);
      if (clear) sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', '#include <fog_fragment>\n#ifdef USE_FOG\n  gl_FragColor.a = mix(gl_FragColor.a, 1.0, fogFactor);\n#endif');   // fogged glass hides what is behind it as the fog would
    };
    m.customProgramCacheKey = () => (ownKey ? ownKey() : prevSrc) + (clear ? '|fglass' : '|fglass-pic');
    m.needsUpdate = true; out.mats.push(m);
  };
  world.root?.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      const n = m?.name ?? '';
      if (/(^|_)glass$/.test(n) && !/lamp/.test(n)) { patch(m, true); o.castShadow = false; o.renderOrder = Math.max(o.renderOrder, 1); }
      else if (/(^|_)winat$/.test(n)) patch(m, false);
    }
  });
  K.fallowGlass = out;
  return out;
}
