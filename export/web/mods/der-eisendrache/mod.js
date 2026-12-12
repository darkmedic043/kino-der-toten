// Der Eisendrache (a BO3 map ported by .tools/build_bo3_map.py; see docs/fork/waw-ports.md). Does nothing elsewhere.
import * as THREE from 'three';
import { settings, onSettingsChange } from '../../settings.js';
import { setupCraftables } from './craftables.js';
import { setupLowGrav } from './lowgrav.js';
import { setupBows } from './bows.js';
import { earnRelic } from '../bo3-weapons/relics.js';
import { setupEE } from './ee.js';
import { setupSide } from './side.js';
import { setupSide2 } from './side2.js';
import { useGameAudio, sfx, sfxAt, setVol } from './castle-audio.js';
import { createSync } from './sync.js';
import { setupTab } from './tab.js';
import { setupWeather } from './weather.js';
import { fireFlicker } from '../fx/flames.js';
import { loadMapLight } from '../lighting/map-volume.js';
import { prepareDetail, applyDetail } from '../../map-detail.js';
import { metalLook } from '../lighting/metal-look.js';
import { floatingDebris } from '../fx/floating-debris.js';
import { mergeProps, instanceProps } from './merge-props.js';
import { posedBodies } from '../../posed-bodies.js';
import { carvedDecals } from './carved.js';
import { overlayLayers, blackPlanes } from './overlays.js';
import CEILINGS from './ceilings.js';
import { setupSwitch } from './switch.js';
import { setupClockWall } from './clock-wall.js';
import { setupAmbience } from './ambience.js';
import { loadModel, loadAnimation, Rig } from '../../animation.js';
import { CollisionWorld } from '../../collision-world.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { PERKS, perkUnlocked } from '../terminal-booth/desktop.js';
// Zones: BO3's zone manager links pairs of zones by a flag (zm_castle_zones.gsc add_adjacent_zone) and some flags set
// others (add_zone_flags). The build gives every door and debris pile its whole flag as its zone
// (connect_start_to_subclocktower -> connectstarttosubclocktower) and every spawner its BO3 zone without underscores;
// world.activeZones is replaced here: an open door sets its flag, the power sets power_on and opens the electric doors
// (connect_start_to_undercroft has no pieces in the map, so the power sets it here), and both zones of every pair whose
// flag is set are active.
const ADJ = [["v10pad","v10paddoor","castleteleporterused"],["v10paddoor","v10padexterior","castleteleporterused"],["start","tramhigh","alwayson"],["start","tramtogatehouse","connectstarttotram2gatehouse"],["tramhigh","tramtosubclocktowerbot","connectstarttosubclocktower"],["tramhigh","undercroftjail","connectstarttoundercroft"],["tramtosubclocktower","tramtosubclocktowertop","activatetramtosubclocktower"],["tramtosubclocktower","tramtosubclocktowerbot","activatetramtosubclocktower"],["tramtosubclocktowertop","courtyard","connectsubclocktowertocourtyard"],["clocktower","courtyardedge","activatecourtyard"],["clocktower","clocktowerrooftop","activatecourtyard"],["courtyard","courtyardedge","activatecourtyard"],["courtyard","clocktowerrooftop","activatecourtyard"],["courtyard","greathall","connectgreathalltocourtyard"],["courtyardedge","greathallupperleft","connectcourtyardtogreathallupper"],["courtyard","greathallupper","connectcourtyardtogreathallupper"],["gatehouse","lowergatehouse","buyabledropdowngatehousetolowercourtyard"],["tramtogatehouse","lowergatehouse","connectgatehousearea"],["gatehouse","lowercourtyardupper","connectlowercourtyard"],["lowercourtyard","lowercourtyardupper","connectlowercourtyard"],["lowercourtyardupper","ramparts","poweron"],["lowercourtyard","lowergatehouse","connectgatehousetolowercourtyard"],["lowercourtyardupper","livingquarters","connectlowercourtyardtolivingquarters"],["lowercourtyardupper","lowercourtyardback","connectlowercourtyard"],["lowercourtyard","lowercourtyardback","connectlowercourtyard"],["lowercourtyardback","undercroftpaphall","connectlowercourtyardtoundercroft"],["greathallupper","armory","connectgreathalltoarmory"],["greathall","greathallupperleft","activategreathall"],["greathall","greathallupper","activategreathall"],["armory","armoryback","activatearmory"],["armory","livingquarters","connectarmorytolivingquarters"],["rooftop","ramparts","poweron"],["rooftop","clocktowerrooftop","poweron"],["rooftop","armoryback","poweron"],["undercroftchapel","greathall","connectgreathalltoundercroft"],["undercroft","undercroftlab","connectundercrofttoundercroftlab"],["undercroft","undercroftchapel","activateundercroft"],["undercroft","undercroftjail","activateundercroft"],["undercroft","undercroftpap","activateundercroft"],["undercroftjail","undercroftpap","activateundercroft"],["undercroftpap","undercroftpaphall","activateundercroft"]];
const DERIVED = {"activatecourtyard":["connectsubclocktowertocourtyard","connectcourtyardtogreathallupper","connectcourtyardtorooftop","connectgreathalltocourtyard","connectarmorytorooftop"],"activatetramtosubclocktower":["connectstarttosubclocktower","connectsubclocktowertocourtyard"],"connectgatehousearea":["connectstarttotram2gatehouse","connectgatehousetolowercourtyard","buyabledropdowngatehousetolowercourtyard"],"connectlowercourtyard":["connectgatehousetolowercourtyard","connectlowercourtyardtolivingquarters","connectlowercoutryardtorooftop","connectlowercourtyardtoundercroft"],"activategreathall":["connectgreathalltoarmory","connectgreathalltoundercroft","connectcourtyardtogreathallupper"],"activatearmory":["connectarmorytolivingquarters","connectgreathalltoarmory"],"activateundercroft":["connectlowercourtyardtoundercroft","connectgreathalltoundercroft"]};
const POWER_FLAGS = ['poweron', 'connectstarttoundercroft'];

// Sharper textures (2026-11-12, user: "some textures are also extremely blurry"): the map's detail.json redirects the
// blurriest colour maps to larger copies and tiles the props' micro detail maps (map-detail.js, .tools/map-detail.mjs).
export async function prepare(data) {
  if (new URLSearchParams(location.search).get('map') === 'der-eisendrache' && !/[?&]noDetail/.test(location.search)) await prepareDetail('mods/maps/der-eisendrache/');
  return data;
}

export default async function setup(api) {
  if (api.map?.id !== 'der-eisendrache') { offMapBows(api); return; }
  const { world, session } = api;
  const flags = s => {
    const f = new Set(['alwayson']);
    for (const d of world.doors.values()) if (d.zone && world.isOpen(d, s)) f.add(d.zone);
    if (s.power) for (const p of POWER_FLAGS) f.add(p);
    for (const x of s.flags) if (x.startsWith('castle:flag:')) f.add(x.slice(12));   // set by later scripts (castleteleporterused)
    for (const [g, from] of Object.entries(DERIVED)) if (from.some(x => f.has(x))) f.add(g);
    return f;
  };
  world.activeZones = s => {
    const f = flags(s), zones = new Set(['start']);
    for (const [a, b, flag] of ADJ) if (f.has(flag)) { zones.add(a); zones.add(b); }
    for (const x of s.flags) if (x.startsWith('zone:')) zones.add(x.slice(5));
    return zones;
  };
  if (world.root) carvedDecals(world.root, api.scene);   // before the props are merged: the nodes it drops must not be instanced
  if (world.root) blackPlanes(world.root, undefined, /[?&]noCeilings/.test(location.search) ? null : CEILINGS, true);   // the void planes: unlit black from both sides, real ceilings over the rooms, lit colours for the black parts of props (overlays.js)
  if (world.root && !/[?&]noOverlays/.test(location.search)) console.info('[der-eisendrache] overlay layers:', JSON.stringify(overlayLayers(world.root)));   // snow, decals and cut-outs the map drew solid (overlays.js)
  // the castle's dead soldiers, their helmets and the loose limbs: the map build leaves them out (they would stand stiff in
  // their bind pose), so they come from bodies.glb, lying and hanging as bodies do (posed-bodies.js, .tools/build_posed_bodies.py)
  await posedBodies(api, { url: 'mods/maps/der-eisendrache/bodies.glb?v=1' });
  if (world.root) doorBacks(world.root);   // the blast doors get a back (before the merge: its pieces stay plain meshes)
  if (world.root && !/[?&]noMergeProps/.test(location.search)) { const r = mergeProps(world.root, api.scene), i = instanceProps(world.root, api.scene, api.host, !!api.map?.textureArrays && !/[?&](noArrays|noBatch|noFollow)\b/.test(location.search)); console.info('[der-eisendrache] prop pieces merged:', r.merged, 'into', r.made, '; instanced:', i.hidden, 'meshes of', i.instances, 'props into', i.meshes, '; left to the batches:', i.followed); }
  // the map nodes this mod moves (Ragnarok parts, levers, the crate lid, clock hands, floaters, Skadi, the claws, the
  // astroglobe...) set position/rotation and call updateMatrixWorld. The world's optimizeStaticScene turns every map
  // node's matrixAutoUpdate off, and static-freeze leaves nodes already off alone as self-managed, so those moves never
  // reached the matrix: the Panzersoldat's Ragnarok body showed at its home spot, not where it died (user, 2026-10-22).
  // On again for the castle's own nodes: the freeze (made at the end of the load) freezes them and thaws whatever moves.
  if (world.root) for (const top of world.root.children) if (/^CASTLE_/.test(top.name)) top.traverse(o => { if (!o.isInstancedMesh && !o.isBatchedMesh) o.matrixAutoUpdate = true; });
  const look = setupLook(api);
  const weather = setupWeather(api);   // snow outdoors, flames on the fixtures (weather.js)
  await setupZombies(api);   // the castle's own zombies, their gib pieces and eye glow (below)
  // co-op (sync.js): every system below shares its events and state through api.sync
  const sync = api.sync = createSync(api);
  // personal events: a weapon or points for one player
  sync.on('give', d => { if (d.to === sync.me && d.weapon) { session.giveWeapon?.(d.weapon); api.equipView?.(); } });
  sync.on('points', d => { if (d.to === sync.me) session.points += d.n; });
  sync.on('msg', d => { if (!d.to || d.to === sync.me) api.toast?.(d.text, d.s ?? 3); });
  const gondola = setupGondola(api), pads = setupPads(api), pap = setupPap(api), bow = setupBow(api), panzer = setupPanzer(api), fizz = setupFizz(api), traps = setupTraps(api);
  const craft = setupCraftables(api, { traps, pads }), lowgrav = setupLowGrav(api), bows = setupBows(api, { lowgrav, pads, traps }), ee = setupEE(api, { bows, traps }), side2 = setupSide2(api, { bows }), side = setupSide(api, { lowgrav, side2 });
  useGameAudio(api.audio);
  const powerSwitch = setupSwitch(api); const clockWall = setupClockWall(api, { bows, sfxAt }); setupRocketPad(api); setupDogRounds(api); setupUndercroftGate(api); setupDebris(api); setupRocketCollision(api); setupCryptBoards(api);
  const ambience = setupAmbience(api);   // wind, rooms, creaks, birds (ambience.js)
  setupTab(api, { craft, gondola, bow, bows, pap, ee, side, side2 });   // the Tab scoreboard's tiles
  const bounds = setupBounds(api, { lowgrav });   // after the pads: it watches their flights
  await bows?.ready;   // the spirit wolves too
  await pap?.ready;   // the map's own Pack-a-Punch machine
  await powerSwitch?.ready;   // and its power switch
  await clockWall?.ready;   // and the clock tower's breakable wall
  await panzer?.ready;   // the Panzer's warm copy (host.warmObjects)
  await bow?.ready;   // the dragon heads join the scene while the map loads (added mid-game, they whited out the frame at times)
  await look;   // the light bake and its lights: before the engine batches the map and compiles its shaders (see setupLook)
  sync.ready();   // a guest catches up on the game's events so far
  window.kino ??= {}; window.kino.castle = { flags: () => [...flags(session)], zones: () => [...world.activeZones(session)], gondola, pads, pap, bow, panzer, fizz, traps, craft, lowgrav, bows, ee, side, side2, sync, bounds, weather, ambience };
}

