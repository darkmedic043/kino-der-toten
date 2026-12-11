#!/usr/bin/env python3
"""Writes export/web/mods/maps/fallow/fallow.glb, "Fallow Crossing": the first map made for the Shelter mode
(docs/fork/shelter.md). An original box-built blockout, in metres like a Blender export (map entry scale 39.37),
standard library only, built the same way as make-sandbox-map.py.

Layout (north = -z): a crossroads town walled in by a ring of scrap barricades. The paved town square in the middle
(40 x 40 m) is the build ground, the Core stands at its centre (maps.json `shelter.core`). Four blocks around it are
the day's gathering grounds: NE the market hall, NW the gas station, SW two houses, SE the depot (a warehouse with a
loading dock) and the water tower. The barricade has gaps at the four road ends and four field gaps; zombies walk in
through them (ZSPAWN extras.walk), a player-only CLIP_ wall closes each gap to players. Street lamps are glTF lights
named LAMP_*: the Shelter mod drives their intensity with the time of day."""
import json, math, struct, pathlib, random

OUT = pathlib.Path(__file__).resolve().parent.parent / 'export/web/mods/maps/fallow/fallow.glb'
rng = random.Random(7)
COLORS = {
    'grass': (.25, .28, .17), 'dirt': (.33, .28, .21), 'asphalt': (.15, .15, .16), 'line': (.62, .58, .42),
    'paving': (.36, .345, .32), 'kerb': (.52, .5, .47), 'concrete': (.5, .49, .46), 'brick': (.44, .24, .18),
    'plaster': (.6, .56, .48), 'wood': (.37, .26, .16), 'roof': (.22, .2, .19), 'metal': (.3, .33, .35),
    'rust': (.42, .24, .13), 'scrap': (.34, .3, .26), 'red': (.46, .1, .08), 'blue': (.13, .22, .38),
    'teal': (.12, .33, .32), 'cream': (.66, .62, .52), 'glass': (.1, .12, .13), 'melon': (.33, .6, .22),
    'sign': (.72, .55, .16), 'tank': (.4, .42, .4),
}
static, clip = [], []   # (material, centre xyz, half size xyz, yaw degrees)

def box(mat, lo, hi, yaw=0, target=None):
    c = tuple((lo[i] + hi[i]) / 2 for i in range(3)); h = tuple((hi[i] - lo[i]) / 2 for i in range(3))
    (static if target is None else target).append((mat, c, h, yaw))
def cbox(mat, c, size, yaw=0, y0=0):   # centred on (x, z), standing on y0
    x, z = c; w, hgt, d = size
    box(mat, (x - w/2, y0, z - d/2), (x + w/2, y0 + hgt, z + d/2), yaw)

# ---- ground, roads, square -------------------------------------------------------------------------------------
box('grass', (-80, -.4, -80), (80, -.06, 80))
for x0, z0, x1, z1 in [(-62, -62, -6, -6), (6, -62, 62, -6), (-62, 6, -6, 62), (6, 6, 62, 62)]:   # dirt yards inside the wall
    box('dirt', (x0, -.06, z0), (x1, -.04, z1))
box('asphalt', (-5, -.04, -80), (5, 0, 80)); box('asphalt', (-80, -.04, -5), (80, 0, 5))
for k in range(-38, 39, 4):   # centre line dashes, kept off the square
    if abs(k) > 21:
        box('line', (-.1, 0, k - 1), (.1, .005, k + 1)); box('line', (k - 1, 0, -.1), (k + 1, .005, .1))
box('paving', (-20, -.04, -20), (20, .02, 20))
for s in (-1, 1):   # kerbs along the square's edges, open where the roads come in
    for a, b in [(-20.3, -5), (5, 20.3)]:
        box('kerb', (a, 0, s*20 - .3), (b, .12, s*20 + .3)); box('kerb', (s*20 - .3, 0, a), (s*20 + .3, .12, b))
