"""Fallow Crossing (map id `fallow`, the Shelter mode's map; docs/fork/shelter.md): the art pass of the box blockout
that .tools/make-shelter-map.py wrote. Same layout, markers, lights and gathering spots, now with real shapes: gabled
houses with framed, recessed windows and porches, the market hall with its half-fallen roof and big sign, the gas
station's canopy, pumps and tall price sign, the depot's tin warehouse, loading dock and water tower, the Core's
machine housing in the paved square, cars and wrecks, fences, street and utility poles, trees, and a barricade ring of
mixed scrap. Everything is original and procedural: the geometry is built here, the textures in fallow_textures.py.

Runs in Blender (numpy, text-to-mesh for the painted letters, Cycles for the map card); the GLB itself is written by
hand (as make-shelter-map.py did), so the markers, KHR lights, COL_ and CLIP_ meshes come out exactly as the
CustomWorld reads them. Collision is a dedicated COL_world mesh of simple boxes (players, bullets, zombies and the
navmesh all use it; drawn meshes give none), CLIP_gaps the player-only walls across the barricade's gaps.

  systemd-run --user --scope -p MemoryMax=8G -p MemorySwapMax=2G blender -b -P .tools/build_fallow_map.py [-- --no-thumb] [--thumb-only] [--samples 96]

Writes export/web/mods/maps/fallow/fallow.glb, piles.json beside it, and export/web/mods/maps/thumbs/fallow.jpg.
Texture cache: scratch/fallow-tex/ (regenerated every run, a few seconds). Units: metres, north = -z (glTF)."""
import bpy, bmesh, sys, os, json, math, struct, random, pathlib, time, subprocess
from array import array

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / '.tools'))
import fallow_textures as TX

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = pathlib.Path(ARGS[ARGS.index('--out') + 1]).resolve() if '--out' in ARGS else ROOT / 'export/web/mods/maps/fallow/fallow.glb'   # --out: a scratch copy while iterating (piles.json goes beside it)
THUMB = ROOT / 'export/web/mods/maps/thumbs/fallow.jpg'
TEXDIR = ROOT / 'scratch/fallow-tex'
SAMPLES = int(ARGS[ARGS.index('--samples') + 1]) if '--samples' in ARGS else 96
T0 = time.time()
rng = random.Random(7)

# ---- small vector maths --------------------------------------------------------------------------------------------
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def nrm(a):
    l = math.sqrt(dot(a, a)) or 1.0; return (a[0] / l, a[1] / l, a[2] / l)
def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)
def centroid(ps): n = len(ps); return (sum(p[0] for p in ps) / n, sum(p[1] for p in ps) / n, sum(p[2] for p in ps) / n)
def mm(A, B): return [[sum(A[i][k] * B[k][j] for k in range(3)) for j in range(3)] for i in range(3)]

class X:
    """A placement: rotation (yaw about +y, then pitch about x, then roll about z, degrees) and translation. Yaw turns
    local +x towards -z, as the markers and make-shelter-map.py's boxes."""
    __slots__ = ('R', 't', 'rot')
    def __init__(s, t=(0, 0, 0), yaw=0, pitch=0, roll=0, R=None):
        if R is None:
            y, p, r = math.radians(yaw), math.radians(pitch), math.radians(roll)
            cy, sy, cp, sp, cr, sr = math.cos(y), math.sin(y), math.cos(p), math.sin(p), math.cos(r), math.sin(r)
            R = mm(mm([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], [[1, 0, 0], [0, cp, -sp], [0, sp, cp]]), [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
            s.rot = bool(yaw or pitch or roll)
        else: s.rot = True
        s.R, s.t = R, tuple(t)
    def n(s, v): R = s.R; return (R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2], R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2])
    def p(s, v): q = s.n(v); return (q[0] + s.t[0], q[1] + s.t[1], q[2] + s.t[2])
    def inv_n(s, v): R = s.R; return (R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2])
    def __matmul__(s, c):
        x = X(s.p(c.t), R=mm(s.R, c.R)); x.rot = s.rot or c.rot; return x
I = X()

def lin(c):   # sRGB -> linear (vertex colours are linear multipliers of the texture)
    return tuple((v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c)
def tint(c, k): return tuple(min(1, v * k) for v in c)
WHITE = (1, 1, 1)

# ---- materials -----------------------------------------------------------------------------------------------------
# name: texture, normal map, metres per texture tile, roughness, metalness
MATS = {
    'grass': ('grass', 'grass_n', 9, .95, 0), 'dirt': ('dirt', 'dirt_n', 6, .95, 0), 'gravel': ('gravel', 'gravel_n', 3.5, .9, 0),
    'tiles': ('tiles', 'tiles_n', 2.4, .6, 0), 'kit': ('kit', 'kit_n', 1, .85, 0), 'kitm': ('kitm', 'kitm_n', 1, .5, .25), 'asphalt': ('asphalt', 'asphalt_n', 7, .9, 0),
    'paving': ('paving', 'paving_n', 4.4, .88, 0), 'concrete': ('concrete', 'concrete_n', 3, .9, 0),
    'brick': ('brick', 'brick_n', 2.2, .9, 0), 'plaster': ('plaster', 'plaster_n', 3, .92, 0),
    'siding': ('siding', 'siding_n', 2.2, .85, 0), 'wood': ('wood', 'wood_n', 1.8, .88, 0),
    'tin': ('tin', 'tin_n', 1.6, .6, .2), 'rust': ('rust', 'rust_n', 1.6, .8, .1), 'paint': ('paint', None, 1.6, .55, .05),
    'shingle': ('shingle', 'shingle_n', 2.6, .9, 0), 'hazard': ('hazard', None, .9, .7, 0),
    'foliage': ('foliage', None, 2, .9, 0), 'tuft': ('tuft', None, 1, .9, 0),
    'rubber': (None, None, 1, .85, 0), 'glass': (None, None, 1, .12, .3), 'flat': (None, None, 1, .7, 0),
    'winat': ('winat', None, 1, .18, .15), 'doorat': ('doorat', None, 1, .6, .02),   # picture sheets of window interiors and doors (fallow_gen/prep.sh; explicit uvs)
    'roadfx': ('roadfx', None, 1, .85, 0), 'signat': ('signat', None, 1, .8, 0),   # road decals: tar snakes, cracks, stains, manholes, grates, worn paint (alpha-masked sheet, fallow_textures.roadfx); signat: painted wall ads and posters (keyed fallow_gen images)
    'lampbulb': (None, None, 1, .4, 0), 'chain': ('chain', None, 1.2, .6, .6),   # lampbulb: every lamp's glowing part (the lighting switches it on at night); chain: see-through chain-link
}
TILE = {k: v[2] for k, v in MATS.items()}
if '--proc-tex' not in ARGS: TILE.update({k: v for k, v in TX.GEN_TILE.items() if (TX.GENDIR / (k + '.jpg')).exists()})

# ---- geometry buckets: (material, chunk) -> vertex lists. Chunks are 40 m cells, so the engine can cull them -------
B = {}
CH = 40
def bucket(mat, c):
    if max(abs(c[0]), abs(c[2])) > 150: k = (mat, 100 + int(math.floor(c[0] / 250)), 100 + int(math.floor(c[2] / 250)))   # past the ground square: big cells (the hills and windbreaks)
    else: k = (mat, int(math.floor((c[0] + 160) / CH)), int(math.floor((c[2] + 160) / CH)))
    b = B.get(k)
    if b is None: b = B[k] = {'p': [], 'n': [], 't': [], 'c': [], 'i': [], 'd': {}}
    return b

def uv_basis(n):
    if abs(n[1]) > .7: return (1, 0, 0), (0, 0, 1 if n[1] > 0 else -1)
    eu = nrm(cross((0, 1, 0), n)); ev = cross(n, eu); return eu, ev

GRIME = [False]   # a darkening towards the ground on architecture (cheap ambient occlusion)
def vcol(c, y):
    if not GRIME[0]: return c
    k = .7 + .3 * min(1, max(0, y / 2.4)); return (c[0] * k, c[1] * k, c[2] * k)

REL = {'brick': (.5, .33, .27), 'wood': (.56, .41, .26), 'shingle': (.54, .46, .43)}   # (2026-12-13) these images already carry the colour: a tint is read against the material's mean tint (linear), so a brick-red tint no longer reddens red bricks to near black
def rel(mat, c):
    r = REL.get(mat) if '--proc-tex' not in ARGS else None
    return c if r is None else tuple(min(1, v / q) for v, q in zip(c, r))

def poly(mat, pts, color=WHITE, xf=I, hint=None, normals=None, uvs=None, uvoff=(0, 0)):
    """A convex polygon (local points, any winding: `hint` = an outward direction picks the front side)."""
    color = rel(mat, color)
    W = [xf.p(p) for p in pts]
    n = (0.0, 0.0, 0.0)
    for i in range(len(W)):
        a, b = W[i], W[(i + 1) % len(W)]
        n = (n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1]))
    if dot(n, n) < 1e-14: return
    n = nrm(n)
    if hint is not None and dot(n, xf.n(hint)) < 0:
        W.reverse(); pts = list(reversed(pts)); n = mul(n, -1)
        if normals: normals = list(reversed(normals))
        if uvs: uvs = list(reversed(uvs))
    if uvs is None:
        src, ns = (pts, xf.inv_n(n)) if xf.rot else (W, n)
        eu, ev = uv_basis(ns); t = TILE[mat]
        uvs = [(dot(p, eu) / t + uvoff[0], -dot(p, ev) / t + uvoff[1]) for p in src]
    b = bucket(mat, centroid(W)); ix = []
    for i, w in enumerate(W):   # shared vertices are merged (smooth blobs, tubes, letters)
        nn = nrm(xf.n(normals[i])) if normals else n; cc = vcol(color, w[1])
        key = (round(w[0], 4), round(w[1], 4), round(w[2], 4), round(nn[0], 3), round(nn[1], 3), round(nn[2], 3), round(uvs[i][0], 4), round(uvs[i][1], 4), round(cc[0], 3), round(cc[1], 3), round(cc[2], 3))
        k = b['d'].get(key)
        if k is None:
            k = b['d'][key] = len(b['p']); b['p'].append(w); b['n'].append(nn); b['t'].append(uvs[i]); b['c'].append(cc)
        ix.append(k)
    for i in range(1, len(W) - 1): b['i'] += (ix[0], ix[i], ix[i + 1])

HEX_F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
COL, CLIP = [], []   # collision hexahedra (8 world points each)

def hexa(mat, P, color=WHITE, xf=I, skip=(), col=False, uvoff=(0, 0)):
    """A hexahedron: P = 4 bottom corners then the 4 above them, in the same order round."""
    c = centroid(P)
    for fi, f in enumerate(HEX_F):
        if fi in skip: continue
        pts = [P[i] for i in f]; poly(mat, pts, color, xf, hint=sub(centroid(pts), c), uvoff=uvoff)
    if col: COL.append([xf.p(p) for p in P])

def corners(lo, hi):
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    return [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), (x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)]

def box(mat, lo, hi, color=WHITE, xf=I, col=False, bottom=None, top=True, uvoff=(0, 0)):
    if hi[0] - lo[0] < .005 or hi[1] - lo[1] < .005 or hi[2] - lo[2] < .005: return
    if bottom is None: bottom = xf.p(lo)[1] > .05 or xf.rot
    hexa(mat, corners(lo, hi), color, xf, skip=(() if bottom else (0,)) + (() if top else (1,)), col=col, uvoff=uvoff)

def cbox(mat, x, z, w, h, d, color=WHITE, yaw=0, y0=0, col=False, **kw):   # centred on (x, z), standing on y0
    box(mat, (-w / 2, 0, -d / 2), (w / 2, h, d / 2), color, X((x, y0, z), yaw), col=col, **kw)

def col_box(lo, hi, xf=I): COL.append([xf.p(p) for p in corners(lo, hi)])
def col_cbox(x, z, w, h, d, yaw=0, y0=0): col_box((-w / 2, 0, -d / 2), (w / 2, h, d / 2), X((x, y0, z), yaw))
DOORS = []    # every doorway: (world centre at the floor, outward normal, width, 'enter' = walk through / 'outer' = a door drawn on a closed shell)
PLACED = []   # every kit copy: (name, footprint quad [(x, z) * 4], y bottom, y top), collision or not (the door check sees what players see)
TRUNKS = []   # tree trunks without collision (x, z)

def cyl(mat, r0, r1, h, sides, color=WHITE, xf=I, caps=(False, True), y0=0, smooth=True, col=False, arc=None):
    """A frustum along local +y from y0 to y0 + h (sides >= 3)."""
    a0, a1 = (0, 2 * math.pi) if arc is None else arc
    t = TILE[mat]; slope = (r0 - r1) / h if h else 0; rm = (r0 + r1) / 2
    for i in range(sides):
        u0, u1 = a0 + (a1 - a0) * i / sides, a0 + (a1 - a0) * (i + 1) / sides
        c0, s0, c1, s1 = math.cos(u0), math.sin(u0), math.cos(u1), math.sin(u1)
        pts = [(r0 * c0, y0, r0 * s0), (r1 * c0, y0 + h, r1 * s0), (r1 * c1, y0 + h, r1 * s1), (r0 * c1, y0, r0 * s1)]
        mid = (u0 + u1) / 2
        ns = [(c0, slope, s0), (c0, slope, s0), (c1, slope, s1), (c1, slope, s1)] if smooth else None
        uvs = [(u0 * rm / t, -y0 / t), (u0 * rm / t, -(y0 + h) / t), (u1 * rm / t, -(y0 + h) / t), (u1 * rm / t, -y0 / t)]
        poly(mat, pts, color, xf, hint=(math.cos(mid), 0, math.sin(mid)), normals=ns, uvs=uvs)
    for k, (on, r, y) in enumerate(((caps[0], r0, y0), (caps[1], r1, y0 + h))):
        if on and r > 0:
            pts = [(r * math.cos(a0 + (a1 - a0) * i / sides), y, r * math.sin(a0 + (a1 - a0) * i / sides)) for i in range(sides)]
            poly(mat, pts, color, xf, hint=(0, 1 if k else -1, 0))
    if col:
        r = max(r0, r1); col_box((-r, y0, -r), (r, y0 + h, r), xf)

def rod(mat, a, b, r, sides=6, color=WHITE, caps=False):   # a cylinder between two world points
    d = sub(b, a); L = math.sqrt(dot(d, d)); y = nrm(d)
    x = nrm(cross(y, (0, 0, 1) if abs(y[2]) < .9 else (1, 0, 0))); z = cross(x, y)
    xf = X(a, R=[[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]])
    cyl(mat, r, r, L, sides, color, xf, caps=(caps, caps))

def tube(mat, path, r, sides=6, color=WHITE):
    """A smooth tube through world points."""
    rings, frame = [], None
    for i, p in enumerate(path):
        tdir = nrm(sub(path[min(i + 1, len(path) - 1)], path[max(i - 1, 0)]))
        if frame is None: frame = nrm(cross(tdir, (0, 1, 0) if abs(tdir[1]) < .9 else (1, 0, 0)))
        frame = nrm(cross(cross(tdir, frame), tdir)); other = cross(tdir, frame)
        rings.append([(add(p, add(mul(frame, r * math.cos(2 * math.pi * k / sides)), mul(other, r * math.sin(2 * math.pi * k / sides)))),
                       add(mul(frame, math.cos(2 * math.pi * k / sides)), mul(other, math.sin(2 * math.pi * k / sides)))) for k in range(sides)])
    L = 0
    for i in range(len(rings) - 1):
        seg = math.sqrt(dot(sub(path[i + 1], path[i]), sub(path[i + 1], path[i])))
        for k in range(sides):
            k1 = (k + 1) % sides; a, b, c, d = rings[i][k], rings[i + 1][k], rings[i + 1][k1], rings[i][k1]
            u0, u1 = k / sides * 2 * math.pi * r, (k + 1) / sides * 2 * math.pi * r; t = TILE[mat]
            poly(mat, [a[0], b[0], c[0], d[0]], color, hint=add(add(a[1], b[1]), add(c[1], d[1])), normals=[a[1], b[1], c[1], d[1]],
                 uvs=[(u0 / t, -L / t), (u0 / t, -(L + seg) / t), (u1 / t, -(L + seg) / t), (u1 / t, -L / t)])
        L += seg

def sag(a, b, drop, n=8):   # a hanging wire's points
    return [add(lerp(a, b, i / n), (0, -drop * 4 * (i / n) * (1 - i / n), 0)) for i in range(n + 1)]

def prism(mat, pts, d, color=WHITE, col=False):
    """A flat convex polygon (world points) thickened by the vector d (centred)."""
    h = mul(d, .5); A = [sub(p, h) for p in pts]; Bp = [add(p, h) for p in pts]; c = centroid(A + Bp)
    poly(mat, A, color, hint=mul(d, -1)); poly(mat, Bp, color, hint=d)
    for i in range(len(pts)):
        q = [A[i], A[(i + 1) % len(pts)], Bp[(i + 1) % len(pts)], Bp[i]]; poly(mat, q, color, hint=sub(centroid(q), c))
    if col and len(pts) == 4: COL.append(A + Bp)

# icosphere blobs for foliage
def _ico():
    t = (1 + 5 ** .5) / 2
    v = [nrm(p) for p in [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]]
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    mid = {}
    def m(a, b):
        k = (min(a, b), max(a, b))
        if k not in mid: v.append(nrm(lerp(v[a], v[b], .5))); mid[k] = len(v) - 1
        return mid[k]
    f2 = []
    for a, b, c in f:
        ab, bc, ca = m(a, b), m(b, c), m(c, a); f2 += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
    return v, f2
ICO = _ico()
def blob(mat, c, rx, ry, rz, color, seed):
    r = random.Random(seed); v, f = ICO
    k = [1 + r.uniform(-.18, .18) for _ in v]
    P = [(c[0] + p[0] * rx * k[i], c[1] + p[1] * ry * k[i], c[2] + p[2] * rz * k[i]) for i, p in enumerate(v)]
    for a, b, cc in f:
        tri = [P[a], P[b], P[cc]]; t = TILE[mat]
        poly(mat, tri, color, hint=sub(centroid(tri), c), normals=[v[a], v[b], v[cc]], uvs=[((p[0] + p[2]) / t, -p[1] / t) for p in tri])

# ---- painted letters (Blender text, Noto Sans Condensed Bold) ------------------------------------------------------
_FONT, _TXT = [None], {}
def text_tris(s, size, depth):
    key = (s, size, depth)
    if key in _TXT: return _TXT[key]
    if _FONT[0] is None:
        try: _FONT[0] = bpy.data.fonts.load('/usr/share/fonts/truetype/noto/NotoSans-CondensedBold.ttf')
        except Exception: _FONT[0] = False
    cu = bpy.data.curves.new('txt', 'FONT'); cu.body = s; cu.size = size; cu.extrude = depth / 2
    cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.resolution_u = 2
    if _FONT[0]: cu.font = _FONT[0]
    ob = bpy.data.objects.new('txt', cu); bpy.context.scene.collection.objects.link(ob)
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces[:])
    tris = [([tuple(v.co) for v in f.verts], tuple(f.normal)) for f in bm.faces]
    bm.free(); ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear(); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    _TXT[key] = tris; return tris

def text(s, size, xf, color, depth=.05, mat='flat'):
    """Letters facing local +z, centred on the placement's origin (depth <= 0.02: flat letters, front face only)."""
    if depth <= .021:
        for pts, n in text_tris(s, size, 0): poly(mat, pts, color, xf, hint=(0, 0, 1))
        return
    for pts, n in text_tris(s, size, depth):
        poly(mat, pts, color, xf, hint=n)

def text_on_cylinder(s, size, centre, r, facing, y, color, depth=.05):
    """Letters bent round a vertical cylinder of radius r, centred on the bearing `facing` (radians, 0 = +z)."""
    for pts, n in text_tris(s, size, depth):
        W, N = [], []
        for x, yy, z in pts:
            a = facing + x / r; rr = r + depth / 2 + z + .01
            W.append((centre[0] + math.sin(a) * rr, y + yy, centre[2] + math.cos(a) * rr))
        a = facing + sum(p[0] for p in pts) / 3 / r
        hint = (math.sin(a) * n[2] + math.cos(a) * n[0], n[1], math.cos(a) * n[2] - math.sin(a) * n[0])
        poly('flat', W, color, hint=hint)

# =====================================================================================================================
# THE MAP
# =====================================================================================================================
C = {k: lin(v) for k, v in {
    'trim': (.9, .88, .82), 'trimdark': (.3, .28, .25), 'red': (.62, .14, .1), 'cream': (.93, .88, .74), 'blue': (.24, .38, .6),
    'teal': (.2, .5, .5), 'green': (.33, .55, .3), 'melon': (.45, .78, .3), 'yellow': (.88, .7, .22), 'steel': (.42, .44, .45),
    'dark': (.16, .16, .17), 'olive': (.38, .42, .26), 'sage': (.7, .8, .68), 'mustard': (.92, .74, .36), 'barn': (.66, .25, .2),
    'sky': (.72, .8, .86), 'black': (.06, .06, .06), 'glass': (.55, .62, .66), 'lampglass': (1, .93, .75), 'orange': (.9, .45, .15),
}.items()}

# ---- ground ----------------------------------------------------------------------------------------------------------
GROUND = 140
def gnoise(x, z):
    return (math.sin(x * .061 + 1.3) * math.cos(z * .047 - .4) + .6 * math.sin(x * .13 - z * .11 + 2) + .35 * math.sin(z * .23 + x * .05)) / 1.95
def ground_col(x, z):
    r = max(abs(x), abs(z)); g = gnoise(x, z)
    c = (.95 + .05 * g, .93 + .06 * g, .85 + .05 * g)
    if r > 119:   # the fallow fields outside the wall: golden
        k = min(1, (r - 119) / 6); c = lerp(c, (1, .9, .58), k * (.75 + .25 * g))
    return c
S = 5
for i in range(-GROUND, GROUND, S):
    for j in range(-GROUND, GROUND, S):
        pts = [(i, -.06, j), (i + S, -.06, j), (i + S, -.06, j + S), (i, -.06, j + S)]
        b = bucket('grass', centroid(pts)); base = len(b['p'])
        for p in pts: b['p'].append(p); b['n'].append((0, 1, 0)); b['t'].append((p[0] / TILE['grass'], p[2] / TILE['grass'])); b['c'].append(lin(ground_col(p[0], p[2])))
        b['i'] += (base, base + 2, base + 1, base, base + 3, base + 2)
col_box((-GROUND, -1, -GROUND), (GROUND, 0, GROUND))
def far_h(x, z):   # the land past the ground square: flat at its edge, rising to low rolling hills by 300-700 m (the camera sees 760 m)
    d = max(abs(x), abs(z)); t = min(1, max(0, (d - 142) / 160)); t = t * t * (3 - 2 * t)
    if t <= 0: return -.06
    a = math.atan2(z, x)
    hill = .5 + .5 * (math.sin(a * 3 + 1.1) * .55 + math.sin(a * 7 - .4 + d * .004) * .3 + math.sin(a * 13 + d * .011) * .15)
    roll = .5 + .5 * math.sin(x * .021 + 1.7) * math.cos(z * .017 - .6)
    return -.06 + t * (2 + (8 + 30 * min(1, max(0, (d - 260) / 300))) * (.35 * roll + .65 * hill ** 1.6))
def far_col(x, z, y):
    g = gnoise(x * .3, z * .3); c = lerp((1, .9, .6), (.82, .86, .56), max(0, min(1, .5 + .5 * g)))   # stubble gold and patches of green
    return lin(lerp(c, (.86, .9, .82), min(1, max(0, y - 14) / 30) * .5))   # hilltops paler, as if further in the haze
FAR_D = [GROUND, 152, 166, 182, 212, 250, 296, 350, 412, 482, 560, 650, 760, 1200]
FAR_T = 28
for k in range(4):   # far fields to the horizon round the ground square (no collision: nobody gets past the wall)
    xf = X((0, 0, 0), 90 * k)
    grid = []
    for d in FAR_D:
        row = []
        for i in range(FAR_T + 1):
            u = -1 + 2 * i / FAR_T; px, _, pz = xf.p((u * d, 0, -d)); row.append((px, far_h(px, pz), pz))
        grid.append(row)
    def fn(p, e=4.0):
        hx = far_h(p[0] + e, p[2]) - far_h(p[0] - e, p[2]); hz = far_h(p[0], p[2] + e) - far_h(p[0], p[2] - e)
        return nrm((-hx, 2 * e, -hz))
    for a in range(len(FAR_D) - 1):
        for i in range(FAR_T):
            q = [grid[a][i], grid[a][i + 1], grid[a + 1][i + 1], grid[a + 1][i]]
            poly('grass', q, far_col(*centroid(q)[::2], centroid(q)[1]), normals=[fn(p) for p in q], hint=(0, 1, 0))

def patch(mat, x0, z0, x1, z1, y, step=4, jit=.9, seed=1, color=WHITE):
    """A ground patch with ragged edges: a grid whose border vertices are pushed in and out."""
    r = random.Random(seed); nx, nz = max(1, round((x1 - x0) / step)), max(1, round((z1 - z0) / step))
    V = {}
    for a in range(nx + 1):
        for c in range(nz + 1):
            x, z = x0 + (x1 - x0) * a / nx, z0 + (z1 - z0) * c / nz
            if a in (0, nx): x += r.uniform(-jit, jit) * (1 if a else -1) * .5 + r.uniform(-jit, jit) * .5
            if c in (0, nz): z += r.uniform(-jit, jit) * (1 if c else -1) * .5 + r.uniform(-jit, jit) * .5
            V[a, c] = (x, y, z)
    for a in range(nx):
        for c in range(nz):
            poly(mat, [V[a, c], V[a + 1, c], V[a + 1, c + 1], V[a, c + 1]], color, hint=(0, 1, 0))

ROADFX = TX.ROADFX
def fx_uv(cell, u0=0, u1=1, v0=0, v1=1):   # uvs of part of a road decal cell (BL, BR, TR, TL; fractions of the cell, v from the top)
    i = ROADFX.index(cell); c, r = i % 4, i // 4; p = .006
    U = lambda f: (c + p + (1 - 2 * p) * f) / 4; V = lambda f: (r + p + (1 - 2 * p) * f) / 4
    return [(U(u0), V(v1)), (U(u1), V(v1)), (U(u1), V(v0)), (U(u0), V(v0))]
def dash_uv(k):   # a centre dash: a thin strip of the worn paint cell, a different strip per dash
    f = (k * .618) % .9; return fx_uv('paint', 0, 1, f, f + .08)
def decal(cell, cx, cz, ux, uz, hu, hv, y=.01, color=WHITE, uvs=None):
    """A flat road decal centred on (cx, cz): image right along (ux, uz), image up to its left, hu/hv = half width/height (m)."""
    vx, vz = -uz, ux
    q = [(cx - ux * hu - vx * hv, y, cz - uz * hu - vz * hv), (cx + ux * hu - vx * hv, y, cz + uz * hu - vz * hv),
         (cx + ux * hu + vx * hv, y, cz + uz * hu + vz * hv), (cx - ux * hu + vx * hv, y, cz - uz * hu + vz * hv)]
    poly('roadfx', q, color, hint=(0, 1, 0), uvs=uvs or fx_uv(cell))

for x0, z0, x1, z1 in [(-62, -62, -6.5, -6.5), (6.5, -62, 62, -6.5), (-62, 6.5, -6.5, 62), (6.5, 6.5, 62, 62)]:   # dirt yards inside the wall
    patch('dirt', x0, z0, x1, z1, -.04, seed=int(x0 * 7 + z0))

# roads: asphalt with kerbs inside the wall, faded centre dashes, patched holes
for a in range(-GROUND, GROUND, 10):
    for horiz in (0, 1):
        q = [(a, 0, -5), (a + 10, 0, -5), (a + 10, 0, 5), (a, 0, 5)] if horiz else [(-5, 0, a), (5, 0, a), (5, 0, a + 10), (-5, 0, a + 10)]
        if -20 <= a < 20 and True: pass
        poly('asphalt', q, hint=(0, 1, 0))
for k in range(-116, 117, 4):
    if abs(k) > 21 and abs(abs(k) - 66) > 4:
        fade = lin((.75, .68, .45))
        poly('roadfx', [(-.08, .006, k - 1), (-.08, .006, k + 1), (.08, .006, k + 1), (.08, .006, k - 1)], fade, hint=(0, 1, 0), uvs=dash_uv(k))
        poly('roadfx', [(k - 1, .006, -.08), (k + 1, .006, -.08), (k + 1, .006, .08), (k - 1, .006, .08)], fade, hint=(0, 1, 0), uvs=dash_uv(k + 1))
for x, z, w, d in [(-3, -44, 2.2, 1.6), (2.5, 51, 1.8, 2.4), (44, 2, 2.6, 1.4), (-47, -1.5, 1.6, 2), (-1, 70, 3, 2), (74, -2, 2, 3)]:   # asphalt patches
    poly('asphalt', [(x - w / 2, .004, z - d / 2), (x + w / 2, .004, z - d / 2), (x + w / 2, .004, z + d / 2), (x - w / 2, .004, z + d / 2)], lin((.7, .7, .72)), hint=(0, 1, 0))
for s in (-1, 1):   # kerbs along the roads, from the square to the wall
    for a0, a1 in [(20.3, 62.3), (-62.3, -20.3), (69.7, 117.4), (-117.4, -69.7)]:
        box('concrete', (a0, 0, s * 5.15 - .15), (a1, .12, s * 5.15 + .15)); box('concrete', (s * 5.15 - .15, 0, a0), (s * 5.15 + .15, .12, a1))

# ---- the town square (40 x 40 m, flat and clear: the build ground) -----------------------------------------------------
def pave_col(x, z):   # weathering: stains, a worn path between the roads, darker by the kerbs
    g = gnoise(x * 2.3 + 7, z * 2.3 - 3); e = max(abs(x), abs(z))
    k = .93 + .07 * g - .1 * max(0, (e - 17.5) / 2.5) - .06 * max(0, 1 - min(abs(x), abs(z)) / 4)
    return lin((k, k * .985, k * .95))
for x in range(-20, 20, 2):
    for z in range(-20, 20, 2):
        q = [(x, .02, z), (x + 2, .02, z), (x + 2, .02, z + 2), (x, .02, z + 2)]
        b = bucket('paving', centroid(q)); base = len(b['p'])
        for p in q: b['p'].append(p); b['n'].append((0, 1, 0)); b['t'].append((p[0] / TILE['paving'], p[2] / TILE['paving'])); b['c'].append(pave_col(p[0], p[2]))
        b['i'] += (base, base + 2, base + 1, base, base + 3, base + 2)
for s in (-1, 1):   # kerbs along the square's edges, open where the roads come in
    for a, b in [(-20.3, -5), (5, 20.3)]:
        box('concrete', (a, 0, s * 20 - .3), (b, .14, s * 20 + .3)); box('concrete', (s * 20 - .3, 0, a), (s * 20 + .3, .14, b))

# the Core's housing: a concrete plinth with a hazard band, a generator housing with cooling fins, corner posts, an
# emitter ring on top at 1.25 m (the Shelter mod floats the Core over it: maps.json shelter.core = [0, 49, 0] units)
GRIME[0] = True
cyl('concrete', 1.42, 1.36, .24, 8, xf=X((0, .02, 0), 22.5), caps=(False, False), smooth=False)
cyl('hazard', 1.36, 1.3, .12, 8, xf=X((0, .26, 0), 22.5), caps=(False, False), smooth=False)
cyl('concrete', 1.3, 1.3, 0, 8, xf=X((0, .38, 0), 22.5), caps=(False, True), smooth=False)
GRIME[0] = False
olive = C['olive']
box('paint', (-.78, .38, -.78), (.78, 1.1, .78), olive)
for side in range(4):   # cooling fins on three sides, the control panel on the south
    xf = X((0, 0, 0), side * 90)
    if side == 3:   # +z (south, towards the spawn)
        box('paint', (-.55, .55, .78), (.55, 1.0, .84), C['dark'], xf)
        for i, gx in enumerate((-.32, 0, .32)):
            cyl('flat', .09, .09, .03, 10, lin((.9, .9, .82)) if i != 1 else C['melon'], X((gx, .86, .84), pitch=90), caps=(False, True))
        box('hazard', (-.55, .6, .845), (.55, .68, .86), xf=xf)
        text('CORE', .1, X((0, .74, .846)), C['cream'], depth=.01)
        continue
    for k in range(7):
        u = -.6 + k * .2
        box('paint', (u - .02, .45, .78), (u + .02, 1.02, .86), tint(olive, .8), xf)
for sx in (-1, 1):
    for sz in (-1, 1):
        box('paint', (sx * .8 - .07, .38, sz * .8 - .07), (sx * .8 + .07, 1.25, sz * .8 + .07), C['steel'])
box('paint', (-.86, 1.1, -.86), (.86, 1.16, .86), C['steel'])
cyl('paint', .62, .55, .09, 20, C['dark'], X((0, 1.16, 0)), caps=(False, False))
cyl('paint', .55, .55, 0, 20, C['dark'], X((0, 1.25, 0)), caps=(False, True))
cyl('flat', .34, .34, .005, 20, C['melon'], X((0, 1.25, 0)), caps=(False, True))
col_box((-1.42, 0, -1.42), (1.42, .38, 1.42)); col_box((-.88, 0, -.88), (.88, 1.25, .88))
# junction boxes on the diagonals, with cables from the housing (a hand's width high: they don't block building)
for k, (dx, dz) in enumerate([(-1, -1), (1, -1), (-1, 1), (1, 1)]):
    jx, jz = dx * 2.15, dz * 2.15
    cbox('paint', jx, jz, .45, .8, .35, C['steel'], yaw=45 * dx * dz, y0=.02, col=True)
    box('hazard', (-.23, .72, -.18), (.23, .8, .18), xf=X((jx, .02, jz), 45 * dx * dz))
    sx, sz = dx * .8, dz * .8
    path = [(sx, .7, sz), (dx * 1.05, .62, dz * 1.05), (dx * 1.32, .42, dz * 1.32), (dx * 1.48, .1, dz * 1.48), (dx * 1.75, .07, dz * 1.68), (jx - dx * .15, .1, jz - dz * .12), (jx - dx * .12, .35, jz - dz * .1)]
    tube('rubber', path, .045, 6, C['black'])

# square furniture at its corners only, so the middle stays open for building
def planter(x, z):
    GRIME[0] = True; box('concrete', (x - 2, 0, z - 2), (x + 2, .5, z + 2), col=True); GRIME[0] = False
    poly('dirt', [(x - 1.75, .45, z - 1.75), (x + 1.75, .45, z - 1.75), (x + 1.75, .45, z + 1.75), (x - 1.75, .45, z + 1.75)], lin((.7, .62, .55)), hint=(0, 1, 0))
    r = random.Random(int(x * 13 + z))
    for k in range(5):
        bx, bz = x + r.uniform(-1.1, 1.1), z + r.uniform(-1.1, 1.1)
        blob('foliage', (bx, .7, bz), r.uniform(.5, .8), r.uniform(.4, .6), r.uniform(.5, .8), lin((r.uniform(.7, .85), r.uniform(.75, .9), .5)), seed=k + int(x))
def bench(x, z, yaw):
    xf = X((x, 0, z), yaw)
    for u in (-.9, .9): box('concrete', (u - .12, 0, -.25), (u + .12, .42, .25), xf=xf)
    for k in range(4): box('wood', (-1.15, .42, -.25 + k * .13), (1.15, .46, -.25 + k * .13 + .1), lin((.75, .6, .45)), xf)
    for k in range(2): box('wood', (-1.15, .55 + k * .16, .2), (1.15, .67 + k * .16, .24), lin((.75, .6, .45)), X((0, 0, 0), pitch=-12) if False else xf)
    col_box((-1.15, 0, -.3), (1.15, .5, .3), xf)