// ---- BO3 fxanim rigs (CASTLE_<name> from the builder's fxanim_rig): bones carry extras.anims[key] = {rot, loc} runs,
// the rig node extras.anims[key] = {frames, fps, notes}. The map's matrices are frozen, so posing updates them itself.
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), off = new THREE.Vector3();
function sample(run, n, f, out) {   // run: [frame, c0..c(n-1), ...]; linear between keys, quaternions slerped
  const stride = n + 1, count = run.length / stride; if (!count) return false;
  let i = 0; while (i < count - 1 && run[(i + 1) * stride] <= f) i++;
  const f0 = run[i * stride], j = Math.min(count - 1, i + 1), f1 = run[j * stride], t = f1 > f0 ? Math.min(1, Math.max(0, (f - f0) / (f1 - f0))) : 0;
  if (n === 4) { qa.fromArray(run, i * stride + 1); qb.fromArray(run, j * stride + 1); out.slerpQuaternions(qa, qb, t); }
  else out.set(...[0, 1, 2].map(k => run[i * stride + 1 + k] * (1 - t) + run[j * stride + 1 + k] * t));
  return true;
}
function rig(root, name) {
  const node = root.getObjectByName('CASTLE_' + name); if (!node) return null;
  const bones = []; node.traverse(o => { if (o.userData?.anims && o !== node) bones.push({ o, anims: o.userData.anims, base: o.position.clone(), q0: o.quaternion.clone() }); });
  const meta = node.userData.anims ?? {};
  return {
    node, meta, length: key => (meta[key]?.frames ?? 0) / (meta[key]?.fps ?? 30),
    pose(key, seconds) {   // seconds into animation `key` (clamped to its end)
      const m = meta[key]; if (!m) return;
      const f = Math.min(m.frames, Math.max(0, seconds * (m.fps ?? 30)));
      for (const b of bones) {
        const k = b.anims[key];
        if (!k || !sample(k.rot, 4, f, b.o.quaternion)) b.o.quaternion.copy(b.q0);
        b.o.position.copy(b.base); if (k && sample(k.loc, 3, f, off)) b.o.position.add(off);
      }
      node.traverse(o => o.updateMatrix()); node.updateMatrixWorld(true);
    },
  };
}
const at = (root, name) => { const o = root.getObjectByName(name); return o ? o.getWorldPosition(new THREE.Vector3()) : null; };
// Der Eisendrache's own zombies (BO3's c_zom_der_zombie_body1-3 + head1-3, .tools/build_castle_zombies.py; git-ignored,
// ripped), driven by BO1's zombie clips. The clips set each joint's local rotation in BO1's joint frames; BO3's joints
// sit in other frames (the ankles and balls most: feet turned backwards, user), so every skeleton is re-bound first:
// each joint takes BO1's rest rotation, keeps its own position, and the skin is re-bound to that pose (rebindTo).
// ?bo1Zombies keeps the BO1 ones.
export async function setupZombies(api) {   // (exported for the test page)
  if (new URLSearchParams(location.search).has('bo1Zombies') || !api.enemies) return;
  const Z = n => loadModel(new URL(`zombies/${n}.glb`, import.meta.url).href).catch(() => null);
  await Promise.all([Promise.all([1, 2].map(k => Z('c_zom_der_zombie_body' + k)))   /* body3's tank top and arms are Shadows of Evil textures, not in this map */, Promise.all([1, 2, 3].map(k => Z('c_zom_der_zombie_head' + k)))]).then(async ([bodies, heads]) => {   // awaited (2026-10-29): templates and gib sets must be in place before the shader warm-up
    const e = api.enemies, refB = e.templates[0], refH = e.heads?.[0];
    const ref = new Map(); for (const r of [refB, refH]) r?.traverse(o => { if (o.isBone && !ref.has(o.name)) ref.set(o.name, o.quaternion.clone()); });
    const ok = bodies.filter(Boolean), okH = heads.filter(Boolean);
    if (!ok.length || !okH.length || !ref.size) return;
    // the body's j_spine4 bind matrix before re-binding: the heads are modelled in that joint's own space
    const j4 = new Map(ok.map(m => { m.updateMatrixWorld(true); return [m, m.getObjectByName('j_spine4').matrixWorld.clone()]; }));
    for (const m of ok) rebindTo(m, ref);
    // the heads' root joint (j_spine4) takes the re-bound body's world orientation there, so the head lines up when
    // enemies.js mounts it on the body's j_spine4 (same local rotation alone left them turned ~90°, user)
    ok[0].updateMatrixWorld(true);
    const rootWorld = new Map([['j_spine4', ok[0].getObjectByName('j_spine4').getWorldQuaternion(new THREE.Quaternion())]]);
    // (heads aren't re-bound: they take the body's bind matrices below)
    // each head's meshes bound to its body's own bones (a separate head rig mounted on j_spine4 drifted off the neck
    // under animation, user): one template per body x head; the head's face joints follow the body's j_head
    const combos = [];
    bodies.forEach((body, i) => { if (!body) return;
      for (const head of okH) {
        const t = cloneSkinned(body); t.userData.gibSet = 'castle' + (i + 1);
        const bones = new Map(); t.traverse(o => { if (o.isBone && !bones.has(o.name)) bones.set(o.name, o); });
        // the body's own inverse bind matrices for each bone (heads and bodies share BO3's bind space, so the head's
        // vertices sit right with them; the head rig's own re-bound frames left the face turned backwards, user)
        let bodySkin = null; const inv = new Map();
        t.traverse(o => { if (!o.isSkinnedMesh) return; bodySkin ??= o; o.skeleton.bones.forEach((b, k) => { if (!inv.has(b)) inv.set(b, o.skeleton.boneInverses[k]); }); });
        const h = cloneSkinned(head), meshes = []; h.updateMatrixWorld(true); h.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
        // head space (its j_spine4 at the origin) -> the body's bind space: body j4 x inverse(head j4)
        const toBody = j4.get(body).clone().multiply(h.getObjectByName('j_spine4').matrixWorld.clone().invert());
        for (const m of meshes) {
          m.geometry = m.geometry.clone().applyMatrix4(toBody.clone().multiply(m.matrixWorld));
          m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1);
          const mapped = m.skeleton.bones.map(b => bones.get(b.name) ?? bones.get('j_head'));
          m.bind(new THREE.Skeleton(mapped, mapped.map(b => (inv.get(b) ?? new THREE.Matrix4().copy(b.matrixWorld).invert()).clone())), bodySkin.bindMatrix);
          m.userData.headMesh = true; m.removeFromParent(); t.add(m);   // dismemberment: kept when the body splits, hidden when beheaded
        }
        // blue glowing eyes (user, 2026-11-12: "give them the blue glowing eyes"; BO3's castle zombies glow orange): the
        // head rig's eyeball joints give the spots, the glow rides the body's j_head and goes with the head on a behead
        const jh = bones.get('j_head'), eyeL = h.getObjectByName('j_eyeball_le'), eyeR = h.getObjectByName('j_eyeball_ri');
        if (jh && eyeL && eyeR) { t.updateMatrixWorld(true); const glow = eyeGlow([eyeL, eyeR].map(b => b.getWorldPosition(new THREE.Vector3()).applyMatrix4(toBody)), jh); glow.userData.headMesh = true; jh.add(glow); }
        combos.push(t);
      }
    });
    e.templates = combos; e.heads = [];
    const haloSet = () => { EYE_MAT.uniforms.haloOn.value = Math.round(settings.graphics ?? 2) < 1 ? 1 : 0; }; haloSet(); onSettingsChange(haloSet);   // Low graphics has no bloom: the eyes get a drawn halo
    api.host?.on('kill', ({ enemy }) => enemy?.root?.traverse(o => { if (o.name === 'castle_zombie_eyes') o.visible = false; }));   // the eyes go out with the zombie
    // their own gib pieces for the dismemberment mod (same keys as BO1's), re-bound the same way
    const KEYS = { upclean: 'upclean', lowclean: 'lowclean', behead: 'behead', larmoff_1: 'larmoff', rarmoff_1: 'rarmoff', llegoff_1: 'llegoff', rlegoff_1: 'rlegoff', legsoff_1: 'blegsoff' };
    const sets = (window.kino.gibSets ??= {});
    await Promise.all([1, 2].map(k => Promise.all(Object.entries(KEYS).map(async ([key, g]) => [key, await Z(`c_zom_der_zombie_body${k}_g_${g}`)])).then(list => {
      // a gib piece wears its body's own materials (2026-11-12: each of the 16 files carried its own copy of the body
      // textures, now 16 px stand-ins in the files; one set of full-size textures on the GPU instead of 17). The neck stump
      // of a beheaded body is drawn with head 1's skin, so the heads' materials are in the table too
      const own = new Map(); for (const src of [bodies[k - 1], ...heads]) src?.traverse(o => { if (o.isMesh && o.material?.name && !own.has(o.material.name)) own.set(o.material.name, o.material); });
      const set = {}; for (const [key, m] of list) if (m) { rebindTo(m, ref); m.traverse(o => { const n = o.isMesh && o.material?.name; if (!n) return; if (own.has(n)) o.material = own.get(n); else own.set(n, o.material); }); set[key] = m; }   /* the stump and torn-edge materials are shared by the set's pieces the same way */
      sets['castle' + k] = set;
    })));
  });
}
// A zombie's eye glow: one additive mesh for both eyes, a shallow dome over each that fades to nothing at its rim (no
// texture, no billboard: one draw a zombie, and the bloom spreads it). Past about 300 units the vertex shader grows each
// dome about its eye (up to 3x), so the pair still reads as two points across a courtyard instead of dropping under a
// pixel. Its own small program, built at load with the zombie templates. `eyes` are in the template's world space.
const EYE_R = .62, EYE_D = .4, EYE_BACK = .15, EYE_COL = [.28, 1.2, 4.2], HALO_R = 2, HALO_K = .3;
const EYE_MAT = new THREE.ShaderMaterial({
  name: 'castle_zombie_eyes', vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { grow: { value: .0019 / EYE_R }, haloOn: { value: 0 } },
  vertexShader: 'attribute vec3 eye; attribute vec3 halo; uniform float grow, haloOn; varying vec3 vCol; varying float vR;\nvoid main() {\n  vec4 c = modelViewMatrix * vec4(eye, 1.0), p = modelViewMatrix * vec4(position, 1.0);\n  float g = clamp(-c.z * grow, 1.0, 3.0);\n  p.xyz = mix(c.xyz + (p.xyz - c.xyz) * g, c.xyz + vec3(halo.xy * g * haloOn, 0.4), halo.z);\n  vCol = color * mix(1.0, haloOn, halo.z); vR = length(halo.xy) / ' + HALO_R.toFixed(2) + '; gl_Position = projectionMatrix * p;\n}',
  fragmentShader: 'varying vec3 vCol; varying float vR;\nvoid main() {\n  float f = 1.0 - vR;\n  gl_FragColor = vec4(vCol * f * f * f, 1.0);\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}'
});
function eyeGlow(eyes, head) {
  const hp = head.getWorldPosition(new THREE.Vector3()), f = eyes[0].clone().add(eyes[1]).multiplyScalar(.5).sub(hp).setY(0).normalize(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3().crossVectors(f, up);
  const RINGS = [[0, 1], [.42, .78], [.9, .22], [Math.PI / 2, 0]], SEG = 10, toHead = head.matrixWorld.clone().invert(), pos = [], col = [], mid = [], halo = [], idx = [];
  for (const e of eyes) {
    const base = pos.length / 3, c = e.clone().addScaledVector(f, EYE_BACK), cl = c.clone().applyMatrix4(toHead);
    for (const [th, k] of RINGS) for (let s = 0; s < SEG; s++) {
      const ph = s / SEG * Math.PI * 2, p = c.clone().addScaledVector(f, EYE_D * Math.cos(th)).addScaledVector(side, Math.cos(ph) * EYE_R * Math.sin(th)).addScaledVector(up, Math.sin(ph) * EYE_R * Math.sin(th)).applyMatrix4(toHead);
      pos.push(p.x, p.y, p.z); col.push(EYE_COL[0] * k, EYE_COL[1] * k, EYE_COL[2] * k); mid.push(cl.x, cl.y, cl.z); halo.push(0, 0, 0);
    }
    for (let r = 0; r < RINGS.length - 1; r++) for (let s = 0; s < SEG; s++) { const a = base + r * SEG + s, b = base + r * SEG + (s + 1) % SEG; idx.push(a, a + SEG, b, b, a + SEG, b + SEG); }
    // the soft halo that stands in for the bloom on Low graphics: a fan facing the camera (placed in the shader), off unless `haloOn`
    const hb = pos.length / 3;
    for (let s = -1; s < SEG; s++) { const ph = s / SEG * Math.PI * 2, k = HALO_K; pos.push(cl.x, cl.y, cl.z); mid.push(cl.x, cl.y, cl.z); col.push(EYE_COL[0] * k, EYE_COL[1] * k, EYE_COL[2] * k); halo.push(s < 0 ? 0 : Math.cos(ph) * HALO_R, s < 0 ? 0 : Math.sin(ph) * HALO_R, 1); }
    for (let s = 0; s < SEG; s++) idx.push(hb, hb + 1 + s, hb + 1 + (s + 1) % SEG);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('eye', new THREE.Float32BufferAttribute(mid, 3)); g.setAttribute('halo', new THREE.Float32BufferAttribute(halo, 3)); g.setIndex(idx);
  g.computeBoundingSphere(); g.boundingSphere.radius += HALO_R * 3;   // the grown domes stay inside the culling sphere
  const m = new THREE.Mesh(g, EYE_MAT); m.name = 'castle_zombie_eyes'; m.castShadow = m.receiveShadow = false; m.renderOrder = 3;
  return m;
}
const moveNode = (o, p) => { o.position.copy(o.parent ? o.parent.worldToLocal(p.clone()) : p); o.updateMatrix(); o.updateMatrixWorld(true); };

// ---- The gondola (zm_castle_tram.gsc). Car 1 starts docked and leaves 12 s in while car 2 comes up from the bottom.
// A fuse (one at the station at the start; zombies drop more, one on the ground at a time) put in the console calls
// car 2: it docks (8 s), the gates open and it leaves a power-up (a Ray Gun 1 time in 100 from round 5; fire sale or
// 500 bonus points 1 in 5 from round 5; otherwise double points, insta-kill, max ammo or, from round 5, a nuke). Once
// it's taken (or gone) and nobody is inside, the car goes back (16 s), then 8 s of cooldown.
const FUSE_DROP = .025, FUSE_PICKUP = 48;
// Co-op: the host runs the phases and the rewards (its state goes to everyone 5 times a second); the fuse is one
// player's at a time (picked up and used through events); the car waits for every player to be out.
function setupGondola(api) {
  const { world, session, host, player, toast, announce, audio, sync } = api, root = world.root;
  const car1 = rig(root, 'TRAM01'), car2 = rig(root, 'TRAM02');
  const drop = at(root, 'CASTLE_TRAMDROP'), tokenAt = at(root, 'CASTLE_TRAMTOKEN'), inside = at(root, 'CASTLE_TRAMINSIDE'), lever = at(root, 'CASTLE_TRAMLEVER');
  if (!car1 || !car2 || !drop || !lever) { console.warn('[der-eisendrache] gondola pieces missing (rebuild the map)'); return null; }
  // GLTFLoader makes repeated node names unique (CASTLE_TRAMGATE, CASTLE_TRAMGATE_1...): match by prefix. Each gate also
  // collides (a scripted mover following it: shut it blocks the platform edge, as BO3's tram_clip; open it's out of the way)
  const gates = []; root.traverse(o => { if (/^CASTLE_TRAMGATE(_\d+)?$/.test(o.name) && o.userData.open) gates.push({ o, shut: o.getWorldPosition(new THREE.Vector3()), open: new THREE.Vector3(...o.userData.open) }); });
  for (const g of gates) { const meshes = []; g.o.updateMatrixWorld(true); g.o.traverse(c => { if (c.isMesh) meshes.push(c); }); g.col = world.addScriptedMover?.(meshes, { exact: true }); }
  // the fuse: a glowing cylinder (BO3's fuse model wasn't exported)
  const fuseMesh = new THREE.Group();
  fuseMesh.add(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 14, 12), new THREE.MeshStandardMaterial({ color: 0x8a6a3a, metalness: .6, roughness: .4 })));
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 10, 12), new THREE.MeshBasicMaterial({ color: 0x66ccff })); glow.scale.set(1.05, 1, 1.05); fuseMesh.add(glow);
  fuseMesh.rotation.z = Math.PI / 2; fuseMesh.visible = false; api.scene.add(fuseMesh);
  let carBox = null;
  const st = { phase: 'intro', t0: 0, fuseOnGround: false, held: false, heldBy: null, item: null, gate: 0, ray: false, caller: null };
  const phase = (p) => { if (!sync.isHost) return; st.phase = p; st.t0 = session.time; };   // the host decides
  sync.shared('gondola', () => ({ phase: st.phase, t: session.time - st.t0, started: !!st.started, fuse: st.fuseOnGround ? sync.a(fuseMesh.position) : null, heldBy: st.heldBy }), s => {
    if (s.phase !== st.phase || Math.abs(session.time - s.t - st.t0) > .5) { st.phase = s.phase; st.t0 = session.time - s.t; }
    st.started = s.started; st.heldBy = s.heldBy; st.held = s.heldBy === sync.me;
    if (s.fuse) { if (!st.fuseOnGround) { fuseMesh.position.copy(sync.v(s.fuse)); fuseMesh.visible = true; st.fuseOnGround = true; } } else if (st.fuseOnGround) { fuseMesh.visible = false; st.fuseOnGround = false; }
  });
  sync.on('fusePick', (d, ctx) => { if (!st.fuseOnGround) return; fuseMesh.visible = false; st.fuseOnGround = false; st.heldBy = ctx.by; st.held = ctx.mine; if (ctx.mine) { audio?.play?.('powerup'); toast?.('Fuse · take it to the gondola console', 3); } });
  sync.on('gondolaCall', (d, ctx) => { if (busy() || st.heldBy !== ctx.by) return; st.heldBy = null; st.held = false; st.caller = ctx.by; if (ctx.mine) { audio?.play?.('buy'); toast?.('Gondola called', 2); } phase('arriving'); if (!sync.isHost) { st.phase = 'arriving'; st.t0 = session.time; } });
  const placeFuse = p => { fuseMesh.position.copy(p).y += 30; fuseMesh.visible = true; st.fuseOnGround = true; };
  const reset = () => {
    Object.assign(st, { phase: 'intro', t0: 0, fuseOnGround: false, held: false, heldBy: null, item: null, gate: 0, started: false, caller: null });
    fuseMesh.visible = false; car1.pose('called_a', 99); car2.pose('start', 0); setGates(0);
  };
  const setGates = k => { st.gate = k; for (const g of gates) { const p = g.shut.clone().lerp(g.open, k); moveNode(g.o, p); g.col?.move(p.sub(g.shut)); } };
  function reward() {   // the host: for whoever called it
    const r = Math.floor(Math.random() * 100), round = session.round ?? 1, to = st.caller ?? sync.me;
    if (r === 1 && round >= 5) { sync.act('give', { to, weapon: 'ray_gun_zm' }); announce?.('THE GONDOLA', 'RAY GUN', 3); return null; }
    if (r <= 20 && round >= 5) {
      if (Math.random() < .5) return api.powerups?.spawn('fire_sale', drop);
      sync.act('points', { to, n: 500 }); sync.act('msg', { to, text: 'Gondola · +500 bonus points' }); return null;
    }
    const pool = ['double_points', 'insta_kill', 'full_ammo', ...(round >= 5 ? ['nuke'] : [])];
    return api.powerups?.spawn(pool[Math.floor(Math.random() * pool.length)], drop);
  }
  const busy = () => st.phase !== 'idle';
  world.addInteraction({
    position: lever,
    text: () => st.phase === 'intro' ? 'The gondola is arriving' : st.phase === 'docked' ? 'The gondola is docked' : st.phase === 'cooldown' ? 'The gondola is cooling down'
      : busy() ? 'The gondola is moving' : st.held ? 'Use the fuse to call the gondola' : 'Requires a fuse',
    use() {
      if (busy() || !st.held) return false;
      sync.act('gondolaCall'); return true;
    },
  });
  host.on('kill', ({ enemy }) => {   // the host's zombies drop fuses
    if (!sync.isHost || st.fuseOnGround || st.heldBy || Math.random() > FUSE_DROP || !enemy?.root) return;
    placeFuse(enemy.root.position.clone());
  });
  let picking = false;
  host.on('update', () => {
    const t = session.time - st.t0;
    if (fuseMesh.visible) {
      fuseMesh.rotation.y += .03; fuseMesh.position.y += Math.sin(session.time * 3) * .05;
      const feet = player.getFeetPosition();
      const near = Math.hypot(feet.x - fuseMesh.position.x, feet.z - fuseMesh.position.z) < FUSE_PICKUP && Math.abs(feet.y + 30 - fuseMesh.position.y) < 80;
      if (near && !picking) sync.act('fusePick');
      picking = near;
    }
    switch (st.phase) {
      case 'intro':
        if (!st.started) { if (!sync.isHost) return; st.started = true; st.t0 = session.time; if (tokenAt) placeFuse(tokenAt); return; }   // the first fuse waits at the station
        if (t < 12) return;
        car1.pose('return_a', t - 12); car2.pose('start', t - 12);
        if (t - 12 >= Math.max(car1.length('return_a'), car2.length('start'))) phase('cooldown');
        return;
      case 'arriving':
        car2.pose('called_a', t); car1.pose('called_b', t);
        if (t >= car2.length('called_a') && sync.isHost) { phase('docked'); st.item = reward(); }
        return;
      case 'docked': {
        if (st.gate < 1) setGates(Math.min(1, t / 1.5));
        const items = api.powerups?.items ?? [];
        // nobody in the car (its whole docked box, as BO3's docked_tram_car_interior volume; every player, zombies too)
        const box = carBox?.(), occupied = p => box ? box.containsPoint(p) : p.distanceTo(inside) < 90;
        const away = !inside || (!sync.players().some(q => occupied(q.pos.clone().setY(q.pos.y + 30))) && !(api.enemies?.list ?? []).some(z => occupied(z.root.position.clone().setY(z.root.position.y + 30))));
        if (t > 2 && (!st.item || !items.includes(st.item)) && away) phase('leaving');
        return;
      }
      case 'leaving':
        if (st.gate > 0) setGates(Math.max(0, 1 - t / .5));
        car2.pose('return_a', t); car1.pose('return_b', t);
        if (t >= car2.length('return_a')) phase('cooldown');
        return;
      case 'cooldown':
        if (t >= 8) phase('idle');
        return;
    }
  });
  host.on('reset', reset);
  reset();
  // Collision for the cars (user: players should be able to stand in them): their meshes as posed now (the doors left
  // out: they open while docked), moved each frame by their tag_origin bone's offset (the swing isn't followed)
  const carCol = [car1, car2].map(c => {
    if (!world.addScriptedMover) return null;
    c.pose('called_a', 99);   // built in the docked pose (the cars tilt on the cable elsewhere; only docked do players get in)
    // floor, walls and windows; not the doors (they open while docked) nor the bits that wedged the player (decals,
    // snow, icicles, lights, the roof's cable gear above the cabin)
    const meshes = []; c.node.traverse(o => { if (!o.isMesh || /decal|snow|icicle|ice|light|bulb|roller|rubber|wheel|cable/i.test([o.material].flat()[0]?.name ?? '')) return; for (let p = o; p && p !== c.node; p = p.parent) if (/door|wheel/i.test(p.name)) return; meshes.push(o); });
    const ref = c.node.getObjectByName(c.node.name + '_tag_origin') ?? c.node.children[0];
    const m = world.addScriptedMover(meshes, { exact: true });
    const out = m && ref ? { m, ref, base: ref.getWorldPosition(new THREE.Vector3()) } : null;
    return out;
  }).filter(Boolean);
  reset();   // back to the starting poses
  const v = new THREE.Vector3();
  host.on('update', () => { for (const c of carCol) c.m.move(c.ref.getWorldPosition(v).sub(c.base)); });
  // Each station (car 2's on the left, car 1's on the right) as zm_castle_tram.gsc: its gates slide to their open structs
  // while its car is docked (1.5 s; 0.5 s back). BO3's tram_clip: the gate models are low, so an invisible wall closes
  // each gate gap while the car is away; docked, a slab bridges car and platform and solid boxes stand in for the car
  // (its own panels are single-sided: from inside the collision pushed you out through them): floor, both ends, both
  // sides open only at the doors. A gate side with no floor beyond it keeps its wall. Car 1 is docked for the first 12 s.
  const box = (min, max) => { const b = new THREE.Box3(min, max), size = b.getSize(new THREE.Vector3()), geo = new THREE.BoxGeometry(size.x, size.y, size.z); geo.translate(...b.getCenter(new THREE.Vector3()).toArray()); const d = { collider: new CollisionWorld(geo), box: b, enabled: false, window: true }; world.dynamic.push(d); return d; };
  for (const c of carCol) c.m.disabled = true;
  const pGates = []; root.traverse(o => { if (/^CASTLE_PTRAMGATE(_\d+)?$/.test(o.name) && o.userData.open) pGates.push({ o, shut: o.getWorldPosition(new THREE.Vector3()), open: new THREE.Vector3(...o.userData.open) }); });
  for (const g of pGates) { const meshes = []; g.o.updateMatrixWorld(true); g.o.traverse(c => { if (c.isMesh) meshes.push(c); }); g.col = world.addScriptedMover?.(meshes, { exact: true }); }
  const carOf = name => carCol.find(c => c.ref.name.startsWith(name));
  function station(gs, car, docked, gateK) {
    if (!gs.length || !car) return () => {};
    const pairs = []; for (const g of gs) { const pr = pairs.find(p => p[0].shut.distanceTo(g.shut) < 140); if (pr) pr.push(g); else pairs.push([g]); }
    const floorY = Math.min(...gs.map(g => g.shut.y)), cb = car.m.box.clone(), carC = cb.getCenter(new THREE.Vector3());
    const walls = pairs.map(pr => { const a = pr[0].shut, b = (pr[1] ?? pr[0]).shut, lo = a.clone().min(b), hi = a.clone().max(b); lo.x -= 12; lo.z -= 12; hi.x += 12; hi.z += 12; lo.y = floorY; hi.y = floorY + 110; return box(lo, hi); });
    for (const [i, pr] of pairs.entries()) {
      const mid = pr[0].shut.clone().add((pr[1] ?? pr[0]).shut).multiplyScalar(.5), out = mid.clone().sub(carC).setY(0).normalize();
      const probe = mid.clone().addScaledVector(out, 60); probe.y = floorY + 20;
      walls[i].noFloor = !world.raycast(new THREE.Ray(probe, new THREE.Vector3(0, -1, 0)), 0, 80);
    }
    const span = new THREE.Box3(); for (const g of gs) span.expandByPoint(g.shut);
    const T = 8, H = 110, top = floorY - 6.5, door = [span.min.z - 4, span.max.z + 4], boxes = [];
    boxes.push(box(new THREE.Vector3(span.min.x - 10, floorY - 16, span.min.z - 30), new THREE.Vector3(span.max.x + 10, top, span.max.z + 30)));   // slab
    boxes.push(box(new THREE.Vector3(cb.min.x, top - 12, cb.min.z), new THREE.Vector3(cb.max.x, top, cb.max.z)));   // floor
    for (const z of [cb.min.z, cb.max.z]) boxes.push(box(new THREE.Vector3(cb.min.x, top, z - T / 2), new THREE.Vector3(cb.max.x, top + H, z + T / 2)));
    for (const x of [cb.min.x, cb.max.x]) {
      boxes.push(box(new THREE.Vector3(x - T / 2, top, cb.min.z), new THREE.Vector3(x + T / 2, top + H, door[0])));
      boxes.push(box(new THREE.Vector3(x - T / 2, top, door[1]), new THREE.Vector3(x + T / 2, top + H, cb.max.z)));
    }
    return () => { const d = docked(), k = gateK(); for (const w of walls) w.enabled = w.noFloor || !d || k < .5; for (const b of boxes) b.enabled = d; };
  }
  let pK = 1, lastT = performance.now();
  const car1Docked = () => st.phase === 'intro' && (!st.started || session.time - st.t0 < 12);
  const upd = [station(gates, carOf('CASTLE_TRAM02') ?? carCol[1], () => st.phase === 'docked', () => st.gate), station(pGates, carOf('CASTLE_TRAM01') ?? carCol[0], car1Docked, () => pK)];
  host.on('update', () => {
    const now = performance.now(), dt = Math.min(.1, (now - lastT) / 1000); lastT = now;
    const want = car1Docked() ? 1 : 0; pK = want > pK ? Math.min(1, pK + dt / 1.5) : Math.max(0, pK - dt / .5);
    for (const g of pGates) { const p = g.shut.clone().lerp(g.open, pK); moveNode(g.o, p); g.col?.move(p.sub(g.shut)); }
    for (const u of upd) u();
  });
  host.on('reset', () => { pK = 1; });
  carBox = () => { const c = carOf('CASTLE_TRAM02') ?? carCol[1]; return c ? c.m.box.clone().expandByScalar(12) : null; };
  return { state: () => ({ ...st, item: !!st.item }), giveFuse: () => { st.held = true; }, cars: () => carCol.map(c => c.m?.box).filter(Boolean) };   // cars: the docked car boxes (the snow stays out of them)
}

