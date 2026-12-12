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
OUT = ROOT / 'export/web/mods/maps/fallow/fallow.glb'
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
}
TILE = {k: v[2] for k, v in MATS.items()}

# ---- geometry buckets: (material, chunk) -> vertex lists. Chunks are 40 m cells, so the engine can cull them -------
B = {}
CH = 40
def bucket(mat, c):
    if max(abs(c[0]), abs(c[2])) > 125: k = (mat, 100 + int(math.floor(c[0] / 250)), 100 + int(math.floor(c[2] / 250)))   # past the ground square: big cells (the hills and windbreaks)
    else: k = (mat, int(math.floor((c[0] + 120) / CH)), int(math.floor((c[2] + 120) / CH)))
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

def poly(mat, pts, color=WHITE, xf=I, hint=None, normals=None, uvs=None, uvoff=(0, 0)):
    """A convex polygon (local points, any winding: `hint` = an outward direction picks the front side)."""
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
    """Letters facing local +z, centred on the placement's origin."""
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
GROUND = 110
def gnoise(x, z):
    return (math.sin(x * .061 + 1.3) * math.cos(z * .047 - .4) + .6 * math.sin(x * .13 - z * .11 + 2) + .35 * math.sin(z * .23 + x * .05)) / 1.95
def ground_col(x, z):
    r = max(abs(x), abs(z)); g = gnoise(x, z)
    c = (.95 + .05 * g, .93 + .06 * g, .85 + .05 * g)
    if r > 64:   # the fallow fields outside the wall: golden
        k = min(1, (r - 64) / 6); c = lerp(c, (1, .9, .58), k * (.75 + .25 * g))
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
    d = max(abs(x), abs(z)); t = min(1, max(0, (d - 118) / 160)); t = t * t * (3 - 2 * t)
    if t <= 0: return -.06
    a = math.atan2(z, x)
    hill = .5 + .5 * (math.sin(a * 3 + 1.1) * .55 + math.sin(a * 7 - .4 + d * .004) * .3 + math.sin(a * 13 + d * .011) * .15)
    roll = .5 + .5 * math.sin(x * .021 + 1.7) * math.cos(z * .017 - .6)
    return -.06 + t * (2 + (8 + 30 * min(1, max(0, (d - 260) / 300))) * (.35 * roll + .65 * hill ** 1.6))
def far_col(x, z, y):
    g = gnoise(x * .3, z * .3); c = lerp((1, .9, .6), (.82, .86, .56), max(0, min(1, .5 + .5 * g)))   # stubble gold and patches of green
    return lin(lerp(c, (.86, .9, .82), min(1, max(0, y - 14) / 30) * .5))   # hilltops paler, as if further in the haze
FAR_D = [GROUND, 122, 138, 158, 182, 212, 250, 296, 350, 412, 482, 560, 650, 760, 1200]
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

for x0, z0, x1, z1 in [(-62, -62, -6.5, -6.5), (6.5, -62, 62, -6.5), (-62, 6.5, -6.5, 62), (6.5, 6.5, 62, 62)]:   # dirt yards inside the wall
    patch('dirt', x0, z0, x1, z1, -.04, seed=int(x0 * 7 + z0))

# roads: asphalt with kerbs inside the wall, faded centre dashes, patched holes
for a in range(-GROUND, GROUND, 10):
    for horiz in (0, 1):
        q = [(a, 0, -5), (a + 10, 0, -5), (a + 10, 0, 5), (a, 0, 5)] if horiz else [(-5, 0, a), (5, 0, a), (5, 0, a + 10), (-5, 0, a + 10)]
        if -20 <= a < 20 and True: pass
        poly('asphalt', q, hint=(0, 1, 0))
for k in range(-100, 101, 4):
    if abs(k) > 21:
        fade = lin((.75, .68, .45))
        poly('flat', [(-.08, .006, k - 1), (.08, .006, k - 1), (.08, .006, k + 1), (-.08, .006, k + 1)], fade, hint=(0, 1, 0))
        poly('flat', [(k - 1, .006, -.08), (k + 1, .006, -.08), (k + 1, .006, .08), (k - 1, .006, .08)], fade, hint=(0, 1, 0))
