// Fallow Crossing's ambience (2026-12-12). Every sound is made in the browser at runtime with WebAudio: no sound files,
// so nothing ripped. It all goes into the game's master gain (audio.master), so the volume setting and mute apply, and
// the engine's audio watchdog owns the context (never suspended here). Local to each player, nothing synced.
//   wind     brown noise through a lowpass that opens with the gusts, plus a thin whistle on the strong ones; under a
//            roof it drops and goes dull (how open the sky is: five collision rays up from the camera, one a tick)
//   room     a low hum of still air indoors
//   day      songbirds (a falling whistle, a trill, a run of chips), more of them in the morning; crows now and then
//   night    a cricket chorus (three looped insects at different pitches, quiet while a zombie is within 600 units),
//            an owl's hoo, hoo-hoo-hoo
//   lamps    the mains buzz of the nearest lit street lamp (the lamp list and lampOn come from look.js)
//   fires    the burn barrels' roar and crackle (positions from atmo.js)
//   gusts    chain-link rattles and a rusty sign's creak when the wind gets up
// The wind state (gust 0..1, direction) is simulated even before the audio starts: atmo.js blows the litter with it.
// ?noAmbience switches the sound off; debug: kino.fallowAmbience = { state(), set(k, v), play(kind) }.
import * as THREE from 'three';

const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const R = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const LEVEL = { out: 1, wind: .2, whistle: .05, room: .07, crickets: .03, birds: .06, crow: .05, owl: .07, hum: .035, fire: .09, crackle: .12, rattle: .05, creak: .04 };
const HUM_RANGE = 340, FIRE_RANGE = 700, HUSH = 600;   // units