# ---- the Core's housing (the Shelter mod draws the machine on top, see maps.json shelter.core) --------------------
box('concrete', (-1.1, 0, -1.1), (1.1, .35, 1.1)); box('metal', (-.8, .35, -.8), (.8, 1.25, .8))
for dx, dz in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:   # four bollards round it, a hand's width from the housing
    cbox('kerb', (dx*1.7, dz*1.7), (.35, .9, .35))
# square furniture at its corners only, so the middle stays open for building
for sx, sz in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
    x, z = sx*16, sz*16
    box('kerb', (x - 2, 0, z - 2), (x + 2, .5, z + 2)); box('grass', (x - 1.7, .5, z - 1.7), (x + 1.7, .55, z + 1.7))   # planter
    cbox('wood', (x - sx*3.2, z), (.5, .45, 2.2)); cbox('metal', (x, z - sz*3.4), (.4, 4, .4))   # bench, sign post
cbox('sign', (16, -19.4), (2.6, 1.2, .12), y0=3.2)

# ---- walls with gaps: (axis, fixed, a, b, gaps [(centre, width, kind)]) -------------------------------------------
def wall(mat, axis, fixed, a, b, gaps=(), h=3.6, t=.3, broken=0.0, lintel=2.3):
    """A wall along x (axis 'x', at z=fixed) or z. Gap kinds: 'door' (lintel above), 'hole' (open to the top),
    'window' (sill + lintel). broken > 0 steps the top down in ragged pieces for a ruin."""
    def put(p, q, y0, y1):
        if q - p < .05 or y1 - y0 < .05: return
        if axis == 'x': box(mat, (p, y0, fixed - t/2), (q, y1, fixed + t/2))
        else: box(mat, (fixed - t/2, y0, p), (fixed + t/2, y1, q))
    def run(p, q):   # a solid stretch, ragged on top when broken
        if not broken: put(p, q, 0, h); return
        x = p
        while x < q - .01:
            step = min(q, x + rng.uniform(.8, 2.2)); put(x, step, 0, max(1.0, h - rng.uniform(0, broken))); x = step
    cur = a
    for centre, width, kind in sorted(gaps):
        run(cur, centre - width/2)
        if kind == 'window': put(centre - width/2, centre + width/2, 0, .95)
        if kind in ('window', 'door') and h > lintel + .1 and not broken: put(centre - width/2, centre + width/2, lintel, h)
        cur = centre + width/2
    run(cur, b)

def room(mat, x0, z0, x1, z1, gaps, h=3.6, broken=0.0, roof=None, floor='concrete'):
    """Four walls; gaps = {'n': [...], 's': [...], 'w': [...], 'e': [...]} (north = -z). roof: None, 'full' or a
    fraction kept from the west (a half-fallen roof)."""
    box(floor, (x0, -.04, z0), (x1, .03, z1))
    wall(mat, 'x', z0, x0, x1, gaps.get('n', ()), h, broken=broken); wall(mat, 'x', z1, x0, x1, gaps.get('s', ()), h, broken=broken)
    wall(mat, 'z', x0, z0, z1, gaps.get('w', ()), h, broken=broken); wall(mat, 'z', x1, z0, z1, gaps.get('e', ()), h, broken=broken)
    if roof:
        keep = 1.0 if roof == 'full' else roof
        box('roof', (x0 - .3, h, z0 - .3), (x0 + (x1 - x0)*keep + (.3 if keep == 1 else 0), h + .25, z1 + .3))

def car(x, z, yaw, paint, wrecked=True):
    r = math.radians(yaw); fx, fz = math.cos(r), -math.sin(r)
    static.append((paint, (x, .75, z), (2.2, .45, .95), yaw))   # body, 4.4 x .9 x 1.9 m (yaw turns local +x)
    static.append((paint if not wrecked else 'rust', (x - fx*.3, 1.45, z - fz*.3), (1.2, .3, .85), yaw))   # cabin
    static.append(('glass', (x + fx*.95, 1.45, z + fz*.95), (.05, .26, .8), yaw))   # windscreen
    for sx in (-1.4, 1.4):
        for sz in (-.85, .85):
            ox = fx*sx - fz*sz; oz = fz*sx + fx*sz
            static.append(('roof', (x + ox, .35, z + oz), (.35, .35, .12), yaw))