SIGNS = {(1, -1): ('MARKET', 45), (-1, -1): ('GAS', 135), (-1, 1): ('HOMES', 225), (1, 1): ('DEPOT', 315)}
for sx, sz in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
    x, z = sx * 16, sz * 16
    planter(x, z)
    bench(x - sx * 3.4, z, 90)
    # a fingerpost pointing out to the block behind this corner
    px, pz = x, z - sz * 3.4
    cyl('wood', .07, .06, 2.9, 6, lin((.55, .45, .35)), X((px, 0, pz)), col=False); col_cbox(px, pz, .2, 2.9, .2)
    name, bearing = SIGNS[sx, sz]
    yaw = math.degrees(math.atan2(-(sz), sx))   # board along the diagonal, pointing outwards
    xf = X((px, 2.35, pz), yaw)
    poly('paint', [(.05, -.17, .03), (1.25, -.17, .03), (1.45, 0, .03), (1.25, .17, .03), (.05, .17, .03)], C['cream'], xf, hint=(0, 0, 1))
    poly('paint', [(.05, -.17, -.03), (1.25, -.17, -.03), (1.45, 0, -.03), (1.25, .17, -.03), (.05, .17, -.03)], C['cream'], xf, hint=(0, 0, -1))
    box('paint', (.05, -.17, -.03), (1.25, .17, .03), C['cream'], xf)
    text(name, .2, xf @ X((.68, 0, .035)), C['dark'], depth=.01)
    text(name, .2, xf @ X((.68, 0, -.035), 180), C['dark'], depth=.01)

# ---- buildings ---------------------------------------------------------------------------------------------------------
def opening_kind(g): return g[2]
def wall(axis, fixed, a, b, out, h, t, gaps, ext, extc, inn='plaster', innc=WHITE, trim=None, top=None):
    """A wall along x (axis 'x', at z = fixed) or z, `out` = which side (+1/-1) is outside. Two skins: the outer in the
    building's material, the inner plastered. gaps: (centre, width, kind[, sill, top]); kinds: door, window, broken,
    boarded, shop, breach (a ragged hole up to `top`), open (no frame)."""
    trim = trim or C['trim']
    def W(u, y, w): return (u, y, fixed + out * w) if axis == 'x' else (fixed + out * w, y, u)
    def piece(u0, u1, y0, y1, col=True):
        if u1 - u0 < .02 or y1 - y0 < .02: return
        for (w0, w1, m, c) in ((0, t / 2, ext, extc), (-t / 2, 0, inn, innc)):
            p0, p1 = W(u0, y0, w0), W(u1, y1, w1)
            box(m, tuple(min(p0[i], p1[i]) for i in range(3)), tuple(max(p0[i], p1[i]) for i in range(3)), c)
        if col:
            p0, p1 = W(u0, y0, -t / 2), W(u1, y1, t / 2); col_box(tuple(min(p0[i], p1[i]) for i in range(3)), tuple(max(p0[i], p1[i]) for i in range(3)))
    def lbox(m, u0, u1, y0, y1, w0, w1, c=WHITE, col=False):
        p0, p1 = W(u0, y0, w0), W(u1, y1, w1)
        box(m, tuple(min(p0[i], p1[i]) for i in range(3)), tuple(max(p0[i], p1[i]) for i in range(3)), c, col=col)
    cur = a
    for g in sorted(gaps):
        c, wdt, kind = g[0], g[1], g[2]
        sill = g[3] if len(g) > 3 else (.9 if kind in ('window', 'broken', 'boarded') else .5 if kind == 'shop' else 0)
        tp = g[4] if len(g) > 4 else (2.2 if kind in ('door', 'open') else 2.1 if kind != 'breach' else h * .75)
        u0, u1 = c - wdt / 2, c + wdt / 2
        if kind in ('door', 'open') and sill <= .5: DOORS.append((W(c, 0, 0), (0, 0, out) if axis == 'x' else (out, 0, 0), wdt, 'enter'))
        piece(cur, u0, 0, h); cur = u1
        if kind == 'breach':   # a ragged hole: the top steps down in broken pieces
            u = u0
            while u < u1 - .01:
                s = min(u1, u + rng.uniform(.4, .9)); y = tp + rng.uniform(-.2, .9) * (1 - abs((u + s) / 2 - c) / (wdt / 2)) * -1 + rng.uniform(0, .6)
                piece(u, s, min(h - .2, max(1.6, y)), h); u = s
            continue
        piece(u0, u1, tp, h)
        if sill: piece(u0, u1, 0, sill)
        if kind == 'open': continue
        fw = .09
        # frame round the opening on the outside, and the sill
        lbox('paint', u0 - fw, u0, 0 if not sill else sill, tp + fw, t / 2 - .02, t / 2 + .04, trim)
        lbox('paint', u1, u1 + fw, 0 if not sill else sill, tp + fw, t / 2 - .02, t / 2 + .04, trim)
        lbox('paint', u0 - fw, u1 + fw, tp, tp + fw, t / 2 - .02, t / 2 + .04, trim)
        if sill: lbox('paint', u0 - .12, u1 + .12, sill - .06, sill, -t / 2 + .02, t / 2 + .09, trim)
        if kind in ('window', 'shop', 'boarded', 'broken'):
            gc = C['glass']
            if kind != 'broken':
                lbox('glass', u0, u1, sill, tp, -.01, .01, gc)
            else:   # a shard left in a corner
                p = [W(u0, sill, 0), W(u0 + wdt * .45, sill, 0), W(u0, sill + (tp - sill) * .6, 0)]
                poly('glass', p, gc, hint=W(0, 0, 1) if False else sub(W(0, 0, 1), W(0, 0, 0)))
                poly('glass', p, gc, hint=sub(W(0, 0, -1), W(0, 0, 0)))
            if kind == 'window':   # glazing bars
                m = (u0 + u1) / 2; ym = (sill + tp) / 2
                lbox('paint', m - .025, m + .025, sill, tp, .005, .04, trim); lbox('paint', u0, u1, ym - .025, ym + .025, .005, .04, trim)
            if kind in ('window', 'shop', 'boarded'):   # glass and boards stop players and bullets
                p0, p1 = W(u0, sill, -.05), W(u1, tp, .05); col_box(tuple(min(p0[i], p1[i]) for i in range(3)), tuple(max(p0[i], p1[i]) for i in range(3)))
            if kind == 'boarded':
                for k in range(3):
                    y = sill + (tp - sill) * (k + .5) / 3; tilt = rng.uniform(-.25, .25)
                    q = [W(u0 - .15, y - .1 + tilt, t / 2 + .05), W(u1 + .15, y - .1 - tilt, t / 2 + .05), W(u1 + .15, y + .1 - tilt, t / 2 + .05), W(u0 - .15, y + .1 + tilt, t / 2 + .05)]
                    prism('wood', q, mul(sub(W(0, 0, 1), W(0, 0, 0)), .04), lin((.8, .72, .62)))
        if kind == 'door' and len(g) > 5:   # a door leaf standing open inwards: g[5] = opening angle (degrees)
            ang = math.radians(g[5]); L = wdt - .06; hu = u0 + .03
            q0 = (hu, -t / 2); q1 = (hu + L * math.cos(ang), -t / 2 - L * math.sin(ang))
            nrmv = (math.sin(ang) * .025, math.cos(ang) * .025)
            P = []
            for y in (0, tp - .03):
                for (uu, ww) in ((q0[0] - nrmv[0], q0[1] - nrmv[1]), (q1[0] - nrmv[0], q1[1] - nrmv[1]), (q1[0] + nrmv[0], q1[1] + nrmv[1]), (q0[0] + nrmv[0], q0[1] + nrmv[1])):
                    P.append(W(uu, y, ww))
            hexa('paint', P, g[6] if len(g) > 6 else C['trimdark'], col=False)
    piece(cur, b, 0, h)
    if top is not None and top > h:   # gable triangle (a list of (u, y) points) handled by the caller
        pass

def gable(axis, fixed, a, b, out, h, rise, t, ext, extc, inn='plaster', innc=WHITE):
    """The triangle of wall under a gable roof's end, from y = h up to h + rise in the middle."""
    def W(u, y, w): return (u, y, fixed + out * w) if axis == 'x' else (fixed + out * w, y, u)
    m = (a + b) / 2
    for (w0, w1, mat, c) in ((0, t / 2, ext, extc), (-t / 2, 0, inn, innc)):
        tri0 = [W(a, h, w0), W(b, h, w0), W(m, h + rise, w0)]; tri1 = [W(a, h, w1), W(b, h, w1), W(m, h + rise, w1)]
        cc = centroid(tri0 + tri1)
        poly(mat, tri0, c, hint=sub(centroid(tri0), cc)); poly(mat, tri1, c, hint=sub(centroid(tri1), cc))
        for i in range(3):
            q = [tri0[i], tri0[(i + 1) % 3], tri1[(i + 1) % 3], tri1[i]]; poly(mat, q, c, hint=sub(centroid(q), cc))

def gable_roof(x0, z0, x1, z1, h, along, pitch, mat, color=WHITE, oh=.45, thick=.16, keep=(0, 1), trim=None, rafters=None, col=True):
    """A pitched roof over [x0, x1] x [z0, z1], its ridge along `along` ('x' or 'z'). keep = the fraction of its
    length that is still covered (from, to); `rafters` = the bare part's colour, drawn as beams."""
    trim = trim or C['trim']
    if along == 'x': L0, L1, S0, S1 = x0, x1, z0, z1
    else: L0, L1, S0, S1 = z0, z1, x0, x1
    sm = (S0 + S1) / 2; half = (S1 - S0) / 2; rise = half * math.tan(math.radians(pitch)); dy = oh * math.tan(math.radians(pitch))
    def P(l, s, y): return (l, y, s) if along == 'x' else (s, y, l)
    la, lb = L0 - oh + (L1 - L0 + 2 * oh) * keep[0], L0 - oh + (L1 - L0 + 2 * oh) * keep[1]
    for side in (-1, 1):
        se = sm + side * (half + oh)   # eave line
        top = [P(la, se, h - dy), P(lb, se, h - dy), P(lb, sm, h + rise), P(la, sm, h + rise)]
        bot = [(p[0], p[1] - thick, p[2]) for p in top]
        if lb > la:
            hexa(mat, bot + top, color, col=col)
            poly('wood', [(p[0], p[1] - .012, p[2]) for p in bot], lin((.62, .52, .42)), hint=(0, -1, 0))   # board sheathing under the shingles
            # fascia board along the eave
            f = [P(la, se + side * .03, h - dy - thick - .06), P(lb, se + side * .03, h - dy - thick - .06), P(lb, se + side * .03, h - dy + .02), P(la, se + side * .03, h - dy + .02)]
            prism('paint', f, mul(P(0, side, 0) if along == 'x' else P(0, side, 0), .05) if False else ((0, 0, side * .05) if along == 'x' else (side * .05, 0, 0)), trim)
        if rafters is not None:   # the bare part: rafters every .8 m, a purlin
            for l0, l1 in ((L0 - oh, la), (lb, L1 + oh)):
                n = int((l1 - l0) / .8)
                for k in range(n + 1):
                    l = l0 + (l1 - l0) * k / max(1, n)
                    if l1 - l0 < .2: break
                    rod('wood', P(l, se, h - dy - .1), P(l, sm, h + rise - .1), .06, 4, rafters)
                if l1 - l0 > .5: rod('wood', P(l0, sm + side * half * .5, h + rise * .5 - .12), P(l1, sm + side * half * .5, h + rise * .5 - .12), .07, 4, rafters)
    # ridge cap
    if lb > la:
        rod('tin', P(la, sm, h + rise + .02), P(lb, sm, h + rise + .02), .09, 4, lin((.45, .44, .42)))
    if rafters is not None:
        rod('wood', P(L0 - oh, sm, h + rise - .1), P(L1 + oh, sm, h + rise - .1), .09, 4, rafters)
    return rise

def flat_roof(x0, z0, x1, z1, h, mat='concrete', color=WHITE, parapet=.5, pmat=None, pcol=WHITE, t=.25):
    box(mat, (x0 - .05, h, z0 - .05), (x1 + .05, h + t, z1 + .05), color, col=True)
    pm = pmat or mat
    for lo, hi in [((x0 - .1, h, z0 - .1), (x1 + .1, h + t + parapet, z0 + .15)), ((x0 - .1, h, z1 - .15), (x1 + .1, h + t + parapet, z1 + .1)),
                   ((x0 - .1, h, z0), (x0 + .15, h + t + parapet, z1)), ((x1 - .15, h, z0), (x1 + .1, h + t + parapet, z1))]:
        box(pm, lo, hi, pcol)

def floor(x0, z0, x1, z1, mat='wood', color=WHITE):
    poly(mat, [(x0, .03, z0), (x1, .03, z0), (x1, .03, z1), (x0, .03, z1)], color, hint=(0, 1, 0))

ROOMS = []   # building footprints (no grass tufts indoors)
def room(x0, z0, x1, z1, h, gaps, ext, extc=WHITE, t=.3, inn='plaster', innc=WHITE, trim=None, floor_mat='wood', floor_col=WHITE):
    ROOMS.append((x0 - .4, z0 - .4, x1 + .4, z1 + .4)); GRIME[0] = True
    floor(x0, z0, x1, z1, floor_mat, floor_col)
    wall('x', z0, x0 - t / 2, x1 + t / 2, -1, h, t, gaps.get('n', ()), ext, extc, inn, innc, trim)
    wall('x', z1, x0 - t / 2, x1 + t / 2, 1, h, t, gaps.get('s', ()), ext, extc, inn, innc, trim)
    wall('z', x0, z0 + t / 2, z1 - t / 2, -1, h, t, gaps.get('w', ()), ext, extc, inn, innc, trim)
    wall('z', x1, z0 + t / 2, z1 - t / 2, 1, h, t, gaps.get('e', ()), ext, extc, inn, innc, trim)
    GRIME[0] = False

# ---- the Blender prop kit (fallow_props.py): modelled props with atlas UVs, dropped in as triangles ------------------
import fallow_props as FP
KITS = FP.build()
KITS = {k: [(m, P, N, UV, lin(c), t) for m, P, N, UV, c, t in v] for k, v in KITS.items()}   # part colours sRGB -> linear
KCOUNT, KBOX = {}, {}
def place(name, xf, tint_c=WHITE, s=1.0, shade=WHITE):
    """Drop a copy of kit `name` at placement `xf`, scaled by s; tinted parts take tint_c, everything takes shade."""
    KCOUNT[name] = KCOUNT.get(name, 0) + 1
    if name not in KBOX:
        ps = [p for part in KITS[name] for p in part[1]]
        KBOX[name] = [min(p[i] for p in ps) for i in range(3)] + [max(p[i] for p in ps) for i in range(3)]
    b = KBOX[name]; ys = [xf.p((0, b[1] * s, 0))[1], xf.p((0, b[4] * s, 0))[1]]
    PLACED.append((name, [xf.p((u * s, b[1] * s, v * s))[::2] for u, v in ((b[0], b[2]), (b[3], b[2]), (b[3], b[5]), (b[0], b[5]))], min(ys), max(ys)))
    for m, P, N, UV, c, t in KITS[name]:
        cc = (c[0] * shade[0], c[1] * shade[1], c[2] * shade[2])
        if t: cc = (cc[0] * tint_c[0], cc[1] * tint_c[1], cc[2] * tint_c[2])
        poly(m, [(p[0] * s, p[1] * s, p[2] * s) for p in P], cc, xf, normals=N, uvs=UV)

RUSTY = lin((.62, .42, .3))
def crate(x, z, y=0, s=1.0, yaw=0, col=True, color=None):
    xf = X((x, y, z), yaw)
    place('crate2' if (int(x * 7 + z * 3) & 1) else 'crate', xf, s=s, shade=color or WHITE)
    if col: col_box((-s / 2, 0, -s / 2), (s / 2, s, s / 2), xf)

def barrel(x, z, y=0, color=None, mat='rust', col=True, tipped=False):
    c = color or (RUSTY if mat == 'rust' else lin((.5, .52, .5)))
    if mat == 'rust' and color is None: c = lerp(RUSTY, lin(rng.choice(((.24, .38, .6), (.55, .2, .14), (.3, .42, .28)))), .45)
    if tipped:
        xf = X((x, y + .3, z), rng.uniform(0, 180), roll=90)
        place('drum', xf @ X((0, -.44, 0)), c)
        if col: col_box((-.3, -.45, -.3), (.3, .45, .3), xf)
        return
    xf = X((x, y, z), rng.uniform(0, 90))
    place('drum', xf, c)
    if col: col_box((-.3, 0, -.3), (.3, .9, .3), xf)

def tyre(xf, lo=True):
    place('tyrelo' if lo else 'tyre', xf @ X((0, .122, 0)))

def pallet(xf, color=None):
    c = color or lin((.85, .74, .6))
    for k in range(5): box('wood', (-.6, .1, -.5 + k * .225), (.6, .13, -.5 + k * .225 + .12), c, xf)
    for u in (-.55, 0, .55): box('wood', (u - .05, 0, -.5), (u + .05, .1, .5), tint(c, .85), xf)

def car(x, z, yaw, paint, wrecked=False, col=True):
    """A 1980s saloon from the kit (4.6 m along local x, nose at +x); a wreck is rusted through, sits low, a wheel gone."""
    xf = X((x, 0, z), yaw)
    pc = lerp(paint, RUSTY, .55) if wrecked else paint
    place('carwreck' if wrecked else 'car', xf, pc)
    if col: col_box((-2.3, 0, -.92), (2.3, 1.45, .92), xf)

def prop(name, x, z, yaw=0, y=0, tint_c=WHITE, s=1.0, col=None, shade=WHITE, pitch=0):
    """Place a kit on the ground; col = (w, h, d) of a collision box centred on it."""
    xf = X((x, y, z), yaw, pitch); place(name, xf, tint_c, s, shade)
    if col: col_box((-col[0] / 2, 0, -col[2] / 2), (col[0] / 2, col[1], col[2] / 2), xf)
    return xf


def tree(x, z, h=None, seed=0, col=True, y0=0):
    r = random.Random(seed); h = h or r.uniform(6, 9)
    cyl('wood', .22, .14, h * .6, 7, lin((.45, .36, .3)), X((x, y0 - .05 - (.4 if y0 else 0), z), r.uniform(0, 90)), caps=(False, False))
    for k in range(3):
        y = y0 + h * (.55 + .17 * k); rad = h * (.28 - .05 * k) * r.uniform(.85, 1.15)
        g = r.uniform(.62, .9)
        blob('foliage', (x + r.uniform(-.6, .6), y, z + r.uniform(-.6, .6)), rad, rad * .75, rad, lin((g, min(1, g * 1.05), .55 * g)), seed=seed * 7 + k)
    if col: col_cbox(x, z, .4, h * .5, .4)
    elif not y0: TRUNKS.append((x, z))

def lamp_post(x, z, toward):
    """A street lamp whose head is at (x, 5.2, z) (the LAMP_ light), its post 0.7 m back from `toward`."""
    d = nrm((toward[0] - x, 0, toward[1] - z)); px, pz = x - d[0] * .7, z - d[2] * .7
    cyl('paint', .11, .07, 5.6, 8, C['dark'], X((px, 0, pz)), caps=(False, True))
    cyl('paint', .16, .16, .5, 8, C['dark'], X((px, 0, pz)), caps=(False, True))
    tube('paint', [(px, 5.55, pz), (px + d[0] * .3, 5.62, pz + d[2] * .3), (x, 5.55, z)], .04, 5, C['dark'])
    cyl('paint', .08, .3, .22, 10, C['dark'], X((x, 5.26, z)), caps=(True, True))
    cyl('lampbulb', .26, .26, .04, 10, C['lampglass'], X((x, 5.22, z)), caps=(True, False))
    col_cbox(px, pz, .3, 5, .3)

def pole(x, z, h=8.5):
    cyl('wood', .16, .12, h, 7, lin((.42, .34, .26)), X((x, 0, z)), caps=(False, True)); col_cbox(x, z, .32, h, .32)
    return h

def grass_tuft(x, z, s=1.0, seed=0, color=WHITE):
    r = random.Random(seed); a0 = r.uniform(0, math.pi); w = .45 * s; h = .55 * s * r.uniform(.7, 1.3)
    for k in range(2):
        a = a0 + k * math.pi / 2; dx, dz = math.cos(a) * w, math.sin(a) * w
        q = [(x - dx, -.04, z - dz), (x + dx, -.04, z + dz), (x + dx, h, z + dz), (x - dx, h, z - dz)]
        b = bucket('tuft', (x, 0, z)); base = len(b['p'])
        for p, uv in zip(q, [(0, 1), (1, 1), (1, 0), (0, 0)]): b['p'].append(p); b['n'].append((0, 1, 0)); b['t'].append(uv); b['c'].append(color)
        b['i'] += (base, base + 1, base + 2, base, base + 2, base + 3)

# =====================================================================================================================
# NE: the market hall (a brick hall with a half-fallen roof and a big painted sign over the square)
# =====================================================================================================================
room(24, -52, 50, -30, 5.2, {
    's': [(30, 2.6, 'door', 0, 2.8, 105), (44, 6, 'breach'), (36.5, 2.4, 'boarded', 1.1, 3.0)],
    'w': [(-41, 2.4, 'door', 0, 2.6, 80), (-47, 1.8, 'window', 1.2, 3.1), (-35, 1.8, 'broken', 1.2, 3.1)],
    'n': [(30, 1.8, 'window', 1.2, 3.1), (37, 1.8, 'broken', 1.2, 3.1), (44, 1.8, 'boarded', 1.2, 3.1)],
    'e': [(-46, 1.8, 'broken', 1.2, 3.1), (-36, 1.8, 'window', 1.2, 3.1)]}, 'brick', WHITE, innc=lin((.85, .82, .74)), trim=C['cream'], floor_mat='tiles', floor_col=lin((.92, .9, .86)))
rise = gable_roof(24, -52, 50, -30, 5.2, 'x', 22, 'shingle', lin((.85, .8, .78)), keep=(0, .62), rafters=lin((.6, .5, .42)))
GRIME[0] = True
gable('z', 24, -52, -30, -1, 5.2, rise, .3, 'brick', WHITE, innc=lin((.85, .82, .74)))
gable('z', 50, -52, -30, 1, 5.2, rise, .3, 'brick', WHITE, innc=lin((.85, .82, .74)))
GRIME[0] = False
# the big sign on the roof, facing the square
sx0, sx1 = 31.5, 42.5
for u in (32.5, 37, 41.5):
    rod('paint', (u, 5.2, -30.9), (u, 7.9, -30.9), .07, 6, C['dark']); rod('paint', (u, 5.2 + 1.1 * math.tan(math.radians(22)), -32), (u, 7.6, -30.95), .05, 5, C['dark'])
box('paint', (sx0, 5.9, -31.0), (sx1, 7.9, -30.82), C['red'])
box('paint', (sx0 - .08, 5.84, -31.04), (sx1 + .08, 5.92, -30.78), C['cream']); box('paint', (sx0 - .08, 7.88, -31.04), (sx1 + .08, 7.96, -30.78), C['cream'])
text('MARKET', 2.1, X((37, 6.9, -30.8)), C['cream'], depth=.06)
# inside: shelf rows, two knocked over, the counter, crates
for z in (-46, -41, -36):
    xf = X((31, 0, z))
    for u in (-4, 0, 4): box('paint', (u - .04, 0, -.4), (u + .04, 1.95, .4), C['steel'], xf)
    for y in (.15, .75, 1.35, 1.9): box('paint', (-4, y, -.4), (4, y + .04, .4), lin((.6, .62, .62)), xf)
    col_box((-4, 0, -.4), (4, 1.95, .4), xf)
    r = random.Random(int(z))
    for k in range(9):   # leftovers on the shelves
        u, y = r.uniform(-3.6, 3.6), r.choice((.19, .79, 1.39))
        if r.random() < .5: place('cans', xf @ X((u, y, r.uniform(-.1, .1)), r.uniform(-8, 8)), s=1.0)
        else: place('carton', xf @ X((u, y, -.02), r.choice((0, 90)) + r.uniform(-10, 10)), s=r.uniform(.45, .7))
for (x, z, yaw, roll) in ((42.5, -46, 90, 82), (43, -39.5, 12, -80)):
    xf = X((x, .41, z), yaw, roll=roll)
    for u in (-3, 0, 3): box('paint', (u - .04, -.98, -.4), (u + .04, .98, .4), C['steel'], xf)
    for y in (-.8, -.2, .4, .95): box('paint', (-3, y, -.4), (3, y + .04, .4), lin((.6, .62, .62)), xf)
    col_box((-3, -.98, -.42), (3, .98, .42), xf)
cbox('wood', 27, -33, 5, 1.05, 1.1, lin((.7, .55, .42)), col=True); cbox('paint', 27, -33, 5.1, .05, 1.2, C['cream'], y0=1.05)
cbox('paint', 25.4, -33.2, .5, .25, .4, C['steel'], y0=1.1)   # the till
for x, z in [(46, -34), (47.2, -34.4), (46.6, -35.2)]: crate(x, z, yaw=rng.uniform(0, 30))
crate(46.6, -34.6, 1, .9, 20)
for k in range(10):   # rubble where the wall fell in, along the hole's sides (the way in stays clear)
    u = rng.choice((rng.uniform(40.6, 41.5), rng.uniform(46.5, 47.4))); z = rng.uniform(-31.6, -29)
    cbox('brick', u, z, rng.uniform(.3, .8), rng.uniform(.15, .45), rng.uniform(.3, .6), yaw=rng.uniform(0, 90))
col_box((40.4, 0, -32), (41.6, .5, -28.6)); col_box((46.4, 0, -32), (47.6, .5, -28.6))
prop('dumpster', 52.6, -38, 0, tint_c=lin((.36, .5, .36)), col=(1.95, 1.45, 1.2))   # a dumpster by the side wall
for k, (dx, dz) in enumerate(((-.4, -1.15), (.5, -1.3), (-.6, 1.2))): prop('bag%d' % (k & 1), 52.6 + dx, -38 + dz, rng.uniform(0, 360))
bench(33, -28.6, 0)

# =====================================================================================================================
# NW: the gas station (forecourt, canopy with pumps, a shop, the tall price sign)
# =====================================================================================================================
poly('concrete', [(-52, .03, -40), (-24, .03, -40), (-24, .03, -16), (-52, .03, -16)], hint=(0, 1, 0))
box('paint', (-46, 4.6, -34), (-30, 4.95, -22), lin((.88, .87, .84)), col=True)
for lo, hi in [((-46.1, 4.45, -34.1), (-29.9, 5.2, -33.9)), ((-46.1, 4.45, -22.1), (-29.9, 5.2, -21.9)), ((-46.1, 4.45, -34.1), (-45.9, 5.2, -21.9)), ((-30.1, 4.45, -34.1), (-29.9, 5.2, -21.9))]:
    box('paint', lo, hi, C['red'])
box('paint', (-46.12, 4.47, -34.12), (-29.88, 4.55, -21.88), C['cream'])
text('FUEL', .62, X((-38, 4.83, -21.88)), C['cream'], depth=.03)
text('FUEL', .62, X((-29.88, 4.83, -28), 90), C['cream'], depth=.03)
text('FUEL', .62, X((-38, 4.83, -34.12), 180), C['cream'], depth=.03)
for x in (-44, -32):
    for z in (-32, -24):
        cyl('paint', .25, .25, 4.6, 12, lin((.85, .84, .8)), X((x, 0, z)), caps=(False, False), col=True)
        cyl('concrete', .4, .36, .5, 12, xf=X((x, 0, z)), caps=(False, True))
for x in (-42, -38, -34):   # downlights under the canopy
    for z in (-31, -25):
        box('lampbulb', (x - .5, 4.58, z - .25), (x + .5, 4.6, z + .25), C['lampglass'])
for z in (-30, -26):   # pump islands: two 1970s pumps each, bollards at the ends, a bin and a squeegee bucket between
    GRIME[0] = True; cbox('concrete', -38, z, 8, .2, 1.4, col=True); GRIME[0] = False
    box('paint', (-42, .2, z - .72), (-34, .23, z - .68), C['yellow']); box('paint', (-42, .2, z + .68), (-34, .23, z + .72), C['yellow'])   # painted island edge
    for x in (-41.75, -34.25):
        cyl('paint', .085, .085, 1.0, 12, C['yellow'], X((x, .2, z)), caps=(False, True)); col_cbox(x, z, .2, 1.2, .2)
        for y in (.55, .8): cyl('paint', .088, .088, .1, 12, C['black'], X((x, .2 + y, z)), caps=(False, False))
    cyl('tin', .24, .22, .78, 12, lin((.35, .45, .38)), X((-38, .2, z - .25)), caps=(False, False)); cyl('flat', .2, .2, .02, 12, C['black'], X((-38, .9, z - .25)))
    cyl('rust', .17, .15, .3, 10, lin((.3, .38, .6)), X((-38, .2, z + .3)), caps=(False, False)); tube('rubber', [(-38.05, .45, z + .3), (-37.9, 1.05, z + .38)], .015, 4, C['dark'])
    for k, x in enumerate((-41, -35)):
        xf = X((x, .2, z)); pc, ac = (C['red'], C['cream']) if k == 0 else (C['cream'], C['red'])
        GRIME[0] = True
        box('paint', (-.46, 0, -.28), (.46, .12, .28), C['dark'], xf)   # plinth
        box('paint', (-.42, .12, -.25), (.42, 1.05, .25), pc, xf)   # cabinet
        box('paint', (-.45, 1.05, -.27), (.45, 1.62, .27), ac, xf)   # register head
        box('paint', (-.47, 1.62, -.29), (.47, 1.7, .29), pc, xf)   # crown
        box('paint', (-.4, 1.7, -.07), (.4, 2.02, .07), ac, xf); cyl('paint', .4, .4, .14, 16, ac, xf @ X((0, 2.02, -.07), pitch=90), caps=(True, True), arc=(0, math.pi))
        GRIME[0] = False
        for f in (-1, 1):
            fx = xf @ X((0, 0, f * .25), 0 if f > 0 else 180)
            for a, b, c, d in ((-.36, .2, .36, .24), (-.36, .93, .36, .97), (-.36, .2, -.32, .97), (.32, .2, .36, .97)): box('paint', (a, b, 0), (c, d, .012), C['dark'], fx)   # door frame
            box('flat', (-.06, .5, 0), (.06, .58, .02), C['steel'], fx)   # lock
            hx = fx @ X((0, 0, .02))
            box('flat', (-.34, 1.14, 0), (.34, 1.54, .01), C['black'], hx); box('glass', (-.35, 1.13, .01), (.35, 1.55, .03), C['glass'], hx)   # the window over the dials
            for yy, s_ in ((1.42, '18.34'), (1.25, '14.60')): text(s_, .085, hx @ X((.06, yy, .012)), lin((.95, .82, .4)), .01)
            for yy, s_ in ((1.42, 'GAL'), (1.25, '$')): text(s_, .045, hx @ X((-.23, yy, .012)), C['cream'], .01)
            box('paint', (-.3, .66, 0), (.3, .86, .01), C['cream'], hx); text('PRICE 1.21' if k else 'PRICE 1.09', .05, hx @ X((0, .76, .011)), C['dark'], .01)   # price card
            box('paint', (-.4, 1.8, .07), (.4, 1.9, .08), pc, xf @ X((0, 0, 0), 0 if f > 0 else 180))
            text('REGULAR' if k else 'SUPER', .07, xf @ X((0, 1.93, .075), 0 if f > 0 else 180), pc, .01)
            # the nozzle in its holster and the hose looping down to the ground and back
            box('paint', (.26, .9, 0), (.4, 1.0, .1), C['dark'], hx); box('rubber', (.29, .7, .07), (.37, 1.02, .16), C['black'], hx)
            cyl('flat', .016, .014, .2, 6, C['steel'], hx @ X((.33, .74, .12), pitch=-150), caps=(False, False))
            tube('rubber', [hx.p((.42, 1.0, .02)), hx.p((.5, .6, .1)), hx.p((.48, .25, .14)), hx.p((.4, .02, .16)), hx.p((.2, .02, .2)), hx.p((.25, .3, .14)), hx.p((.33, .7, .12))], .022, 6, C['black'])
        col_box((-.47, 0, -.3), (.47, 2.1, .3), xf)
# the shop
room(-56, -56, -42, -44, 3.4, {'s': [(-49, 1.2, 'door', 0, 2.2, 95), (-53, 2.6, 'shop'), (-45.2, 2.6, 'shop')], 'e': [(-50, 1.8, 'window')], 'n': [(-52, 1.4, 'boarded')]},
     'plaster', lin((.95, .93, .86)), innc=lin((.9, .9, .86)), trim=C['red'], floor_mat='tiles', floor_col=lin((.86, .9, .88)))
flat_roof(-56.15, -56.15, -41.85, -43.85, 3.4, 'concrete', WHITE, .45, 'paint', C['red'])
text('STORE', .55, X((-49, 3.95, -43.68)), C['cream'], depth=.04)
cbox('wood', -52, -49, 4, 1.0, 1, lin((.75, .65, .55)), col=True); cbox('paint', -52, -49, 4.1, .05, 1.1, C['cream'], y0=1.0)
for k, x in enumerate((-55.3, -55.3)):
    cbox('paint', x, -51 + k * 3, .8, 1.8, 2.4, C['steel'], col=True)
crate(-43.2, -55, s=.8); barrel(-43, -45.2, mat='paint', color=C['blue'])
# the shop floor: shelf units (picked over), the drinks cooler, a magazine rack, tins on the counter (kit furniture)
prop('gondola', -48, -54.5, 90, col=(.9, 1.6, 2)); prop('gondola', -47.5, -51.5, 0, col=(.9, 1.6, 2))
prop('cooler', -44.6, -53, -90, col=(.7, 2.2, 1.4)); prop('rack', -55.2, -45.3, 0, col=(.4, 1.3, .7))
prop('cans', -52.6, -49, 180, y=1.05); prop('cans', -51, -49.2, 170, y=1.05)
# the tall price sign at the corner, facing along the road (seen from the square)
for dz in (-.6, .6): cyl('paint', .12, .12, 9.2, 8, C['steel'], X((-28, 0, -14.6 + dz)), caps=(False, True))
col_box((-28.2, 0, -15.4), (-27.8, 6, -13.8))
box('paint', (-28.22, 6.2, -16.3), (-27.78, 9.0, -12.9), C['red'])
box('paint', (-28.25, 6.15, -16.35), (-27.75, 6.25, -12.85), C['cream']); box('paint', (-28.25, 8.95, -16.35), (-27.75, 9.05, -12.85), C['cream'])
for f, yaw in ((1, 90), (-1, -90)):
    x = -28 + f * .23
    text('GAS', .95, X((x, 8.25, -14.6), yaw), C['cream'], depth=.04)
    box('flat', (x - .02, 6.45, -15.9), (x + .02, 7.6, -13.3), lin((.95, .93, .86)))
    text('3.49', .85, X((x + f * .02, 7.02, -14.6), yaw), C['dark'], depth=.03)
