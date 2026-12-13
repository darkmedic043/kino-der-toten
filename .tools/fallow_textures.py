"""Procedural textures for Fallow Crossing (.tools/build_fallow_map.py): original, generated with numpy (Blender's Python
has it; the host's doesn't), tileable, written as JPEG (PNG for the grass tufts' alpha) with ffmpeg into a cache folder.
Every function returns an HxWx3 (or x4) float array in sRGB 0..1. Normal maps follow glTF (+X right, +Y up in the image)."""
import numpy as np, subprocess, pathlib

def R(s): return np.random.default_rng(s)

def vnoise(n, cx, cy, seed):   # tileable value noise: n px, cx x cy cells across the tile
    g = R(seed).random((cy, cx))
    def axis(c):
        x = np.arange(n) * c / n; i0 = x.astype(int); f = x - i0; f = f * f * (3 - 2 * f); return i0, (i0 + 1) % c, f
    y0, y1, fy = axis(cy); x0, x1, fx = axis(cx)
    a, b, c, d = g[np.ix_(y0, x0)], g[np.ix_(y0, x1)], g[np.ix_(y1, x0)], g[np.ix_(y1, x1)]
    fx, fy = fx[None, :], fy[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def fbm(n, base, octaves, seed, gain=.5, sx=1, sy=1):
    s = np.zeros((n, n)); amp = 1; tot = 0
    for o in range(octaves):
        c = base * 2 ** o
        if c * max(sx, sy) > n // 2: break
        s += amp * vnoise(n, int(c * sx), int(c * sy), seed * 31 + o); tot += amp; amp *= gain
    return s / tot

def blur(a, r, axis=None):   # box blur with wrap, r px (axis 0 = vertical only, 1 = horizontal only)
    out = a.copy()
    for ax in ((0, 1) if axis is None else (axis,)):
        acc = out.copy()
        for k in range(1, r + 1): acc += np.roll(out, k, ax) + np.roll(out, -k, ax)
        out = acc / (2 * r + 1)
    return out

def norm01(a): return (a - a.min()) / (a.max() - a.min() + 1e-9)
def col(c): return np.array(c, float)[None, None, :]
def mix(a, b, t): t = np.clip(t, 0, 1)[..., None] if np.ndim(t) == 2 else t; return a * (1 - t) + b * t
def ss(e0, e1, x): t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .5 * strength
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * .5 * strength   # image up = previous row
    nx, ny, nz = -dx, -dy, np.ones_like(h); l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / l, ny / l, nz / l], -1) * .5 + .5

def cracks(n, count, seed, length=(40, 160)):
    """A mask of thin random-walk cracks."""
    m = np.zeros((n, n)); r = R(seed)
    for _ in range(count):
        x, y = r.random() * n, r.random() * n; a = r.random() * 6.283
        for _ in range(int(r.integers(*length))):
            a += r.normal(0, .35); x += np.cos(a); y += np.sin(a)
            m[int(y) % n, int(x) % n] = 1
            if r.random() < .02:   # a branch
                bx, by, ba = x, y, a + r.choice([-1, 1]) * 1.1
                for _ in range(int(r.integers(10, 40))):
                    ba += r.normal(0, .3); bx += np.cos(ba); by += np.sin(ba); m[int(by) % n, int(bx) % n] = .7
    return m

def speck(n, density, seed): return (R(seed).random((n, n)) < density).astype(float)

# ---- the textures ------------------------------------------------------------------------------------------------
def grass(n=1024):
    big = fbm(n, 3, 5, 1); mid = fbm(n, 12, 4, 2); dry = ss(.35, .7, big)
    base = mix(col((.36, .38, .2)), col((.6, .53, .32)), dry * .8 + mid * .3)
    blades = blur(R(3).random((n, n)), 3, 0); blades = blur(blades, 0, 1)
    base *= (.78 + .4 * norm01(blades))[..., None]
    soil = ss(.62, .75, fbm(n, 8, 4, 4)) * .55
    base = mix(base, col((.38, .31, .22)) * (.85 + .3 * mid)[..., None], soil)
    base *= (.9 + .15 * fbm(n, 64, 2, 5))[..., None]
    return base, normal_map(norm01(blades) * .6 + mid * .5 - soil * .4, 2.4)

def dirt_old(n=512):
    b = fbm(n, 4, 5, 11); f = fbm(n, 32, 3, 12)
    base = mix(col((.36, .29, .21)), col((.5, .42, .31)), b * .9 + f * .2)
    peb = blur(speck(n, .006, 13), 1) * 3; base = mix(base, col((.62, .58, .5)), np.clip(peb, 0, 1) * .6)
    base *= (.82 + .3 * R(14).random((n, n)))[..., None] ** .5
    return base

