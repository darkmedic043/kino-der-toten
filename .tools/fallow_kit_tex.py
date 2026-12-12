"""Fallow Crossing's prop atlases and the richer ground textures (imported by fallow_textures.py; used by
build_fallow_map.py and fallow_props.py). Original and procedural (numpy, letters through ffmpeg's drawtext).

Two 1024 px atlases, each a set of named regions (pixel rects, image row 0 = glTF v 0):
  kit  = rough surfaces (wood, burlap, straw, cardboard, rubber, paper, plastic, concrete, canvas)
  kitm = painted and bare metal (car body, drums, dumpster ribs, steel, wheel rims, grille, AC fan, tread plate,
         warning labels, zinc, road signs)
Light base colours are meant to be tinted by vertex colour (car paint, drum colours, tarps)."""
import numpy as np, subprocess
from fallow_textures import R, vnoise, fbm, blur, norm01, col, mix, ss, normal_map, cracks, speck

N = 1024
KIT = {   # name: (x0, y0, x1, y1) px
    'crate': (0, 0, 256, 256), 'slat': (256, 0, 512, 256), 'burlap': (512, 0, 768, 256), 'straw': (768, 0, 1024, 256),
    'baleend': (0, 256, 256, 512), 'cardboard': (256, 256, 512, 512), 'tread': (512, 256, 768, 512), 'sidewall': (768, 256, 1024, 512),
    'labels': (0, 512, 512, 768), 'bag': (512, 512, 768, 768), 'cone': (768, 512, 1024, 768),
    'poster': (0, 768, 256, 1024), 'poster2': (256, 768, 512, 1024), 'rubble': (512, 768, 768, 1024), 'canvas': (768, 768, 1024, 1024),
}
KITM = {
    'body': (0, 0, 1024, 256), 'drum': (0, 256, 512, 512), 'drumtop': (512, 256, 768, 512), 'ribbed': (768, 256, 1024, 512),
    'steel': (0, 512, 256, 768), 'rim': (256, 512, 512, 768), 'grille': (512, 512, 768, 768), 'acfan': (768, 512, 1024, 768),
    'plate': (0, 768, 256, 1024), 'warn': (256, 768, 512, 1024), 'galv': (512, 768, 768, 1024), 'signs': (768, 768, 1024, 1024),
}
BOLD = '/usr/share/fonts/truetype/noto/NotoSans-CondensedBold.ttf'
BLACK = '/usr/share/fonts/truetype/noto/NotoSans-CondensedBlack.ttf'

def uvgrid(w, h):
    y, x = np.mgrid[0:h, 0:w]; return (x + .5) / w, (y + .5) / h
def nz(w, h, base, octs, seed, gain=.5, sx=1, sy=1):   # fbm cropped to a w x h region (tileable along x when w is the larger side)
    n = max(w, h); return fbm(n, base, octs, seed, gain, sx, sy)[:h, :w]
def vn(w, h, cx, cy, seed): n = max(w, h); return vnoise(n, cx, cy, seed)[:h, :w]
def rnd(w, h, seed): return R(seed).random((h, w))

def text_mask(w, h, s, size, x=None, y=None, font=BOLD, angle=0):
    """A w x h float mask of the letters s (ffmpeg drawtext), centred unless x / y (px) are given."""
    esc = s.replace('\\', '\\\\').replace(':', '\\:').replace("'", "\\'").replace('%', '\\%')
    xs = '(w-tw)/2' if x is None else str(x); ys = '(h-th)/2' if y is None else str(y)
    vf = f"drawtext=fontfile={font}:text='{esc}':fontsize={size}:fontcolor=white:x={xs}:y={ys}"
    if angle: vf += f',rotate={angle}'
    out = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', f'color=black:s={w}x{h}', '-vf', vf, '-frames:v', '1',
                          '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(out, np.uint8).reshape(h, w) / 255.0

def voronoi(w, h, cells, seed, jitter=.9):
    """F1, F2 distances (in cell units) to jittered grid points, tileable."""
    r = R(seed); cy = max(1, round(cells * h / w)); pts = r.random((cy, cells, 2)) * jitter + (1 - jitter) / 2
    u, v = uvgrid(w, h); gx, gy = u * cells, v * cy; ix, iy = np.floor(gx).astype(int), np.floor(gy).astype(int)
    f1 = np.full((h, w), 9.0); f2 = np.full((h, w), 9.0); idx = np.zeros((h, w), int)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            jx, jy = ix + dx, iy + dy; p = pts[jy % cy, jx % cells]
            d = np.hypot(jx + p[..., 0] - gx, jy + p[..., 1] - gy)
            closer = d < f1; f2 = np.where(closer, f1, np.minimum(f2, d)); idx = np.where(closer, (jy % cy) * cells + jx % cells, idx); f1 = np.minimum(f1, d)
    return f1, f2, idx

def grime_down(v, k=1.0):   # darker towards the bottom of a region (v = 1)
    return (1 - .25 * k * ss(.6, 1, v))[..., None]

