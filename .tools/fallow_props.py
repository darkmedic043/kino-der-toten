"""Fallow Crossing's prop kit, modelled in Blender (run inside build_fallow_map.py's Blender).

Each prop is a few Blender objects (bmesh, lathes, bevel / subsurf / boolean modifiers), evaluated once and harvested
into a triangle list: (material, 3 game-space points, 3 normals, 3 atlas UVs, colour, tinted). Normals are worked out
here by angle (hard edges stay hard, rounded parts smooth), UVs by projecting each triangle into a region of the
`kit` / `kitm` atlases (fallow_kit_tex.py). Blender coordinates are x forward, y left, z up; game = (x, z, -y).
build_fallow_map.py's `place(kit, xf, tint)` drops a copy into the map buckets."""
import bpy, bmesh, math
from mathutils import Vector, Matrix, noise
from fallow_textures import KIT, KITM   # (fallow_textures pulls in fallow_kit_tex; importing that first is circular)

ATLAS = {'kit': KIT, 'kitm': KITM}
TAU = 2 * math.pi
WHITE = (1, 1, 1)

def reg(mat, name, inset=3):
    x0, y0, x1, y1 = ATLAS[mat][name]; return ((x0 + inset) / 1024, (y0 + inset) / 1024, (x1 - inset) / 1024, (y1 - inset) / 1024)
def at(r, u, v):   # local 0..1 (v = 0 at the top of the region) -> atlas UV
    u = min(1, max(0, u)); v = min(1, max(0, v)); return (r[0] + (r[2] - r[0]) * u, r[1] + (r[3] - r[1]) * v)

# ---- UV projections (pts = 3 local Vectors, n = the triangle's local normal) -------------------------------------
def uv_box(regions, lo, hi):
    """Each triangle projected along its dominant axis; regions = {'+x': (mat, name), ..., 'side': default}."""
    d = [hi[i] - lo[i] or 1 for i in range(3)]
    def f(pts, n):
        a = max(range(3), key=lambda i: abs(n[i])); s = '+' if n[a] > 0 else '-'; key = s + 'xyz'[a]
        r = reg(*regions.get(key, regions.get('side' if a < 2 else 'top', regions.get('side'))))
        out = []
        for p in pts:
            x, y, z = [(p[i] - lo[i]) / d[i] for i in range(3)]
            if a == 0: u, v = (y if s == '+' else 1 - y), 1 - z
            elif a == 1: u, v = (1 - x if s == '+' else x), 1 - z
            else: u, v = x, (1 - y if s == '+' else y)
            out.append(at(r, u, v))
        return out
    return f

def uv_cyl(mat, name, z0, z1, axis=2):
    """Wrapped round `axis` once (u = angle), v down the height."""
    r = reg(mat, name); ax = [i for i in range(3) if i != axis]
    def f(pts, n):
        us = [(math.atan2(p[ax[1]], p[ax[0]]) / TAU) % 1 for p in pts]
        if max(us) - min(us) > .5: us = [u if u > .5 else 1.0 for u in us]   # across the seam: squeeze onto the edge
        return [at(r, u, 1 - (p[axis] - z0) / (z1 - z0)) for u, p in zip(us, pts)]
    return f

def uv_disc(mat, name, rad, axis=2, flip=False):
    r = reg(mat, name); ax = [i for i in range(3) if i != axis]
    def f(pts, n):
        return [at(r, .5 + (-1 if flip else 1) * p[ax[0]] / (2 * rad), .5 - p[ax[1]] / (2 * rad)) for p in pts]
    return f

def uv_flat(mat, name):
    r = reg(mat, name); c = at(r, .5, .5)
    return lambda pts, n: [c, c, c]

def uv_split(test, a, b):   # a where test(n, pts) holds, else b
    return lambda pts, n: a(pts, n) if test(n, pts) else b(pts, n)

# ---- geometry -------------------------------------------------------------------------------------------------------
LIVE = []
def obj(name, me):
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); LIVE.append(ob); return ob

def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update(); return obj(name, me)

def from_bm(name, bm):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); return obj(name, me)

def cube(name, lo, hi, bevel=0, seg=1):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector(((lo[i] + hi[i]) / 2 + v.co[i] * (hi[i] - lo[i]) for i in range(3)))
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, profile=.5, affect='EDGES', clamp_overlap=True)
    return from_bm(name, bm)