def asphalt(n=1024):
    grain = blur(R(21).random((n, n)), 1); agg = blur(speck(n, .02, 22), 1) * 2.5
    stain = fbm(n, 3, 5, 23); patch = ss(.62, .66, fbm(n, 2, 3, 24))
    v = .21 + .06 * grain + .1 * np.clip(agg, 0, 1) - .035 * stain
    v = v * (1 - patch * .15)
    cr = blur(cracks(n, 22, 25), 1) * 3; v = v * (1 - np.clip(cr, 0, 1) * .55)
    rgb = np.stack([v * 1.0, v * .99, v * 1.02], -1)
    h = grain * .5 + np.clip(agg, 0, 1) * .6 - np.clip(cr, 0, 1) * 1.5
    return rgb, normal_map(h, 1.6)

def paving(n=512, slabs=4):
    s = n // slabs; y, x = np.mgrid[0:n, 0:n]; iy = y // s; xo = (x + (iy % 2) * (s // 2)) % n   # running bond
    gx, gy = xo % s, y % s; ix = xo // s
    grout = np.minimum(np.minimum(gx, s - 1 - gx), np.minimum(gy, s - 1 - gy)).astype(float)
    tone = R(31).random((slabs, slabs))[iy, ix]
    v = .5 + .08 * tone + .08 * fbm(n, 8, 4, 32) - .05 * fbm(n, 2, 3, 33)
    g = ss(1, 4, grout); v = v * (.68 + .32 * g)
    v *= (.9 + .12 * blur(R(34).random((n, n)), 1))
    cr = blur(cracks(n, 2, 35, (30, 70)), 1) * 1.2; v *= (1 - np.clip(cr, 0, 1) * .25)
    moss = (1 - g) * ss(.4, .7, fbm(n, 6, 3, 36))
    rgb = mix(np.stack([v * 1.0, v * .96, v * .9], -1), col((.3, .33, .17)), moss * .8)
    h = g * 1.0 + .15 * fbm(n, 16, 3, 37) - np.clip(cr, 0, 1)
    return rgb, normal_map(h, 2.2)

