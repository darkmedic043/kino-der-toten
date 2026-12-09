// run from the repo root through ~/.local/bin/lowpri; renders the game options' own power-up models (mods/game-options/drops.js dropModel) to icons/powerups/<id>.webp:
// a small routed page with three.js, gold (or red) like the in-game drops, ortho camera, transparent background
import { chromium } from '../node_modules/playwright-core/index.mjs'; import { writeFileSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { execSync } from 'node:child_process';
const OUT = mkdtempSync(tmpdir() + '/pu-icons-'), IDS = ['bonus_points', 'zombie_blood', 'bonfire_sale', 'lose_points', 'empty_clip', 'lose_perk'];
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome', args: ['--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: 400, height: 300 } });
  await p.route('http://127.0.0.1:5190/pu-icon-test.html', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><script type="importmap">{"imports":{"three":"/vendor/three.module.js"}}</script><body style="margin:0"></body>' }));
  await p.goto('http://127.0.0.1:5190/pu-icon-test.html'); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  const shots = await p.evaluate(async ids => {
    const THREE = await import('three'), { dropModel, DROP_DEFS } = await import('/mods/game-options/drops.js');
    const S = 192, r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(S, S); r.setClearColor(0, 0); r.outputColorSpace = THREE.SRGBColorSpace;
    const mat = (c, e) => new THREE.MeshStandardMaterial({ color: c, emissive: e, emissiveIntensity: .35, roughness: .38 });
    const gold = mat(0x9e761d, 0x362305), red = mat(0x8e1a12, 0x420604), out = {};
    for (const id of ids) {
      const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.1));
      for (const [x, y, z, i] of [[2, 3, 4, 2.2], [-3, 1, 2, 1.1], [0, -2, 3, .6]]) { const l = new THREE.DirectionalLight(0xffffff, i); l.position.set(x, y, z); scene.add(l); }
      const m = dropModel(id, DROP_DEFS[id].bad ? red : gold); m.rotation.set(id === 'bonfire_sale' ? .35 : .12, id === 'bonfire_sale' ? .3 : .4, 0); scene.add(m); m.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), h = Math.max(sz.x, sz.y) * .56;
      const cam = new THREE.OrthographicCamera(c.x - h, c.x + h, c.y + h, c.y - h, -100, 100); cam.position.set(0, 0, 50); cam.lookAt(0, 0, 0);
      r.render(scene, cam); out[id] = r.domElement.toDataURL('image/png');
    }
    r.dispose(); return out;
  }, IDS);
  for (const [id, url] of Object.entries(shots)) {
    writeFileSync(`${OUT}/${id}.png`, Buffer.from(url.split(',')[1], 'base64'));
    execSync(`ffmpeg -loglevel error -y -i ${OUT}/${id}.png -vf scale=96:96:flags=lanczos -c:v libwebp -lossless 0 -q:v 90 export/web/icons/powerups/${id}.webp`);
  }
  console.log(errs.join('\n') || 'ok', Object.keys(shots));
} finally { await b.close(); }