for x, z, w, d in [(-3, -44, 2.2, 1.6), (2.5, 51, 1.8, 2.4), (44, 2, 2.6, 1.4), (-47, -1.5, 1.6, 2), (-1, 70, 3, 2), (74, -2, 2, 3)]:   # asphalt patches
    poly('asphalt', [(x - w / 2, .004, z - d / 2), (x + w / 2, .004, z - d / 2), (x + w / 2, .004, z + d / 2), (x - w / 2, .004, z + d / 2)], lin((.7, .7, .72)), hint=(0, 1, 0))
for s in (-1, 1):   # kerbs along the roads, from the square to the wall
    for a0, a1 in [(20.3, 61.2), (-61.2, -20.3)]:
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
KCOUNT = {}
def place(name, xf, tint_c=WHITE, s=1.0, shade=WHITE):
    """Drop a copy of kit `name` at placement `xf`, scaled by s; tinted parts take tint_c, everything takes shade."""
    KCOUNT[name] = KCOUNT.get(name, 0) + 1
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

def lamp_post(x, z, toward):
    """A street lamp whose head is at (x, 5.2, z) (the LAMP_ light), its post 0.7 m back from `toward`."""
    d = nrm((toward[0] - x, 0, toward[1] - z)); px, pz = x - d[0] * .7, z - d[2] * .7
    cyl('paint', .11, .07, 5.6, 8, C['dark'], X((px, 0, pz)), caps=(False, True))
    cyl('paint', .16, .16, .5, 8, C['dark'], X((px, 0, pz)), caps=(False, True))
    tube('paint', [(px, 5.55, pz), (px + d[0] * .3, 5.62, pz + d[2] * .3), (x, 5.55, z)], .04, 5, C['dark'])
    cyl('paint', .08, .3, .22, 10, C['dark'], X((x, 5.26, z)), caps=(True, True))
    cyl('flat', .26, .26, .04, 10, C['lampglass'], X((x, 5.22, z)), caps=(True, False))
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
        box('flat', (x - .5, 4.58, z - .25), (x + .5, 4.6, z + .25), C['lampglass'])
for z in (-30, -26):   # pump islands
    GRIME[0] = True; cbox('concrete', -38, z, 8, .2, 1.4, col=True); GRIME[0] = False
    for k, x in enumerate((-41, -35)):
        xf = X((x, .2, z)); pc = (C['red'], C['cream'])[k]
        box('paint', (-.4, 0, -.3), (.4, 1.6, .3), pc, xf)
        box('paint', (-.42, 1.6, -.32), (.42, 1.85, .32), C['cream'] if k == 0 else C['red'], xf)
        for f in (-1, 1):
            box('glass', (-.25, 1.0, f * .3 - .01), (.25, 1.35, f * .3 + .01), C['glass'], xf)
            box('flat', (-.18, 1.12, f * .31 - .005), (.18, 1.22, f * .31 + .005), lin((.55, .8, .45)), xf)
            tube('rubber', [xf.p((.4, 1.2, f * .18)), xf.p((.55, .9, f * .2)), xf.p((.6, .4, f * .22)), xf.p((.48, .2, f * .2)), xf.p((.42, .75, f * .22))], .025, 5, C['black'])
        col_box((-.42, 0, -.32), (.42, 1.85, .32), xf)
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
room(-54, 26, -40, 38, 3.0, {'n': [(-47, 1.1, 'door', 0, 2.15, 100, lin((.55, .2, .16))), (-51.5, 1.4, 'window'), (-43, 1.4, 'broken')],
                             'e': [(30, 1.4, 'window'), (35, 1.4, 'boarded')], 'w': [(32, 1.4, 'window')], 's': [(-50, 1.4, 'broken'), (-44, 1.4, 'window')]},
     'plaster', SAGE, innc=lin((.92, .88, .8)), trim=C['trim'])
