// Fallow Crossing's weather (2026-12-13, user: "you should add weathers"). Five kinds, blended into each other over
// about half a minute:
//   clear     a few clouds, the sun as before
//   cloudy    the sky closes over, the sun goes flat and grey, a little haze
//   fog       low cloud: thick grey fog down the streets
//   rain      overcast, rain, the streets wet (screen-space reflections in puddles), drops on the glass
//   storm     heavier rain at a slant, strong gusts (the litter and the wind sound follow), lightning and thunder
// Which kind: in Shelter one per day and per night, from the day number (so every player in a co-op room sees the same;
// day 1 is never wet); otherwise one per six minutes of the wall clock (also the same for everyone in a room).
// Drawn by look.js (out.wx: cloud cover, how much of the sun the clouds take, extra fog, the flash, all on the existing
// lights: no light is added or removed) and glass.js (wet panes, the flash in their reflection). Here:
//   rain      streaks wrapping through a box round the camera, fixed in the world, each a quad a pixel or two wide drawn
//             between its head and tail on screen; only above the highest surface at its spot (the roof map: the
//             collision world drawn once from above, as der-eisendrache/weather.js does for snow), so not indoors
//   splashes  short rings where drops land on that top surface round the camera
//   sound     rain hiss (dull and quiet under a roof: ambience.js's sky openness) and thunder after each flash, nearer
//             flashes louder and sooner, all made in WebAudio into the game's master gain
// Debug: kino.fallowWeather = { state(), set(kind|null), kinds, flash() }; ?weather=<kind> holds one; ?noWeather off.
import * as THREE from 'three';
import { settings } from '../../settings.js';

const KINDS = {   // cover, dim (sun taken), fog (extra), rain, gust floor, lightning
  clear: { cover: .05, dim: 0, fog: 0, rain: 0, gust: 0, bolt: 0 },
  cloudy: { cover: .8, dim: .6, fog: .5, rain: 0, gust: .2, bolt: 0 },
  fog: { cover: .9, dim: .7, fog: 4, rain: 0, gust: 0, bolt: 0 },
  rain: { cover: 1, dim: .82, fog: 1.2, rain: .55, gust: .25, bolt: 0 },
  storm: { cover: 1, dim: .92, fog: 1.4, rain: 1, gust: .6, bolt: 1 },
};
const WEIGHTS = [['clear', .3], ['cloudy', .25], ['fog', .13], ['rain', .19], ['storm', .13]];
const RAIN = { count: 8000, box: new THREE.Vector3(480, 420, 480), fall: 900, len: 55, splashes: 900 };
const LEVEL = { rain: .16, roof: .1, thunder: .55 };
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const R = (a, b) => a + Math.random() * (b - a);
const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const pick = h => { let a = 0; for (const [k, w] of WEIGHTS) if (h < (a += w)) return k; return 'clear'; };