def lathe(name, prof, seg=16, phase=0.0):
    """prof = [(r, z), ...] bottom to top; r = 0 ends close to a point."""
    verts, faces, rings = [], [], []
    for r, z in prof:
        if r < 1e-6: rings.append([len(verts)]); verts.append((0, 0, z))
        else:
            rings.append(list(range(len(verts), len(verts) + seg)))
            verts += [(r * math.cos(TAU * (k + phase) / seg), r * math.sin(TAU * (k + phase) / seg), z) for k in range(seg)]
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1: continue
        for k in range(seg):
            if len(a) == 1: faces.append((a[0], b[(k + 1) % seg], b[k]))
            elif len(b) == 1: faces.append((a[k], a[(k + 1) % seg], b[0]))
            else: faces.append((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    return mesh(name, verts, faces)

def prism(name, outline, y0, y1, taper=1.0):
    """An (x, z) outline (counter-clockwise seen from -y) extruded across y; the top (+z) can taper in y."""
    n = len(outline); zs = [p[1] for p in outline]; zlo, zhi = min(zs), max(zs)
    def yy(y, z): k = 1 - (1 - taper) * (z - zlo) / (zhi - zlo or 1); return y * k
    verts = [(x, yy(y0, z), z) for x, z in outline] + [(x, yy(y1, z), z) for x, z in outline]
    faces = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
    ob = mesh(name, verts, faces)
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    return ob

def mod(ob, kind, **kw):
    m = ob.modifiers.new(kind.lower(), kind)
    for k, v in kw.items(): setattr(m, k, v)
    return m

def displace(ob, amp, scale, seed=0, keep_floor=True, axes=(1, 1, 1)):
    off = Vector((seed * 7.1, seed * 3.3, seed * 5.7))
    for v in ob.data.vertices:
        if keep_floor and v.co.z < 1e-3: continue
        d = noise.noise_vector(v.co * scale + off)
        v.co += Vector((d.x * axes[0], d.y * axes[1], d.z * axes[2])) * amp
    ob.data.update()

# ---- harvest --------------------------------------------------------------------------------------------------------
def harvest(ob, uvf, mats, colors, tinted, smooth=35, xf=None):
    """Triangles of `ob` after its modifiers. mats/colors/tinted are per material slot index (lists)."""
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg); me = ev.to_mesh(); me.calc_loop_triangles()
    M = (xf or Matrix.Identity(4)) @ ob.matrix_world; NM = M.to_3x3().inverted().transposed()
    co = [v.co.copy() for v in me.vertices]
    tris = [(tuple(t.vertices), t.normal.copy(), t.area, t.material_index) for t in me.loop_triangles]
    at_v = {}
    for i, (vs, n, a, _) in enumerate(tris):
        for v in vs: at_v.setdefault(v, []).append(i)
    cs = math.cos(math.radians(smooth)); out = []
    for vs, n, a, mi in tris:
        if a < 1e-9: continue
        ns = []
        for v in vs:
            s = Vector()
            for j in at_v[v]:
                nj = tris[j][1]
                if nj.dot(n) >= cs: s += nj * max(tris[j][2], 1e-6)
            ns.append((s if s.length > 1e-9 else n).normalized())
        pts = [co[v] for v in vs]; mi = min(mi, len(mats) - 1)
        uv = uvf[mi](pts, n) if isinstance(uvf, (list, tuple)) else uvf(pts, n)
        P = [M @ p for p in pts]; N = [(NM @ q).normalized() for q in ns]
        out.append((mats[mi], tuple((p.x, p.z, -p.y) for p in P), tuple((q.x, q.z, -q.y) for q in N), tuple(uv), colors[mi], tinted[mi]))
    ev.to_mesh_clear()
    return out

def clear():
    for ob in LIVE:
        me = ob.data; bpy.data.objects.remove(ob, do_unlink=True)
        if me and me.users == 0: bpy.data.meshes.remove(me)
    LIVE.clear()

def part(ob, uvf, mat='kit', color=WHITE, tinted=False, smooth=35, mats=None, colors=None, tints=None, xf=None):
    return harvest(ob, uvf, mats or [mat], colors or [color], tints or [tinted], smooth, xf)

# ---- the props ------------------------------------------------------------------------------------------------------
def k_crate(name='crate', s=1.0):
    ob = cube('crate', (-s / 2, -s / 2, 0), (s / 2, s / 2, s), bevel=.03 * s)
    return part(ob, uv_box({'side': ('kit', name), 'top': ('kit', name)}, (-s / 2, -s / 2, 0), (s / 2, s / 2, s)), 'kit', smooth=20)

def k_cardboard(w=.6, d=.45, h=.42):
    ob = cube('box', (-w / 2, -d / 2, 0), (w / 2, d / 2, h), bevel=.012, seg=2)
    displace(ob, .012, 3, 1)
    return part(ob, uv_box({'side': ('kit', 'cardboard'), 'top': ('kit', 'cardboard')}, (-w / 2, -d / 2, 0), (w / 2, d / 2, h)), 'kit', smooth=40)

DRUM = [(0, .02), (.27, .02), (.29, 0), (.302, .012), (.296, .035), (.288, .05), (.288, .285), (.3, .295), (.3, .315), (.288, .325),
        (.288, .565), (.3, .575), (.3, .595), (.288, .605), (.288, .85), (.3, .868), (.306, .884), (.292, .892), (.276, .876), (0, .876)]
def k_drum():
    ob = lathe('drum', DRUM, 18)
    top = lambda n, p: abs(n.z) > .75 and min(q.z for q in p) > .8 or (n.z < -.75 and max(q.z for q in p) < .06)
    return part(ob, uv_split(top, uv_disc('kitm', 'drumtop', .3), uv_cyl('kitm', 'drum', 0, .89)), 'kitm', tinted=True, smooth=40)

TYRE = [(.2, .1), (.19, 0), (.2, -.1), (.29, -.122), (.345, -.11), (.362, -.075), (.365, 0), (.362, .075), (.345, .11), (.29, .122), (.2, .1)]
def tyre_ob(name, k=1.0, seg=20):
    ob = lathe(name, [(r * k, z * k) for r, z in TYRE], seg); return ob
def tyre_uv(k=1.0):
    tread = uv_cyl('kit', 'tread', -.12 * k, .12 * k)
    def f(pts, n):
        if abs(n.z) > .6: return uv_disc('kit', 'sidewall', .37 * k, flip=n.z < 0)(pts, n)
        return tread(pts, n)
    return f
def k_tyre():
    return part(tyre_ob('tyre'), tyre_uv(), 'kit', color=(.9, .9, .9), smooth=60)
TYRE_LO = [(.2, .1), (.2, -.1), (.31, -.122), (.365, -.055), (.365, .055), (.31, .122), (.2, .1)]
def k_tyre_lo():   # the stacks in the barricades and junk heaps: 120 triangles instead of 400
    return part(lathe('tyrelo', TYRE_LO, 10), tyre_uv(), 'kit', color=(.9, .9, .9), smooth=60)

RIM = [(0, .02), (.06, .03), (.1, .03), (.19, .015), (.205, -.02), (.2, -.06), (0, -.06)]

def k_car(wreck=False):
    """A 1980s-ish saloon, 4.6 m. Body tinted by the paint colour."""
    T = []
    lift = -.1 if wreck else 0
    side = [(-2.24, .3), (2.2, .3), (2.3, .46), (2.27, .74), (2.0, .8), (1.0, .9), (-1.5, .93), (-2.16, .88), (-2.28, .6)]
    body = prism('body', side, -.88, .88)
    for sx in (-1.38, 1.4):   # wheel arches
        cut = lathe('arch', [(0, -1), (.42, -1), (.42, 1), (0, 1)], 20); cut.rotation_euler = (math.pi / 2, 0, 0); cut.location = (sx, 0, .33)
        cut.hide_set(True); bpy.context.view_layer.update()
        b = mod(body, 'BOOLEAN', operation='DIFFERENCE', object=cut)
        try: b.solver = 'EXACT'
        except TypeError: pass
    mod(body, 'BEVEL', width=.07, segments=3, limit_method='ANGLE', angle_limit=math.radians(25))
    lo, hi = Vector((-2.3, -.9, 0)), Vector((2.3, .9, 1.6))
    def body_uv(pts, n):
        if abs(n.y) > .55:   # the sides: the body region, laid out along the car
            r = reg('kitm', 'body'); return [at(r, (p.x + 2.3) / 4.6 if n.y < 0 else (2.3 - p.x) / 4.6, 1 - p.z / 1.6) for p in pts]
        if n.x > .6 and max(p.z for p in pts) < .82:   # the nose: grille, plate
            r = reg('kitm', 'grille'); return [at(r, (p.y + .88) / 1.76, 1 - (p.z - .28) / .54) for p in pts]
        r = reg('kitm', 'body'); return [at(r, (p.x + 2.3) / 4.6, .05 + .22 * (p.y + .9) / 1.8) for p in pts]   # tops: the clean upper band
    xf = Matrix.Translation((0, 0, lift)) @ (Matrix.Rotation(math.radians(-3), 4, 'X') if wreck else Matrix.Identity(4))
    T += part(body, body_uv, 'kitm', tinted=True, smooth=30, xf=xf)
    # the glasshouse: bevelled, its big faces inset as windows (slot 1 = glass)
    cab = prism('cab', [(1.0, .88), (-1.5, .9), (-1.12, 1.42), (.22, 1.45)], -.8, .8, taper=.86)
    bm = bmesh.new(); bm.from_mesh(cab.data)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=.05, segments=2, profile=.5, affect='EDGES', clamp_overlap=True)
    big = [f for f in bm.faces if f.calc_area() > .12 and f.normal.z < .86 and f.normal.z > -.5]
    res = bmesh.ops.inset_individual(bm, faces=big, thickness=.07, depth=-.015)
    for f in big: f.material_index = 1
    bm.to_mesh(cab.data); bm.free()
    T += part(cab, [body_uv, uv_flat('kitm', 'steel')], mats=['kitm', 'glass'], colors=[WHITE, (.3, .34, .36) if wreck else (.55, .62, .66)], tints=[True, False], smooth=30, xf=xf)
    if wreck:   # a dent in the roof and the bonnet
        pass
    for e in (-1, 1):   # bumpers, lights, mirrors
        bx = 2.3 * e
        bump = cube('bump', (min(bx, bx + .08 * e) - .02, -.9, .26), (max(bx, bx + .08 * e), .9, .44), bevel=.03, seg=2)
        T += part(bump, uv_box({'side': ('kitm', 'steel'), 'top': ('kitm', 'steel')}, (-2.4, -.9, .2), (2.4, .9, .5)), 'kitm', color=(.22, .22, .23), smooth=40, xf=xf)
        for sy in (-.62, .62):
            lx = 2.27 if e > 0 else -2.27
            lt = cube('lamp', (lx - .04, sy - .17, .6), (lx + .04, sy + .17, .72), bevel=.015)
            T += part(lt, uv_flat('kitm', 'steel'), 'flat', color=(1, .93, .75) if e > 0 else (.62, .1, .08), smooth=40, xf=xf)
    for sy in (-1, 1):
        mir = cube('mirror', (.85, sy * .86 - .07, .96), (1.0, sy * .86 + .07, 1.06), bevel=.02)
        mir.location = (0, sy * .06, 0)
        T += part(mir, uv_flat('kitm', 'steel'), 'kitm', tinted=True, smooth=40, xf=xf)
    for sx in (-1.38, 1.4):
        for sy in (-.76, .76):
            if wreck and sx > 0 and sy > 0: continue   # a wheel gone
            m = Matrix.Translation((sx, sy, .33 + (lift * .4 if wreck else 0))) @ Matrix.Rotation(math.pi / 2 * (-1 if sy > 0 else 1), 4, 'X')
            T += part(tyre_ob('wheel', .92, 16), tyre_uv(.92), 'kit', color=(.9, .9, .9), smooth=60, xf=m)
            T += part(lathe('rim', [(r * .92, z + .09) for r, z in RIM], 14), uv_disc('kitm', 'rim', .2 * .92), 'kitm', color=(.55, .45, .38) if wreck else (.9, .9, .9), smooth=40, xf=m)
    if wreck:   # a brake drum on a block where the wheel was
        m = Matrix.Translation((1.4, .7, .2)); T += part(cube('block', (-.2, -.15, -.2), (.2, .15, .1), .02), uv_box({'side': ('kit', 'rubble')}, (-.2, -.15, -.2), (.2, .15, .1)), 'kit', smooth=30, xf=m)
    return T