GRIME[0] = True
wall('z', -47, 26.15, 37.85, 1, 3.0, .16, [(29, 1.1, 'open', 0, 2.1)], 'plaster', lin((.92, .88, .8)), 'plaster', lin((.92, .88, .8)))
r_a = gable_roof(-54, 26, -40, 38, 3.0, 'x', 32, 'shingle', lin((.75, .72, .72)), keep=(0, 1))
gable('z', -54, 26, 38, -1, 3.0, r_a, .3, 'plaster', SAGE); gable('z', -40, 26, 38, 1, 3.0, r_a, .3, 'plaster', SAGE)
box('brick', (-51.6, 3.0, 30.6), (-50.8, 3.0 + r_a + 1.1, 31.4), lin((.8, .75, .72)))   # chimney
GRIME[0] = False
# porch on the north side
box('wood', (-51, 0, 23.6), (-43, .3, 25.85), lin((.75, .66, .56)), col=True); box('wood', (-48, 0, 22.9), (-46, .15, 23.6), lin((.7, .6, .5)), col=True)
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
picket(-58, 22, -36, 22, gaps=[(10, 12)])
picket(-58, 42, -50, 42)
for x in (-44.3, -38.7): cyl('wood', .05, .05, 2.1, 5, lin((.55, .45, .35)), X((x, 0, 49.5))); col_cbox(x, 49.5, .12, 2.1, .12)
tube('rubber', sag((-44.3, 2.0, 49.5), (-38.7, 2.0, 49.5), .25, 6), .008, 3, lin((.8, .8, .78)))
cbox('wood', -44, 42, 3, .05, 1.4, lin((.7, .6, .5)), y0=.75); col_cbox(-44, 42, 3, .8, 1.4)
for u in (-45.3, -42.7):
    for v in (41.5, 42.5): cbox('wood', u, v, .08, .75, .08, lin((.6, .5, .4)))
barrel(-39, 46); barrel(-38.2, 46.6, mat='paint', color=C['blue']); crate(-37.5, 44, s=.8)
tree(-37, 29.5, 7.5, seed=3); tree(-57, 37, 8.5, seed=4); tree(-27.5, 55, 7, seed=5)
car(-15, 30, 0, C['teal']); car(-30, 56, 100, C['red'], wrecked=True)
cbox('paint', -46.5, 21.7, .25, .35, .45, lin((.25, .35, .55)), y0=1.0); cyl('wood', .04, .04, 1.0, 5, xf=X((-46.5, 0, 21.75)))   # mailbox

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
for k in range(24):
    a = 2 * math.pi * k / 24; rod('paint', (TX0 + math.cos(a) * 3.85, 11.03, TZ0 + math.sin(a) * 3.85), (TX0 + math.cos(a) * 3.85, 12.0, TZ0 + math.sin(a) * 3.85), .025, 4, C['dark'])
tube('paint', [(TX0 + math.cos(2 * math.pi * k / 24) * 3.85, 12.0, TZ0 + math.sin(2 * math.pi * k / 24) * 3.85) for k in range(25)], .03, 4, C['dark'])
lx, lz = TX0 - 2.5, TZ0 + 0
for s in (-.25, .25): rod('paint', (lx - .02, 0, lz + s), (lx + .6, 11, lz + s), .03, 4, C['dark'])
for k in range(36):
    y = .3 * k + .3; xx = lx + .6 * y / 11; rod('paint', (xx, y, lz - .25), (xx, y, lz + .25), .018, 4, C['dark'])
cbox('concrete', 54, 54, 5.6, .25, 5.6, y0=-.04)

# =====================================================================================================================
# along the roads: cars, drums, jersey barriers, utility poles with sagging wires, street lamps
# =====================================================================================================================
car(2.2, -30, 92, C['red']); car(-2.6, 34, 265, C['teal'], wrecked=True); car(32, 2.4, 8, C['cream']); car(-30, -2, 170, C['blue'])
for x, z in [(-12, -40), (13, 44), (40, -12), (-44, 12)]: barrel(x, z)
barrel(-11.2, -40.6, tipped=True)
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
POLES = {'ns': [(7, z) for z in (-74, -50, -35, 35, 50, 74)], 'ew': [(x, -7) for x in (-74, -50, -35, 35, 50, 74)]}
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
    rod('paint', (x, y + .3, z), (x, top, z), .012, 3, C['dark']); cyl('paint', .4, .12, .3, 12, C['dark'], X((x, y, z)), caps=(False, True)); cyl('flat', .1, .1, .05, 8, C['lampglass'], X((x, y - .02, z)))

