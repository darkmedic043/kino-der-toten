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