# ---- kit (rough) ---------------------------------------------------------------------------------------------------
def r_crate(w, h, slats=False, seed=0):
    u, v = uvgrid(w, h); b = .085
    frame = (u < b) | (u > 1 - b) | (v < b) | (v > 1 - b)
    grain_h = vn(w, h, 3, 90, 300 + seed) * .6 + vn(w, h, 6, 40, 301 + seed) * .4
    grain_v = vn(w, h, 90, 3, 302 + seed) * .6 + vn(w, h, 40, 6, 303 + seed) * .4
    if slats:
        k = (u - b) / (1 - 2 * b) * 5; f = k % 1; si = np.clip(np.floor(k), 0, 4).astype(int)
        board = ss(.0, .05, f) * ss(1, .78, f); tone = R(310 + seed).random(5)[si]; grain = grain_v
    else:
        k = (v - b) / (1 - 2 * b) * 5; f = k % 1; si = np.clip(np.floor(k), 0, 4).astype(int)
        board = ss(0, .04, f) * ss(1, .96, f); tone = R(311 + seed).random(5)[si]; grain = grain_h
    brace = (np.abs(u - v) < .07) & ~frame
    base = col((.74, .6, .42)) * (.82 + .25 * tone[..., None]) * (.85 + .3 * grain[..., None])
    inner = col((.12, .1, .08)) * (.6 + .4 * nz(w, h, 8, 3, 312 + seed))[..., None]   # the dark inside between the slats
    rgb = mix(inner, base, board) if slats else base * (.35 + .65 * board[..., None])
    fr = col((.66, .52, .36)) * (.85 + .3 * np.where((u < b) | (u > 1 - b), grain_v, grain_h)[..., None])
    rgb = np.where(frame[..., None], fr, rgb); rgb = np.where(brace[..., None] & (not slats), fr * .95, rgb)
    nails = np.zeros((h, w))
    for cx in (b / 2, 1 - b / 2):
        for cy in (b / 2, 1 - b / 2, .5): nails = np.maximum(nails, ss(.012, .006, np.hypot(u - cx, v - cy)))
    for cy in (b / 2, 1 - b / 2):
        nails = np.maximum(nails, ss(.012, .006, np.hypot(u - .5, v - cy)))
    rgb = mix(rgb, col((.25, .22, .2)), nails * .9)
    sten = text_mask(w, h, 'No. 7' if slats else 'FALLOW CO-OP', int(h * (.13 if slats else .1)), font=BLACK)
    if not slats:
        sten = np.maximum(sten, text_mask(w, h, 'THIS SIDE UP', int(h * .055), y=int(h * .64)))
        y = v - .26; arrow = ((np.abs(u - .5) < .03) & (y > 0) & (y < .1)) | ((y > -.06) & (y < 0) & (np.abs(u - .5) < (y + .06) * 1.1))
        sten = np.maximum(sten, arrow.astype(float))
    wear = ss(.35, .65, nz(w, h, 10, 4, 313 + seed)); rgb = mix(rgb, col((.14, .12, .1)), sten * (.85 * wear) * (board if slats else 1))
    rgb *= (.9 + .12 * nz(w, h, 3, 3, 314 + seed))[..., None] * grime_down(v)
    ht = (board * .6 + grain * .15) * (~frame) + frame * 1.0 + brace * .3 + nails * .3
    return rgb, ht

def r_burlap(w, h):
    u, v = uvgrid(w, h); t = 70
    cx, cy = np.floor(u * t), np.floor(v * t); chk = (cx + cy) % 2
    hx, hy = np.abs(np.sin(np.pi * u * t)), np.abs(np.sin(np.pi * v * t))
    ht = np.where(chk > 0, hx, hy) * .7 + rnd(w, h, 320) * .15
    c = col((.6, .48, .31)) * (.8 + .25 * nz(w, h, 6, 4, 321)[..., None]) * (.75 + .3 * ht[..., None])
    stain = ss(.55, .8, nz(w, h, 4, 4, 322)); c = mix(c, c * col((.62, .55, .48)), stain)
    return c, ht

def r_straw(w, h):
    s1 = vn(w, h, 3, 170, 330); s2 = vn(w, h, 7, 80, 331); s3 = vn(w, h, 2, 260, 332)
    ht = norm01(s1 * .5 + s2 * .3 + s3 * .4)
    c = mix(col((.42, .32, .15)), col((.86, .73, .43)), ss(.2, .85, ht))
    grey = ss(.45, .75, nz(w, h, 3, 4, 333)); c = mix(c, c.mean(-1, keepdims=True) * col((1, .97, .9)), grey * .45)
    return c, ht

def r_baleend(w, h):
    u, v = uvgrid(w, h); x, y = u * 2 - 1, v * 2 - 1; r = np.hypot(x, y); a = np.arctan2(y, x)
    sp = (r * 11 + a / (2 * np.pi)) % 1; band = ss(0, .25, sp) * ss(1, .7, sp)
    streak = vnoise(w, 160, 3, 340)
    ang = ((a / (2 * np.pi)) % 1 * 159).astype(int); streak = streak[ang, np.clip((r * 2).astype(int), 0, 2)]
    ht = band * .6 + streak * .4
    c = mix(col((.4, .3, .14)), col((.84, .7, .4)), ht)
    c = mix(c, col((.3, .24, .12)), ss(.25, 0, r) * .6)
    return c, ht