export function setupFallowAmbience(api, look, { fires = [] } = {}) {
  const { host, camera, audio, world, enemies } = api;
  const off = new URLSearchParams(location.search).has('noAmbience');
  const wind = { gust: .3, to: .3, next: 0, dir: new THREE.Vector3(.94, 0, .34) };   // read by atmo.js
  const st = { built: false, open: .6, hush: 0, tick: 0, played: {}, last: '', due: { bird: 4, crow: 25, owl: 12, rattle: 18, creak: 14 }, gustHi: false, lamp: null, fire: null };
  const L = { ...LEVEL };
  let ctx = null, N = {};

  // ---- how open the sky is -------------------------------------------------------------------------------------
  const ray = new THREE.Ray(), sky = [1, 1, 1, 1, 1], DIRS = [[0, 1, 0], [.57, .82, 0], [-.57, .82, 0], [0, .82, .57], [0, .82, -.57]]; let ri = 0;
  const open = c => {
    if (!world?.collision?.rayIntersect) return null;
    ray.origin.copy(c); ray.direction.fromArray(DIRS[ri]); sky[ri] = world.collision.rayIntersect(ray, 0, 4000) ? 0 : 1; ri = (ri + 1) % 5;
    return (sky[0] * 2 + sky[1] + sky[2] + sky[3] + sky[4]) / 6;
  };

  // ---- the graph, made once the game's audio context exists ------------------------------------------------------
  const noise = (sec, brown) => {   // a mono noise buffer; brown = integrated (the wind's rumble)
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
    if (brown) { const f = Math.min(n, 2048); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); } }   // the loop seam
    return b;
  };
  const cricket = (f, period, pulses) => {   // one insect: `pulses` 16 ms pulses of a sine at f, every `period` s (looped whole)
    const sr = ctx.sampleRate, reps = Math.max(1, Math.round(2.4 / period)), n = Math.round(sr * period) * reps, b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    const pl = .016 * sr, gap = .011 * sr, per = Math.round(sr * period);
    for (let r = 0; r < reps; r++) { const amp = .7 + .3 * Math.random(); for (let p = 0; p < pulses; p++) { const s0 = r * per + p * (pl + gap);
      for (let i = 0; i < pl; i++) { const j = s0 + i; if (j >= n) break; d[j] = amp * Math.sin(Math.PI * i / pl) ** 2 * Math.sin(2 * Math.PI * f * j / sr); } } }
    return b;
  };
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const loop = (buf, to, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(ctx.currentTime, Math.random() * buf.duration); return s; };
  function build() {
    ctx = audio.ctx; st.built = true;
    const out = gain(L.out, audio.master), white = noise(3, false), brown = noise(6, true);
    N = { out, white };
    // wind
    N.windF = ctx.createBiquadFilter(); N.windF.type = 'lowpass'; N.windF.frequency.value = 500; N.windF.Q.value = .4;
    N.windG = gain(0, out); N.windF.connect(N.windG); loop(brown, N.windF);
    N.whF = ctx.createBiquadFilter(); N.whF.type = 'bandpass'; N.whF.frequency.value = 900; N.whF.Q.value = 9;
    N.whG = gain(0, out); N.whF.connect(N.whG); loop(white, N.whF);
    // room tone
    N.roomF = ctx.createBiquadFilter(); N.roomF.type = 'lowpass'; N.roomF.frequency.value = 140;
    N.roomG = gain(0, out); N.roomF.connect(N.roomG); loop(brown, N.roomF, .7);
    // crickets
    N.crG = gain(0, out);
    [[4300, .42, 3, -.65], [4750, .55, 4, .15], [5150, .36, 3, .7]].forEach(([f, per, p, pan]) => {
      const pn = ctx.createStereoPanner(); pn.pan.value = pan; pn.connect(N.crG); loop(cricket(f, per, p), pn, R(.97, 1.03)); });
    // the lamp's buzz: 120 Hz mains with its harmonics, panned to the lamp
    N.humP = ctx.createStereoPanner(); N.humP.connect(out); N.humG = gain(0, N.humP);
    N.humF = ctx.createBiquadFilter(); N.humF.type = 'bandpass'; N.humF.frequency.value = 360; N.humF.Q.value = .9; N.humF.connect(N.humG);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 120; o1.connect(N.humF); o1.start();
    const o2 = ctx.createOscillator(); o2.frequency.value = 240; o2.connect(gain(.3, N.humG)); o2.start();   // the hum's body
    // the burn barrels: a lowpassed roar, panned to the nearest fire; the crackles are one-shots
    N.fireP = ctx.createStereoPanner(); N.fireP.connect(out); N.fireG = gain(0, N.fireP);
    N.fireF = ctx.createBiquadFilter(); N.fireF.type = 'lowpass'; N.fireF.frequency.value = 420; N.fireF.connect(N.fireG); loop(brown, N.fireF, 1.6);
  }

  // ---- one-shots -----------------------------------------------------------------------------------------------
  const right = new THREE.Vector3(), tmp = new THREE.Vector3();
  const panOf = p => { right.setFromMatrixColumn(camera.matrixWorld, 0); tmp.copy(p).sub(camera.position); tmp.y = 0; const l = tmp.length(); return l < 1 ? 0 : Math.max(-1, Math.min(1, tmp.dot(right) / l)); };
  const voice = (pan, v, lp = 9000) => {   // a one-shot's output: lowpass (distance) -> gain -> panner -> out
    const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(N.out);
    const g = gain(v, p), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.connect(g); return f;
  };
  const env = (g, t, a, hold, rel, peak = 1) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(.0005, t + a + hold + rel); g.gain.setValueAtTime(0, t + a + hold + rel + .01); };
  const tone = (to, t, dur, type, f0, f1, a = .01, rel = .06, peak = 1) => {   // an oscillator with an envelope, gliding f0 -> f1
    const o = ctx.createOscillator(), g = gain(0, to); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, a, Math.max(0, dur - a - rel), rel, peak); o.connect(g); o.start(t); o.stop(t + dur + .05); return o;
  };
  const burst = (to, t, dur, peak = 1) => { const s = ctx.createBufferSource(), g = gain(0, to); s.buffer = N.white; s.connect(g); env(g, t, .002, dur * .3, dur * .7, peak); s.start(t, Math.random() * 2.5); s.stop(t + dur + .03); };
  const SHOTS = {
    bird() {   // three kinds of songbird, somewhere off in the yards
      const t = ctx.currentTime + .02, v = voice(R(-.9, .9), L.birds * R(.35, 1), R(5000, 9000)), kind = pick(['whistle', 'trill', 'chips']);
      if (kind === 'whistle') { let x = t; const n = 2 + (Math.random() * 4 | 0), f = R(2600, 3800); for (let i = 0; i < n; i++) { const d = R(.1, .22); tone(v, x, d, 'sine', f * R(1, 1.25), f * R(.7, .9), .015, .05, R(.6, 1)); x += d + R(.05, .16); } }
      else if (kind === 'trill') { const o = tone(v, t, R(.5, 1.1), 'sine', R(3200, 4200), R(2800, 3600), .04, .12), m = ctx.createOscillator(), md = gain(R(350, 700)); m.frequency.value = R(22, 38); m.connect(md); md.connect(o.frequency); m.start(t); m.stop(t + 1.3); }
      else { let x = t; const n = 3 + (Math.random() * 6 | 0), f = R(5200, 6800); for (let i = 0; i < n; i++) { tone(v, x, .035, 'sine', f, f * .62, .004, .025); x += R(.07, .13); } }
    },
    crow() {   // a rough caw or three: a sawtooth with a growl, through two formants
      const t = ctx.currentTime + .02, v = voice(R(-1, 1), L.crow * R(.5, 1), 4200), b1 = ctx.createBiquadFilter(), b2 = ctx.createBiquadFilter();
      b1.type = b2.type = 'bandpass'; b1.frequency.value = R(1100, 1400); b2.frequency.value = R(2300, 2800); b1.Q.value = 3; b2.Q.value = 4; b1.connect(v); b2.connect(v);
      const n = 1 + (Math.random() * 3 | 0), f = R(430, 560);
      for (let i = 0; i < n; i++) { const x = t + i * R(.42, .55), d = R(.26, .36), o = tone(b1, x, d, 'sawtooth', f * 1.08, f * .88, .02, .12, 1); o.connect(b2);
        const m = ctx.createOscillator(), md = gain(f * .09); m.frequency.value = R(55, 80); m.connect(md); md.connect(o.frequency); m.start(x); m.stop(x + d + .05); }
    },
    owl() {   // hoo .. hoo-hoo-hoo, low and soft
      const t = ctx.currentTime + .02, v = voice(R(-1, 1), L.owl * R(.5, 1), 1100), f = R(310, 370);
      const hoo = (x, d) => { tone(v, x, d, 'sine', f * .96, f * 1.02, .07, .12); tone(v, x, d, 'sine', f * 1.92, f * 2.04, .07, .12, .12); };
      hoo(t, .42); const x = t + R(.8, 1.1); hoo(x, .2); hoo(x + .3, .2); hoo(x + .6, .38);
    },
    rattle() {   // chain-link shaken by the gust: a run of metallic ticks
      const t = ctx.currentTime + .02, v = voice(R(-1, 1), L.rattle * (.5 + .5 * wind.gust) * (.4 + .6 * st.open), 7000), b = ctx.createBiquadFilter(), h = ctx.createBiquadFilter();
      b.type = 'bandpass'; b.frequency.value = R(2400, 3600); b.Q.value = 5; h.type = 'highpass'; h.frequency.value = 1500; b.connect(h); h.connect(v);
      let x = t; const end = t + R(.4, 1.1); while (x < end) { burst(b, x, R(.006, .02), R(.3, 1)); x += R(.012, .07); }
    },
    creak() {   // a rusty sign on its hinge: a slow pulse train through a sweeping resonance
      const t = ctx.currentTime + .02, d = R(.6, 1.4), v = voice(R(-1, 1), L.creak * (.4 + .6 * st.open), 3000), b = ctx.createBiquadFilter();
      b.type = 'bandpass'; b.Q.value = 7; b.frequency.setValueAtTime(R(600, 900), t); b.frequency.linearRampToValueAtTime(R(900, 1400), t + d); b.connect(v);
      tone(b, t, d, 'sawtooth', R(16, 24), R(26, 40), .08, .2, 1);
    },
    crackle() {   // a pop from the nearest burn barrel
      if (!st.fire) return; const t = ctx.currentTime + .01, v = voice(st.fire.pan, L.crackle * st.fire.k * R(.3, 1), R(3000, 7000)), h = ctx.createBiquadFilter();
      h.type = 'highpass'; h.frequency.value = R(900, 2200); h.connect(v); burst(h, t, R(.004, .02), 1); if (Math.random() < .3) burst(h, t + R(.02, .06), R(.004, .012), .6);
    },
  };
  const play = k => { if (!ctx || !SHOTS[k]) return false; try { SHOTS[k](); st.played[k] = (st.played[k] ?? 0) + 1; st.last = k; } catch (e) { console.warn('[fallow ambience]', k, e); } return true; };

  // ---- every frame: the wind always, the sound only once the game's audio runs -----------------------------------
  let crackT = 0;
  host.on('update', dt => {
    dt = Math.min(dt || .016, .1);
    if ((wind.next -= dt) <= 0) { wind.next = R(2, 7); wind.to = Math.random() ** 1.6; wind.dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, R(-.25, .25)); }
    wind.gust += (wind.to - wind.gust) * Math.min(1, dt * (wind.to > wind.gust ? .7 : .35));
    if (off || !audio.ctx || !audio.master) return;
    if (!st.built) build();
    if (ctx.state !== 'running') return;
    const c = camera.position, night = look.nightK ?? 0, day = 1 - night, lampOn = look.lampOn ?? 0;
    // one-shots on their timers (each due time counts down only while its sound can play)
    const due = st.due, outK = st.open;
    if (day > .25 && outK > .25 && (due.bird -= dt * (look.u < .3 ? 1.8 : 1)) <= 0) { due.bird = R(1.5, 7) / day; play('bird'); }
    if (day > .3 && (due.crow -= dt) <= 0) { due.crow = R(22, 50); play('crow'); }
    if (night > .6 && st.hush < .5 && (due.owl -= dt) <= 0) { due.owl = R(18, 42); play('owl'); }
    due.rattle -= dt;
    if (wind.gust > .62 && !st.gustHi && outK > .2 && due.rattle <= 0) { due.rattle = R(5, 12); play('rattle'); }   // on a gust's rise
    st.gustHi = wind.gust > .55;
    if (wind.gust > .35 && outK > .3 && (due.creak -= dt) <= 0) { due.creak = R(14, 35); play('creak'); }
    if (st.fire && st.fire.k > .03 && (crackT -= dt) <= 0) { crackT = R(.04, .3) / (.4 + st.fire.k); play('crackle'); }
    // the loops' levels, ten times a second
    if ((st.tick -= dt) > 0) return; st.tick = .1;
    const o = open(c); if (o != null) st.open += (o - st.open) * .25;
    let zn = 1e9; for (const z of enemies?.list ?? []) { if (z.dead || !z.root) continue; const d = z.root.position.distanceToSquared(c); if (d < zn) zn = d; }
    st.hush += ((Math.sqrt(zn) < HUSH ? 1 : 0) - st.hush) * (Math.sqrt(zn) < HUSH ? .4 : .04);
    let best = null, bd = HUM_RANGE * HUM_RANGE; for (const l of look.lamps ?? []) { const d = l.p.distanceToSquared(c); if (d < bd) { bd = d; best = l; } }
    const humK = best ? lampOn * (1 - Math.sqrt(bd) / HUM_RANGE) ** 2 : 0; st.lamp = best ? { k: humK } : null;
    let fb = null, fd = FIRE_RANGE * FIRE_RANGE; for (const p of fires) { const d = p.distanceToSquared(c); if (d < fd) { fd = d; fb = p; } }
    st.fire = fb ? { k: (1 - Math.sqrt(fd) / FIRE_RANGE) ** 2, pan: panOf(fb) } : null;
    const t = ctx.currentTime, set = (p, v, tc = .15) => p.setTargetAtTime(v, t, tc), O = st.open, G = wind.gust;
    set(N.out.gain, L.out);
    set(N.windG.gain, L.wind * (.25 + .75 * O) * (.45 + .9 * G)); set(N.windF.frequency, 180 + O * (380 + 1100 * G) + 120 * G);
    set(N.whG.gain, L.whistle * O * smooth((G - .45) / .4)); set(N.whF.frequency, 650 + 900 * G);
    set(N.roomG.gain, L.room * (1 - O));
    set(N.crG.gain, L.crickets * smooth((night - .45) / .4) * (.35 + .65 * O) * (1 - st.hush), st.hush > .5 ? .08 : .8);
    set(N.humG.gain, L.hum * humK * (.92 + .08 * Math.sin(t * 7.3) * Math.sin(t * 2.1))); if (best) set(N.humP.pan, panOf(best.p), .05);
    set(N.fireG.gain, L.fire * (st.fire?.k ?? 0)); if (st.fire) set(N.fireP.pan, st.fire.pan, .05);
  });

  const state = () => ({ on: st.built && ctx?.state === 'running', off, open: +st.open.toFixed(2), gust: +wind.gust.toFixed(2), night: +(look.nightK ?? 0).toFixed(2), hush: +st.hush.toFixed(2),
    lamp: st.lamp ? +st.lamp.k.toFixed(3) : 0, fire: st.fire ? +st.fire.k.toFixed(3) : 0, played: { ...st.played }, last: st.last, due: Object.fromEntries(Object.entries(st.due).map(([k, v]) => [k, +v.toFixed(1)])) });
  const out = { wind, open: () => st.open, state, play, levels: L, nodes: () => N, set: (k, v) => { if (k in L) L[k] = v; return L[k]; } };
  (globalThis.kino ??= {}).fallowAmbience = out;
  return out;
}