// ---- Landing pads (zm_castle_flingers.gsc). Switch a landing pad on (free; its model turns blue), then its launch pad
// flings whoever stands on it for 500 points along BO3's flight path (Catmull-Rom through the vehicle nodes, at their
// speeds) to the landing pad; zombies on the launch pad are thrown off (killed), as are those on the landing pad when
// you land. 15 s before the launch pad works again.
const PAD_COST = 500, PAD_COOLDOWN = 15, PAD_RADIUS = 64;
// Co-op: switching a landing pad on is a team flag; a launch is the launcher's flight, the pad's cooldown everyone's,
// and the zombies it throws off die on the host.
function setupPads(api) {
  const { world, session, host, player, toast, audio, enemies, sync } = api, root = world.root;
  const pads = [];
  root.traverse(o => {
    const m = /^CASTLE_FLINGER_(.+)$/.exec(o.name); if (!m || !o.userData.path) return;
    const flag = m[1], landing = root.getObjectByName('CASTLE_LANDING_' + flag);
    const path = o.userData.path.map(p => new THREE.Vector3(...p)), curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
    pads.push({ flag, base: o, on: root.getObjectByName('CASTLE_FLINGERON_' + flag), landing, landingOn: root.getObjectByName('CASTLE_LANDINGON_' + flag),
      volume: new THREE.Vector3(...o.userData.volume), curve, length: curve.getLength(), speeds: o.userData.speeds, spots: (landing?.userData.spots ?? []).map(p => new THREE.Vector3(...p)), readyAt: 0 });
  });
  for (const o of [...pads.flatMap(p => [p.on, p.landingOn])]) if (o) o.visible = false;
  if (!pads.length) { console.warn('[der-eisendrache] landing pads missing (rebuild the map)'); return null; }
  const active = p => session.flags.has('castle:pad:' + p.flag);
  const show = () => { for (const p of pads) { const a = active(p); if (p.on) { p.on.visible = a; p.base.visible = !a; } if (p.landingOn && p.landing) { p.landingOn.visible = a; p.landing.visible = !a; } } };
  let flight = null;
  const killNear = (c, r, ctx) => { if (!sync.isHost) return; for (const z of [...enemies.list]) if (z.root.position.distanceTo(c) < r) sync.hurt(z, 1e9, ctx, { cause: 'explosive' }); };
  const padOf = flag => pads.find(p => p.flag === flag);
  sync.on('padOn', d => { session.flags.add('castle:pad:' + d.flag); show(); });
  sync.on('padLaunch', (d, ctx) => { const p = padOf(d.flag); if (!p) return; p.readyAt = session.time + PAD_COOLDOWN; killNear(p.volume, PAD_RADIUS + 20, ctx); const f = player.getFeetPosition(), aboard = !ctx.mine && !flight && session.phase !== 'reviving' && session.phase !== 'gameover' && Math.hypot(f.x - p.volume.x, f.z - p.volume.z) < PAD_RADIUS + 50 && Math.abs(f.y - p.volume.y) < 160; if (ctx.mine || aboard) { audio?.play?.('teleport'); flight = { pad: p, d: 0 }; if (api.features) api.features.flight = true; } });
  sync.on('padLand', (d, ctx) => { const p = padOf(d.flag); if (p) killNear(p.spots[0] ?? p.curve.getPoint(1), 90, ctx); });
  for (const p of pads) {
    if (p.landing) world.addInteraction({
      position: p.landing.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 30, 0)),
      hidden: () => active(p),
      text: () => 'Activate the landing pad',
      use() { sync.act('padOn', { flag: p.flag }); audio?.play?.('buy'); toast?.('Landing pad activated', 2); return true; },
    });
    world.addInteraction({
      position: p.volume.clone(),
      hidden: () => !active(p),
      text: () => flight ? 'In flight' : session.time < p.readyAt ? 'The launch pad is recharging' : `Launch · ${PAD_COST}`,
      use() {
        if (flight || session.time < p.readyAt || !active(p)) return false;
        if (session.points < PAD_COST) { toast?.('Not enough points', 2); return false; }
        session.points -= PAD_COST; p.readyAt = session.time + PAD_COOLDOWN;
        sync.act('padLaunch', { flag: p.flag });
        return true;
      },
    });
  }
  // the flight takes the player over (custom.js prePlayer -> world.prePlayer)
  world.prePlayer = dt => {
    if (!flight) return false;
    const p = flight.pad, u = Math.min(1, flight.d / p.length), i = Math.min(p.speeds.length - 1, Math.floor(u * (p.speeds.length - 1)));
    flight.d += (p.speeds[i] ?? 1500) * dt;
    if (flight.d >= p.length) {
      const spot = p.spots[0] ?? p.curve.getPoint(1);
      player.setPosition(spot.clone().add(new THREE.Vector3(0, 2, 0))); sync.act('padLand', { flag: p.flag });
      flight = null; if (api.features) api.features.flight = false; audio?.play?.('land', .7);
      return true;
    }
    player.setPosition(p.curve.getPointAt(Math.min(1, flight.d / p.length)));
    return true;
  };
  host.on('reset', () => { flight = null; if (api.features) api.features.flight = false; for (const p of pads) p.readyAt = 0; show(); });
  show();
  return { pads: () => pads.map(p => ({ flag: p.flag, active: active(p), length: Math.round(p.length), ready: session.time >= p.readyAt })), flying: () => !!flight,
    flightPad: () => flight?.pad.flag ?? null, curves: () => pads.map(p => ({ flag: p.flag, curve: p.curve })) };   // craftables: the Ragnarok handle is caught in flight
}