def r_cardboard(w, h):
    u, v = uvgrid(w, h)
    flute = .5 + .5 * np.sin(u * w * .9)
    c = col((.62, .47, .3)) * (.9 + .05 * flute[..., None]) * (.88 + .18 * nz(w, h, 5, 4, 350)[..., None])
    tape = (np.abs(v - .5) < .07); c = np.where(tape[..., None], col((.78, .64, .42)) * (.95 + .1 * rnd(w, h, 351)[..., None]), c)
    ink = text_mask(w, h, 'FALLOW FARMS', int(h * .09), y=int(h * .17), font=BLACK)
    ink = np.maximum(ink, text_mask(w, h, 'KEEP DRY', int(h * .07), y=int(h * .73)))
    for cx in (.18, .82):   # this-way-up arrows
        y = v - .7; ink = np.maximum(ink, (((np.abs(u - cx) < .018) & (y > 0) & (y < .12)) | ((y > -.05) & (y <= 0) & (np.abs(u - cx) < (y + .05) * 1.2))).astype(float))
    c = mix(c, col((.18, .12, .08)), ink * .85)
    water = ss(.62, .7, nz(w, h, 3, 4, 352)); c = mix(c, c * .72, water * ss(.4, 1, v))
    ht = flute * .2 + tape * .3 + rnd(w, h, 353) * .1
    return c * grime_down(v), ht

def r_tread(w, h):
    u, v = uvgrid(w, h); k = u * 28 + np.abs(v - .5) * 3; lateral = ss(.08, .0, np.abs((k % 1) - .5) - .38)
    circ = np.zeros_like(u)
    for c0 in (.3, .7): circ = np.maximum(circ, ss(.035, .02, np.abs(v - c0 - .02 * np.sin(u * 2 * np.pi * 28))))
    groove = np.maximum(lateral, circ) * (np.abs(v - .5) < .46)
    ht = 1 - groove; edge = ss(.44, .5, np.abs(v - .5))
    c = col((.075, .075, .08)) * (.85 + .3 * nz(w, h, 16, 3, 360)[..., None])
    c = mix(c, col((.03, .03, .03)), groove); c = mix(c, col((.2, .19, .17)), (1 - groove) * ss(.55, .85, nz(w, h, 6, 4, 361)) * .7)
    return c, ht - edge * .5

def r_sidewall(w, h):
    u, v = uvgrid(w, h); x, y = u * 2 - 1, v * 2 - 1; r = np.hypot(x, y); a = np.arctan2(y, x)
    ht = ss(.55, .62, r) * .6 + ss(.98, .9, r) * .2 + .2 * np.sin(np.clip((r - .62) / .36, 0, 1) * np.pi)
    letters = ((np.abs(r - .82) < .045) & (np.abs(((a / (2 * np.pi) * 40) % 1) - .5) < .3) & (np.sin(a * 2) > .3)).astype(float)
    c = col((.08, .08, .085)) * (.9 + .2 * ht[..., None]); c = mix(c, col((.17, .17, .17)), letters * .8)
    c = mix(c, col((.24, .21, .17)), ss(.5, .8, nz(w, h, 5, 4, 365)) * .5)
    return c, ht + letters * .2