def k_dumpster():
    T = []; w, d, h = 1.9, 1.15, 1.1
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        x, y, z = v.co; v.co = Vector((x * w, y * d, (z + .5) * h + .18))
        if z > 0 and y > 0: v.co.z += .12   # the back is taller
        if z < 0: v.co.y *= .9
    bmesh.ops.bevel(bm, geom=[e for e in bm.edges], offset=.03, segments=2, profile=.5, affect='EDGES', clamp_overlap=True)
    ob = from_bm('dump', bm); lo, hi = Vector((-w / 2, -d / 2, .18)), Vector((w / 2, d / 2, h + .3))
    T += part(ob, uv_box({'side': ('kitm', 'ribbed'), 'top': ('kitm', 'steel')}, lo, hi), 'kitm', tinted=True, smooth=30)
    for sx in (-.48, .48):   # two lids, one propped open
        lid = cube('lid', (-.46, -.6, 0), (.46, .6, .04), bevel=.01)
        lid.location = (sx, 0, h + .18 + .07); lid.rotation_euler = (math.radians(-8 if sx < 0 else 60), 0, 0)
        if sx > 0: lid.location = (sx, .55, h + .18 + .12)
        T += part(lid, uv_box({'side': ('kitm', 'steel'), 'top': ('kitm', 'steel')}, Vector((-.5, -.6, 0)), Vector((.5, .6, .05))), 'kitm', color=(.12, .12, .12), smooth=30)
    for sx in (-.75, .75):
        for sy in (-.4, .4):
            wh = lathe('cast', [(0, -.04), (.08, -.04), (.08, .04), (0, .04)], 10); wh.rotation_euler = (math.pi / 2, 0, 0); wh.location = (sx, sy, .08)
            T += part(wh, uv_flat('kit', 'tread'), 'kit', smooth=40)
    return T