car(-38, -20, 90, C['blue']); car(-28, -36, 15, C['red'], wrecked=True); car(-50, -26, -80, C['cream'])
for k in range(4): tyre(X((-25.4, .24 * k, -21.5)), lo=False)
col_cbox(-25.4, -21.5, .75, 1, .75)
cbox('paint', -24.8, -24.8, .6, 1.4, .5, lin((.3, .5, .7)), col=True)   # the air machine
# =====================================================================================================================
# SW: the houses (a sage-green plaster house, a mustard clapboard house, a red shed), picket fences, a yard tree
# =====================================================================================================================
SAGE, MUST = C['sage'], C['mustard']
room(-54, 26, -40, 38, 3.0, {'n': [(-48.7, 1.2, 'door', 0, 2.15, 100, lin((.55, .2, .16))), (-51.5, 1.4, 'window'), (-43, 1.4, 'broken')],
                             'e': [(30, 1.4, 'window'), (35, 1.4, 'boarded')], 'w': [(32, 1.4, 'window')], 's': [(-50, 1.4, 'broken'), (-44, 1.4, 'window')]},
     'plaster', SAGE, innc=lin((.92, .88, .8)), trim=C['trim'])
GRIME[0] = True
wall('z', -47, 26.15, 37.85, 1, 3.0, .16, [(29, 1.1, 'open', 0, 2.1)], 'plaster', lin((.92, .88, .8)), 'plaster', lin((.92, .88, .8)))
r_a = gable_roof(-54, 26, -40, 38, 3.0, 'x', 32, 'shingle', lin((.75, .72, .72)), keep=(0, 1))
gable('z', -54, 26, 38, -1, 3.0, r_a, .3, 'plaster', SAGE); gable('z', -40, 26, 38, 1, 3.0, r_a, .3, 'plaster', SAGE)
box('brick', (-51.6, 3.0, 30.6), (-50.8, 3.0 + r_a + 1.1, 31.4), lin((.8, .75, .72)))   # chimney
GRIME[0] = False
# porch on the north side
box('wood', (-51, 0, 23.6), (-43, .3, 25.85), lin((.75, .66, .56)), col=True); box('wood', (-49.7, 0, 22.9), (-47.7, .15, 23.6), lin((.7, .6, .5)), col=True)
for x in (-50.8, -43.2): cyl('paint', .07, .07, 2.6, 6, C['trim'], X((x, .3, 23.8)), caps=(False, False)); col_cbox(x, 23.8, .16, 2.9, .16)
hexa('tin', [(-51.3, 2.75, 23.3), (-42.7, 2.75, 23.3), (-42.7, 3.0, 25.85), (-51.3, 3.0, 25.85), (-51.3, 2.85, 23.3), (-42.7, 2.85, 23.3), (-42.7, 3.1, 25.85), (-51.3, 3.1, 25.85)], lin((.6, .68, .62)))
crate(-43.5, 31, s=.7, col=False)   # (the Parts crate pile stands here; this is only a box under it)
# house A inside: a living room (west) and a kitchen (east) either side of the partition (kit furniture)
prop('rug', -50.5, 28.9, 0, y=.03, tint_c=lin((.55, .3, .25))); prop('sofa', -50.5, 27.0, -90, tint_c=lin((.45, .5, .38)), col=(.85, .9, 2))
prop('tv', -50.5, 30.6, 90, col=(.6, 1, .9)); prop('bookcase', -53.7, 36.8, 0, col=(.32, 1.8, .9))
prop('counter', -45, 37.68, 90, tint_c=lin((.85, .82, .7)), col=(.64, .9, 1.84)); prop('fridge', -46.5, 37.6, 90, tint_c=lin((.92, .9, .84)), col=(.7, 1.65, .7))
prop('stove', -43.4, 37.65, 90, tint_c=lin((.88, .86, .8)), col=(.6, 1.08, .6))
prop('table', -43.5, 34.6, 0, col=(1.4, .76, .85)); prop('chair', -43.9, 33.85, -90); prop('chair', -43.1, 35.35, 90)
# house B: clapboard, ridge along z, a porch on the east
room(-34, 34, -22, 48, 3.2, {'e': [(40, 1.1, 'door', 0, 2.15, 95, lin((.25, .35, .5))), (45, 1.4, 'window'), (36.5, 1.4, 'window')],
                             'n': [(-30, 1.4, 'window'), (-25, 1.4, 'boarded')], 's': [(-28, 1.1, 'door', 0, 2.15, 70)], 'w': [(38, 1.4, 'broken'), (44, 1.4, 'window')]},
     'siding', MUST, innc=lin((.9, .87, .8)), trim=C['trim'])
r_b = gable_roof(-34, 34, -22, 48, 3.2, 'z', 30, 'shingle', lin((.78, .62, .55)), keep=(0, 1))
GRIME[0] = True
gable('x', 34, -34, -22, -1, 3.2, r_b, .3, 'siding', MUST); gable('x', 48, -34, -22, 1, 3.2, r_b, .3, 'siding', MUST)
GRIME[0] = False
box('wood', (-21.85, 0, 37), (-19.6, .3, 44), lin((.75, .66, .56)), col=True); box('wood', (-19.6, 0, 39), (-19, .15, 41), lin((.7, .6, .5)), col=True)
for z in (37.2, 43.8): cyl('paint', .07, .07, 2.8, 6, C['trim'], X((-19.8, .3, z)), caps=(False, False)); col_cbox(-19.8, z, .16, 3.1, .16)
hexa('tin', [(-19.4, 2.95, 36.7), (-19.4, 2.95, 44.3), (-21.85, 3.2, 44.3), (-21.85, 3.2, 36.7), (-19.4, 3.05, 36.7), (-19.4, 3.05, 44.3), (-21.85, 3.3, 44.3), (-21.85, 3.3, 36.7)], lin((.62, .5, .42)))
# house B inside: a bed and wardrobe at the back, a sitting room and a table by the side door (kit furniture)
prop('bed', -32.75, 35.0, 0, tint_c=lin((.35, .42, .6)), col=(2.1, .6, 1)); prop('wardrobe', -23.0, 34.45, -90, col=(.62, 2, 1.04))
prop('rug', -31.5, 41.5, 90, y=.03, tint_c=lin((.3, .38, .5))); prop('sofa', -33.4, 41.5, 0, tint_c=lin((.6, .35, .3)), col=(.85, .9, 2))
prop('tv', -30.5, 41.5, 180, col=(.6, 1, .9)); prop('bookcase', -24, 47.6, 90, col=(.32, 1.8, .9))
prop('table', -24.8, 42.6, 90, col=(1.4, .76, .85)); prop('chair', -25.55, 42.6, 0); prop('chair', -24.05, 42.6, 180)
# the red shed at the back of house A's garden
room(-59.5, 44.5, -55.5, 49.5, 2.4, {'e': [(47, 1.0, 'door', 0, 2.0, 60, C['barn'])]}, 'siding', C['barn'], innc=lin((.7, .62, .55)), t=.12)
r_s = gable_roof(-59.5, 44.5, -55.5, 49.5, 2.4, 'z', 28, 'tin', lin((.7, .7, .7)), oh=.3)
gable('x', 44.5, -59.5, -55.5, -1, 2.4, r_s, .12, 'siding', C['barn']); gable('x', 49.5, -59.5, -55.5, 1, 2.4, r_s, .12, 'siding', C['barn'])
# the shed inside: a workbench under a pegboard of tools (west wall), shelving and jerrycans (north), the mower by the door, a bike and garden tools on the south wall, sacks (kit)
prop('bench', -59.1, 47.0, 0, col=(.7, .95, 1.8)); prop('shelf', -58.85, 44.78, -90, col=(.42, 1.85, 1.02))
prop('jerrycan', -57.95, 44.85, -80, tint_c=lin((.7, .14, .1))); prop('jerrycan', -57.55, 44.82, -96, tint_c=lin((.32, .4, .24)))
prop('mower', -56.05, 45.05, 0, tint_c=lin((.75, .2, .12)), col=(.6, .5, .6)); prop('bike', -57.4, 48.98, 0, pitch=10, tint_c=lin((.2, .35, .6)), col=(1.8, 1.05, .35))
prop('gardentools', -56.0, 49.44, 90); prop('sack0', -59.08, 49.1, 20); prop('sack1', -59.1, 48.55, -30); prop('sack0', -58.6, 49.15, 75)
# picket fences (front yard with a gate gap, side yard) and a washing line
def picket(x0, z0, x1, z1, gaps=(), color=None):
    c = color or lin((.88, .86, .8)); L = math.hypot(x1 - x0, z1 - z0); d = ((x1 - x0) / L, (z1 - z0) / L); yaw = math.degrees(math.atan2(-d[1], d[0]))
    segs, cur = [], 0.0
    for g0, g1 in gaps: segs.append((cur, g0)); cur = g1
    segs.append((cur, L))
    for a, b in segs:
        if b - a < .3: continue
        xf = X((x0 + d[0] * a, 0, z0 + d[1] * a), yaw); ln = b - a
        for y in (.3, .8): box('wood', (0, y, -.03), (ln, y + .08, .02), c, xf)
        n = int(ln / .16)
        for k in range(n):
            u = k * ln / n + .02; hk = 1.0 + .06 * ((k * 7) % 3) - (.5 if rng.random() < .05 else 0)
            poly('wood', [(u, 0, .03), (u + .09, 0, .03), (u + .09, hk, .03), (u + .045, hk + .07, .03), (u, hk, .03)], c, xf, hint=(0, 0, 1))
            poly('wood', [(u, 0, .03), (u + .09, 0, .03), (u + .09, hk, .03), (u + .045, hk + .07, .03), (u, hk, .03)], c, xf, hint=(0, 0, -1))
        for k in range(int(ln / 2) + 1): box('wood', (min(ln, k * 2) - .05, 0, -.06), (min(ln, k * 2) + .05, 1.15, .02), tint(c, .85), xf)
        col_box((0, 0, -.08), (ln, 1.15, .06), xf)
picket(-58, 22, -36, 22, gaps=[(7.9, 10.7)])   # the gate lines up with the door and the porch steps (x -49.7..-47.7)
picket(-58, 42, -50, 42)
for x in (-44.3, -38.7): cyl('wood', .05, .05, 2.1, 5, lin((.55, .45, .35)), X((x, 0, 49.5))); col_cbox(x, 49.5, .12, 2.1, .12)
tube('rubber', sag((-44.3, 2.0, 49.5), (-38.7, 2.0, 49.5), .25, 6), .008, 3, lin((.8, .8, .78)))
cbox('wood', -44, 42, 3, .05, 1.4, lin((.7, .6, .5)), y0=.75); col_cbox(-44, 42, 3, .8, 1.4)
for u in (-45.3, -42.7):
    for v in (41.5, 42.5): cbox('wood', u, v, .08, .75, .08, lin((.6, .5, .4)))
barrel(-39, 46); barrel(-38.2, 46.6, mat='paint', color=C['blue']); crate(-37.5, 44, s=.8)
tree(-37, 29.5, 7.5, seed=3); tree(-57, 37, 8.5, seed=4); tree(-27.5, 55, 7, seed=5)
car(-15, 30, 0, C['teal']); car(-30, 56, 100, C['red'], wrecked=True)
cbox('paint', -46.6, 21.55, .25, .35, .45, lin((.25, .35, .55)), y0=1.0); cyl('wood', .04, .04, 1.0, 5, xf=X((-46.6, 0, 21.6))); col_cbox(-46.6, 21.55, .3, 1.35, .45)   # mailbox, beside the gate (not in it)

# =====================================================================================================================
# SE: the depot (tin warehouse, loading dock, containers, the water tower)
# =====================================================================================================================
TINC = lin((.8, .82, .8))
room(26, 30, 50, 50, 6, {'n': [(36, 5, 'door', 0, 4.5), (44, 4.2, 'open', 1.2, 4.3)], 'w': [(42, 2.2, 'door', 0, 2.3, 95, C['steel'])], 'e': [(36, 1.8, 'window', 1.5, 2.6), (44, 1.8, 'broken', 1.5, 2.6)]},
     'tin', TINC, inn='tin', innc=lin((.8, .82, .82)), trim=C['steel'], floor_mat='concrete')
r_d = gable_roof(26, 30, 50, 50, 6, 'z', 12, 'tin', lin((.62, .62, .6)), oh=.35, trim=C['steel'])
gable('x', 30, 26, 50, -1, 6, r_d, .3, 'tin', TINC, 'tin', lin((.8, .82, .82))); gable('x', 50, 26, 50, 1, 6, r_d, .3, 'tin', TINC, 'tin', lin((.8, .82, .82)))
cyl('tin', .38, .38, 5.3, 10, lin((.6, .6, .6)), X((33.35, 4.9, 29.55), roll=-90), caps=(True, True))   # the big door rolled up
for x in (33.4, 38.6): box('paint', (x - .08, 0, 29.4), (x + .08, 4.6, 29.6), C['yellow'])
box('tin', (41.9, 1.2, 29.62), (46.1, 4.3, 29.7), lin((.55, .58, .52)), col=True)   # the dock door, shut
box('paint', (39.8, 6.3, 29.72), (46.2, 7.4, 29.82), lin((.2, .3, .24)))
text('DEPOT', .9, X((43, 6.85, 29.62), 180), C['cream'], depth=.04)
# loading dock along the north wall, east of the big door, with steps at its east end
GRIME[0] = True
box('concrete', (39.6, 0, 26), (49.6, 1.2, 29.85), col=True)
for i in range(3): box('concrete', (49.6 + i * .42, 0, 26.3), (50.02 + i * .42, .9 - .3 * i, 28.2), col=True)
GRIME[0] = False
for x in (41, 43.5, 46, 48.5): box('rubber', (x - .2, .5, 25.85), (x + .2, 1.0, 26), C['black'])
box('hazard', (39.6, 1.12, 25.98), (49.6, 1.2, 26.02))
pallet(X((41.2, 1.2, 27.8), 8)); crate(41.2, 27.8, 1.33, .9, 10)
pallet(X((47.5, 1.2, 28.2), -5))
# inside: two shipping containers, a pallet rack, crates and drums
for z, cc in ((34, lin((.6, .28, .2))), (38, lin((.25, .4, .55)))):
    xf = X((34, 0, z))
    box('tin', (-3, 0, -1.2), (3, 2.6, 1.2), cc, xf, col=True)
    for u in (-3, 3):
        for v in (-1.2, 1.2): box('paint', (u - .08 * (u > 0) - 0, 0, v - .08 * (v > 0)), (u + .08 * (u < 0), 2.6, v + .08 * (v < 0)), tint(cc, .7), xf)
    for k in range(2): box('paint', (2.98, .1, -1.0 + k * 1.05), (3.03, 2.5, -.05 + k * 1.05), tint(cc, .9), xf)
for x, z in [(30, 46), (32, 46), (30, 44), (46, 33), (46, 35)]: crate(x, z, s=1.2, yaw=rng.uniform(-8, 8))
crate(30.6, 45, 1.2, 1.1, 14)
xf = X((40, 0, 46))
for u in (-3, 0, 3):
    for v in (-.55, .55): box('paint', (u - .05, 0, v - .05), (u + .05, 2.7, v + .05), lin((.2, .35, .6)), xf)
for y in (.15, 1.35, 2.55): box('paint', (-3, y, -.6), (3, y + .1, .6), C['orange'], xf)
for k, u in enumerate((-1.5, 1.5)):
    pallet(xf @ X((u, .25, 0))); crate(*xf.p((u, 0, 0))[::2], y=.38, s=.9, col=False)
    if k: pallet(xf @ X((u, 1.45, 0)))
col_box((-3.05, 0, -.6), (3.05, 2.7, .6), xf)
barrel(48, 47); barrel(47.2, 47.6, color=C['blue'], mat='paint'); barrel(48.4, 46.4)
# the office corner (NE, behind the two crates): a steel desk under a noticeboard, a swivel chair, filing cabinets with clipboards over them, a tea table, a camp bed (kit)
prop('desk', 49.45, 31.7, 180, tint_c=lin((.75, .78, .7)), col=(.76, .8, 1.5)); prop('ochair', 48.75, 31.55, 20, tint_c=lin((.35, .3, .25)))
prop('board', 49.81, 31.7, 180, y=1.15); prop('teatable', 47.6, 30.4, -90, col=(.45, .75, .6))
prop('filing', 46.3, 30.47, -90, tint_c=lin((.7, .72, .66)), col=(.62, 1.32, .47)); prop('filing_open', 46.78, 30.47, -90, tint_c=lin((.6, .66, .6)), col=(.62, 1.32, .47))
prop('clipboard', 46.25, 30.16, -90, y=1.45); prop('clipboard', 46.6, 30.16, -90, y=1.4); prop('cot', 49.45, 33.8, 90, tint_c=lin((.4, .42, .28)), col=(1.9, .5, .7))
car(20, 26, 30, C['cream']); car(54, 20, 75, C['blue'], wrecked=True)
# the water tower: splayed legs, braces, a tank with its town name, a catwalk and a ladder
TX0, TZ0 = 54, 54
legs = [(sx, sz) for sx in (-1, 1) for sz in (-1, 1)]
for sx, sz in legs:
    rod('paint', (TX0 + sx * 2.5, 0, TZ0 + sz * 2.5), (TX0 + sx * 1.9, 11, TZ0 + sz * 1.9), .16, 8, lin((.45, .5, .48)), caps=True)
    col_cbox(TX0 + sx * 2.3, TZ0 + sz * 2.3, .5, 4, .5)
for i in range(4):
    (ax, az), (bx, bz) = legs[[0, 1, 3, 2][i]], legs[[1, 3, 2, 0][i]]
    for y0, y1 in ((.6, 5.4), (5.6, 10.4)):
        ka, kb = y0 / 11, y1 / 11
        pa0 = (TX0 + ax * (2.5 - .6 * ka), y0, TZ0 + az * (2.5 - .6 * ka)); pb1 = (TX0 + bx * (2.5 - .6 * kb), y1, TZ0 + bz * (2.5 - .6 * kb))
        pb0 = (TX0 + bx * (2.5 - .6 * ka), y0, TZ0 + bz * (2.5 - .6 * ka)); pa1 = (TX0 + ax * (2.5 - .6 * kb), y1, TZ0 + az * (2.5 - .6 * kb))
        rod('paint', pa0, pb1, .04, 4, lin((.45, .5, .48))); rod('paint', pb0, pa1, .04, 4, lin((.45, .5, .48)))
        rod('paint', pa1, pb1, .06, 4, lin((.45, .5, .48)))
TANK = lin((.72, .78, .74))
cyl('paint', 3.0, 3.0, .3, 20, lin((.4, .44, .42)), X((TX0, 10.9, TZ0)), caps=(True, False))
cyl('paint', 3.0, 3.0, 4.2, 24, TANK, X((TX0, 11.2, TZ0)), caps=(False, False))
cyl('paint', 3.05, 3.05, .5, 24, C['melon'], X((TX0, 14.2, TZ0)), caps=(False, False))
cyl('paint', 3.25, .25, 1.6, 24, lin((.5, .55, .52)), X((TX0, 15.4, TZ0)), caps=(True, False))
cyl('paint', .25, .05, .5, 8, C['dark'], X((TX0, 17.0, TZ0)))
face = math.atan2(-TX0, -TZ0)   # towards the square
text_on_cylinder('FALLOW', 1.15, (TX0, 0, TZ0), 3.0, face, 12.9, lin((.18, .3, .2)), .04)
cyl('paint', 3.9, 3.9, .08, 24, lin((.4, .44, .42)), X((TX0, 10.95, TZ0)), caps=(True, False))   # catwalk
# the catwalk's railing (a gap on the west, where the ladder comes up; the ladder is built with the town's vantage points), collision for the deck, the tank and the rail
for k in range(16):
    a0, a1 = 2 * math.pi * k / 16, 2 * math.pi * (k + 1) / 16; am = (a0 + a1) / 2
    for r0, r1, y0, y1 in ((2.95, 3.95, 10.9, 11.03), (2.6, 3.0, 11.03, 15.4)):
        rm, w = (r0 + r1) / 2, 2 * r1 * math.sin(math.pi / 16) + .05
        col_box((-(r1 - r0) / 2, y0, -w / 2), ((r1 - r0) / 2, y1, w / 2), X((TX0 + math.cos(am) * rm, 0, TZ0 + math.sin(am) * rm), -math.degrees(am)))
for k in range(24):
    a0, a1 = math.radians(k * 15 + 7.5), math.radians(k * 15 + 22.5)
    if abs(math.degrees(a0) - 172.5) < 1: continue   # the gap over the ladder (west, 180 degrees)
    pa, pb = (TX0 + math.cos(a0) * 3.85, TZ0 + math.sin(a0) * 3.85), (TX0 + math.cos(a1) * 3.85, TZ0 + math.sin(a1) * 3.85)
    rod('paint', (pa[0], 11.03, pa[1]), (pa[0], 12.0, pa[1]), .025, 4, C['dark'])
    if abs(math.degrees(a1) - 172.5) < 1: rod('paint', (pb[0], 11.03, pb[1]), (pb[0], 12.0, pb[1]), .025, 4, C['dark'])
    for yy in (12.0, 11.5): rod('paint', (pa[0], yy, pa[1]), (pb[0], yy, pb[1]), .025, 4, C['dark'])
    col_box((0, 11.03, -.08), (math.hypot(pb[0] - pa[0], pb[1] - pa[1]), 12.05, .08), X((pa[0], 0, pa[1]), math.degrees(math.atan2(-(pb[1] - pa[1]), pb[0] - pa[0]))))
cbox('concrete', 54, 54, 5.6, .25, 5.6, y0=-.04)

# =====================================================================================================================
# along the roads: cars, drums, jersey barriers, utility poles with sagging wires, street lamps
# =====================================================================================================================
car(3.8, -30, 92, C['red']); car(-3.8, 34, 265, C['teal'], wrecked=True); car(32, 3.8, 8, C['cream']); car(-30, -3.8, 170, C['blue'])   # parked at the kerbs, the lanes clear
for x, z in [(-7.4, -40), (7.4, 44), (40, -7.4), (-44, 7.4)]: barrel(x, z)   # on the pavements in front of the terraces
barrel(-7.5, -41.5, tipped=True)
def jersey(x, z, yaw):
    xf = X((x, 0, z), yaw)
    prof = [(-.32, 0), (.32, 0), (.12, .25), (.09, .82), (-.09, .82), (-.12, .25)]
    for i in range(len(prof)):
        a, b = prof[i], prof[(i + 1) % len(prof)]
        poly('concrete', [(-1.5, a[1], a[0]), (1.5, a[1], a[0]), (1.5, b[1], b[0]), (-1.5, b[1], b[0])], lin((.92, .9, .86)), xf, hint=(0, (a[1] + b[1]) / 2 - .35, (a[0] + b[0]) / 2))
    for e in (-1.5, 1.5): poly('concrete', [(e, y, z2) for z2, y in prof], lin((.92, .9, .86)), xf, hint=(e, 0, 0))
    box('hazard', (-1.5, .55, .095), (1.5, .7, .105), xf=xf); box('hazard', (-1.5, .55, -.105), (1.5, .7, -.095), xf=xf)
    col_box((-1.5, 0, -.32), (1.5, .85, .32), xf)
for x, z, yaw in [(-8, -26, 0), (8, 24, 0), (26, -8, 90), (-26, 8, 90)]: jersey(x, z, yaw)
POLES = {'ns': [(7, z) for z in (-110, -92, -74, -50, -35, 35, 50, 74, 92, 110)], 'ew': [(x, -7) for x in (-110, -92, -74, -50, -35, 35, 53, 74, 92, 110)]}
for line, pts in POLES.items():
    tops = []
    for x, z in pts:
        h = pole(x, z)
        along = (0, 1) if line == 'ns' else (1, 0)
        arm = (1.0 * along[1], 0, 1.0 * along[0])   # crossarm across the line
        box('wood', (-1.0, h - .6, -.06), (1.0, h - .48, .06), lin((.5, .4, .3)), X((x, 0, z), 0 if line == 'ns' else 90))
        tops.append([(x + arm[0] * o, h - .4, z + arm[2] * o) for o in (-.85, 0, .85)])
    for i in range(len(tops) - 1):
        if abs(pts[i][0 if line == 'ew' else 1]) == 35 and abs(pts[i + 1][0 if line == 'ew' else 1]) == 35: continue   # no wires over the square
        for k in range(3): tube('rubber', sag(tops[i][k], tops[i + 1][k], .5, 10), .012, 3, C['black'])
LAMPS = [(-6.5, -30), (6.5, 30), (30, -6.5), (-30, 6.5), (-17, -17), (17, 17), (17, -17), (-17, 17)]
for x, z in LAMPS:
    lamp_post(x, z, (0, 0) if abs(x) == 17 else (0 if abs(x) > 10 else x, 0 if abs(z) > 10 else z) if False else ((0, z) if abs(x) < 10 else (x, 0)) if abs(x) != 17 else (0, 0))
# the hanging lamps of the market, the depot and the canopy's lamp (lights LAMP_market, LAMP_depot, LAMP_station)
for (x, y, z, top) in ((37, 4, -41, 5.2 + 7.8 * math.tan(math.radians(22)) * 0 + 4.6), (38, 5.2, 40, 6 + 2.0)):
    rod('paint', (x, y + .3, z), (x, top, z), .012, 3, C['dark']); cyl('paint', .4, .12, .3, 12, C['dark'], X((x, y, z)), caps=(False, True)); cyl('lampbulb', .1, .1, .05, 8, C['lampglass'], X((x, y - .02, z)))

# =====================================================================================================================
# the town beyond the old ring (2026-12-12): ring streets at +-66, terraces of shops and houses along every street,
# back yards behind them with walls and gates, lanes inside the blocks, a landmark in each corner block, and the
# terraces lining the four roads near the square. The outer band is one quarter (the SE, a "template") turned four
# times: Q = the quarter turn, all its geometry goes through Q.
# =====================================================================================================================
R = 118   # the barricade ring's half-size (the barricade below uses it)
RING, RW = 66, 3.5   # ring streets: centre line and half-width (asphalt 62.5..69.5)
LAMPM = []   # LAMP_<n> marker empties at the new fixtures: (x, y, z, kind)
def lamp_mark(p, kind): LAMPM.append((round(p[0], 2), round(p[1], 2), round(p[2], 2), kind))
NPILES, NTOWN = [], []   # gathering spots and town spawns added by the town (merged into PILES / TOWN below)
TOWNCOL0 = len(COL)
SHEETS = [lin(c) for c in ((.72, .74, .76), (.6, .32, .22), (.42, .55, .66), (.5, .6, .44), (.8, .76, .6), (.7, .7, .7))]
def inside_col(x, z, y=.5, pad=0):
    hits = []
    for k, P in enumerate(COL):
        if P[0][1] > y + .4 or P[4][1] < y: continue   # boxes only; the ground and things under/over the probe are skipped
        if max(p[1] for p in P) < .3: continue
        q = P[:4]; ok = True; sgn = 0   # point in the hexa's footprint (a convex quad, bottom face)
        for i in range(4):
            a, b = q[i], q[(i + 1) % 4]; cz = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])
            ln = math.hypot(b[0] - a[0], b[2] - a[2]) or 1
            d = cz / ln; s = 1 if cz > 0 else -1
            if sgn == 0: sgn = s
            if d * sgn < -pad: ok = False; break
        if ok and P[0][1] > -.5: hits.append(k)
    return hits
def qyaw(Q, yaw=0):   # a template yaw as a world yaw
    d = Q.n((1, 0, 0)); return math.degrees(math.atan2(-d[2], d[0])) + yaw
_shop_i = [0]
def next_shop(): n = SHOPQ[_shop_i[0] % len(SHOPQ)]; _shop_i[0] += 1; return n
def street_lamp(x, z, toward):
    lamp_post(x, z, toward); lamp_mark((x, 5.1, z), 'street')

def qrect(Q, x0, z0, x1, z1):
    a, c = Q.p((x0, 0, z0)), Q.p((x1, 0, z1)); return (min(a[0], c[0]), min(a[2], c[2]), max(a[0], c[0]), max(a[2], c[2]))
def face_xf(x0, z0, x1, z1, f):   # a frame on a rect's face: local x along it (-W/2..W/2), +z out of the building, y up
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    return {'n': (X((cx, 0, z0), 180), x1 - x0), 's': (X((cx, 0, z1), 0), x1 - x0), 'w': (X((x0, 0, cz), -90), z1 - z0), 'e': (X((x1, 0, cz), 90), z1 - z0)}[f]
def qprop(Q, name, x, z, yaw=0, y=0, tint_c=WHITE, s=1.0, col=None, pitch=0):
    xf = Q @ X((x, y, z), yaw, pitch); place(name, xf, tint_c, s)
    if col: col_box((-col[0] / 2, 0, -col[2] / 2), (col[0] / 2, col[1], col[2] / 2), xf)
    return xf
def qpile(Q, x, z, kind): p = Q.p((x, 0, z)); NPILES.append((round(p[0], 2), round(p[2], 2), kind))
def qtown(Q, x, z): p = Q.p((x, 0, z)); NTOWN.append((round(p[0], 2), round(p[2], 2)))

# ---- the lived-in town (2026-12-13): vantage ladders, railings, and the spots the Shelter events use ----------------
VMARK = []   # vantage empties: (name, (x, y, z), yaw[, extras])
NOTEC, SAFEC, FIREC = [], [], []   # candidates for NOTE_ (x, y, z, yaw), SAFE_ (x, z, yaw), EVENT_FIRE_ (x, z)
HUTDOORS = []   # walk-in front doors: (door point, outward normal, along, kind, W, frame, du, window u, window w)
ALLYARDS = []   # back yards (world rects, .4 in from their walls)
LR = random.Random(1213); CAMP = ['wait']
RAILC = lin((.34, .33, .3))
def rail_run(a, b, y, h=1.05, col=True, color=None):
    """A steel railing from a to b (x, z) on a deck at height y: posts about every 1.2 m, a top and a mid rail."""
    c = color or RAILC; dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz)
    if L < .05: return
    n = max(1, round(L / 1.2))
    for k in range(n + 1):
        x, z = a[0] + dx * k / n, a[1] + dz * k / n; rod('paint', (x, y, z), (x, y + h, z), .025, 4, c)
    for hh in (h, h * .5): rod('paint', (a[0], y + hh, a[1]), (b[0], y + hh, b[1]), .022, 4, c)
    if col: col_box((0, y, -.08), (L, y + h + .05, .08), X((a[0], 0, a[1]), math.degrees(math.atan2(-dz, dx))))
def deck_rail(x0, z0, x1, z1, y, gap=None, h=1.05):
    """Railings round a deck's edge; gap = (side, centre along it, width) leaves the ladder's way in."""
    for sd, (a, b) in {'n': ((x0, z0), (x1, z0)), 's': ((x0, z1), (x1, z1)), 'w': ((x0, z0), (x0, z1)), 'e': ((x1, z0), (x1, z1))}.items():
        if gap and gap[0] == sd:
            i = 0 if sd in 'ns' else 1; c, w = gap[1], gap[2]
            m0 = list(a); m0[i] = c - w / 2; m1 = list(a); m1[i] = c + w / 2
            if sd in 'ns': m0[1] = m1[1] = a[1]
            else: m0[0] = m1[0] = a[0]
            rail_run(a, tuple(m0), y, h); rail_run(tuple(m1), b, y, h)
        else: rail_run(a, b, y, h)
def vantage(name, p, deck):   # the standing spot on a deck, facing the square; deck = the high ground (minX, minZ, maxX, maxZ)
    VMARK.append(('VANTAGE_' + name, (round(p[0], 2), round(p[1], 2), round(p[2], 2)), round(math.degrees(math.atan2(-p[0], -p[2])), 1), {'deck': [round(v, 2) for v in deck]}))
def ladder(name, x, z, n, y1, y0=2.7, cage=False, top=1.0):
    """A fixed steel ladder up a wall at (x, z) (n = the wall's outward normal) to a deck at y1. Its lower section is
    torn off (the rails end in bent stubs at y0) and lies in the dirt; the game puts it back (VANTAGE_<name>_FOOT)."""
    nx, nz = n; tx, tz = -nz, nx; c = lin((.4, .38, .34)); rc = lin((.5, .32, .22))
    def P(o, s, y): return (x + nx * o + tx * s, y, z + nz * o + tz * s)
    for s in (-.25, .25):
        rod('paint', P(.2, s, y0), P(.2, s, y1 + top), .028, 5, c)
        rod('paint', P(.2, s, y1 + top), P(-.25, s, y1 + top), .028, 5, c)   # the grab rails over the deck edge
        rod('rust', P(.2, s, y0), P(.27, s * 1.15, y0 - .32), .028, 4, rc)   # a bent, torn stub
        yb = y0 + .4
        while yb < y1:
            rod('paint', P(0, s, yb), P(.2, s, yb), .02, 4, c); yb += 2.8   # brackets to the wall
    yy = y0 + .15
    while yy < y1 - .05: rod('paint', P(.2, -.25, yy), P(.2, .25, yy), .018, 4, c); yy += .3
    if cage:
        hy = y0 + 2.2
        while hy < y1 + top:
            tube('paint', [P(.2 + .38 * math.sin(a), .38 * math.cos(a), hy) for a in [math.pi * k / 8 for k in range(9)]], .02, 4, c); hy += .9
        for a in (math.pi * .25, math.pi * .5, math.pi * .75): rod('paint', P(.2 + .38 * math.sin(a), .38 * math.cos(a), y0 + 2.2), P(.2 + .38 * math.sin(a), .38 * math.cos(a), y1 + top - .1), .015, 4, c)
    ang = LR.uniform(-.5, .5); ex, ez = nx * math.cos(ang) - tx * math.sin(ang), nz * math.cos(ang) - tz * math.sin(ang)   # the fallen section
    o = P(1.3, 1.1, .04); fx_, fz_ = -ez, ex
    for s in (-.25, .25):
        rod('rust', (o[0] + fx_ * s - ex * 1.3, .04, o[2] + fz_ * s - ez * 1.3), (o[0] + fx_ * s + ex * 1.3, .04, o[2] + fz_ * s + ez * 1.3), .028, 5, rc)
    for k in range(8):
        e = -1.15 + k * .33; rod('rust', (o[0] - fx_ * .25 + ex * e, .04, o[2] - fz_ * .25 + ez * e), (o[0] + fx_ * .25 + ex * e, .04, o[2] + fz_ * .25 + ez * e), .018, 4, rc)
    yaw = math.degrees(math.atan2(-nx, -nz))   # facing the wall
    VMARK.append(('VANTAGE_%s_FOOT' % name, (round(x + nx * 1.0, 2), 0, round(z + nz * 1.0, 2)), round(yaw, 1), {'gapTop': y0, 'ladder': [round(x, 2), round(z, 2)], 'top': y1}))

STYLES = [('brick', lin((.82, .56, .47)), C['trim']), ('brick', lin((.66, .46, .4)), C['cream']), ('brick', lin((.76, .64, .54)), C['trim']),
          ('plaster', lin((.93, .87, .74)), C['trimdark']), ('plaster', lin((.8, .85, .8)), C['trim']), ('plaster', lin((.92, .78, .66)), C['trim']),
          ('siding', lin((.64, .74, .68)), C['trim']), ('siding', lin((.84, .82, .76)), C['trimdark']), ('siding', lin((.62, .68, .78)), C['trim']),
          ('brick', lin((.58, .5, .46)), C['trim'])]
SHOPS = ['BAKERY', 'BUTCHER', 'HARDWARE', 'PHARMACY', 'DINER', 'BARBER', 'POST OFFICE', 'LAUNDRY', 'BOOKS', 'TAVERN', 'FLORIST', 'TV REPAIR',
         'GROCER', 'CAFE', 'TAILOR', 'PAWN', 'HOTEL', 'BANK', 'SHOES', 'TOYS', 'DRUGSTORE', 'RADIO', 'FEED STORE', 'DELI', 'HATS', 'GUNS', 'BAIT',
         'MOTEL', 'PHOTO', 'FABRIC', 'LIQUOR', 'DONUTS', 'PIZZA', 'NEWS', 'OPTICIAN', 'BICYCLES', 'MUSIC', 'CANDY', 'DENTIST', 'INSURANCE']