def concrete(n=512):
    v = .58 + .1 * fbm(n, 4, 5, 41) - .08 * ss(.55, .8, fbm(n, 3, 4, 42))
    pores = blur(speck(n, .01, 43), 1) * 2; v -= np.clip(pores, 0, 1) * .12
    y = np.arange(n)[:, None]; form = np.zeros((n, 1)); form[(y % (n // 3) < 2)] = 1; v = v - form * .06
    streak = blur(blur(R(44).random((n, n)), 9, 0), 1, 1); v *= (.92 + .16 * norm01(streak) * fbm(n, 2, 2, 45))
    rgb = np.stack([v, v * .985, v * .95], -1)
    h = fbm(n, 24, 3, 46) * .5 - np.clip(pores, 0, 1) - form * .8
    return rgb, normal_map(h, 1.3)

def brick(n=512, rows=32, per=8):
    rh = n // rows; bw = n // per; y, x = np.mgrid[0:n, 0:n]; row = y // rh; off = (row % 2) * (bw // 2)
    bx = (x + off) % n; col_i = bx // bw; ly, lx = y % rh, bx % bw
    mort = np.minimum(np.minimum(lx, bw - 1 - lx), np.minimum(ly, rh - 1 - ly)).astype(float)
    m = ss(.5, 2.2, mort)
    tone = R(51).random((rows, per))[row, col_i]
    b = mix(col((.5, .23, .16)), col((.66, .36, .25)), tone)
    b = b * (.85 + .25 * fbm(n, 32, 3, 52))[..., None]
    burnt = (R(53).random((rows, per)) < .12)[row, col_i]; b[burnt] *= .6
    mortar = col((.62, .58, .52)) * (.8 + .3 * fbm(n, 16, 3, 54))[..., None]
    rgb = mix(mortar, b, m)
    soot = ss(.55, .85, fbm(n, 3, 4, 55)) * .35; rgb *= (1 - soot)[..., None]
    h = m * 1.0 + .2 * fbm(n, 48, 2, 56) * m
    return rgb, normal_map(h, 2.5)

def plaster(n=512):
    v = .86 + .06 * fbm(n, 6, 5, 61)
    drip = blur(blur(R(62).random((n, n)), 14, 0), 2, 1); drip = norm01(drip) * ss(.45, .75, fbm(n, 3, 3, 63))
    v -= drip * .22
    cr = blur(cracks(n, 7, 64, (40, 140)), 1) * 1.6; v -= np.clip(cr, 0, 1) * .25
    flake = ss(.8, .83, fbm(n, 5, 5, 65)); rgb = np.stack([v, v * .985, v * .95], -1)
    rgb = mix(rgb, col((.55, .5, .44)), flake * .7)   # bare render where the paint flaked
    h = fbm(n, 32, 3, 66) * .4 - np.clip(cr, 0, 1) - flake * .6
    return rgb, normal_map(h, 1.2)

def siding(n=512, boards=16):
    bh = n // boards; y = np.arange(n)[:, None] * np.ones((1, n)); ly = (y % bh) / bh
    shade = .72 + .28 * ss(0, .25, ly)   # the board above overlaps: dark line at each board's top
    paint = .86 + .06 * fbm(n, 6, 4, 71)
    grain = blur(R(72).random((n, n)), 6, 1)
    peel = ss(.79, .82, fbm(n, 6, 5, 73) + .1 * norm01(grain))
    wood = col((.62, .57, .5)) * (.8 + .3 * norm01(grain))[..., None]
    rgb = mix(np.stack([paint, paint * .985, paint * .96], -1), wood, peel) * shade[..., None]
    h = ly * 1.0 - peel * .2
    return rgb, normal_map(h, 3.0)

def wood(n=512, planks=8):
    ph = n // planks; y, x = np.mgrid[0:n, 0:n]; p = y // ph; ly = y % ph
    grain = vnoise(n, 4, 96, 81) * .6 + vnoise(n, 8, 192, 82) * .4
    knots = ss(.8, .9, fbm(n, 6, 3, 83))
    tone = R(84).random(planks)[p]
    base = mix(col((.36, .28, .2)), col((.58, .5, .4)), tone * .5 + grain * .5)
    base = mix(base, col((.25, .18, .12)), knots * .7)
    grey = ss(.4, .8, fbm(n, 3, 3, 85)); base = mix(base, col((.55, .53, .5)), grey * .5)   # weathered silver-grey
    gap = 1 - ss(0, 2.5, np.minimum(ly, ph - 1 - ly).astype(float)) ; base *= (1 - gap * .7)[..., None]
    h = grain * .4 - gap
    return base, normal_map(h, 2.0)

def tin(n=512, ridges=16):
    x = np.arange(n)[None, :] * np.ones((n, 1)); wave = np.sin(x / n * ridges * 2 * np.pi)
    v = .66 + .06 * wave + .06 * fbm(n, 6, 4, 91)
    streak = norm01(blur(blur(R(92).random((n, n)), 20, 0), 1, 1)); rust = ss(.68, .9, streak * .6 + fbm(n, 4, 4, 93) * .6)
    rgb = mix(np.stack([v, v * 1.01, v * 1.02], -1), col((.47, .26, .13)) * (.7 + .5 * fbm(n, 24, 3, 94))[..., None], rust)
    rgb *= (.85 + .2 * fbm(n, 2, 2, 95))[..., None]
    h = wave * 1.0 + rust * .15
    return rgb, normal_map(h, 1.4)

def rust(n=512):
    b = fbm(n, 6, 5, 101); f = fbm(n, 40, 3, 102)
    rgb = mix(col((.3, .16, .09)), col((.6, .33, .15)), b * .8 + f * .3)
    paint = ss(.72, .76, fbm(n, 3, 5, 103)); rgb = mix(rgb, col((.45, .44, .4)) * (.85 + .2 * f)[..., None], paint * .6)
    pits = blur(speck(n, .01, 104), 1) * 2; rgb *= (1 - np.clip(pits, 0, 1) * .4)[..., None]
    h = b * .5 + f * .35 - np.clip(pits, 0, 1) * .6 + paint * .15   # flaking scale, pits, paint islands standing proud
    return rgb, normal_map(h, 1.8)

def paint(n=512):
    v = .84 + .05 * fbm(n, 4, 5, 111)
    rgb = np.stack([v, v, v], -1)
    chips = ss(.71, .74, fbm(n, 8, 5, 112)); rgb = mix(rgb, col((.42, .25, .14)) * (.8 + .4 * fbm(n, 40, 2, 113))[..., None], chips)
    scr = np.zeros((n, n)); r = R(114)
    for _ in range(70):   # fine scratches
        x, y, a = r.random() * n, r.random() * n, r.random() * 6.283; L = int(r.integers(10, 60))
        for k in range(L): scr[int(y + np.sin(a) * k) % n, int(x + np.cos(a) * k) % n] = 1
    rgb = mix(rgb, col((.62, .6, .56)), scr * .5)
    rgb *= (.85 + .15 * fbm(n, 2, 3, 115))[..., None]
    return rgb

def shingle(n=512, rows=16, per=8):
    rh = n // rows; tw = n // per; y, x = np.mgrid[0:n, 0:n]; row = y // rh; off = (row % 2) * (tw // 2)
    bx = (x + off) % n; ti = bx // tw; ly = (y % rh) / rh; lx = bx % tw
    tone = R(121).random((rows, per))[row, ti]
    v = .2 + .07 * tone + .05 * blur(R(122).random((n, n)), 1)
    slot = (lx < 2) | (lx > tw - 3); v = np.where(slot, v * .5, v)
    v = v * (.6 + .4 * ss(0, .3, ly))   # shadow under the row above
    rgb = np.stack([v * 1.05, v, v * .95], -1)
    moss = ss(.55, .8, fbm(n, 4, 4, 123)) * (1 - ly) ; rgb = mix(rgb, col((.3, .33, .16)), moss * .7)
    missing = (R(124).random((rows, per)) < .05)[row, ti]; rgb[missing] = rgb[missing] * .45 + col((.2, .15, .1))[0, 0] * .3
    h = ly + np.where(slot, -.4, 0) - missing * .6
    return rgb, normal_map(h, 2.6)

def hazard(n=256, period=64):
    y, x = np.mgrid[0:n, 0:n]; s = ((x + y) % period) < period // 2
    rgb = np.where(s[..., None], col((.86, .64, .1)), col((.07, .07, .07)))
    wear = ss(.6, .75, fbm(n, 4, 4, 131)); rgb = mix(rgb, col((.45, .43, .4)), wear * .7)
    rgb *= (.8 + .25 * fbm(n, 16, 3, 132))[..., None]
    return rgb

def foliage(n=256):
    a = fbm(n, 8, 4, 141); b = blur(speck(n, .05, 142), 2) * 4
    v = norm01(a * .6 + np.clip(b, 0, 1) * .5)
    rgb = mix(col((.2, .26, .1)), col((.55, .58, .3)), v)
    rgb = mix(rgb, col((.62, .5, .22)), ss(.6, .8, fbm(n, 3, 3, 143)) * .5)   # late-summer yellowing
    return rgb

def tuft(n=256):
    img = np.zeros((n, n, 4)); r = R(151)
    for _ in range(70):
        x = n * (.1 + .8 * r.random()); h = n * (.45 + .5 * r.random()); lean = r.normal(0, .35); w0 = 2.5 + 2 * r.random()
        c = np.array([.42 + .2 * r.random(), .44 + .12 * r.random(), .2 + .06 * r.random()])
        if r.random() < .35: c = np.array([.62, .55, .3]) * (.85 + .3 * r.random())   # straw-dry blades
        for k in range(int(h)):
            t = k / h; xx = x + lean * k + lean * 30 * t * t; yy = n - 1 - k; w = max(.6, w0 * (1 - t))
            for dx in range(-3, 4):
                px = int(xx + dx)
                if 0 <= px < n and abs(dx) <= w:
                    img[yy, px, :3] = c * (.55 + .45 * t); img[yy, px, 3] = 1
    return img

def chain(n=256, per=8, wire=3.2):   # chain-link mesh (RGBA): galvanised wire diamonds, 8 across the tile, the rest see-through
    y, x = np.mgrid[0:n, 0:n].astype(float); p = n / per
    a = np.abs(((x + y) % p) - p / 2); b = np.abs(((x - y) % p) - p / 2)   # distance to the two diagonal wire sets
    d = np.minimum(p / 2 - a, p / 2 - b)
    alpha = ss(wire + 1, wire - .5, d)
    shade = .72 + .28 * ss(wire, 0, d) + .1 * (fbm(n, 4, 3, 171) - .5)
    img = np.zeros((n, n, 4)); img[..., :3] = shade[..., None] * col((.78, .8, .8)); img[..., 3] = alpha
    return img

def flat(n=8): return np.ones((n, n, 3))

def save(arr, path, png=False):
    path = pathlib.Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    a = (np.clip(arr, 0, 1) * 255 + .5).astype(np.uint8); h, w, c = a.shape
    raw = path.with_suffix('.raw'); raw.write_bytes(a.tobytes())
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba' if c == 4 else 'rgb24', '-s', f'{w}x{h}', '-i', str(raw), '-frames:v', '1']
    cmd += ['-update', '1'] + ([] if png else ['-q:v', '3', '-pix_fmt', 'yuvj444p']) + [str(path)]
    subprocess.run(cmd, check=True); raw.unlink()
    return path

from fallow_kit_tex import kit, kitm, dirt, gravel, tiles, KIT, KITM   # the prop atlases and richer ground (needs the helpers above)

# ---- generated textures (2026-12-12): gpt-image-2 images in .tools/fallow_gen/<name>.jpg replace the procedural colour map ----
# The procedural version still runs: the image is matched to its mean colour (so the build's vertex tints keep their look),
# seams are checked and blended if visible, and the normal map comes from the image's own detail (luminance high-pass).
GENDIR = pathlib.Path(__file__).resolve().parent / 'fallow_gen'
GEN_NS = {'brick': 3.2, 'plaster': 1.4, 'siding': 3.0, 'wood': 2.6, 'tin': 3.0, 'rust': 1.8, 'shingle': 2.6, 'concrete': 1.4, 'paving': 2.4,
          'asphalt': 1.8, 'grass': 1.6, 'dirt': 1.6, 'gravel': 2.6, 'tiles': 1.6, 'paint': 0}
GEN_TILE = {'brick': 1.6, 'siding': 1.9, 'wood': 1.2, 'tin': 1.1, 'shingle': 1.4, 'tiles': 1.8}   # metres per tile for the generated images (their bricks, boards and shingles are drawn at a set count per tile)
def load_image(p, n, m=None):   # n wide, m (default n) high
    m = m or n
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-vf', f'scale={n}:{m}:flags=lanczos', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(m, n, 3).astype(float) / 255
GEN_GAIN = {'asphalt': 1.9, 'dirt': 1.1, 'brick': 1.6, 'wood': 1.3, 'shingle': 2.4, 'rust': 1.5}   # brighter than the procedural texture's mean (the generated asphalt came out at x.28: near black; brick, wood, shingle, rust 2026-12-13: their colour is in the image AND a vertex tint, so they came out at 1/5 to 1/10 of plaster)
SEAM_FIX = {'tin'}   # checked by eye (2x2 tiling): only tin has a real seam; the measure misfires on grids (tiles, paving, boards)
ATLAS = {'winat': (1024, 768), 'doorat': (1024, 384)}   # picture sheets (prep.sh): used as they are, no colour match, seams or normal map
def winat(): a = np.empty((768, 1024, 3)); a[:] = (.12, .14, .16); return a   # procedural stand-ins (--proc-tex, or no images)
def doorat(): a = np.empty((384, 1024, 3)); a[:] = (.8, .8, .78); return a
def seam_fix(a):
    """Blend the wrap seams if the image doesn't tile: a half-rolled copy fills a band at each edge."""
    n = a.shape[0]
    def err(x): inner = np.abs(np.diff(x, axis=0)).mean(); return np.abs(x[0] - x[-1]).mean() / (inner + 1e-6)
    ev, eh = err(a), err(a.transpose(1, 0, 2))
    if max(ev, eh) < 1.6: return a, (ev, eh)
    band = n // 8; t = np.ones(n)
    r = np.arange(band); t[:band] = r / band; t[-band:] = r[::-1] / band; t = t * t * (3 - 2 * t)
    w = (t[:, None] if ev >= 1.6 else np.ones((n, 1))) * (t[None, :] if eh >= 1.6 else np.ones((1, n)))
    rolled = np.roll(np.roll(a, n // 2, 0), n // 2, 1)
    return a * w[..., None] + rolled * (1 - w[..., None]), (ev, eh)
def generated(name, n=1024):
    p = GENDIR / (name + '.jpg')
    if not p.exists(): return None
    if name in ATLAS: print(f'  generated {name}: atlas'); return load_image(p, *ATLAS[name])
    proc = globals()[name](); ref = proc[0] if isinstance(proc, tuple) else proc
    img = load_image(p, n); seams = (0, 0)
    if name in SEAM_FIX: img, seams = seam_fix(img)
    lin_i, lin_r = img ** 2.2, np.clip(ref, 0, 1) ** 2.2
    k = lin_r.reshape(-1, 3).mean(0) / (lin_i.reshape(-1, 3).mean(0) + 1e-6) * GEN_GAIN.get(name, 1)
    rgb = np.clip(lin_i * k[None, None, :], 0, 1) ** (1 / 2.2)
    if not isinstance(proc, tuple): return rgb
    h = gen_height(name, img, n)
    cav = np.clip(blur(blur(h, n // 96), n // 96) - h, 0, None); cav = np.clip(cav / (np.percentile(cav, 99) + 1e-6), 0, 1)
    ao = 1 - CAVITY.get(name, .35) * cav; rgb = np.clip(rgb * (ao / ao.mean())[..., None], 0, 1)   # crevices darker, the mean kept
    print(f'  generated {name}: seams {seams[0]:.2f}/{seams[1]:.2f}, colour x{k.round(2).tolist()}, cavity {CAVITY.get(name, .35)}')
    return rgb, normal_map(h, GEN_NS.get(name, 2) * n / 512)

def gen_height(name, img, n):
    """Height from the image (2026-12-13): a mid band (bricks, boards, slabs) plus a fine band (grain, pores), each scaled to its spread.
    Brick uses chroma, since its mortar is lighter than the bricks; lap siding gets each board's taper (thick at its lower edge)."""
    lum = img @ np.array([.3, .59, .11])
    base = img.max(-1) - img.min(-1) if name == 'brick' else lum
    mid = base - blur(blur(base, n // 48), n // 48); fine = base - blur(base, max(1, n // 256))
    h = mid / (mid.std() + 1e-6) * .06 + fine / (fine.std() + 1e-6) * .018 * GEN_FINE.get(name, 1)
    if name in LAP:   # boards: the dark rows are the lap shadows; height climbs from each one down to the next
        row = lum.mean(1); row = row - blur(row[:, None], n // 24, 0)[:, 0]; seams = [i for i in range(n) if row[i] == min(row[(i + d) % n] for d in range(-n // 40, n // 40 + 1)) and row[i] < -.02]
        if len(seams) > 1:
            t = np.zeros(n)
            for a, b in zip(seams, seams[1:] + [seams[0] + n]): y = np.arange(a, b); t[y % n] = (y - a) / (b - a)   # 0 just under a shadow line, 1 at the next one
            h = h + LAP[name] * t[:, None]
    return h
GEN_FINE = {'concrete': 1.6, 'plaster': 1.6, 'asphalt': 1.8, 'paving': 1.4, 'tin': .5, 'siding': .8}   # grain share by material
LAP = {'siding': .5}   # taper height of a lap board (in h units: the mid band's spread is .06)
CAVITY = {'brick': .55, 'siding': .45, 'paving': .5, 'concrete': .35, 'shingle': .5, 'wood': .45, 'tin': .3, 'tiles': .45, 'plaster': .3,
          'asphalt': .3, 'rust': .4, 'gravel': .5, 'dirt': .3, 'grass': .25}   # how much the crevices darken

# ---- road decals (RGBA sheet, 4 x 4 cells of 256 px, drawn alpha-masked on the asphalt) ------------------------------
ROADFX = ['snake0', 'snake1', 'snakenet0', 'snakenet1', 'crack0', 'crack1', 'gator', 'pothole',
          'oil0', 'oil1', 'manhole', 'grate', 'paint', 'leaves', 'grit', 'stain']   # cell order (row by row from the top)
def _stamp(m, x, y, r, v=1.0):   # a disc of radius r px at (x, y), max-blended
    n = m.shape[0]; x0, x1, y0, y1 = max(0, int(x - r - 1)), min(n, int(x + r + 2)), max(0, int(y - r - 1)), min(n, int(y + r + 2))
    if x0 >= x1 or y0 >= y1: return
    yy, xx = np.mgrid[y0:y1, x0:x1]; d = np.sqrt((xx - x) ** 2 + (yy - y) ** 2)
    m[y0:y1, x0:x1] = np.maximum(m[y0:y1, x0:x1], v * np.clip(r + .5 - d, 0, 1))
def _walk(m, r, x, y, a, steps, w, turn=.18, branch=0, drift=0.0, keep=(8, 248)):
    for i in range(steps):
        a += r.normal(0, turn) + drift * np.sin(a); x += np.cos(a) * 1.5; y += np.sin(a) * 1.5
        if not (keep[0] < x < keep[1] and keep[0] < y < keep[1]): return
        _stamp(m, x, y, w * (.8 + .4 * r.random()))
        if branch and r.random() < branch: _walk(m, r, x, y, a + r.choice([-1, 1]) * r.uniform(.6, 1.3), int(r.integers(20, 70)), w * .75, turn, 0, 0, keep)
def roadfx(n=1024):
    C = 256; img = np.zeros((n, n, 4)); r = R(301)
    def cell(i, rgb, a):
        y0, x0 = (i // 4) * C, (i % 4) * C; img[y0:y0 + C, x0:x0 + C, :3] = rgb; img[y0:y0 + C, x0:x0 + C, 3] = np.clip(a, 0, 1)
    tex = lambda s, base=4: fbm(C, base, 4, s)
    tar = lambda s: mix(col((.035, .033, .032)), col((.09, .085, .08)), tex(s, 8)) * np.ones((C, C, 1))
    for i in (0, 1):   # tar snakes: sealed cracks, a wandering line from one side of the cell to the other (laid end to end along a road)
        m = np.zeros((C, C)); _walk(m, r, 4, C / 2 + r.uniform(-30, 30), 0, 400, 3.6, .2, .006, -.45, keep=(-4, 260)); cell(i, tar(310 + i), m)
    for i in (2, 3):   # tar snake networks: a crossing crack with branches
        m = np.zeros((C, C)); _walk(m, r, 4, r.uniform(60, 200), r.uniform(-.4, .4), 400, 3.2, .16, .03, keep=(-4, 260))
        _walk(m, r, r.uniform(80, 180), 4, 1.57 + r.uniform(-.3, .3), 300, 3.0, .18, .02, keep=(-4, 260)); cell(i, tar(320 + i), m)
    for i in (4, 5):   # open cracks: thin, dark, with a pale chipped edge
        m = np.zeros((C, C)); e = np.zeros((C, C))
        for _ in range(4): _walk(m, r, r.uniform(90, 166), r.uniform(90, 166), r.uniform(0, 6.28), 200, 1.3, .22, .05)
        e = np.clip(blur(m, 2) * 3, 0, 1)
        rgb = mix(col((.32, .31, .3)) * np.ones((C, C, 1)), col((.05, .05, .05)), m); cell(i, rgb, np.maximum(m, e * (tex(330 + i, 16) > .5)))
    # alligator cracking: polygon cells (nearest-seed borders) inside a ragged blob
    yy, xx = np.mgrid[0:C, 0:C].astype(float); seeds = r.random((40, 2)) * C
    d = np.sort(np.stack([np.hypot(xx - sx, yy - sy) for sx, sy in seeds]), 0); edge = (d[1] - d[0]) < 2.2
    blob = np.hypot(xx - C / 2, yy - C / 2) / (C * .45) + (tex(340, 3) - .5) * .7 < 1
    cell(6, mix(col((.3, .29, .28)) * np.ones((C, C, 1)), col((.04, .04, .04)), edge.astype(float)), (edge & blob).astype(float))
    # a pothole: a dark hollow with loose gravel and a pale broken rim
    rad = np.hypot(xx - C / 2, (yy - C / 2) * 1.3) / (C * .4) + (tex(350, 4) - .5) * .5
    g = speck(C, .08, 351); rgb = mix(col((.07, .065, .06)) * np.ones((C, C, 1)), col((.35, .33, .3)), g * .8)
    rgb = mix(rgb, col((.42, .4, .38)), ss(.82, .95, rad) * (tex(352, 12) > .45)); cell(7, rgb, (rad < 1).astype(float))
    for i in (8, 9):   # oil stains: a dark smear with darker drips
        rad = np.hypot(xx - C / 2, (yy - C / 2) * r.uniform(1.1, 1.8)) / (C * .42) + (tex(360 + i, 3) - .5) * .9
        rgb = mix(col((.12, .1, .08)), col((.03, .028, .025)), tex(362 + i, 8) * 1.4 - .2) * np.ones((C, C, 1))
        drops = np.zeros((C, C))
        for _ in range(14): _stamp(drops, r.uniform(40, 216), r.uniform(40, 216), r.uniform(3, 10))
        cell(i, rgb, np.maximum((rad < 1) * (tex(364 + i, 24) > .3), drops))
    # a manhole cover: cast iron disc, a rim, a raised square-and-ring pattern, rust at the edge
    dd = np.hypot(xx - C / 2 + .5, yy - C / 2 + .5) / (C / 2 - 4)
    pat = (((xx // 14 + yy // 14) % 2) == 0) & (dd < .72); ring = ((dd > .74) & (dd < .8)) | (dd > .92)
    rgb = mix(col((.16, .155, .15)), col((.3, .29, .27)), pat | ring) * (.85 + .3 * tex(370, 16))[..., None]
    rgb = mix(rgb, col((.36, .2, .1)), ss(.6, .95, tex(371, 8)) * .7); cell(10, rgb, (dd < 1).astype(float))
    # a storm drain grate: iron bars in a frame, black slots between
    slot = ((xx % 22) > 7) & (yy > 20) & (yy < C - 20) & (xx > 18) & (xx < C - 18)
    rgb = mix(col((.22, .21, .2)), col((.02, .02, .02)), slot.astype(float)) * (.85 + .3 * tex(380, 16))[..., None]
    cell(11, mix(rgb, col((.34, .2, .1)), ss(.55, .9, tex(381, 8)) * .6 * (1 - slot)), np.ones((C, C)))
    # worn road paint (white; tinted yellow by the vertex colour): fills the cell, worn through in patches
    wear = tex(390, 6) * .7 + tex(391, 32) * .3; cell(12, col((.86, .85, .8)) * (.9 + .1 * tex(392, 16))[..., None], (wear > .36).astype(float))
    # dead leaves and litter
    m = np.zeros((C, C)); lc = np.zeros((C, C, 3))
    for _ in range(90):
        x, y, s = r.uniform(10, 246), r.uniform(10, 246), r.uniform(3, 7); a = r.uniform(0, 6.28); c = np.array(r.choice([(.4, .25, .1), (.55, .38, .15), (.3, .2, .1), (.6, .5, .25)]))
        for k in range(-3, 4): _stamp(m, x + np.cos(a) * k * s * .3, y + np.sin(a) * k * s * .3, s * (1 - abs(k) / 4.5))
        lc[(np.hypot(xx - x, yy - y) < s * 1.1)] = c * r.uniform(.8, 1.1)
    cell(13, lc, m * (m > .5))
    # grit: sand and dust drifted against a kerb (dense at the bottom edge of the cell, thinning upwards)
    grad = 1 - yy / C; dens = tex(400, 6) * .6 + speck(C, .3, 401) * .4 - grad * .9
    cell(14, mix(col((.55, .48, .38)), col((.4, .34, .27)), tex(402, 24)) * np.ones((C, C, 1)), (dens > .05).astype(float))
    # a damp stain: darker asphalt with a ragged edge
    rad = np.hypot(xx - C / 2, (yy - C / 2) * 1.4) / (C * .44) + (tex(410, 4) - .5) * .8
    cell(15, mix(col((.1, .1, .1)), col((.16, .16, .15)), tex(411, 8)) * np.ones((C, C, 1)), (rad < 1).astype(float))
    return img

# ---- painted wall signs and posters (fallow_gen sign_*.jpg, post_sheet.jpg: drawn on magenta, keyed out here) --------
SIGNS = ['sign_feed', 'sign_cola', 'sign_hotel', 'sign_tires']   # 768 x 384 cells, two per row (a 1536 x 1152 sheet)
POSTERS = 6   # post_sheet: a 3 x 2 grid of posters -> 192 x 288 cells in a row under the signs
_SIGN = {}
def _key(img):   # alpha from the distance to magenta; magenta spill pulled out of the edges
    d = np.sqrt((img[..., 0] - 1) ** 2 + img[..., 1] ** 2 + (img[..., 2] - 1) ** 2) / 1.73
    a = ss(.22, .4, d); m = np.minimum(img[..., 0], img[..., 2]); sp = np.clip(m - img[..., 1], 0, 1) * (d < .75)
    out = img.copy(); out[..., 0] -= sp * .8; out[..., 2] -= sp * .8
    return np.clip(out, 0, 1), a
def _segs(p, thr, minlen):   # runs where a profile is over thr
    on = p > thr; out = []; i = 0
    while i < len(on):
        if on[i]:
            j = i
            while j < len(on) and on[j]: j += 1
            if j - i >= minlen: out.append((i, j))
            i = j
        else: i += 1
    return out
def sign_layout():
    """{name: (u0, v0, u1, v1, aspect)} for the signs and posters (v from the top); {} when the images are missing."""
    if _SIGN: return _SIGN['lay']
    lay, cells = {}, []
    if not all((GENDIR / (n + '.jpg')).exists() for n in SIGNS + ['post_sheet']): _SIGN['lay'] = {}; return {}
    W, H = 1536, 1152
    for i, n in enumerate(SIGNS):
        rgb, a = _key(load_image(GENDIR / (n + '.jpg'), 1536, 1024))
        ys, xs = np.nonzero(a > .5); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        cells.append((rgb[y0:y1, x0:x1], a[y0:y1, x0:x1], (i % 2) * 768, (i // 2) * 384, 768, 384)); lay[n] = (x1 - x0) / (y1 - y0)
    rgb, a = _key(load_image(GENDIR / 'post_sheet.jpg', 1536, 1024))
    cols = _segs((a > .5).mean(0), .05, 60); rows = _segs((a > .5).mean(1), .05, 60)
    k = 0
    for r0, r1 in rows[:2]:
        for c0, c1 in cols[:3]:
            sub = a[r0:r1, c0:c1] > .5; ys, xs = np.nonzero(sub); y0, y1, x0, x1 = r0 + ys.min(), r0 + ys.max() + 1, c0 + xs.min(), c0 + xs.max() + 1
            cells.append((rgb[y0:y1, x0:x1], a[y0:y1, x0:x1], k * 192, 768, 192, 288)); lay['post%d' % k] = (x1 - x0) / (y1 - y0); k += 1
    img = np.zeros((H, W, 4))
    for (c, al, x, y, w, h), name in zip(cells, SIGNS + ['post%d' % i for i in range(k)]):
        ys = (np.arange(h) * c.shape[0] / h).astype(int); xs = (np.arange(w) * c.shape[1] / w).astype(int)   # nearest resample (the crops are already large)
        img[y:y + h, x:x + w, :3] = c[ys][:, xs] * (al[ys][:, xs, None] > .02); img[y:y + h, x:x + w, 3] = al[ys][:, xs]   # black under clear pixels (smaller PNG)
        lay[name] = (x / W, y / H, (x + w) / W, (y + h) / H, lay[name])
    _SIGN['lay'] = lay; _SIGN['img'] = img
    print(f'  signs: {len(SIGNS)} wall signs, {k} posters')
    return lay
def signat():
    sign_layout(); return _SIGN.get('img', np.zeros((8, 8, 4)))