def k_cone():
    T = part(cube('base', (-.19, -.19, 0), (.19, .19, .035), .01), uv_flat('kit', 'cone'), 'kit', color=(.55, .3, .2), smooth=30)
    ob = lathe('cone', [(.155, .03), (.15, .05), (.04, .7), (.028, .72), (0, .72)], 14)
    return T + part(ob, uv_cyl('kit', 'cone', .03, .72), 'kit', smooth=60)

def k_hydrant():
    ob = lathe('hyd', [(0, 0), (.16, 0), (.16, .05), (.12, .07), (.11, .1), (.11, .56), (.14, .58), (.14, .62), (.1, .64), (.09, .72), (.04, .76), (.03, .82), (0, .82)], 14)
    T = part(ob, uv_cyl('kitm', 'steel', 0, .82), 'kitm', color=(.78, .14, .1), smooth=50)
    for a in (0, math.pi):
        nz = lathe('noz', [(0, 0), (.05, 0), (.05, .14), (.065, .14), (.065, .17), (0, .17)], 10)
        nz.rotation_euler = (0, math.pi / 2, a); nz.location = (0, 0, .42)
        T += part(nz, uv_cyl('kitm', 'steel', 0, .17), 'kitm', color=(.78, .14, .1), smooth=50)
    return T

def k_sandbag():
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.x - e.verts[1].co.x) > .5], cuts=2, use_grid_fill=True)
    for v in bm.verts:
        x, y, z = v.co; v.co = Vector((x * .62, y * .34 * (1 - .25 * (abs(x) > .45)), (z + .5) * .16))
    ob = from_bm('bag', bm); mod(ob, 'SUBSURF', levels=1, render_levels=1); displace(ob, .015, 4, 3, keep_floor=False)
    lo, hi = Vector((-.31, -.17, 0)), Vector((.31, .17, .16))
    return part(ob, uv_box({'side': ('kit', 'burlap'), 'top': ('kit', 'burlap')}, lo, hi), 'kit', smooth=75)

def k_bale_round():
    ob = lathe('bale', [(0, -.6), (.62, -.6), (.72, -.55), (.76, -.45), (.76, .45), (.72, .55), (.62, .6), (0, .6)], 20)
    ob.rotation_euler = (math.pi / 2, 0, 0); ob.location = (0, 0, .74)
    end = lambda n, p: abs(n.z) > .8
    return part(ob, uv_split(end, uv_disc('kit', 'baleend', .76), uv_cyl('kit', 'straw', -.6, .6)), 'kit', smooth=40)

def k_bale_square():
    ob = cube('sq', (-.5, -.24, 0), (.5, .24, .42), bevel=.04, seg=2); displace(ob, .02, 5, 9)
    T = part(ob, uv_box({'side': ('kit', 'straw'), 'top': ('kit', 'straw')}, Vector((-.5, -.24, 0)), Vector((.5, .24, .42))), 'kit', smooth=40)
    for sx in (-.22, .22):
        tw = cube('twine', (sx - .012, -.255, -.01), (sx + .012, .255, .435))
        T += part(tw, uv_flat('kit', 'burlap'), 'kit', color=(.45, .2, .12), smooth=20)
    return T

def k_bag(seed=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=9, ring_count=6, radius=1)
    ob = bpy.context.active_object; LIVE.append(ob)
    for v in ob.data.vertices: v.co = Vector((v.co.x * .32, v.co.y * .28, max(0, (v.co.z + 1) * .26 - .02)))
    displace(ob, .05, 3.5, seed, keep_floor=True)
    T = part(ob, uv_box({'side': ('kit', 'bag'), 'top': ('kit', 'bag')}, Vector((-.32, -.28, 0)), Vector((.32, .28, .52))), 'kit', smooth=70)
    knot = lathe('knot', [(.06, .5), (.02, .56), (.05, .64), (0, .66)], 7)
    return T + part(knot, uv_flat('kit', 'bag'), 'kit', smooth=60)

def k_ac():
    lo, hi = Vector((-.4, -.3, 0)), Vector((.4, .3, .62))
    ob = cube('ac', lo, hi, bevel=.02, seg=2)
    return part(ob, uv_box({'+y': ('kitm', 'acfan'), '-y': ('kitm', 'steel'), 'side': ('kitm', 'steel'), 'top': ('kitm', 'grille')}, lo, hi), 'kitm', color=(.86, .86, .84), smooth=30)