// ---- Look: a bright overcast Alpine day (the engine's default lights are retuned every frame, as for The Giant) and a
// pool of warm point lights on the lit fixtures nearest the camera (CASTLE_LAMP_<n>: candles, torches, sconces, lamp
// cages... from the static models), so the castle's halls and the undercroft aren't black. More with the power on.
// The pool grows with the graphics quality (Low..Ultra 4/6/10/16): every point light is paid per pixel on every material
// (on the GTX 1660 Ti 10 cost ~5 FPS; a fast GPU barely notices), and its size is in the shaders, so it only changes with
// the setting (one recompile then). Lamps in view are picked over ones behind you, and a light fades out before it moves
// to another lamp, so lamps don't pop on and off as you walk.
// Since 2026-11-12 the lamps' light is baked (light.json + light.bin.gz, .tools/bake-map-light.mjs; lighting.md): every lamp
// lights its surroundings at any distance, through no walls, at no per-light cost, so nothing pops in. The pool is then
// only an accent on the nearest few lamps (ACCENT of a lamp's level, faded out by 900 units): specular glints and the
// fires' flicker. Without the bake files (or with ?noBake) the old full pool runs.
// 2026-11-12 (user: "snow shines really bad, insane blinding"): the lamps' baked light was 3-5 times the daylight on the
// rocket pad and burned snow and pale concrete white, with bloom on top. The bake now has a soft knee (knee .4: a lamp's
// light levels off at 2.5), the accents are weaker and fewer (each is a per-pixel light in every lit shader), the snow's
// albedo is a blue-grey instead of near white (SNOW_TINT), and the map's bloom is 1.0 (grade.js, was 1.4).
const ACCENTS_BY_QUALITY = [1, 2, 3, 4], ACCENT = .18, SNOW_TINT = [.86, .89, .96];
const POOL_BY_QUALITY = [4, 6, 10, 16], LAMP = { color: 0xffac62, bulb: 0xffd9a8, on: 3000, off: 2000, range: 620, decay: 1.4 };
const poolSize = baked => (baked ? ACCENTS_BY_QUALITY : POOL_BY_QUALITY)[Math.max(0, Math.min(3, Math.round(settings.graphics ?? 2)))];
function setupLook(api) {
  const { scene, world, session, host, camera } = api;
  metalLook(world.root);
  applyDetail(world.root);
  { const seen = new Set(); world.root?.traverse(o => { for (const m of [o.material].flat()) if (m?.color && !seen.has(m) && /snow|frost/i.test(m.name ?? '') && !/glass/i.test(m.name)) { seen.add(m); m.color.r *= SNOW_TINT[0]; m.color.g *= SNOW_TINT[1]; m.color.b *= SNOW_TINT[2]; } }); }
  const kids = scene.children;
  const ambient = kids.find(o => o.isAmbientLight), hemi = kids.find(o => o.isHemisphereLight);
  const [key, fill] = kids.filter(o => o.isDirectionalLight && !o.castShadow).sort((a, b) => b.intensity - a.intensity);
  // lamps carry extras.kind since map v=29 ('fire': candles, torches, fire pits, chandeliers; 'electric'): a fire's light
  // flickers and sits warmer; a bulb's is steady and paler
  const lamps = [], fireAt = new Map(); world.root?.traverse(o => { if (/^CASTLE_LAMP_/.test(o.name)) { const p = o.getWorldPosition(new THREE.Vector3()); lamps.push(p); if (o.userData.kind !== 'electric') fireAt.set(p, Math.random() * 6.2832); if (!o.children.length) o.visible = false; } });   // (empty marker nodes hidden once read: the renderer walked 359 of them a frame)
  const pool = []; let baked = null;
  const resize = () => {
    const n = Math.min(poolSize(baked), lamps.length);
    while (pool.length > n) pool.pop().removeFromParent();
    while (pool.length < n) { const l = new THREE.PointLight(LAMP.color, 0, LAMP.range, LAMP.decay); l.position.set(0, -1e5, 0); Object.assign(l.userData, { fire: null, lamp: null, level: 0 }); scene.add(l); pool.push(l); }
    timer = 0;
  };
  // The lights are made once the bake has (or hasn't) loaded, and setup() waits for that (2026-11-12): left on
  // host.pending it landed after the engine's "Optimizing the map" compile, so every map program was built there without
  // the bake and the lights, thrown away, and built again in the warm-up.
  let timer = 0;
  // 2026-11-12 (user: "everything in DE is WAY too dark"): knee .4 halved every room, not just the snow by the lamps. The
  // bake is now made from the game's own lights (.tools/bo3_ff_lights.py) with the glare held down in the data (its
  // outdoor cap), so the knee is only a trim (.1), and the light left indoors is stronger and cool (the game's blue
  // shadows against warm lamps) instead of a dim warm grey.
  const ready = loadMapLight(api, { skyFloor: .55, indoor: [.85, .95, 1.18], sunFloor: .12, strength: 1, powerOff: .7, knee: .1 }).catch(() => null).then(light => { baked = light; resize(); });
  onSettingsChange((_, k) => { if (k === 'graphics' || k === null) resize(); });   // (a no-op until the bake has answered: the pool is empty then)
  // the sky: BO3's skybox model isn't exported (a flat grey background showed through the castle's breaches): a dome at
  // the far plane with an overcast gradient, a soft sun glow and drifting cloud bands; the fog takes its horizon colour
  const HORIZON = new THREE.Color(0xd9dfe6);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x6f86a6) }, horizon: { value: HORIZON }, bottom: { value: new THREE.Color(0xaeb6bf) }, sunDir: { value: new THREE.Vector3(.45, .55, .3).normalize() }, time: { value: 0 } },
    vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform vec3 top, horizon, bottom, sunDir; uniform float time; varying vec3 vDir;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int k = 0; k < 5; k++) { v += a * n(p); p = m * p; a *= 0.5; } return v; }   // rotated octaves: no grid-aligned blocks
      void main(){
        vec3 d = normalize(vDir); float y = d.y;
        vec3 c = y > 0.0 ? mix(horizon, top, pow(min(1.0, y * 1.6), 0.7)) : mix(horizon, bottom, min(1.0, -y * 4.0));
        float s = max(0.0, dot(d, sunDir)); c += vec3(1.0, 0.94, 0.82) * (pow(s, 48.0) * 0.6 + pow(s, 6.0) * 0.12);
        if (y > 0.0) { vec2 uv = d.xz / (y + 0.35) * 1.2 + vec2(time * 0.004, time * 0.002);
          float cl = smoothstep(0.42, 0.78, fbm(uv)) * smoothstep(0.02, 0.3, y);
          c = mix(c, vec3(0.92, 0.93, 0.95), cl * 0.45); }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = -1000; sky.scale.setScalar(1000); scene.add(sky);
  // BO3's own skybox (skybox_zm_castle: the moonlit Alps; sky/ in the map folder, git-ignored, exported with Greyhound):
  // its panorama is stored dim (BO3 brightens it in game), so it's drawn at SKY_GAIN; the procedural dome stays as the
  // fallback. The fog then takes a colour from the panorama's horizon.
  const SKY_GAIN = 3.4, FOG = 0x4f5e78, dir = world.entry?.dir ?? 'mods/maps/der-eisendrache/';
  if (scene.fog) scene.fog.density = Math.max(scene.fog.density, .00023);   // BO3's valley haze (the map entry's .00018 read thin)
  // sampled per pixel by view direction on the sky sphere (BO3's 96-vertex box interpolated its UVs linearly and warped
  // it, user; an equirectangular scene.background turned every map material white here)
  if (!/[?&]noSky/.test(location.search)) new THREE.TextureLoader().loadAsync(dir + 'sky/skybox.webp').then(tex => {
    tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.wrapS = THREE.RepeatWrapping;
    sky.material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { map: { value: tex }, gain: { value: SKY_GAIN }, haze: { value: new THREE.Color(FOG) } },
      vertexShader: sky.material.vertexShader,
      fragmentShader: `uniform sampler2D map; uniform float gain; uniform vec3 haze; varying vec3 vDir;
        void main(){ vec3 d = normalize(vDir); vec2 uv = vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.1415927);
          // the panorama's horizon band is a mirrored strip of painted peaks with black cut-outs (BO3 draws its vista
          // models over it; here it showed as a ring of upside-down blue mountains, 2026-10-17): the real vista models
          // stand at the horizon, so below ~10° the sky fades into the fog's haze
          vec3 c = texture2D(map, uv).rgb * gain; float band = smoothstep(0.55, 0.69, uv.y);
          c = mix(haze, mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))), 0.25), band);   // a little less saturated: BO3's storm sky is grey-blue
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    if (scene.fog) scene.fog.color.set(FOG); scene.background = new THREE.Color(FOG);
  }).catch(() => {});
  let skyModel = null;
  if (scene.fog) scene.fog.color.copy(HORIZON);
  scene.background = HORIZON.clone();
  let underW = 0, gravLv = 0;
  const UNDER = new THREE.Box3(new THREE.Vector3(-1900, 0, -3100), new THREE.Vector3(320, 620, -1650));   // the pyramid room and its passages
  const IN_BASE = [.85 * .55, .95 * .55, 1.18 * .55], IN_WARM = [1.0 * .34, .88 * .34, .72 * .34], IN_GRAV = [.7 * .62, .95 * .62, 1.45 * .62], TINT_WARM = [.98, .95, .92];
  let under = 0, tint0 = null, tintW = 0;
  let last = performance.now();
  host.on('update', () => {
    const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
    sky.position.copy(camera.position); if (sky.material.uniforms.time) sky.material.uniforms.time.value += dt; skyModel?.position.copy(camera.position);
    // BO3's castle sits under a grey-blue storm sky: cool, slightly dimmer daylight than before (2026-10-17; it read as
    // bright white noon under a night sky), the warmth coming from the lamp pool and the flames
    if (ambient) { ambient.color.setHex(0x8e9db6); ambient.intensity = .8; }
    if (hemi) { hemi.color.setHex(0xc3d0e4); hemi.groundColor.setHex(0x4c4a48); hemi.intensity = 1.0; }
    if (key) { key.color.setHex(0xe9eef7); key.intensity = baked ? 1.45 : 1.25; key.position.set(.45, 1, .3); }   // (baked: daylight only lands where the sky reaches)
    if (fill) { fill.color.setHex(0x74889f); fill.intensity = .4; }
    // The undercroft (user, 2026-11-12: "big fan of the blue lighting in the underground pyramid room, but that should
    // only be when anti gravity is on"). The blue was the map-wide cool indoor ambient plus the grade's blue shadows,
    // not the low gravity. With the camera in the undercroft the indoor ambient is now a dim warm one (the room's own
    // lights in BO3's data are warm lamps and fire spots, with four small blue ones at the pyramid) and the shadows are
    // neutral; while the gravity is low (lowgrav.level, 0..1) it turns to the blue. Uniforms only: nothing recompiles.
    if (baked?.uniforms?.mvIndoor) {
      under += ((UNDER.containsPoint(camera.position) ? 1 : 0) - under) * Math.min(1, dt * 1.5);
      const lv = window.kino?.castle?.lowgrav?.level?.() ?? 0, w = under * (1 - lv), g = under * lv, mix = (i, a0, a1, a2) => a0[i] + (a1[i] - a0[i]) * w + (a2[i] - a0[i]) * g;
      baked.uniforms.mvIndoor.value.set(mix(0, IN_BASE, IN_WARM, IN_GRAV), mix(1, IN_BASE, IN_WARM, IN_GRAV), mix(2, IN_BASE, IN_WARM, IN_GRAV));
      // The room's blue ceiling lights (on all the time in BO3) are baked into the volume's powered set there, with a dim
      // warm copy in the always set (bake-map-light.mjs `gated`): in the undercroft that set follows the gravity.
      underW = under; gravLv = lv; baked.power ??= base => base + (gravLv - base) * underW;
      const post = window.kino?.post, cur = post?.get?.();
      if (cur?.shadowTint) {
        if (!tintW) { tint0 ??= [1, 1, 1]; for (let i = 0; i < 3; i++) tint0[i] = cur.shadowTint[i]; }   // (untouched by us: follow the Film look setting)
        if (Math.abs(w - tintW) > .02 || (w === 0) !== (tintW === 0)) { tintW = w < .005 ? 0 : w; post.set({ shadowTint: tint0.map((v, i) => v + (TINT_WARM[i] - v) * tintW) }); }
      }
    }
    if ((timer -= dt) <= 0 && pool.length) {
      timer = .25;
      // score: distance, with lamps behind the camera counted as 2.2x as far (they light less of what you see), and a lit
      // lamp as 0.8x (so one on the edge of the budget doesn't flick in and out)
      const eye = camera.position, fwd = camera.getWorldDirection(new THREE.Vector3()), to = new THREE.Vector3();
      const lit = new Set(pool.map(l => !l.userData.leaving && l.userData.lamp).filter(Boolean));
      const pick = new Set(lamps.map(p => { const d = p.distanceTo(eye) * (lit.has(p) ? .8 : 1); return { p, s: to.subVectors(p, eye).dot(fwd) < -60 ? d * 2.2 : d }; }).sort((a, b) => a.s - b.s).slice(0, pool.length).map(n => n.p));
      for (const l of pool) l.userData.leaving = !!l.userData.lamp && !pick.has(l.userData.lamp);
      const open = [...pick].filter(p => !pool.some(l => l.userData.lamp === p));
      // a free light (or one that has faded out) takes the next lamp that wants one
      for (const l of pool) if (open.length && (!l.userData.lamp || (l.userData.leaving && l.userData.level < 40))) {
        const p = open.shift(); l.userData.lamp = p; l.userData.leaving = false; l.userData.level = 0; l.position.copy(p);
        l.userData.fire = fireAt.has(p) ? fireAt.get(p) : null; l.color.setHex(fireAt.has(p) ? LAMP.color : LAMP.bulb);
      }
    }
    if (timer > .24 && world.wallGuns) for (const g of world.wallGuns) g.visible = g.position.distanceToSquared(camera.position) < 1800 * 1800;
    const want = session.power ? LAMP.on : LAMP.off, T = performance.now() / 1000;
    for (const l of pool) {
      // with the bake an accent also fades with its distance from the camera (gone by 900 units)
      const goal = l.userData.lamp && !l.userData.leaving ? baked ? want * ACCENT * Math.min(1, Math.max(0, 1.5 - l.position.distanceTo(camera.position) / 600)) : want : 0;
      l.userData.level += (goal - l.userData.level) * Math.min(1, dt * (goal ? 2.5 : 5));
      const f = l.userData.fire; l.intensity = l.userData.level * (f == null ? 1 : fireFlicker(T, f) * 1.08);   // a flame's flicker (the curve the flames themselves use)
    }
  });
  return ready;
}

// ---- Pack-a-Punch (zm_castle_pap_quest.gsc). The machine starts hidden (the PAP marker is BO3's storage spot under the
// map). Activate two of its three spots (undercroft, rocket pad, roof: CASTLE_PAPTP_<spot>; their scattered parts,
// CASTLE_PAPPART_<spot>, fly off); it re-forms at the third (CASTLE_PAPLOC_<spot>) once you look at it from within 400.
// After its first use it moves on to the next spot every 2-3 rounds (at the end of a round, never mid-upgrade).
const PAP_ORDER = ['under', 'rocket', 'roof'], PAP_NAME = { under: 'the undercroft', rocket: 'the rocket pad', roof: 'the rooftop' };
// Co-op: each step is an event (anyone's look re-forms it); the host picks when it moves on.
function setupPap(api) {
  const { world, session, host, player, camera, toast, announce, audio, sync, scene } = api, root = world.root;
  const locs = {}, tps = {}, parts = {};
  for (const k of PAP_ORDER) {
    const l = root.getObjectByName('CASTLE_PAPLOC_' + k), t = root.getObjectByName('CASTLE_PAPTP_' + k);
    if (l) locs[k] = { pos: l.getWorldPosition(new THREE.Vector3()), yaw: l.userData.yaw ?? 0 };
    if (t) tps[k] = t.getWorldPosition(new THREE.Vector3());
    parts[k] = []; root.traverse(o => { if (new RegExp('^CASTLE_PAPPART_' + k + '(_\\d+)?$').test(o.name)) parts[k].push(o); });
  }
  if (Object.keys(locs).length < 3 || !world.movePap) { console.warn('[der-eisendrache] Pack-a-Punch spots missing (rebuild the map)'); return null; }
  const st = { active: new Set(), reformAt: null, reformed: false, at: null, used: false, nextMove: 0 };
  const showParts = (k, v) => { for (const o of parts[k]) o.visible = v; };
  // The map's own machine (2026-11-12, user: "its not using the pack a punch machine from DE"): BO3's
  // p7_fxanim_zm_castle_pap_mod with its roller clips (.tools/build_castle_panzer.py pap; pap/, git-ignored) stands in
  // for the generic BO1 one, which stays hidden. Its mouth (the rollers) faces +Z and its base is 15 above its origin,
  // which is where the map's spots are; the prompt and the gun being upgraded move out to the mouth (MOUTH), the gun
  // lying across it. Without the files (or with ?noPapModel) the generic machine is used as before.
  const own = { holder: null, rig: null, was: false, ejected: false }, MOUTH = new THREE.Vector3(0, 62, 38), UP = new THREE.Vector3(0, 1, 0);
  const machineVisible = v => { if (own.holder) own.holder.visible = v; if (world.papMachine) world.papMachine.visible = v && !own.holder; };
  const reset = () => {
    Object.assign(st, { active: new Set(), reformAt: null, reformed: false, at: null, used: false, nextMove: 0 });
    for (const k of PAP_ORDER) showParts(k, true);
    world.papLocked = true; world.papLockedText = 'Pack-a-Punch hasn\'t re-formed';
  };
  const place = k => { st.at = k; world.movePap(locs[k].pos, locs[k].yaw); machineVisible(true);
    const h = own.holder; if (!h) return;
    // BO3 places this model at the spot's own yaw (its scattered parts stand that way: 135, 165, 0 degrees), which puts the
    // mouth (+Z) toward the spot's activation point about 100 out; the +90 the generic machine needs turned its side to you
    const ry = locs[k].yaw, p = MOUTH.clone().applyAxisAngle(UP, ry).add(locs[k].pos);
    h.position.copy(locs[k].pos); h.rotation.y = ry; h.updateMatrix(); h.updateMatrixWorld(true);
    const it = world.interactions.find(i => i.kind === 'pap'), ent = world.data.entities.find(e => e.id === 'custom_pap');
    if (it) it.position.copy(p); if (ent) ent.position = p.toArray();
    own.rig.play('poweron', false, 1, 0);
  };
  // BO3 gives the rocks no colour map of their own (only the pebble tile); their carvings are only in the per-rock normal
  // maps, which barely show under the map's soft light, so the carved walls also darken the colour (slope of the normal)
  const ROCK_CARVE = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n#ifdef USE_NORMALMAP\n{vec3 cv=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;diffuseColor.rgb*=mix(.35,1.,smoothstep(.5,.96,cv.z));}\n#endif'); };
  const PAP_URL = new URL('pap/', import.meta.url).href;
  const ownReady = /[?&]noPapModel/.test(location.search) ? null : Promise.all([loadModel(PAP_URL + 'pap.glb').catch(() => null), fetch(PAP_URL + 'anims.json').then(r => r.json()).catch(() => null)]).then(async ([model, index]) => {
    if (!model || !index) return;
    const m = cloneSkinned(model), holder = new THREE.Group(), rig = new Rig(m);
    m.traverse(o => { if (o.isBone) o.userData.bindPosition = o.position.clone(); if (!o.isMesh) return; o.frustumCulled = false; o.castShadow = o.receiveShadow = false;
      // the rocks share one tiling pebble map stretched once over each piece (a tile every 80 units): three tiles instead
      if (/packapunch_rock/i.test(o.material.name ?? '') && o.material.map) { o.material.map.repeat.set(3, 3); o.material.onBeforeCompile = ROCK_CARVE; o.material.customProgramCacheKey = () => 'papRock'; }
      // the gems glow by themselves (their own colour map as the glow)
      if (/gemstone/i.test(o.material.name ?? '')) { o.material = o.material.clone(); o.material.emissiveMap = o.material.map; o.material.emissive.setHex(0xffffff); o.material.emissiveIntensity = 1.6; } });
    await Promise.all(Object.keys(index).map(async k => { const d = await loadAnimation(PAP_URL + 'anims/' + k + '.json').catch(() => null); if (d) rig.add(k, d); }));
    holder.add(m); holder.visible = false; scene.add(holder); host.warmObjects?.push(holder);
    own.holder = holder; own.rig = rig; if (world.papMachine) world.papMachine.visible = false;
    if (st.at) place(st.at);
  });
  sync.on('papAct', d => { const k = d.k; if (st.active.has(k) || st.reformAt != null) return;
      st.active.add(k); showParts(k, false); audio?.play?.('teleport', .6);
      if (st.active.size >= 2) {
        st.reformAt = PAP_ORDER.find(x => !st.active.has(x));
        announce?.('PACK-A-PUNCH', `RE-FORMING AT ${PAP_NAME[st.reformAt].toUpperCase()}`, 4);
      } else toast?.('Pack-a-Punch part sent away · one more', 3);
  });
  sync.on('papReform', () => { if (st.reformed || !st.reformAt) return; st.reformed = true; showParts(st.reformAt, false); place(st.reformAt); world.papLocked = false; audio?.play?.('teleport'); announce?.('PACK-A-PUNCH', 'RE-FORMED', 3); });
  sync.on('papUsed', (d, ctx) => { if (st.used) return; st.used = true; st.nextMove = (session.round ?? 1) + 2 + Math.floor(ctx.rand() * 2); });
  sync.on('papMove', (d, ctx) => { place(d.k); st.nextMove = (session.round ?? 1) + 2 + Math.floor(ctx.rand() * 2); toast?.(`Pack-a-Punch moved to ${PAP_NAME[d.k]}`, 4); });
  for (const k of PAP_ORDER) if (tps[k]) world.addInteraction({
    position: tps[k],
    hidden: () => st.active.has(k) || st.reformAt != null,
    text: () => 'Activate the Pack-a-Punch',
    use() { sync.act('papAct', { k }); return true; },
  });
  let reformAsked = false;
  const look = new THREE.Vector3(), to = new THREE.Vector3();
  host.on('update', dt => {
    if (!st.reformed) machineVisible(false);
    if (own.holder) {
      if (world.papMachine?.visible) world.papMachine.visible = false;   // (it loads on its own time)
      // the rollers: they take the gun in (4 s, the upgrade takes 4.35), push it back out when it's ready, then rest
      const pk = session.pack, on = !!pk, done = on && session.time >= pk.readyAt;
      if (on && !own.was) { own.rig.play('working_take_gun', false, 1, .1); own.ejected = false; }
      if (done && !own.ejected) { own.ejected = true; own.rig.play('working_eject_gun', false, 1, .1); }
      own.was = on;
      if (own.holder.visible) own.rig.update(typeof dt === 'number' ? dt : 1 / 60);
      const gun = api.features?.packMesh; if (gun) gun.rotation.y = own.holder.rotation.y;   // (world models lie along X)
    }
    if (st.reformAt && !st.reformed) {
      const l = locs[st.reformAt], feet = player.getFeetPosition();
      camera.getWorldDirection(look); to.copy(l.pos).add(new THREE.Vector3(0, 50, 0)).sub(camera.position).normalize();
      if (feet.distanceTo(l.pos) < 400 && look.dot(to) > Math.cos(Math.PI / 4) && !reformAsked) { reformAsked = true; sync.act('papReform'); }
    }
    if (st.reformed && !st.used && session.pack && !st.usedAsked) { st.usedAsked = true; sync.act('papUsed'); }
  });
  host.on('roundEnd', () => {   // the host moves it (not while anyone's weapon is in it: its own; teammates' aren't known here)
    if (!sync.isHost || !st.used || session.pack || (session.round ?? 0) < st.nextMove) return;
    sync.act('papMove', { k: PAP_ORDER[(PAP_ORDER.indexOf(st.at) + 1) % 3] });
  });
  host.on('reset', () => { reset(); reformAsked = false; st.usedAsked = false; own.was = own.ejected = false; });
  reset();
  return { ready: ownReady, model: () => own.holder, state: () => ({ active: [...st.active], reformAt: st.reformAt, reformed: st.reformed, at: st.at, nextMove: st.nextMove }) };
}

// ---- The rocket pad: its zones open once someone has taken the teleporter (castle_teleporter_used)
function setupRocketPad({ world, session, host, player, sync }) {
  const tp = world.teleporters?.find(t => t.name === 'rocketpad'), dest = tp?.to?.position;
  if (!dest) { console.warn('[der-eisendrache] rocket pad teleporter missing (rebuild the map)'); return; }
  host.on('update', () => { if (!session.flags.has('castle:flag:castleteleporterused') && player.getFeetPosition().distanceTo(dest) < 900) sync.flag('castle:flag:castleteleporterused'); });
}

// ---- The power door from the start to the undercroft (BO3: zombie_door electric_door connect_start_to_undercroft,
// trigger at (263 1632 152)). Its pieces aren't in the entity dump, so the map build has no door there and the
// passage stood open before the power (user, 2026-10-18: "the door to the temple room from spawn is open before power
// is turned on"). A copy of the map's own power gate (the courtyard-to-rooftop one) fills the opening, measured through
// the collision (x 172-348, floor 96, lintel 224, narrowest at z -1612), as an electric door: shut until the power,
// then it sinks and goes, and setDoors cuts and restores the navmesh under it like any door.
const UC_GATE = { name: 'DOOR_connectstarttoundercroft_power', min: [172, 96, -1620], max: [348, 226, -1604] };
// The castle's four debris piles are brush-only in BO3 (the pieces are script brushes the export has no model for), so the
// map builder stood a plank wall in each. The wall stays as the door's collision; what is drawn is floating debris made
// from the castle's own stone blocks, crates and boards (fx/floating-debris.js).
const DEBRIS_DOORS = ['DOOR_connectsubclocktowertocourtyard_', 'DOOR_connectcourtyardtogreathallupper_', 'DOOR_connectlowercourtyardtolivingquarters_', 'DOOR_connectarmorytoarmoryback_'];
const DEBRIS_PROPS = ['p7_zm_ctl_stone_wall_block_single_01', 'p7_zm_ctl_stone_wall_block_single_02', 'p7_crate_wood_01_med', 'p7_crate_berlin_wood_01', 'p7_boulder4_granite_test_half_a', 'p7_block_granite_test',
  'p7_barrel_vintage_wood_cloth', 'p7_debris_concrete_rubble_lg_02_no_metal_flat_edge', 'p7_debris_wood_board_2x8x64'];
function setupDebris(api) {
  const { world } = api;
  if (!world.doors || !world.root || /[?&]noDebris/.test(location.search)) return;
  const doors = [...world.doors.values()].filter(d => DEBRIS_DOORS.some(n => d.name.startsWith(n)));
  if (!doors.length) return;
  const debris = floatingDebris(api, { models: DEBRIS_PROPS });
  for (const d of doors) debris.block(d);
}

function setupUndercroftGate({ world, session }) {
  if (!world.doors || world.doors.has(UC_GATE.name)) return;
  const box = new THREE.Box3(new THREE.Vector3(...UC_GATE.min), new THREE.Vector3(...UC_GATE.max)), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const g = new THREE.Group(); g.name = 'UCGATE_start_undercroft'; g.userData.noMerge = true;   // it moves: kept out of the engine's static batches (they drew it shut for good, 2026-11-18)
  const ref = world.doors.get('DOOR_connectcourtyardtorooftop_750')?.parts[0]?.object;
  let meshes = 0; ref?.traverse(o => { if (o.isMesh) meshes++; });
  if (meshes) {
    const piece = ref.clone(true); piece.visible = true; piece.position.set(0, 0, 0); piece.rotation.set(0, 0, 0); piece.scale.set(1, 1, 1);
    piece.traverse(o => { o.visible = true; o.layers.set(0); if (o.userData?.move) delete o.userData.move; });   // merge-props drew the original as instances (layers off)
    piece.updateMatrixWorld(true);
    const pb = new THREE.Box3().setFromObject(piece), ps = pb.getSize(new THREE.Vector3()), pc = pb.getCenter(new THREE.Vector3());
    const wide = ps.x >= ps.z ? 'x' : 'z', inner = new THREE.Group(); inner.add(piece); piece.position.sub(pc);
    if (wide === 'z') inner.rotation.y = Math.PI / 2;
    inner.scale.set(size.x / Math.max(1, ps[wide]), size.y / Math.max(1, ps.y), 1);
    g.add(inner);
  } else g.add(new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshStandardMaterial({ color: 0x3a3a3a, metalness: .6, roughness: .5 })));
  g.position.copy(c); g.userData.move = [0, -size.y - 4, 0];   // sinks into the floor when the power comes on
  world.root.add(g); g.updateMatrixWorld(true);
  const geo = new THREE.BoxGeometry(size.x, size.y, size.z).translate(c.x, c.y, c.z);
  const part = { object: g, collider: new CollisionWorld(geo), box, plug: box.clone(), enabled: true, slides: [{ object: g, base: g.position.clone(), move: new THREE.Vector3(...g.userData.move) }], anim: null };
  world.doors.set(UC_GATE.name, { name: UC_GATE.name, cost: 0, zone: 'connectstarttoundercroft', electric: true, parts: [part], box });
  world.dynamic.push(part);
  world.interactions?.push({ kind: 'door', door: UC_GATE.name, position: c.clone(), box });
  world.setDoors(session);
}

// ---- The rocket pad's rockets and gantry had no collision (user, 2026-10-18: "walk through the rocket"): the map build
// gives props collision only up to 1,500 triangles and 360 across, and the A10 rocket's base alone is 74,000. Here each
// piece standing near the pad (the rocket on its ring, the fallen one, the gantry's bottom) becomes stacked 40-unit
// prisms around its outline (a 2D convex hull per slab, so the tilted fallen rocket follows its slope), as a
// player-only collider (`window: true`: CustomWorld's capsule test uses it, the navmesh isn't cut and shots pass).
// The chainlink fences around the pad (p7_proto_fence_chainlink and its posts) had none either (user, 2026-10-21: "the
// area around the rocket missing collision"; the builder's NO_COLLIDE takes 'chain' for a hanging chain): you walked
// through them and off the cliff behind the launch pad. Each fence becomes a box around its panel (its long axis from
// the vertices' spread, at least 8 thick), in the same collider. The gantry's bottom is an open frame (legs and braces)
// with the pad's Wunderfizz standing inside it: its slab outlines walled the machine in (user, 2026-10-22: "broken
// collision, not letting me through"), so it collides as its own triangles (20,000 per gantry, those within reach).
const ROCKET_PIECES = /rocket_a10_(base|mid)|rocket_gantry_bottom/, FRAMES = /rocket_gantry_bottom/, FENCES = /proto_fence_chainlink/, PAD_AREA = new THREE.Box3(new THREE.Vector3(3500, -2600, 1000), new THREE.Vector3(6500, -1500, 3700));
function hull2(pts) {   // monotone chain over [x, z]
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function fenceBox(pts, y0, y1, tris, thick = 8, pad = 0) {   // a box around a flat panel's [x, z] points: long axis by their spread
  let mx = 0, mz = 0; for (const p of pts) { mx += p[0]; mz += p[1]; } mx /= pts.length; mz /= pts.length;
  let cxx = 0, czz = 0, cxz = 0; for (const p of pts) { const dx = p[0] - mx, dz = p[1] - mz; cxx += dx * dx; czz += dz * dz; cxz += dx * dz; }
  const a = Math.atan2(2 * cxz, cxx - czz) / 2, ux = Math.cos(a), uz = Math.sin(a);
  let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (const p of pts) { const dx = p[0] - mx, dz = p[1] - mz, u = dx * ux + dz * uz, w = -dx * uz + dz * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
  if (w1 - w0 < thick) { const c = (w0 + w1) / 2; w0 = c - thick / 2; w1 = c + thick / 2; }
  u0 -= pad; u1 += pad;
  const h = [[u0, w0], [u1, w0], [u1, w1], [u0, w1]].map(([u, w]) => [mx + u * ux - w * uz, mz + u * uz + w * ux]);
  prism(h, y0, y1, tris);
}
function prism(h, y0, y1, tris) {   // walls and caps of a convex [x, z] outline from y0 to y1
  for (let a = 0; a < h.length; a++) { const p = h[a], q = h[(a + 1) % h.length]; tris.push(p[0], y0, p[1], q[0], y0, q[1], q[0], y1, q[1], p[0], y0, p[1], q[0], y1, q[1], p[0], y1, p[1]); }
  for (let a = 1; a < h.length - 1; a++) for (const y of [y0, y1]) tris.push(h[0][0], y, h[0][1], h[a][0], y, h[a][1], h[a + 1][0], y, h[a + 1][1]);
}
function setupRocketCollision({ world }) {
  if (!world.root || !world.dynamic) return;
  const SLAB = 40, tris = [], m4 = new THREE.Matrix4(), im = new THREE.Matrix4(), v = new THREE.Vector3(), seen = new Set();
  let fences = 0;
  world.root.updateMatrixWorld(true);
  world.root.traverse(o => {
    const name = o.name + ' ' + (o.parent?.name ?? '') + ' ' + (o.geometry?.name ?? ''), fence = FENCES.test(name);
    if (!o.isMesh || !(fence || ROCKET_PIECES.test(name))) return;
    const pos = o.geometry?.attributes?.position; if (!pos) return;
    for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
      m4.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(i, im); m4.multiply(im); }
      v.setFromMatrixPosition(m4); const key = o.geometry.uuid + v.toArray().map(Math.round).join(); if (seen.has(key)) continue; seen.add(key);
      if (fence) {
        const pts = []; let y0 = Infinity, y1 = -Infinity;
        for (let k = 0; k < pos.count; k++) { v.fromBufferAttribute(pos, k).applyMatrix4(m4); pts.push([v.x, v.z]); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
        if (y1 - y0 >= 40) { fenceBox(pts, y0, y1, tris); fences++; }   // (the fallen posts lie flat: no wall)
        continue;
      }
      if (FRAMES.test(name)) {   // as it is: its triangles with a corner within reach
        const idx = o.geometry.index, n = idx ? idx.count : pos.count, c = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        let inPad = false; const mine = [];
        for (let t = 0; t + 2 < n; t += 3) {
          for (let k = 0; k < 3; k++) c[k].fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m4);
          if (Math.min(c[0].y, c[1].y, c[2].y) > PAD_AREA.max.y) continue;
          if (!inPad && c.some(q => PAD_AREA.containsPoint(q))) inPad = true;
          for (const q of c) mine.push(q.x, q.y, q.z);
        }
        if (inPad) for (const x of mine) tris.push(x);
        continue;
      }
      const slabs = new Map(), step = Math.max(1, Math.floor(pos.count / 6000));
      let inPad = false;
      for (let k = 0; k < pos.count; k += step) {
        v.fromBufferAttribute(pos, k).applyMatrix4(m4); if (PAD_AREA.containsPoint(v)) inPad = true;
        const s = Math.floor(v.y / SLAB); (slabs.get(s) ?? slabs.set(s, []).get(s)).push([v.x, v.z]);
      }
      if (!inPad) continue;
      for (const [s, pts] of slabs) {
        if (s * SLAB > PAD_AREA.max.y) continue;   // out of reach
        const h = hull2(pts); if (h.length < 3) continue;
        prism(h, s * SLAB, s * SLAB + SLAB, tris);
      }
    }
  });
  if (!tris.length) { console.warn('[der-eisendrache] rocket pad pieces not found: no rocket collision'); return; }
  if (!fences) console.warn('[der-eisendrache] no chainlink fences found at the rocket pad');
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  world.dynamic.push({ name: 'rocket', collider: new CollisionWorld(g), box: new THREE.Box3().setFromBufferAttribute(g.attributes.position), enabled: true, window: true });
  world.collision?.invalidateCache?.();
}

// ---- The crypt's board floor by the Wrath of the Ancients pedestal (user, 2026-10-22: "fix the collision of the boards
// near the wrath of ancients"): its raised deck of old planks (p7_zm_ctl_debris_wood_plank_old_*) is 'debris' to the
// builder (no collision), so you walked on the stone 16 below it, sunk to the shins in the boards. Planks in the crypt
// whose top stands 8 or more above the floor under them become solid blocks from that floor to their top, their outline
// grown 5 so the gaps between boards close (player-only: zombies keep the navmesh, shots pass); loose planks lying on
// the floor elsewhere stay walk-through (they snag). (The planks' own thin triangles first: a capsule that dropped into
// a gap between them was pushed out sideways through the bench and the wall beside it.) Its four stained-glass
// windows (glass: no collision either) start just above the benches under them: from a bench you walked out through
// one and fell out of the map. They get a box each, from 40 below the glass to its top, 36 thick and 14 longer at each
// end, so it overlaps the wall beside it (a thin one let a player pressing into the corner slip past its end).
const CRYPT = new THREE.Box3(new THREE.Vector3(-2440, 395, -3480), new THREE.Vector3(-1760, 600, -2530)), BOARDS = /debris_wood_plank_old/, GLASS = /window_stained_glass/;
function setupCryptBoards({ world }) {
  if (!world.root || !world.dynamic) return;
  const tris = [], m4 = new THREE.Matrix4(), im = new THREE.Matrix4(), seen = new Set(), c = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], down = new THREE.Vector3(0, -1, 0);
  let boards = 0;
  world.root.updateMatrixWorld(true);
  world.root.traverse(o => {
    const name = o.name + ' ' + (o.parent?.name ?? '') + ' ' + (o.geometry?.name ?? ''), glass = GLASS.test(name);
    if (!o.isMesh || !(glass || BOARDS.test(name))) return;
    const g = o.geometry, pos = g?.attributes?.position; if (!pos) return;
    if (!g.boundingBox) g.computeBoundingBox();
    for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
      m4.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(i, im); m4.multiply(im); }
      const bb = g.boundingBox.clone().applyMatrix4(m4), mid = bb.getCenter(new THREE.Vector3());
      if (!CRYPT.containsPoint(mid)) continue;
      const key = g.uuid + mid.toArray().map(Math.round).join(); if (seen.has(key)) continue; seen.add(key);
      if (glass) { const pts = []; for (let k = 0; k < pos.count; k++) { c[0].fromBufferAttribute(pos, k).applyMatrix4(m4); pts.push([c[0].x, c[0].z]); } fenceBox(pts, bb.min.y - 40, bb.max.y, tris, 36, 14); continue; }   // thick and long enough to overlap the walls beside it
      if (bb.max.y > 450) continue;
      const hit = world.collision.rayIntersect(new THREE.Ray(new THREE.Vector3(mid.x, bb.max.y + 2, mid.z), down), 0, 200);
      const floor = hit ? bb.max.y + 2 - hit.distance : bb.min.y;
      if (floor > bb.max.y - 8) continue;   // lies on the floor
      const pts = []; for (let k = 0; k < pos.count; k++) { c[0].fromBufferAttribute(pos, k).applyMatrix4(m4); pts.push([c[0].x, c[0].z]); }
      const h = hull2(pts); if (h.length < 3) continue;
      let cx = 0, cz = 0; for (const q of h) { cx += q[0]; cz += q[1]; } cx /= h.length; cz /= h.length;
      prism(h.map(([x, z]) => { const d = Math.hypot(x - cx, z - cz) || 1; return [x + (x - cx) / d * 5, z + (z - cz) / d * 5]; }), floor, bb.max.y, tris);
      boards++;
    }
  });
  if (!boards) { console.warn('[der-eisendrache] crypt boards not found'); return; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  world.dynamic.push({ name: 'crypt boards', collider: new CollisionWorld(g), box: new THREE.Box3().setFromBufferAttribute(g.attributes.position), enabled: true, window: true });
  world.collision?.invalidateCache?.();
}

// ---- Dog rounds as zm_castle_dogs.gsc: the first 4-5 rounds in, then every 7-13 rounds
function setupDogRounds({ session, host, sync }) {   // the host runs the rounds (guests take dogRound from its snapshot)
  let seen = 0;
  const first = () => { session.nextDogRound = 1 + 4 + Math.floor(Math.random() * 2); seen = 0; };
  host.on('reset', first); first();
  host.on('update', () => { if (sync.isHost && session.dogRound && session.round !== seen) { seen = session.round; session.nextDogRound = session.round + 7 + Math.floor(Math.random() * 7); } });
}

// Re-binds a skinned model so each named joint's rest local rotation is `ref`'s (BO1's), every joint staying where it
// is: positions are re-expressed in the new parent frames, and each skin's inverse bind matrices are recomputed from the
// new pose, so the mesh doesn't move but animation clips authored for `ref`'s joint frames now pose it correctly.
function rebindTo(model, ref, rootWorld = null) {
  model.updateMatrixWorld(true);
  const bones = []; model.traverse(o => { if (o.isBone) bones.push(o); });
  const world = new Map(bones.map(b => [b, b.getWorldPosition(new THREE.Vector3())]));
  for (const b of bones) {   // traverse order: parents before children
    if (rootWorld?.has(b.name) && !b.parent.isBone) b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(rootWorld.get(b.name)));
    else b.quaternion.copy(ref.get(b.name) ?? new THREE.Quaternion());   // joints BO1 lacks (j_neck2...): parent's orientation, else BO1's head rotation lands off by theirs
    b.parent.updateWorldMatrix(true, false);
    b.position.copy(b.parent.worldToLocal(world.get(b).clone()));
    b.updateMatrixWorld(true);
  }
  model.traverse(o => { if (o.isSkinnedMesh) { o.skeleton.calculateInverses(); o.bindMatrix.copy(o.matrixWorld); o.bindMatrixInverse.copy(o.matrixWorld).invert(); } });
}

// ---- Wrath of the Ancients (zm_castle_weap_quest.gsc). Three dragon heads (undercroft, lower courtyard, great hall)
// each eat 8 zombies killed in front of them (CASTLE_DRAGONZONE_<head>: a sphere where BO3 has a volume); a fed zombie
// is pulled into the mouth. With all three fed the bow waits at the pedestal behind the castle (CASTLE_BOWPICKUP), free
// to each player once. The bow: bo3_wrath_ancients (.tools/build_bo3_weapons.py, from BO3's wpn_t7_zmb_bow_base_*).
const SOULS = 8, BOW = 'bo3_wrath_ancients';
// Co-op: the host's kills feed the dragons (kill events: every client counts and animates them; the corpse is dragged
// in on the host, where the bodies are); each player takes their own bow.
function setupBow(api) {
  const { world, session, host, toast, announce, audio, scene, enemies, sync } = api, root = world.root;
  const heads = [];
  root.traverse(o => { const m = /^CASTLE_DRAGONZONE_(.+)$/.exec(o.name); if (m) heads.push({ id: m[1], c: o.getWorldPosition(new THREE.Vector3()), r: o.userData.radius ?? 220, mouth: new THREE.Vector3(...(o.userData.mouth ?? o.position.toArray())), n: 0, model: root.getObjectByName('CASTLE_DRAGON_' + m[1]) }); });
  const pick = root.getObjectByName('CASTLE_BOWPICKUP');
  if (heads.length < 3 || !pick) { console.warn('[der-eisendrache] bow quest markers missing (rebuild the map)'); return null; }
  const spot = pick.getWorldPosition(new THREE.Vector3());
  // the bow on the pedestal: its world model, slowly turning in a red glow
  const shown = new THREE.Group(); shown.position.copy(spot).add(new THREE.Vector3(0, 45, 0)); shown.visible = false; scene.add(shown);
  // the glow stays in the scene, dark until the bow shows: under the hidden group it left and joined the light count,
  // and every lit material recompiled each time (2026-11-08, freezes)
  const glow = new THREE.PointLight(0xff5a1a, 0, 220, 1.6); glow.position.copy(shown.position); scene.add(glow);
  const def = api.data?.weapons?.[BOW];
  if (def?.worldModel) import('../../animation.js').then(({ loadModel }) => loadModel(def.worldModel)).then(m => { if (m) { m.rotation.z = Math.PI / 2; shown.add(m); } }).catch(() => {});
  const taken = () => session.flags.has('castle:bow:taken:' + sync.me), charged = () => heads.every(h => h.n >= SOULS);
  // animated heads (BO3's c_zom_dragonhead and its o_zm_dlc1_dragonhead_* clips, .tools/build_castle_panzer.py; dragon/,
  // git-ignored) replace the static props: idle (now and then a roar), an eating clip from the side a soul came from,
  // and the outro once full
  const DR = new URL('dragon/', import.meta.url).href;
  const dragonsReady = /[?&]noDragons/.test(location.search) ? null : Promise.all([loadModel(DR + 'c_zom_dragonhead.glb').catch(() => null), fetch(DR + 'anims.json').then(r => r.json()).catch(() => null)]).then(async ([model, index]) => {
    if (!model || !index) return;
    const clips = {}; await Promise.all(Object.keys(index).map(async k => { clips[k] = await loadAnimation(DR + 'anims/' + k + '.json').catch(() => null); }));
    for (const h of heads) {
      if (!h.model) continue;
      h.model.updateWorldMatrix(true, false);
      const m = cloneSkinned(model); h.model.matrixWorld.decompose(m.position, m.quaternion, m.scale); m.scale.setScalar(1);
      m.traverse(o => { if (o.isBone) o.userData.bindPosition = o.position.clone(); if (o.isMesh) { o.frustumCulled = false; o.castShadow = o.receiveShadow = false; } });
      const rig = new Rig(m); for (const [k, d] of Object.entries(clips)) if (d) rig.add(k, d);
      // a fed dragon turns to stone and crumbles off its plaque (below): its own materials (the three heads shared one
      // set) and a pool of rubble, made now and warmed, so nothing compiles when it goes
      const mats = [], parts = [];
      m.traverse(o => { if (!o.isMesh) return; const plaque = /plaque/i.test(o.material.name ?? ''); o.material = o.material.clone();
        mats.push({ mat: o.material, c: o.material.color.clone(), e: o.material.emissive?.clone(), ei: o.material.emissiveIntensity ?? 1, r: o.material.roughness ?? 1, plaque }); if (!plaque) parts.push(o); });
      const rubble = []; for (let i = 0; i < RUBBLE; i++) { const r = new THREE.Mesh(rubbleGeo, rubbleMat); r.visible = false; r.frustumCulled = false; scene.add(r); host.warmObjects?.push(r); rubble.push({ o: r, v: new THREE.Vector3(), w: new THREE.Vector3(), t: 9 }); }
      scene.add(m); h.model.visible = false; h.anim = { m, rig, index, until: 0, next: 'idle', mats, parts, rubble, stone: -1 }; rig.play('idle');
    }
  });
  // ---- a fed dragon leaves (2026-11-11, user: "the dragons dont disappear after eating all the required zombies"). As in
  // BO3: after the outro roar the head greys to stone (its glow dies with it), then breaks up and falls off the wall;
  // the plaque stays, dark. STONE s of greying, then the head's meshes are hidden behind rubble and dust.
  const RUBBLE = 14, STONE = 1.5, STONE_COL = new THREE.Color(0x77726a), PLAQUE_COL = new THREE.Color(0x221d1a), rubbleGeo = new THREE.DodecahedronGeometry(1, 0), rubbleMat = new THREE.MeshStandardMaterial({ color: 0x4d453e, roughness: 1, metalness: 0, flatShading: true });
  const stoneLook = (a, k) => { for (const x of a.mats) { x.mat.color.copy(x.c).lerp(x.plaque ? PLAQUE_COL : STONE_COL, k);   // (the plaque's ember disc is its colour map: darkened, it reads as gone out)
    if (x.e) x.mat.emissiveIntensity = x.ei * (1 - k); x.mat.roughness = x.r + (1 - x.r) * k; } };
  const tmpV = new THREE.Vector3();
  const crumble = (h, quiet) => { const a = h.anim; a.stone = -1; a.gone = true; stoneLook(a, 1); for (const o of a.parts) o.visible = false; if (quiet) return;
    // rubble starts on the head's own bones (wherever the outro left them) and is thrown out from the wall
    const bones = []; a.m.traverse(o => { if (o.isBone) bones.push(o); }); const out = new THREE.Vector3().subVectors(h.mouth, a.m.position).setY(0).normalize();
    a.rubble.forEach((r, i) => { const b = bones[(i * 7 + 3) % Math.max(1, bones.length)]; (b ?? a.m).getWorldPosition(r.o.position); r.o.position.add(tmpV.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(26));
      r.s = 5 + Math.random() * 9; r.o.scale.set(r.s, r.s * (.6 + Math.random() * .6), r.s * (.7 + Math.random() * .5)); r.o.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      r.v.copy(out).multiplyScalar(40 + Math.random() * 110).add(tmpV.set((Math.random() - .5) * 120, 40 + Math.random() * 130, (Math.random() - .5) * 120)); r.w.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(9); r.t = 0; r.o.visible = true; });
    for (let i = 0; i < 4; i++) api.effect?.(a.rubble[i * 3].o.position.clone(), 0xb8a388, 3);   // (the fx mod's dust puff)
    audio?.play?.('explosion', .3); audio?.play?.('land', .8); };
  const restoreHead = h => { const a = h.anim; if (!a) return; a.stone = -1; a.gone = false; stoneLook(a, 0); for (const o of a.parts) o.visible = true; for (const r of a.rubble) { r.o.visible = false; r.t = 9; } };
  const dragonPlay = (h, k, then = 'idle') => { const a = h.anim; if (!a || !a.rig.actions[k]) return; a.rig.play(k, false, 1, .2); a.until = t + (a.index[k]?.duration ?? 2); a.next = then; };
  const flying = [], corpses = [];
  const lastDead = new Map();   // the host: a kill's body, for the drag into the mouth
  host.on('kill', ({ enemy }) => { if (enemy?.root) lastDead.set(enemy.root.position.toArray().map(x => Math.round(x * 10) / 10).join(), enemy); });
  sync.on('kill', d => {
    const p = sync.v(d.p), enemy = lastDead.get(d.p.join()) ?? null; lastDead.clear();
    const h = heads.find(h => h.n < SOULS && p.distanceTo(h.c) < h.r);
    if (!h) return;
    h.n++;
    { const side = new THREE.Vector3().subVectors(p, h.mouth).setY(0), m = h.anim?.m; let k = 'f';
      if (m) { const right = new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion); const d = side.normalize().dot(right); k = d > .35 ? 'r' : d < -.35 ? 'l' : 'f'; }
      if (h.anim) { dragonPlay(h, 'consume_pre_eat_' + k, 'consume_align_' + k); h.anim.after = h.n >= SOULS ? 'outtro' : 'idle'; } }
    // the soul: a glowing orb from the body into the mouth
    const orb = new THREE.Mesh(new THREE.SphereGeometry(4, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff7a3a })); orb.position.copy(p).add(new THREE.Vector3(0, 40, 0)); scene.add(orb);
    flying.push({ orb, to: h.mouth.clone(), t: 0, from: orb.position.clone() });
    // the corpse is dragged up into the mouth while the head lunges (BO3's consume clips), then gone
    if (enemy?.root) { const body = enemy.root; enemy.life = Math.max(enemy.life ?? 0, 4);
      corpses.push({ o: body, from: body.position.clone(), to: h.mouth.clone().add(new THREE.Vector3(0, -10, 0)), t: -.6, s0: body.scale.x }); }
    audio?.play?.('powerup', .5);
    if (h.n === SOULS) {
      const left = heads.filter(x => x.n < SOULS).length;
      announce?.('A DRAGON IS FED', left ? `${left} TO GO` : 'THE BOW AWAITS BEHIND THE CASTLE', 4);
      if (!left) shown.visible = true;
    }
  });
  world.addInteraction({ position: spot.clone().add(new THREE.Vector3(0, 30, 0)), hidden: () => !charged() || taken(), text: () => 'Take Wrath of the Ancients',
    use() { if (!def) return false; session.flags.add('castle:bow:taken:' + sync.me); session.giveWeapon(BOW); api.equipView?.(); announce?.('WRATH OF THE ANCIENTS', '', 3); audio?.play?.('box'); earnRelic(api, BOW); return true; } });
  let t = 0;
  host.on('update', dt => {
    dt = dt || 1 / 60; t += dt;
    for (const f of [...flying]) { f.t = Math.min(1, f.t + dt * 1.4); f.orb.position.lerpVectors(f.from, f.to, f.t).y += Math.sin(f.t * Math.PI) * 60; if (f.t >= 1) { f.orb.removeFromParent(); flying.splice(flying.indexOf(f), 1); } }
    for (const c of [...corpses]) { c.t += dt / 1.3; const k = Math.max(0, Math.min(1, c.t)), e = k * k;
      c.o.position.lerpVectors(c.from, c.to, e); c.o.position.y += Math.sin(k * Math.PI) * 25; c.o.scale.setScalar(c.s0 * (1 - .85 * Math.max(0, k - .6) / .4));
      if (k >= 1) { c.o.visible = false; corpses.splice(corpses.indexOf(c), 1); } }
    for (const h of heads) { const a = h.anim; if (!a) continue; a.rig.update(dt);
      if (a.until && t >= a.until) { const k = a.next; a.until = 0;
        if (k === 'idle') { a.rig.play('idle', true, 1, .3); } else if (k === 'outtro') dragonPlay(h, 'outtro', 'done'); else if (k === 'done') { a.stone = 0; } else dragonPlay(h, k, a.after ?? 'idle'); }
      else if (!a.until && !a.gone && a.stone < 0 && a.rig.current === 'idle' && Math.random() < dt / 25) dragonPlay(h, 'idle_twitch_roar');
      if (a.stone >= 0) { a.stone += dt; stoneLook(a, Math.min(1, a.stone / STONE)); if (a.stone >= STONE) crumble(h); }
      for (const r of a.rubble) { if (r.t > 2.2) continue; r.t += dt; r.v.y -= 620 * dt; r.o.position.addScaledVector(r.v, dt); r.o.rotation.x += r.w.x * dt; r.o.rotation.y += r.w.y * dt; r.o.rotation.z += r.w.z * dt;
        const k = Math.max(0, 1 - Math.max(0, r.t - 1.2)); r.o.scale.setScalar(Math.max(.001, r.s * k)); if (r.t > 2.2) r.o.visible = false; } }
    // the static prop (no animated head loaded): a fed dragon is simply gone
    for (const h of heads) if (!h.anim && h.model) h.model.visible = h.n < SOULS;
    shown.visible = charged() && !taken();
    if (shown.visible) { shown.rotation.y += dt * .6; shown.position.y = spot.y + 45 + Math.sin(t * 1.5) * 3; glow.intensity = 900 + Math.sin(t * 3) * 200; glow.position.copy(shown.position); } else glow.intensity = 0;
  });
  host.on('reset', () => { for (const h of heads) { h.n = 0; if (h.anim) { restoreHead(h); h.anim.until = 0; h.anim.rig.play('idle'); } } shown.visible = false; glow.intensity = 0; for (const f of flying) f.orb.removeFromParent(); flying.length = 0; });
  return { ready: dragonsReady, state: () => ({ souls: heads.map(h => [h.id, h.n]), charged: charged(), taken: taken() }), feed: (k = 0) => { for (const h of heads) { h.n = SOULS; if (h.anim && !h.anim.gone && h.anim.stone < 0) dragonPlay(h, 'outtro', 'done'); } shown.visible = true; } };
}

// ---- The Panzersoldat (zm_castle_mechz.gsc + BO3's mechz behaviour). Assets: .tools/build_castle_panzer.py (BO3's
// c_zom_mech_body and its ai_zm_dlc1_soldat_* clips; panzer/, git-ignored). It joins enemies.list (every weapon,
// explosion, insta-kill, kill event and the round count work on it) with z.ai: this script drives it.
//   Rounds: the first on round 12, then every 5-6 rounds (one in solo), 5 s into the round, at a random CASTLE_MECHZ_
//   spawn point in an active zone; it drops in on its jetpack. Health 3500 + 500 a round (max 17,500).
//   Attacks: flamethrower sweep within 260 (a cone, ~70 damage/s), the arm cannon from 300 to 1,100 (bursts),
//   a claw melee within 95. Armour: body hits do a quarter; head hits go to the faceplate first; when it breaks it
//   flies off, the Panzer is stunned, then goes berserk (sprints) and takes double damage to the head. Hits on its
//   back go to the power-supply cap; when it breaks the Panzer reels and its core takes double damage.
//   Unreachable target (user, 2026-10-18: it never followed to the rocket pad, which only the teleporter reaches): after
//   4 s with no navmesh path ending near the player it takes off on its jetpack (hover_start) and drops in again at the
//   CASTLE_MECHZ_ spot nearest the player (or the nearest floor beside them), as BO3's mechz flies to an unreachable
//   player. Nukes leave it standing (BO3's nuke skips bosses; it used to die to one), and insta-kill only doubles the
//   damage it takes (it used to die to any hit under insta-kill).
const PZ_DIR = new URL('panzer/', import.meta.url).href;
// Co-op: the host spawns and runs it (it hunts the nearest standing player; its hits reach teammates through
// sync.hitPlayer); guests build a copy when the host's snapshot names a 'panzer' (enemies.spawn below), animated
// by the snapshot's states. Armour applies on the host only (a guest's hit would be cut twice).
function setupPanzer(api) {
  const clawHat = () => (window.kino?.castle?.clawHat ? .5 : 1);   // the claw hat (side2.js): BO3 halves its melee, fire and splash
  const { world, session, host, scene, enemies, player, announce, audio, sync } = api, root = world.root;
  const spots = []; root.traverse(o => { if (/^CASTLE_MECHZ_\d+$/.test(o.name)) spots.push({ p: o.getWorldPosition(new THREE.Vector3()), zone: o.userData.zone, yaw: o.userData.yaw ?? 0 }); });
  const A = {};
  let assets = null;
  const ready = (async () => {
    const [body, barrel, face, cap, index] = await Promise.all(['c_zom_mech_body', 'c_zom_mech_gun_barrel', 'c_zom_mech_faceplate', 'c_zom_mech_powersupply_cap'].map(n => loadModel(PZ_DIR + n + '.glb').catch(() => null)).concat(fetch(PZ_DIR + 'anims.json').then(r => r.json()).catch(() => null)));
    if (!body || !index) return null;
    await Promise.all(Object.keys(index).map(async k => { A[k] = await loadAnimation(PZ_DIR + 'anims/' + k + '.json').catch(() => null); }));
    assets = { body, barrel, face, cap, index };
    const w = new THREE.Group(), wb = cloneSkinned(body); w.add(wb); if (barrel) attachPart(wb, cloneSkinned(barrel), 'j_elbow_le');   // drawn once while loading: its first drop-in compiled 2 programs mid-round (2026-12-12)
    for (const m of [face, cap]) if (m) w.add(cloneSkinned(m));   // the debris launch() throws
    w.traverse(o => { if (o.isMesh) o.frustumCulled = false; }); w.scale.setScalar(.001); host.warmObjects?.push(w);
    return assets;
  })();
  const st = { next: 12, list: [] };
  const V = () => new THREE.Vector3();
  // insta-kill doesn't kill it outright (user, 2026-10-18): it takes double damage instead
  const hurt0 = enemies.hurt.bind(enemies);
  enemies.hurt = (z, amount, ...rest) => {
    const fx = session.effects; if (z?.kind !== 'panzer' || !(fx.insta_kill > session.time)) return hurt0(z, amount, ...rest);
    const insta = fx.insta_kill; fx.insta_kill = 0; try { return hurt0(z, amount * 2, ...rest); } finally { fx.insta_kill = insta; }
  };
  const nuke = enemies.nuke.bind(enemies);   // a nuke leaves the Panzer standing
  enemies.nuke = onDeath => { const keep = enemies.list.filter(z => z.kind === 'panzer'); for (const z of keep) enemies.list.splice(enemies.list.indexOf(z), 1); const r = nuke(onDeath); enemies.list.push(...keep); return r; };
  // a part model (built around its own root joint) skinned onto the body's bones, in the body's bind space
  function attachPart(body, part, rootName) {
    body.updateMatrixWorld(true); part.updateMatrixWorld(true);
    const bones = new Map(); body.traverse(o => { if (o.isBone && !bones.has(o.name)) bones.set(o.name, o); });
    let bodySkin = null; const inv = new Map(); body.traverse(o => { if (!o.isSkinnedMesh) return; bodySkin ??= o; o.skeleton.bones.forEach((b, k) => { if (!inv.has(b)) inv.set(b, o.skeleton.boneInverses[k]); }); });
    const pr = part.getObjectByName(rootName), br = bones.get(rootName); if (!pr || !br || !bodySkin) return [];
    const toBody = br.matrixWorld.clone().multiply(pr.matrixWorld.clone().invert()), meshes = [];
    part.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    for (const m of meshes) {
      m.geometry = m.geometry.clone().applyMatrix4(toBody.clone().multiply(m.matrixWorld));
      const mapped = m.skeleton.bones.map(b => bones.get(b.name) ?? br);
      m.bind(new THREE.Skeleton(mapped, mapped.map(b => (inv.get(b) ?? b.matrixWorld.clone().invert()).clone())), bodySkin.bindMatrix);
      m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1); m.frustumCulled = false; body.add(m);
    }
    return meshes;
  }
  // a guest's copy of the host's Panzer
  const spawnZombie = enemies.spawn.bind(enemies);
  enemies.spawn = (p, b, kind, ...rest) => kind === 'panzer' && !sync.isHost ? (spawn(p, true) ?? spawnZombie(p, b, 'zombie', ...rest)) : spawnZombie(p, b, kind, ...rest);
  function spawn(at = null, mirror = false) {
    if (!assets) return null;
    const zones = world.activeZones(session), pool = spots.filter(s => zones.has(s.zone));
    const sp = at ? { p: at, yaw: 0 } : (pool.length ? pool[Math.floor(Math.random() * pool.length)] : spots[0]);
    if (!sp) return null;
    const ground = world.closest(sp.p, { x: 200, y: 300, z: 200 }) ?? sp.p;
    const rootG = new THREE.Group(), body = cloneSkinned(assets.body); rootG.add(body);
    body.traverse(o => { if (o.isBone) o.userData.bindPosition = o.position.clone(); if (o.isMesh) o.frustumCulled = false; });
    if (assets.barrel) attachPart(body, cloneSkinned(assets.barrel), 'j_elbow_le');
    const faceMeshes = []; body.traverse(o => { if (o.isMesh && /faceplate/i.test([o.material].flat()[0]?.name ?? '')) faceMeshes.push(o); });
    const rig = new Rig(rootG);
    for (const [k, d] of Object.entries(A)) if (d) rig.add(k, d);
    if (A.death) rig.add('death', A.death);
    rig.add('walk', A.walk_basic); rig.add('attack', A.melee_a);
    const round = session.round ?? 1, health = Math.min(17500, 3500 + 500 * round);
    const z = { id: ++enemies.serial, kind: 'panzer', root: rootG, rig, speed: 0, health, maxHealth: health, state: 'arrive', path: [], pathIndex: 0, repath: 0,
      hit: { r: 26, h: 92, head: 15 }, face: Math.round(health * .6), cap: Math.round(health * .3), berserk: false, capOff: false,
      t: 0, act: 'hover', cool: { ft: 2, gun: 4, melee: 0 }, faceMeshes, ground: ground.clone(), lastPosition: V() };
    rootG.position.copy(ground).add(new THREE.Vector3(0, mirror ? 0 : 700, 0)); rootG.rotation.y = sp.yaw ?? 0;
    z.lastPosition.copy(rootG.position);
    if (mirror) { scene.add(rootG); rig.play('walk'); enemies.list.push(z); st.list.push(z); return z; }
    scene.add(rootG); rig.play('hover_loop'); z.ai = (dt, pl) => think(z, dt, pl);
    enemies.list.push(z); session.total = (session.total ?? 0) + 1; session.spawned = (session.spawned ?? 0) + 1;
    st.list.push(z); audio?.play?.('dog_round', .8); announce?.('PANZERSOLDAT', '', 3);
    return z;
  }
  const face = (z, to) => { z.root.rotation.y = Math.atan2(-(to.z - z.root.position.z), to.x - z.root.position.x); };   // CoD models face +X
  const fwd = z => new THREE.Vector3(1, 0, 0).applyQuaternion(z.root.quaternion).setY(0).normalize();
  function play(z, k, loop = true) { if (z.act === k) return; z.act = k; z.rig.play(k, loop); }
  function think(z, dt, pl) {
    z.t += dt; for (const k in z.cool) z.cool[k] -= dt;
    // the nearest standing player (repicked every second) is the one it hunts and hits
    if (!z.target || (z.retarget = (z.retarget ?? 0) - dt) <= 0) { z.retarget = 1; z.target = sync.nearest(z.root.position) ?? { id: sync.me, pos: pl }; }
    const tgt = sync.players().find(q => q.id === z.target.id) ?? { id: sync.me, pos: pl };
    const damage = n => sync.hitPlayer(tgt.id, n);
    // every hit (each flame tick, each cannon round, the claw) checks the target where they are now, through no wall:
    // the attacks run for seconds and only the start was checked, so stepping behind a wall still got you hit (user, 2026-10-27)
    const reach = range => { const q = sync.players().find(o => o.id === tgt.id)?.pos; if (!q || pos.distanceTo(q) > range) return null;
      return world.lineClear(pos.clone().add(new THREE.Vector3(0, 70, 0)), q.clone().add(new THREE.Vector3(0, 40, 0))) ? q : null; };
    const pos = z.root.position, tp = tgt.pos, dist = pos.distanceTo(tp);
    if (z.state === 'arrive') {   // drop in on the jetpack
      const k = Math.min(1, z.t / 2.2); pos.lerpVectors(z.ground.clone().add(new THREE.Vector3(0, 700, 0)), z.ground, 1 - (1 - k) ** 2); face(z, tp);
      if (k >= 1 && z.act !== 'hover_land') { play(z, 'hover_land', false); z.landAt = z.t; }
      if (z.act === 'hover_land' && z.t - z.landAt > (assets.index.hover_land?.duration ?? 1.3)) { z.state = 'chase'; z.repath = 0; }
      return;
    }
    if (z.state === 'takeoff') {   // flying to a spot near an unreachable player
      const k = Math.min(1, (z.t - z.offAt) / 1.6); pos.y = z.offFrom + 700 * k * k;
      if (k >= 1) { z.ground.copy(z.dest); pos.copy(z.dest).add(new THREE.Vector3(0, 700, 0)); z.t = 0; z.state = 'arrive'; play(z, 'hover_loop'); }
      return;
    }
    if (z.state === 'busy') { if (z.t >= z.busyUntil) { z.state = 'chase'; z.repath = 0; } else { z.busy?.(dt); return; } }
    const eye = tp.clone().add(new THREE.Vector3(0, 40, 0)), from = pos.clone().add(new THREE.Vector3(0, 70, 0)), seen = world.lineClear(from, eye);
    face(z, tp);
    // attacks
    if (seen && dist < 95 && z.cool.melee <= 0) return busy(z, Math.random() < .5 ? 'melee_a' : 'melee_b', null, { at: .55, hit: () => { if (reach(110)) damage(70 * clawHat()); } }, 1.8);
    if (seen && dist < 260 && z.cool.ft <= 0) return busy(z, 'ft_sweep', dt2 => { const q = reach(300), to = q && q.clone().sub(pos).setY(0).normalize(); if (q && to.dot(fwd(z)) > .7) damage(70 * dt2 * clawHat()); flame(z); }, null, 4.5);
    if (seen && dist > 300 && dist < 1100 && z.cool.gun <= 0) return busy(z, 'chaingun_fire', dt2 => { z.gunT = (z.gunT ?? 0) - dt2; if (z.gunT <= 0) { z.gunT = .12; const q = reach(1200); tracer(z, q ? q.clone().add(new THREE.Vector3(0, 40, 0)) : eye); if (q && Math.random() < .3) damage(6); } }, null, 7, 2.2);
    // move along the navmesh
    z.repath -= dt;
    if (z.repath <= 0) {
      z.repath = .5; z.path = world.path(pos, tp) ?? []; z.pathIndex = 1;
      // no path that ends near the player for 4 s: fly there
      const end = z.path[z.path.length - 1];
      z.lost = !end || end.distanceTo(tp) > 150 ? (z.lost ?? 0) + .5 : 0;
      if (z.lost >= 4) { z.lost = 0; return fly(z, tp); }
    }
    const goal = z.path[z.pathIndex] ?? tp, d = goal.clone().sub(pos); d.y = 0;
    if (d.length() < 12 && z.pathIndex < z.path.length - 1) z.pathIndex++;
    const k = z.berserk ? 'sprint' : dist > 700 ? 'run' : 'walk_basic';
    play(z, k); const speed = (assets.index[k]?.speed || 40) * (z.berserk ? 1 : 1);
    if (d.length() > 1) { d.normalize(); pos.addScaledVector(d, Math.min(speed * dt, goal.distanceTo(pos))); face(z, goal); }
    const y = world.surfaceY?.(pos.x, pos.y + 40, pos.z); if (y != null && Math.abs(y - pos.y) < 60) pos.y += (y - pos.y) * Math.min(1, dt * 10);
  }
  function fly(z, tp) {
    const near = spots.slice().sort((a, b) => a.p.distanceTo(tp) - b.p.distanceTo(tp))[0];
    // no spot near the player: land 250 off them, on the side it came from
    const back = z.root.position.clone().sub(tp).setY(0); if (back.lengthSq() < 1) back.set(1, 0, 0);
    const at = near && near.p.distanceTo(tp) < 1200 ? near.p : tp.clone().addScaledVector(back.normalize(), 250);
    z.dest = (world.closest(at, { x: 200, y: 300, z: 200 }) ?? world.closest(tp, { x: 200, y: 300, z: 200 }) ?? tp).clone();
    z.state = 'takeoff'; z.offAt = z.t; z.offFrom = z.root.position.y; play(z, 'hover_start', false);
  }
  function busy(z, k, each, note, cool, len) {
    z.state = 'busy'; play(z, k, !!len); const dur = len ?? assets.index[k]?.duration ?? 2; z.busyUntil = z.t + dur;
    const t0 = z.t; let fired = false;
    z.busy = dt => { each?.(dt); if (note && !fired && z.t - t0 >= note.at * dur) { fired = true; note.hit(); } };
    const key = k.startsWith('ft') ? 'ft' : k.startsWith('chain') ? 'gun' : 'melee'; z.cool[key] = cool + dur;
    z.act = k;
  }
  // effects: flame particles from the right arm, tracers from the arm cannon
  const flameMat = new THREE.SpriteMaterial({ color: 0xff7a2a, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false });
  const fx = [];
  function flame(z) {
    const tag = z.root.getObjectByName('tag_flamethrower_fx') ?? z.root.getObjectByName('j_wrist_ri'); if (!tag) return;
    const p = tag.getWorldPosition(V()), dir = fwd(z);
    for (let i = 0; i < 2; i++) { const sp = new THREE.Sprite(flameMat); sp.position.copy(p); sp.scale.setScalar(14); scene.add(sp); fx.push({ o: sp, v: dir.clone().multiplyScalar(420 + Math.random() * 120).add(new THREE.Vector3((Math.random() - .5) * 90, (Math.random() - .3) * 50, (Math.random() - .5) * 90)), life: .55, grow: 90 }); }
  }
  const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: .9 });
  function tracer(z, to) {
    const tag = z.root.getObjectByName('tag_gun_barrel1') ?? z.root.getObjectByName('j_wrist_le'); if (!tag) return;
    const a = tag.getWorldPosition(V()), b = to.clone().add(new THREE.Vector3((Math.random() - .5) * 40, (Math.random() - .5) * 30, (Math.random() - .5) * 40));
    const dir = b.clone().sub(a), len = dir.length(), wall = len > 1 && world.raycast(new THREE.Ray(a, dir.normalize()), 1, len); if (wall?.position) b.copy(wall.position);   // stops at the wall
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), tracerMat); scene.add(l); fx.push({ o: l, life: .06 });
    audio?.play?.('shot', .25);
    const spin = z.root.getObjectByName('tag_gun_spin'); if (spin) spin.rotateX(.9);
  }
  // debris: the faceplate or the power-supply cap flying off
  function launch(z, model, boneName) {
    if (!model) return;
    const bone = z.root.getObjectByName(boneName), p = bone ? bone.getWorldPosition(V()) : z.root.position.clone().add(new THREE.Vector3(0, 80, 0));
    const o = cloneSkinned(model); o.position.copy(p); scene.add(o); fx.push({ o, v: fwd(z).multiplyScalar(160).add(new THREE.Vector3(0, 260, 0)), spin: 6, life: 5, gravity: 900 });
  }
  host.on('update', dt => {
    dt = dt || 1 / 60;
    for (const f of [...fx]) {
      f.life -= dt;
      if (f.v) { if (f.gravity) f.v.y -= f.gravity * dt; f.o.position.addScaledVector(f.v, dt); }
      if (f.spin) f.o.rotation.x += f.spin * dt;
      if (f.grow) { f.o.scale.setScalar(f.o.scale.x + f.grow * dt); f.o.material.opacity = Math.max(0, f.life / .55) * .8; }
      if (f.life <= 0) { f.o.removeFromParent(); fx.splice(fx.indexOf(f), 1); }
    }
    for (const z of [...st.list]) if (!enemies.list.includes(z)) st.list.splice(st.list.indexOf(z), 1);
  });
  // armour
  host.on('beforeEnemyDamage', e => {
    const z = e.enemy; if (z?.kind !== 'panzer' || !sync.isHost) return;
    if (z.state === 'arrive' || z.state === 'takeoff') { e.amount = 0; return; }
    const op = e.cause === 'operator';   // operator weapons already deal a share of its health: no armour scaling, the faceplate still soaks headshots
    let amount = e.amount * (e.cause === 'explosion' ? .5 : 1);
    if (e.head && z.face > 0) {
      z.face -= amount; e.amount = 0;
      if (z.face <= 0) {   // faceplate off: stunned, then berserk
        for (const m of z.faceMeshes) m.visible = false; launch(z, assets.face, 'j_faceplate'); audio?.play?.('explosion', .5);
        z.state = 'busy'; play(z, 'head_stun_intro', false); z.busyUntil = z.t + 4; z.busy = () => { if (z.t > z.busyUntil - 2.6 && z.act === 'head_stun_intro') play(z, 'head_stun_loop'); };
        z.berserk = true;
      }
      return;
    }
    if (e.head) { e.amount = amount * 2; return; }
    // back: the power-supply cap
    const back = !e.melee && e.cause === 'bullet' && player?.getFeetPosition && fwd(z).dot(player.getFeetPosition().clone().sub(z.root.position).setY(0).normalize()) < -.3;
    if (back && !z.capOff) { z.cap -= amount; e.amount = amount * .25; if (z.cap <= 0) { z.capOff = true; launch(z, assets.cap, 'tag_powersupply'); z.state = 'busy'; play(z, 'powercore_pain', false); z.busyUntil = z.t + (assets.index.powercore_pain?.duration ?? 2); z.busy = null; } return; }
    e.amount = amount * (op ? 1 : back && z.capOff ? 2 : .25);
  });
  // rounds
  let lastRound = 0;
  host.on('update', () => {
    if (!sync.isHost || !assets || !spots.length || session.phase !== 'fighting') return;
    if (session.round !== lastRound) { lastRound = session.round; st.due = null;
      if (session.round >= st.next && !session.dogRound) { st.due = session.time + 5; st.next = session.round + 5 + Math.floor(Math.random() * 2); } }
    if (st.due != null && session.time >= st.due) { st.due = null; spawn(); }
  });
  host.on('reset', () => { st.next = 12; st.due = null; lastRound = 0; for (const f of fx) f.o.removeFromParent(); fx.length = 0; });
  return { spawn: p => spawn(p), state: () => ({ next: st.next, alive: st.list.map(z => ({ hp: Math.round(z.health), face: Math.round(z.face), cap: Math.round(z.cap), state: z.state, act: z.act })) }), ready };
}

// ---- Der Wunderfizz (BO3's random perk machine, zm_perk_random). Five machines (CASTLE_FIZZ_<n>); one is lit at a
// time, starting at one of the two start spots, with the power on. The current perk price less 1,000 (user, 2026-10-18:
// 2,500 -> 1,500, 3,000 -> 2,000...): the machine spins (5 s) and lands on a
// random perk you don't have (pass-locked ones only once owned), which you take within 10 s. After 3-6 uses it moves
// on (another machine lights up).
// The spin as in BO3 (2026-11-12, user: "actually has the sound it plays ... the spinning bottles animation"): a perk
// bottle turns in the niche above the machine's tray, flicking through the buyer's perks faster than the eye and slowing
// down until it settles on the one they get, which then turns slowly and bobs until taken. Sounds are the machine's own
// (zm_castle bank, .tools/extract_sabl.py -> audio/, git-ignored): rand_perk_mach_start, its loop, the stop (a 5 s
// wind-down), and leave / strike + ball_drop when it moves. Everyone near the machine hears them.
const FIZZ_DISCOUNT = 1000, FIZZ_SPIN = 5, FIZZ_TAKE = 10;
const FIZZ_SLOT = new THREE.Vector3(0, 43.6, 0);   // the bottle's foot, machine-local: on the tray, in the niche open from y 43 to 60 at |x| < 9
// One bottle (the loot mod's perk-bottle shape, 14 tall) whose materials are swapped per perk: glass in the perk's colour
// and a label with its icon, front and back. Every perk's pair is made at load (two programs in all) and the labels are
// drawn once and uploaded then; a swap is a material reference, nothing compiles or uploads mid-game.
function fizzBottle(api, perks) {
  const { host } = api;
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: .3, metalness: .9 });
  const parts = { body: new THREE.CylinderGeometry(2.2, 2.4, 7, 14).translate(0, 3.5, 0), neck: new THREE.CylinderGeometry(1, 2.2, 2.6, 14).translate(0, 8.3, 0), cap: new THREE.CylinderGeometry(1.15, 1.15, 1.1, 14).translate(0, 10.1, 0), label: new THREE.PlaneGeometry(3.8, 3.8).translate(0, 3.6, 2.42) };
  const looks = new Map(), loads = [];
  for (const p of perks) {
    const c = new THREE.Color(p.color ?? '#c0392b'), cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.MeshBasicMaterial({ map: tex, alphaTest: .4 });
    looks.set(p.id, { glass: new THREE.MeshStandardMaterial({ color: c, roughness: .18, metalness: .1, emissive: c, emissiveIntensity: .55 }), label });
    const draw = img => {   // a dark disc in the perk's colour, the icon over it (or its badge letters)
      const g = cv.getContext('2d'); g.clearRect(0, 0, 128, 128); g.fillStyle = '#' + c.clone().multiplyScalar(.45).getHexString(); g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
      g.lineWidth = 5; g.strokeStyle = '#e8d9a8'; g.stroke();
      if (img) g.drawImage(img, 12, 12, 104, 104); else { g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(p.badge ?? '?', 64, 66); }
      api.renderer?.initTexture(tex);
    };
    loads.push(new Promise(done => { if (!p.icon) { draw(null); done(); return; } const img = new Image(); img.onload = () => { draw(img); done(); }; img.onerror = () => { draw(null); done(); }; img.src = p.icon; }));
  }
  (host.pending ??= []).push(Promise.all(loads));
  const first = looks.values().next().value;
  const make = () => {
    const g = new THREE.Group(), glass = [new THREE.Mesh(parts.body, first.glass), new THREE.Mesh(parts.neck, first.glass)], labels = [new THREE.Mesh(parts.label, first.label), new THREE.Mesh(parts.label, first.label)];
    labels[1].rotation.y = Math.PI; g.add(...glass, ...labels, new THREE.Mesh(parts.cap, gold));
    g.traverse(o => { o.castShadow = false; o.receiveShadow = false; });
    g.userData.set = id => { const l = looks.get(id); if (!l) return; for (const m of glass) m.material = l.glass; for (const m of labels) m.material = l.label; };
    return g;
  };
  (host.warmObjects ??= []).push(make());   // its two programs at load
  return make();
}
const fizzCost = session => Math.max(0, session.perkPrice - FIZZ_DISCOUNT);   // the perk price ladder (rules.js perkPrice), 1,000 off
// Co-op: the machine (where it is, its spin) is shared; the perk is the buyer's (their own missing perks, sent with the
// purchase); the host lets an untaken spin lapse and moves it with the shared random stream.
function setupFizz(api) {
  const { world, session, host, scene, toast, announce, audio, sync, camera } = api, root = world.root;
  const machines = []; root.traverse(o => { if (/^CASTLE_FIZZ_\d+$/.test(o.name)) { o.updateWorldMatrix(true, false); machines.push({ o, p: o.getWorldPosition(new THREE.Vector3()), slot: o.localToWorld(FIZZ_SLOT.clone()), yaw: new THREE.Euler().setFromQuaternion(o.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y, scale: o.getWorldScale(new THREE.Vector3()).y, start: !!o.userData.start }); } });
  if (!machines.length) { console.warn('[der-eisendrache] Wunderfizz missing (rebuild the map)'); return null; }
  const light = new THREE.PointLight(0x7ab8ff, 0, 260, 1.6); scene.add(light);
  const bottle = fizzBottle(api, PERKS); bottle.visible = false; scene.add(bottle);
  const fx = { loop: null, stopped: false, next: 0, i: 0 };   // this client's view of the current spin (sounds, which bottle shows)
  const at = (m, name, vol = .9) => sfxAt(name, m.p, camera, vol, 1600);
  const endLoop = () => { if (fx.loop) { fx.loop.pause(); fx.loop = null; } };
  const st = { at: 0, uses: 0, left: 4, spin: null };
  // the host picks the starting machine (an event: guests get it, late ones from the log)
  sync.on('fizzStart', d => { Object.assign(st, { at: d.at, uses: 0, left: d.left, spin: null }); });
  const pickStart = () => { st.spin = null; if (!sync.isHost) return; const s = machines.filter(m => m.start); sync.act('fizzStart', { at: machines.indexOf(s.length ? s[Math.floor(Math.random() * s.length)] : machines[0]), left: 3 + Math.floor(Math.random() * 4) }); };
  pickStart();
  const pool = () => PERKS.filter(p => !session.perks?.has(p.id) && perkUnlocked(p));
  const give = p => { if (api.perkInfo && !api.perkInfo[p.id]) api.perkInfo[p.id] = { name: p.name, price: p.price, color: p.color, icon: p.badge }; session.perks.add(p.id); session.markBought?.(p.id); session.health = session.maxHealth; };
  const byId = id => PERKS.find(p => p.id === id);
  sync.on('fizzBuy', (d, ctx) => { if (st.spin || !d.pool?.length) return; st.spin = { by: ctx.by, perk: byId(d.pool[Math.floor(ctx.rand() * d.pool.length)]), pool: d.pool, t: session.time, ready: false };
    Object.assign(fx, { stopped: false, next: 0, i: Math.floor(Math.random() * d.pool.length) }); endLoop(); at(machines[st.at], 'rand_perk_mach_start'); });
  sync.on('fizzTake', (d, ctx) => { if (!st.spin || st.spin.by !== ctx.by) return; if (ctx.mine) { give(st.spin.perk); audio?.play?.('perk', .8); toast?.(st.spin.perk.name, 3); } st.spin = null; if (++st.uses >= st.left) move(ctx.rand); });
  sync.on('fizzLapse', (d, ctx) => { if (!st.spin) return; st.spin = null; if (++st.uses >= st.left) move(ctx.rand); });
  host.on('reset', () => { endLoop(); bottle.visible = false; });
  for (const [i, m] of machines.entries()) world.addInteraction({
    position: m.p.clone().add(new THREE.Vector3(0, 45, 0)),
    hidden: () => i !== st.at,
    text: () => !session.power ? 'The power must be activated' : st.spin ? (st.spin.by !== sync.me ? 'Der Wunderfizz is in use' : st.spin.ready ? `Take ${st.spin.perk.name}` : 'Der Wunderfizz is spinning…') : pool().length ? `Der Wunderfizz · ${fizzCost(session)}` : 'You have every perk',
    use() {
      if (!session.power) return false;
      if (st.spin) { if (!st.spin.ready || st.spin.by !== sync.me) return false; sync.act('fizzTake'); return true; }
      const list = pool(); if (!list.length) return false;
      const cost = fizzCost(session);
      if (session.points < cost) { toast?.('Not enough points', 2); return false; }
      session.points -= cost; sync.act('fizzBuy', { pool: list.map(p => p.id) });
      return true;
    },
  });
  function move(rand = Math.random) {
    const from = machines[st.at]; let n = st.at; while (machines.length > 1 && n === st.at) n = Math.floor(rand() * machines.length); st.at = n; st.uses = 0; st.left = 3 + Math.floor(rand() * 4); announce?.('DER WUNDERFIZZ', 'HAS MOVED', 3);
    at(from, 'rand_perk_mach_leave'); at(machines[n], 'random_perk_strike', .7); at(machines[n], 'ball_drop');   // the ball leaves one machine and drops into the next
  }
  host.on('update', () => {
    const m = machines[st.at]; light.position.copy(m.p).add(new THREE.Vector3(0, 80, 0));
    light.intensity = session.power ? (st.spin && !st.spin.ready ? 2600 + Math.sin(session.time * 20) * 900 : 1400) : 0;
    if (st.spin && !st.spin.ready && session.time - st.spin.t > FIZZ_SPIN) { st.spin.ready = true; if (st.spin.by === sync.me) toast?.(`Der Wunderfizz · ${st.spin.perk.name}`, 3); }
    if (st.spin?.ready && session.time - st.spin.t > FIZZ_SPIN + FIZZ_TAKE && sync.isHost && !st.spin.lapsing) { st.spin.lapsing = true; sync.act('fizzLapse'); }   // not taken in time
    spinView(m);
  });
  // the bottle and the spin's sounds: start (at the buy), the loop from 0.4 s, the stop's wind-down from 1.5 s; the flicks
  // slow from 14 a second to about 2 as the spin ends
  function spinView(m) {
    const s = st.spin;
    if (!s) { if (bottle.visible) { bottle.visible = false; endLoop(); } return; }
    const age = session.time - s.t, k = Math.min(1, age / FIZZ_SPIN);
    if (!s.ready) {
      if (!fx.loop && !fx.stopped && age > .4) { fx.loop = at(m, 'rand_perk_mach_loop', .8); if (fx.loop) fx.loop.loop = true; }
      if (!fx.stopped && age > 1.5) { fx.stopped = true; endLoop(); at(m, 'rand_perk_mach_stop'); }
      if (age >= fx.next && s.pool.length) { fx.i = (fx.i + 1) % s.pool.length; if (s.pool.length > 1 && s.pool[fx.i] === s.perk.id && age < FIZZ_SPIN - .6) fx.i = (fx.i + 1) % s.pool.length; bottle.userData.set(s.pool[fx.i]); fx.next = age + .07 + .42 * k * k; }
    } else if (fx.landed !== s) { fx.landed = s; endLoop(); bottle.userData.set(s.perk.id); }
    const spin = s.ready ? 6 * FIZZ_SPIN * .7 + .9 * (age - FIZZ_SPIN) : 6 * age * (1 - .3 * k * k);   // 6 rad/s slowing to 0.6, then a slow turn
    bottle.position.copy(m.slot); if (s.ready) bottle.position.y += (1 - Math.cos((age - FIZZ_SPIN) * 2.2)) * .6 * m.scale;
    bottle.rotation.set(0, m.yaw + spin, 0); bottle.scale.setScalar(1.3 * m.scale); bottle.visible = true;
    bottle.updateMatrix(); bottle.updateMatrixWorld(true);
  }
  host.on('reset', pickStart);
  return { state: () => ({ at: st.at, uses: st.uses, left: st.left, spin: st.spin ? { perk: st.spin.perk.id, ready: st.spin.ready } : null, machines: machines.length }) };
}

const TESLA_AREA = new THREE.Box3(new THREE.Vector3(-340, 0, -2600), new THREE.Vector3(600, 0, -1850));   // the roof between the coils (x/z; floor cells measured at load)
// ---- Traps.
//   Death Ray (zm_castle_death_ray_trap.gsc): the lever on the rooftop (CASTLE_DEATHRAY), 1000, power. For 15 s the two
//   Tesla coils (CASTLE_BOLT_<n>) strike every zombie on the rooftop between them: killed by lightning; a player there
//   loses a quarter of their max health every 2 s. Cooldown 60 s or to the round's end. The area (user, 2026-10-18: it
//   missed most of the roof; it was a 760 x 260 box around CASTLE_TESLAZONE) is the roof's floor itself: 25-unit cells
//   in TESLA_AREA whose floor (a ray down) lies 80 below to 20 above the zone marker, measured once at load (BO3's
//   tesla_coil_zone is a brush volume the dump doesn't carry). While it runs the cells glow blue and arcs strike the
//   floor across the whole area, so you can see where it reaches.
//   Masher (zm_castle_masher_trap.gsc): three buttons (CASTLE_MASHBTN_<n>), 1500, power and the masher gate bought (the
//   gatehouse door: connect_gatehouse_to_lowercourtyard). For 20 s the gate slams down (116 in 0.25 s, back up, 0.25 s
//   pause), crushing whatever is under it (CASTLE_MASHZONE). Cooldown 60 s.
//   Rocket test fire (zm_castle_rocket_trap.gsc): not bought. 60 s after the teleporter is first used, then after 30-240
//   s (later 90-300 s plus a 120 s cooldown). As in BO3 (user, 2026-11-12: "make the rocket behave like it does in
//   actual DE with the closing door"), t = seconds into the test: 0 alarm, teleporter locked; 6 the Ragnarok wall
//   switch opens (until the burn ends); 7 standing under the engine hurts (25% health per 0.4 s); 9-19 the tunnel's two
//   blast doors (CASTLE_SM_rocket_tunnel_door_l/r, half discs) slide shut, crushing whoever is between them as they
//   meet; 20-40 the burn kills anything on the pad (CASTLE_ROCKETBLAST, radius 430, and the ring of
//   CASTLE_ROCKETFLAME_ vents); 40-47.5 the doors slide home and the teleporter unlocks. The phase is 'warn' then
//   'fire' and ends with the burn (bows.js starts its magma then); the reopening runs on rocket.re.
// Co-op: switching a trap on is an event (the switcher pays); its kills run on the host, each player takes its damage
// on their own client; the host schedules the rocket's test fires (its state goes to everyone).
// The blast door model is detailed on one side only and the two doors face opposite ways, so from either side of the shut
// doors one half was a door and the other a flat rust plate (2026-11-13). Each door gets a copy of its own pieces mirrored
// through the middle of its base plate (local z 4.5): seen from behind it is the mirror image of the other door's front,
// so both sides show one whole round door. Plain meshes, not instances (`noInstance`): a mirrored instance would be lit
// inside out. Safe to call twice.
export function doorBacks(root) {
  for (const name of ['CASTLE_SM_rocket_tunnel_door_l', 'CASTLE_SM_rocket_tunnel_door_r']) {
    const o = root.getObjectByName(name); if (!o || o.getObjectByName('door_back')) continue;
    o.updateWorldMatrix(true, true);
    const inv = o.matrixWorld.clone().invert(), parts = []; o.traverse(m => { if (m.isMesh && m.layers.mask !== 0) parts.push(m); });
    const back = new THREE.Group(); back.name = 'door_back'; back.scale.z = -1; back.position.z = 9; back.updateMatrix();
    for (const m of parts) {
      const c = new THREE.Mesh(m.geometry, m.material); c.applyMatrix4(inv.clone().multiply(m.matrixWorld)); c.updateMatrix();
      c.castShadow = m.castShadow; c.receiveShadow = m.receiveShadow; c.renderOrder = m.renderOrder; c.userData.noInstance = true; back.add(c);
    }
    o.add(back); back.updateMatrixWorld(true);
  }
}
export function setupTraps(api) {   // (exported for the test page)
  const { world, session, host, scene, enemies, player, toast, announce, audio, damage, sync } = api, root = world.root;
  const at = n => { const o = root.getObjectByName(n); return o ? o.getWorldPosition(new THREE.Vector3()) : null; };
  const fx = [];
  const boltMat = new THREE.LineBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: .95, blending: THREE.AdditiveBlending });
  function bolt(a, b) {   // a jagged lightning line, gone in a tenth of a second
    const pts = [a.clone()], n = 9;
    for (let i = 1; i < n; i++) { const t = i / n; pts.push(a.clone().lerp(b, t).add(new THREE.Vector3((Math.random() - .5) * 40, (Math.random() - .5) * 40, (Math.random() - .5) * 40))); }
    pts.push(b.clone()); const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), boltMat); scene.add(l); fx.push({ o: l, life: .1 });
  }
  const flameMat = new THREE.SpriteMaterial({ color: 0xff8a2a, transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false });
  const feet = () => player.getFeetPosition();
  // Death Ray
  const lever = at('CASTLE_DEATHRAY'), zone = at('CASTLE_TESLAZONE'), bolts = [at('CASTLE_BOLT_0'), at('CASTLE_BOLT_1')].filter(Boolean);
  const ray = { on: 0, cool: 0, hurtAt: 0 };
  const CELL = 25, cells = new Map(), cellKey = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  if (zone) {
    const down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
    for (let x = TESLA_AREA.min.x; x < TESLA_AREA.max.x; x += CELL) for (let z = TESLA_AREA.min.z; z < TESLA_AREA.max.z; z += CELL) {
      o.set(x + CELL / 2, zone.y + 60, z + CELL / 2); const h = world.raycast(new THREE.Ray(o, down), 0, 160);
      const y = h ? o.y - h.distance : null; if (y != null && y > zone.y - 80 && y < zone.y + 20) cells.set(cellKey(o.x, o.z), { x: o.x, y, z: o.z });
    }
  }
  const inTesla = p => { const c = cells.get(cellKey(p.x, p.z)); return !!c && p.y > c.y - 40 && p.y < c.y + 160; };
  // the glow: one quad per cell just above its floor, shown while the ray runs
  const cellList = [...cells.values()], glowMat = new THREE.MeshBasicMaterial({ color: 0x7fc4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const glow = cellList.length ? (() => {
    const v = [], h = CELL / 2;
    for (const c of cellList) { const y = c.y + 1.5; v.push(c.x - h, y, c.z - h, c.x + h, y, c.z - h, c.x + h, y, c.z + h, c.x - h, y, c.z - h, c.x + h, y, c.z + h, c.x - h, y, c.z + h); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    const m = new THREE.Mesh(g, glowMat); m.frustumCulled = false; m.visible = false; m.renderOrder = 6; scene.add(m); host.warmObjects?.push(m); return m;
  })() : null;
  if (lever && zone && bolts.length) world.addInteraction({
    position: lever, text: () => !session.power ? 'The power must be activated' : ray.on > session.time ? '' : ray.cool > session.time ? 'The Death Ray is cooling down' : 'Activate the Death Ray · 1000',
    use() { if (!session.power || ray.on > session.time || ray.cool > session.time) return false; if (session.points < 1000) { toast?.('Not enough points', 2); return false; }
      session.points -= 1000; sync.act('rayOn'); return true; },
  });
  sync.on('rayOn', () => { if (ray.on > session.time) return; ray.on = session.time + 15; ray.cool = ray.on + 60; audio?.play?.('buy'); announce?.('DEATH RAY', '', 2); });
  host.on('roundEnd', () => { if (ray.on < session.time) ray.cool = 0; });
  // Masher
  const btns = []; root.traverse(o => { if (/^CASTLE_MASHBTN_\d+$/.test(o.name)) btns.push(o.getWorldPosition(new THREE.Vector3())); });
  const mashZone = at('CASTLE_MASHZONE'), mashDoor = [...world.doors.values()].find(d => /connectgatehousetolowercourtyard/.test(d.name));
  const mash = { on: 0, cool: 0, t: 0 };
  const gate = mashDoor?.parts?.[0]?.slides?.[0];
  for (const b of btns) world.addInteraction({
    position: b, text: () => !session.power ? 'The power must be activated' : !(mashDoor && world.isOpen(mashDoor, session)) ? 'Open the gate to use the masher' : mash.on > session.time ? '' : mash.cool > session.time ? 'The masher is cooling down' : 'Activate the masher · 1500',
    use() { if (!session.power || !(mashDoor && world.isOpen(mashDoor, session)) || mash.on > session.time || mash.cool > session.time) return false;
      if (session.points < 1500) { toast?.('Not enough points', 2); return false; }
      session.points -= 1500; sync.act('mashOn'); return true; },
  });
  sync.on('mashOn', () => { if (mash.on > session.time) return; mash.on = session.time + 20; mash.cool = mash.on + 60; mash.t = 0; audio?.play?.('buy'); });
  // Rocket test fire
  const blast = at('CASTLE_ROCKETBLAST'), vents = []; root.traverse(o => { if (/^CASTLE_ROCKETFLAME_\d+$/.test(o.name)) vents.push(o.getWorldPosition(new THREE.Vector3())); });
  const rocket = { armed: null, next: null, phase: null, t0: 0, re: null, cue: -1, alarm: -1, vo: -1, k: 0 }, tp = world.teleporters?.find(t => t.name === 'rocketpad');
  // the tunnel's blast doors: each a half disc (local x 0..256 out from its flat edge, y +-256, z 0..19 thick) that slides
  // along the door line until the flat edges meet. merge-props draws their pieces as instances (no meshes left under the
  // node), so the collider is a half cylinder of the same size on a scripted mover that follows the slide.
  const DOOR_SHUT = 10, DOOR_OPEN = 7.5, camera = api.camera;
  // Heard only down at the rocket (`nearRocket`, 2026-11-13, user: "should only happen when down there"): it played for everyone, anywhere in the castle.
  // Maxis on the PA (vox_maxis_rocket_pa_*, the castle's English voice bank), at the script's times: the test begins,
  // the doors, the count from ten at 9 s, "initiating" as the engine lights; "complete" when the burn ends
  const PA = [[0, 'begin'], [7, 'doors'], ...['ten', 'nine', 'eight', 'seven', 'six', 'five', 'four', 'three', 'two', 'one'].map((n, i) => [9 + i, n]), [19, 'initiating']];
  doorBacks(root);
  const doors = [['CASTLE_SM_rocket_tunnel_door_l', -24.5, 92.5], ['CASTLE_SM_rocket_tunnel_door_r', 25.5, -92.5]].map(([name, dx, dz]) => {
    const o = root.getObjectByName(name); if (!o) return null;
    o.updateWorldMatrix(true, false);
    const g = new THREE.CylinderGeometry(256, 256, 29, 20, 1, false, 0, Math.PI).rotateX(Math.PI / 2).translate(0, 0, 4.5), solid = new THREE.Mesh(g);   // (z -10..19: the door and its mirrored back)
    solid.matrixWorld.copy(o.matrixWorld);
    const col = world.addScriptedMover?.([solid], { exact: true }) ?? null; if (col) col.disabled = true;
    return { o, open: o.getWorldPosition(new THREE.Vector3()), d: new THREE.Vector3(dx, 0, dz), col, p: new THREE.Vector3(), off: new THREE.Vector3() };
  }).filter(Boolean);
  // the door model has no back faces (each door showed its ribs and the room behind from one side): its metal is drawn two-sided
  if (doors.length) { const seen = new Set(); scene.traverse(o => { for (const m of [o.material].flat()) if (m && !seen.has(m) && /a10_blast_door_(rim|quarter|tileable|lrg_gear|grate)/.test(m.name ?? '')) { seen.add(m); m.side = THREE.DoubleSide; } }); }
  const doorMid = doors.length === 2 ? doors[0].open.clone().add(doors[0].d).add(doors[1].open).add(doors[1].d).multiplyScalar(.5) : null;
  const doorU = doors.length === 2 ? doors[1].open.clone().sub(doors[0].open).setY(0) : null, doorGap = doorU?.length() ?? 0; doorU?.normalize();
  // Zombies and the doors: the navmesh doesn't change, so a zombie's path still runs through the shut doors. While a
  // leaf covers its place on the door line, a zombie is held on the side it came from, clear of the door (the host
  // moves the zombies; a step of more than 150 past the door is a way round, not a way through).
  const doorN = doorU ? new THREE.Vector3(doorU.z, 0, -doorU.x) : null, slab = [0, 0];
  if (doorN) for (const d of doors) { const c = d.open.clone().sub(doorMid).dot(doorN), zn = new THREE.Vector3(0, 0, 1).transformDirection(d.o.matrixWorld).dot(doorN), far = c + 19 * zn, near = c - 10 * zn; slab[0] = Math.min(slab[0], near, far); slab[1] = Math.max(slab[1], near, far); }
  // A held zombie beats on the door (its attack clip, looped) instead of walking on the spot (2026-11-13); guests work
  // out the same from the positions the host sends: within 14 of the line a zombie is held on.
  const holdZombies = k => {
    if (!doorN) return;
    const open = doorGap * (1 - k) / 2 - 12, lo = slab[0] - 30, hi = slab[1] + 30, mid = (slab[0] + slab[1]) / 2, now = performance.now() / 1000;
    for (const z of enemies.list) {
      const p = z.root.position, x = p.x - doorMid.x, dz = p.z - doorMid.z, c = x * doorN.x + dz * doorN.z, along = Math.abs(x * doorU.x + dz * doorU.z);
      const at = c <= lo ? -1 : c >= hi ? 1 : 0, covered = k > 0 && along >= open && along < 300 && Math.abs(p.y - doorMid.y) < 300 && c > lo - 150 && c < hi + 150;
      if (!covered) z._doorSide = at || (c < mid ? -1 : 1);
      else {
        const side = z._doorSide ??= at || (c < mid ? -1 : 1), to = (side < 0 ? lo : hi) - c;
        if (sync.isHost) { if (at !== side) { p.x += to * doorN.x; p.z += to * doorN.z; z._doorHeld = now; } }
        else if (Math.abs(to) < 14) z._doorHeld = now;
      }
      const held = covered && now - (z._doorHeld ?? -9) < .5;
      if (held) { if (z.state === 'chase' && z.rig?.current === 'walk' && z.rig.play('attack', true, 1, .2)) z._doorBeat = true; }
      else if (z._doorBeat) { z._doorBeat = false; if (z.state === 'chase' && z.rig?.current === 'attack') z.rig.play('walk', true, 1, .2); }
    }
  };
  const setDoors = k => {   // 0 open .. 1 shut
    if (k > 0 || rocket.k > 0) holdZombies(k);
    if (k === rocket.k) { for (const d of doors) if (d.col && !d.col.prev.equals(d.col.offset)) d.col.move(d.off); return; }
    rocket.k = k;
    for (const d of doors) { d.off.copy(d.d).multiplyScalar(k); moveNode(d.o, d.p.copy(d.open).add(d.off)); if (d.col) { d.col.disabled = k <= 0; d.col.move(d.off); } }
  };
  // between the doors: within the gap along the door line and inside their thickness across it
  const inSlot = (p, k) => { if (!doorMid) return false; const x = p.x - doorMid.x, z = p.z - doorMid.z, along = Math.abs(x * doorU.x + z * doorU.z), across = Math.abs(x * doorU.z - z * doorU.x); return across < 26 && along < doorGap * (1 - k) / 2 + 14 && Math.abs(p.y - doorMid.y) < 256; };
  const nearRocket = () => !!camera && (camera.position.distanceTo(blast) < 2600 || (!!doorMid && camera.position.distanceTo(doorMid) < 2200));
  let burn = null, doorHum = null;
  const hush = () => { burn?.pause(); doorHum?.pause(); burn = doorHum = null; };
  const rocketLight = new THREE.PointLight(0xff7a2a, 0, 1600, 1.4); if (blast) { rocketLight.position.copy(blast).add(new THREE.Vector3(0, 200, 0)); scene.add(rocketLight); }
  const onPad = p => blast && (Math.hypot(p.x - blast.x, p.z - blast.z) < 430 || vents.some(v => Math.hypot(p.x - v.x, p.z - v.z) < 90)) && Math.abs(p.y - blast.y) < 260;
  let zap = 0;
  host.on('update', dt => {
    dt = dt || 1 / 60; const now = session.time;
    for (const f of [...fx]) { f.life -= dt; if (f.v) { f.o.position.addScaledVector(f.v, dt); f.o.scale.setScalar(f.o.scale.x + 120 * dt); f.o.material.opacity = Math.max(0, f.life / .7) * .85; } if (f.life <= 0) { f.o.removeFromParent(); fx.splice(fx.indexOf(f), 1); } }
    // death ray
    if (ray.on > now) {
      zap -= dt;
      if (zap <= 0) { zap = .12;
        for (let k = 0; k < 3 && cellList.length; k++) { const c = cellList[Math.floor(Math.random() * cellList.length)]; bolt(bolts[Math.floor(Math.random() * bolts.length)], new THREE.Vector3(c.x, c.y + 2, c.z)); }   // arcs across the whole area
        for (const z of [...enemies.list]) { const p = z.root.position; if (!inTesla(p)) continue; const src = bolts[Math.floor(Math.random() * bolts.length)]; bolt(src, p.clone().add(new THREE.Vector3(0, 45, 0))); if (sync.isHost) enemies.hurt(z, z.kind === 'panzer' ? 2000 : 1e9, false, false, 'electric'); }
        if (Math.random() < .5) bolt(bolts[0], bolts[bolts.length - 1]);
      }
      if (glow) { glow.visible = true; glowMat.opacity = .14 + Math.random() * .16; }
      const f = feet(); if (inTesla(f) && now - ray.hurtAt > 2) { ray.hurtAt = now; bolt(bolts[0], f.clone().add(new THREE.Vector3(0, 40, 0))); damage(session.maxHealth / 4); audio?.play?.('teslaHit'); }
    } else if (glow?.visible) glow.visible = false;
    // masher: down 0.25 s, up 0.25 s, 0.25 s pause
    if (gate && mash.on > now) {
      mash.t = (mash.t + dt) % .75; const k = mash.t < .25 ? mash.t / .25 : mash.t < .5 ? 1 - (mash.t - .25) / .25 : 0;
      mashDoor.parts[0].object.visible = gate.object.visible = true; gate.object.position.copy(gate.base).addScaledVector(gate.move, 1 - k); gate.object.updateMatrixWorld(true);
      if (k > .85 && mashZone) {
        if (sync.isHost) for (const z of [...enemies.list]) { const p = z.root.position; if (Math.abs(p.x - mashZone.x) < 70 && Math.abs(p.z - mashZone.z) < 45 && Math.abs(p.y - (mashZone.y - 90)) < 120) enemies.hurt(z, z.kind === 'panzer' ? 3000 : 1e9, false, false, 'explosion'); }
        const f = feet(); if (Math.abs(f.x - mashZone.x) < 60 && Math.abs(f.z - mashZone.z) < 35 && Math.abs(f.y - (mashZone.y - 90)) < 100) damage(session.maxHealth);
      }
    } else if (gate && mash.on && mash.on <= now) { gate.object.position.copy(gate.base).add(gate.move); gate.object.updateMatrixWorld(true); mashDoor.parts[0].object.visible = false; mash.on = 0; }
    // rocket
    if (!blast) return;
    if (sync.isHost && rocket.next == null && session.flags.has('castle:flag:castleteleporterused')) rocket.next = now + 60 + 30 + Math.random() * 210;
    if (sync.isHost && rocket.phase == null && rocket.re == null && rocket.next != null && now >= rocket.next) { rocket.phase = 'warn'; rocket.t0 = now; }
    if (tp) tp.locked = !!rocket.phase || rocket.re != null;
    const cue = (n, at, t, fn) => { if (rocket.cue < n && t >= at) { rocket.cue = n; if (t - at < 1.5) fn(); } };   // (a player who joins mid-test hears only what is still current)
    if (rocket.phase) {
      const t = now - rocket.t0, k = Math.min(1, Math.max(0, (t - 9) / DOOR_SHUT));
      rocket.phase = t >= 20 ? 'fire' : 'warn';
      cue(0, 0, t, () => { announce?.('ROCKET TEST FIRE', 'CLEAR THE LAUNCH PAD · BLAST DOORS CLOSE IN 9 SECONDS', 5); });
      const a = t < 20 ? Math.floor(t / 4) : -1; if (a >= 0 && a !== rocket.alarm) { rocket.alarm = a; if (t - a * 4 < 1.5) sfxAt('rocket_alarm', doorMid ?? blast, camera, .5, 2600); }
      while (rocket.vo + 1 < PA.length && t >= PA[rocket.vo + 1][0]) { rocket.vo++; if (t - PA[rocket.vo][0] < 1 && nearRocket()) sfx('rocket_pa_' + PA[rocket.vo][1], .7); }
      cue(1, 9, t, () => { if (nearRocket()) toast?.('The blast doors are closing · ignition in 11 seconds'); if (doorMid) { sfxAt('rocket_door_start', doorMid, camera, .8, 2600); doorHum = sfx('rocket_door_lp', 0); doorHum.loop = true; } });
      cue(2, 19, t, () => { doorHum?.pause(); doorHum = null; if (doorMid) sfxAt('rocket_door_stop', doorMid, camera, .9, 2600); });
      cue(3, 20, t, () => { sfxAt('rocket_ignite', blast, camera, 1, 3800); burn = sfx('rocket_burn_lp', 0); burn.loop = true; });
      setDoors(k);
      // caught between the doors as they meet (BO3 kills a player touching both)
      if (k > 0 && k < 1 && doorGap * (1 - k) < 46) {
        if (inSlot(feet(), k)) damage(session.maxHealth * 10);
        if (sync.isHost) for (const z of [...enemies.list]) if (z.kind !== 'panzer' && inSlot(z.root.position, k)) enemies.hurt(z, 1e9, false, false, 'crush');
      }
      if (t >= 7 && t < 20 && Math.hypot(feet().x - blast.x, feet().z - blast.z) < 200 && Math.abs(feet().y - blast.y) < 260) damage(session.maxHealth * .625 * dt);
      if (t >= 20 && t < 40) {
        rocketLight.intensity = 9000 + Math.random() * 3000;
        if (Math.random() < .7) for (const v of [blast, ...vents]) { const sp = new THREE.Sprite(flameMat); sp.position.copy(v).add(new THREE.Vector3((Math.random() - .5) * 60, 20, (Math.random() - .5) * 60)); sp.scale.setScalar(70); scene.add(sp); fx.push({ o: sp, v: new THREE.Vector3((Math.random() - .5) * 60, 260 + Math.random() * 200, (Math.random() - .5) * 60), life: .7 }); }
        if (sync.isHost) for (const z of [...enemies.list]) if (onPad(z.root.position)) enemies.hurt(z, z.kind === 'panzer' ? 1500 * dt : 1e9, false, false, 'fire');
        if (onPad(feet())) damage(session.maxHealth * 2 * dt);
      } else rocketLight.intensity = 0;
      if (t >= 40 && sync.isHost) { rocket.phase = null; rocket.re = now; rocket.next = now + DOOR_OPEN + 120 + 90 + Math.random() * 210; }
    }
    if (!rocket.phase) {
      if (rocket.cue >= 0 || rocket.alarm >= 0) {   // the burn just ended (or the test was cut short)
        if (rocket.cue >= 3 && rocket.re != null && now - rocket.re < 1.5) { if (nearRocket()) sfx('rocket_pa_complete', .7); if (nearRocket()) toast?.('Rocket test complete · the blast doors are opening'); if (doorMid) { sfxAt('rocket_door_start', doorMid, camera, .8, 2600); doorHum?.pause(); doorHum = sfx('rocket_door_lp', 0); doorHum.loop = true; } }
        rocket.cue = rocket.alarm = rocket.vo = -1; rocketLight.intensity = 0; burn?.pause(); burn = null;
      }
      if (rocket.re != null) {
        const k = 1 - Math.min(1, Math.max(0, (now - rocket.re) / DOOR_OPEN));
        setDoors(k);
        if (k <= 0) { rocket.re = null; if (doorHum) { doorHum.pause(); doorHum = null; if (doorMid) sfxAt('rocket_door_stop', doorMid, camera, .9, 2600); } }
      } else if (rocket.k) setDoors(0);
    }
    if (burn && camera) setVol(burn, .85 * Math.max(0, 1 - camera.position.distanceTo(blast) / 3600) ** 1.5);
    if (doorHum && camera && doorMid) setVol(doorHum, .7 * Math.max(0, 1 - camera.position.distanceTo(doorMid) / 2600) ** 1.5);
  });
  // the rocket: the host's schedule
  sync.shared('rocket', () => ({ next: rocket.next == null ? null : rocket.next - session.time, phase: rocket.phase, t: rocket.phase ? session.time - rocket.t0 : 0, re: rocket.re == null ? null : session.time - rocket.re }),
    s => { rocket.next = s.next == null ? null : session.time + s.next; if (s.phase) { if (!rocket.phase) rocket.t0 = session.time - s.t; rocket.phase = s.phase; } else rocket.phase = null; if (s.re == null) rocket.re = null; else if (rocket.re == null) rocket.re = session.time - s.re; });
  host.on('reset', () => { ray.on = ray.cool = 0; mash.on = mash.cool = 0; rocket.next = rocket.phase = rocket.re = null; rocket.cue = rocket.alarm = rocket.vo = -1; hush(); setDoors(0); rocketLight.intensity = 0; if (tp) tp.locked = false; for (const f of fx) f.o.removeFromParent(); fx.length = 0; });
  return { inTesla, teslaCells: () => cells.size, rocketNow: () => { if (sync.isHost && rocket.phase == null && rocket.re == null) rocket.next = session.time; }, state: () => ({ ray: { on: ray.on > session.time, cool: Math.max(0, Math.round(ray.cool - session.time)) }, mash: { on: mash.on > session.time, gate: !!gate, buttons: btns.length }, rocket: { next: rocket.next && Math.round(rocket.next - session.time), phase: rocket.phase, t: rocket.phase ? session.time - rocket.t0 : null, door: rocket.k, switch: !!rocket.phase && session.time - rocket.t0 >= 6, doorLine: doorMid && { mid: doorMid.toArray().map(Math.round), n: [doorN.x, doorN.z] }, beating: enemies.list.filter(z => z._doorBeat).length, backs: doors.map(d => { const b = d.o.getObjectByName('door_back'); return b ? b.children.filter(c => c.isMesh && !c.isInstancedMesh && c.layers.mask !== 0).length : 0; }) } }),
    fireRocket: () => { rocket.next = session.time; } };
}

// ---- Out of bounds (2026-10-17). BO3 rings the castle with kill triggers below its walls and over the valley; the
// port's outer edges are open drops (the collision stops at the playable area). A player who falls out of the castle
// comes back to where they last stood on the navmesh a few seconds earlier, with a share of their health gone, instead
// of falling for ever (BO3 downs you outright; solo that would be the game).
function setupBounds({ world, player, host, session, damage, toast, audio }, { lowgrav }) {
  const safe = [];   // grounded navmesh spots, one every 0.5 s, the last 8 (~4 s back: before the step off the edge)
  let t = 0, air = 0, flying = false, fallen = 0;
  const pre = world.prePlayer; world.prePlayer = dt => (flying = !!pre?.(dt));   // the landing pads' flights
  const floor = (world.bounds?.min.y ?? 0) - 200;
  host.on('update', dt => {
    if (!dt || session.phase === 'gameover' || session.phase === 'preparing') return;
    const feet = player.getFeetPosition();
    if (flying) { air = 0; return; }
    if (player.onFloor) {
      air = 0;
      if ((t += dt) >= .5) { t = 0; const p = world.closest(feet, { x: 40, y: 80, z: 40 }); if (p && Math.abs(p.y - feet.y) < 60 && p.distanceTo(feet) < 56) { safe.push(feet.clone()); if (safe.length > 8) safe.shift(); } }
    } else air += dt;
    // a long free fall (low gravity jumps last ~1.2 s, a wall-run holds you level) or well under the lowest floor
    const slow = lowgrav?.state?.().inside;
    const lost = feet.y < floor || (air > (slow ? 5 : 3.2) && player.velocity.y < -700);
    if (!lost || !safe.length) return;
    const back = safe[0];
    player.setPosition(back.clone().add(new THREE.Vector3(0, 4, 0))); player.velocity.set(0, 0, 0); air = 0; safe.length = 0; safe.push(back);
    damage(Math.round(session.maxHealth * .45)); toast('You fell from the castle', 3);
    fallen++;
  });
  host.on('reset', () => { safe.length = 0; air = 0; t = 0; });
  return { state: () => ({ safe: safe.length, air: Math.round(air * 10) / 10, floor, fallen }) };
}

// The bows on other maps (2026-11-17, relics: bo3-weapons/relics.js): an earned bow out of the Mystery Box draws, flies,
// burns and bursts with its element as it does here. bows.js runs in its offMap mode (the weapon only: no quests, props,
// prompts or castle colliders). In a co-op room it always runs: the host deals a teammate's element damage. The
// Heloderma Bow (a box gun) draws, charges and nocks through it too, so it runs wherever that gun is built.
function offMapBows(api) {
  if (!api.data?.weapons?.[BOW] || !api.host) return;
  let owned = false; try { owned = Object.entries(JSON.parse(localStorage.getItem('kino.mods.progression'))?.rewards ?? {}).some(([k, v]) => v && /^relic\.bow/.test(k)); } catch {}
  if (!owned && !window.kino?.coop?.id && !api.data.weapons.bo3_bow) return;   // a bow relic can come out of this player's box; the Heloderma (bo3-weapons) is a bow on every map
  api.sync ??= createSync(api);
  const bows = setupBows(api, { offMap: true });
  window.kino ??= {}; window.kino.offMapBows = bows;   // testing handle (kino.castle stays the castle's alone)
}