# =====================================================================================================================
# the barricade ring: mixed scrap (sheets, pallets, doors, plywood, tyres) on I-beam posts, with gaps
# =====================================================================================================================
R, GAP = 62, 6.0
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
            kind = r.choices(['sheet', 'rusty', 'ply', 'pallet', 'door', 'tyres'], [5, 3, 2, 2, 1.2, .8])[0]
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
        if r.random() < .65: BRACES.append((axis, fixed, k + r.uniform(-.3, .3), inside, r.uniform(2.4, 3.1), r.uniform(1.5, 2.0)))
        k += r.uniform(2.6, 3.4)
    u = a + 1
    while u < b - 3:   # stretches of sandbags along the inside foot
        if r.random() < .16: BAGRUNS.append((axis, fixed, u, min(b - .5, u + r.uniform(2.5, 4.5)), inside))
        u += 4.5
    # a base of jersey-ish blocks and sandbags here and there
    p0, p1 = W(a, -.45), W(b, .45)
    col_box((min(p0[0], p1[0]), 0, min(p0[1], p1[1])), (max(p0[0], p1[0]), 4.3, max(p0[1], p1[1])))
BRACES, BAGRUNS = [], []
road_gaps = [(0, GAP)]; field = {'n': -38, 's': 38, 'w': 38, 'e': -38}
rr = random.Random(21)
for side, axis, fixed in [('n', 'x', -R), ('s', 'x', R), ('w', 'z', -R), ('e', 'z', R)]:
    gaps = sorted(road_gaps + [(field[side], 4.0)])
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
    (6.5, -27, 'scrap'), (-6, 31, 'scrap'), (29, 6.5, 'scrap'), (-27, -6, 'scrap'), (-12, -36, 'scrap'), (14, 40, 'scrap'),
    # the market (NE)
    (40, -33, 'crate'), (46.5, -49, 'crate'), (27.5, -50, 'scrap'), (36, -38.5, 'scrap'),
    # the gas station (NW)
    (-33, -28, 'fuel'), (-47, -47.5, 'fuel'), (-36, -16.5, 'scrap'), (-24.5, -39, 'scrap'), (-53, -50.8, 'crate'),
    # the houses (SW)
    (-51, 34, 'scrap'), (-43.5, 31, 'crate'), (-28, 44, 'crate'), (-50, 47, 'scrap'), (-36.5, 43.5, 'fuel'),
    # the depot (SE)
    (44, 43.5, 'crate'), (30, 39.5, 'crate'), (45.5, 39, 'fuel'), (24, 21.5, 'scrap'), (57, 49, 'crate'),
    # big wrecks against the town wall
    (52, -14, 'wreck'), (-55.5, 8, 'wreck'), (14, -55.5, 'wreck'), (-14, 55.5, 'wreck'), (55.5, 22, 'fuel'),
]
# ---- markers (as make-shelter-map.py) -----------------------------------------------------------------------------
markers = [('PLAYER_SPAWN', (0, 0, 7), 90)]
for side, (x, z) in {'n': (0, -68), 's': (0, 68), 'w': (-68, 0), 'e': (68, 0), 'nf': (-38, -68), 'sf': (38, 68), 'wf': (-68, 38), 'ef': (68, -38)}.items():
    markers.append(('ZSPAWN_start_' + side, (x, 0, z), 0, {'walk': True}))
TOWN = [(37, -24), (-38, -40), (-44, 30), (36, 20), (14, -48), (-12, 50), (50, -10), (-52, 4)]
for i, (x, z) in enumerate(TOWN): markers.append((f'ZSPAWN_town_{i}', (x, 0, z), 0))
lights = [(f'LAMP_{i}', (x, 5.2, z), (1, .78, .5), 60) for i, (x, z) in enumerate(LAMPS)]
lights += [('LAMP_market', (37, 4, -41), (.85, .9, 1), 45), ('LAMP_depot', (38, 5.2, 40), (1, .7, .45), 45), ('LAMP_station', (-38, 4.3, -28), (.85, 1, .9), 40)]