def k_propane():
    ob = lathe('lpg', [(0, 0), (.15, 0), (.16, .02), (.16, .85), (.13, .95), (.07, .99), (0, 1.0)], 14)
    T = part(ob, uv_cyl('kitm', 'steel', 0, 1), 'kitm', tinted=True, smooth=50)
    col = lathe('collar', [(.06, .96), (.09, .97), (.09, 1.12), (.08, 1.12), (.08, .98), (.06, .98)], 10)
    return T + part(col, uv_cyl('kitm', 'galv', .96, 1.12), 'kitm', smooth=40)

def k_transformer():
    ob = lathe('xf', [(0, 0), (.3, 0), (.32, .03), (.32, .78), (.34, .8), (.34, .84), (.25, .9), (0, .92)], 16)
    T = part(ob, uv_cyl('kitm', 'galv', 0, .92), 'kitm', color=(.75, .78, .76), smooth=45)
    for a in (0, 2.1, 4.2):
        ins = lathe('ins', [(0, .9), (.04, .9), (.05, .93), (.03, .95), (.05, .98), (.03, 1.0), (.045, 1.03), (0, 1.05)], 8)
        ins.location = (.15 * math.cos(a), .15 * math.sin(a), 0)
        T += part(ins, uv_flat('kitm', 'steel'), 'kitm', color=(.45, .32, .22), smooth=50)
    return T

SIGNS = {'stop': (0, 0), 'yield': (1, 0), 'speed': (0, 1), 'town': (1, 1)}
def k_sign(kind):
    T = part(lathe('post', [(0, 0), (.04, 0), (.04, 2.5), (0, 2.5)], 8), uv_cyl('kitm', 'galv', 0, 2.5), 'kitm', smooth=50)
    cx, cy = SIGNS[kind]; x0, y0, x1, y1 = KITM['signs']; q = (x1 - x0) // 2
    cell = (x0 + cx * q, y0 + cy * q)
    if kind == 'stop': out = [(.38 * math.cos(math.pi / 8 + k * math.pi / 4), .38 * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)]; zc, s = 2.1, .38
    elif kind == 'yield': out = [(-.42, .32), (0, -.4), (.42, .32)][::-1]; zc, s = 2.1, .42
    elif kind == 'speed': out = [(-.3, -.38), (.3, -.38), (.3, .38), (-.3, .38)]; zc, s = 2.05, .38
    else: out = [(-.55, -.4), (.55, -.4), (.55, .4), (-.55, .4)]; zc, s = 2.0, .55
    pts = [(u, z + zc) for u, z in out]
    plate = prism('plate', [(p[0], p[1]) for p in pts], -.06, -.045)   # faces -y (towards the viewer in Blender's front view)
    plate.rotation_euler = (0, 0, 0)
    sc = (q - 6) / 1024
    def f(pts_, n):
        if n.y < -.8:   # the face
            return [((cell[0] + 3) / 1024 + (p.x / (2 * s) + .5) * sc, (cell[1] + 3) / 1024 + (.5 - (p.z - zc) / (2 * s)) * sc) for p in pts_]
        return uv_flat('kitm', 'galv')(pts_, n)
    return T + part(plate, f, 'kitm', smooth=20)

def k_tarp(seed=0, w=2.6, d=1.9):
    """A tarpaulin over a heap: a grid draped over a few hidden lumps."""
    r = __import__('random').Random(seed); lumps = [(r.uniform(-.6, .6) * w / 2, r.uniform(-.5, .5) * d / 2, r.uniform(.4, .8), r.uniform(.35, .7)) for _ in range(4)]
    nx, ny = 14, 10; verts, faces = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x, y = (i / nx - .5) * w, (j / ny - .5) * d
            hgt = max(0, max(hh * (1 - ((x - lx) ** 2 + (y - ly) ** 2) / rr ** 2) for lx, ly, rr, hh in lumps))
            edge = min(i, nx - i, j, ny - j); hgt *= min(1, edge / 2.2)
            hgt += .03 * noise.noise(Vector((x * 3, y * 3, seed))) + .01
            verts.append((x, y, hgt))
    for j in range(ny):
        for i in range(nx): a = j * (nx + 1) + i; faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    ob = mesh('tarp', verts, faces)
    return part(ob, lambda pts, n: [at(reg('kit', 'canvas'), p.x / w + .5, .5 - p.y / d) for p in pts], 'kit', tinted=True, smooth=55)

def k_rubble(seed=0, rad=1.4, hgt=.7):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=1)
    ob = bpy.context.active_object; LIVE.append(ob)
    for v in ob.data.vertices: v.co = Vector((v.co.x * rad, v.co.y * rad * .8, max(0, v.co.z) * hgt))
    displace(ob, .18, 1.6, seed, keep_floor=True, axes=(1, 1, .6))
    for v in ob.data.vertices: v.co.z = max(0, v.co.z)
    return part(ob, lambda pts, n: [at(reg('kit', 'rubble'), (p.x / rad * .5 + .5), .5 - p.y / rad * .5) for p in pts], 'kit', smooth=35)

def k_wire(length=6.0, r=.22):
    """A coil of barbed wire, along x."""
    T = []; turns = int(length / .35); pts = []
    for k in range(turns * 10 + 1):
        a = k / 10 * TAU; pts.append((k / (turns * 10) * length - length / 2, r * math.cos(a), r + r * math.sin(a)))
    verts, faces, sides = [], [], 3
    for i, p in enumerate(pts):
        for s in range(sides):
            a = s / sides * TAU; verts.append((p[0], p[1] + .008 * math.cos(a), p[2] + .008 * math.sin(a)))
    for i in range(len(pts) - 1):
        for s in range(sides): a, b = i * sides + s, i * sides + (s + 1) % sides; faces.append((a, b, b + sides, a + sides))
    return part(mesh('wire', verts, faces), uv_flat('kitm', 'galv'), 'kitm', color=(.5, .46, .42), smooth=80)

