// The main menu's PLAY backdrop (2026-12-08, menu revamp phase 1, user: "a backdrop of your character sitting around a
// campfire, similar to how black ops 3 does it ... adding up to 4 players into the campfire backdrop"): a clearing at
// night, a fire pit with the game's own flames (mods/fx/flames.js) and a flickering light, four seat logs. Seat 0 is
// you; seats 1-3 take party members (phase 2). Everything is made here from primitives: no assets to ship or install.
//   createCampfire(canvas, {data, low}) -> {seat(i, entry), clear(i), setActive(on), frame, scene, renderer, seats}
// The page calls setActive(true) only while the PLAY tab shows; nothing is drawn otherwise. One WebGL context of its
// own: texture-memory.js lets the menu's primary renderer free images it uploaded, so a seated character gets its
// images back (restoreImages) before its first draw here, as renderHeroShot does.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createFlames } from './mods/fx/flames.js';
import { createCharacter, seatCharacter } from './characters.js';
import { restoreImages } from './texture-memory.js';

// the seats around the fire: angle (0 = towards the camera, + = to the camera's right), radius; seat 0 is yours
export const SEATS = [{ a: 2.6, r: 64 }, { a: -2.45, r: 64 }, { a: 1.25, r: 62 }, { a: -1.1, r: 66 }];   // you: beyond the fire, just right of it, facing the camera; the party fills the far left, then the near sides
const SEAT_TOP = 15;   // the log's top: the hips rest a little above it