def r_labels(w, h):
    c = np.zeros((h, w, 3)); ht = np.zeros((h, w)); r = R(370); cw = 64
    pal = [(.85, .15, .12), (.95, .72, .12), (.15, .45, .75), (.2, .55, .25), (.92, .92, .88), (.55, .2, .5), (.95, .45, .12), (.12, .12, .14)]
    words = ['MELO', 'CORN', 'BEANS', 'OATS', 'SOUP', 'PEAS', 'RICE', 'TOMA', 'COLA', 'FUEL', 'SALT', 'JAM', 'TUNA', 'MILK', 'TEA', 'PEACH']
    for j in range(h // cw):
        for i in range(w // cw):
            y0, x0 = j * cw, i * cw; uu, vv = uvgrid(cw, cw)
            a, b = np.array(pal[r.integers(len(pal))]), np.array(pal[r.integers(len(pal))])
            cell = np.ones((cw, cw, 3)) * a
            band = np.abs(vv - r.uniform(.35, .65)) < r.uniform(.1, .2); cell[band] = b
            oval = ((uu - .5) / .32) ** 2 + ((vv - .45) / .2) ** 2 < 1; cell[oval] = (.95, .94, .9)
            t = text_mask(cw, cw, words[r.integers(len(words))], 13, y=int(cw * .37), font=BLACK)
            cell = mix(cell, col(tuple(b * .5)), t)
            bars = (vv > .8) & (vv < .9) & (np.abs(uu - .5) < .3) & (np.sin(uu * 90) > 0); cell[bars] = (.1, .1, .1)
            cell *= (.85 + .2 * r.random())
            c[y0:y0 + cw, x0:x0 + cw] = cell; ht[y0:y0 + cw, x0:x0 + cw] = oval * .1
    c *= (.85 + .2 * nz(w, h, 6, 3, 371))[..., None]
    return c, ht

def r_bag(w, h):
    a = nz(w, h, 4, 5, 380); b = nz(w, h, 9, 4, 381)
    ridge = 1 - np.abs(a * 2 - 1); ridge2 = 1 - np.abs(b * 2 - 1); ht = ridge ** 3 * .7 + ridge2 ** 4 * .4
    c = col((.045, .05, .055)) + ht[..., None] * col((.13, .13, .14))
    return c, ht

def r_cone(w, h):
    u, v = uvgrid(w, h)
    c = col((.95, .36, .06)) * (.9 + .1 * nz(w, h, 6, 3, 390)[..., None])
    band = ((v > .26) & (v < .4)) | ((v > .52) & (v < .62))
    c = np.where(band[..., None], col((.88, .88, .86)) * (.9 + .1 * rnd(w, h, 391)[..., None]), c)
    scuff = ss(.72, .8, nz(w, h, 12, 4, 392, sx=1, sy=3)); c = mix(c, col((.2, .18, .16)), scuff * .55)
    c = mix(c, col((.35, .3, .24)), ss(.75, 1, v) * .55)
    return c, band * .2 + scuff * .1

def paper(w, h, seed):
    u, v = uvgrid(w, h)
    c = col((.88, .84, .72)) * (.9 + .1 * nz(w, h, 6, 4, seed)[..., None])
    fade = ss(.4, .8, nz(w, h, 3, 4, seed + 1)); c = mix(c, col((.75, .72, .64)), fade * .4)
    border = (u < .04) | (u > .96) | (v < .03) | (v > .97)
    return c, border, u, v

def r_poster(w, h):
    c, border, u, v = paper(w, h, 400)
    melon = np.hypot((u - .5) / .3, (v - .44) / .26)
    c = np.where((melon < 1)[..., None], col((.32, .62, .26)), c); c = np.where((melon < .82)[..., None], col((.92, .4, .35)), c)
    seeds = (melon < .7) & (np.abs(((np.arctan2(v - .44, u - .5) / (2 * np.pi)) * 9) % 1 - .5) < .08) & (np.abs(melon - .45) < .06)
    c = np.where(seeds[..., None], col((.1, .08, .06)), c)
    c = mix(c, col((.55, .1, .08)), text_mask(w, h, 'MELON', int(h * .14), y=int(h * .04), font=BLACK))
    c = mix(c, col((.15, .15, .15)), text_mask(w, h, 'HARVEST FAIR', int(h * .075), y=int(h * .76)))
    c = mix(c, col((.25, .25, .25)), text_mask(w, h, 'FALLOW CROSSING - SAT', int(h * .05), y=int(h * .87)))
    c = np.where(border[..., None], col((.55, .1, .08)), c)
    return c * grime_down(v, .6), np.zeros((h, w))

def r_poster2(w, h):
    c, border, u, v = paper(w, h, 410)
    c = mix(c, col((.1, .1, .1)), text_mask(w, h, 'SHELTER', int(h * .17), y=int(h * .05), font=BLACK))
    c = mix(c, col((.1, .1, .1)), text_mask(w, h, 'AT THE CORE', int(h * .09), y=int(h * .26)))
    y = v - .58; arrow = ((np.abs(y) < .06) & (u > .25) & (u < .6)) | ((u >= .6) & (u < .78) & (np.abs(y) < (.78 - u) * .9))
    c = np.where(arrow[..., None], col((.6, .12, .08)), c)
    c = mix(c, col((.2, .2, .2)), text_mask(w, h, 'BRING SCRAP. HOLD THE NIGHT.', int(h * .045), y=int(h * .8)))
    c = np.where(border[..., None], col((.15, .15, .15)), c)
    return c * grime_down(v, .6), np.zeros((h, w))

def r_rubble(w, h):
    f1, f2, idx = voronoi(w, h, 9, 420); edge = ss(.0, .08, f2 - f1)
    tone = R(421).random(200)[idx % 200]; brick = R(422).random(200)[idx % 200] < .25
    c = mix(col((.5, .49, .46)), col((.66, .64, .6)), tone) * (.85 + .3 * nz(w, h, 16, 3, 423)[..., None])
    c = np.where(brick[..., None], col((.55, .3, .22)) * (.85 + .3 * tone[..., None]), c)
    c = c * (.45 + .55 * edge[..., None]); dust = ss(.5, .8, nz(w, h, 4, 4, 424)); c = mix(c, col((.6, .56, .5)), dust * .35)
    return c, edge * (.6 + .4 * (1 - f1))

def r_canvas(w, h):
    u, v = uvgrid(w, h); weave = .5 + .25 * np.sin(u * w * 1.6) * np.sin(v * h * 1.6)
    fold = nz(w, h, 3, 4, 430, sx=1, sy=2); crease = 1 - np.abs(fold * 2 - 1)
    c = col((.8, .8, .77)) * (.85 + .15 * weave[..., None]) * (.7 + .4 * crease[..., None])
    stain = ss(.55, .75, nz(w, h, 5, 4, 431)); c = mix(c, c * col((.7, .66, .58)), stain)
    gr = np.zeros((h, w))
    for k in range(1, 6): gr = np.maximum(gr, ss(.025, .012, np.hypot(u - k / 6, v - .04)))
    c = mix(c, col((.55, .55, .52)), gr)
    return c, crease * .8 + weave * .1

# ---- kitm (metal) --------------------------------------------------------------------------------------------------
def scratches(w, h, n, seed, length=(8, 40)):
    m = np.zeros((h, w)); r = R(seed)
    for _ in range(n):
        x, y, a = r.random() * w, r.random() * h, r.random() * 6.283; L = int(r.integers(*length))
        for k in range(L): m[int(y + np.sin(a) * k) % h, int(x + np.cos(a) * k) % w] = 1
    return m

def r_body(w, h):
    """Car body, side on: u = (x + 2.3) / 4.6 along the car (front at u = 1), v = 1 - y / 1.6."""
    u, v = uvgrid(w, h); y = (1 - v) * 1.6; x = u * 4.6 - 2.3
    c = col((.86, .86, .85)) * (.94 + .08 * nz(w, h, 4, 4, 500)[..., None])
    dust = ss(.6, .2, y) * (.6 + .4 * nz(w, h, 8, 4, 501)); c = mix(c, col((.5, .43, .33)), dust * .8)
    for wx in (1.38, -1.4):   # mud thrown up behind the wheels
        splash = ss(.9, .3, np.hypot((x - wx) * .9, (y - .3) * 1.4)) * ss(.4, .7, nz(w, h, 24, 3, 502)); c = mix(c, col((.38, .3, .22)), splash * .7)
    rust = ss(.7, .85, nz(w, h, 10, 5, 503)) * ss(.45, .15, y); c = mix(c, col((.42, .2, .1)) * (.8 + .4 * nz(w, h, 30, 3, 504)[..., None]), rust)
    seam = np.zeros_like(u); side = (y > .36) & (y < .86)
    for sx in (.95, -.2, -1.3): seam = np.maximum(seam, ss(.006, .0, np.abs(x - sx)) * side)
    handle = (np.abs(y - .76) < .018) & ((np.abs(x - .05) < .07) | (np.abs(x + 1.05) < .07))
    c = mix(c, col((.12, .12, .12)), seam * .8); c = np.where(handle[..., None], col((.25, .25, .26)), c)
    streak = ss(.6, .9, blur(rnd(w, h, 505), 12, 0)) * ss(1.0, 1.3, y); c = mix(c, col((.55, .5, .44)), streak * .25)
    sc = scratches(w, h, 60, 506); c = mix(c, col((.62, .62, .6)), sc * .35)
    return c, -seam * .6 + handle * .4 + rust * .2

def r_drum(w, h):
    u, v = uvgrid(w, h)
    c = col((.85, .85, .84)) * (.93 + .08 * nz(w, h, 6, 4, 510)[..., None])
    hoop = np.zeros_like(v)
    for h0 in (.33, .67): hoop = np.maximum(hoop, ss(.025, .0, np.abs(v - h0)))
    drip = ss(.75, .95, blur(rnd(w, h, 511), 18, 0) * 1.2 + nz(w, h, 8, 3, 512) * .5 - (1 - v) * .25) * ss(.55, .7, nz(w, h, 4, 3, 516))
    rust = np.maximum(drip, ss(.74, .84, nz(w, h, 12, 5, 513))) * (1 - .5 * hoop)
    c = mix(c, col((.45, .22, .1)) * (.75 + .5 * nz(w, h, 40, 3, 514)[..., None]), rust)
    lab = (np.abs(u - .25) < .07) & (np.abs(v - .5) < .1)
    c = np.where(lab[..., None], col((.92, .9, .84)), c)
    c = mix(c, col((.1, .1, .1)), text_mask(w, h, 'OIL', int(h * .08), x=int(w * .25 - h * .06), y=int(h * .45), font=BLACK) * lab)
    c = mix(c, c * .55, text_mask(w, h, 'FALLOW', int(h * .13), x=int(w * .62), y=int(h * .43), font=BLACK) * .7)
    dent = ss(.75, .9, nz(w, h, 5, 3, 515))
    return c * grime_down(v, .8), -hoop * .5 + dent * .3 - rust * .1

def r_drumtop(w, h):
    u, v = uvgrid(w, h); x, y = u * 2 - 1, v * 2 - 1; r = np.hypot(x, y)
    ht = ss(.86, .92, r) * .8 - ss(.97, 1, r) * .4
    bungs = np.zeros_like(r)
    for bx, by, br in ((.55, 0, .13), (-.62, .1, .08)): bungs = np.maximum(bungs, ss(br, br - .02, np.hypot(x - bx, y - by)))
    c = col((.85, .85, .84)) * (.9 + .1 * nz(w, h, 6, 4, 520)[..., None])
    pool = ss(.75, .55, r) * ss(.4, .7, nz(w, h, 6, 4, 521)); c = mix(c, col((.4, .2, .1)), pool * .8)
    c = mix(c, col((.55, .55, .55)), bungs)
    return c, ht + bungs * .6

def r_ribbed(w, h):
    u, v = uvgrid(w, h); rib = .5 + .5 * np.cos(u * 2 * np.pi * 8)
    c = col((.84, .84, .82)) * (.85 + .15 * rib[..., None]) * (.9 + .12 * nz(w, h, 5, 4, 530)[..., None])
    rust = ss(.68, .82, nz(w, h, 10, 5, 531) + ss(.7, 1, v) * .3); c = mix(c, col((.42, .2, .1)), rust)
    lab = (np.abs(u - .5) < .3) & (np.abs(v - .3) < .07); c = np.where(lab[..., None], col((.92, .92, .88)), c)
    c = mix(c, col((.1, .1, .1)), text_mask(w, h, 'FALLOW WASTE', int(h * .075), y=int(h * .265), font=BLACK) * lab)
    c = mix(c, col((.6, .6, .58)), scratches(w, h, 40, 532) * .4)
    return c * grime_down(v), rib * .7 + lab * .1

def r_steel(w, h):
    u, v = uvgrid(w, h)
    c = col((.86, .86, .84)) * (.92 + .1 * nz(w, h, 5, 4, 540)[..., None])
    chip = ss(.8, .83, nz(w, h, 10, 5, 541)); c = mix(c, col((.4, .34, .28)), chip * .8)
    c = mix(c, col((.6, .6, .58)), scratches(w, h, 50, 542) * .4)
    return c * grime_down(v), -chip * .2

def r_rim(w, h):
    u, v = uvgrid(w, h); x, y = u * 2 - 1, v * 2 - 1; r = np.hypot(x, y); a = np.arctan2(y, x)
    slot = (r > .42) & (r < .66) & (np.abs(((a / (2 * np.pi) * 5) % 1) - .5) < .22)
    lug = np.zeros_like(r)
    for k in range(5): lug = np.maximum(lug, ss(.055, .035, np.hypot(x - .2 * np.cos(k * 1.2566), y - .2 * np.sin(k * 1.2566))))
    c = col((.62, .62, .62)) * (.85 + .2 * nz(w, h, 4, 3, 550)[..., None])
    c = np.where(slot[..., None], col((.06, .06, .06)), c); c = mix(c, col((.8, .8, .8)), lug)
    c = mix(c, col((.35, .26, .18)), ss(.5, 1, r) * .6)
    c = np.where((r > .95)[..., None], col((.08, .08, .08)), c)
    ht = ss(.68, .72, r) * .5 - slot * .8 + lug * .5 + ss(.3, .26, r) * .4
    return c, ht

def r_grille(w, h):
    """The car's front: a grille in a chrome surround, a number plate, the rest body colour (tinted)."""
    u, v = uvgrid(w, h)
    c = col((.86, .86, .85)) * (.94 + .06 * nz(w, h, 4, 3, 560)[..., None])
    g = (np.abs(u - .5) < .3) & (v > .38) & (v < .66); sur = (np.abs(u - .5) < .32) & (v > .35) & (v < .69) & ~g
    slats = .5 + .5 * np.sin(v * h * .55)
    c = np.where(g[..., None], col((.05, .05, .05)) + slats[..., None] * col((.12, .12, .12)), c); c = np.where(sur[..., None], col((.75, .75, .74)), c)
    plate = (np.abs(u - .5) < .17) & (v > .76) & (v < .9); c = np.where(plate[..., None], col((.93, .9, .78)), c)
    c = mix(c, col((.1, .1, .12)), text_mask(w, h, 'MLN 042', int(h * .1), y=int(h * .765), font=BLACK) * plate)
    c = mix(c, col((.45, .38, .28)), ss(.75, 1, v) * .6)
    return c, g * slats * .4 + sur * .5 + plate * .2

def r_acfan(w, h):
    u, v = uvgrid(w, h); x, y = u * 2 - 1, v * 2 - 1; r = np.hypot(x, y)
    rings = (np.abs(((r * 12) % 1) - .5) > .38) & (r < .85); spokes = (np.abs(x) < .02) | (np.abs(y) < .02)
    c = col((.8, .8, .78)) * (.9 + .1 * nz(w, h, 5, 3, 570)[..., None])
    c = np.where((r < .85)[..., None], col((.08, .08, .08)), c); c = np.where(((rings | spokes) & (r < .85))[..., None], col((.55, .55, .55)), c)
    c = mix(c, col((.45, .35, .25)), ss(.6, .8, nz(w, h, 6, 4, 571)) * .4)
    return c, (rings | spokes) * .5 + (r >= .85) * .3

def r_plate(w, h):
    u, v = uvgrid(w, h); k = 10; a = (u + v) * k % 1; b = (u - v) * k % 1
    d = ((np.abs(a - .5) < .07) & (np.abs(b - .5) < .3)) | ((np.abs(b - .5) < .07) & (np.abs(a - .5) < .3))
    c = col((.55, .56, .57)) * (.85 + .2 * nz(w, h, 6, 4, 580)[..., None]); c = np.where(d[..., None], c * 1.15, c)
    c = mix(c, col((.4, .28, .18)), ss(.7, .85, nz(w, h, 8, 4, 581)) * .6)
    return c, d * .8

def r_warn(w, h):
    c = np.zeros((h, w, 3)); ht = np.zeros((h, w)); q = w // 2; uu, vv = uvgrid(q, q)
    cells = [((.92, .92, .9), (.7, .1, .08), 'PROPANE', 'FLAMMABLE GAS'), ((.95, .78, .1), (.08, .08, .08), 'DANGER', 'HIGH VOLTAGE'),
             ((.8, .12, .08), (.95, .95, .92), 'NO', 'SMOKING'), ((.2, .35, .6), (.95, .95, .92), 'FALLOW', 'POWER CO.')]
    for k, (bg, fg, a, b) in enumerate(cells):
        y0, x0 = (k // 2) * q, (k % 2) * q
        cell = np.ones((q, q, 3)) * np.array(bg)
        border = (uu < .05) | (uu > .95) | (vv < .05) | (vv > .95); cell[border] = fg
        cell = mix(cell, col(fg), text_mask(q, q, a, int(q * .24), y=int(q * .2), font=BLACK))
        cell = mix(cell, col(fg), text_mask(q, q, b, int(q * .12), y=int(q * .6)))
        c[y0:y0 + q, x0:x0 + q] = cell
    c *= (.85 + .2 * nz(w, h, 5, 4, 590))[..., None]
    return c, ht

def r_galv(w, h):
    f1, f2, idx = voronoi(w, h, 14, 600); tone = R(601).random(400)[idx % 400]
    c = col((.62, .64, .65)) * (.85 + .2 * tone[..., None]) * (.9 + .1 * nz(w, h, 4, 3, 602)[..., None])
    c = mix(c, col((.75, .74, .7)), ss(.68, .8, nz(w, h, 6, 4, 603)) * .5)
    return c, tone * .1

def r_signs(w, h):
    c = np.zeros((h, w, 3)); q = w // 2; uu, vv = uvgrid(q, q); x, y = uu * 2 - 1, vv * 2 - 1
    # STOP: an octagon
    oct_ = np.maximum(np.maximum(np.abs(x), np.abs(y)), (np.abs(x) + np.abs(y)) / 1.414)
    cell = np.ones((q, q, 3)) * .7; cell[oct_ < 1] = (.95, .95, .95); cell[oct_ < .9] = (.75, .08, .07)
    cell = mix(cell, col((.97, .97, .97)), text_mask(q, q, 'STOP', int(q * .36), font=BLACK)); c[:q, :q] = cell
    # YIELD: a triangle point down
    tri = (y > -.85) & (np.abs(x) < (1 - (y + .85) / 1.75) * .98)
    tri_in = (y > -.7) & (np.abs(x) < (1 - (y + .7) / 1.55) * .78)
    cell = np.ones((q, q, 3)) * .7; cell[tri] = (.75, .08, .07); cell[tri_in] = (.96, .96, .96)
    cell = mix(cell, col((.75, .08, .07)), text_mask(q, q, 'YIELD', int(q * .17), y=int(q * .2), font=BLACK)); c[:q, q:] = cell
    # SPEED LIMIT 25
    cell = np.ones((q, q, 3)) * (.96, .96, .96); cell[(np.abs(x) > .9) | (np.abs(y) > .92)] = (.1, .1, .1)
    cell = mix(cell, col((.08, .08, .08)), text_mask(q, q, 'SPEED', int(q * .16), y=int(q * .08)))
    cell = mix(cell, col((.08, .08, .08)), text_mask(q, q, 'LIMIT', int(q * .16), y=int(q * .25)))
    cell = mix(cell, col((.08, .08, .08)), text_mask(q, q, '25', int(q * .42), y=int(q * .42), font=BLACK)); c[q:, :q] = cell
    # FALLOW (town name, green)
    cell = np.ones((q, q, 3)) * (.12, .4, .22); cell[(np.abs(x) > .92) | (np.abs(y) > .92)] = (.95, .95, .95)
    cell = mix(cell, col((.97, .97, .97)), text_mask(q, q, 'FALLOW', int(q * .22), y=int(q * .18), font=BLACK))
    cell = mix(cell, col((.97, .97, .97)), text_mask(q, q, 'CROSSING', int(q * .15), y=int(q * .45)))
    cell = mix(cell, col((.97, .97, .97)), text_mask(q, q, 'POP. 312', int(q * .12), y=int(q * .7))); c[q:, q:] = cell
    c *= (.85 + .15 * nz(w, h, 5, 4, 610))[..., None]
    c = mix(c, col((.4, .3, .22)), ss(.75, .88, nz(w, h, 9, 4, 611)) * .5)
    return c, np.zeros((h, w))

def atlas(regions, makers):
    rgb = np.zeros((N, N, 3)); ht = np.zeros((N, N))
    for name, (x0, y0, x1, y1) in regions.items():
        c, hh = makers[name](x1 - x0, y1 - y0); rgb[y0:y1, x0:x1] = c; ht[y0:y1, x0:x1] = hh
    return rgb, normal_map(ht, 3.0)

def kit():
    return atlas(KIT, {'crate': r_crate, 'slat': lambda w, h: r_crate(w, h, True, 5), 'burlap': r_burlap, 'straw': r_straw, 'baleend': r_baleend,
                       'cardboard': r_cardboard, 'tread': r_tread, 'sidewall': r_sidewall, 'labels': r_labels, 'bag': r_bag, 'cone': r_cone,
                       'poster': r_poster, 'poster2': r_poster2, 'rubble': r_rubble, 'canvas': r_canvas})
def kitm():
    return atlas(KITM, {'body': r_body, 'drum': r_drum, 'drumtop': r_drumtop, 'ribbed': r_ribbed, 'steel': r_steel, 'rim': r_rim,
                        'grille': r_grille, 'acfan': r_acfan, 'plate': r_plate, 'warn': r_warn, 'galv': r_galv, 'signs': r_signs})

# ---- ground ----------------------------------------------------------------------------------------------------------
def shade(h, k=2.0):   # baked light from the upper left on a height field (stones read as round)
    return 1 + k * ((np.roll(h, 2, 1) - np.roll(h, -2, 1)) + (np.roll(h, 2, 0) - np.roll(h, -2, 0)))

def pebbles(n, cells, seed, size=.42, keepf=.55):
    """Raised stones: a height field (0..1) and a per-stone tone."""
    f1, f2, idx = voronoi(n, n, cells, seed); r = R(seed + 1)
    keep = r.random(cells * cells + cells * 2) < keepf
    f1 = f1 * (.75 + .5 * fbm(n, cells // 2, 2, seed + 2))   # knobbly outlines, not circles
    hgt = np.clip(1 - f1 / size, 0, 1) ** .5 * keep[idx % len(keep)]
    tone = r.random(cells * cells + cells * 2)[idx % (cells * cells + cells * 2)]
    return hgt, tone

def dirt(n=1024):
    big = fbm(n, 3, 5, 11); f = fbm(n, 24, 4, 12)
    base = mix(col((.33, .29, .23)), col((.47, .41, .33)), big * .8 + f * .3)
    # dried mud: a crackled crust in patches
    f1, f2, _ = voronoi(n, n, 14, 15); crack = ss(.05, .0, f2 - f1); crust = ss(.55, .65, fbm(n, 3, 4, 16))
    base = mix(base, col((.5, .45, .37)) * (.9 + .2 * f[..., None]), crust * .6)
    base = mix(base, col((.2, .17, .13)), crack * crust * .85)
    # gravel, two sizes
    pa, ta = pebbles(n, 64, 17, .55, .25); pb, tb = pebbles(n, 150, 18, .5, .2)
    stones = np.maximum(pa * ss(.4, .6, fbm(n, 4, 3, 19)), pb * .8)
    st = mix(col((.36, .34, .3)), col((.55, .52, .46)), np.maximum(ta, tb))
    base = mix(base, st, ss(.05, .3, stones)) * np.clip(shade(stones, .7), .7, 1.25)[..., None]
    # dry grass bits and twigs
    bits = cracks(n, 220, 20, length=(6, 18)); base = mix(base, col((.6, .52, .32)), blur(bits, 0) * .7)
    base *= (.86 + .2 * R(14).random((n, n)))[..., None] ** .5
    h = stones * .8 + crust * .15 - crack * crust * .5 + f * .2 + bits * .1
    return base, normal_map(h, 3.2)

def gravel(n=1024):
    pa, ta = pebbles(n, 64, 31, .62, .85); pb, tb = pebbles(n, 140, 32, .55, .6)
    stones = np.maximum(pa, pb * .8); tone = np.where(pa >= pb * .8, ta, tb)
    base = mix(col((.38, .36, .33)), col((.58, .56, .52)), tone) * (.55 + .45 * ss(0, .5, stones)[..., None])
    base *= np.clip(shade(stones, .8), .7, 1.25)[..., None]
    base = mix(base, col((.3, .26, .2)), ss(.6, .8, fbm(n, 3, 4, 33)) * .5)   # soil showing through
    oil = ss(.7, .78, fbm(n, 2, 4, 34)); base = mix(base, col((.12, .11, .1)), oil * .5)
    return base, normal_map(stones, 3.5)

def tiles(n=512, per=8):
    """Worn vinyl floor tiles, cream and grey, for the market and the store."""
    y, x = np.mgrid[0:n, 0:n]; t = n // per; ix, iy = x // t, y // t; chk = (ix + iy) % 2
    lx, ly = x % t, y % t; grout = (lx < 2) | (ly < 2)
    base = np.where(chk[..., None] > 0, col((.82, .8, .72)), col((.6, .64, .58)))
    tone = R(41).random((per, per))[iy % per, ix % per]; base = base * (.9 + .12 * tone[..., None])
    scuff = ss(.55, .8, fbm(n, 6, 4, 42)); base = mix(base, col((.35, .32, .28)), scuff * .3)
    base = np.where(grout[..., None], base * .6, base)
    lift = (R(43).random((per, per)) < .06)[iy % per, ix % per]; base = np.where(lift[..., None], col((.42, .4, .36)) * (.8 + .3 * fbm(n, 30, 2, 44)[..., None]), base)
    return base, normal_map(scuff * .1 - grout.astype(float) * .6 - lift.astype(float) * .4, 2)