SHOPQ = list(SHOPS); random.Random(77).shuffle(SHOPQ)
SIGNC = [C['red'], C['blue'], C['green'], C['dark'], C['teal'], lin((.5, .2, .35)), C['mustard'], C['cream']]
AWNC = [lin((.7, .2, .16)), lin((.2, .4, .3)), lin((.24, .3, .5)), lin((.82, .62, .3)), lin((.4, .38, .36))]
DOORC = [lin((.45, .16, .12)), lin((.2, .28, .4)), lin((.22, .34, .25)), lin((.5, .42, .32)), lin((.3, .3, .3)), lin((.85, .82, .72))]
GLASS_DK = lin((.34, .4, .44))

WIN_CELLS = ['curtain', 'blind', 'dark', 'venetian', 'net', 'shop', 'cracked', 'paper']   # winat.jpg, 4 x 2 (fallow_gen/prep.sh)
DOOR_CELLS = ['panel', 'glass', 'plank', 'metal']   # doorat.jpg, 4 x 1
def cell_uv(i, cols, rows, pad=.012):   # a sheet cell's uvs for a quad listed bottom-left, bottom-right, top-right, top-left
    c, r = i % cols, i // cols; u0, u1 = (c + pad) / cols, (c + 1 - pad) / cols; v0, v1 = (r + pad) / rows, (r + 1 - pad) / rows
    return [(u0, v1), (u1, v1), (u1, v0), (u0, v0)]
def pane(xf, a, b, y0, y1, cell, z=.03, color=WHITE):
    poly('winat', [(a, y0, z), (b, y0, z), (b, y1, z), (a, y1, z)], color, xf, hint=(0, 0, 1), uvs=cell_uv(WIN_CELLS.index(cell), 4, 2))
def spot_rng(xf, u, y): p = xf.p((u, y, 0)); return random.Random(int(p[0] * 7.3) * 92821 + int(p[1] * 3.1) * 613 + int(p[2] * 5.7))
def win(xf, u, y, w, h, kind, trim, stone=None):
    """A sash window standing proud of the wall: casing, a picture of a room behind the glass, the meeting rail and bars,
    a sill and a head (stone ones on brick: `stone` = their colour)."""
    r = spot_rng(xf, u, y); a, b = u - w / 2, u + w / 2
    cell = r.choice(('cracked', 'paper', 'dark')) if kind == 'broken' else 'dark' if kind == 'boarded' else r.choice(('curtain', 'blind', 'dark', 'venetian', 'net', 'curtain', 'blind'))
    pane(xf, a, b, y, y + h, cell, color=tuple(r.uniform(.8, 1) for _ in range(3)) if kind != 'boarded' else (.5, .5, .5))
    c = .09   # casing width
    for lo, hi in (((a - c, y, 0), (a, y + h, .09)), ((b, y, 0), (b + c, y + h, .09)), ((a - c, y + h, 0), (b + c, y + h + c, .09))): box('paint', lo, hi, trim, xf)
    if kind != 'boarded':   # the sashes: a meeting rail, a sash frame, one glazing bar per sash
        m = y + h * .52
        box('paint', (a, m - .035, .03), (b, m + .035, .075), trim, xf)
        for lo, hi in (((a, y, .03), (a + .045, y + h, .06)), ((b - .045, y, .03), (b, y + h, .06)), ((a, y, .03), (b, y + .06, .06)), ((a, y + h - .045, .03), (b, y + h, .06))): box('paint', lo, hi, trim, xf)
        if w > .9: box('paint', (u - .02, y, .03), (u + .02, y + h, .05), trim, xf)
    if stone: box('concrete', (a - .16, y - .14, 0), (b + .16, y, .16), stone, xf); box('concrete', (a - .18, y + h + c, 0), (b + .18, y + h + c + .2, .08), stone, xf)
    else: box('paint', (a - .14, y - .1, 0), (b + .14, y, .14), trim, xf); box('paint', (a - .14, y + h + c, 0), (b + .14, y + h + c + .07, .13), trim, xf)
    if kind == 'boarded':
        for k in range(3):
            yy = y + h * (.15 + .3 * k) + r.uniform(-.06, .06); tilt = r.uniform(-.12, .12)
            box('wood', (a - .12, yy, .1), (b + .12, yy + .2, .14), lin(tuple(v * r.uniform(.8, 1.05) for v in (.85, .74, .58))), xf @ X((u, yy, 0), roll=math.degrees(tilt)) @ X((-u, -yy, 0)))
def door(xf, u, w, c, trim, step=True, cell=None):
    DOORS.append((xf.p((u, 0, 0)), xf.n((0, 0, 1)), w, 'outer'))
    r = spot_rng(xf, u, 0); cell = cell or r.choice(('panel', 'panel', 'plank', 'metal', 'glass'))
    poly('doorat', [(u - w / 2, 0, .03), (u + w / 2, 0, .03), (u + w / 2, 2.2, .03), (u - w / 2, 2.2, .03)], tuple(.35 + .65 * v ** .6 for v in c), xf, hint=(0, 0, 1), uvs=cell_uv(DOOR_CELLS.index(cell), 4, 1))
    for lo, hi in (((u - w / 2 - .1, 0, 0), (u - w / 2, 2.2, .1)), ((u + w / 2, 0, 0), (u + w / 2 + .1, 2.2, .1))): box('paint', lo, hi, trim, xf)
    box('paint', (u - w / 2 - .14, 2.2, 0), (u + w / 2 + .14, 2.36, .12), trim, xf)
    box('paint', (u - w / 2 - .2, 2.36, 0), (u + w / 2 + .2, 2.42, .16), trim, xf)
    if step: box('concrete', (u - w / 2 - .2, 0, 0), (u + w / 2 + .2, .15, .4), lin((.7, .68, .64)), xf); box('concrete', (u - w / 2 - .3, 0, 0), (u + w / 2 + .3, .07, .62), lin((.64, .62, .58)), xf)
def wall_lamp(xf, u, y, kind='porch'):
    box('paint', (u - .04, y - .04, 0), (u + .04, y + .04, .3), C['dark'], xf)
    cyl('paint', .19, .06, .15, 8, C['dark'], xf @ X((u, y - .12, .32)), caps=(False, True))
    cyl('lampbulb', .07, .07, .07, 6, C['lampglass'], xf @ X((u, y - .2, .32)), caps=(True, False))
    lamp_mark(xf.p((u, y - .2, .32)), kind)
def ceil_lamp(Q, x, z, h):
    rod('paint', Q.p((x, h, z)), Q.p((x, h - .5, z)), .015, 3, C['dark'])
    cyl('paint', .32, .1, .16, 10, C['dark'], Q @ X((x, h - .62, z)), caps=(False, True))
    cyl('lampbulb', .09, .09, .08, 6, C['lampglass'], Q @ X((x, h - .7, z)), caps=(True, False))
    lamp_mark(Q.p((x, h - .66, z)), 'interior')
def shop_sign(xf, W, name, rs, y=2.85):
    sc = rs.choice(SIGNC); tc = C['dark'] if sc in (C['mustard'], C['cream']) else C['cream']
    box('paint', (-W / 2 + .3, y, 0), (W / 2 - .3, y + .62, .12), sc, xf)
    size = min(.44, (W - 1.0) / (.56 * len(name)))
    text(name, size, xf @ X((0, y + .31, .125)), tc, depth=.02)
def awning(xf, W, rs, y=2.72):
    c = rs.choice(AWNC); a, b = -W / 2 + .35, W / 2 - .35
    poly('paint', [(a, y, 0), (b, y, 0), (b, y - .42, 1.3), (a, y - .42, 1.3)], c, xf, hint=(0, 1, .3))
    poly('paint', [(a, y - .02, 0), (b, y - .02, 0), (b, y - .44, 1.3), (a, y - .44, 1.3)], tint(c, .6), xf, hint=(0, -1, -.3))
    box('paint', (a, y - .66, 1.28), (b, y - .42, 1.32), c, xf)

def qroof(Q, x0, z0, x1, z1, h, along, pitch, mat, color, ends=(WHITE, 'brick'), oh=.35, inside=False):
    """A pitched roof through Q, ridge along `along`; the gable triangles at both ends in the wall's material."""
    if along == 'x': L0, L1, S0, S1 = x0, x1, z0, z1
    else: L0, L1, S0, S1 = z0, z1, x0, x1
    sm = (S0 + S1) / 2; half = (S1 - S0) / 2; rise = half * math.tan(math.radians(pitch)); dy = oh * math.tan(math.radians(pitch))
    def P(l, s, y): return (l, y, s) if along == 'x' else (s, y, l)
    def V(a, b): return (0, a, b) if along == 'x' else (b, a, 0)   # a direction: up a, across b
    for side in (-1, 1):
        se = sm + side * (half + oh)
        top = [P(L0 - oh, se, h - dy), P(L1 + oh, se, h - dy), P(L1 + oh, sm, h + rise), P(L0 - oh, sm, h + rise)]
        poly(mat, top, color, Q, hint=V(1, side * .7))
        poly('wood', [(p[0], p[1] - .1, p[2]) for p in top], lin((.5, .42, .34)), Q, hint=V(-1, -side * .7))
        f = [P(L0 - oh, se, h - dy - .2), P(L1 + oh, se, h - dy - .2), P(L1 + oh, se, h - dy), P(L0 - oh, se, h - dy)]
        poly('paint', f, C['trim'], Q, hint=V(0, side))
    rod('tin', Q.p(P(L0 - oh, sm, h + rise + .03)), Q.p(P(L1 + oh, sm, h + rise + .03)), .08, 4, lin((.45, .44, .42)))
    for l, sg in ((L0, -1), (L1, 1)):
        tri = [P(l, S0, h), P(l, S1, h), P(l, sm, h + rise)]
        GRIME[0] = True
        poly(ends[1], tri, ends[0], Q, hint=(sg, 0, 0) if along == 'x' else (0, 0, sg))
        if inside: poly('plaster', [(p[0] - sg * .2, p[1], p[2]) if along == 'x' else (p[0], p[1], p[2] - sg * .2) for p in tri], WHITE, Q, hint=(-sg, 0, 0) if along == 'x' else (0, 0, -sg))
        GRIME[0] = False
    return rise