function rng(seed) { let s = seed >>> 0; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 >>> 0) / 4294967296); }
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createCampfire(canvas, { data, low = matchMedia('(pointer:coarse)').matches } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: low, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);   // a soft, bloomed backdrop: native pixels are wasted on it (2026-12-08, "extremely laggy")
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = !low; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;   // the fire's cube shadow (6 scene draws) is redrawn at SHADOW_HZ, not every frame
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0f18, .0016);
  const R = rng(7);

  // ---- sky: a night gradient, stars, a moon --------------------------------------------------------------------
  scene.background = canvasTex(4, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#03060f'); gr.addColorStop(.4, '#0c1630'); gr.addColorStop(.6, '#1b2a44'); gr.addColorStop(.68, '#101826'); gr.addColorStop(1, '#06080c');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  {
    const n = 700, p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const az = R() * Math.PI * 2, el = .12 + Math.pow(R(), .7) * 1.3, d = 3000;
      p.set([Math.cos(az) * Math.cos(el) * d, Math.sin(el) * d, Math.sin(az) * Math.cos(el) * d], i * 3);
      const b = .35 + R() * .65, warm = R() < .2; c.set([b, b * (warm ? .9 : .95), b * (warm ? .8 : 1.1)], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const dot = canvasTex(32, 32, (x, w) => { const gr = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, '#fff'); gr.addColorStop(.3, '#ffffff88'); gr.addColorStop(1, '#fff0'); x.fillStyle = gr; x.fillRect(0, 0, w, w); });
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, map: dot, vertexColors: true, transparent: true, depthWrite: false, fog: false })));
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ fog: false, depthWrite: false, map: canvasTex(128, 128, (x, w) => {
      const gr = x.createRadialGradient(w / 2, w / 2, w * .16, w / 2, w / 2, w / 2); gr.addColorStop(0, '#dfe6ff'); gr.addColorStop(.08, '#9fb2e8aa'); gr.addColorStop(.3, '#4b5f9a33'); gr.addColorStop(1, '#0000');
      x.fillStyle = gr; x.fillRect(0, 0, w, w); x.fillStyle = '#eef1ff'; x.beginPath(); x.arc(w / 2, w / 2, w * .16, 0, 7); x.fill();
      x.fillStyle = '#c7cee6'; for (const [a, b, r] of [[.45, .45, .04], [.56, .55, .03], [.5, .6, .02]]) { x.beginPath(); x.arc(w * a, w * b, w * r, 0, 7); x.fill(); }
    }) }));
    moon.position.set(-1500, 1100, -2200); moon.scale.setScalar(700); scene.add(moon);
  }

  // ---- ground, trees ----------------------------------------------------------------------------------------------
  const groundTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#3a3128'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 30 + R() * 50 | 0; g.fillStyle = `rgba(${v + 18},${v + 10},${v},${.15 + R() * .3})`; g.fillRect(R() * w, R() * h, 1 + R() * 3, 1 + R() * 3); }
    for (let i = 0; i < 500; i++) { g.strokeStyle = `rgba(${50 + R() * 40 | 0},${60 + R() * 40 | 0},${30 + R() * 20 | 0},.5)`; const x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - .5) * 4, y - 3 - R() * 5); g.stroke(); }
  });
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping; groundTex.repeat.set(40, 40); groundTex.anisotropy = 4;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(3000, 48), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, color: 0x8a8378 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const ash = new THREE.Mesh(new THREE.CircleGeometry(42, 40), new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    map: canvasTex(128, 128, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, '#0c0a09'); gr.addColorStop(.55, '#17130fdd'); gr.addColorStop(1, '#17130f00'); g.fillStyle = gr; g.fillRect(0, 0, w, w); }) }));
  ash.rotation.x = -Math.PI / 2; ash.position.y = .2; ash.receiveShadow = true; scene.add(ash);
  {   // pines: a ring of dark cones, instanced (two draws)
    const trunkG = new THREE.CylinderGeometry(4, 7, 80, 6); trunkG.translate(0, 40, 0);
    const crownG = new THREE.ConeGeometry(1, 1, 7); crownG.translate(0, .5, 0);
    const n = low ? 70 : 140, trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x1d1612, roughness: 1 }), n);
    const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshStandardMaterial({ color: 0x1c2c26, roughness: 1 }), n * 3);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
    let k = 0;
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, d = 560 + Math.pow(R(), .8) * 1400, h = 260 + R() * 320;
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < .35 && d < 700) continue;   // keep the camera's side open
      v.set(Math.cos(a) * d, 0, Math.sin(a) * d); q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, R() * 6.28);
      trunks.setMatrixAt(i, m.compose(v, q, s.set(1, h / 160, 1)));
      for (let j = 0; j < 3; j++) { const w = h * (.32 - j * .07); v.y = h * (.25 + j * .22); crowns.setMatrixAt(k++, m.compose(v, q, s.set(w, h * .45, w))); }
    }
    crowns.count = k; scene.add(trunks, crowns);
  }

  // ---- the fire pit ------------------------------------------------------------------------------------------------
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5c5853, roughness: .95, flatShading: true });
  for (let i = 0; i < 13; i++) {
    const a = i / 13 * Math.PI * 2 + R() * .2, st = new THREE.Mesh(new THREE.DodecahedronGeometry(5 + R() * 2.5, 0), stoneMat);
    st.position.set(Math.cos(a) * 24, 2.5, Math.sin(a) * 24); st.scale.set(1.2, .7 + R() * .3, 1); st.rotation.set(R() * 3, R() * 3, R() * 3);
    st.castShadow = st.receiveShadow = true; scene.add(st);
  }
  const charMat = new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: .9, emissive: 0xff4a10, emissiveIntensity: 0,
    emissiveMap: canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,${120 + R() * 100 | 0},40,${R()})`; g.fillRect(R() * w, R() * h, 2 + R() * 6, 1 + R() * 2); } }) });
  for (let i = 0; i < 6; i++) {   // burning logs crossed in a low pile, the inner ends raised on the others
    const a = i / 6 * Math.PI * 2 + R() * .4, len = 22 + R() * 10, lg = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, len, 7), charMat);
    const out = 7 + R() * 4; lg.position.set(Math.cos(a) * out, 3.5 + (i % 2) * 2.5, Math.sin(a) * out);
    lg.lookAt(Math.cos(a + .5) * -4, 6 + (i % 2) * 5, Math.sin(a + .5) * -4); lg.rotateX(Math.PI / 2); lg.castShadow = true; scene.add(lg);
  }
  const flames = createFlames({ scene, renderer, low, name: 'menu_fire' });
  const fire = flames.add(new THREE.Vector3(0, 3, 0), 'fire', { size: 46, embers: 18 });
  flames.build();
  const light = new THREE.PointLight(0xff8a3c, 0, 0, 1.6); light.position.set(0, 26, 0);
  light.castShadow = !low; light.shadow.mapSize.set(512, 512); light.shadow.bias = -.004; light.shadow.radius = 3; light.shadow.camera.near = 8; light.shadow.camera.far = 900;
  scene.add(light);
  scene.add(new THREE.HemisphereLight(0x5a74b0, 0x1a120c, .6));
  const moonLight = new THREE.DirectionalLight(0x8fa6ff, .9); moonLight.position.set(-300, 400, -500); scene.add(moonLight);

  // ---- seat logs -----------------------------------------------------------------------------------------------------
  const barkTex = canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#4a3627'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(${20 + R() * 30 | 0},${14 + R() * 20 | 0},${10 + R() * 12 | 0},.8)`; g.fillRect(R() * w, 0, 1 + R() * 3, h); }
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(R() * w, R() * h, 2 + R() * 6, 2); }
  });
  const logMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: .95 });
  const endMat = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: .95 });
  const seats = SEATS.map(({ a, r }, i) => {
    const p = new THREE.Vector3(Math.sin(a) * r, 0, Math.cos(a) * r);
    const log = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 8, 54, 12), [logMat, endMat, endMat]);
    log.rotation.set(0, a + Math.PI / 2 + (R() - .5) * .25, Math.PI / 2); log.position.copy(p).setY(SEAT_TOP - 7.5);
    log.position.addScaledVector(p.clone().normalize(), 4);   // a little behind the hips: the thighs sit on it
    log.castShadow = log.receiveShadow = true; scene.add(log);
    const holder = new THREE.Group(); holder.position.copy(p); holder.rotation.y = a + Math.PI; scene.add(holder);   // faces the fire
    return { i, p, holder, c: null, pose: null, token: 0, entry: null, look: 0, lookTo: 0, lookAt: 2 + i * 1.3, phase: R() * 6 };
  });

  // ---- camera, post ------------------------------------------------------------------------------------------------------
  const camera = new THREE.PerspectiveCamera(36, 1, 2, 6000);
  const camBase = new THREE.Vector3(0, 60, 215), camLook = new THREE.Vector3(-4, 30, -8);
  let composer = null;
  if (!low) {
    composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), .55, .6, .85), bs = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => bs(Math.ceil(w / 2), Math.ceil(h / 2));   // half-size bloom: it is a blur anyway
    composer.addPass(bloom); composer.addPass(new OutputPass());
  }

  // ---- roasting sticks: everyone seated holds one out to the fire, a marshmallow or a hot dog on the end (2026-12-08) -----
  const stickMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: .9 });
  const stickGeo = new THREE.CylinderGeometry(.32, .45, 1, 5).translate(0, .5, 0);   // grows from its base along +Y
  const mallowGeo = new THREE.CylinderGeometry(1.6, 1.6, 2.6, 10).rotateX(Math.PI / 2);   // along +Z (the stick's line)
  const dogGeo = new THREE.CapsuleGeometry(1.1, 6.5, 4, 10).rotateX(Math.PI / 2);
  const MALLOW = [new THREE.Color(0x9a958c), new THREE.Color(0x7a4a22)], DOG = [new THREE.Color(0x8a3020), new THREE.Color(0x4a1a0c)];   // dark albedos: a foot from the flames the fire light alone takes them to white/red without blooming
  function makeStick() {
    const dog = R2() < .5, root = new THREE.Group(), stick = new THREE.Mesh(stickGeo, stickMat);
    const food = new THREE.Mesh(dog ? dogGeo : mallowGeo, new THREE.MeshStandardMaterial({ color: (dog ? DOG : MALLOW)[0].clone(), roughness: dog ? .6 : 1 }));
    stick.castShadow = food.castShadow = true; root.add(stick, food);
    return { root, stick, food, dog, cook: R2() * .3, spin: R2() * 6 };
  }
  const R2 = Math.random;   // a fresh pick each visit (R is the scene's fixed seed)
  const fist = new THREE.Vector3(), tip = new THREE.Vector3(), dir = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  function updateStick(S, dt) {
    const k = S.stick; if (!k || !S.pose.fist?.(fist)) { if (k) k.root.visible = false; return; }
    k.root.visible = true;
    // the end sits in the heat beside the flames, on this seat's side, a little to its right
    const out = S.p.clone().setY(0).normalize(), side = new THREE.Vector3(out.z, 0, -out.x);
    tip.copy(out).multiplyScalar(19).addScaledVector(side, -4).setY(22 + Math.sin(t * .7 + S.phase) * 1.2);
    dir.subVectors(tip, fist); const len = dir.length(); dir.normalize();
    k.stick.position.copy(fist).addScaledVector(dir, -3); k.stick.quaternion.setFromUnitVectors(UP, dir); k.stick.scale.set(1, len + 3, 1);
    k.spin += dt * .9; k.food.position.copy(tip).addScaledVector(dir, k.dog ? -4.5 : -1.6);
    k.food.quaternion.setFromUnitVectors(Z, dir); k.food.rotateZ(k.spin);   // turned slowly on the stick
    k.cook = Math.min(1, k.cook + dt / 90); const C = k.dog ? DOG : MALLOW; k.food.material.color.copy(C[0]).lerp(C[1], k.cook);   // browns over a minute and a half
  }

  // ---- characters ------------------------------------------------------------------------------------------------------
  async function seat(i, entry) {
    const S = seats[i]; if (!S) return; if (S.entry === entry && S.c) return;
    const token = ++S.token; S.entry = entry;
    if (!entry) { drop(S); return; }
    let c;
    try { c = await createCharacter(entry, data); await restoreImages(c.root).catch(() => {}); } catch (e) { console.warn('[campfire]', e); return; }
    if (token !== S.token) { c.dispose?.(); return; }
    drop(S);
    c.update?.(0, 0); c.hold?.(false);
    const pose = seatCharacter(c, { fire: true });
    if (pose) c.root.position.y = SEAT_TOP + 3 - pose.hipHeight;
    else c.root.position.set(0, 0, -22);   // a rig the seat can't pose (Zoroark's block bones) stands behind its log
    c.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    S.holder.add(c.root); S.c = c; S.pose = pose;
    if (pose) { S.stick = makeStick(); scene.add(S.stick.root); pose.update(0, {}); S.c.root.updateMatrixWorld(true); updateStick(S, 0); }
    renderer.shadowMap.needsUpdate = true; compile();
  }
  function drop(S) {
    if (S.stick) { S.stick.root.removeFromParent(); S.stick.food.material.dispose(); S.stick = null; }
    if (!S.c) return; S.c.root.removeFromParent(); S.c.dispose?.(); S.c = null; S.pose = null;
  }
  const clear = i => seat(i, null);
  // a new character's programs link before its first drawn frame (compileAsync where the browser can do it off-thread)
  function compile() { renderer.compileAsync?.(scene, camera).catch(() => {}); }

  // ---- the loop ----------------------------------------------------------------------------------------------------------
  const FPS = 30, SHADOW_HZ = 10;   // a slow backdrop: 30 fps is plenty, and leaves the GPU to the rest of the page
  let active = false, raf = 0, last = 0, t = 0, shadowT = 0;
  const size = new THREE.Vector2();
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.getSize(size); if (size.x === w && size.y === h) return;
    renderer.setSize(w, h, false); composer?.setSize(w, h);
    camera.aspect = w / h;
    // narrow screens: the fire moves to the middle (the menu column is on top of it there)
    const narrow = w / h < 1.1; camera.fov = narrow ? 52 : 36; camLook.x = narrow ? 0 : -4; camera.updateProjectionMatrix();
  }
  function frame(now) {
    raf = requestAnimationFrame(frame); if (!active) { cancelAnimationFrame(raf); raf = 0; return; }
    if (now - last < 1000 / FPS - 2) return;   // frame cap
    const dt = Math.min(.1, (now - last) / 1000 || 0); last = now; t += dt;
    resize();
    const fl = flames.flicker(fire, t), f2 = .5 + .5 * Math.sin(t * 1.7) * Math.sin(t * .63);
    light.intensity = 7000 * fl * (.92 + .08 * f2); light.position.x = Math.sin(t * 2.3) * 1.5; light.position.z = Math.cos(t * 1.9) * 1.5;
    charMat.emissiveIntensity = 1.4 * fl;
    flames.update(dt, { fog: scene.fog });
    camera.position.copy(camBase).add(new THREE.Vector3(Math.sin(t * .11) * 6, Math.sin(t * .17) * 2.5, Math.sin(t * .07) * 4));
    camera.lookAt(camLook);
    for (const S of seats) {
      if (!S.c) continue;
      if (S.pose) {
        if (t > S.lookAt) { S.lookTo = R() < .4 ? 0 : (R() - .5) * 1.4; S.lookAt = t + 3 + R() * 5; }   // glances around now and then
        S.look += (S.lookTo - S.look) * Math.min(1, dt * 2.2);
        S.pose.update(dt, { look: S.look, breathe: Math.sin(t * 1.6 + S.phase) });
        S.c.root.updateMatrixWorld(true); updateStick(S, dt);
      } else S.c.update(dt, 0);
    }
    if ((shadowT += dt) >= 1 / SHADOW_HZ) { shadowT = 0; renderer.shadowMap.needsUpdate = true; }
    draw(dt);
  }
  const draw = dt => composer ? composer.render(dt) : renderer.render(scene, camera);
  // ms per frame of the GPU work, for tests: draws n frames back to back and waits for each (a 1-pixel read)
  function bench(n = 30, { shadows = 'hz' } = {}) {
    resize(); const gl = renderer.getContext(), px = new Uint8Array(4), t0 = performance.now();
    for (let i = 0; i < n; i++) { if (shadows === 'every' || (shadows === 'hz' && i % (FPS / SHADOW_HZ) === 0)) renderer.shadowMap.needsUpdate = true; draw(1 / FPS); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    return (performance.now() - t0) / n;
  }
  function setActive(on) {
    active = !!on && !document.hidden;
    if (active && !raf) { last = 0; renderer.shadowMap.needsUpdate = true; raf = requestAnimationFrame(frame); }
  }
  let wanted = false;
  document.addEventListener('visibilitychange', () => setActive(wanted));
  compile();
  return {
    scene, renderer, camera, seats, flames, light,
    seat, clear, bench,
    setActive(on) { wanted = !!on; setActive(on); },
    get active() { return active; },
  };
}