def k_cans():
    """A shelf row of tins: 6 cylinders with label UVs from the 8x4 label grid."""
    T = []; x0, y0, x1, y1 = KIT['labels']; cw = (x1 - x0) / 8
    import random as _r; r = _r.Random(4)
    for k in range(6):
        ci, cj = r.randrange(8), r.randrange(4); cell = (x0 + ci * cw + 2, y0 + cj * cw + 2, x0 + (ci + 1) * cw - 2, y0 + (cj + 1) * cw - 2)
        ob = lathe('can', [(0, 0), (.05, 0), (.05, .13), (0, .13)], 10); ob.location = (k * .11 - .28, 0, 0)
        def f(pts, n, cell=cell):
            if abs(n.z) > .7: c = ((cell[0] + cell[2]) / 2048, (cell[1] + cell[3]) / 2048); return [c, c, c]
            us = [(math.atan2(p.y, p.x) / TAU) % 1 for p in pts]
            if max(us) - min(us) > .5: us = [min(u, .999) if u > .5 else 0 for u in us]
            return [((cell[0] + u * (cell[2] - cell[0])) / 1024, (cell[1] + (1 - p.z / .13) * (cell[3] - cell[1])) / 1024) for u, p in zip(us, pts)]
        T += part(ob, f, 'kit', smooth=50)
    return T

# ---- furniture for the houses and the shop (front = local +x; game yaw 0 faces +x) -----------------------------------
WOOD = ('kit', 'slat'); CLOTH = ('kit', 'canvas'); STEEL = ('kitm', 'steel')
def bx(lo, hi, rg=WOOD, color=WHITE, tinted=False, bevel=.01, seg=1, top=None, front=None, smooth=30):
    """A bevelled box with its own box UVs; top / front = other regions for +z / +x."""
    lo, hi = Vector(lo), Vector(hi); ob = cube('f', lo, hi, bevel=bevel, seg=seg)
    regs = {'side': rg, 'top': top or rg}
    if front: regs['+x'] = front
    return part(ob, uv_box(regs, lo, hi), rg[0], color=color, tinted=tinted, smooth=smooth)

def legs(x0, x1, y0, y1, h, t=.045, color=(.6, .42, .28)):
    return sum((bx((x - t / 2, y - t / 2, 0), (x + t / 2, y + t / 2, h), color=color, bevel=0) for x in (x0, x1) for y in (y0, y1)), [])

def k_table():   # kitchen table, 1.4 x 0.85
    return bx((-.7, -.43, .71), (.7, .43, .76), color=(.75, .55, .38), bevel=.012) + legs(-.62, .62, -.35, .35, .71) \
        + bx((-.62, -.37, .6), (.62, .37, .66), color=(.6, .42, .28), bevel=0)

def k_chair():
    T = bx((-.22, -.22, .44), (.22, .22, .48), color=(.72, .52, .36)) + legs(-.19, .19, -.19, .19, .44)
    T += bx((-.22, -.21, .48), (-.18, -.17, .95), color=(.6, .42, .28), bevel=0) + bx((-.22, .17, .48), (-.18, .21, .95), color=(.6, .42, .28), bevel=0)
    for z in (.66, .8, .92): T += bx((-.22, -.18, z), (-.19, .18, z + .06), color=(.72, .52, .36), bevel=0)
    return T

def k_sofa():   # 2 m, fabric tinted
    T = bx((-.45, -1, .12), (.4, 1, .42), CLOTH, tinted=True, bevel=.05, seg=2, smooth=50)   # base
    T += bx((-.45, -1, .42), (-.22, 1, .88), CLOTH, tinted=True, bevel=.06, seg=2, smooth=50)   # back
    for e in (-1, 1): T += bx((-.45, min(e * 1, e * .8), .42), (.4, max(e * 1, e * .8), .64), CLOTH, tinted=True, bevel=.05, seg=2, smooth=50)
    for y in (-.4, .4): T += bx((-.22, y - .39, .42), (.38, y + .39, .55), CLOTH, tinted=True, bevel=.05, seg=2, smooth=50)   # cushions
    return T + legs(-.4, .35, -.94, .94, .12, .06, (.25, .18, .12))

def k_bed():   # single, 2 m along x, head at -x
    T = bx((-1, -.48, .22), (1, .48, .36), color=(.6, .44, .3)) + legs(-.96, .96, -.44, .44, .22, .07)
    T += bx((-1.06, -.5, 0), (-1, .5, .95), color=(.55, .4, .27), bevel=.01)   # headboard
    T += bx((-.98, -.46, .36), (.98, .46, .52), CLOTH, color=(.85, .83, .78), bevel=.05, seg=2, smooth=50)   # mattress
    T += bx((-.1, -.49, .5), (.99, .49, .56), CLOTH, tinted=True, bevel=.03, seg=2, smooth=60)   # blanket, half pulled back
    return T + bx((-.92, -.3, .52), (-.6, .3, .64), CLOTH, color=(.9, .9, .86), bevel=.05, seg=2, smooth=70)   # pillow