def crate(x, z, y=0, s=1.0, yaw=0): static.append(('wood', (x, y + s/2, z), (s/2, s/2, s/2), yaw))
def barrel(x, z, y=0, mat='rust'): static.append((mat, (x, y + .45, z), (.3, .45, .3), rng.uniform(0, 90)))

# ---- NE: the market hall ------------------------------------------------------------------------------------------
room('brick', 24, -52, 50, -30, {'s': [(30, 2.4, 'door'), (44, 6, 'hole')], 'w': [(-41, 2.4, 'door')],
     'n': [(30, 1.6, 'window'), (37, 1.6, 'window'), (44, 1.6, 'window')], 'e': [(-46, 1.6, 'window'), (-36, 1.6, 'window')]},
     h=5, roof=.55)
for z in (-46, -41, -36):   # shelf rows, two of them knocked over
    cbox('metal', (31, z), (8, 1.9, .8)); cbox('wood', (31, z), (8.2, .06, 1.0), y0=1.9)
cbox('metal', (42.5, -46), (1.0, .8, 6), yaw=0); cbox('metal', (43, -39.5), (5, .8, 1.1), yaw=12)
cbox('wood', (27, -33), (5, 1.1, 1.2)); cbox('sign', (37, -29.7), (8, 1.4, .15), y0=5.2)   # counter, shop sign
for x, z in [(46, -34), (47.2, -34.4), (46.6, -35.2)]: crate(x, z)
crate(46.6, -34.6, 1)

# ---- NW: the gas station ------------------------------------------------------------------------------------------
box('concrete', (-52, -.04, -40), (-24, .03, -16))
box('roof', (-46, 4.6, -34), (-30, 4.9, -22)); box('sign', (-46.1, 4.3, -34.1), (-29.9, 4.6, -21.9))
for x in (-44, -32):
    for z in (-32, -24): cbox('concrete', (x, z), (.5, 4.6, .5))
for z in (-30, -26):   # pump islands
    cbox('kerb', (-38, z), (8, .2, 1.4)); cbox('metal', (-41, z), (.8, 1.7, .6), y0=.2); cbox('metal', (-35, z), (.8, 1.7, .6), y0=.2)
room('plaster', -56, -56, -42, -44, {'s': [(-49, 2.2, 'door')], 'e': [(-50, 1.8, 'window')], 'n': [(-52, 1.4, 'window')]}, h=3.4, roof='full')
cbox('wood', (-52, -49), (4, 1.0, 1)); cbox('metal', (-45, -53), (1.6, 2, .8))
car(-38, -20, 90, 'blue'); car(-28, -36, 15, 'red'); car(-50, -26, -80, 'cream')
cbox('sign', (-28, -14.6), (.3, 6, .3)); cbox('sign', (-28, -14.6), (2.4, 1.6, .2), y0=6)

# ---- SW: two houses -----------------------------------------------------------------------------------------------
room('plaster', -54, 26, -40, 38, {'n': [(-47, 2.0, 'door')], 'e': [(30, 1.4, 'window'), (35, 1.4, 'window')],
     'w': [(32, 1.4, 'window')]}, h=3.2, broken=1.4)
wall('plaster', 'z', -47, 26, 38, [(29, 1.6, 'hole')], h=3.0, broken=1.2)
room('brick', -34, 34, -22, 48, {'e': [(40, 2.0, 'door')], 'n': [(-30, 1.4, 'window'), (-25, 1.4, 'window')],
     's': [(-28, 2.6, 'hole')]}, h=3.4, broken=1.8, roof=.4)
for x0, x1, z in [(-58, -36, 22), (-58, -50, 42)]:   # garden fences (low enough to vault in a later pass)
    for x in range(int(x0), int(x1), 2): cbox('wood', (x + 1, z), (1.9, 1.1, .1))