# ---- junk heaped against the inside of the wall, and the overgrowth ----------------------------------------------------
KEEP_CLEAR = [(x, z, 4.5 if k == 'wreck' else 3.0) for x, z, k in PILES] + [(x, z, 3) for x, z in TOWN]
def clear(x, z, extra=0): return all(math.hypot(x - a, z - b) > r + extra for a, b, r in KEEP_CLEAR)
jr = random.Random(5)
for k in range(-56, 57, 9):
    for side in range(4):
        if abs(k) < 6 or abs(abs(k) - 38) < 5: continue
        x, z = [(k, -R + 1.6), (k, R - 1.6), (-R + 1.6, k), (R - 1.6, k)][side]
        if not clear(x, z): continue
        yaw = 0 if side < 2 else 90; xf = X((x, 0, z), yaw + jr.uniform(-15, 15))
        kind = jr.choice(['drums', 'tyres', 'sheets', 'crates'])
        if kind == 'drums':
            for i in range(jr.randint(2, 4)): barrel(*xf.p((jr.uniform(-1, 1), 0, jr.uniform(-.4, .4)))[::2], col=False, color=jr.choice([WHITE, C['blue'], C['red']]), mat=jr.choice(['rust', 'paint']))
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
    if not clear(lo[0], lo[2], .3): continue
    c = lin((.58, .48, .38) if braces % 3 else (.5, .42, .34))
    rod('wood', hi, lo, .07, 4, c); cbox('wood', lo[0], lo[2], .3, .12, .3, yaw=0 if axis == 'x' else 90, color=tint(c, .85))
    braces += 1
br = random.Random(31)
for axis, fixed, u0, u1, inside in BAGRUNS:   # two courses of sandbags, staggered, against the inside foot
    m0, m1 = wpt(axis, fixed, u0, inside * .65), wpt(axis, fixed, u1, inside * .65)
    if not (clear(m0[0], m0[2], .5) and clear(m1[0], m1[2], .5)): continue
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
FIELDS = [(84, 86, 8, 30, 34), (-86, 84, -12, 32, 30), (85, -85, -6, 28, 32), (-84, -86, 14, 30, 30)]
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
                q = [(a0, y0, v0), (a1, y1, v0), (a1, y1, v1), (a0, y0, v1)]
                nx = -(y1 - y0) / (a1 - a0); nn = nrm((nx, 1, 0))
                g = fr.uniform(.92, 1.06); c = lin((.9 * shade * g, .76 * shade * g, .6 * shade * g))
                poly('dirt', q, c, xf, hint=(0, 1, 0), normals=[nn] * 4)
tr = random.Random(9)
for i in range(70):   # trees in the fields outside the wall
    for _ in range(20):
        a = tr.uniform(0, 2 * math.pi); d = tr.uniform(72, 104); x, z = math.cos(a) * d, math.sin(a) * d
        if abs(x) > 9 and abs(z) > 9 and max(abs(x), abs(z)) > 66 and not in_field(x, z) and all(math.hypot(x - m[1][0], z - m[1][2]) > 6 for m in markers): break
    tree(x, z, tr.uniform(6, 10), seed=100 + i, col=False)
for i in range(16):   # windbreaks of trees further out, the horizon's tree line
    a = 2 * math.pi * (i + tr.uniform(-.3, .3)) / 16; d = tr.uniform(130, 190)
    for k in range(tr.randint(3, 6)):
        x, z = math.cos(a) * d + tr.uniform(-12, 12), math.sin(a) * d + tr.uniform(-12, 12)
        if abs(x) > 9 and abs(z) > 9: tree(x, z, tr.uniform(9, 14), seed=300 + i * 10 + k, col=False, y0=max(0, far_h(x, z)))
for i in range(12):   # hay bales
    a = tr.uniform(0, 2 * math.pi); d = tr.uniform(68, 90); x, z = math.cos(a) * d, math.sin(a) * d
    if abs(x) < 9 or abs(z) < 9 or max(abs(x), abs(z)) < 66 or in_field(x, z): continue   # outside the wall's square (a radius alone put trees and bales in the gas station's shop on the diagonals)
    if i % 3 == 2:   # a short stack of square bales
        y0 = tr.uniform(0, 360)
        for k, (u, w, h) in enumerate(((-.52, 0, 0), (.52, 0, 0), (0, .05, .42))): prop('balesq', *X((x, 0, z), y0).p((u, h, w))[::2], yaw=y0 + tr.uniform(-6, 6), y=h)
    else: prop('bale', x, z, tr.uniform(0, 180))