def k_counter():   # 1.8 m of kitchen cabinets with a worktop and a sink
    T = bx((-.3, -.9, .08), (.28, .9, .86), color=(.82, .8, .7), tinted=True)
    T += bx((-.27, -.9, 0), (.24, .9, .08), color=(.2, .18, .16), bevel=0)   # plinth
    T += bx((-.32, -.92, .86), (.32, .92, .9), STEEL, color=(.62, .6, .55), bevel=.005)   # worktop
    for y in (-.6, 0, .6):   # doors and handles
        T += bx((.28, y - .28, .14), (.3, y + .28, .8), color=(.82, .8, .7), tinted=True, bevel=.004)
        T += bx((.3, y + .18, .62), (.32, y + .22, .74), STEEL, color=(.7, .7, .7), bevel=0)
    T += bx((-.18, .2, .88), (.22, .7, .905), STEEL, color=(.35, .36, .37), bevel=0)   # sink
    return T + bx((-.3, .4, .9), (-.24, .46, 1.15), STEEL, color=(.7, .7, .7), bevel=.01)   # tap

def k_fridge():
    T = bx((-.33, -.33, 0), (.33, .33, 1.65), STEEL, tinted=True, bevel=.05, seg=2, smooth=40)
    T += bx((.33, -.31, 1.15), (.35, .31, 1.15 + .012), STEEL, color=(.3, .3, .3), bevel=0)   # door gap
    return T + bx((.33, .24, .75), (.37, .27, 1.35), STEEL, color=(.6, .6, .6), bevel=.01)

def k_stove():
    T = bx((-.3, -.3, 0), (.3, .3, .9), STEEL, tinted=True, bevel=.01)
    T += bx((.3, -.26, .12), (.31, .26, .6), STEEL, color=(.1, .1, .1), bevel=0)   # oven window
    T += bx((-.3, -.3, .9), (-.24, .3, 1.08), STEEL, tinted=True, bevel=.01)   # back panel
    for x in (-.12, .14):
        for y in (-.14, .14):
            ob = lathe('ring', [(0, .9), (.09, .9), (.09, .915), (0, .915)], 10); ob.location = (x, y, 0)
            T += part(ob, uv_flat('kitm', 'steel'), 'kitm', color=(.12, .12, .12), smooth=40)
    return T

def k_bookcase():   # 0.9 wide, 1.8 high, books of mixed colours
    import random as _r; r = _r.Random(11)
    c = (.55, .4, .28)
    T = bx((-.17, -.45, 0), (.15, -.43, 1.8), color=c, bevel=0) + bx((-.17, .43, 0), (.15, .45, 1.8), color=c, bevel=0)
    T += bx((-.17, -.45, 0), (-.15, .45, 1.8), color=c, bevel=0)
    for z in (0, .45, .9, 1.35, 1.78): T += bx((-.17, -.43, z), (.15, .43, z + .025), color=c, bevel=0)
    for z in (.025, .475, .925, 1.375):
        y = -.42
        while y < .38:
            w = r.uniform(.025, .06); h = r.uniform(.24, .36)
            if r.random() < .12: y += w * 2; continue   # gaps
            col = r.choice(((.55, .15, .12), (.15, .25, .45), (.2, .35, .2), (.65, .55, .3), (.3, .25, .2), (.7, .68, .6)))
            T += bx((-.14, y, z), (.12, y + w, z + h), CLOTH, color=col, bevel=0); y += w + .003
    return T

def k_wardrobe():
    c = (.5, .36, .24)
    T = bx((-.3, -.5, 0), (.3, .5, 1.95), color=c, bevel=.01) + bx((-.32, -.52, 1.95), (.33, .52, 2.02), color=c, bevel=.01)
    T += bx((.3, -.003, .1), (.305, .003, 1.9), color=(.2, .14, .1), bevel=0)   # door seam
    for y in (-.06, .06): T += bx((.3, y - .01, .9), (.33, y + .01, 1.1), STEEL, color=(.75, .65, .4), bevel=0)
    return T

def k_tv():   # a CRT on a low stand
    T = bx((-.25, -.45, 0), (.25, .45, .5), color=(.4, .3, .22), bevel=.01) + bx((.25, -.4, .06), (.26, .4, .44), color=(.3, .22, .16), bevel=0)
    T += bx((-.28, -.33, .5), (.22, .33, 1.02), STEEL, color=(.22, .2, .19), bevel=.04, seg=2, smooth=40)
    T += bx((.22, -.26, .58), (.24, .2, .96), ('kitm', 'plate'), color=(.15, .17, .16), bevel=.015, seg=2, smooth=60)   # screen
    return T + bx((-.36, -.18, .58), (-.28, .18, .92), STEEL, color=(.22, .2, .19), bevel=.02)

def k_rug():
    ob = cube('rug', (-1.2, -.8, 0), (1.2, .8, .012), bevel=0)
    return part(ob, uv_box({'side': CLOTH, 'top': ('kit', 'burlap')}, Vector((-1.2, -.8, 0)), Vector((1.2, .8, .012))), 'kit', tinted=True, smooth=20)