SIDES = []   # every shell, for dress_sides() once the whole town stands
def shell(Q, x0, z0, x1, z1, f, h, st, kind, rs, roof='flat', name=None):
    """A closed building: one box (collision too) with a dressed street face: plinth, door, shop window or windows,
    a storey band and upper windows, a parapet or a pitched roof."""
    mat, wc, tc = st; stone = lin((.8, .77, .72)) if mat == 'brick' else None   # brick fronts get stone sills and heads
    ROOMS.append(qrect(Q, x0 - .3, z0 - .3, x1 + .3, z1 + .3)); SIDES.append((Q, x0, z0, x1, z1, f, h, st, roof, len(SIDES)))
    GRIME[0] = True; box(mat, (x0, 0, z0), (x1, h, z1), wc, Q, bottom=False, top=(roof == 'flat')); GRIME[0] = False
    col_box((x0, 0, z0), (x1, h, z1), Q)
    fx, W = face_xf(x0, z0, x1, z1, f); xf = Q @ fx
    box('concrete', (-W / 2, 0, 0), (W / 2, .4, .05), lin((.6, .58, .55)), xf, bottom=False)
    n = max(1, int((W - .4) / 2.5)); slots = [-W / 2 + W * (i + .5) / n for i in range(n)]
    up = max(0, int((h - 3.6 + .01) // 3.0))
    bad = rs.random()   # how far gone the building is: more boarded and broken windows
    def wk(): r = rs.random(); return 'boarded' if r < bad * .45 else 'broken' if r < bad * .7 else 'glass'
    if kind == 'shop':
        ds = rs.choice((-1, 1)); du = ds * (W / 2 - .95)
        door(xf, du, 1.3, rs.choice(DOORC), tc, cell='glass')
        g0, g1 = (-W / 2 + .45, du - .8) if ds > 0 else (du + .8, W / 2 - .45)
        if g1 - g0 > .8:
            k = wk() if bad > .5 else 'glass'
            if k == 'boarded':
                q = [(g0, .55, .02), (g1, .55, .02), (g1, 2.3, .02), (g0, 2.3, .02)]
                poly('wood', q, lin((.86, .76, .6)), xf, hint=(0, 0, 1))
                if rs.random() < .5: text(rs.choice(('CLOSED', 'KEEP OUT', 'NO FOOD', 'HELP', 'LOOTERS SHOT')), .26, xf @ X(((g0 + g1) / 2, 1.5, .035)), lin((.55, .1, .08)), .01)
            else:   # panes of a shop front, a transom strip above, mullions between
                n_p = max(1, round((g1 - g0) / 1.4)); pw = (g1 - g0) / n_p
                for i in range(n_p):
                    a = g0 + i * pw; cell = 'shop' if k == 'glass' or rs.random() < .4 else rs.choice(('cracked', 'paper', 'dark'))
                    pane(xf, a, a + pw, .55, 1.95, cell, color=tuple(rs.uniform(.85, 1) for _ in range(3)))
                    pane(xf, a, a + pw, 2.0, 2.3, 'dark', color=(.6, .6, .6))
                    if i: box('paint', (a - .045, .55, 0), (a + .045, 2.3, .1), tc, xf)
                box('paint', (g0, 1.95, 0), (g1, 2.0, .1), tc, xf)
            box('paint', (g0 - .1, 0, 0), (g1 + .1, .42, .1), tc, xf)   # stall riser
            box('paint', (g0 - .1, .42, 0), (g1 + .1, .55, .16), tc, xf); box('paint', (g0 - .1, 2.3, 0), (g1 + .1, 2.42, .12), tc, xf)
            for e in (g0 - .1, g1): box('paint', (e, .55, 0), (e + .1, 2.3, .1), tc, xf)
        shop_sign(xf, W, name or next_shop(), rs)
        if rs.random() < .55: awning(xf, W, rs)
    elif kind == 'garage':
        box('tin', (-W / 2 + .5, 0, 0), (W / 2 - .5, 2.8, .04), lin((.75, .74, .7)), xf, bottom=False)
        box('paint', (-W / 2 + .4, 2.8, 0), (W / 2 - .4, 3.0, .1), tc, xf)
    else:
        di = -1 if kind == 'hall' else rs.randrange(n) if n > 1 else 0
        for i, u in enumerate(slots):
            if i == di: door(xf, u if n > 1 else -W / 2 + 1.0, 1.1, rs.choice(DOORC), tc)
            if i != di or (n == 1 and kind != 'hall'): win(xf, u if n > 1 else W / 2 - 1.2, 1.0, 1.2, 1.4, wk(), tc, stone)
        if di >= 0 and rs.random() < .3: wall_lamp(xf, (slots[di] if n > 1 else -W / 2 + 1.0) + .95, 2.45, 'porch')
    for s in range(up):
        y = 3.6 + s * 3.0 + .75
        for u in slots: win(xf, u, y, min(1.25, W / n - .9), 1.45, wk(), tc, stone)
    if up: box('paint', (-W / 2 - .02, 3.42, 0), (W / 2 + .02, 3.56, .1), tc, xf)
    if roof == 'flat':
        box('paint', (-W / 2 - .05, h - .22, 0), (W / 2 + .05, h + .06, .14), tc, xf)   # cornice
        box(mat, (-W / 2, h, -.2), (W / 2, h + .5, 0), wc, xf)   # parapet
        box('concrete', (-W / 2 - .04, h + .5, -.24), (W / 2 + .04, h + .58, .04), lin((.7, .68, .64)), xf)
    else:
        along = 'x' if f in 'ns' else 'z'
        rise = qroof(Q, x0, z0, x1, z1, h, along, rs.uniform(26, 36), roof, rs.choice((lin((.55, .45, .42)), lin((.42, .44, .48)), lin((.6, .5, .4)), WHITE)), ends=(wc, mat))
        if rs.random() < .5:   # a chimney on the ridge
            cx = x0 + .9 if along == 'x' else (x0 + x1) / 2; cz = (z0 + z1) / 2 if along == 'x' else z0 + .9
            box('brick', (cx - .35, h, cz - .3), (cx + .35, h + rise + 1.0, cz + .3), lin((.7, .5, .44)), Q)

def hut(Q, x0, z0, x1, z1, h, gaps, st, rs, roof='flat', t=.25, floor_mat='wood', pitch=30, roofmat='tin', inn=WHITE):
    """An enterable building through Q: walls in two skins with openings, a floor, a roof. gaps: {face: [(u, width,
    kind[, top])]} with u along the face's frame (face_xf); kinds door / open (no glass) / window / shop (glazed, solid)."""
    mat, wc, tc = st
    ROOMS.append(qrect(Q, x0 - .4, z0 - .4, x1 + .4, z1 + .4)); GRIME[0] = True
    poly(floor_mat, [(x0, .03, z0), (x1, .03, z0), (x1, .03, z1), (x0, .03, z1)], WHITE, Q, hint=(0, 1, 0))
    for f in 'nswe':
        fx, W = face_xf(x0, z0, x1, z1, f); xf = Q @ fx
        a, b = (-W / 2, W / 2) if f in 'ns' else (-W / 2 + t, W / 2 - t)
        def piece(u0, u1, y0, y1):
            if u1 - u0 < .02 or y1 - y0 < .02: return
            box(mat, (u0, y0, -t / 2), (u1, y1, 0), wc, xf); box('plaster', (u0, y0, -t), (u1, y1, -t / 2), inn, xf)
            col_box((u0, y0, -t), (u1, y1, 0), xf)
        cur = a
        for g in sorted(gaps.get(f, ())):
            u, w, kind = g[0], g[1], g[2]
            sill = {'window': .9, 'shop': .5}.get(kind, 0); top = g[3] if len(g) > 3 else (2.2 if kind in ('door', 'open') else 2.1 if kind == 'window' else 2.4)
            piece(cur, u - w / 2, 0, h); piece(u - w / 2, u + w / 2, top, h); cur = u + w / 2
            if kind in ('door', 'open'): DOORS.append((xf.p((u, 0, -t / 2)), xf.n((0, 0, 1)), w, 'enter'))
            if sill: piece(u - w / 2, u + w / 2, 0, sill)
            if kind in ('window', 'shop'):
                for hn in (1, -1): poly('glass', [(u - w / 2, sill, -t / 2), (u + w / 2, sill, -t / 2), (u + w / 2, top, -t / 2), (u - w / 2, top, -t / 2)], GLASS_DK, xf, hint=(0, 0, hn))
                col_box((u - w / 2, sill, -t), (u + w / 2, top, 0), xf)
            box('paint', (u - w / 2 - .08, top, 0), (u + w / 2 + .08, top + .12, .06), tc, xf)
        piece(cur, b, 0, h)
    GRIME[0] = False
    if roof == 'flat':
        box('concrete', (x0 - .05, h, z0 - .05), (x1 + .05, h + .22, z1 + .05), lin((.72, .7, .66)), Q)
        for f in 'nswe':
            fx, W = face_xf(x0, z0, x1, z1, f); xf = Q @ fx
            box(mat, (-W / 2, h + .22, -.2), (W / 2, h + .62, 0), wc, xf); box('paint', (-W / 2 - .05, h - .2, 0), (W / 2 + .05, h + .05, .12), tc, xf)
        return 0
    along = 'x' if (x1 - x0) >= (z1 - z0) else 'z'
    return qroof(Q, x0, z0, x1, z1, h, along, pitch, roofmat, WHITE, ends=(wc, mat), inside=True)

def furnish(xf, W, D, du, kind, rs):
    """Kit furniture in an enterable unit, in its front face's frame (u across, v = depth in). Both doors are at u = du,
    so a corridor |u - du| < 1 stays clear. Returns the spot for a gathering pile (world x, z)."""
    s = 1 if du > 0 else -1; fy = 0 if s > 0 else 180   # fy: kit fronts (+x) face away from the far side wall
    def ip(name, u, v, yaw=0, col=None, tint_c=WHITE, y=0):
        f = xf @ X((u, y, -v), yaw); place(name, f, tint_c)
        if col: col_box((-col[0] / 2, 0, -col[2] / 2), (col[0] / 2, col[1], col[2] / 2), f)
        return f
    def fu(k): return -s * (W / 2 - k)   # k metres in from the far side wall's outer face
    def notew(q): d = xf.n((0, 0, 1)); NOTEC.append((round(q[0], 2), round(q[1], 2), round(q[2], 2), round(math.degrees(math.atan2(d[0], d[2])), 1), kind))
    def note(u, y, v): notew(xf.p((u, y, -v)))
    out_d = xf.n((-s, 0, 0)); q = xf.p((fu(.6), 0, -.65))
    if kind != 'camp': SAFEC.append((round(q[0], 2), round(q[2], 2), round(math.degrees(math.atan2(out_d[0], out_d[2])), 1)))
    if kind in ('house', 'kitchen', 'bedroom'): FIREC.append([tuple(round(c, 2) for c in xf.p((u, 0, -D / 2))[::2]) for u in (0, du * .5, du)])
    if kind == 'shop':
        ip('counter', -s * (W / 2 - .5), 2.6, fy, (.64, .9, 1.84), lin((.85, .82, .7)))
        ip('gondola' if rs.random() < .3 else 'shelf', -s * (W / 2 - 2.6), D * .55, 0, (.9, 1.6, 2))
        ip('shelf', -s * (W / 2 - .4), D - 1.6, fy, (.42, 1.85, 1.02))
        for i, (dv, dy) in enumerate(((0, 0), (.55, 0), (.25, .42))): ip('carton', -s * (W / 2 - 1.5) + dv, D - .5, rs.uniform(-10, 10), y=dy)   # a stack of stock by the back wall
        col_box((-.4, 0, -.4), (.4, .8, .4), xf @ X((-s * (W / 2 - 1.5) + .27, 0, -(D - .5))))
        ip('carton', -s * (W / 2 - 1.4), D * .3, rs.uniform(0, 90)); ip('carton', -s * (W / 2 - 1.6), D * .3 + .7, rs.uniform(0, 90))
    elif kind == 'office':
        f = ip('desk', -s * (W / 2 - .9), 3, fy, (.76, .8, 1.5), lin((.75, .78, .7))); notew(f.p((-.2, .76, -.1)))
        ip('ochair', -s * (W / 2 - 1.8), 3, fy + 180 + rs.uniform(-30, 30))
        ip('filing', -s * (W / 2 - .4), D - 1.2, fy, (.62, 1.32, .47), lin((.7, .72, .66))); ip('filing_open', -s * (W / 2 - .4), D - 1.9, fy, (.62, 1.32, .47))
        ip('bookcase', -s * (W / 2 - .2), 6, fy, (.32, 1.8, .9))
    elif kind == 'kitchen':   # counters, a stove and a fridge along the far wall, a table with two chairs
        for v in (2.0, 3.86): ip('counter', fu(.57), v, fy, (.64, 1.0, 1.84), lin((.85, .82, .7)))
        ip('cans', fu(.6), 2.3, fy + 90, y=.9); ip('stove', fu(.55), 5.2, fy, (.6, 1.08, .62)); ip('fridge', fu(.6), 6.05, fy, (.7, 1.65, .66), rs.choice((WHITE, lin((.8, .85, .7)))))
        ip('table', fu(2.4), D * .62, 90, (1.4, .76, .86)); ip('chair', fu(2.4), D * .62 + 1.0, -90); ip('chair', fu(2.4), D * .62 - 1.0, 90)
        note(fu(2.4) + .15, .76, D * .62 + .3)
    elif kind == 'bedroom':   # a double bed by the front, a nightstand, a child's cot, a wardrobe, a packed bag
        f = ip('bed', fu(1.3), 2.1, fy, None, rs.choice((lin((.55, .62, .75)), lin((.75, .55, .5)), lin((.6, .7, .55))))); col_box((-1.06, 0, -.5), (1.0, .62, .5), f)
        ip('teatable', fu(.45), 2.95, fy, (.45, .75, .6)); ip('cot', fu(1.2), 5.0, fy, (1.9, .53, .7), lin((.5, .5, .55)))
        ip('rug', fu(2.6), 3.8, 90, None, rs.choice((lin((.55, .3, .25)), lin((.3, .38, .5)))), y=.03)
        ip('bookcase', fu(.2), 6.8, fy, (.32, 1.8, .9)); ip('wardrobe', fu(.6), D - 1.0, fy, (.66, 2.02, 1.04), lin((.7, .6, .5)))
        ip('bag0', fu(2.6), 1.1, rs.uniform(0, 360))
    elif kind == 'workshop':   # two workbenches under pegboards, a rack, drums, tyres and a bike
        for v in (2.4, 4.6): f = ip('bench', fu(.6), v, fy); col_box((-.34, 0, -.9), (.51, .95, .9), f)
        ip('rack', fu(.35), 6.4, fy, (.4, 1.3, .72)); q = xf.p((fu(.55), 0, -(D - .7))); barrel(q[0], q[2], color=rs.choice((C['red'], C['blue'], None)), mat='paint')
        ip('jerrycan', fu(1.3), D - .6, rs.uniform(0, 40))
        for k in range(3): tyre(xf @ X((fu(2.0), .24 * k, -(D - 1.0)), rs.uniform(0, 90)))
        ip('bike', fu(1.7), 7.6, 90 + rs.uniform(-6, 6))
    elif kind == 'camp':   # survivors' camp: mattresses along the far wall, a ringed fire pit, rations and water
        for k, (v0, v1) in enumerate(((1.35, 3.2), (3.4, 5.25), (5.45, 7.3))):
            a, b = sorted((fu(.3), fu(1.3)))
            box('flat', (a, .03, -v1), (b, .21, -v0), lin((.78, .74, .64)), xf); box('flat', (a + .05, .21, -v1 + .05), (b - .05, .25, -(v0 + .55)), rs.choice((lin((.45, .25, .2)), lin((.3, .35, .48)), lin((.4, .45, .3)))), xf)
            pu = fu(.55); box('flat', (pu - .22, .21, -(v1 - .12)), (pu + .22, .32, -(v1 - .5)), lin((.85, .85, .8)), xf)
            if k != 1: ip('bag0', fu(1.75), v0 + .6, rs.uniform(0, 360))
        fu_, fv = fu(2.4), D - 2.4; c = xf.p((fu_, 0, -fv))
        cyl('flat', .4, .4, .02, 12, lin((.08, .07, .06)), X((c[0], .03, c[2])), caps=(False, True))
        for k in range(10):
            a = 2 * math.pi * k / 10; cbox('concrete', c[0] + math.cos(a) * .5, c[2] + math.sin(a) * .5, .2, .16, .16, lin((.55, .53, .5)), yaw=-math.degrees(a) + rs.uniform(-15, 15))
        for k in range(4):
            a = rs.uniform(0, 6.28); rod('wood', (c[0] + math.cos(a) * .32, .06, c[2] + math.sin(a) * .32), (c[0] - math.cos(a) * .25, .16, c[2] - math.sin(a) * .25), .045, 5, lin((.12, .1, .08)))
        for sx in (-1, 1): rod('paint', (c[0] + sx * .45, 0, c[2]), (c[0] + sx * .45, .62, c[2]), .015, 3, C['dark'])
        rod('paint', (c[0] - .45, .62, c[2]), (c[0] + .45, .62, c[2]), .015, 3, C['dark']); cyl('paint', .14, .13, .2, 10, C['dark'], X((c[0], .42, c[2])), caps=(True, False))
        col_box((-.6, 0, -.6), (.6, .55, .6), X(c))
        crate(*xf.p((fu(.6), 0, -(D - .65)))[::2], yaw=rs.uniform(-8, 8)); crate(*xf.p((fu(.6), 0, -(D - 1.75)))[::2], yaw=rs.uniform(-8, 8))
        for k in range(3): ip('cans', fu(.6), D - .65, fy + rs.uniform(-20, 20) + 90 * (k & 1), y=1.0 + .14 * k)
        note(fu(.75), 1.0, D - 1.85)
        for k in range(4): q = xf.p((fu(1.4) + s * .3 * (k & 1), 0, -(D - .45 - .3 * (k >> 1)))); cyl('paint', .13, .13, .38, 10, lin((.3, .5, .75)), X((q[0], 0, q[2])), caps=(False, True)); cyl('paint', .04, .04, .06, 6, WHITE, X((q[0], .38, q[2])), caps=(False, True))
    else:
        ip('rug', -s * 1.0, D / 2, 0, None, rs.choice((lin((.55, .3, .25)), lin((.3, .38, .5)))), y=.03)
        ip('sofa', -s * (W / 2 - .5), D * .45, fy, (.85, .9, 2), rs.choice((lin((.45, .5, .38)), lin((.6, .35, .3)))))
        ip('tv', -s * (W / 2 - 3.0), D * .45, fy + 180, (.6, 1, .9))
        ip('table', -s * (W / 2 - 1.5), D - 1.2, 0, (1.4, .76, .85)); ip('chair', -s * (W / 2 - 1.5), D - 2.0, 90)
        ip('bookcase', -s * (W / 2 - .2), D * .8, fy, (.32, 1.8, .9)); note(-s * (W / 2 - 1.5) + .25, .76, D - 1.15)
    p = xf.p((0 if kind in ('shop', 'office') else -s * .3 if kind == 'house' else s * .5, 0, -(D - 2.6))); return (p[0], p[2])

def yard_wall(Q, x0, z0, x1, z1, gaps=(), kind='brick', h=1.9, rs=None):
    """A straight yard wall (axis aligned in the template), gaps = [(centre, width)] along it."""
    along = 'x' if abs(x1 - x0) >= abs(z1 - z0) else 'z'
    a, b = (min(x0, x1), max(x0, x1)) if along == 'x' else (min(z0, z1), max(z0, z1)); w = z0 if along == 'x' else x0
    segs, cur = [], a
    for c, gw in sorted(gaps): segs.append((cur, c - gw / 2)); cur = c + gw / 2
    segs.append((cur, b))
    for s0, s1 in segs:
        if s1 - s0 < .1: continue
        lo, hi = ((s0, 0, w - .12), (s1, h, w + .12)) if along == 'x' else ((w - .12, 0, s0), (w + .12, h, s1))
        if kind == 'chain':
            q = [(s0, 0, w), (s1, 0, w), (s1, h, w), (s0, h, w)] if along == 'x' else [(w, 0, s0), (w, 0, s1), (w, h, s1), (w, h, s0)]
            poly('chain', q, WHITE, Q, hint=(0, 0, 1) if along == 'x' else (1, 0, 0))
            n = max(1, round((s1 - s0) / 2.6))
            for k in range(n + 1):
                u = s0 + (s1 - s0) * k / n; p = (u, 0, w) if along == 'x' else (w, 0, u)
                cyl('paint', .04, .04, h + .05, 5, C['steel'], Q @ X(p), caps=(False, True))
            rod('paint', Q.p((s0, h, w) if along == 'x' else (w, h, s0)), Q.p((s1, h, w) if along == 'x' else (w, h, s1)), .025, 4, C['steel'])
            col_box(lo, hi, Q)
        elif kind == 'fence':   # a board fence
            box('wood', lo, hi, lin((.72, .6, .46)), Q, col=False); col_box(lo, hi, Q)
            box('wood', (lo[0] - .02, .2, lo[2] - .02) if along == 'z' else (lo[0], .2, lo[2] - .03), (hi[0] + .02, .32, hi[2] + .02) if along == 'z' else (hi[0], .32, hi[2] + .03), lin((.6, .5, .38)), Q)
        else:
            GRIME[0] = True; box('brick' if kind == 'brick' else 'concrete', lo, hi, lin((.8, .58, .5)) if kind == 'brick' else lin((.8, .78, .74)), Q); GRIME[0] = False
            col_box(lo, hi, Q)
            clo, chi = ((s0 - .02, h, w - .16), (s1 + .02, h + .08, w + .16)) if along == 'x' else ((w - .16, h, s0 - .02), (w + .16, h + .08, s1 + .02))
            box('concrete', clo, chi, lin((.72, .7, .66)), Q)

def yard_stuff(Q, x0, z0, x1, z1, rs):
    """One thing in a back yard (or nothing): a shed, bins, a washing line, a heap under a tarp, a tree."""
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2; r = rs.random()
    if r < .2 and (x1 - x0) > 3.2 and (z1 - z0) > 3.2:
        box('tin', (x1 - 2.4, 0, z1 - 2.0), (x1 - .4, 2.1, z1 - .4), rs.choice(SHEETS), Q, col=True)
        box('tin', (x1 - 2.55, 2.1, z1 - 2.15), (x1 - .25, 2.2, z1 - .25), lin((.6, .6, .6)), Q)
    elif r < .38:
        for k in range(rs.randint(1, 2)): barrel(*Q.p((x0 + .7 + k * .75, 0, z0 + .7))[::2], color=rs.choice([WHITE, C['blue'], C['green']]), mat=rs.choice(['rust', 'paint']))
    elif r < .52:
        a, b = Q.p((x0 + .5, 2.0, cz)), Q.p((x1 - .5, 2.0, cz))
        rod('wood', Q.p((x0 + .5, 0, cz)), a, .04, 4, lin((.5, .4, .3))); rod('wood', Q.p((x1 - .5, 0, cz)), b, .04, 4, lin((.5, .4, .3)))
        tube('rubber', sag(a, b, .25, 6), .008, 3, lin((.8, .8, .8)))
    elif r < .64:
        qprop(Q, rs.choice(('tarp0', 'tarp1', 'tarp2')), cx, cz, rs.uniform(0, 180), tint_c=rs.choice([lin((.25, .4, .62)), lin((.36, .46, .3)), lin((.62, .48, .3))]), col=(2.4, .7, 1.7))
    elif r < .74 and (x1 - x0) > 3 and (z1 - z0) > 3:
        p = Q.p((cx, 0, cz)); tree(p[0], p[2], rs.uniform(5, 7), seed=int(rs.random() * 1e6))
    elif r < .84: qprop(Q, rs.choice(('mower', 'bike', 'gardentools')), cx, cz, rs.uniform(0, 360))
    return r

def strip_units(u0, u1, alleys, rs, wmin=6.2, wmax=9.0):
    """Split [u0, u1] into building plots of 6-9 m, leaving 3.5 m alleys at the given centres."""
    out, cur = [], u0
    for a in sorted(alleys) + [None]:
        end = (a - 1.75) if a is not None else u1
        L = end - cur
        if L > 1:
            n = max(1, round(L / ((wmin + wmax) / 2)))
            cuts = [cur + L * k / n + (rs.uniform(-.8, .8) if 0 < k < n else 0) for k in range(n + 1)]
            out += [(cuts[k], cuts[k + 1]) for k in range(n)]
        if a is not None: cur = a + 1.75
    return out

def RECT(f, F, ua, ub, va, vb):   # a rect from (along the face, depth in from the face)
    s = 1 if f in 'nw' else -1
    if f in 'ns': return (ua, min(F + s * va, F + s * vb), ub, max(F + s * va, F + s * vb))
    return (min(F + s * va, F + s * vb), ua, max(F + s * va, F + s * vb), ub)

def terrace(Q, f, F, u0, u1, d, alleys, rs, enter=0, shop_p=.55, tall=.2, pave=None, yard=0, yrange=None, vacant=.1, roof_p=.4, store=None, inner=None, prange=None):
    """A row of buildings along a street face. Returns the plots (ua, ub, kind)."""
    plots = strip_units(u0, u1, alleys, rs)
    ya, yb = yrange or (u0, u1)
    cand = [i for i in range(len(plots)) if not yard or (plots[i][0] >= ya - .1 and plots[i][1] <= yb + .1)]   # the back door must open onto this terrace's own yard, not a corner neighbour
    ent = set(sorted(cand, key=lambda i: -(plots[i][1] - plots[i][0]))[:enter]) if enter else set()
    out = []
    for i, (ua, ub) in enumerate(plots):
        x0, z0, x1, z1 = RECT(f, F, ua, ub, 0, d)
        st = rs.choice(STYLES)
        if i in ent:
            kind = 'shop' if rs.random() < shop_p else rs.choice(('house', 'office'))
            if kind == 'house': kind = LR.choice(('house', 'kitchen', 'bedroom', 'house', 'workshop'))
            if CAMP[0] == 'next' and kind != 'shop': kind = 'camp'; CAMP[0] = 'done'
            fxf, W = face_xf(x0, z0, x1, z1, f); back = {'n': 's', 's': 'n', 'w': 'e', 'e': 'w'}[f]
            ds = rs.choice((-1, 1)); du = ds * (W / 2 - 1.3)
            gaps = {f: [(du, 1.4, 'door'), (-ds * (W / 4 - .2), max(1.2, W / 2 - 1.2), 'shop' if kind == 'shop' else 'window')], back: [(-du, 1.4, 'door')]}
            hh = 3.8 if kind != 'office' else 3.6
            hut(Q, x0 + (.0), z0, x1, z1, hh, gaps, st, rs, floor_mat='tiles' if kind in ('shop', 'kitchen') else 'wood')
            ceil_lamp(Q, (x0 + x1) / 2, (z0 + z1) / 2, hh)
            xf = Q @ fxf
            if kind == 'shop': shop_sign(xf, W, next_shop(), rs, y=hh + .15)
            wall_lamp(xf, du - ds * 1.05, 2.5, 'porch')
            pp = furnish(xf, W, d, du, kind, rs)
            if inner is not None: inner.append(pp)
            wu, ww = -ds * (W / 4 - .2), max(1.2, W / 2 - 1.2)
            HUTDOORS.append((xf.p((du, 0, 0)), xf.n((0, 0, 1)), xf.n((1, 0, 0)), kind, W, xf, du, wu, ww))
            if kind == 'camp' or (kind != 'shop' and LR.random() < .3):   # the window boarded up from inside
                for k in range(4):
                    yy = .95 + k * .3 + LR.uniform(-.04, .04); tl = LR.uniform(-6, 6)
                    box('wood', (-ww / 2 - .15, -.09, -.31), (ww / 2 + .15, .09, -.26), lin(tuple(v * LR.uniform(.75, 1.0) for v in (.8, .68, .5))), xf @ X((wu, yy, 0), roll=tl))
            out.append((ua, ub, 'enter'))
        elif rs.random() < vacant:   # an empty lot: rubble, weeds, a broken front wall
            GRIME[0] = True
            fxf, W = face_xf(x0, z0, x1, z1, f); xf = Q @ fxf
            box('brick', (-W / 2, 0, -.3), (-W / 2 + 1.2, .9, -.05), lin((.75, .55, .48)), xf, col=True); box('brick', (W / 2 - .9, 0, -.3), (W / 2, 1.3, -.05), lin((.75, .55, .48)), xf, col=True)
            GRIME[0] = False
            p = Q.p(((x0 + x1) / 2, 0, (z0 + z1) / 2)); qprop(Q, rs.choice(('rubble0', 'rubble1')), (x0 + x1) / 2, (z0 + z1) / 2, rs.uniform(0, 360), col=(2.0, .55, 1.6))
            patch('dirt', *qrect(Q, x0 + .4, z0 + .4, x1 - .4, z1 - .4)[:2], *qrect(Q, x0 + .4, z0 + .4, x1 - .4, z1 - .4)[2:], .0, seed=int(abs(p[0] * 7 + p[2])), color=lin((.85, .8, .72)))
            out.append((ua, ub, 'vacant'))
        else:
            r = rs.random(); h = rs.uniform(3.9, 4.3) if r < .3 else rs.uniform(9.6, 10.2) if r > 1 - tall else rs.uniform(6.6, 7.4)
            kind = 'shop' if rs.random() < shop_p else 'house'
            roof = rs.choice(('shingle', 'tin', 'shingle')) if (rs.random() < roof_p and h < 8) else 'flat'
            shell(Q, x0, z0, x1, z1, f, h, st, kind, rs, roof)
            out.append((ua, ub, kind))
    if pave:   # the pavement in front, to the kerb
        p0, p1 = prange or (u0, u1); L = (p1 - p0); n = max(1, int(L / 10))
        for k in range(n):
            ua, ub = p0 + L * k / n, p0 + L * (k + 1) / n; r0 = RECT(f, F, ua, ub, -pave, 0)
            poly('paving', [(r0[0], .025, r0[1]), (r0[2], .025, r0[1]), (r0[2], .025, r0[3]), (r0[0], .025, r0[3])], lin((.86, .85, .82)), Q, hint=(0, 1, 0))
    if yard:   # back yards: walls between plots, a rear wall with a gate
        ya, yb = yrange or (u0, u1); yk = rs.choice(('brick', 'brick', 'chain', 'fence', 'concrete')); done = set()
        for i, (ua, ub, kind) in enumerate(out):
            ua2, ub2 = max(ua, ya), min(ub, yb)
            if ub2 - ua2 < 2.2: continue
            if kind == 'vacant': continue
            x0, z0, x1, z1 = RECT(f, F, ua2, ub2, d, d + yard)
            if rs.random() < .35: yk = rs.choice(('brick', 'brick', 'chain', 'fence', 'concrete'))
            for u in (ua2, ub2):   # side walls (one between two yards)
                if round(u, 2) in done: continue
                done.add(round(u, 2))
                p0, p1 = RECT(f, F, u, u, d, d + yard)[0:2], RECT(f, F, u, u, d, d + yard)[2:4]
                yard_wall(Q, p0[0], p0[1], p1[0], p1[1], kind=yk)
            g = rs.uniform(ua2 + 1.2, ub2 - 1.2)
            q0, q1 = RECT(f, F, ua2, ub2, d + yard, d + yard)[0:2], RECT(f, F, ua2, ub2, d + yard, d + yard)[2:4]
            yard_wall(Q, q0[0], q0[1], q1[0], q1[1], gaps=[(g, 1.8)], kind=yk)
            ALLYARDS.append(qrect(Q, x0 + .4, z0 + .4, x1 - .4, z1 - .4) + (yard_stuff(Q, x0 + .4, z0 + .4, x1 - .4, z1 - .4, rs),))
            if store is not None: store.append((x0, z0, x1, z1))
    return out

def block(Q, x0, z0, x1, z1, fronts, rs, d=11, yd=5, enter=1, inner=None):
    """A town block: terraces on its street faces (the first takes the corners), back yards, a lane in the middle.
    fronts: [(face, alleys, pavement)]. Returns the lane rect and the yards."""
    first = fronts[0][0]; perp = [g for g, _, _ in fronts[1:]]
    def edge(f): return (x0, x1) if f in 'ns' else (z0, z1)
    def F(f): return {'n': z0, 's': z1, 'w': x0, 'e': x1}[f]
    near = {'n': 'z0', 's': 'z1', 'w': 'x0', 'e': 'x1'}
    yards = []
    for i, (f, alleys, pave) in enumerate(fronts):
        u0, u1 = edge(f); ya, yb = u0, u1
        if i == 0:
            for g in perp:
                if near[g] in ('x0', 'z0'): ya = u0 + d + yd
                else: yb = u1 - d - yd
        else:
            if near[first] in ('x0', 'z0'): u0 += d
            else: u1 -= d
            ya, yb = u0, u1
            if near[first] in ('x0', 'z0'): ya += yd   # the yards start where the lane does (not beside the first front's yards)
            else: yb -= yd
        terrace(Q, f, F(f), u0, u1, d, alleys, rs, enter=enter + 1 if i < 2 else 0, pave=pave, yard=yd, yrange=(ya, yb), store=yards, tall=.25 if pave and pave > 3 else .1, inner=inner, prange=edge(f))
    lx0, lz0, lx1, lz1 = x0, z0, x1, z1
    for f, _, _ in fronts:
        if f == 'n': lz0 += d + yd
        if f == 's': lz1 -= d + yd
        if f == 'w': lx0 += d + yd
        if f == 'e': lx1 -= d + yd
    a, b = qrect(Q, lx0 + .3, lz0 + .3, lx1 - .3, lz1 - .3)[0:2], qrect(Q, lx0 + .3, lz0 + .3, lx1 - .3, lz1 - .3)[2:4]
    patch('gravel', a[0], a[1], b[0], b[1], -.02, step=5, seed=int(abs(a[0] * 3 + a[1])), color=lin((.85, .82, .76)))
    return (lx0, lz0, lx1, lz1), yards

def lane_junk(Q, x, z, rs, yaw=0):
    """A junk heap in a lane: drums, tyres, a pallet or two, cartons."""
    xf = Q @ X((x, 0, z), yaw)
    for i in range(rs.randint(1, 2)): barrel(*xf.p((rs.uniform(-1, 1), 0, rs.uniform(-.5, .5)))[::2], col=False, color=rs.choice([WHITE, C['blue'], C['red']]), mat=rs.choice(['rust', 'paint']))
    for i in range(rs.randint(0, 1)): tyre(xf @ X((rs.uniform(-.6, .6), .24 * i, rs.uniform(.6, 1))))
    pallet(xf @ X((-.2, 0, -1.1), rs.uniform(-20, 20)))
    col_box((-1.4, 0, -1.6), (1.4, 1.2, 1.4), xf)

def container(Q, x, z, yaw, color, y=0):
    xf = Q @ X((x, y, z), yaw)
    box('paint', (-3.05, 0, -1.22), (3.05, 2.6, 1.22), color, xf, col=True)
    for k in range(9): box('paint', (-2.8 + k * .7, .12, 1.22), (-2.66 + k * .7, 2.48, 1.27), tint(color, .85), xf)
    box('rust', (3.05, .05, -1.15), (3.1, 2.55, 1.15), WHITE, xf)

# ---- the streets: ring streets (asphalt, kerbs, dashes), the main roads out to the barricade -------------------------
for k in range(4):
    Q = X((0, 0, 0), -90 * k)
    # this quarter's half of the ring street running along z = 66 (x from 0 to the wall) and the street along x = 66 from z = 0 out
    for a0, a1 in [(5, 62.5), (69.5, R + .5)]:
        for s0 in range(int(a0), int(a1), 10):
            s1 = min(a1, s0 + 10)
            poly('asphalt', [(s0, 0, RING - RW), (s1, 0, RING - RW), (s1, 0, RING + RW), (s0, 0, RING + RW)], WHITE, Q, hint=(0, 1, 0))
    for s0 in range(5, int(R + .5), 10):
        s1 = min(R + .5, s0 + 10)
        poly('asphalt', [(RING - RW, 0, s0), (RING + RW, 0, s0), (RING + RW, 0, s1), (RING - RW, 0, s1)], WHITE, Q, hint=(0, 1, 0))
    fade = lin((.75, .68, .45))
    for u in range(8, int(R), 4):
        if abs(u - RING) < 5: continue
        poly('roadfx', [(u - 1, .006, RING - .08), (u + 1, .006, RING - .08), (u + 1, .006, RING + .08), (u - 1, .006, RING + .08)], fade, Q, hint=(0, 1, 0), uvs=dash_uv(u))
        poly('roadfx', [(RING - .08, .006, u - 1), (RING - .08, .006, u + 1), (RING + .08, .006, u + 1), (RING + .08, .006, u - 1)], fade, Q, hint=(0, 1, 0), uvs=dash_uv(u + 1))
    for s in (-1, 1):   # kerbs either side of both ring streets in this quarter
        for a0, a1 in [(5.3, RING - RW - .2), (RING + RW + .2, R - .6)]:
            box('concrete', (a0, 0, RING + s * (RW + .15) - .15), (a1, .12, RING + s * (RW + .15) + .15), xf=Q)
            box('concrete', (RING + s * (RW + .15) - .15, 0, a0), (RING + s * (RW + .15) + .15, .12, a1), xf=Q)
    for z in (84, 106): street_lamp(*Q.p((5.9, 0, z))[::2], Q.p((0, 0, z))[::2])   # main road (template: the S road's east side)
    for u in (30, 92): street_lamp(*Q.p((u, 0, RING + RW + .4))[::2], Q.p((u, 0, RING))[::2])
    for u in (34, 96): street_lamp(*Q.p((RING + RW + .4, 0, u))[::2], Q.p((RING, 0, u))[::2])

# ---- road wear: tar snakes, cracks, patches, stains, manholes, drains, kerb grit and weeds, crosswalks --------------
STRIPS = []   # (axis the road runs along, its centre line on the other axis, half-width, from, to)
for sg in (-1, 1):
    STRIPS += [('z', 0, 5, sg * 21, sg * 117.4), ('x', 0, 5, sg * 21, sg * 117.4)]
    for sa in (-1, 1): STRIPS += [('x', sg * RING, RW, sa * 5, sa * (R + .4)), ('z', sg * RING, RW, sa * 5, sa * (R + .4))]
def at(S, a, t):   # a point on a strip: `a` along the road, `t` across it from the centre line
    return (a, S[1] + t) if S[0] == 'x' else (S[1] + t, a)
def axes(S): return ((1, 0), (0, 1)) if S[0] == 'x' else ((0, 1), (1, 0))   # (along, across) unit vectors
rw = random.Random(4242); NFX = [0]
def junction(a): return abs(abs(a) - RING) < RW + 4 or abs(a) < 9.5   # crossings: crosswalks only, no wear
for S in STRIPS:
    ax, hw, a0, a1 = S[0], S[2], min(S[3], S[4]), max(S[3], S[4]); (lx, lz), (tx, tz) = axes(S)
    a = a0 + rw.uniform(0, 4)
    while a < a1 - 2:
        if junction(a): a += 3; continue
        r = rw.random()
        if r < .28:   # a transverse tar snake right across the road
            n = int(hw * 2 / 2) ; t = -hw + .2
            for i in range(n): decal(rw.choice(('snake0', 'snake1')), *at(S, a + rw.uniform(-.1, .1), t + 1), tx, tz, 1.05, 1, color=WHITE); t += 2
            NFX[0] += n
        elif r < .5:   # a longitudinal snake in a wheel path or on the centre joint
            t = rw.choice((-hw * .55, 0, hw * .55)) + rw.uniform(-.3, .3); n = rw.randint(2, 4)
            for i in range(n): decal(rw.choice(('snake0', 'snake1')), *at(S, a + i * 2, t), lx, lz, 1.05, 1)
            NFX[0] += n
        elif r < .62: decal(rw.choice(('snakenet0', 'snakenet1')), *at(S, a, rw.uniform(-hw + 1.4, hw - 1.4)), *rw.choice(((lx, lz), (tx, tz), (-lx, -lz))), 1.3, 1.3); NFX[0] += 1
        elif r < .74: decal(rw.choice(('crack0', 'crack1')), *at(S, a, rw.uniform(-hw + 1, hw - 1)), *rw.choice(((lx, lz), (tx, tz), (-tx, -tz))), 1, 1); NFX[0] += 1
        elif r < .79: decal('gator', *at(S, a, rw.uniform(-hw + 1.6, hw - 1.6)), lx, lz, 1.6, 1.4); NFX[0] += 1
        elif r < .83: decal('pothole', *at(S, a, rw.choice((-1, 1)) * hw * .55), lx, lz, rw.uniform(.5, .8), rw.uniform(.4, .6)); NFX[0] += 1
        elif r < .93:   # a patch of newer (darker) or older (greyer) asphalt, sometimes a trench cut right across
            c = lin((.62, .62, .64)) if rw.random() < .5 else lin((.86, .86, .88))
            if rw.random() < .3: w, d, t = rw.uniform(.6, 1), hw - .05, 0
            else: w, d, t = rw.uniform(1, 3), rw.uniform(.8, 1.6), rw.uniform(-hw + 1.8, hw - 1.8)
            q = [at(S, a - w / 2, t - d), at(S, a + w / 2, t - d), at(S, a + w / 2, t + d), at(S, a - w / 2, t + d)]
            poly('asphalt', [(p[0], .004, p[1]) for p in q], c, hint=(0, 1, 0))
        a += rw.uniform(3, 7)
    for side in (-1, 1):   # along each kerb: drains, oil, grit, leaves, damp, weeds in the joints
        a = a0 + rw.uniform(2, 12); nxt = a + rw.uniform(18, 30)
        while a < a1 - 1:
            if not junction(a):
                sx, sz = tx * -side, tz * -side   # from the kerb towards the centre
                if a > nxt:
                    decal('grate', *at(S, a, side * (hw - .26)), lx, lz, .45, .23, y=.012); nxt = a + rw.uniform(22, 36)
                    if rw.random() < .6: decal('stain', *at(S, a + rw.uniform(-.5, .5), side * (hw - .9)), lx, lz, rw.uniform(.8, 1.4), rw.uniform(.5, .8), y=.009)
                    NFX[0] += 2
                r = rw.random()
                if r < .35: L = rw.uniform(1.5, 3); decal('grit', *at(S, a, side * (hw - .2)), lx * -side, lz * -side, L / 2, .2, y=.011); NFX[0] += 1
                elif r < .45: decal('leaves', *at(S, a, side * (hw - .5)), lx, lz, .6, .5, y=.011); NFX[0] += 1
                elif r < .6: decal(rw.choice(('oil0', 'oil1')), *at(S, a, side * (hw - (1.3 if hw < 4 else 2.4)) + rw.uniform(-.3, .3)), lx, lz, rw.uniform(.5, .9), rw.uniform(.4, .7), y=.009); NFX[0] += 1
                if rw.random() < .32: x, z = at(S, a + rw.uniform(-.8, .8), side * (hw + .33)); grass_tuft(x, z, rw.uniform(.3, .55), seed=int(a * 97 + side), color=lin((1, rw.uniform(.85, 1), rw.uniform(.7, .85))))
                if rw.random() < .12: x, z = at(S, a + rw.uniform(-.8, .8), side * (hw - .06)); grass_tuft(x, z, rw.uniform(.22, .4), seed=int(a * 89 + side * 3), color=lin((1, rw.uniform(.85, 1), rw.uniform(.7, .85))))
            a += rw.uniform(1.6, 3.4)
    a = a0 + rw.uniform(10, 25)   # manholes down the middle
    while a < a1 - 3:
        if not junction(a): decal('manhole', *at(S, a, rw.choice((-1, 1)) * rw.uniform(.8, 1.6)), lx, lz, .4, .4, y=.012); NFX[0] += 1
        a += rw.uniform(34, 52)
def crosswalk(S, a, n_side=None):   # white bars across a road at `a` (bars run along the road), worn
    hw = S[2]; (lx, lz), (tx, tz) = axes(S); t = -hw + .6
    while t < hw - .5:
        decal('paint', *at(S, a, t + .25), lx, lz, 1.4, .25, y=.007, color=lin((.97, .97, .95)), uvs=fx_uv('paint', 0, 1, rw.uniform(0, .5), rw.uniform(.55, 1))); t += 1.05; NFX[0] += 1
for S in STRIPS:
    sgn = 1 if S[4] > 0 else -1
    if S[1] == 0: crosswalk(S, sgn * 23.3); crosswalk(S, sgn * (RING - RW - 2.4)); crosswalk(S, sgn * (RING + RW + 2.4))   # main roads: at the square, both sides of the ring crossing
    else: crosswalk(S, sgn * 7.6)   # ring streets: beside the main road crossing
print(f'ROAD WEAR: {NFX[0]} decals on {len(STRIPS)} road strips')

# ---- the outer blocks, quarter by quarter -----------------------------------------------------------------------------
LANDMARK = {0: 'warehouse', 1: 'hall', 2: 'garage', 3: 'church'}
EDGE = R - .6   # the blocks stop at the barricade's inner face
for k in range(4):
    Q = X((0, 0, 0), -90 * k); rs = random.Random(400 + k)
    # block A: between the main road and the x = 66 street, from the ring street out to the wall
    inner = []
    lane, yards = block(Q, 8.5, RING + RW + 2.5, RING - RW - 2.5, EDGE, [('n', [34], 2.5), ('w', [97], 3.2), ('e', [101], 2.5)], rs, inner=inner)
    lx0, lz0, lx1, lz1 = lane; mx, mz = (lx0 + lx1) / 2, (lz0 + lz1) / 2
    lane_junk(Q, lx0 + 4.6, lz1 - 3, rs, 15)   # clear of the last back yard's gate; lane_junk(Q, lx1 - 2.2, lz0 + 6, rs, -70)
    if k % 2 == 0: car(*Q.p((mx + 2, 0, lz0 + 12))[::2], qyaw(Q, rs.uniform(60, 110)), rs.choice([C['red'], C['blue'], C['cream'], C['teal']]), wrecked=True)
    qpile(Q, mx - 4, lz0 + 4, 'wreck'); qtown(Q, mx - 3, mz + 3)
    for yd in yards[len(yards) // 3:] + yards:   # a back yard; the first whose middle is clear of the yard's shed or heap
        p = Q.p(((yd[0] + yd[2]) / 2, 0, (yd[1] + yd[3]) / 2))
        if not inside_col(p[0], p[2], pad=.6): qpile(Q, (yd[0] + yd[2]) / 2, (yd[1] + yd[3]) / 2, 'crate' if k % 2 else 'fuel'); break
    # block B: between the main road (E) and the ring street, from the x = 66 street out to the wall
    lane, yards = block(Q, RING + RW + 2.5, 8.5, EDGE, RING - RW - 2.5, [('w', [34], 2.5), ('n', [93], 3.2), ('s', [99], 2.5)], rs, inner=inner)
    lx0, lz0, lx1, lz1 = lane; mx, mz = (lx0 + lx1) / 2, (lz0 + lz1) / 2
    lane_junk(Q, lx1 - 3, lz0 + 2.5, rs, 80); lane_junk(Q, lx0 + 6, lz1 - 2, rs, 10)
    qprop(Q, 'dumpster', lx0 + 2.2, mz, 90, tint_c=rs.choice([lin((.36, .5, .36)), lin((.3, .4, .55))]), col=(1.95, 1.45, 1.2))
    qpile(Q, mx, mz - 3, 'scrap'); qtown(Q, mx + 5, mz + 3)
    for x, z in inner[(k * 3) % max(1, len(inner)):] + inner:   # inside one of the enterable shops and houses (the first spot clear of the furniture)
        if not inside_col(x, z, pad=.6): NPILES.append((round(x, 2), round(z, 2), 'crate')); break
    # the dead end where the z = 66 street meets the wall: a road block of junk
    jersey(*Q.p((EDGE - 3.2, 0, RING - 1.6))[::2], qyaw(Q, 90)); jersey(*Q.p((EDGE - 3.2, 0, RING + 1.6))[::2], qyaw(Q, 90))
    car(*Q.p((EDGE - 8, 0, RING + .5))[::2], qyaw(Q, 75), rs.choice([C['red'], C['blue'], C['cream']]), wrecked=True)
    for i in range(3): barrel(*Q.p((EDGE - 1.3, 0, RING - 2 + i * 1.6))[::2], color=rs.choice([WHITE, C['red']]))
    xf = Q @ X((EDGE - 3.6, 0, RING), 90)
    box('wood', (-1.3, .9, -.04), (1.3, 1.6, .04), lin((.92, .82, .66)), xf); text('ROAD CLOSED', .3, xf @ X((0, 1.25, .045)), lin((.6, .1, .08)), .01)
    text('ROAD CLOSED', .3, xf @ X((0, 1.25, -.045), 180), lin((.6, .1, .08)), .01)
    qpile(Q, EDGE - 13.5, RING - 2, 'wreck')

# ---- the landmarks, one in each corner block (x, z 72..117.4 in the template) -----------------------------------------
CX0 = RING + RW + 2.5
def church(Q, rs):
    stone = ('brick', lin((.7, .66, .62)), C['trim'])
    yard_wall(Q, CX0 + .3, CX0 + .3, EDGE, CX0 + .3, gaps=[(92, 2.6)], kind='concrete', h=.95)   # churchyard wall along both streets
    yard_wall(Q, CX0 + .3, CX0 + .3, CX0 + .3, EDGE, gaps=[(100, 2.2)], kind='concrete', h=.95)
    hut(Q, 86, 84, 98, 110, 6.5, {'n': [(0, 1.8, 'door', 3.0)], 'w': [(u, 1.3, 'window', 4.6) for u in (-8, -2.5, 3, 8.5)], 'e': [(u, 1.3, 'window', 4.6) for u in (-8, -2.5, 3, 8.5)], 's': [(0, 1.4, 'door')]},
        stone, rs, roof='gable', pitch=50, roofmat='shingle', floor_mat='tiles')
    for zz in (90, 102): ceil_lamp(Q, 92, zz, 6.5 + 4.5)
    wall_lamp(Q @ face_xf(86, 84, 98, 110, 'n')[0], 1.5, 3.4)
    for row in range(7):   # pews
        for sx in (-1, 1):
            z = 88.5 + row * 2.2; x0, x1 = (87.2, 91.0) if sx < 0 else (93.0, 96.8)
            box('wood', (x0, .42, z), (x1, .48, z + .5), lin((.55, .4, .3)), Q, col=False); box('wood', (x0, .48, z + .42), (x1, 1.0, z + .5), lin((.5, .36, .27)), Q)
            for xx in (x0, x1 - .06): box('wood', (xx, 0, z), (xx + .06, 1.0, z + .5), lin((.45, .33, .25)), Q)
            col_box((x0, 0, z), (x1, .9, z + .5), Q)
    box('concrete', (89.5, 0, 106.5), (94.5, 1.0, 108), lin((.85, .82, .76)), Q, col=True); box('paint', (89.4, 1.0, 106.4), (94.6, 1.06, 108.1), lin((.75, .1, .1)), Q)
    # the tower: a stone shaft with belfry openings, a spire and a cross
    # (2026-12-13) the belfry is open: four corner piers over the shaft, a parapet with a way in from the ladder (east), a bell
    GRIME[0] = True; box('brick', (99.5, 0, 79), (105, 11.8, 84.5), stone[1], Q, bottom=False); col_box((99.5, 0, 79), (105, 11.8, 84.5), Q)
    for px, pz in ((99.5, 79), (103.25, 79), (99.5, 82.75), (103.25, 82.75)): box('brick', (px, 11.8, pz), (px + 1.75, 15.8, pz + 1.75), stone[1], Q, col=True)
    GRIME[0] = False
    for f in 'nswe':   # the parapets between the piers (collision a little higher than they look, so nobody steps off)
        segs = [(80.75, 81.35), (82.15, 82.75)] if f == 'e' else [(101.25, 103.25) if f in 'ns' else (80.75, 82.75)]
        for a, b in segs:
            lo, hi = {'n': ((a, 11.8, 79), (b, 12.55, 79.35)), 's': ((a, 11.8, 84.15), (b, 12.55, 84.5)), 'w': ((99.5, 11.8, a), (99.85, 12.55, b)), 'e': ((104.65, 11.8, a), (105, 12.55, b))}[f]
            box('brick', lo, hi, stone[1], Q); box('concrete', (lo[0] - .03, 12.55, lo[2] - .03), (hi[0] + .03, 12.63, hi[2] + .03), lin((.78, .76, .72)), Q)
            col_box(lo, (hi[0], 13.3, hi[2]), Q)
    box('concrete', (99.3, 15.8, 78.8), (105.2, 16.1, 84.7), lin((.7, .68, .64)), Q, col=True, bottom=True)
    BRONZE = lin((.55, .4, .2))
    cyl('paint', .58, .34, .62, 16, BRONZE, Q @ X((102.25, 13.95, 81.75)), caps=(False, False)); cyl('paint', .34, .12, .3, 16, BRONZE, Q @ X((102.25, 14.57, 81.75)), caps=(False, True))
    cyl('paint', .6, .58, .07, 16, BRONZE, Q @ X((102.25, 13.9, 81.75)), caps=(False, False)); rod('paint', Q.p((102.25, 14.8, 81.75)), Q.p((102.25, 14.05, 81.75)), .03, 4, C['dark'])
    box('wood', (101.0, 14.95, 81.65), (103.5, 15.2, 81.85), lin((.42, .3, .22)), Q)
    for xx in (101.1, 103.4): box('wood', (xx - .1, 15.2, 81.65), (xx + .1, 15.8, 81.85), lin((.42, .3, .22)), Q)
    lp, ln = Q.p((105, 0, 81.75)), Q.n((1, 0, 0)); ladder('belfry', lp[0], lp[2], (ln[0], ln[2]), 11.8)
    vantage('belfry', Q.p((102.25, 11.8, 81.75)), qrect(Q, 99.85, 79.35, 104.65, 84.15))
    ROOMS.append(qrect(Q, 99.2, 78.7, 105.3, 84.8))
    for f in 'nswe':
        fxf, W = face_xf(99.5, 79, 105, 84.5, f); xf = Q @ fxf
        box('paint', (-2.85, 11.8, 0), (2.85, 12.0, .12), C['trim'], xf); box('paint', (-2.85, 15.8, 0), (2.85, 16.1, .14), C['trim'], xf)
        if f == 'n':
            cyl('flat', .9, .9, .06, 16, C['cream'], xf @ X((0, 9.6, 0), pitch=90), caps=(False, True))
            for L, ang in ((.6, 30), (.75, 160)): box('paint', (-.04, 0, 0), (.04, L, .03), C['dark'], xf @ X((0, 9.6, .07), roll=ang))
            win(xf, 0, 3.0, .9, 2.2, 'glass', C['trim']); win(xf, 0, 6.6, .9, 2.2, 'glass', C['trim'])
    apex = Q.p((102.25, 23.5, 81.75)); base = [Q.p(p) for p in ((99.3, 16.1, 78.8), (105.2, 16.1, 78.8), (105.2, 16.1, 84.7), (99.3, 16.1, 84.7))]
    for i in range(4): poly('shingle', [base[i], base[(i + 1) % 4], apex], lin((.5, .5, .55)), hint=sub(centroid([base[i], base[(i + 1) % 4]]), Q.p((102.25, 16, 81.75))))
    box('paint', (102.2, 23.3, 81.7), (102.3, 25.0, 81.8), C['dark'], Q); box('paint', (101.8, 24.3, 81.7), (102.7, 24.4, 81.8), C['dark'], Q)
    xf = Q @ face_xf(86, 84, 98, 110, 'n')[0]
    box('paint', (-3.0, 3.4, 0), (3.0, 4.1, .1), C['cream'], xf); text('ST MELON', .42, xf @ X((0, 3.75, .105)), C['dark'], .02)
    # the graveyard: rows of stones, a few crosses, yews
    gr2 = random.Random(91 + id(Q) % 7)
    for x0, x1, z0, z1 in [(74.5, 83.5, 77, 115), (106.5, 115.5, 88, 115)]:
        for gx in range(int((x1 - x0) / 2.2) + 1):
            for gz in range(int((z1 - z0) / 2.6) + 1):
                x, z = x0 + gx * 2.2 + gr2.uniform(-.2, .2), z0 + gz * 2.6 + gr2.uniform(-.2, .2)
                if abs(z - 100) < 2 or gr2.random() < .2: continue
                xf = Q @ X((x, 0, z), gr2.uniform(-8, 8), roll=gr2.uniform(-6, 6))
                c = lin((gr2.uniform(.66, .8),) * 3)
                if gr2.random() < .2: box('concrete', (-.05, 0, -.06), (.05, 1.1, .06), c, xf); box('concrete', (-.3, .7, -.06), (.3, .8, .06), c, xf)
                else: box('concrete', (-.3, 0, -.08), (.3, gr2.uniform(.6, .95), .08), c, xf)
                col_box((-.32, 0, -.1), (.32, .9, .1), xf)
    for x, z in ((78, 82), (112, 92), (80, 108)):
        p = Q.p((x, 0, z)); tree(p[0], p[2], 7, seed=int(x * z))
    street_lamp(*Q.p((92, 0, 74.5))[::2], Q.p((92, 0, 70))[::2])
    qpile(Q, 95.5, 104.5, 'crate'); qpile(Q, 79, 100, 'scrap'); qtown(Q, 92, 79.5)
def town_hall(Q, rs):
    st = ('plaster', lin((.94, .9, .8)), C['trim'])
    patch('paving', *qrect(Q, CX0, CX0, EDGE, 81.5)[:2], *qrect(Q, CX0, CX0, EDGE, 81.5)[2:], .02, step=5, seed=17, color=lin((.9, .88, .84)))
    shell(Q, 81, 81.5, 109, 97, 'n', 9.4, st, 'hall', rs, 'flat')
    xf = Q @ face_xf(81, 81.5, 109, 97, 'n')[0]
    for u in (-5.25, -1.75, 1.75, 5.25):   # the portico
        cyl('concrete', .34, .3, 6.2, 10, lin((.92, .9, .86)), xf @ X((u, .6, 2.6)), caps=(False, False)); col_cbox(*xf.p((u, 0, 2.6))[::2], .7, 6.8, .7)
    box('concrete', (-6.6, 6.8, 0), (6.6, 7.4, 3.3), lin((.9, .88, .84)), xf)
    tri = [(-6.8, 7.4, 3.25), (6.8, 7.4, 3.25), (0, 9.2, 3.25)]; poly('plaster', tri, lin((.94, .9, .8)), xf, hint=(0, 0, 1))
    for a, b in ((tri[0], tri[2]), (tri[2], tri[1])): poly('plaster', [a, b, (b[0], b[1], 0), (a[0], a[1], 0)], lin((.8, .78, .72)), xf, hint=(0, 1, 0))
    cyl('flat', .55, .55, .05, 16, C['cream'], xf @ X((0, 8.1, 3.3), pitch=90), caps=(False, True))
    for L, ang in ((.35, 60), (.45, 200)): box('paint', (-.03, 0, 0), (.03, L, .03), C['dark'], xf @ X((0, 8.1, 3.36), roll=ang))
    for s in range(3): box('concrete', (-6.2 + s * .1, 0, 0), (6.2 - s * .1, .6 - s * .2, 3.4 - s * .9 + .6), lin((.85, .83, .8)), xf, col=True)
    poly('paint', [(-1.0, .6, .03), (1.0, .6, .03), (1.0, 3.4, .03), (-1.0, 3.4, .03)], lin((.3, .2, .14)), xf, hint=(0, 0, 1))
    text('TOWN HALL', .55, xf @ X((0, 6.0, .06)), C['dark'], .03)
    for u in (-1.6, 1.6): wall_lamp(xf, u, 3.2)
    # flagpole and a statue of the founder on the plaza
    p = Q.p((76, 0, 76.5)); cyl('paint', .06, .04, 9, 6, C['steel'], X(p), caps=(False, True)); col_cbox(p[0], p[2], .2, 9, .2)
    fx = Q @ X((76, 7.4, 76.5)); poly('paint', [(0, 0, 0), (2.1, -.1, .15), (2.1, 1.2, .15), (0, 1.3, 0)], C['melon'], fx, hint=(0, 0, 1)); poly('paint', [(0, 0, 0), (2.1, -.1, .15), (2.1, 1.2, .15), (0, 1.3, 0)], C['melon'], fx, hint=(0, 0, -1))
    sx, sz = 113.5, 76.5
    box('concrete', (sx - 1, 0, sz - 1), (sx + 1, 1.4, sz + 1), lin((.8, .78, .74)), Q, col=True)
    for c, rx, ry, rz in (((sx, 2.0, sz), .32, .6, .25), ((sx, 2.85, sz), .17, .2, .17), ((sx, 1.55, sz), .28, .2, .2)):
        blob('concrete', Q.p(c), rx, ry, rz, lin((.5, .62, .5)), seed=int(c[1] * 10))
    # the walled garden behind it
    yard_wall(Q, 76, 100, 116.5, 100, gaps=[(78.5, 2.0), (113.5, 2.0)], kind='brick', h=2.0)
    for x, z in ((86, 108), (98, 112), (106, 106)):
        p = Q.p((x, 0, z)); tree(p[0], p[2], 6.5, seed=int(x + z * 3))
    street_lamp(*Q.p((96, 0, 104))[::2], Q.p((96, 0, 100))[::2])
    qpile(Q, 92, 106, 'crate'); qpile(Q, 77, 92, 'fuel'); qtown(Q, 96, 110)
def garage(Q, rs):
    st = ('brick', lin((.74, .7, .64)), C['trimdark'])
    patch('concrete', *qrect(Q, CX0, CX0, EDGE, 80)[:2], *qrect(Q, CX0, CX0, EDGE, 80)[2:], .015, step=5, seed=23, color=lin((.86, .85, .82)))
    yard_wall(Q, CX0 + .3, 80, CX0 + .3, EDGE, kind='chain', h=2.3)
    hut(Q, 76, 80, 100, 95, 5.4, {'n': [(-6, 4.2, 'open', 3.8), (5.5, 1.3, 'door')], 's': [(0, 1.4, 'door')], 'e': [(0, 1.4, 'window')]}, st, rs, floor_mat='concrete')
    xf = Q @ face_xf(76, 80, 100, 95, 'n')[0]
    box('tin', (-8.1, 3.0, .02), (-3.9, 3.8, .35), lin((.7, .7, .68)), xf)   # the roller door, rolled up
    box('paint', (-11.8, 3.9, 0), (11.8, 4.8, .14), C['red'], xf); text('AUTO REPAIR', .6, xf @ X((0, 4.35, .145)), C['cream'], .02)
    for u in (-8.5, 8.5): wall_lamp(xf, u, 3.6, 'porch')
    for x in (82, 94): ceil_lamp(Q, x, 87.5, 5.4)
    car(*Q.p((82, 0, 88))[::2], qyaw(Q, 90), C['blue'], col=True)
    qprop(Q, 'desk', 98.8, 90, -90, tint_c=lin((.6, .6, .58)), col=(.76, .8, 1.5)); qprop(Q, 'rack', 77, 92, 90, col=(.4, 1.3, .7)); qprop(Q, 'rack', 77, 85, 90, col=(.4, 1.3, .7))
    for i in range(4): tyre(Q @ X((96.5, .25 * i, 82.5)))
    col_cbox(*Q.p((96.5, 0, 82.5))[::2], 1.0, 1.0, 1.0)
    for i in range(3): barrel(*Q.p((90 + i * .8, 0, 94.2))[::2], color=C['red'])
    # the forecourt: an old pump island, a wreck, tyres
    box('concrete', (106, 0, 74.5), (110, .2, 76.5), lin((.8, .78, .74)), Q, col=True)
    for u in (107, 109): box('paint', (u - .35, .2, 75.1), (u + .35, 1.8, 75.9), C['red'], Q, col=True)
    car(*Q.p((112.5, 0, 86))[::2], qyaw(Q, 20), C['cream'], wrecked=True)
    # the scrapyard behind
    yard_wall(Q, 100.5, 97, EDGE, 97, gaps=[(106, 3.2)], kind='chain', h=2.3)
    yard_wall(Q, CX0 + .3, 97, 76, 97, kind='chain', h=2.3)
    for x, z, yw, y in ((84, 106, 10, 0), (84.3, 106.2, 25, 1.42), (106, 110, 80, 0)):
        place('carwreck', Q @ X((x, y, z), yw), lerp(rs.choice([C['red'], C['blue'], C['cream'], C['teal']]), RUSTY, .6))
        if y == 0: col_box((-2.3, 0, -.92), (2.3, 2.9 if x == 84 else 1.45, .92), Q @ X((x, 0, z), yw))
    for i in range(6): tyre(Q @ X((112 + (i % 2) * .9, .25 * (i // 2), 103)))
    col_cbox(*Q.p((112.45, 0, 103))[::2], 2.0, .9, 1.0)
    qpile(Q, 92, 104, 'wreck'); qpile(Q, 94, 85, 'crate'); qtown(Q, 100, 106)
def warehouse(Q, rs):
    yard_wall(Q, CX0 + .3, CX0 + .3, EDGE, CX0 + .3, gaps=[(89, 6.0)], kind='chain', h=2.4)
    yard_wall(Q, CX0 + .3, CX0 + .3, CX0 + .3, EDGE, gaps=[(98, 1.6)], kind='chain', h=2.4)
    patch('concrete', *qrect(Q, CX0 + .5, CX0 + .5, EDGE, 92)[:2], *qrect(Q, CX0 + .5, CX0 + .5, EDGE, 92)[2:], .015, step=6, seed=29, color=lin((.84, .83, .8)))
    st = ('tin', lin((.62, .7, .66)), C['trim'])
    hut(Q, 86, 93, 116.4, 116.4, 6.5, {'n': [(1, 5.0, 'open', 4.6), (-10, 1.4, 'door')], 'w': [(-4, 1.4, 'door')]}, st, rs, roof='gable', pitch=16, roofmat='tin', floor_mat='concrete')
    for x in (94, 108): ceil_lamp(Q, x, 105, 6.5 + 2.8)
    for row in range(3):
        for i in range(3):
            x, z = 90 + i * 8.5, 99.5 + row * 5
            if row == 1 and i == 1: continue
            xf = Q @ X((x, 0, z), 0)
            for lv in range(3): box('paint', (-3, .1 + lv * 1.4, -.55), (3, .2 + lv * 1.4, .55), C['orange'], xf)
            for u in (-3, 3): box('paint', (u - .05, 0, -.55), (u + .05, 4.2, .55), C['blue'], xf)
            col_box((-3.05, 0, -.6), (3.05, 4.2, .6), xf)
            for lv in range(2):
                if rs.random() < .6: crate(*xf.p((rs.uniform(-2, 2), 0, 0))[::2], y=.2 + lv * 1.4, s=.9, col=False)
    for x, z, yw, c, y in ((78, 80, 0, lin((.5, .2, .16)), 0), (78, 80.2, 4, lin((.24, .38, .55)), 2.6), (112, 79, 90, lin((.3, .45, .32)), 0), (80, 104, 90, lin((.6, .45, .25)), 0)):
        container(Q, x, z, yw, c, y)
    for i in range(4): pallet(Q @ X((96 + i * 1.3, 0, 77), rs.uniform(-10, 10)))
    for i in range(3): barrel(*Q.p((104 + i * .8, 0, 89))[::2], color=rs.choice([C['blue'], WHITE]))
    p = Q.p((100, 0, 85)); pole(p[0], p[2], 8)
    fx = Q @ X((100, 7.6, 85), 180)
    for u in (-.5, .5):
        box('paint', (u - .3, -.2, .1), (u + .3, .2, .3), C['dark'], fx); poly('lampbulb', [(u - .25, -.15, .31), (u + .25, -.15, .31), (u + .25, .15, .31), (u - .25, .15, .31)], C['lampglass'], fx, hint=(0, 0, 1))
    lamp_mark(fx.p((0, 0, .5)), 'flood')
    qpile(Q, 101, 107, 'crate'); qpile(Q, 105.5, 87, 'fuel'); qtown(Q, 88, 86)
for k in range(4):
    Q = X((0, 0, 0), -90 * k); rs = random.Random(500 + k)
    {'warehouse': warehouse, 'hall': town_hall, 'garage': garage, 'church': church}[LANDMARK[k]](Q, rs)

# ---- terraces along the four roads inside the old ring (between the square's arms and the old landmarks) --------------
I4 = X()
ri = random.Random(611)
CAMP[0] = 'next'   # the first walk-in house of the inner terraces is the survivors' camp
terrace(I4, 'w', 8.8, -60, -33, 10, [-46], ri, enter=2, pave=3.5)     # north road, east side (by the market)
terrace(I4, 'e', -8.8, -60, -33, 10, [-44], ri, enter=2, pave=3.5)    # north road, west side (by the gas station)
terrace(I4, 's', -8.8, 27.5, 58, 10, [41], ri, enter=1, pave=3.5)     # east road, north side (in front of the market)
terrace(I4, 'w', 8.8, 33, 60, 10, [46], ri, enter=2, pave=3.5)        # south road, east side (by the depot)
terrace(I4, 'n', 8.8, -58, -32, 10, [-42], ri, enter=1, pave=3.5)     # west road, south side (in front of the houses)


# =====================================================================================================================
# the town's own buildings (2026-12-13): a fire station with its hose tower, a diner, a radio shack under a mast, a
# clinic, a feed silo; and the ladders up to the vantage points (firehouse, mast, silo, tower; the belfry's is the church's)
# =====================================================================================================================
NB0, NBP0 = len(COL), len(PLACED)
rb = random.Random(1214)
def kprop(name, x, z, yaw=0, y=0, tint_c=WHITE, col=True):   # a kit with a collision box of its own bounds
    xf = X((x, y, z), yaw); place(name, xf, tint_c)
    if col: b = KBOX[name]; col_box((b[0], b[1], b[2]), (b[3], b[4], b[5]), xf)
    return xf
def spec_note(x, y, z, yaw, kind): NOTEC.append((round(x, 2), round(y, 2), round(z, 2), yaw, kind))
SPECIAL_SAFE = []
# -- the fire station (27..43 x 11..23): two engine bays on the east road, a crew room at the back, the hose tower
FSC = lin((.62, .3, .24))
hut(I4, 27, 11, 43, 23, 5.0, {'n': [(4, 3.6, 'open', 4.0), (-2.5, 3.6, 'open', 4.0), (-6.4, 1.2, 'door')], 's': [(-4, 1.2, 'door'), (3, 2, 'window')],
    'w': [(2, 1.2, 'door'), (-3, 1.6, 'window')], 'e': [(-3, 1.6, 'window')]}, ('brick', FSC, C['cream']), rb, floor_mat='concrete')
xf, W = face_xf(27, 11, 43, 23, 'n')
box('paint', (-5.4, 4.12, 0), (5.4, 4.86, .12), C['cream'], xf); text('FALLOW FIRE STATION', .42, xf @ X((0, 4.49, .125)), C['red'], depth=.02)
for u in (4, -2.5): box('paint', (u - 1.95, 4.02, -.55), (u + 1.95, 4.4, -.26), C['dark'], xf)   # shutter drums inside, over the bays
box('tin', (-2.5 - 1.8, 2.75, -.2), (-2.5 + 1.8, 4.02, -.1), lin((.62, .62, .6)), xf)   # the empty bay's shutter, half down
for k in range(5): box('paint', (-2.5 - 1.8, 2.8 + k * .25, -.09), (-2.5 + 1.8, 2.83 + k * .25, -.08), lin((.4, .4, .38)), xf)
poly('concrete', [(27, .025, 5.6), (43, .025, 5.6), (43, .025, 10.9), (27, .025, 10.9)], lin((.72, .7, .66)), hint=(0, 1, 0))   # the apron
for x in (29.2, 32.8, 35.7, 39.3): poly('hazard', [(x - .1, .03, 6.0), (x + .1, .03, 6.0), (x + .1, .03, 10.8), (x - .1, .03, 10.8)], WHITE, hint=(0, 1, 0))
RED = lin((.6, .09, .07))   # the engine, left in its bay
box('paint', (29.85, .45, 13.55), (32.15, 2.6, 15.7), RED); box('paint', (29.85, .45, 15.75), (32.15, 2.3, 20.85), RED)
poly('glass', [(32.0, 1.55, 13.54), (30.0, 1.55, 13.54), (30.0, 2.4, 13.54), (32.0, 2.4, 13.54)], GLASS_DK, hint=(0, 0, -1))
for sx in (29.84, 32.16): poly('glass', [(sx, 1.55, 13.8), (sx, 1.55, 15.2), (sx, 2.4, 15.2), (sx, 2.4, 13.8)], GLASS_DK, hint=(sx - 31, 0, 0))
box('paint', (29.8, 1.15, 15.9), (32.2, 1.25, 20.7), C['cream']); box('paint', (29.95, .3, 13.35), (32.05, .7, 13.56), C['steel'])
for z in (14.6, 18.2, 19.8):
    for a, b in ((29.65, 29.95), (32.05, 32.35)): rod('rubber', (a, .45, z), (b, .45, z), .45, 12, C['black'], caps=True)
for x in (30.45, 31.55): rod('paint', (x, 2.45, 15.6), (x, 2.45, 21.3), .04, 5, C['steel'])
z = 15.9
while z < 21.2: rod('paint', (30.45, 2.45, z), (31.55, 2.45, z), .025, 4, C['steel']); z += .35
cyl('paint', .35, .35, .9, 12, C['steel'], X((30.55, .9, 21.2), 90, 90), caps=(True, True))   # the hose reel at the back
col_box((29.65, 0, 13.35), (32.35, 2.6, 21.6))
for z in (15.7, 16.6):   # hose coils on the west wall
    tube('rubber', [(27.36, 1.45 + .32 * math.cos(2 * math.pi * k / 12), z + .32 * math.sin(2 * math.pi * k / 12)) for k in range(13)], .05, 5, lin((.78, .72, .55)))
    rod('paint', (27.25, 1.75, z), (27.45, 1.75, z), .02, 4, C['dark'])
box('paint', (42.25, 0, 14.8), (42.75, 1.95, 18.2), lin((.45, .5, .55)), col=True)   # crew lockers
for k in range(8): box('paint', (42.23, .1, 14.8 + k * .425 - .008), (42.25, 1.9, 14.8 + k * .425 + .008), C['dark'])
box('wood', (41.25, .42, 15.0), (41.65, .47, 18.0), lin((.6, .45, .3))); col_box((41.25, 0, 15.0), (41.65, .47, 18.0))
kprop('desk', 39.6, 22.35, 90, tint_c=lin((.7, .72, .66))); prop('ochair', 39.6, 21.45, -90, tint_c=lin((.3, .3, .3)))
spec_note(39.5, .76, 22.55, 180, 'firehouse')
kprop('table', 35.5, 21.5, 0); prop('chair', 35.1, 20.72, -90); prop('chair', 35.9, 20.72, -90)
prop('board', 35.5, 22.72, 90, y=1.15); spec_note(35.3, .76, 21.4, 180, 'firehouse')
kprop('teatable', 33.6, 22.4, 90); kprop('filing', 28.0, 11.6, -90, tint_c=lin((.6, .16, .12)))
NPILES.append((37.5, 16.5, 'crate'))   # gear left in the empty bay
SPECIAL_SAFE.append((27.6, 22.4, -90))
ceil_lamp(I4, 31, 17, 5.0); ceil_lamp(I4, 38, 17, 5.0)
box('brick', (43, 0, 11), (46.6, 13.15, 14.6), FSC, col=True)   # the hose tower
box('concrete', (42.92, 12.9, 10.92), (46.68, 13.15, 14.68), lin((.7, .68, .64)))
for y in (4.0, 7.6, 10.6):
    poly('glass', [(45.3, y, 10.99), (44.3, y, 10.99), (44.3, y + 1.3, 10.99), (45.3, y + 1.3, 10.99)], GLASS_DK, hint=(0, 0, -1))
    box('paint', (44.2, y - .1, 10.9), (45.4, y, 11.0), C['cream'])
for x, z in ((43.2, 11.2), (46.4, 11.2), (43.2, 14.4), (46.4, 14.4)): rod('paint', (x, 13.15, z), (x, 15.5, z), .05, 6, C['dark'])
box('tin', (42.85, 15.5, 10.85), (46.75, 15.62, 14.75), lin((.55, .56, .54)), bottom=True)
rod('paint', (44.8, 15.62, 12.8), (44.8, 16.2, 12.8), .04, 5, C['dark']); cyl('paint', .22, .34, .4, 10, C['red'], X((44.8, 16.2, 12.8)), caps=(True, True))
deck_rail(43.1, 11.1, 46.5, 14.5, 13.15, gap=('e', 12.8, .8))
ladder('firehouse', 46.6, 12.8, (1, 0), 13.15)
vantage('firehouse', (44.6, 13.15, 12.8), (43.1, 11.1, 46.5, 14.5))
ROOMS.append((42.6, 10.6, 47.0, 15.0))
# -- the diner (-58.5..-45.5 x -20.5..-11.5), facing the west road: booths in the window, a counter and its kitchen
TEAL = lin((.2, .5, .5))
hut(I4, -58.5, -20.5, -45.5, -11.5, 3.9, {'s': [(3, 1.4, 'door'), (-3.2, 4.6, 'window'), (5.4, 1.4, 'window')], 'n': [(-4.5, 1.2, 'door')],
    'w': [(0, 1.6, 'window')], 'e': [(0, 1.6, 'window')]}, ('plaster', lin((.93, .9, .8)), TEAL), rb, floor_mat='tiles')
for f in 'nswe':
    xf, W = face_xf(-58.5, -20.5, -45.5, -11.5, f); box('paint', (-W / 2 - .02, 2.55, 0), (W / 2 + .02, 2.85, .05), TEAL, xf)
xf, W = face_xf(-58.5, -20.5, -45.5, -11.5, 's')
for u in (-2.0, 2.0): rod('paint', xf.p((u, 4.1, -.5)), xf.p((u, 4.6, -.5)), .04, 5, C['dark'])
box('paint', (-2.3, 4.6, -.6), (2.3, 5.5, -.45), C['red'], xf); text('DINER', .72, xf @ X((0, 5.05, -.445)), C['cream'], depth=.02)
SEAT = lin((.62, .12, .1))
for bx in (-56.9, -54.3):   # booths under the big window
    box('paint', (bx - .38, .72, -13.55), (bx + .38, .76, -11.8), C['cream']); rod('paint', (bx, 0, -12.7), (bx, .72, -12.7), .05, 6, C['steel'])
    for sx in (-1, 1):
        xb = bx + sx * .78
        box('paint', (xb - .2, .3, -13.6), (xb + .2, .48, -11.78), SEAT); box('paint', (xb + sx * .2 - .07, .3, -13.6), (xb + sx * .2 + .07, 1.15, -11.78), SEAT)
    col_box((bx - 1.05, 0, -13.6), (bx + 1.05, 1.15, -11.75))
box('paint', (-57.5, 0, -16.4), (-50.5, 1.0, -15.8), TEAL, col=True); box('paint', (-57.55, 1.0, -16.45), (-50.45, 1.05, -15.75), lin((.85, .85, .82)))
for k in range(6):
    x = -57.0 + k * 1.2; rod('paint', (x, 0, -15.2), (x, .7, -15.2), .035, 5, C['steel']); cyl('paint', .19, .19, .08, 10, SEAT, X((x, .7, -15.2)), caps=(False, True))
kprop('fridge', -56.9, -19.8, -90); kprop('stove', -56.0, -19.93, -90); kprop('counter', -54.25, -19.92, -90); kprop('counter', -52.4, -19.92, -90)
kprop('cooler', -46.2, -13.6, 180)
spec_note(-53.0, 1.05, -16.1, 0, 'diner'); SPECIAL_SAFE.append((-57.9, -19.9, -90))
ceil_lamp(I4, -55, -14, 3.9); ceil_lamp(I4, -49, -16, 3.9)
# -- the radio shack (-36..-28 x -58..-52) and its mast
hut(I4, -36, -58, -28, -52, 3.2, {'s': [(2, 1.2, 'door'), (-2, 1.4, 'window')], 'e': [(0, 1.2, 'window')], 'w': [(-1, 1.2, 'window')]}, ('siding', lin((.55, .6, .5)), C['trim']), rb)
xf, W = face_xf(-36, -58, -28, -52, 's')
box('paint', (-2.6, 2.45, 0), (2.6, 2.92, .1), C['dark'], xf); text('KFLW RADIO', .3, xf @ X((0, 2.685, .105)), C['cream'], depth=.02)
box('wood', (-35.2, .74, -57.7), (-31.5, .78, -56.9), lin((.55, .42, .3))); box('wood', (-35.2, 0, -57.7), (-35.0, .74, -56.9), lin((.5, .38, .27)))
box('wood', (-31.7, 0, -57.7), (-31.5, .74, -56.9), lin((.5, .38, .27))); col_box((-35.2, 0, -57.7), (-31.5, .78, -56.9))
for x0, x1, h, c in ((-34.9, -34.1, .3, lin((.3, .3, .28))), (-33.9, -33.0, .26, lin((.45, .42, .35))), (-34.8, -33.2, .25, C['dark'])):
    y0 = .78 if h != .25 else 1.12
    box('paint', (x0, y0, -57.68), (x1, y0 + h, -57.3), c)
    for k in range(3): cyl('paint', .03, .03, .02, 8, lin((.85, .82, .7)), X((x0 + .15 + k * .2, y0 + h * .5, -57.29), 0, 90), caps=(True, True))
box('paint', (-34.9, 1.06, -57.72), (-33.1, 1.1, -57.3), lin((.4, .3, .22)))   # the shelf over the sets
rod('paint', (-32.6, .78, -57.2), (-32.55, 1.05, -57.15), .012, 4, C['dark']); cyl('paint', .03, .03, .07, 6, C['dark'], X((-32.55, 1.05, -57.15)))   # the microphone
prop('ochair', -33.3, -56.2, 90, tint_c=lin((.3, .3, .3)))
spec_note(-32.2, .78, -57.3, 0, 'radio')
kprop('cot', -35.35, -54.4, 90, tint_c=lin((.4, .42, .28))); kprop('shelf', -28.5, -56.5, 180)
box('paint', (-37.6, 0, -55.6), (-36.6, .75, -54.6), lin((.7, .55, .15)), col=True); rod('paint', (-36.8, .75, -55.4), (-36.8, 1.3, -55.4), .04, 5, C['dark'])   # the generator
tube('rubber', [(-36.6, .5, -55.1), (-36.3, .1, -55.1), (-36.05, .3, -55.1), (-36.0, 1.0, -55.1)], .02, 4, C['black'])
SPECIAL_SAFE.append((-28.6, -57.4, 90))
ceil_lamp(I4, -32, -55, 3.2)
MC = lin((.6, .6, .58))
LEGS = [(-26.2, -56.2), (-23.8, -56.2), (-23.8, -53.8), (-26.2, -53.8)]
for x, z in LEGS: rod('paint', (x, 0, z), (x, 9.38, z), .07, 6, MC); col_cbox(x, z, .3, 9.38, .3)
for i in range(4):
    (ax, az), (bx_, bz) = LEGS[i], LEGS[(i + 1) % 4]
    for y in (.3, 3.1, 5.9, 8.7): rod('paint', (ax, y, az), (bx_, y, bz), .03, 4, MC)
    if i == 2: continue   # the south face (the ladder's) has no diagonals
    for y0, y1 in ((.3, 3.1), (3.1, 5.9), (5.9, 8.7)): rod('paint', (ax, y0, az), (bx_, y1, bz), .025, 4, MC); rod('paint', (bx_, y0, bz), (ax, y1, az), .025, 4, MC)
box('paint', (-26.5, 9.38, -56.5), (-23.5, 9.5, -53.8), lin((.45, .46, .44)), col=True)
deck_rail(-26.5, -56.5, -23.5, -53.8, 9.5, gap=('s', -25, .8))
rod('paint', (-25, 9.5, -56.1), (-25, 20.5, -56.1), .07, 6, MC)
for x, z in ((-26.3, -56.4), (-23.7, -56.4), (-25, -54.6)): rod('paint', (x, 9.5, z), (-25, 15.5, -56.1), .03, 4, MC)
for y in (12, 15, 18): rod('paint', (-25.9, y, -56.1), (-24.1, y, -56.1), .025, 4, MC)
cyl('paint', .05, .65, .35, 12, lin((.85, .85, .82)), X((-25, 14, -56.1), 35, 90), caps=(False, True))
cyl('lampbulb', .1, .1, .15, 6, lin((1, .12, .06)), X((-25, 20.5, -56.1)), caps=(True, True))
for x, z in ((-26.2, -56.2), (-23.8, -56.2)): tube('rubber', sag((-25, 19, -56.1), (x, 9.5, z), .15, 6), .01, 3, C['black'])
tube('rubber', sag((-25, 17, -56.1), (-29, 3.3, -55), .6, 10), .012, 3, C['black'])   # the aerial lead down to the shack
ladder('mast', -25, -53.8, (0, 1), 9.5)
vantage('mast', (-25, 9.5, -54.7), (-26.5, -56.5, -23.5, -53.8))
ROOMS.append((-26.6, -56.6, -23.4, -53.4))
# -- the clinic (-33.5..-25 x 20..30.5): a desk at the front, three beds behind curtains
hut(I4, -33.5, 20, -25, 30.5, 3.6, {'e': [(1.75, 1.6, 'door'), (-2.75, 1.6, 'window')], 'w': [(-2, 1.2, 'door')], 'n': [(2, 1.4, 'window'), (-2, 1.4, 'window')],
    's': [(0, 1.6, 'window')]}, ('plaster', lin((.92, .93, .9)), lin((.6, .15, .12))), rb, floor_mat='tiles')
xf, W = face_xf(-33.5, 20, -25, 30.5, 'e')
box('paint', (.35, 2.55, 0), (3.15, 3.22, .1), lin((.95, .95, .93)), xf); text('CLINIC', .5, xf @ X((1.75, 2.885, .105)), C['red'], depth=.02)
box('paint', (-3.15, 2.75, 0), (-2.35, 2.95, .08), C['red'], xf); box('paint', (-2.85, 2.45, 0), (-2.65, 3.25, .08), C['red'], xf)
kprop('desk', -30.0, 20.65, -90, tint_c=lin((.85, .86, .84))); prop('ochair', -30.0, 21.55, 90, tint_c=lin((.3, .35, .4)))
spec_note(-29.9, .76, 20.45, 0, 'clinic')
kprop('shelf', -25.95, 20.47, -90)
for bx in (-32.4, -30.4, -28.4):
    f = X((bx, 0, 29.17), 90); place('bed', f, lin((.82, .86, .88))); col_box((-1.06, 0, -.5), (1.0, .62, .5), f)
    rod('paint', (bx + .7, 0, 28.6), (bx + .7, 1.85, 28.6), .015, 4, C['steel']); box('paint', (bx + .62, 1.55, 28.57), (bx + .78, 1.8, 28.63), lin((.85, .9, .95)))
for x in (-31.4, -29.4): box('paint', (x - .02, .15, 28.1), (x + .02, 2.0, 30.2), lin((.72, .84, .8))); rod('paint', (x, 2.05, 28.0), (x, 2.05, 30.25), .012, 4, C['steel'])
box('paint', (-29.5, .78, 25.2), (-27.6, .85, 25.8), lin((.9, .9, .88)))   # the gurney
for x, z in ((-29.4, 25.3), (-29.4, 25.7), (-27.7, 25.3), (-27.7, 25.7)): rod('paint', (x, .1, z), (x, .78, z), .015, 4, C['steel'])
for z in (26.4, 27.1): prop('chair', -33.0, z, 0)
SPECIAL_SAFE.append((-32.9, 25.2, -90))
ceil_lamp(I4, -29.25, 22.5, 3.6); ceil_lamp(I4, -29.25, 28.0, 3.6)
# -- the feed silo at (-21.8, 54.5) with a caged ladder, and its lean-to
SX, SZ = -21.8, 54.5
cyl('tin', 2.4, 2.4, 12, 20, lin((.74, .75, .72)), X((SX, 0, SZ)), caps=(False, False))
for y in (3, 6, 9): cyl('tin', 2.44, 2.44, .1, 20, lin((.55, .55, .52)), X((SX, y, SZ)), caps=(False, False))
cyl('concrete', 2.4, 2.4, .15, 20, lin((.62, .62, .6)), X((SX, 11.85, SZ)), caps=(False, True))
cyl('tin', .45, .12, .55, 10, lin((.55, .55, .52)), X((SX + 1.1, 12, SZ + .7)), caps=(False, True))
box('paint', (SX - .35, 12, SZ - 1.4), (SX + .35, 12.08, SZ - .7), C['dark'])   # the hatch
text_on_cylinder('FALLOW FEED', .95, (SX, 0, SZ), 2.4, math.atan2(-SX, -SZ), 7.4, C['red'], .04)
for k in range(12):
    am = 2 * math.pi * (k + .5) / 12; w = 2 * 2.45 * math.sin(math.pi / 12) + .05
    col_box((-.175, 0, -w / 2), (.175, 12, w / 2), X((SX + math.cos(am) * 2.275, 0, SZ + math.sin(am) * 2.275), -math.degrees(am)))
for yw in (0, 45): col_box((-1.5, 11.85, -1.5), (1.5, 12, 1.5), X((SX, 0, SZ), yw))
for k in range(16):
    a0, a1 = math.radians(k * 22.5 + 11.25), math.radians(k * 22.5 + 33.75)
    if abs(math.degrees(a0) - 168.75) < 1: continue   # the gap over the ladder (west)
    pa, pb = (SX + math.cos(a0) * 2.3, SZ + math.sin(a0) * 2.3), (SX + math.cos(a1) * 2.3, SZ + math.sin(a1) * 2.3)
    rod('paint', (pa[0], 12, pa[1]), (pa[0], 13.0, pa[1]), .025, 4, RAILC)
    if abs(math.degrees(a1) - 168.75) < 1: rod('paint', (pb[0], 12, pb[1]), (pb[0], 13.0, pb[1]), .025, 4, RAILC)
    for yy in (13.0, 12.5): rod('paint', (pa[0], yy, pa[1]), (pb[0], yy, pb[1]), .022, 4, RAILC)
    col_box((0, 12, -.08), (math.hypot(pb[0] - pa[0], pb[1] - pa[1]), 13.05, .08), X((pa[0], 0, pa[1]), math.degrees(math.atan2(-(pb[1] - pa[1]), pb[0] - pa[0]))))
ladder('silo', SX - 2.4, SZ, (-1, 0), 12, cage=True)
vantage('silo', (SX - .6, 12, SZ), (SX - 2.4, SZ - 2.4, SX + 2.4, SZ + 2.4))
ROOMS.append((SX - 2.9, SZ - 2.9, SX + 2.9, SZ + 2.9))
for x, z in ((-23.6, 49.6), (-20.0, 49.6), (-23.6, 51.8), (-20.0, 51.8)):
    rod('wood', (x, 0, z), (x, 2.2 if z < 50 else 2.6, z), .07, 6, lin((.5, .4, .3))); col_cbox(x, z, .14, 2.2, .14)
poly('tin', [(-23.8, 2.2, 49.4), (-19.8, 2.2, 49.4), (-19.8, 2.62, 52.0), (-23.8, 2.62, 52.0)], lin((.6, .5, .42)), hint=(0, 1, -.15))
poly('tin', [(-23.8, 2.18, 49.4), (-23.8, 2.6, 52.0), (-19.8, 2.6, 52.0), (-19.8, 2.18, 49.4)], lin((.45, .38, .32)), hint=(0, -1, .15))
for k, (x, z, yw) in enumerate(((-23.0, 50.4, 10), (-22.4, 50.3, 70), (-22.7, 51.1, 140), (-21.0, 51.2, 30))): prop('sack%d' % (k & 1), x, z, yw)
prop('sack1', -22.7, 50.4, 40, y=.55)
ROOMS.append((-24.0, 49.2, -19.6, 52.2))
# -- the water tower's ladder (its railing gap is on the west), strutted to the legs
ladder('tower', TX0 - 3.9, TZ0, (-1, 0), 11.03)
for yb in (3.1, 5.9, 8.7):
    k = 2.5 - .6 * yb / 11
    for sz in (-1, 1): rod('paint', (TX0 - 3.9, yb, TZ0 + sz * .25), (TX0 - k, yb, TZ0 + sz * k), .035, 4, lin((.45, .5, .48)))
vantage('tower', (TX0 - 3.4, 11.03, TZ0), (TX0 - 3.95, TZ0 - 3.95, TX0 + 3.95, TZ0 + 3.95))
# -- the new buildings against everything placed before them
_nbo = []
def _bbx(P): return (min(p[0] for p in P), min(p[2] for p in P), max(p[0] for p in P), max(p[2] for p in P), min(p[1] for p in P), max(p[1] for p in P))
def _bbq(q, y0, y1): return (min(p[0] for p in q), min(p[1] for p in q), max(p[0] for p in q), max(p[1] for p in q), y0, y1)
_prev = [b for b in [_bbx(P) for P in COL[TOWNCOL0:NB0]] + [_bbq(q, y0, y1) for _, q, y0, y1 in PLACED[:NBP0]] if b[5] > .3 and b[4] < 2]
for a in [_bbx(P) for P in COL[NB0:]] + [_bbq(q, y0, y1) for _, q, y0, y1 in PLACED[NBP0:]]:
    if a[5] < .3 or a[4] >= 2: continue
    for b in _prev:
        if a[0] < b[2] - .1 and b[0] < a[2] - .1 and a[1] < b[3] - .1 and b[1] < a[3] - .1: _nbo.append((tuple(round(v, 1) for v in a[:4]), tuple(round(v, 1) for v in b[:4]))); break
print('NEWBLD overlaps with what was there: %d' % len(_nbo), _nbo[:12])

# =====================================================================================================================
# the barricade ring: mixed scrap (sheets, pallets, doors, plywood, tyres) on I-beam posts, with gaps
# =====================================================================================================================
GAP = 6.0   # R (118) is set with the town
SHEETS = [lin(c) for c in ((.72, .74, .76), (.6, .32, .22), (.42, .55, .66), (.5, .6, .44), (.8, .76, .6), (.7, .7, .7))]
def scrap_piece(xf, w, h, kind, r):
    if kind == 'sheet':
        box('tin', (0, 0, -.03), (w, h, .03), r.choice(SHEETS), xf)
    elif kind == 'rusty':
        box('rust', (0, 0, -.03), (w, h, .03), WHITE, xf)
    elif kind == 'ply':
        box('wood', (0, 0, -.04), (w, h, .04), lin((.92, .82, .66)), xf)
        if r.random() < .5: text(r.choice(('KEEP OUT', 'NO ENTRY', 'STAY OUT', 'DANGER')), .3, xf @ X((w / 2, h * .6, .045)), lin((.6, .1, .08)), .01, 'flat')
    elif kind == 'pallet':   # pallets stood on end: slats in front, three bearers across
        c = lin((.85, .74, .6)); n = max(1, int(h / 1.2))
        for k in range(n):
            y0 = k * 1.2; box('wood', (0, y0, -.07), (w, y0 + 1.15, -.04), c, xf)
            for v in (.1, .57, 1.05): box('wood', (0, y0 + v - .05, -.04), (w, y0 + v + .05, .06), tint(c, .8), xf)
    elif kind == 'door':   # a car door: panel, window frame
        c = r.choice([C['red'], C['blue'], C['cream'], C['teal']])
        box('paint', (0, 0, -.05), (w, h * .55, .05), c, xf)
        box('paint', (0, h * .55, -.05), (.08, h * .9, .05), c, xf); box('paint', (w - .08, h * .55, -.05), (w, h * .9, .05), c, xf)
        box('paint', (0, h * .9 - .08, -.05), (w, h * .9, .05), c, xf); box('glass', (.08, h * .55, -.01), (w - .08, h * .9 - .08, .01), C['glass'], xf)
    elif kind == 'tyres':
        n = int(h / .26)
        for k in range(n): tyre(xf @ X((w / 2, k * .25, 0)))
def barricade_run(axis, fixed, a, b, r):
    """One straight run of the ring, from a to b along its axis. Two layers so neither side shows a hole."""
    def W(u, w): return (u, fixed + w) if axis == 'x' else (fixed + w, u)
    yaw = 0 if axis == 'x' else 90
    for layer, w in ((0, -.22), (1, .22)):
        u = a
        while u < b - .05:
            wd = min(b - u, r.uniform(1.1, 2.4)); h = r.uniform(3.0, 4.3) if layer == 0 else r.uniform(2.4, 4.0)
            kind = r.choices(['sheet', 'rusty', 'ply', 'pallet', 'door', 'tyres'], [5, 3, 2, 2, .8, .3])[0]
            if kind == 'tyres': wd = .8; h = min(h, 2.4)
            if kind == 'door': wd = min(wd, 1.2); h = min(h, 1.5)
            x, z = W(u, w)
            xf = X((x, 0, z), yaw, pitch=r.uniform(-5, 5), roll=r.uniform(-3, 3))
            if kind == 'door': xf = X((x, r.choice((0, 1.4)), z), yaw, roll=r.uniform(-5, 5))
            scrap_piece(xf, wd + .12, h, kind, r)
            u += wd
    k = a; inside = -1 if fixed > 0 else 1
    while k <= b:   # I-beam posts, most propped from inside by a timber brace (drawn later, clear of the piles)
        x, z = W(k, 0)
        cbox('rust', x, z, .22, 4.6 + r.uniform(-.3, .3), .22, yaw=yaw)
        if r.random() < .4: BRACES.append((axis, fixed, k + r.uniform(-.3, .3), inside, r.uniform(2.4, 3.1), r.uniform(1.5, 2.0)))
        k += r.uniform(2.6, 3.4)
    u = a + 1
    while u < b - 3:   # stretches of sandbags along the inside foot
        if r.random() < .08: BAGRUNS.append((axis, fixed, u, min(b - .5, u + r.uniform(2.5, 4.5)), inside))
        u += 4.5
    # a base of jersey-ish blocks and sandbags here and there
    p0, p1 = W(a, -.45), W(b, .45)
    col_box((min(p0[0], p1[0]), 0, min(p0[1], p1[1])), (max(p0[0], p1[0]), 4.3, max(p0[1], p1[1])))
BRACES, BAGRUNS = [], []
road_gaps = [(0, GAP)]; field = {'n': -66, 's': 66, 'w': 66, 'e': -66}   # the ring streets' open ends (the other ends are blocked)
rr = random.Random(21)
for side, axis, fixed in [('n', 'x', -R), ('s', 'x', R), ('w', 'z', -R), ('e', 'z', R)]:
    gaps = sorted(road_gaps + [(field[side], 5.0)])
    cur = -R - .4
    for c, w in gaps:
        barricade_run(axis, fixed, cur, c - w / 2 - .35, rr); cur = c + w / 2 + .35
    barricade_run(axis, fixed, cur, R + .4, rr)
    for c, w in gaps:   # posts either side of each gap, and a player-only wall across it
        for s in (-1, 1):
            p = c + s * (w / 2 + .3)
            x, z = (p, fixed) if axis == 'x' else (fixed, p)
            cbox('rust', x, z, .6, 4.6, .6, yaw=0, col=True)
            cbox('hazard', x, z, .64, .3, .64, y0=3.9)
        if axis == 'x': CLIP.append(corners((c - w / 2, 0, fixed - .1), (c + w / 2, 4, fixed + .1)))
        else: CLIP.append(corners((fixed - .1, 0, c - w / 2), (fixed + .1, 4, c + w / 2)))

# =====================================================================================================================
# gathering spots (piles.json; the Shelter mod draws and refills them: mods/shelter/gather.js)
# (x, z, kind) in metres: scrap = small heap, wreck = big heap, crate = Parts, fuel = a can. The inner ones are picked
# clean first: from night 2 the mod refills only spots further out than the night before.
# =====================================================================================================================
PILES = [
    # by the square and along the roads
    (6.5, -27, 'scrap'), (-6, 31, 'scrap'), (29, 6.5, 'scrap'), (-27, -6, 'scrap'), (-14, -44, 'scrap'), (14, 46, 'scrap'),
    # the market (NE)
    (40, -33, 'crate'), (46.5, -49, 'crate'), (27.5, -50, 'scrap'), (36, -38.5, 'scrap'),
    # the gas station (NW)
    (-33, -28, 'fuel'), (-47, -47.5, 'fuel'), (-36, -16.5, 'scrap'), (-24.5, -39, 'scrap'), (-53, -50.8, 'crate'),
    # the houses (SW)
    (-51, 34, 'scrap'), (-43.5, 31, 'crate'), (-28, 44, 'crate'), (-50, 47, 'scrap'), (-36.5, 43.5, 'fuel'),
    # the depot (SE)
    (44, 43.5, 'crate'), (30, 39.5, 'crate'), (45.5, 39, 'fuel'), (24, 21.5, 'scrap'), (57, 49, 'crate'),
    # big wrecks against the town wall
    (59, -24, 'wreck'), (-60.4, 24.6, 'wreck'), (21.5, -58, 'wreck'), (-14, 55.5, 'wreck'), (55.5, 22, 'fuel'),
] + NPILES
# ---- markers (as make-shelter-map.py) -----------------------------------------------------------------------------
markers = [('PLAYER_SPAWN', (0, 0, 7), 90)]
for side, (x, z) in {'n': (0, -124), 's': (0, 124), 'w': (-124, 0), 'e': (124, 0), 'nf': (-66, -124), 'sf': (66, 124), 'wf': (-124, 66), 'ef': (124, -66)}.items():
    markers.append(('ZSPAWN_start_' + side, (x, 0, z), 0, {'walk': True}))
TOWN = [(37, -24), (-38, -40), (-44, 30), (35, 26.5), (14, -46), (-12, 50), (41, -14), (-52, 4)] + NTOWN
for i, (x, z) in enumerate(TOWN): markers.append((f'ZSPAWN_town_{i}', (x, 0, z), 0))
lights = [(f'LAMP_{i}', (x, 5.2, z), (1, .78, .5), 60) for i, (x, z) in enumerate(LAMPS)]
lights += [('LAMP_market', (37, 4, -41), (.85, .9, 1), 45), ('LAMP_depot', (38, 5.2, 40), (1, .7, .45), 45), ('LAMP_station', (-38, 4.3, -28), (.85, 1, .9), 40)]

# ---- junk heaped against the inside of the wall, and the overgrowth ----------------------------------------------------
KEEP_CLEAR = [(x, z, 4.5 if k == 'wreck' else 3.0) for x, z, k in PILES] + [(x, z, 3) for x, z in TOWN]
def clear(x, z, extra=0): return all(math.hypot(x - a, z - b) > r + extra for a, b, r in KEEP_CLEAR)
jr = random.Random(5)
def in_rooms(x, z, pad=0): return any(a - pad <= x <= c + pad and b - pad <= z <= d + pad for a, b, c, d in ROOMS)
for k in range(-112, 113, 8):
    for side in range(4):
        if abs(k) < 6 or abs(abs(k) - RING) < 6: continue
        x, z = [(k, -R + 1.6), (k, R - 1.6), (-R + 1.6, k), (R - 1.6, k)][side]
        if not clear(x, z) or in_rooms(x, z, 1.6) or inside_col(x, z, pad=1.4): continue   # only where the lanes and yards meet the wall
        yaw = 0 if side < 2 else 90; xf = X((x, 0, z), yaw + jr.uniform(-15, 15))
        kind = jr.choice(['drums', 'tyres', 'sheets', 'crates'])
        if kind == 'drums':
            for i in range(jr.randint(0, 1)): barrel(*xf.p((jr.uniform(-1, 1), 0, jr.uniform(-.4, .4)))[::2], col=False, color=jr.choice([WHITE, C['blue'], C['red']]), mat=jr.choice(['rust', 'paint']))
        elif kind == 'tyres':
            for i in range(jr.randint(3, 6)): tyre(xf @ X((jr.uniform(-.8, .8), .24 * (i % 3), jr.uniform(-.3, .3))))
        elif kind == 'sheets':
            for i in range(3): box('tin', (-1, 0, -.03), (1, 1.6, .03), jr.choice(SHEETS), xf @ X((jr.uniform(-.4, .4), 0, .3 + i * .1), pitch=-25 - i * 8))
        else:
            crate(*xf.p((-.5, 0, 0))[::2], s=.9, col=False); crate(*xf.p((.5, 0, .1))[::2], s=.8, col=False, yaw=20)
        col_box((-1.3, 0, -.55), (1.3, 1.2, .75), xf)
def wpt(axis, fixed, u, w, y=0): return (u, y, fixed + w) if axis == 'x' else (fixed + w, y, u)
braces = bags = 0
for axis, fixed, u, inside, top, reach in BRACES:   # a raking timber prop: from high on the wall's inside face to a foot block on the ground
    hi, lo = wpt(axis, fixed, u, inside * .32, top), wpt(axis, fixed, u, inside * (.32 + reach), .06)
    if not clear(lo[0], lo[2], .3) or in_rooms(lo[0], lo[2], .4) or inside_col(lo[0], lo[2], pad=.3) or abs(abs(u) - RING) < 4: continue
    c = lin((.58, .48, .38) if braces % 3 else (.5, .42, .34))
    rod('wood', hi, lo, .07, 4, c); cbox('wood', lo[0], lo[2], .3, .12, .3, yaw=0 if axis == 'x' else 90, color=tint(c, .85))
    braces += 1
br = random.Random(31)
for axis, fixed, u0, u1, inside in BAGRUNS:   # two courses of sandbags, staggered, against the inside foot
    m0, m1 = wpt(axis, fixed, u0, inside * .65), wpt(axis, fixed, u1, inside * .65)
    if not (clear(m0[0], m0[2], .5) and clear(m1[0], m1[2], .5)) or any(in_rooms(m[0], m[2], .5) or inside_col(m[0], m[2], pad=.3) for m in (m0, m1, centroid([m0, m1]))): continue
    yaw = 0 if axis == 'x' else 90
    for layer in range(2):
        u = u0 + layer * .3
        while u + .6 <= u1 - layer * .3:
            x, _, z = wpt(axis, fixed, u + .3, inside * (.62 - layer * .04) + br.uniform(-.03, .03))
            place('sandbag', X((x, layer * .15, z), yaw + br.uniform(-6, 6))); bags += 1; u += .62
    lo, hi = wpt(axis, fixed, u0, inside * .45), wpt(axis, fixed, u1, inside * .8, .32)
    col_box((min(lo[0], hi[0]), 0, min(lo[2], hi[2])), (max(lo[0], hi[0]), .32, max(lo[2], hi[2])))
print('wall braces', braces, 'sandbags', bags)
# ploughed fields outside the wall (zombies come in along the roads and the field gaps, so the corners are free)
FIELDS = [(142, 144, 8, 30, 34), (-144, 142, -12, 32, 30), (143, -143, -6, 28, 32), (-142, -144, 14, 30, 30)]   # in the corners outside the barricade
def in_field(x, z, pad=2):
    for cx, cz, yw, w, d in FIELDS:
        a = math.radians(-yw); dx, dz = x - cx, z - cz
        lx, lz = dx * math.cos(a) + dz * math.sin(a), -dx * math.sin(a) + dz * math.cos(a)   # rotate into the field's frame
        if abs(lx) < w / 2 + pad and abs(lz) < d / 2 + pad: return True
    return False
for fi, (cx, cz, yw, w, d) in enumerate(FIELDS):   # furrows across the field's width, ridges along its depth, a few ragged ends
    xf = X((cx, 0, cz), yw); fr = random.Random(50 + fi); pitch = .9; n = int(w / pitch)
    for i in range(n):
        u = -w / 2 + i * pitch; e0, e1 = fr.uniform(-.6, .4), fr.uniform(-.4, .6)
        segs = [(-d / 2 + e0) + (d + e1 - e0) * k / 4 for k in range(5)]
        for k in range(4):
            v0, v1 = segs[k], segs[k + 1]
            for (a0, y0), (a1, y1), shade in (((u, -.03), (u + pitch / 2, .16), 1.0), ((u + pitch / 2, .16), (u + pitch, -.03), .78)):
                q = [xf.p(p) for p in ((a0, y0, v0), (a1, y1, v0), (a1, y1, v1), (a0, y0, v1))]
                q = [(p[0], p[1] + max(0, far_h(p[0], p[2]) + .06), p[2]) for p in q]   # on the far land's rise
                nx = -(y1 - y0) / (a1 - a0); nn = xf.n(nrm((nx, 1, 0)))
                g = fr.uniform(.92, 1.06); c = lin((.9 * shade * g, .76 * shade * g, .6 * shade * g))
                poly('dirt', q, c, hint=(0, 1, 0), normals=[nn] * 4)
tr = random.Random(9)
for i in range(70):   # trees in the fields outside the wall
    for _ in range(20):
        a = tr.uniform(0, 2 * math.pi); d = tr.uniform(124, 165); x, z = math.cos(a) * d, math.sin(a) * d
        if abs(x) > 9 and abs(z) > 9 and min(abs(abs(x) - RING), abs(abs(z) - RING)) > 7 and max(abs(x), abs(z)) > R + 5 and not in_field(x, z) and all(math.hypot(x - m[1][0], z - m[1][2]) > 6 for m in markers): break
    tree(x, z, tr.uniform(6, 10), seed=100 + i, col=False, y0=max(0, far_h(x, z)))
for i in range(16):   # windbreaks of trees further out, the horizon's tree line
    a = 2 * math.pi * (i + tr.uniform(-.3, .3)) / 16; d = tr.uniform(180, 240)
    for k in range(tr.randint(3, 6)):
        x, z = math.cos(a) * d + tr.uniform(-12, 12), math.sin(a) * d + tr.uniform(-12, 12)
        if abs(x) > 9 and abs(z) > 9: tree(x, z, tr.uniform(9, 14), seed=300 + i * 10 + k, col=False, y0=max(0, far_h(x, z)))
for i in range(12):   # hay bales
    a = tr.uniform(0, 2 * math.pi); d = tr.uniform(126, 150); x, z = math.cos(a) * d, math.sin(a) * d
    if abs(x) < 9 or abs(z) < 9 or max(abs(x), abs(z)) < R + 5 or min(abs(abs(x) - RING), abs(abs(z) - RING)) < 7 or in_field(x, z) or max(abs(x), abs(z)) > GROUND - 2: continue   # outside the wall's square (a radius alone put trees and bales in the gas station's shop on the diagonals)
    if i % 3 == 2:   # a short stack of square bales
        y0 = tr.uniform(0, 360)
        for k, (u, w, h) in enumerate(((-.52, 0, 0), (.52, 0, 0), (0, .05, .42))): prop('balesq', *X((x, 0, z), y0).p((u, h, w))[::2], yaw=y0 + tr.uniform(-6, 6), y=h)
    else: prop('bale', x, z, tr.uniform(0, 180))
gr = random.Random(13)
tufts = 0
for i in range(3200):
    x, z = gr.uniform(-125, 125), gr.uniform(-125, 125)
    if max(abs(x), abs(z)) < 21 and min(abs(abs(x) - 20), abs(abs(z) - 20)) > .8: continue   # the square stays clean (a few at its edge)
    if abs(x) < 5.4 or abs(z) < 5.4 or abs(abs(x) - RING) < 3.7 or abs(abs(z) - RING) < 3.7: continue   # not on the roads
    if max(abs(x), abs(z)) > RING + 3 and max(abs(x), abs(z)) < R - .5 and not gr.random() < .5: continue   # fewer in the town's outer band (yards and lanes)
    if any(a <= x <= c and b <= z <= d for a, b, c, d in ROOMS): continue   # not indoors
    near_wall = abs(abs(x) - R) < 2.5 or abs(abs(z) - R) < 2.5
    edge = min(abs(abs(x) - 6.5), abs(abs(z) - 6.5)) < 1.5
    if not (near_wall or edge or gr.random() < .25): continue
    grass_tuft(x, z, gr.uniform(.7, 1.4), seed=i, color=lin((1, gr.uniform(.85, 1), gr.uniform(.7, .9)))); tufts += 1

# ---- the lots: ragged blobs of grass over the bare dirt, weed clumps, a few gravel spills --------------------------
def blob(mat, cx, cz, r, y, color, rng, n=11):
    """An irregular round patch (a fan of triangles), radius r with a noisy edge."""
    ph = [rng.uniform(0, 6.28) for _ in range(3)]
    ring = [(cx + math.cos(a) * rr, y, cz + math.sin(a) * rr) for a, rr in
            ((2 * math.pi * i / n, r * (.78 + .14 * math.sin(3 * 2 * math.pi * i / n + ph[0]) + .1 * math.sin(5 * 2 * math.pi * i / n + ph[1]) + rng.uniform(-.06, .06))) for i in range(n))]
    for i in range(n): poly(mat, [(cx, y, cz), ring[i], ring[(i + 1) % n]], color, hint=(0, 1, 0))
lr = random.Random(777); LOTS = [0, 0]
def on_road(x, z, m=.6): return abs(x) < 5 + m or abs(z) < 5 + m or abs(abs(x) - RING) < RW + m + .3 or abs(abs(z) - RING) < RW + m + .3
for i in range(400):   # clumps of overlapping patches (each later one a hair higher, so they never fight)
    cx_, cz_ = lr.uniform(-R + 1, R - 1), lr.uniform(-R + 1, R - 1)
    if max(abs(cx_), abs(cz_)) < 22 or LOTS[0] >= 700: continue
    straw = lr.random() < .25
    for j in range(lr.randint(3, 9)):
        x, z, r = cx_ + lr.uniform(-6, 6), cz_ + lr.uniform(-6, 6), lr.uniform(1.4, 4.6)
        if max(abs(x), abs(z)) < 22 or on_road(x, z, r) or in_rooms(x, z, r + .3): continue
        g = lr.random(); c = lin((1, .9, .64)) if straw else lin((.85 + .15 * g, .9 + .1 * g, .62 + .15 * g))   # green-gold, some straw
        blob('grass', x, z, r, -.034 + .0012 * j, c, lr); LOTS[0] += 1
        for k in range(lr.randint(1, 3)):   # weeds in the patch
            a, d = lr.uniform(0, 6.28), r * math.sqrt(lr.random()) * .8
            tx_, tz_ = x + math.cos(a) * d, z + math.sin(a) * d
            if not in_rooms(tx_, tz_, .3): grass_tuft(tx_, tz_, lr.uniform(.5, 1.1), seed=i * 13 + j * 5 + k, color=lin((1, lr.uniform(.85, 1), lr.uniform(.7, .9)))); LOTS[1] += 1
print(f'LOTS: {LOTS[0]} grass patches, {LOTS[1]} weeds in them')

# ---- the prop kit round town: signs, hydrants, cones, sandbag nests, propane, AC units, transformers, tarps, rubble ---
def ok(x, z, r=1.0): return clear(x, z, r)
for x, z, yaw, kind in [(-6.0, 115.5, 0, 'town'), (6.0, -115.5, 180, 'town'), (-6.3, -22, 180, 'stop'), (6.3, 22, 0, 'stop'), (22, -6.3, 90, 'stop'),
                        (-22, 6.3, -90, 'stop'), (6.3, -46, 180, 'yield'), (-46, -6.3, -90, 'yield'), (-6.3, 44, 0, 'speed'), (48, 6.3, 90, 'speed')]:
    if kind != 'town': yaw += 180   # the road signs face the square, where the players are; the town signs the gates
    if ok(x, z, .3): prop('sign_' + kind, x, z, yaw + rng.uniform(-4, 4), col=(.12, 2.5, .12))
for x, z in [(-6.4, 26), (6.4, -38), (40, 6.4), (-38, -6.4)]:
    if ok(x, z, .4): prop('hydrant', x, z, rng.uniform(0, 90), col=(.34, .82, .34))
for x, z, tip in [(-4.6, -42.8, 0), (-3.3, -42.6, 0), (-4.6, -45.3, 0), (-3.3, -45.4, 1), (-3.4, 30.9, 0), (-4.3, 31.1, 0), (-3.3, 37.2, 1), (-4.3, 37.4, 0), (55, -4.2, 0), (57, -3.6, 1)]:
    if tip: place('cone', X((x, .16, z), rng.uniform(0, 360), roll=90 + rng.uniform(-8, 8)) @ X((0, -.3, 0)))
    else: prop('cone', x, z, rng.uniform(0, 90))
def sandbag_nest(cx, cz, rad=1.9, layers=4):
    """A ring of sandbags open towards the square."""
    face = math.atan2(cz, cx)   # outwards (away from the square)
    n = 8
    for L in range(layers):
        for i in range(n - (L & 1)):
            a = face + math.radians(-75 + 150 * (i + .5 * (L & 1)) / (n - 1))
            x, z = cx + math.cos(a) * rad, cz + math.sin(a) * rad
            prop('sandbag', x, z, -math.degrees(a) + 90 + rng.uniform(-6, 6), y=L * .15, shade=lin((rng.uniform(.9, 1),) * 3))
            if L == 0: col_box((-.31, 0, -.17), (.31, .48, .17), X((x, 0, z), -math.degrees(a) + 90))
for cx, cz in [(-15, -28), (28, 15), (-28, 15), (15, -28)]:
    if ok(cx, cz, 2.2) and not in_rooms(cx, cz, 2.2): sandbag_nest(cx, cz)
# propane cage on the side of the gas station shop
for k in range(5): prop('propane', -40.95, -55.2 + k * .38, rng.uniform(0, 360), tint_c=lin(rng.choice(((.92, .92, .9), (.92, .92, .9), (.75, .2, .14)))))
for lo, hi in [((-41.25, 0, -55.5), (-40.65, .04, -53.45)), ((-41.25, 1.25, -55.5), (-40.65, 1.29, -53.45))]: box('paint', lo, hi, C['steel'])
for x in (-41.25, -40.65):
    for z in (-55.5, -53.45): box('paint', (x - .02, 0, z - .02), (x + .02, 1.29, z + .02), C['steel'])
col_box((-41.3, 0, -55.55), (-40.6, 1.3, -53.4))
# AC units: on the shop roof, behind the market, beside the house
for x, z, y, yaw in [(-45, -53, 3.65, 180), (-52, -47.5, 3.65, 90), (27, -53.25, 0, 0), (33, -53.25, 0, 0), (-39.45, 30, 0, -90)]:
    prop('ac', x, z, yaw, y=y, col=(.82, .64, .62) if y == 0 else None)
# transformers hung on two poles
for x, z, dx, dz in [(7, 50, 1, 0), (-50, -7, 0, -1)]:
    place('transformer', X((x + dx * .52, 5.6, z + dz * .52), rng.uniform(0, 90)))
    box('paint', (min(x, x + dx * .55) - .05, 5.52, min(z, z + dz * .55) - .05), (max(x, x + dx * .55) + .05, 5.6, max(z, z + dz * .55) + .05), C['dark'])   # the bracket
# tarps over heaps, rubble mounds, cartons, bags
for name, x, z, yaw in [('tarp0', -45, 44, 20), ('tarp1', 54.5, 40, 80), ('tarp2', -27, -45, -15), ('rubble0', 47.6, -26.4, 30), ('rubble1', 40.4, -26.6, 110), ('rubble0', -18, 58.5, 0)]:
    tc = {'tarp0': (.25, .4, .62), 'tarp1': (.36, .46, .3), 'tarp2': (.62, .48, .3)}.get(name, (1, 1, 1))   # blue, olive, brown
    if ok(x, z, 1.4): prop(name, x, z, yaw, tint_c=lin(tc), col=(2.0, .55, 1.6) if name.startswith('rubble') else (2.4, .7, 1.7))
for x, z, y, yaw, s in [(28, 33, 0, 5, 1), (28.65, 33.1, 0, -8, 1), (28.3, 33.05, .42, 12, .95), (28.2, 33.75, 0, 80, 1), (-44, -54.6, 0, 3, 1), (-44.7, -54.7, 0, 18, .9), (-44.3, -54.6, .42, -6, .85)]:
    prop('carton', x, z, yaw, y=y, s=s)
col_box((27.6, 0, 32.7), (29.1, .85, 34.1)); col_box((-45.1, 0, -55), (-43.6, .8, -54.2))
for x, z in [(-41.5, 25.2), (-42.3, 24.9), (-41.9, 24.4), (-40.6, -42.6), (-41.2, -43.2)]: prop('bag%d' % (int(x * z) & 1), x, z, rng.uniform(0, 360))
# barbed wire coiled along the ring's top either side of the road gaps
for side, axis, fixed in [('n', 'x', -R), ('s', 'x', R), ('w', 'z', -R), ('e', 'z', R)]:
    for u in (-12.4, -6.4, 6.4, 12.4):
        x, z = (u, fixed) if axis == 'x' else (fixed, u)
        place('wire', X((x, 4.05, z), 0 if axis == 'x' else 90))
# ground: a gravel depot yard, lawns round the houses
patch('gravel', 18, 9, 61, 28.5, -.02, seed=71)
patch('grass', -61, 50, -36, 61, -.02, seed=72, color=lin((.8, .8, .62))); patch('grass', -36, 22, -8, 32, -.02, seed=73, color=lin((.8, .8, .62)))

# ---- the shells' side and back walls: windows, downpipes, meters and AC units where no neighbour stands against them ----
SKIPF = []
SIGNL = TX.sign_layout(); SIGNN = [k for k in TX.SIGNS if k in SIGNL]; SIGNED, SIGNP, NPOST = [], [], [0]
def ghost(xf, name, u, y, w, h):   # a faded painted ad flat on a wall (centre u, bottom y)
    u0, v0, u1, v1, _ = SIGNL[name]; r = spot_rng(xf, u, y); c = tuple(r.uniform(.72, .86) for _ in range(3))
    poly('signat', [(u - w / 2, y, .014), (u + w / 2, y, .014), (u + w / 2, y + h, .014), (u - w / 2, y + h, .014)], c, xf, hint=(0, 0, 1), uvs=[(u0, v1), (u1, v1), (u1, v0), (u0, v0)])
def poster(xf, u, y, rs):   # a paper poster, a little crooked, a little proud of the wall
    k = 'post%d' % rs.randrange(6)
    if k not in SIGNL: return
    u0, v0, u1, v1, asp = SIGNL[k]; h = rs.uniform(.6, .72); w = h * asp; a = math.radians(rs.uniform(-5, 5)); ca, sa = math.cos(a), math.sin(a); z = .02 + rs.uniform(0, .004)
    pts = [(u + x * ca - yy * sa, y + h / 2 + x * sa + yy * ca, z) for x, yy in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))]
    c = tuple(rs.uniform(.78, .95) for _ in range(3)); poly('signat', pts, c, xf, hint=(0, 0, 1), uvs=[(u0, v1), (u1, v1), (u1, v0), (u0, v0)])
def dress_sides():
    nw = 0
    for Q, x0, z0, x1, z1, f, h, (mat, wc, tc), roof, k in SIDES:
        rs = random.Random(9000 + k); stone = lin((.8, .77, .72)) if mat == 'brick' else None; bad = rs.random()
        def wk(): r = rs.random(); return 'boarded' if r < bad * .45 else 'broken' if r < bad * .7 else 'glass'
        along = 'x' if f in 'ns' else 'z'
        for g in 'nsew':
            if g == f: continue
            fx, W = face_xf(x0, z0, x1, z1, g); xf = Q @ fx
            if W < 3: continue
            def free(u, out=.7): p = xf.p((u, 1, out)); return not in_rooms(p[0], p[2])
            if not any(free(u) for u in (-W / 2 + .5, 0, W / 2 - .5)): SKIPF.append([round(v, 1) for v in xf.p((0, 1, .7))]); continue   # against a neighbour
            n = max(1, int((W - 1.2) / 3.4)); slots = [-W / 2 + W * (i + .5) / n for i in range(n)]
            up = max(0, int((h - 3.6 + .01) // 3.0)); eave = roof != 'flat' and (g in 'ns') == (along == 'x')
            sg = None   # a painted ad over the upper floors of a tall brick or plaster side wall
            if SIGNL and len(SIGNED) < 12 and mat in ('brick', 'plaster') and h >= 6.5 and W >= 6 and rs.random() < .2:   # 3 of each at most
                name = SIGNN[len(SIGNED) % len(SIGNN)]; sw = min(W - 1.4, 9.0); sh = min(sw / SIGNL[name][4], h - 4.2); sw = sh * SIGNL[name][4]
                if all(free(u) for u in (-sw / 2, 0, sw / 2)):
                    top = h - (.6 if roof == 'flat' else .4); sg = (-sw / 2 - .4, sw / 2 + .4, top - sh - .3)
                    ghost(xf, name, 0, top - sh, sw, sh); SIGNED.append(name); SIGNP.append((name, [round(v, 1) for v in xf.p((0, top - sh / 2, 0))], [round(v, 2) for v in (xf.p((0, 0, 1))[0] - xf.p((0, 0, 0))[0], xf.p((0, 0, 1))[2] - xf.p((0, 0, 0))[2])]))
            for u in slots:
                if not free(u): continue
                if rs.random() < .6: win(xf, u, 1.0, 1.1, 1.35, wk(), tc, stone); nw += 1
                for st_ in range(up):
                    y = 3.6 + st_ * 3.0 + .75
                    if sg and sg[0] < u + .7 and u - .7 < sg[1] and y + 1.6 > sg[2]: continue   # under the painted ad
                    if rs.random() < .8: win(xf, u, y, 1.1, 1.4, wk(), tc, stone); nw += 1
            if rs.random() < .4:   # posters pasted between the ground-floor windows
                gaps = [-W / 2 + W * i / n for i in range(n + 1)]; rs.shuffle(gaps)
                for u in gaps[:rs.randint(1, 3)]:
                    u = max(-W / 2 + .5, min(W / 2 - .5, u + rs.uniform(-.2, .2)))
                    if free(u): poster(xf, u, rs.uniform(1.25, 1.75), rs); NPOST[0] += 1; NPOST.append(([round(v, 1) for v in xf.p((u, 1.5, 0))], [round(v, 2) for v in (xf.p((0, 0, 1))[0] - xf.p((0, 0, 0))[0], xf.p((0, 0, 1))[2] - xf.p((0, 0, 0))[2])]))
                if up and rs.random() < .18:   # a window AC unit on its bracket
                    y = 3.6 + .75   # sits in the lower sash, sticking out
                    box('paint', (u - .36, y + .02, .02), (u + .36, y + .46, .52), lin((.74, .72, .66)), xf); box('paint', (u - .3, y + .08, .52), (u + .3, y + .4, .53), lin((.3, .3, .3)), xf)
                    box('paint', (u - .3, y - .3, .05), (u - .26, y + .02, .45), C['dark'], xf); box('paint', (u + .26, y - .3, .05), (u + .3, y + .02, .45), C['dark'], xf)
            pu = (W / 2 - .18) * rs.choice((-1, 1))
            if free(pu):   # a downpipe down the corner, a shoe at the foot
                top = h - .1 if roof != 'flat' else h + .35
                if roof == 'flat' or eave: box('paint', (pu - .16, top - .28, .02), (pu + .16, top, .3), lin((.55, .55, .52)), xf)   # hopper
                cyl('paint', .055, .055, top - .3, 6, lin((.6, .6, .57)), xf @ X((pu, 0, .16)), caps=(False, False))
                for yy in (1.2, 3.0, 5.0, 7.0):
                    if yy < top - .4: box('paint', (pu - .07, yy, 0), (pu + .07, yy + .05, .2), C['dark'], xf)
                box('paint', (pu - .08, 0, .1), (pu + .08, .12, .45), lin((.6, .6, .57)), xf)
            if eave: box('paint', (-W / 2 - .3, h - .02, .25), (W / 2 + .3, h + .14, .5), lin((.58, .58, .55)), xf)   # a gutter under the eaves
            if rs.random() < .25 and free(0):   # a meter box and its conduit
                mu = rs.uniform(-W / 2 + 1, W / 2 - 1)
                if free(mu): box('paint', (mu - .2, 1.2, 0), (mu + .2, 1.7, .18), lin((.62, .63, .6)), xf); box('paint', (mu - .03, 1.7, 0), (mu + .03, min(h, 3.4), .06), C['dark'], xf)
            if roof == 'flat': box('concrete', (-W / 2 - .04, h, -.04), (W / 2 + .04, h + .08, .04), lin((.7, .68, .64)), xf)   # coping
    print('SIDES dressed: %d side windows on %d shells, %d faces against neighbours' % (nw, len(SIDES), len(SKIPF)))
    print('SIGNS painted: %d, posters %d; where (name, centre, outward):' % (len(SIGNED), NPOST[0]), SIGNP, 'posters at', NPOST[1:6])
    if '--debug-sides' in ARGS: json.dump({'rooms': ROOMS, 'skip': SKIPF}, open('/tmp/sides.json', 'w'))
dress_sides()

# ---- the lived-in dressing (2026-12-13): things left by the front doors, survivors' paint, the back yards -----------
def door_strip(x, z, r):   # in the way out of any doorway?
    for c, n, w, kd in DOORS:
        t = (x - c[0]) * n[0] + (z - c[2]) * n[2]; l = abs(-(x - c[0]) * n[2] + (z - c[2]) * n[0])
        if -1.6 - r < t < 1.7 + r and l < w / 2 + .45 + r: return True
    return False
REJ = {}
def spot_free(x, z, r, out=True, strip=True, why=''):
    def no(k): REJ[why + ' ' + k] = REJ.get(why + ' ' + k, 0) + 1; return False
    if inside_col(x, z, pad=r): return no('col')
    if strip and door_strip(x, z, r): return no('door')
    if on_road(x, z, r + .2): return no('road')
    if max(abs(x), abs(z)) < 23 or not clear(x, z, r): return no('clear')
    if out and in_rooms(x, z, -.45): return no('room')
    if any(math.hypot(x - tx, z - tz) < r + .5 for tx, tz in TRUNKS): return no('tree')
    for _, q, y0, y1 in PLACED:
        cx, cz = sum(p[0] for p in q) / 4, sum(p[1] for p in q) / 4
        if abs(cx - x) < r + 1.2 and abs(cz - z) < r + 1.2 and math.hypot(cx - x, cz - z) < r + .5 + .5 * math.hypot(q[0][0] - q[2][0], q[0][1] - q[2][1]): return no('placed')
    return True
DR = random.Random(1215); DRESSED = {'shoes': 0, 'mailbox': 0, 'chair': 0, 'bins': 0, 'bike': 0, 'paint': 0, 'laundry': 0, 'bbq': 0, 'garden': 0, 'toys': 0, 'swing': 0}
PAINT = [('WE\'RE OK',), ('NO BITTEN', 'INSIDE'), ('KNOCK 3 TIMES',), ('STILL HERE',), ('NO FOOD', 'LEFT'), ('GONE TO', 'THE CHURCH')]
SPRAY = [lin((.92, .9, .86)), lin((.72, .1, .08)), lin((.15, .15, .14))]
for c, n, al, kind, W, xf, du, wu, ww in HUTDOORS:
    s = 1 if du > 0 else -1
    def at(u, o): return xf.p((u, 0, o))
    opts = ['shoes', 'mailbox', 'chair', 'bins', 'bike']; DR.shuffle(opts)
    for k in opts[:DR.choice((1, 2, 2, 3))]:
        if k == 'shoes':
            u = du - s * .95; p = at(u, .25)
            if not spot_free(p[0], p[2], .2, strip=False, why='shoes'): continue
            for j in range(2):
                f = xf @ X((u + j * .2 - .1, 0, .22 + DR.uniform(-.04, .04)), DR.uniform(-25, 25)); cl = DR.choice((C['dark'], lin((.4, .25, .15)), lin((.6, .6, .65))))
                for m in (-.045, .045): box('rubber', (m - .04, 0, -.13), (m + .04, .09, .13), cl, f)
        elif k == 'mailbox':
            u = du + s * 1.25; p = at(u, .6)
            if not spot_free(p[0], p[2], .25, strip=False, why='mailbox'): continue
            rod('wood', p, (p[0], 1.05, p[2]), .04, 5, lin((.45, .35, .25)))
            f = xf @ X((u, 1.05, .6)); box('paint', (-.13, 0, -.22), (.13, .24, .22), DR.choice((C['blue'], C['dark'], C['red'], lin((.6, .62, .6)))), f)
        elif k == 'chair':
            u = du + s * 1.85; p = at(u, .6)
            if not spot_free(p[0], p[2], .35, why='chair'): continue
            place('chair', xf @ X((u, 0, .55), 90 + DR.uniform(-25, 25)), DR.choice((WHITE, lin((.7, .5, .35)))))
        elif k == 'bins':
            u = wu + DR.uniform(-.4, .4); p = at(u, .45)
            if not spot_free(p[0], p[2], .4, why='bins'): continue
            cyl('rubber', .26, .3, .82, 10, DR.choice((lin((.22, .3, .22)), C['dark'], lin((.3, .32, .4)))), xf @ X((u, 0, .45)), caps=(True, True))
            place('bag%d' % DR.randrange(2), xf @ X((u + .55, 0, .4), DR.uniform(0, 360)))
        elif k == 'bike':
            u = wu; p = at(u, .42)
            if not all(spot_free(*at(u + d2, .42)[::2], .3, why='bike') for d2 in (-.75, 0, .75)): continue
            place('bike', xf @ X((u, 0, .38), DR.uniform(-6, 6), 0, 8), DR.choice((C['red'], C['blue'], C['teal'], C['mustard'])))
        DRESSED[k] += 1
    if kind != 'shop' and DR.random() < .6:   # survivors' paint on the front wall, over the window
        msg = DR.choice(PAINT + [('TALLY',)] * 2); cl = DR.choice(SPRAY); f = xf @ X((wu, 2.62, .02), 0, 0, DR.uniform(-4, 4))
        if msg[0] == 'TALLY':
            for g in range(DR.randint(2, 4)):
                for j in range(4): box('flat', (g * .5 + j * .09 - .9, -.17, 0), (g * .5 + j * .09 - .87, .17, .005), cl, f)
                box('flat', (-.2, -.02, 0), (.2, .02, .005), cl, f @ X((g * .5 - .78, 0, .002), 0, 0, 28))   # the stroke across
        else:
            for j, line in enumerate(msg): text(line, min(.3, max(ww, 1.4) / (.56 * len(line))), f @ X((0, .15 - j * .34 if len(msg) > 1 else 0, 0)), cl, depth=.02)
        DRESSED['paint'] += 1
SWING = [False]
for (x0, z0, x1, z1, ys) in ALLYARDS:
    if x1 - x0 < 2.5 or z1 - z0 < 2.5: continue
    k = DR.choice(('laundry', 'bbq', 'garden', 'toys', 'laundry', 'garden', None))
    if not SWING[0] and max(x1 - x0, z1 - z0) > 4.2 and min(x1 - x0, z1 - z0) > 2.6 and max(abs(x0), abs(z0)) > 60: k = 'swing'
    if k is None: continue
    along = (x1 - x0) >= (z1 - z0)
    if k == 'laundry' and .38 <= ys < .52: k = 'garden'   # yard_stuff already strung a line here
    if k == 'laundry':   # a line between two posts along the yard's long side, sheets and shirts pegged on it
        e = .6
        a, b = ((x0 + e, (z0 + z1) / 2), (x1 - e, (z0 + z1) / 2)) if along else (((x0 + x1) / 2, z0 + e), ((x0 + x1) / 2, z1 - e))
        if not (spot_free(*a, .2, False) and spot_free(*b, .2, False)): continue
        for p in (a, b): rod('wood', (p[0], 0, p[1]), (p[0], 2.0, p[1]), .04, 5, lin((.5, .42, .32)))
        line = sag((a[0], 1.95, a[1]), (b[0], 1.95, b[1]), .12, 8); tube('rubber', line, .006, 3, lin((.8, .8, .78)))
        L = math.hypot(b[0] - a[0], b[1] - a[1]); dx, dz = (b[0] - a[0]) / L, (b[1] - a[1]) / L; t = .4
        while t < L - .7:
            w = DR.uniform(.4, .9); h = DR.uniform(.5, .9); y = 1.95 - .1 * math.sin(math.pi * (t + w / 2) / L)
            f = X((a[0] + dx * t, 0, a[1] + dz * t), math.degrees(math.atan2(-dz, dx)), 0, 0)
            cl = DR.choice((lin((.92, .92, .9)), lin((.6, .7, .85)), lin((.85, .6, .55)), lin((.85, .8, .55)), lin((.55, .7, .55))))
            for hn in (1, -1): poly('flat', [(0, y - h, 0), (w, y - h, 0), (w, y, 0), (0, y, 0)], cl, f, hint=(0, 0, hn))
            t += w + DR.uniform(.1, .3)
    elif k == 'bbq':
        p = (x0 + .9, z1 - .9) if DR.random() < .5 else (x1 - .9, z0 + .9)
        if not spot_free(*p, .45, False): continue
        for j in range(3): a3 = 2 * math.pi * j / 3; rod('paint', (p[0] + .22 * math.cos(a3), 0, p[1] + .22 * math.sin(a3)), (p[0] + .1 * math.cos(a3), .62, p[1] + .1 * math.sin(a3)), .015, 4, C['dark'])
        cyl('paint', .12, .3, .2, 12, C['dark'], X((p[0], .6, p[1])), caps=(True, False)); cyl('paint', .3, .12, .2, 12, C['dark'], X((p[0], .82, p[1])), caps=(False, True))
        rod('paint', (p[0], .8, p[1]), (p[0] + .35, .95, p[1]), .012, 4, C['steel'])
    elif k == 'garden':   # a raised bed along the yard's back edge, rows of greens and stakes
        e = .5
        if along: lo, hi = (x0 + 1, z0 + e), (min(x1 - 1, x0 + 4), z0 + e + 1.1)
        else: lo, hi = (x0 + e, z0 + 1), (x0 + e + 1.1, min(z1 - 1, z0 + 4))
        cx, cz = (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2
        if not all(spot_free(lo[0] + (hi[0] - lo[0]) * f2, lo[1] + (hi[1] - lo[1]) * f2, .35, False, why='garden') for f2 in (.1, .5, .9)): continue
        box('wood', (lo[0], 0, lo[1]), (hi[0], .3, hi[1]), lin((.45, .33, .22))); box('dirt', (lo[0] + .06, .3, lo[1] + .06), (hi[0] - .06, .32, hi[1] - .06), lin((.5, .4, .3)))
        for j in range(int(max(hi[0] - lo[0], hi[1] - lo[1]) / .45)):
            px, pz = (lo[0] + .3 + j * .45, cz) if along else (cx, lo[1] + .3 + j * .45)
            cyl('foliage', .16, .05, .25, 5, lin((.35, .55, .25)), X((px, .32, pz), DR.uniform(0, 90)), caps=(False, False))
            if j % 2: rod('wood', (px + .1, .3, pz), (px + .1, .9, pz), .012, 3, lin((.6, .5, .35)))
    elif k == 'toys':
        p = (DR.uniform(x0 + .8, x1 - .8), DR.uniform(z0 + .8, z1 - .8))
        if not spot_free(*p, .5, False): continue
        cyl('paint', .14, .14, .28, 10, DR.choice((C['red'], C['blue'], C['yellow'])), X((p[0], 0, p[1])), caps=(True, True))   # a ball (near enough)
        box('paint', (-.25, .05, -.15), (.25, .2, .15), DR.choice((C['red'], C['teal'])), X((p[0] + .5, 0, p[1] + .2), DR.uniform(0, 360)))   # a toy truck
        for j in range(2): rod('rubber', (p[0] + .5 + (j - .5) * .4, .05, p[1] + .05), (p[0] + .5 + (j - .5) * .4, .05, p[1] + .35), .05, 6, C['black'])
    elif k == 'swing':
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        ex, ez = (1.5, 0) if along else (0, 1.5)
        if not all(spot_free(cx + ex * s2, cz + ez * s2, .45, False, why='swing') for s2 in (-1, 0, 1)): continue
        yw = 0 if along else 90; f = X((cx, 0, cz), yw)
        for e in (-1.4, 1.4):
            for d in (-.7, .7): rod('paint', f.p((e, 0, d)), f.p((e, 2.2, 0)), .04, 5, lin((.3, .45, .6)))
        rod('paint', f.p((-1.5, 2.2, 0)), f.p((1.5, 2.2, 0)), .05, 6, lin((.3, .45, .6)))
        for e in (-.6, .6):
            for o in (-.2, .2): rod('chain', f.p((e + o, 2.2, 0)), f.p((e + o, .5, 0)), .008, 3, C['steel'])
            box('rubber', (e - .23, .45, -.1), (e + .23, .5, .1), C['black'], f)
        SWING[0] = True
    DRESSED[k] += 1
# the noticeboard by the fire station: MISSING flyers (made-up names) and a few notes
nbx = X((25.5, 0, 9.5), 180)
for u in (-.75, .75): box('wood', (u - .05, 0, -.05), (u + .05, 2.1, .05), lin((.45, .35, .25)), nbx)
box('wood', (-.85, 1.0, -.04), (.85, 2.0, .02), lin((.55, .42, .28)), nbx); box('paint', (-.9, 2.0, -.08), (.9, 2.1, .1), lin((.35, .28, .2)), nbx)
col_box((-.9, 0, -.08), (.9, 2.1, .1), nbx)
for j, (nm, u, v, rl) in enumerate((('JUNE ABERLE', -.5, 1.68, -3), ('TOM RIEDEL', 0.05, 1.7, 2), ('ROSA KEMP', .55, 1.62, -1), ('THE OKAFOR KIDS', -.35, 1.25, 4), ('ARTIE (DOG)', .4, 1.25, -5))):
    f = nbx @ X((u, v, .025), 0, 0, rl)
    poly('flat', [(-.21, -.15, 0), (.21, -.15, 0), (.21, .15, 0), (-.21, .15, 0)], lin((.93, .91, .84)), f, hint=(0, 0, 1))
    text('MISSING', .075, f @ X((0, .1, .003)), C['red'], depth=.02); text(nm, .045, f @ X((0, .02, .003)), C['dark'], depth=.02)
    poly('flat', [(-.12, -.12, .002), (.12, -.12, .002), (.12, -.04, .002), (-.12, -.04, .002)], lin((.55, .55, .52)), f, hint=(0, 0, 1))
print('DRESSED', DRESSED, 'rejected', REJ)

# ---- checks: no pile or marker inside a collision box ------------------------------------------------------------------
bad = [(x, z, k) for x, z, k in PILES if inside_col(x, z, pad=(1.2 if k == 'wreck' else .45))]
bad += [(m[0], m[1]) for m in markers if inside_col(m[1][0], m[1][2], pad=.5)]
print('KIT placed (copies, triangles):', ', '.join('%s %d/%dk' % (n, c, c * len(KITS[n]) // 1000) for n, c in sorted(KCOUNT.items(), key=lambda t: -t[1] * len(KITS[t[0]]))))
print('CHECK piles/markers in collision:', bad or 'none')
def _bb(P): return (min(p[0] for p in P), min(p[2] for p in P), max(p[0] for p in P), max(p[2] for p in P), max(p[1] for p in P))
_old = [_bb(P) for P in COL[:TOWNCOL0] if max(p[1] for p in P) > .3 and min(p[1] for p in P) < 2]   # (roofs are left out)
_hit = []
for P in COL[TOWNCOL0:]:
    a = _bb(P)
    if a[4] < .3 or min(p[1] for p in P) >= 2: continue
    for b in _old:
        if a[0] < b[2] - .15 and b[0] < a[2] - .15 and a[1] < b[3] - .15 and b[1] < a[3] - .15: _hit.append((tuple(round(v, 1) for v in a[:4]), tuple(round(v, 1) for v in b[:4]))); break
print('CONFLICT town boxes over older ones: %d' % len(_hit), _hit[:12])
inside = [i for i, m in enumerate(LAMPM) if m[3] == 'interior']
print('LAMP_ empties: %d (street %d, porch %d, interior %d = LAMP_%s)' % (len(LAMPM), sum(m[3] == 'street' for m in LAMPM), sum(m[3] == 'porch' for m in LAMPM), len(inside), ','.join(str(8 + i) for i in inside)))
print('PILES %d (%s), TOWN spawns %d' % (len(PILES), ', '.join('%s %d' % (k, sum(1 for p in PILES if p[2] == k)) for k in ('scrap', 'wreck', 'crate', 'fuel')), len(TOWN)))

# ---- the path check: every doorway needs a clear way (1.5 m wide) out to the square; 3 m routes from every gap ----
# Blockers are the collision boxes (0.5 m to 2 m up) plus every kit copy and tree trunk, with collision or not, since a
# prop players can walk through still reads as blocking. Distances to the nearest blocker go on a 0.5 m grid, then a
# flood from the square finds what is reachable. The build fails if a door is cut off (--allow-blocked to override).
import numpy as np
G0, GS = -128.0, .25; GN = int(-2 * G0 / GS)
gx = (G0 + GS * (np.arange(GN) + .5)).astype(np.float32)
DIST = np.full((GN, GN), 9.0, np.float32); SRC = np.full((GN, GN), -1, np.int32); SRCS = []
def gi(v): return int((v - G0) / GS)
def stamp(q, label):
    xs = [p[0] for p in q]; zs = [p[1] for p in q]
    i0, i1 = max(0, gi(min(xs) - 1.6)), min(GN, gi(max(xs) + 1.6) + 1); j0, j1 = max(0, gi(min(zs) - 1.6)), min(GN, gi(max(zs) + 1.6) + 1)
    if i0 >= i1 or j0 >= j1: return
    PX, PZ = np.meshgrid(gx[i0:i1], gx[j0:j1], indexing='ij'); d = np.full(PX.shape, 9.0, np.float32); pos = np.ones(PX.shape, bool); neg = np.ones(PX.shape, bool)
    for k in range(4):
        (ax, az), (bx, bz) = q[k], q[(k + 1) % 4]; ex, ez = bx - ax, bz - az; L2 = ex * ex + ez * ez or 1e-9
        c = ex * (PZ - az) - ez * (PX - ax); pos &= c >= 0; neg &= c <= 0
        t = np.clip(((PX - ax) * ex + (PZ - az) * ez) / L2, 0, 1); d = np.minimum(d, np.hypot(PX - ax - t * ex, PZ - az - t * ez))
    d[pos | neg] = 0
    sub, ss = DIST[i0:i1, j0:j1], SRC[i0:i1, j0:j1]; m = d < sub; sub[m] = d[m]; ss[m] = len(SRCS); SRCS.append(label)
for k, P in enumerate(COL):
    ys = [p[1] for p in P]
    if max(ys) < .5 or min(ys) > 1.9: continue   # walkable (kerbs, porches, steps) or overhead (lintels, awnings)
    q = [(p[0], p[2]) for p in P[:4]]; stamp(q, 'box %s' % '..'.join('(%.1f,%.1f)' % (min(v), max(v)) for v in ([p[0] for p in q], [p[1] for p in q])))
for name, q, y0, y1 in PLACED:
    if y1 - max(y0, 0) < .45 or y0 > 1.9: continue
    stamp(q, '%s at (%.1f,%.1f)' % (name, sum(p[0] for p in q) / 4, sum(p[1] for p in q) / 4))
for x, z in TRUNKS: stamp([(x - .2, z - .2), (x + .2, z - .2), (x + .2, z + .2), (x - .2, z + .2)], 'tree at (%.1f,%.1f)' % (x, z))
PX, PZ = np.meshgrid(gx, gx, indexing='ij')
near_door = np.zeros((GN, GN), bool)
for c, n, w, kd in DOORS:
    if kd == 'enter': near_door |= np.hypot(PX - c[0], PZ - c[2]) < 1.6
def flood(free):
    r = free & (np.abs(PX) < 12) & (np.abs(PZ) < 12)
    while True:
        g = r
        for _ in range(12): h = g.copy(); h[1:] |= g[:-1]; h[:-1] |= g[1:]; h[:, 1:] |= g[:, :-1]; h[:, :-1] |= g[:, 1:]; g = h & free
        if (g == r).all(): return r
        r = g
REACH = flood((DIST > .75) | (near_door & (DIST > .3)))
WIDE = flood(DIST > 1.5)
def reached(R, x, z, rad=.4):
    i0, i1, j0, j1 = max(0, gi(x - rad)), min(GN, gi(x + rad) + 1), max(0, gi(z - rad)), min(GN, gi(z + rad) + 1)
    return bool(R[i0:i1, j0:j1].any())
def why(c, n):   # what stands in the 1.5 m strip straight out of a door
    out = set()
    for t in np.arange(.4, 4.5, .25):
        for l in (-.6, 0, .6):
            x, z = c[0] + n[0] * t - n[2] * l, c[2] + n[2] * t + n[0] * l; i, j = gi(x), gi(z)
            if 0 <= i < GN and 0 <= j < GN and DIST[i, j] < .75 and SRC[i, j] >= 0: out.add(SRCS[SRC[i, j]])
    return sorted(out)[:4]
blocked = []
for c, n, w, kd in DOORS:
    pts = [(c[0] + n[0] * .9, c[2] + n[2] * .9)] + ([(c[0] - n[0] * .9, c[2] - n[2] * .9)] if kd == 'enter' else [])
    if not all(reached(REACH, x, z) for x, z in pts): blocked.append(((round(c[0], 1), round(c[2], 1)), kd, w, why(c, n)))
print('DOORS checked %d (walk-in %d, drawn on shells %d), blocked %d' % (len(DOORS), sum(d[3] == 'enter' for d in DOORS), sum(d[3] == 'outer' for d in DOORS), len(blocked)))
for b in blocked: print('  BLOCKED door', b)
cut = [m[0] for m in markers if m[0].startswith('ZSPAWN_start') and not reached(WIDE, m[1][0] - math.copysign(5, m[1][0]) * (abs(m[1][0]) > 120), m[1][2] - math.copysign(5, m[1][2]) * (abs(m[1][2]) > 120), 1.0)]
print('ROUTES 3 m wide from the barricade gaps to the square: cut off', cut or 'none')
lost = [p for p in PILES if not reached(REACH, p[0], p[1], 1.0)] + [t for t in TOWN if not reached(REACH, t[0], t[1], 1.0)]
print('PILES/TOWN spawns out of reach (1.5 m path):', lost or 'none')
road = [(nm, q) for nm, q, y0, y1 in PLACED if y1 - max(y0, 0) >= .45 and y0 < 2 for cx, cz in [(sum(p[0] for p in q) / 4, sum(p[1] for p in q) / 4)]
        if (min(abs(cx), abs(cz)) < 3.0 and 21 < max(abs(cx), abs(cz)) < 116) or (abs(abs(cx) - RING) < 2.6 and 4 < abs(cz) < 100) or (abs(abs(cz) - RING) < 2.6 and 4 < abs(cx) < 100)]   # (past 100 the ring streets are dead ends, closed with junk on purpose)
print('TIDY props standing in a carriageway: %d' % len(road), ['%s (%.0f,%.0f)' % (nm, sum(p[0] for p in q) / 4, sum(p[1] for p in q) / 4) for nm, q in road][:30])
if '--dump' in ARGS: np.savez_compressed(str(ROOT / 'scratch/fallow2/reach.npz'), DIST=DIST, REACH=REACH, WIDE=WIDE, SRC=SRC); (ROOT / 'scratch/fallow2/srcs.json').write_text(json.dumps(SRCS))
if (blocked or cut) and '--allow-blocked' not in ARGS: raise SystemExit('path check failed: %d blocked doors, %d cut-off gaps' % (len(blocked), len(cut)))

# ---- event markers (2026-12-13): supply drops, the road convoys, house fires, notes, safes, the vantage points ---------
# All empties with yaw on the node; also copied into piles.json "markers" (metres) for the Shelter mod's events and vantage.
EV = []
def gfree(x, z, h, d=.2):   # the DIST grid clear of blockers over a square of half-size h
    i0, i1, j0, j1 = gi(x - h), gi(x + h) + 1, gi(z - h), gi(z + h) + 1
    if i0 < 0 or j0 < 0 or i1 > GN or j1 > GN: return False
    return bool(DIST[i0:i1, j0:j1].min() > d)
def placed_near(x, z, hx, hz):   # any placed kit or tree in the axis-aligned rect
    for _, q, y0, y1 in PLACED:
        if y1 - max(y0, 0) < .3 or y0 > 2.5: continue
        if min(p[0] for p in q) < x + hx and max(p[0] for p in q) > x - hx and min(p[1] for p in q) < z + hz and max(p[1] for p in q) > z - hz: return True
    return any(abs(tx - x) < hx + .3 and abs(tz - z) < hz + .3 for tx, tz in TRUNKS)
def face_sq(x, z): return round(math.degrees(math.atan2(-x, -z)), 1)
# supply drops: 12 m of open ground, reachable, off the roads and away from the square, spread out
cand = []
for x in np.arange(-108, 109, 2.0):
    for z in np.arange(-108, 109, 2.0):
        x, z = float(x), float(z)
        if max(abs(x), abs(z)) <= 29 or math.hypot(x, z) > 110 or on_road(x, z, 1) or in_rooms(x, z, 6) or not clear(x, z, 3): continue
        if not reached(REACH, x, z, .5) or not gfree(x, z, 6): continue
        cand.append((x, z))
drops = []
while cand and len(drops) < 8:   # farthest point first, so they spread over the town
    best = max(cand, key=lambda c: min([math.hypot(c[0] - a, c[1] - b) for a, b in drops] or [math.hypot(*c) + (c[0] > 0) * .01]))
    if drops and min(math.hypot(best[0] - a, best[1] - b) for a, b in drops) < 20: break
    drops.append(best); cand.remove(best)
for i, (x, z) in enumerate(drops): EV.append(('EVENT_DROP_%d' % i, (x, 0, z), face_sq(x, z)))
# road convoys: on each road just outside the barricade, 8 x 3 m clear along the road
for i, (ax, az) in enumerate(((0, -1), (1, 0), (0, 1), (-1, 0))):
    for d in (131, 129, 133, 127, 135, 136):
        lx, lz = -az * 1.8, ax * 1.8   # the lane right of the road's centre line, driving in
        x, z = ax * d + lx, az * d + lz; hx, hz = (4, 1.5) if ax else (1.5, 4)
        if any(inside_col(x + u, z + v, pad=.2) for u in (-hx, 0, hx) for v in (-hz, 0, hz)) or placed_near(x, z, hx, hz): continue
        EV.append(('EVENT_ROAD_%d' % i, (round(x, 2), 0, round(z, 2)), face_sq(x, z))); break
    else: print('  EVENT_ROAD: no clear spot on road', (ax, az))
# house fires: the floor centres of walk-in houses, spread out
fires = []
for cs in FIREC:
    for x, z in cs:
        if 0 <= gi(x) < GN and 0 <= gi(z) < GN and DIST[gi(x), gi(z)] > .6 and reached(REACH, x, z, .5): break
    else: continue
    fires.append((x, z))
pick = [min(fires, key=lambda p: math.hypot(*p))] if fires else []   # the innermost house first, then farthest point
while fires and len(pick) < 4:
    pick.append(max(fires, key=lambda c: min(math.hypot(c[0] - a, c[1] - b) for a, b in pick)))
fires = pick
for i, (x, z) in enumerate(fires): EV.append(('EVENT_FIRE_%d' % i, (x, 0, z), face_sq(x, z)))
# notes on tables and desks: the special buildings first, then spread over the houses
notes = []
for x, y, z, yw, kind in sorted(NOTEC, key=lambda n: n[4] in ('house', 'kitchen', 'bedroom', 'office', 'camp')):
    if len(notes) >= 12: break
    if not reached(REACH, x, z, 1.2): continue
    if all(math.hypot(x - n[0], z - n[2]) > 15 for n in notes): notes.append((x, y, z, yw))
for i, (x, y, z, yw) in enumerate(notes): EV.append(('NOTE_%d' % i, (x, y, z), yw))
# safes: indoor floor spots against a wall with a 0.6 m cube clear
safes = []
for x, z, yw in SPECIAL_SAFE + LR.sample(SAFEC, len(SAFEC)):
    if len(safes) >= 5: break
    if inside_col(x, z, y=.3, pad=.3) or placed_near(x, z, .3, .3) or not reached(REACH, x, z, 1.0): continue
    if all(math.hypot(x - a, z - b) > 20 for a, b, _ in safes): safes.append((x, z, yw))
for i, (x, z, yw) in enumerate(safes): EV.append(('SAFE_%d' % i, (x, 0, z), yw))
lostv = [m[0] for m in VMARK if m[0].endswith('_FOOT') and (not reached(REACH, m[1][0], m[1][2], .5) or inside_col(m[1][0], m[1][2], pad=.25))]
print('VANTAGE feet out of reach or in collision:', lostv or 'none')
if lostv and '--allow-blocked' not in ARGS: raise SystemExit('vantage feet blocked: %s' % lostv)
markers += VMARK + EV
for k in ('VANTAGE_', 'EVENT_DROP', 'EVENT_ROAD', 'EVENT_FIRE', 'NOTE_', 'SAFE_'):
    ms = [m for m in VMARK + EV if m[0].startswith(k)]
    print('MARKERS %s %d:' % (k, len(ms)), ' '.join('%s(%.1f,%.1f,%.1f %+.0f)' % (m[0].replace(k, ''), m[1][0], m[1][1], m[1][2], m[2]) for m in ms))

# =====================================================================================================================
# write the GLB
# =====================================================================================================================
def write_glb():
    TXN, GEN = {}, {}
    def tex_file(name):
        if name in TXN: return TXN[name]
        g = name[:-2] if name.endswith('_n') else name
        if g not in GEN:
            gen = None if '--proc-tex' in ARGS else TX.generated(g)   # a generated image in .tools/fallow_gen wins (--proc-tex: the procedural ones)
            GEN[g] = gen if gen is not None else getattr(TX, g)()
        f = GEN[g]; arr = f[1] if name.endswith('_n') else (f[0] if isinstance(f, tuple) else f)
        png = arr.shape[2] == 4
        TXN[name] = TX.save(arr, TEXDIR / (name + ('.png' if png else '.jpg')), png=png); return TXN[name]
    blob, views, accessors = bytearray(), [], []
    def add_view(data, target=None):
        while len(blob) % 4: blob.append(0)
        v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)}
        if target: v['target'] = target
        views.append(v); blob.extend(data); return len(views) - 1
    def acc(data, count, target, typ, comp, mn=None, mx=None, normalized=False):
        a = {'bufferView': add_view(data, target), 'componentType': comp, 'count': count, 'type': typ}
        if mn is not None: a['min'], a['max'] = mn, mx
        if normalized: a['normalized'] = True
        accessors.append(a); return len(accessors) - 1
    mats = [m for m in MATS if any(k[0] == m for k in B)] + ['col']
    images, textures, materials = [], [], []
    def tex_index(name):
        p = tex_file(name); images.append({'bufferView': add_view(p.read_bytes()), 'mimeType': 'image/png' if p.suffix == '.png' else 'image/jpeg', 'name': name})
        textures.append({'sampler': 0, 'source': len(images) - 1}); return len(textures) - 1
    for m in mats:
        if m == 'col': materials.append({'name': 'col', 'pbrMetallicRoughness': {'baseColorFactor': [.5, .5, .5, 1]}}); continue
        tx, nm, _, rough, metal = MATS[m]
        pbr = {'metallicFactor': metal, 'roughnessFactor': rough}
        if tx: pbr['baseColorTexture'] = {'index': tex_index(tx)}
        md = {'name': 'fallow_' + m, 'pbrMetallicRoughness': pbr}
        if nm: md['normalTexture'] = {'index': tex_index(nm)}
        if m in ('tuft', 'chain'): md.update(alphaMode='MASK', alphaCutoff=.5, doubleSided=True)
        if m in ('roadfx', 'signat'): md.update(alphaMode='MASK', alphaCutoff=.5)
        materials.append(md)
    nodes, meshes, verts = [], [], 0
    for (m, cx, cz), b in sorted(B.items()):
        n = len(b['p']); verts += n
        P = array('f', [c for p in b['p'] for c in p]); N = array('f', [c for p in b['n'] for c in p]); T = array('f', [c for p in b['t'] for c in p])
        Cc = bytes(int(max(0, min(1, c)) * 255 + .5) for col in b['c'] for c in (*col, 1))
        mn = [min(p[i] for p in b['p']) for i in range(3)]; mx = [max(p[i] for p in b['p']) for i in range(3)]
        attrs = {'POSITION': acc(P.tobytes(), n, 34962, 'VEC3', 5126, mn, mx), 'NORMAL': acc(N.tobytes(), n, 34962, 'VEC3', 5126),
                 'TEXCOORD_0': acc(T.tobytes(), n, 34962, 'VEC2', 5126), 'COLOR_0': acc(Cc, n, 34962, 'VEC4', 5121, normalized=True)}
        big = n > 65535; idx = array('I' if big else 'H', b['i'])
        prim = {'attributes': attrs, 'indices': acc(idx.tobytes(), len(b['i']), 34963, 'SCALAR', 5125 if big else 5123), 'material': mats.index(m)}
        meshes.append({'name': f'{m}_{cx}_{cz}', 'primitives': [prim]}); nodes.append({'name': f'fallow_{m}_{cx}_{cz}', 'mesh': len(meshes) - 1})
    def col_mesh(name, hexas):
        pos, idx = [], []
        for P in hexas:
            base = len(pos) // 3
            for p in P: pos += p
            c = centroid(P)
            for f in HEX_F:   # each quad wound to face out of its box: HEX_F's own winding faces in, and the navmesh only walks up-facing triangles (the ground's top was a ceiling to Recast, 2026-12-11)
                a, b, d = P[f[0]], P[f[1]], P[f[2]]; n = cross(sub(b, a), sub(d, a))
                out = sum(n[k] * (centroid([P[i] for i in f])[k] - c[k]) for k in range(3)) >= 0
                idx += (base + f[0], base + f[1], base + f[2], base + f[0], base + f[2], base + f[3]) if out else (base + f[0], base + f[2], base + f[1], base + f[0], base + f[3], base + f[2])
        n = len(pos) // 3; mn = [min(pos[i::3]) for i in range(3)]; mx = [max(pos[i::3]) for i in range(3)]
        prim = {'attributes': {'POSITION': acc(array('f', pos).tobytes(), n, 34962, 'VEC3', 5126, mn, mx)}, 'indices': acc(array('I', idx).tobytes(), len(idx), 34963, 'SCALAR', 5125), 'material': mats.index('col')}
        meshes.append({'name': name, 'primitives': [prim]}); nodes.append({'name': name, 'mesh': len(meshes) - 1})
    col_mesh('COL_world', COL); col_mesh('CLIP_gaps', CLIP)
    for i, (name, pos, _, _) in enumerate(lights): nodes.append({'name': name, 'translation': list(pos), 'extensions': {'KHR_lights_punctual': {'light': i}}})
    for i, (x, y, z, kind) in enumerate(LAMPM): nodes.append({'name': f'LAMP_{8 + i}', 'translation': [x, y, z], 'extras': {'lamp': kind}})   # plain empties (no light): the runtime decides
    def yaw_rotation(deg): r = math.radians(deg) / 2; return [0, math.sin(r), 0, math.cos(r)]
    for mk in markers: nodes.append({'name': mk[0], 'translation': list(mk[1]), 'rotation': yaw_rotation(mk[2]), **({'extras': mk[3]} if len(mk) > 3 else {})})
    while len(blob) % 4: blob.append(0)
    gltf = {'asset': {'version': '2.0', 'generator': 'build_fallow_map.py'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}],
            'nodes': nodes, 'meshes': meshes, 'materials': materials, 'textures': textures, 'images': images,
            'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
            'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
            'extensionsUsed': ['KHR_lights_punctual'],
            'extensions': {'KHR_lights_punctual': {'lights': [{'type': 'point', 'color': list(c), 'intensity': k, 'range': 22} for _, _, c, k in lights]}}}
    js = json.dumps(gltf, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
    (OUT.parent / 'piles.json').write_text(json.dumps({'scale': 39.37, 'piles': [[x, z, k] for x, z, k in PILES], 'markers': [[m[0], *m[1], m[2]] + ([m[3]] if len(m) > 3 else []) for m in VMARK + EV]}, separators=(',', ':')))
    tris = sum(len(b['i']) // 3 for b in B.values())
    print(f'WROTE {OUT} {OUT.stat().st_size / 1e6:.2f} MB: {len(B)} drawn meshes, {verts} vertices, {tris} triangles, {len(COL)} collision boxes, '
          f'{len(images)} images, {len(markers)} markers, {len(lights)} lights, {tufts} grass tufts ({time.time() - T0:.0f} s)')

# =====================================================================================================================
# the map card: Cycles at golden hour over the square
# =====================================================================================================================
def thumb():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(OUT))
    for o in list(bpy.data.objects):
        if o.type == 'LIGHT' or o.name.startswith(('COL_', 'CLIP_')): bpy.data.objects.remove(o)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences; prefs.compute_device_type = 'CUDA'; prefs.get_devices()
        for d in prefs.devices: d.use = d.type == 'CUDA'
        sc.cycles.device = 'GPU'
    except Exception as e: print('no CUDA', e)
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree
    bg = nt.nodes['Background']
    try:
        sky = nt.nodes.new('ShaderNodeTexSky')
        types = [i.identifier for i in sky.bl_rna.properties['sky_type'].enum_items]
        sky.sky_type = next((t for t in ('NISHITA', 'MULTIPLE_SCATTERING', 'SINGLE_SCATTERING') if t in types), types[0])
        sky.sun_elevation = math.radians(9); sky.sun_rotation = math.radians(250)
        if hasattr(sky, 'sun_intensity'): sky.sun_intensity = .5
        nt.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = .1
    except Exception as e:
        print('sky failed', e); bg.inputs[0].default_value = (.55, .45, .38, 1); bg.inputs[1].default_value = .8
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 9; sun.data.color = (1, .52, .26); sun.data.angle = math.radians(1.5)
    # sun low in the west-south-west (Blender: +y = north)
    sun.rotation_euler = (math.radians(82), 0, math.radians(-72)); sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 24; sc.collection.objects.link(cam); sc.camera = cam
    import mathutils
    cam.location = mathutils.Vector(CAM[0]); d = mathutils.Vector(CAM[1]) - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy' if 'AgX - Punchy' in [i.identifier for i in sc.view_settings.bl_rna.properties['look'].enum_items] else 'None'
    png = TEXDIR / 'thumb.png'
    sc.render.filepath = str(png); sc.render.image_settings.file_format = 'PNG'
    bpy.ops.render.render(write_still=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(png), '-q:v', '3', str(THUMB)], check=True)
    print('THUMB', THUMB, f'({time.time() - T0:.0f} s)')

# camera in Blender coordinates (x, -z, y of the game): south-west of the square, looking north-east over the Core at the market
CAM = ((-27, -14, 7.5), (22, 26, 3)) if '--cam' not in ARGS else tuple(tuple(map(float, ARGS[ARGS.index('--cam') + k].split(','))) for k in (1, 2))
if '--thumb-only' not in ARGS: write_glb()
if '--no-thumb' not in ARGS: thumb()
