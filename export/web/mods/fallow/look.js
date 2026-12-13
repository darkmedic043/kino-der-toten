// Fallow Crossing's look (2026-12-12, user: "visuals in general are a bit weak in the map, add some proper lighting and
// whatnot"). Before: one flat grey-blue light everywhere (no sun, no shadows, interiors as bright as the street), a plain
// colour for a sky, a grey murk at dusk and a black night with the Core's green flooding the square. Now:
//   sky      a dome drawn per pixel: blue zenith to a pale horizon by day, a red sunset round the sun at dusk, stars and a
//            moon at night, drifting clouds lit from the sun's side
//   sun      the engine's key light casts real shadows (gorod-krovi/sun.js: one static map over the town, a small one round
//            the camera for zombies and players) and crosses the sky over Shelter's day: morning, a high noon, low and red
//            at dusk; at night the same light is the moon, dim and blue, still casting. It moves in steps of about a
//            degree, each a redraw of the static map (a few ms)
//   bake     the light volume (.tools/bake-map-light.mjs fallow: light.json + light.bin.gz in the map folder): rooms lose
//            the sky light, the street lamps light their pools from dusk on (mvPower follows the night)
//   lamps    a glowing bulb on every LAMP_ node, and four point lights riding the lamps nearest the camera for the
//            highlights (the map's eleven glTF lights are taken out at load: eleven lights in every lit shader)
//   grade    day, dusk and night grades over the lighting mod's own (kino.post), and the depth haze and fog in the sky's colours
// Outside Shelter (zombies, explore) it is a fixed late afternoon. kino.fallowLook: force = {u, d} holds a time of day
// (u: 0 morning .. 1 the sun on the horizon, d: 0 day .. 1 night), report, sun. ?noSun, ?noBake, ?noSky for A/B.
import * as THREE from 'three';
import { loadMapLight } from '../lighting/map-volume.js';
import { setupSun } from '../gorod-krovi/sun.js';
import { settings } from '../../settings.js';

const q = s => new RegExp(`[?&]${s}\\b`).test(location.search);
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const lin = (r, g, b) => new THREE.Color(r, g, b);   // linear rgb
const D2R = Math.PI / 180, HEADING = 35 * D2R;   // the sun's mid-day heading (from +z towards +x)
// sky colours (linear, before the grade): day, dusk, night
const ZEN = [lin(.16, .32, .64), lin(.13, .13, .28), lin(.004, .007, .018)];
const HOR = [lin(.56, .64, .74), lin(.92, .46, .26), lin(.02, .028, .05)];
const GLOW = [lin(.5, .42, .3), lin(1.2, .46, .16), lin(0, 0, 0)];
const CLOUD = [[lin(.95, .95, .97), lin(.5, .54, .62)], [lin(1.1, .62, .42), lin(.3, .22, .3)], [lin(.05, .06, .09), lin(.012, .015, .025)]];
// lights: key (sun / moon), ambient, hemisphere sky/ground, fill
const SUN_HI = lin(1, .93, .82), SUN_LOW = lin(1, .5, .24), MOON = lin(.55, .66, 1);
const AMB = [[0x9fb2cc, .6], [0x9a7f8c, .36], [0x34466e, .3]];
const HEMI = [[0xc4d4ea, 0x5c4c3c, .9], [0xd0a090, 0x3c3038, .5], [0x4a5d8e, 0x15130f, .34]];
const KEY_I = 1.7, MOON_I = .7, FILL_I = .22;
// grades over the lighting mod's (grade.js NEUTRAL keys); exposure multiplies the base's
const GRADE = [
  { exposure: 1.05, contrast: 1.12, saturation: 1.06, vibrance: .32, warmth: .015, vignette: .36, bloom: 1.15, haze: [.05, .062, .08], hazeDensity: .0001, hazeStart: 700 },
  { exposure: 1.04, contrast: 1.18, saturation: 1.12, vibrance: .36, warmth: .07, vignette: .4, bloom: 1.35, haze: [.1, .062, .05], hazeDensity: .00013, hazeStart: 600 },
  { exposure: 1.4, contrast: 1.18, saturation: .78, vibrance: .2, warmth: -.05, vignette: .46, bloom: 1.6, shadowTint: [.8, .9, 1.22], haze: [.012, .017, .03], hazeDensity: .00015, hazeStart: 500 },
];
const SHAFTS = { strength: .01, density: .0012, g: .35, far: 2800, dust: .35, lift: 5, sky: .25, indoor: 3, white: .45 };
const LAMP_RGB = 0xffc27a, POOL = 4;