def k_gondola():   # a 2 m shop shelf unit, two-sided, stocked
    import random as _r; r = _r.Random(23)
    T = bx((-.45, -1, 0), (.45, 1, .12), STEEL, color=(.75, .76, .74), bevel=.005)
    T += bx((-.025, -1, .12), (.025, 1, 1.55), STEEL, color=(.8, .8, .78), bevel=.005)   # pegboard spine
    for z in (.45, .85, 1.25):
        for e in (-1, 1): T += bx((min(0, e * .42), -1, z), (max(0, e * .42), 1, z + .025), STEEL, color=(.78, .78, .76), bevel=0)
    x0, y0, x1, y1 = KIT['labels']; cw = (x1 - x0) / 8
    for z in (.12, .475, .875, 1.275):
        for e in (-1, 1):
            y = -.95
            while y < .9:
                if r.random() < .25: y += r.uniform(.1, .3); continue   # looted gaps
                kind = r.random()
                if kind < .55:   # a row of tins
                    ci, cj = r.randrange(8), r.randrange(4); cell = (x0 + ci * cw + 2, y0 + cj * cw + 2, x0 + (ci + 1) * cw - 2, y0 + (cj + 1) * cw - 2)
                    for k in range(r.randrange(2, 4)):
                        ob = lathe('tin', [(0, 0), (.04, 0), (.04, .11), (0, .11)], 8); ob.location = (e * (.1 + k * .09), y + .04, z)
                        def f(pts, n, cell=cell, cx=e * (.1 + k * .09), cy=y + .04, z=z):
                            if abs(n.z) > .7: c = ((cell[0] + cell[2]) / 2048, (cell[1] + cell[3]) / 2048); return [c, c, c]
                            us = [(math.atan2(p.y - cy, p.x - cx) / TAU) % 1 for p in pts]
                            if max(us) - min(us) > .5: us = [min(u, .999) if u > .5 else 0 for u in us]
                            return [((cell[0] + u * (cell[2] - cell[0])) / 1024, (cell[1] + (1 - (p.z - z) / .11) * (cell[3] - cell[1])) / 1024) for u, p in zip(us, pts)]
                        T += part(ob, f, 'kit', smooth=50)
                    y += .1
                else:   # a cereal-sized box
                    w = r.uniform(.12, .2); h = r.uniform(.18, .3)
                    T += bx((e * .05 if e > 0 else -.3, y, z), (.3 if e > 0 else -.05, y + w, z + h), ('kit', 'cardboard'), color=r.choice(((1, 1, 1), (.9, .6, .5), (.6, .75, .9))), bevel=0)
                    y += w + .02
    return T

def k_cooler():   # a glass-fronted drinks cooler, 1.4 wide
    W = (.85, .86, .86)   # an open cabinet behind the glass: back, sides, floor, roof
    T = bx((-.35, -.7, 0), (-.3, .7, 1.95), STEEL, color=W, bevel=.01) + bx((-.3, -.7, 0), (.35, .7, .05), STEEL, color=W, bevel=0)
    T += bx((-.3, -.7, 1.9), (.35, .7, 1.95), STEEL, color=W, bevel=0)
    for e in (-1, 1): T += bx((-.3, min(e * .7, e * .65), 0), (.35, max(e * .7, e * .65), 1.95), STEEL, color=W, bevel=.01)
    T += bx((-.31, -.65, .05), (-.3, .65, 1.9), STEEL, color=(.25, .27, .28), bevel=0)   # dark liner
    T += bx((-.35, -.7, 1.95), (.37, .7, 2.2), STEEL, color=(.8, .18, .14), bevel=.01)   # header
    for z in (.45, .9, 1.35): T += bx((-.3, -.66, z), (.32, .66, z + .02), STEEL, color=(.6, .6, .6), bevel=0)
    import random as _r; r = _r.Random(31)
    for z in (.06, .47, .92, 1.37):
        for y in [-.6 + k * .1 for k in range(13)]:
            if r.random() < .35: continue
            ob = lathe('btl', [(0, 0), (.035, 0), (.035, .17), (.014, .23), (.012, .27), (0, .27)], 8); ob.location = (.15, y, z)
            T += part(ob, uv_flat('kit', 'labels'), 'kit', color=r.choice(((.25, .15, .1), (.8, .2, .1), (.2, .5, .2), (.9, .7, .2))), smooth=50)
    for y in (-.67, -.22, .22, .67): T += bx((.32, y - .025, .05), (.36, y + .025, 1.9), STEEL, color=(.3, .3, .3), bevel=0)   # door frames, glass smashed out
    for z in (.05, 1.85): T += bx((.32, -.7, z), (.36, .7, z + .05), STEEL, color=(.3, .3, .3), bevel=0)
    return T

def k_rack():   # a wire magazine rack
    T = bx((-.2, -.35, 0), (.2, .35, .04), STEEL, color=(.3, .3, .3), bevel=0)
    for k, z in enumerate((.3, .65, 1.0)):
        T += bx((-.2 + k * .07, -.35, z), (-.12 + k * .07, .35, z + .02), STEEL, color=(.3, .3, .3), bevel=0)
        T += bx((-.17 + k * .07, -.33, z + .02), (-.14 + k * .07, .33, z + .3), ('kit', 'poster'), front=('kit', 'poster'), color=(1, 1, 1), bevel=0)
    return T + bx((-.21, -.36, 0), (-.18, -.33, 1.3), STEEL, color=(.3, .3, .3), bevel=0) + bx((-.21, .33, 0), (-.18, .36, 1.3), STEEL, color=(.3, .3, .3), bevel=0)

def build():
    """Every kit, keyed by name. Takes a few seconds."""
    K = {}
    K['crate'] = k_crate('crate'); K['crate2'] = k_crate('slat'); K['carton'] = k_cardboard()
    K['drum'] = k_drum(); K['tyre'] = k_tyre(); K['tyrelo'] = k_tyre_lo(); K['car'] = k_car(); K['carwreck'] = k_car(True)
    K['dumpster'] = k_dumpster(); K['cone'] = k_cone(); K['hydrant'] = k_hydrant(); K['sandbag'] = k_sandbag()
    K['bale'] = k_bale_round(); K['balesq'] = k_bale_square(); K['bag0'] = k_bag(0); K['bag1'] = k_bag(5)
    K['ac'] = k_ac(); K['propane'] = k_propane(); K['transformer'] = k_transformer(); K['wire'] = k_wire()
    for s in SIGNS: K['sign_' + s] = k_sign(s)
    for i in range(3): K['tarp%d' % i] = k_tarp(i)
    for i in range(2): K['rubble%d' % i] = k_rubble(i)
    K['cans'] = k_cans()
    for n in ('table', 'chair', 'sofa', 'bed', 'counter', 'fridge', 'stove', 'bookcase', 'wardrobe', 'tv', 'rug', 'gondola', 'cooler', 'rack'): K[n] = globals()['k_' + n]()
    clear()
    return K
