// Fallow Crossing's small life (2026-12-12): burn barrels, moths at the lamps, litter in the wind. Made once at setup
// (every material is on a mesh in the scene from the start, so the warm-up compiles it), driven per frame.
//   fires   the four rusty drums on the pavements in front of the terraces burn (mods/fx/flames.js), with one
//           flickering light that rides the nearest of them (made at setup, never added or removed)
//   moths   a few pale specks circling each of the six lit lamps nearest the camera, from dusk (one Points draw)
//   litter  leaves and paper scraps lying in the streets round the camera, blown along by ambience.js's gusts: they
//           tumble and hop when the wind gets up, catch against walls (a short collision ray), and only lie where the
//           sky is open (a ray down from above has to reach the street)
// Debug: kino.fallowAtmo = { state(), fires, light, moths, litter }. ?noFallowAtmo leaves it all out.
import * as THREE from 'three';
import { createFlames, fireFlicker } from '../fx/flames.js';
import { settings } from '../../settings.js';

const U = 39.37;
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const R = (a, b) => a + Math.random() * (b - a);
const BARRELS = [[-7.4, -40], [7.4, 44], [40, -7.4], [-44, 7.4]];   // metres, the map build's pavement drums (build_fallow_map.py: barrel(x, z))
const DRUM_TOP = .9;
const FIRE = { color: 0xff8a3a, range: 600, intensity: U * U * 3.2, day: .15, lift: 30 };   // was 12: the night wall behind a barrel went solid orange
const MOTH = { lamps: 6, each: 9, size: 3.4 };
const LITTER = { n: 70, low: 30, near: 60, far: 1100, spawn: 380, street: 40 };