export function setupFallowWeather(api, look, { glass, wind, amb } = {}) {
  const { scene, camera, world, renderer, host, audio } = api, K = (globalThis.kino ??= {});
  const qs = new URLSearchParams(location.search), low = (settings.graphics ?? 2) < 1;
  const out = { kind: 'clear', forced: qs.get('weather') in KINDS ? qs.get('weather') : null, cur: { ...KINDS.clear }, wet: 0, flash: 0, kinds: Object.keys(KINDS) };
  if (qs.has('noWeather')) { out.state = () => ({ off: true }); K.fallowWeather = out; return out; }

  // ---- roof map: the highest surface at every spot (collision geometry drawn once from above) -----------------------
  const b = world.bounds, size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), RES = 1024;
  const roof = new THREE.WebGLRenderTarget(RES, RES, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, generateMipmaps: false });
  {
    const cam = new THREE.OrthographicCamera(-size.x / 2, size.x / 2, size.z / 2, -size.z / 2, 1, size.y + 400);
    cam.position.set(c.x, b.max.y + 200, c.z); cam.up.set(0, 0, 1); cam.lookAt(c.x, b.min.y, c.z); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
    const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying float vY; void main(){ gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }' });
    const mesh = new THREE.Mesh(world.collision.geometry, mat); mesh.frustumCulled = false; const tmp = new THREE.Scene(); tmp.add(mesh);
    const prevT = renderer.getRenderTarget(), prevC = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha(), prevTone = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping; renderer.setRenderTarget(roof); renderer.setClearColor(new THREE.Color(b.min.y - 2000, 0, 0), 1); renderer.clear(); renderer.render(tmp, cam);
    renderer.setRenderTarget(prevT); renderer.setClearColor(prevC, prevA); renderer.toneMapping = prevTone; mat.dispose();
  }
  const roofU = { roof: { value: roof.texture }, roofMin: { value: new THREE.Vector2(b.max.x, b.min.z) }, roofSize: { value: new THREE.Vector2(-size.x, size.z) } };   // the top-down camera mirrors x
  if (glass?.U?.gRoof) { glass.U.gRoof.value = roof.texture; glass.U.gRoofMin.value.copy(roofU.roofMin.value); glass.U.gRoofSize.value.copy(roofU.roofSize.value); }   // panes under a roof stay dry
  const common = { time: { value: 0 }, cam: { value: new THREE.Vector3() }, px: { value: 1 }, res: { value: new THREE.Vector2(1280, 720) }, col: { value: new THREE.Color() },
    fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, ...roofU };

  // ---- rain streaks ------------------------------------------------------------------------------------------------
  const N = low ? 2500 : RAIN.count, pos = new Float32Array(N * 12), corner = new Float32Array(N * 8), seed = new Float32Array(N * 8), idx = new Uint32Array(N * 6);
  for (let i = 0; i < N; i++) {
    const p = [Math.random(), Math.random(), Math.random()], s = [Math.random(), Math.random()];
    for (let k = 0; k < 4; k++) { pos.set(p, i * 12 + k * 3); corner.set([k & 1 ? 1 : -1, k >> 1], i * 8 + k * 2); seed.set(s, i * 8 + k * 2); }
    idx.set([0, 1, 2, 2, 1, 3].map(j => i * 4 + j), i * 6);
  }
  const rGeo = new THREE.BufferGeometry(); rGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); rGeo.setAttribute('corner', new THREE.BufferAttribute(corner, 2)); rGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 2)); rGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  const rainU = { ...common, box: { value: RAIN.box }, vel: { value: new THREE.Vector3(0, -RAIN.fall, 0) }, len: { value: RAIN.len }, amount: { value: 0 } };
  const rainMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, uniforms: rainU,   // a quad's winding flips with the streak's screen direction
    vertexShader: `attribute vec2 corner, seed; uniform float time, px, len; uniform vec3 cam, box, vel; uniform vec2 res, roofMin, roofSize; uniform sampler2D roof;
      varying float vA, vX, vE, vFog;
      void main(){
        vec3 v = vel * (0.85 + 0.3 * seed.x);
        vec3 w = cam + mod(position * box * 2.0 + v * time - cam, box * 2.0) - box;     // the drop's head, fixed in the world
        float top = texture2D(roof, (w.xz - roofMin) / roofSize).r;
        vec3 tail = w - normalize(v) * len * (0.6 + 0.8 * seed.y);
        vec4 a = projectionMatrix * modelViewMatrix * vec4(w, 1.0), t = projectionMatrix * modelViewMatrix * vec4(tail, 1.0);
        float d = length((modelViewMatrix * vec4(w, 1.0)).xyz);
        vA = step(top, w.y) * smoothstep(20.0, 70.0, d) * smoothstep(box.x * 1.05, box.x * 0.55, d) * (0.45 + 0.55 * seed.y);
        if (a.w < 2.0 || t.w < 2.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
        vec2 sa = a.xy / a.w * res, st = t.xy / t.w * res, dir = st - sa; if (dot(dir, dir) < 0.01) dir = vec2(0.0, 1.0);
        vec2 n = normalize(vec2(-dir.y, dir.x));
        float wpx = clamp(260.0 / d, 0.6, 1.7) * px;                                      // half the width: a pixel or two wide
        vec4 p = corner.y > 0.5 ? t : a; p.xy += n * corner.x * wpx / res * p.w;
        vX = corner.x; vE = corner.y; vFog = d; gl_Position = p; }`,
    fragmentShader: `uniform vec3 col, fogColor; uniform float fogDensity, amount; varying float vA, vX, vE, vFog;
      void main(){ float f = 1.0 - exp(-fogDensity * fogDensity * vFog * vFog);
        float a = vA * (1.0 - abs(vX)) * (0.35 + 0.65 * (1.0 - vE)) * 0.7 * (1.0 - 0.8 * f);
        if (a < 0.003) discard;
        gl_FragColor = vec4(mix(col, fogColor, f), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const rain = new THREE.Mesh(rGeo, rainMat); rain.name = 'fallow_rain'; rain.frustumCulled = false; rain.renderOrder = 900; rain.userData.noVisCull = rain.userData.noMerge = rain.userData.noCull = true; scene.add(rain);

  // ---- splashes ----------------------------------------------------------------------------------------------------
  const NS = low ? 300 : RAIN.splashes, sPos = new Float32Array(NS * 3);
  for (let i = 0; i < NS * 3; i++) sPos[i] = Math.random();
  const sGeo = new THREE.BufferGeometry(); sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  const splashU = { ...common, reach: { value: 520 }, amount: { value: 0 } };
  const splashMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: splashU,
    vertexShader: `uniform float time, px, reach, amount; uniform vec3 cam; uniform vec2 roofMin, roofSize; uniform sampler2D roof; varying float vA, vAge, vFog;
      float h(float n){ return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
      void main(){
        float per = 0.45 + 0.3 * position.z, ph = time / per + position.x * 7.0, cyc = floor(ph); vAge = fract(ph);
        vec2 q = vec2(h(cyc + position.y * 91.0), h(cyc * 1.7 + position.x * 53.0)) * 2.0 - 1.0;
        vec3 w = vec3(cam.x + q.x * reach, 0.0, cam.z + q.y * reach);
        w.y = texture2D(roof, (w.xz - roofMin) / roofSize).r + 0.6;
        vec4 mv = modelViewMatrix * vec4(w, 1.0); float d = max(20.0, -mv.z);
        vA = step(position.y, amount) * smoothstep(reach, reach * 0.5, length(q) * reach) * step(abs(w.y - cam.y), 900.0);
        gl_PointSize = (6.0 + 16.0 * vAge) * 260.0 * px / d; gl_PointSize = min(gl_PointSize, 40.0 * px);
        vFog = d; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 col, fogColor; uniform float fogDensity; varying float vA, vAge, vFog;
      void main(){ vec2 p = (gl_PointCoord - 0.5) * vec2(1.0, 3.2); float r = length(p) * 2.0; if (r > 1.0 || vA <= 0.0) discard;
        float ring = smoothstep(0.25, 0.0, abs(r - mix(0.2, 0.95, vAge))) * (1.0 - vAge);
        float f = 1.0 - exp(-fogDensity * fogDensity * vFog * vFog);
        gl_FragColor = vec4(mix(col, fogColor, f), ring * vA * 0.5 * (1.0 - f));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const splash = new THREE.Points(sGeo, splashMat); splash.name = 'fallow_splash'; splash.frustumCulled = false; splash.renderOrder = 899; splash.userData.noVisCull = splash.userData.noMerge = splash.userData.noCull = true; scene.add(splash);

  // ---- which weather -------------------------------------------------------------------------------------------------
  const target = () => {
    if (out.forced) return out.forced;
    const S = K.shelter;
    if (S && !S.done && S.day) { const night = S.phase === 'night';
      if (S.day === 1 && !night) return hash(1.3) < .5 ? 'clear' : 'cloudy';
      const k = pick(hash(S.day * 3.71 + (night ? 101 : 0)));
      return night && hash(S.day * 9.1) < .55 ? pick(hash(S.day * 3.71)) : k; }   // a night mostly keeps the day's weather
    return pick(hash(Math.floor(Date.now() / 360000)));
  };

  // ---- sound ---------------------------------------------------------------------------------------------------------
  let ctx = null, A = null;
  const buildAudio = () => {
    ctx = audio.ctx; const sr = ctx.sampleRate, n = sr * 4, buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0); let br = 0;
    const bb = ctx.createBuffer(1, n * 2, sr), dd = bb.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    for (let i = 0; i < n * 2; i++) { br = (br + .02 * (Math.random() * 2 - 1)) / 1.02; dd[i] = br * 3.5; }
    const g = (v, to) => { const x = ctx.createGain(); x.gain.value = v; x.connect(to); return x; };
    const outG = g(1, audio.master);
    const hiss = ctx.createBufferSource(); hiss.buffer = buf; hiss.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6000;
    const rainG = g(0, outG); hiss.connect(hp); hp.connect(lp); lp.connect(rainG); hiss.start();
    const drum = ctx.createBufferSource(); drum.buffer = bb; drum.loop = true; const dl = ctx.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 700;
    const roofG = g(0, outG); drum.connect(dl); dl.connect(roofG); drum.start();
    A = { outG, rainG, roofG, lp, white: buf, brown: bb };
  };
  const thunder = (dist) => {   // dist 0 (overhead) .. 1 (far off): a crack when near, then a long rolling rumble
    if (!A || ctx.state !== 'running') return;
    const t = ctx.currentTime, vol = LEVEL.thunder * (1.15 - .75 * dist), dur = R(4, 7);
    const s = ctx.createBufferSource(); s.buffer = A.brown; s.playbackRate.value = R(.55, .8);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(dist < .4 ? 900 : 300, t); f.frequency.exponentialRampToValueAtTime(110, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + (dist < .4 ? .03 : .5));
    for (let k = 1; k < 4; k++) g.gain.linearRampToValueAtTime(vol * R(.35, .9) * (1 - k / 5), t + dur * k / 4);
    g.gain.linearRampToValueAtTime(0, t + dur); s.connect(f); f.connect(g); g.connect(A.outG); s.start(t, R(0, 4)); s.stop(t + dur + .1);
    if (dist < .4) { const c = ctx.createBufferSource(); c.buffer = A.white; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
      const cg = ctx.createGain(); cg.gain.setValueAtTime(vol * .5, t); cg.gain.exponentialRampToValueAtTime(.001, t + .35); c.connect(hp); hp.connect(cg); cg.connect(A.outG); c.start(t, R(0, 3)); c.stop(t + .4); }
  };

  // ---- per frame -----------------------------------------------------------------------------------------------------
  let checkT = 0, boltT = R(6, 14), fl = null, sndT = 0, floor = null; const sz = new THREE.Vector2();
  const flash = () => { const dist = Math.random(); fl = { t: 0, len: R(.35, .7), k: (1.2 - .7 * dist) * R(.7, 1), pulses: 1 + (Math.random() * 3 | 0), dist };
    setTimeout(() => thunder(dist), (.25 + dist * 4) * 1000); };
  out.flash = flash;
  host.on('update', dt => {
    dt = Math.min(dt || .016, .1);
    if ((checkT -= dt) <= 0) { checkT = 1; const k = target(); if (k !== out.kind) out.kind = k; }
    const T = KINDS[out.kind], cur = out.cur, ease = 1 - Math.exp(-dt / 9);
    for (const k of Object.keys(cur)) cur[k] += (T[k] - cur[k]) * (k === 'bolt' ? 1 : ease);
    out.wet += ((cur.rain > .1 ? 1 : 0) - out.wet) * (1 - Math.exp(-dt / (cur.rain > .1 ? 25 : 90)));   // streets wet within a minute, dry in a few
    // lightning: a few quick pulses, then the thunder after the light
    if (T.bolt && cur.rain > .6 && (boltT -= dt) <= 0) { boltT = R(7, 22); flash(); }
    let f = 0; if (fl) { fl.t += dt; const x = fl.t / fl.len; if (x >= 1) fl = null; else f = fl.k * Math.max(0, Math.sin(x * Math.PI * (fl.pulses * 2 - 1))) * (1 - x * .6); }
    out.flashK = f;
    const wx = look.wx; if (wx) { wx.cover = cur.cover; wx.dim = cur.dim; wx.fog = cur.fog; wx.flash = f; }
    if (wind && cur.gust > .01) wind.to = Math.max(wind.to, cur.gust);   // a floor under ambience.js's gusts
    if (glass?.U) { glass.U.gWet.value = Math.max(out.wet * .9, cur.rain); glass.U.gTime.value += dt; glass.U.gFlash.value = f; }
    // rain and splashes
    const amt = cur.rain, open = amb?.open?.() ?? 1;
    rGeo.setDrawRange(0, Math.ceil(N * Math.min(1, amt)) * 6); rain.visible = amt > .01;
    splashU.amount.value = amt; splash.visible = amt > .01;
    const px = renderer.getPixelRatio() * (renderer.getSize(sz).y / 900);
    common.time.value += dt; common.cam.value.copy(camera.position); common.px.value = px; common.res.value.set(sz.x * renderer.getPixelRatio() / 2, sz.y * renderer.getPixelRatio() / 2);
    const s = look.skyU; if (s) common.col.value.copy(s.hor.value).multiplyScalar(1.3).addScalar(.12 + f * .8);
    if (scene.fog) { common.fogColor.value.copy(scene.fog.color); common.fogDensity.value = scene.fog.density ?? 0; }
    const gust = wind?.gust ?? .3, dir = wind?.dir;
    rainU.vel.value.set((dir?.x ?? 1) * (60 + 520 * gust * amt), -RAIN.fall * (.9 + .2 * amt), (dir?.z ?? 0) * (60 + 520 * gust * amt));
    // wet streets: a floor reflection rule (post-fx.js), only while wet, weaker indoors (it can't tell a room's floor)
    const pf = K.postFx; if (!floor && pf?.addFloor) floor = pf.addFloor({ min: [b.min.x, -12, b.min.z], max: [b.max.x, 14, b.max.z], strength: 0, ripple: .03, scale: .06, f0: .05, puddle: .0035, reach: 0 });
    if (floor) { const k = smooth((out.wet - .05) / .6); floor.strength = .55 * k * (.35 + .65 * open); floor.reach = k > .01 ? 1e6 : 0; floor.ripple = .015 + .035 * amt; }
    // sound
    if (!audio?.ctx || !audio.master || qs.has('noAmbience')) return;
    if (!A) buildAudio(); if (ctx.state !== 'running' || (sndT -= dt) > 0) return; sndT = .1;
    const t = ctx.currentTime;
    A.rainG.gain.setTargetAtTime(LEVEL.rain * amt * (.15 + .85 * open), t, .3); A.lp.frequency.setTargetAtTime(1200 + 5000 * open, t, .3);
    A.roofG.gain.setTargetAtTime(LEVEL.roof * amt * (1 - open), t, .3);
  });
  out.state = () => ({ kind: out.kind, forced: out.forced, cur: Object.fromEntries(Object.entries(out.cur).map(([k, v]) => [k, +v.toFixed(3)])), wet: +out.wet.toFixed(3), flash: +(out.flashK ?? 0).toFixed(3),
    drops: rGeo.drawRange.count / 6, audio: !!A && ctx?.state, floor: floor ? +floor.strength.toFixed(3) : null });
  out.set = k => { out.forced = k in KINDS ? k : null; checkT = 0; return out.forced; };
  out.snap = () => { Object.assign(out.cur, KINDS[target()]); out.kind = target(); out.wet = out.cur.rain > .1 ? 1 : 0; };   // test: jump straight to the target
  out.roofAt = (x, z) => { const buf = new Uint16Array(4); renderer.readRenderTargetPixels(roof, Math.floor((b.max.x - x) / size.x * RES), Math.floor((z - b.min.z) / size.z * RES), 1, 1, buf); return THREE.DataUtils.fromHalfFloat(buf[0]); };
  host.on('warm', () => { rain.visible = splash.visible = true; rGeo.setDrawRange(0, 600); splashU.amount.value = 1; });   // compiled behind the loading screen, whatever the weather
  if (out.forced) out.snap();
  K.fallowWeather = out;
  return out;
}