cbox('wood', (-44, 42), (3, .8, 1.4)); barrel(-39, 46); barrel(-38.2, 46.6, mat='metal'); crate(-37.5, 44)
car(-15, 30, 0, 'teal'); car(-30, 56, 100, 'red')

# ---- SE: the depot ------------------------------------------------------------------------------------------------
room('metal', 26, 30, 50, 50, {'n': [(36, 5, 'hole')], 'w': [(42, 2.2, 'door')], 'e': [(36, 1.8, 'window')]}, h=6, roof='full')
box('concrete', (30, 0, 22), (42, 1.2, 30))   # loading dock in front of the big door
for i in range(3): box('concrete', (42 + i*.45, 0, 23), (42 + (i+1)*.45, .9 - .3*i, 29))   # steps down from the dock
for x, z in [(30, 46), (32, 46), (30, 44), (46, 33), (46, 35)]: crate(x, z, s=1.2)
crate(30.6, 45, 1.2, 1.2); cbox('metal', (40, 46), (6, 2.6, 1.2))   # rack
for z in (34, 38): cbox('rust', (34, z), (6, 2.6, 2.4))   # shipping crates inside
barrel(48, 47); barrel(47.2, 47.6); barrel(48.4, 46.4, mat='metal')
car(20, 26, 30, 'cream'); car(54, 20, 75, 'blue')
# water tower: four legs, a tank, a ladder
for dx in (-2, 2):
    for dz in (-2, 2): cbox('rust', (54 + dx, 54 + dz), (.4, 11, .4))
cbox('tank', (54, 54), (6, 4.5, 6), y0=11); cbox('roof', (54, 54), (6.6, .4, 6.6), y0=15.5); cbox('melon', (54, 51), (6.1, 1.2, .1), y0=13)
cbox('metal', (51.6, 54), (.1, 11, .8))

# ---- along the roads ----------------------------------------------------------------------------------------------
car(2.2, -30, 92, 'red'); car(-2.6, 34, 265, 'teal'); car(32, 2.4, 8, 'cream'); car(-30, -2, 170, 'blue')
for x, z in [(-12, -40), (13, 44), (40, -12), (-44, 12)]: barrel(x, z)
for x, z, yaw in [(-8, -26, 0), (8, 24, 0), (26, -8, 90), (-26, 8, 90)]:   # concrete road blocks
    cbox('concrete', (x, z), (3, .9, .7), yaw=yaw)

# ---- the barricade ring and its gaps ------------------------------------------------------------------------------
R, GAP = 62, 6.0
road_gaps = [(0, GAP, 'hole')]; field_gaps = {'n': -38, 's': 38, 'w': 38, 'e': -38}
for side, axis, fixed, along_sign in [('n', 'x', -R, 1), ('s', 'x', R, 1), ('w', 'z', -R, 1), ('e', 'z', R, 1)]:
    gaps = road_gaps + [(field_gaps[side], 4.0, 'hole')]
    wall('scrap', axis, fixed, -R - .3, R + .3, gaps, h=4.2, t=.5, broken=1.6)
    for centre, width, _ in gaps:   # posts either side of each gap, and a player-only wall across it
        for s in (-1, 1):
            p = centre + s*(width/2 + .3)
            if axis == 'x': cbox('rust', (p, fixed), (.6, 4.6, .6))
            else: cbox('rust', (fixed, p), (.6, 4.6, .6))
        if axis == 'x': box('scrap', (centre - width/2, 0, fixed - .1), (centre + width/2, 4, fixed + .1), target=clip)
        else: box('scrap', (fixed - .1, 0, centre - width/2), (fixed + .1, 4, centre + width/2), target=clip)
# junk heaped against the inside of the wall
for k in range(-56, 57, 9):
    for side in range(4):
        if abs(k) < 6 or abs(abs(k) - 38) < 5: continue
        x, z = [(k, -R + 1.4), (k, R - 1.4), (-R + 1.4, k), (R - 1.4, k)][side]
        cbox(rng.choice(['scrap', 'rust', 'wood']), (x, z), (rng.uniform(1.2, 2.6), rng.uniform(.6, 1.6), rng.uniform(.8, 1.6)), yaw=rng.uniform(-25, 25))