gr = random.Random(13)
tufts = 0
for i in range(1400):
    x, z = gr.uniform(-75, 75), gr.uniform(-75, 75)
    if max(abs(x), abs(z)) < 21 and min(abs(abs(x) - 20), abs(abs(z) - 20)) > .8: continue   # the square stays clean (a few at its edge)
    if abs(x) < 5.4 or abs(z) < 5.4: continue   # not on the roads
    if any(a <= x <= c and b <= z <= d for a, b, c, d in ROOMS): continue   # not indoors
    near_wall = abs(abs(x) - R) < 2.5 or abs(abs(z) - R) < 2.5
    edge = min(abs(abs(x) - 6.5), abs(abs(z) - 6.5)) < 1.5
    if not (near_wall or edge or gr.random() < .25): continue
    grass_tuft(x, z, gr.uniform(.7, 1.4), seed=i, color=lin((1, gr.uniform(.85, 1), gr.uniform(.7, .9)))); tufts += 1

# ---- the prop kit round town: signs, hydrants, cones, sandbag nests, propane, AC units, transformers, tarps, rubble ---
def ok(x, z, r=1.0): return clear(x, z, r)
for x, z, yaw, kind in [(-7.6, 56, 0, 'town'), (7.6, -56, 180, 'town'), (-6.3, -22, 180, 'stop'), (6.3, 22, 0, 'stop'), (22, -6.3, 90, 'stop'),
                        (-22, 6.3, -90, 'stop'), (6.3, -46, 180, 'yield'), (-46, -6.3, -90, 'yield'), (-6.3, 44, 0, 'speed'), (48, 6.3, 90, 'speed')]:
    if kind != 'town': yaw += 180   # the road signs face the square, where the players are; the town signs the gates
    if ok(x, z, .3): prop('sign_' + kind, x, z, yaw + rng.uniform(-4, 4), col=(.12, 2.5, .12))
for x, z in [(-6.4, 26), (6.4, -38), (40, 6.4), (-38, -6.4)]:
    if ok(x, z, .4): prop('hydrant', x, z, rng.uniform(0, 90), col=(.34, .82, .34))
for x, z, tip in [(-4.4, -42.8, 0), (-1.6, -42.6, 0), (-4.5, -45.3, 0), (-1.4, -45.4, 1), (1.6, 31, 0), (1.7, 33, 0), (1.5, 35.2, 1), (1.4, 37.2, 0), (55, -3, 0), (57, -1.5, 1)]:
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
    if ok(cx, cz, 2.2): sandbag_nest(cx, cz)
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

# ---- checks: no pile or marker inside a collision box ------------------------------------------------------------------
def inside_col(x, z, y=.5, pad=0):
    hits = []
    for k, P in enumerate(COL):
        if P[0][1] > y + .4 or P[4][1] < y: continue   # boxes only; the ground and things under/over the probe are skipped
        if max(p[1] for p in P) < .3: continue
        # point in the hexa's footprint (a convex quad, bottom face)
        q = P[:4]; ok = True; sgn = 0
        for i in range(4):
            a, b = q[i], q[(i + 1) % 4]; cz = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])
            ln = math.hypot(b[0] - a[0], b[2] - a[2]) or 1
            d = cz / ln
            s = 1 if cz > 0 else -1
            if sgn == 0: sgn = s
            if d * sgn < -pad: ok = False; break
        if ok and P[0][1] > -.5: hits.append(k)
    return hits
bad = [(x, z, k) for x, z, k in PILES if inside_col(x, z, pad=(1.2 if k == 'wreck' else .45))]
bad += [(m[0], m[1]) for m in markers if inside_col(m[1][0], m[1][2], pad=.5)]
print('KIT placed (copies, triangles):', ', '.join('%s %d/%dk' % (n, c, c * len(KITS[n]) // 1000) for n, c in sorted(KCOUNT.items(), key=lambda t: -t[1] * len(KITS[t[0]]))))
print('CHECK piles/markers in collision:', bad or 'none')

# =====================================================================================================================
# write the GLB
# =====================================================================================================================
def write_glb():
    TXN, GEN = {}, {}
    def tex_file(name):
        if name in TXN: return TXN[name]
        g = name[:-2] if name.endswith('_n') else name
        if g not in GEN: GEN[g] = getattr(TX, g)()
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
        if m == 'tuft': md.update(alphaMode='MASK', alphaCutoff=.5, doubleSided=True)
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
    (OUT.parent / 'piles.json').write_text(json.dumps({'scale': 39.37, 'piles': [[x, z, k] for x, z, k in PILES]}, separators=(',', ':')))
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