export function setupFallowLook(api) {
  const { scene, world, session, host, camera, renderer } = api, K = window.kino ??= {};
  const report = {}, out = { report, force: null, sun: null, baked: null, owns: true, glow: .04, inDay: .2, nightK: 0, lampOn: 0, u: .7, d: 0, lamps: [], wx: { cover: 0, dim: 0, fog: 0, flash: 0 } };   // wx: weather.js (cloud cover 0..1, dim: how much of the sun the clouds take, fog: extra fog, flash: lightning)   // inDay: the rooms' extra bounce light by day (on top of skyFloor .72)   // glow: the shelter Core's green light (shelter.js), set by the darkness each frame
  K.fallowLook = out; K.mapLook = out;   // (shelter.js leaves the scene lights, sky and fog to a map look that owns them)
  const kids = scene.children;
  const ambient = kids.find(o => o.isAmbientLight), hemi = kids.find(o => o.isHemisphereLight);
  const [key, fill] = kids.filter(o => o.isDirectionalLight && !o.castShadow).sort((a, b) => b.intensity - a.intensity);

  // ---- the lamps: their glTF lights out, a bulb on each, a pool of accents --------------------------------------
  const lamps = [], drop = [];
  world.root?.updateMatrixWorld(true);
  world.root?.traverse(o => { if (!/^LAMP_/.test(o.name)) return; lamps.push({ p: o.getWorldPosition(new THREE.Vector3()), cool: /market|station/.test(o.name) });
    o.traverse(l => { if (l.isLight) drop.push(l); }); });
  for (const l of drop) l.parent?.remove(l);   // (at setup, before any program is built: the light count is in every key)
  report.lamps = lamps.length; report.droppedLights = drop.length;
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(9, 12, 8), bulbMat, Math.max(1, lamps.length));
  bulbs.name = 'fallow-bulbs'; bulbs.userData.noMerge = true; bulbs.userData.noVisCull = true; bulbs.frustumCulled = false;
  { const m = new THREE.Matrix4(), c = new THREE.Color();
    lamps.forEach((l, i) => { bulbs.setMatrixAt(i, m.makeTranslation(l.p.x, l.p.y - 8, l.p.z)); bulbs.setColorAt(i, c.set(l.cool ? 0xdce8ff : LAMP_RGB)); });
    bulbs.count = lamps.length; bulbs.instanceMatrix.needsUpdate = true; if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true; }
  scene.add(bulbs);
  const pool = [];
  for (let i = 0; i < POOL; i++) { const l = new THREE.PointLight(LAMP_RGB, 0, 900, 2); l.name = 'fallow-accent-' + i; l.position.set(0, -1e5, 0); scene.add(l); pool.push(l); }

  // ---- the sky -------------------------------------------------------------------------------------------------
  const U = { sunDir: { value: new THREE.Vector3(0, 1, 0) }, moonDir: { value: new THREE.Vector3(0, 1, 0) }, zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() },
    glow: { value: new THREE.Color() }, cLit: { value: new THREE.Color() }, cDark: { value: new THREE.Color() }, sunCol: { value: new THREE.Color() },
    sunI: { value: 1 }, moonI: { value: 0 }, stars: { value: 0 }, time: { value: 0 }, cover: { value: .5 }, deck: { value: 0 } };
  out.skyU = U;   // glass.js reflects this sky
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U,
    vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform vec3 sunDir, moonDir, zen, hor, glow, cLit, cDark, sunCol; uniform float sunI, moonI, stars, time, cover, deck; varying vec3 vDir;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, 3.7); a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float y = d.y;
  vec3 c = mix(hor, zen, pow(clamp(y, 0.0, 1.0), 0.5));
  c = mix(c, hor * 0.7, smoothstep(0.0, -0.15, y));   // below the horizon: the haze darkens
  float cs = max(dot(d, sunDir), 0.0), cm = max(dot(d, moonDir), 0.0);
  c += glow * (pow(cs, 5.0) * 0.5 + pow(cs, 48.0) * 0.6) * smoothstep(-0.3, 0.02, y);   // the sky round the sun
  // stars: one in a few hundred cells of a grid on the sphere, twinkling, gone near the horizon
  if (stars > 0.0) { vec3 g = d * 240.0, cell = floor(g); float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float s = step(0.9972, h) * smoothstep(0.3, 0.0, length(fract(g) - 0.5));
    c += vec3(0.8, 0.86, 1.0) * s * stars * (0.55 + 0.45 * sin(time * 2.3 + h * 80.0)) * smoothstep(0.03, 0.25, y) * 2.2; }
  // clouds: a layer seen from below, drifting; lit on the sun's side, the sun's colour through their edges
  if (y > -0.02) { vec2 p = d.xz / (max(y, 0.0) + 0.1) * 1.4 + vec2(time * 0.006, time * 0.0025);
    float n = fbm(p), k = smoothstep(cover, cover + 0.3, n) * smoothstep(-0.02, 0.16, y);
    float side = fbm(p + sunDir.xz * 0.35) - n;   // brighter where the cloud thins towards the sun
    vec3 cc = mix(cDark, cLit, clamp(0.55 - side * 2.5, 0.0, 1.0)) + glow * pow(cs, 6.0) * 0.5 * (1.0 - k * 0.5);
    c = mix(c, cc, k * 0.88); }
  // overcast: a soft low cloud deck over everything, broad shapes only (a hard threshold of the fbm streaks when stretched to the horizon)
  if (deck > 0.0) { vec2 q = d.xz / (max(y, 0.0) + 0.35) * 0.55 + vec2(time * 0.004, time * 0.0017);
    float m = fbm(q); vec3 dc = mix(cDark, cLit, clamp(0.25 + 0.6 * m, 0.0, 1.0));
    c = mix(c, mix(hor, dc, smoothstep(-0.04, 0.3, y)), deck * smoothstep(-0.08, 0.02, y)); }
  // the sun and the moon in front of the clouds' thin parts
  c += sunCol * sunI * (smoothstep(0.99955, 0.99972, cs) * 12.0 + pow(cs, 1400.0) * 2.0) * smoothstep(-0.02, 0.02, y);
  c += vec3(0.78, 0.85, 1.0) * moonI * (smoothstep(0.99968, 0.99978, cm) * 2.6 + pow(cm, 500.0) * 0.3 + pow(cm, 24.0) * 0.05) * smoothstep(-0.02, 0.02, y);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  }));
  sky.name = 'fallow-sky'; sky.frustumCulled = false; sky.renderOrder = -1000; sky.scale.setScalar(1000); sky.userData.noVisCull = true;
  if (!q('noSky')) scene.add(sky);
  report.sky = !q('noSky');

  // ---- the bake and the sun --------------------------------------------------------------------------------------
  const wantSun = !!renderer && !!key && !q('noSun');
  const dir = new THREE.Vector3(.4, .8, .3).normalize(), moonDir = new THREE.Vector3(), sunDir = new THREE.Vector3();
  let lampOn = 0;
  const ready = loadMapLight(api, { skyFloor: .72, indoor: [1, .95, .88], sunFloor: 1, strength: 1, powerOff: 0, knee: .15, sunShadow: wantSun }).catch(() => null).then(l => {
    out.baked = l; report.bake = !!l;
    if (l) l.power = () => lampOn;   // the lamps light their pools from dusk on
    if (wantSun) {
      let regions = (l?.meta?.regions ?? []).map(r => ({ ...r, cell: l.meta.cell }));
      if (!regions.length && world.root) { const b = new THREE.Box3().setFromObject(world.root); b.min.x = Math.max(b.min.x, -6000); b.min.z = Math.max(b.min.z, -6000); b.max.x = Math.min(b.max.x, 6000); b.max.z = Math.min(b.max.z, 6000);
        const s = b.getSize(new THREE.Vector3()); regions = [{ origin: b.min.toArray(), dims: [s.x, s.y, s.z], cell: 1 }]; }
      place(true);
      out.sun = setupSun(api, { key, dir, regions, sky, name: 'fallowSun', actors: !!l });
      if (out.sun) K.shafts?.add?.(key, SHAFTS);
      report.sun = out.sun?.report ?? false;
    }
  });

  // ---- the time of day ---------------------------------------------------------------------------------------------
  let u = .7, d = 0;
  function clock() {
    const f = out.force, S = K.shelter;
    if (f) { u = f.u ?? u; d = f.d ?? d; return; }
    if (S && S.dayFull > 0) { d = S.dark ?? 0; u = session.phase === 'fighting' ? 1 : Math.min(1, Math.max(0, 1 - S.dayLeft / S.dayFull)); }
    else { u = .7; d = 0; }   // not Shelter: a late afternoon
  }
  // the sun's path: about 23° up in the morning, 55° at its height, on the horizon as the day ends; the moon stays put
  const sunAt = (uu, v) => { const el = (-3 + 58 * Math.sin(Math.PI * (uu * .85 + .15))) * D2R, az = HEADING + (-35 + 70 * uu) * D2R;
    return v.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)); };
  moonDir.set(Math.cos(40 * D2R) * Math.sin(HEADING + 200 * D2R), Math.sin(40 * D2R), Math.cos(40 * D2R) * Math.cos(HEADING + 200 * D2R));
  let lastMove = -1e9, onMoon = false;
  const want = new THREE.Vector3();
  function place(now) {   // the key light's direction: the sun's, or the moon's once it is night; coarse steps (each a static redraw)
    clock(); sunAt(u, sunDir);
    const moon = d > .8; want.copy(moon ? moonDir : sunDir);
    const t = performance.now();
    if (now || moon !== onMoon || (want.dot(dir) < .99985 && t - lastMove > 1500)) {
      onMoon = moon; lastMove = t; if (out.sun) out.sun.setDir(want); else dir.copy(want);
    }
  }

  // ---- every frame ----------------------------------------------------------------------------------------------
  const tc = new THREE.Color(), tc2 = new THREE.Color();
  const mix3 = (arr, w, n, o) => o.copy(arr[0]).lerp(arr[1], w).lerp(arr[2], n);
  const hex3 = (arr, i, w, n, o) => o.setHex(arr[0][i]).lerp(tc2.setHex(arr[1][i]), w).lerp(tc2.setHex(arr[2][i]), n);
  const greyOut = (c, k) => { if (k > 0) { const l = c.r * .2126 + c.g * .7152 + c.b * .0722; c.r += (l - c.r) * k; c.g += (l - c.g) * k; c.b += (l - c.b) * k; } return c; };
  const num3 = (arr, i, w, n) => (arr[0][i] * (1 - w) + arr[1][i] * w) * (1 - n) + arr[2][i] * n;
  let base = null, gradeT = 0, lastG = '', poolT = 0;
  const fog0 = scene.fog?.density ?? 0;
  host.on('update', dt => {
    dt = Math.min(dt || .016, .1);
    place(false);
    sky.position.copy(camera.position);
    const se = sunDir.y, dayI = smooth((se + .03) / .25), warm = 1 - smooth((se - .05) / .45);
    const nightK = smooth((d - .5) / .35), moonK = smooth((d - .75) / .25), w = warm * (1 - nightK);
    out.glow = .04 + .38 * nightK;   // the Core's light floods the square green by day: keep it a night glow
    lampOn = smooth((d - .25) / .4);
    out.nightK = nightK; out.lampOn = lampOn; out.u = u; out.d = d;   // read by ambience.js and atmo.js
    if (out.baked) out.baked.uniforms.mvIndoor.value.set(1, .95, .88).multiplyScalar(.72 + out.inDay * (1 - nightK));   // daylight through the windows: the rooms (no lamps by day) were darker at noon than at night
    // the lights
    const wx = out.wx, dim = wx.dim, fl = wx.flash, grey = .6 * dim;
    if (key) { if (onMoon) { key.color.copy(MOON); key.intensity = MOON_I * moonK; } else { key.color.copy(SUN_HI).lerp(SUN_LOW, warm); key.intensity = KEY_I * dayI * (1 - nightK); }
      key.intensity *= 1 - .9 * dim; if (!out.sun) key.position.copy(dir); }   // under cloud the sun (and the moon) all but go
    if (fill) { fill.color.setHex(0x7d97bd); fill.intensity = FILL_I * (1 - nightK) * (1 + .8 * dim); }
    if (ambient) { hex3(AMB, 0, w, nightK, ambient.color); greyOut(ambient.color, grey); ambient.intensity = num3(AMB, 1, w, nightK) * (1 + .3 * dim * (1 - nightK)) + 1.4 * fl; }   // overcast: flat, grey, a little more sky light
    if (hemi) { hex3(HEMI, 0, w, nightK, hemi.color); hex3(HEMI, 1, w, nightK, hemi.groundColor); greyOut(hemi.color, grey); hemi.intensity = num3(HEMI, 2, w, nightK) * (1 + .35 * dim * (1 - nightK)) + 3 * fl; }
    // the sky
    U.sunDir.value.copy(sunDir); U.moonDir.value.copy(moonDir); U.time.value = session.time ?? performance.now() / 1000;
    mix3(ZEN, w, nightK, U.zen.value); mix3(HOR, w, nightK, U.hor.value);
    U.glow.value.copy(GLOW[0]).lerp(GLOW[1], warm).multiplyScalar((1 - nightK) * smooth((se + .2) / .25));
    U.cLit.value.copy(CLOUD[0][0]).lerp(CLOUD[1][0], w).lerp(CLOUD[2][0], nightK); U.cDark.value.copy(CLOUD[0][1]).lerp(CLOUD[1][1], w).lerp(CLOUD[2][1], nightK);
    U.sunCol.value.copy(SUN_HI).lerp(SUN_LOW, warm); U.sunI.value = (1 - nightK) * (1 - dim); U.moonI.value = moonK * (1 - dim); U.stars.value = moonK * (1 - wx.cover);
    if (dim > 0 || fl > 0) { const dk = 1 - .5 * dim; greyOut(U.zen.value, .8 * dim).multiplyScalar(dk); greyOut(U.hor.value, .7 * dim).multiplyScalar(1 - .3 * dim); U.glow.value.multiplyScalar(1 - dim);
      U.cLit.value.multiplyScalar(1 - .5 * dim); U.cDark.value.multiplyScalar(1 - .55 * dim);
      if (fl > 0) { U.zen.value.addScalar(.5 * fl); U.hor.value.addScalar(.6 * fl); U.cLit.value.addScalar(1.6 * fl); U.cDark.value.addScalar(1.1 * fl); } }
    U.cover.value = .5 - .3 * wx.cover; U.deck.value = .95 * Math.min(1, Math.max(0, (wx.cover - .45) / .5));   // heavy cover: the broken clouds fade into a smooth deck
    tc.copy(U.hor.value).multiplyScalar(.92);
    if (scene.background?.isColor) scene.background.copy(tc);
    if (scene.fog) { scene.fog.color.copy(tc); if ('density' in scene.fog) scene.fog.density = fog0 * (1 + .5 * nightK) * (1 + wx.fog); }
    // the lamps: bulbs and the accents on the nearest ones
    bulbMat.color.setScalar(lampOn * 6 + .15 * (1 - lampOn));
    if ((poolT -= dt) <= 0) { poolT = .25; const p = camera.position;
      const near = lamps.map(l => ({ l, d: l.p.distanceToSquared(p) })).sort((a, b) => a.d - b.d);
      pool.forEach((pl, i) => { const n = near[i]; pl.userData.l = n?.l ?? null; if (n) { pl.position.copy(n.l.p); pl.position.y -= 15; pl.color.setHex(n.l.cool ? 0xdce8ff : LAMP_RGB); } else pl.position.set(0, -1e5, 0); }); }
    const acc = 39.37 * 39.37 * 60 * lampOn * (out.baked ? .35 : 1);
    for (const pl of pool) pl.intensity = pl.userData.l ? acc : 0;
    // the grade, a few times a second while the light changes
    if ((gradeT -= dt) <= 0 && K.post?.set) { gradeT = .25;
      base ??= structuredClone(K.post.get?.() ?? {});
      const g = {}, film = (settings.filmLook ?? 2) > 0;
      for (const k of Object.keys(GRADE[0])) { const a = GRADE[0][k], b = GRADE[1][k] ?? a, c = GRADE[2][k] ?? b;
        g[k] = Array.isArray(a) ? a.map((x, i) => (x * (1 - w) + b[i] * w) * (1 - nightK) + c[i] * nightK) : (a * (1 - w) + b * w) * (1 - nightK) + c * nightK; }
      if (GRADE[2].shadowTint) { const s0 = base.shadowTint ?? [1, 1, 1]; g.shadowTint = s0.map((x, i) => x + (GRADE[2].shadowTint[i] - x) * nightK); }
      g.exposure *= (base.exposure ?? 1) * (1 + .08 * wx.dim); g.saturation *= 1 - .3 * wx.dim; g.vibrance *= 1 - .5 * wx.dim; g.contrast *= 1 - .07 * wx.dim; g.warmth -= .03 * wx.dim;
      g.hazeDensity *= 1 + wx.fog; g.hazeStart /= 1 + .5 * wx.fog; g.haze = g.haze.map((x, i) => x + (U.hor.value.toArray()[i] * .25 - x) * Math.min(1, wx.fog * .4));   // the weather
      const set = film ? g : { exposure: g.exposure, haze: g.haze, hazeDensity: g.hazeDensity, hazeStart: g.hazeStart };
      const sig = JSON.stringify(set); if (sig !== lastG) { lastG = sig; K.post.set(set); } }
  });
  out.ready = ready;
  out.lamps = lamps;
  out.state = () => ({ u, d, onMoon, sunEl: Math.asin(sunDir.y) / D2R, key: key ? +key.intensity.toFixed(3) : null, lampOn, stats: out.sun?.stats ?? null });
  return out;
}