# ---- Shelter gathering spots (piles.json beside the GLB; the Shelter mod draws and refills them, mods/shelter/gather.js) --
# (x, z, kind) in metres: scrap = small heap, wreck = big heap, crate = Parts, fuel = a can. The inner ones are picked
# clean first: from night 2 the mod refills only spots further out than the night before.
PILES = [
    # by the square and along the roads
    (6.5, -27, 'scrap'), (-6, 31, 'scrap'), (29, 6.5, 'scrap'), (-27, -6, 'scrap'), (-12, -36, 'scrap'), (14, 40, 'scrap'),
    # the market (NE)
    (40, -33, 'crate'), (46.5, -49, 'crate'), (27.5, -50, 'scrap'), (36, -38.5, 'scrap'),
    # the gas station (NW)
    (-33, -28, 'fuel'), (-47, -47.5, 'fuel'), (-36, -16.5, 'scrap'), (-24.5, -39, 'scrap'), (-53, -50, 'crate'),
    # the houses (SW)
    (-51, 34, 'scrap'), (-43.5, 31, 'crate'), (-28, 44, 'crate'), (-50, 47, 'scrap'), (-36.5, 43.5, 'fuel'),
    # the depot (SE)
    (44, 43.5, 'crate'), (30, 39.5, 'crate'), (45.5, 39, 'fuel'), (24, 21.5, 'scrap'), (57, 49, 'crate'),
    # big wrecks against the town wall
    (52, -14, 'wreck'), (-55.5, 8, 'wreck'), (14, -55.5, 'wreck'), (-14, 55.5, 'wreck'), (55.5, 22, 'fuel'),
]

# ---- markers ------------------------------------------------------------------------------------------------------
def yaw_rotation(deg):   # rotation about +Y; a marker faces its local +X
    r = math.radians(deg) / 2
    return [0, math.sin(r), 0, math.cos(r)]
markers = [('PLAYER_SPAWN', (0, 0, 7), 90)]
for side, (x, z) in {'n': (0, -68), 's': (0, 68), 'w': (-68, 0), 'e': (68, 0),
                     'nf': (-38, -68), 'sf': (38, 68), 'wf': (-68, 38), 'ef': (68, -38)}.items():
    markers.append(('ZSPAWN_start_' + side, (x, 0, z), 0, {'walk': True}))
# zombies that climb out of the ground in the town, for the day's stragglers (the mod picks these by day)
for i, (x, z) in enumerate([(37, -24), (-38, -40), (-44, 30), (36, 20), (14, -48), (-12, 50), (50, -10), (-52, 4)]):
    markers.append((f'ZSPAWN_town_{i}', (x, 0, z), 0))
lights = [(f'LAMP_{i}', (x, 5.2, z), (1, .78, .5), 60) for i, (x, z) in
          enumerate([(-6.5, -30), (6.5, 30), (30, -6.5), (-30, 6.5), (-17, -17), (17, 17), (17, -17), (-17, 17)])]
lights += [('LAMP_market', (37, 4, -41), (.85, .9, 1), 45), ('LAMP_depot', (38, 5.2, 40), (1, .7, .45), 45),
           ('LAMP_station', (-38, 4.3, -28), (.85, 1, .9), 40)]
for name, (x, y, z), _, _ in lights:   # a post under each street lamp
    if name[5:].isdigit(): cbox('metal', (x, z), (.2, y, .2)); cbox('kerb', (x, z), (.9, .15, .5), y0=y)

# ---- glTF ---------------------------------------------------------------------------------------------------------
FACES = [((1,0,0),[(1,-1,-1),(1,1,-1),(1,1,1),(1,-1,1)]),((-1,0,0),[(-1,-1,1),(-1,1,1),(-1,1,-1),(-1,-1,-1)]),
         ((0,1,0),[(-1,1,-1),(-1,1,1),(1,1,1),(1,1,-1)]),((0,-1,0),[(-1,-1,1),(-1,-1,-1),(1,-1,-1),(1,-1,1)]),
         ((0,0,1),[(1,-1,1),(1,1,1),(-1,1,1),(-1,-1,1)]),((0,0,-1),[(-1,-1,-1),(-1,1,-1),(1,1,-1),(1,-1,-1)])]
