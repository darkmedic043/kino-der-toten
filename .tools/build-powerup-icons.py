# Power-up icons for the Play screen's power-up picker (game options, 2026-12-08): each power-up's own model, tinted
# gold as powerups.js does in game, rendered on a transparent background. Run:
#   blender -b -P .tools/build-powerup-icons.py -- <out-dir>     then ffmpeg each PNG to export/web/icons/powerups/<id>.webp
import bpy, sys, math, mathutils, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'export', 'web')
OUT = sys.argv[sys.argv.index('--') + 1]
# id: (model, rotation XYZ in degrees after import), turned so the shape reads face-on
ITEMS = {
  'nuke': ('models/zombie_bomb.glb', (0, 12, -28)),
  'insta_kill': ('models/zombie_skull.glb', (0, 0, 0)),
  'double_points': ('models/zombie_x2_icon.glb', (0, 0, 0)),
  'full_ammo': ('models/zombie_ammocan.glb', (18, 0, -32)),
  'carpenter': ('models/zombie_carpenter.glb', (0, 0, 0)),
  'fire_sale': ('models/zombie_firesale.glb', (0, 0, 0)),
  'free_perk': ('models/zombie_perk_bottle_jugg.glb', (0, 0, 0)),
}
ROT = {}
for a in sys.argv[sys.argv.index('--') + 2:]:   # id=rx,ry,rz overrides while tuning
  k, v = a.split('='); ROT[k] = tuple(float(x) for x in v.split(','))

def lin(h): return [((h >> s & 255) / 255) ** 2.2 for s in (16, 8, 0)] + [1]
gold = bpy.data.materials.new('gold'); gold.use_nodes = True
b = gold.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = lin(0x9e761d); b.inputs['Metallic'].default_value = .85
b.inputs['Roughness'].default_value = .38
b.inputs['Emission Color'].default_value = lin(0x362305); b.inputs['Emission Strength'].default_value = .35

sc = bpy.context.scene
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)   # the startup cube, light and camera
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'
sc.render.film_transparent = True; sc.render.resolution_x = sc.render.resolution_y = 192
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (.5, .45, .38, 1); w.node_tree.nodes['Background'].inputs['Strength'].default_value = .7
for (rx, rz, e, c) in ((50, 30, 4, (1, .95, .85)), (20, 200, 2, (.7, .8, 1)), (-30, 110, 1.5, (1, 1, 1))):
  ld = bpy.data.lights.new('l', 'SUN'); ld.energy = e; ld.color = c
  lo = bpy.data.objects.new('l', ld); lo.rotation_euler = (math.radians(rx), 0, math.radians(rz)); lo.location = (0, 0, 1e4); lo.visible_camera = False; sc.collection.objects.link(lo)
cd = bpy.data.cameras.new('c'); cd.type = 'ORTHO'; cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (0, -10, 0); cam.rotation_euler = (math.radians(90), 0, 0)

for pid, (path, rot) in ITEMS.items():
  rot = ROT.get(pid, rot)
  before = set(bpy.data.objects)
  bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, path))
  new = [o for o in bpy.data.objects if o not in before]
  root = bpy.data.objects.new('root', None); sc.collection.objects.link(root)
  for o in new:
    if o.parent is None: o.parent = root
    if o.type == 'MESH':
      o.data.materials.clear(); o.data.materials.append(gold)
  root.rotation_euler = [math.radians(a) for a in rot]
  bpy.context.view_layer.update()
  pts = [o.matrix_world @ mathutils.Vector(c) for o in new if o.type == 'MESH' for c in o.bound_box]
  lo = mathutils.Vector([min(p[i] for p in pts) for i in range(3)]); hi = mathutils.Vector([max(p[i] for p in pts) for i in range(3)])
  mid = (lo + hi) / 2; root.location -= mid
  cd.ortho_scale = max(hi.x - lo.x, hi.z - lo.z) * 1.12
  cam.location = (0, -(hi.y - lo.y) * 2 - 10, 0); cd.clip_end = 1e5
  sc.render.filepath = os.path.join(OUT, pid + '.png'); bpy.ops.render.render(write_still=True)
  for o in new + [root]: bpy.data.objects.remove(o, do_unlink=True)