export function setupFallowAtmo(api, look) {
  const { host, scene, camera, renderer, world } = api;
  const out = { fires: [], wind: null, state: null };
  if (new URLSearchParams(location.search).has('noFallowAtmo')) { out.state = () => ({ off: true }); return out; }
  const low = (settings.graphics ?? 2) < 1;
  const K = (globalThis.kino ??= {});

  // ---- burn barrels --------------------------------------------------------------------------------------------
  const flames = createFlames({ scene, renderer, low, name: 'fallow_fire', fade: 4000 });
  for (const [x, z] of BARRELS) { const p = new THREE.Vector3(x * U, DRUM_TOP * U + 1, z * U); out.fires.push(p); flames.add(p, 'fire', { size: 26, sub: 3, smoke: 4, embers: 7, glow: 1.6 }); }
  flames.build();
  const light = new THREE.PointLight(FIRE.color, 0, FIRE.range, 2); light.name = 'fallow-fire-light'; light.position.set(0, -1e5, 0); scene.add(light);
  let lightAt = null, pickT = 0;

  // ---- moths ---------------------------------------------------------------------------------------------------
  const nM = MOTH.lamps * MOTH.each, mPos = new Float32Array(nM * 3), mSeed = new Float32Array(nM * 4);
  for (let i = 0; i < nM; i++) mSeed.set([R(6, 22), R(1.5, 4) * (Math.random() < .5 ? -1 : 1), R(0, 6.28), R(0, 1)], i * 4);
  const mGeo = new THREE.BufferGeometry(); mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3).setUsage(THREE.DynamicDrawUsage));
  const mMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { k: { value: 1 }, size: { value: MOTH.size }, px: { value: 500 } },
    vertexShader: `uniform float size, px; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(size * px / max(1.0, -mv.z), 1.5, 8.0); }`,
    fragmentShader: `uniform float k; void main(){ vec2 d = gl_PointCoord - .5; float a = smoothstep(.5, .15, length(d)); gl_FragColor = vec4(vec3(1.0, .93, .78) * 1.6 * a * k, 1.0); }` });
  const moths = new THREE.Points(mGeo, mMat); moths.name = 'fallow-moths'; moths.frustumCulled = false; moths.userData.noVisCull = moths.userData.noMerge = true; scene.add(moths);
  const near = [];
  // until the first update the moths sit round the first lamps, so the warm-up draws (and compiles) them
  for (let i = 0; i < nM; i++) { const l = look.lamps[(i / MOTH.each | 0) % Math.max(1, look.lamps.length)]; if (l) mPos.set([l.p.x, l.p.y - 8, l.p.z], i * 3); }

  // ---- litter --------------------------------------------------------------------------------------------------
  const nL = low ? LITTER.low : LITTER.n;
  const lGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const lMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const litter = new THREE.InstancedMesh(lGeo, lMat, nL); litter.name = 'fallow-litter'; litter.frustumCulled = false; litter.userData.noVisCull = litter.userData.noMerge = true;
  litter.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(litter);
  const LEAF = [0x6b4a22, 0x80562a, 0x5a5a2a, 0x8a6a30, 0x4c3a20], PAPER = [0xcfc8b4, 0xb8b2a0, 0xa89a7c];
  const col = new THREE.Color(), bits = [];
  for (let i = 0; i < nL; i++) { const paper = Math.random() < .25;
    bits.push({ p: new THREE.Vector3(0, -1e5, 0), y: 0, w: paper ? R(11, 16) : R(7, 11), d: paper ? R(13, 20) : R(6, 9), yaw: R(0, 6.28), roll: 0, ph: R(0, 6.28), lift: R(.6, 1.4) * (paper ? 1.3 : 1),
      v: R(.6, 1.2), stuck: 0, hits: 0, live: false });
    litter.setColorAt(i, col.setHex(paper ? PAPER[i % PAPER.length] : LEAF[i % LEAF.length]).multiplyScalar(R(.8, 1.1))); }
  if (litter.instanceColor) litter.instanceColor.needsUpdate = true;
  const ray = new THREE.Ray(), DOWN = new THREE.Vector3(0, -1, 0), tv = new THREE.Vector3();
  const hit = (o, d, far) => { ray.origin.copy(o); ray.direction.copy(d); return world?.collision?.rayIntersect?.(ray, 0, far) ?? null; };
  const groundAt = (x, z) => {   // the street's height under (x, z), or null under a roof or off the map
    tv.set(x, 3000, z); const h = hit(tv, DOWN, 4000); const y = h ? 3000 - h.distance : null;
    return y != null && y < LITTER.street ? y : null;
  };
  function place(b, c, first) {
    for (let k = 0; k < 6; k++) {
      const a = R(0, 6.28), r = first ? R(LITTER.near, LITTER.far) : R(LITTER.spawn, LITTER.far), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      if (!first && out.wind && (Math.cos(a) * out.wind.dir.x + Math.sin(a) * out.wind.dir.z) > .3) continue;   // new litter comes from upwind
      const y = groundAt(x, z); if (y == null) continue;
      b.p.set(x, y, z); b.y = y; b.live = true; b.stuck = 0; b.hits = 0; return;
    }
    b.live = false; b.p.set(0, -1e5, 0);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), mv = new THREE.Vector3();
  let seeded = false, chk = 0;
  const size2 = new THREE.Vector2();

  host.on('update', dt => {
    dt = Math.min(dt || .016, .1);
    const c = camera.position, t = performance.now() / 1000, night = look.nightK ?? 0, lampOn = look.lampOn ?? 0, G = out.wind?.gust ?? .3;
    // fires
    flames.update(dt, { fog: scene.fog });
    if ((pickT -= dt) <= 0) { pickT = .5; let bd = 1600 * 1600; lightAt = null; for (const p of out.fires) { const d = p.distanceToSquared(c); if (d < bd) { bd = d; lightAt = p; } }
      if (lightAt) light.position.set(lightAt.x, lightAt.y + FIRE.lift, lightAt.z); else light.position.set(0, -1e5, 0); }
    light.intensity = lightAt ? FIRE.intensity * fireFlicker(t * 1.3) * (FIRE.day + (1 - FIRE.day) * night) : 0;
    // moths
    mMat.uniforms.k.value = smooth((lampOn - .2) / .5);
    moths.visible = mMat.uniforms.k.value > .01;
    if (moths.visible) {
      mMat.uniforms.px.value = renderer.getSize(size2).y * renderer.getPixelRatio() / (2 * Math.tan((camera.fov ?? 70) * Math.PI / 360));
      if (!near.length || (t * 4 | 0) !== near.t) { near.t = t * 4 | 0; near.length = 0;
        const l = look.lamps.map(l => [l, l.p.distanceToSquared(c)]).sort((a, b) => a[1] - b[1]).slice(0, MOTH.lamps); for (const [x] of l) near.push(x); }
      for (let i = 0; i < nM; i++) { const l = near[i / MOTH.each | 0]; if (!l) { mPos[i * 3 + 1] = -1e5; continue; }
        const r = mSeed[i * 4], w = mSeed[i * 4 + 1], ph = mSeed[i * 4 + 2], j = mSeed[i * 4 + 3], a = t * w + ph + Math.sin(t * 3.1 + ph * 5) * .8;
        mPos[i * 3] = l.p.x + Math.cos(a) * r + Math.sin(t * 7 + ph) * 1.5;
        mPos[i * 3 + 1] = l.p.y - 8 + Math.sin(t * (1.7 + j) + ph) * 7 + Math.sin(t * 11 + ph * 3) * 1.2;
        mPos[i * 3 + 2] = l.p.z + Math.sin(a) * r * (.7 + .3 * j) + Math.cos(t * 6 + ph) * 1.5; }
      mGeo.attributes.position.needsUpdate = true;
    }
    // litter
    if (!seeded && world?.collision?.rayIntersect) { seeded = true; for (const b of bits) place(b, c, true); }
    if (!seeded) return;
    const wd = out.wind?.dir, push = smooth((G - .18) / .5);
    for (let i = 0; i < bits.length; i++) {
      const b = bits[i];
      if (!b.live || b.p.distanceToSquared(c) > (LITTER.far + 150) ** 2) { if (((i + chk) & 7) === 0) place(b, c, false); }
      if (!b.live) { m4.makeScale(0, 0, 0); litter.setMatrixAt(i, m4); continue; }
      const spd = b.stuck > 0 ? 0 : 260 * push * b.v * b.lift;
      if (b.stuck > 0) b.stuck -= dt;
      if (wd && spd > 0) { mv.copy(wd).multiplyScalar(spd * dt); mv.x += Math.sin(t * 1.3 + b.ph) * spd * dt * .35; mv.z += Math.cos(t * 1.1 + b.ph) * spd * dt * .35; b.p.add(mv);
        b.yaw += dt * (1.5 + 4 * push) * (b.ph > 3.14 ? 1 : -1); b.roll += dt * spd * .03 * b.lift; }
      if (((i + chk) % 8) === 0 && wd && spd > 0) {   // walls and kerbs, a few bits a frame
        tv.set(b.p.x, b.y + 6, b.p.z); const h = hit(tv, wd, 22), g = groundAt(b.p.x, b.p.z);
        if (h || g == null) { b.stuck = R(1, 4); if (g == null) b.p.sub(mv.multiplyScalar(2)); if (++b.hits > 2 && b.p.distanceToSquared(c) > LITTER.spawn ** 2) b.live = false; }   // caught on a wall: a while, then it comes again from upwind
        else { b.y = g; b.hits = 0; }
      }
      const hop = spd > 0 ? Math.abs(Math.sin(t * (2 + 3 * push) + b.ph)) * 26 * push * b.lift * (.5 + .5 * Math.sin(t * .7 + b.ph * 2)) : 0;
      e.set(Math.sin(b.roll) * (.15 + 1.2 * Math.min(1, hop / 10)), b.yaw, Math.cos(b.roll * .7) * .25 * Math.min(1, hop / 8));
      q.setFromEuler(e); sc.set(b.w, 1, b.d); tv.set(b.p.x, b.y + .6 + hop, b.p.z);
      litter.setMatrixAt(i, m4.compose(tv, q, sc));
    }
    chk = (chk + 1) & 7;
    litter.instanceMatrix.needsUpdate = true;
  });

  out.light = light; out.moths = moths; out.litter = litter; out.flames = flames; out.bits = bits;
  out.state = () => ({ fires: out.fires.length, flames: flames.state(), light: lightAt ? +light.intensity.toFixed(0) : 0, moths: moths.visible ? nM : 0,
    litter: bits.filter(b => b.live).length, stuck: bits.filter(b => b.live && b.stuck > 0).length, gust: +(out.wind?.gust ?? 0).toFixed(2) });
  K.fallowAtmo = out;
  return out;
}