blob, views, accessors = bytearray(), [], []
def add(data, count, target, typ, comp, mn=None, mx=None):
    while len(blob) % 4: blob.append(0)
    views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), 'target': target}); blob.extend(data)
    a = {'bufferView': len(views)-1, 'componentType': comp, 'count': count, 'type': typ}
    if mn: a['min'], a['max'] = mn, mx
    accessors.append(a); return len(accessors)-1
materials = list(COLORS)
def mesh(boxes):
    prims = []
    for mat in materials:
        pos, nor, idx = [], [], []
        for _, c, h, yaw in [b for b in boxes if b[0] == mat]:
            r = math.radians(yaw); cs, sn = math.cos(r), math.sin(r)
            rot = lambda v: (v[0]*cs + v[2]*sn, v[1], -v[0]*sn + v[2]*cs)   # about +Y, as the markers
            for n, corners in FACES:
                base = len(pos)
                for v in corners:
                    p = rot((v[0]*h[0], v[1]*h[1], v[2]*h[2])); pos.append((c[0]+p[0], c[1]+p[1], c[2]+p[2])); nor.append(rot(n))
                idx += [base, base+1, base+2, base, base+2, base+3]
        if not pos: continue
        p = add(b''.join(struct.pack('<3f', *v) for v in pos), len(pos), 34962, 'VEC3', 5126,
                [min(v[i] for v in pos) for i in range(3)], [max(v[i] for v in pos) for i in range(3)])
        n = add(b''.join(struct.pack('<3f', *v) for v in nor), len(nor), 34962, 'VEC3', 5126)
        i = add(struct.pack(f'<{len(idx)}I', *idx), len(idx), 34963, 'SCALAR', 5125)
        prims.append({'attributes': {'POSITION': p, 'NORMAL': n}, 'indices': i, 'material': materials.index(mat)})
    return {'primitives': prims}

meshes = [mesh(static), mesh(clip)]
nodes = [{'name': 'fallow', 'mesh': 0}, {'name': 'CLIP_gaps', 'mesh': 1}]
nodes += [{'name': name, 'translation': list(pos), 'extensions': {'KHR_lights_punctual': {'light': i}}} for i, (name, pos, _, _) in enumerate(lights)]
nodes += [{'name': m[0], 'translation': list(m[1]), 'rotation': yaw_rotation(m[2]), **({'extras': m[3]} if len(m) > 3 else {})} for m in markers]
while len(blob) % 4: blob.append(0)
rough = {'glass': .15, 'metal': .55, 'red': .45, 'blue': .45, 'teal': .45, 'cream': .45, 'tank': .6}
gltf = {'asset': {'version': '2.0', 'generator': 'make-shelter-map.py'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes, 'meshes': meshes,
        'materials': [{'name': m, 'pbrMetallicRoughness': {'baseColorFactor': [*COLORS[m], 1], 'metallicFactor': .3 if m in ('metal', 'tank') else 0,
                       'roughnessFactor': rough.get(m, .9)}} for m in materials],
        'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
        'extensionsUsed': ['KHR_lights_punctual'],
        'extensions': {'KHR_lights_punctual': {'lights': [{'type': 'point', 'color': list(c), 'intensity': k, 'range': 22} for _, _, c, k in lights]}}}
js = json.dumps(gltf, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_bytes(struct.pack('<III', 0x46546C67, 2, 12+8+len(js)+8+len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
(OUT.parent / 'piles.json').write_text(json.dumps({'scale': 39.37, 'piles': [[x, z, k] for x, z, k in PILES]}, separators=(',', ':')))
print(OUT, OUT.stat().st_size, 'bytes,', len(static), 'boxes,', len(markers), 'markers,', len(lights), 'lights')
