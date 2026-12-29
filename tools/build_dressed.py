"""Dressed (finished-look) version of the valley. Same layout and same collision as the greybox.

    blender -b -P tools/build_dressed.py      (or: python tools/build_dressed.py with pip bpy)

Writes exports/dressed/<Zone>.glb, blender/WorldDressed.blend, web/data/{layout,scatter}.json.
Everything is procedural and original. Shading = per-face vertex colour x baked ambient occlusion,
so no texture files are needed. Materials the web app animates: GB_Foliage, GB_Cloth, GB_Water, GB_Glass.
UV of foliage/cloth = (phase, sway weight).
"""
import json
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_greybox as gb  # noqa: E402

DIM, D, U = gb.DIM, gb.D, gb.U
R_ = random.Random(11)
pi = math.pi

# palette (sRGB hex)
C = dict(stone="#a39a8c", stone2="#8f8779", stone_d="#6f695f", plaster=["#efe2c8", "#e6cfa8", "#e9d9c9", "#d9c3a3", "#f0e6d6"],
         timber="#5a3d28", timber_l="#7a5638", wood="#94704a", tile=["#b2573a", "#a34d38", "#8f4a3c", "#bd6a45"],
         slate="#3f6f73", cobble="#9c9284", dirt="#b39a74", grass="#7da04a", grass2="#93ad52", grass_d="#5c8a41",
         rock="#8d8a82", pine="#3f7552", pine2="#508a58", leaf=["#6d9a3f", "#86a843", "#c79a3a", "#587f3c"],
         cloth=["#c8374a", "#e39b2d", "#2f7f8c", "#5b4a8a", "#e8dcc3", "#d2684a"], water="#3f8f9a", iron="#3b3b40",
         glass="#ffd990", bank="#6d6a55")


def lin(h, k=1.0):
    h = h.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        c = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        out.append(min(1, c * k))
    return tuple(out)


def vary(h, amt=0.10):
    return lin(h, 1 + R_.uniform(-amt, amt))


class Geo:
    """Face soup per (zone, material); every face keeps its own colour."""

    def __init__(self):
        self.d = {}
        self.m = [Matrix.Identity(4)]

    def bucket(self, zone, m):
        return self.d.setdefault((zone, m), dict(v=[], f=[], c=[], uv=[]))

    def face(self, zone, m, pts, col, uv=None):
        b = self.bucket(zone, m)
        M = self.m[-1]
        i = len(b["v"])
        b["v"] += [M @ Vector(p) for p in pts]
        b["f"].append(tuple(range(i, i + len(pts))))
        b["c"].append(col)
        b["uv"].append(uv or [(0, 0)] * len(pts))

    def solid(self, zone, m, bottom, top, col, skip_bottom=True, skip_top=False, uv=None):
        n = len(bottom)
        if not skip_top:
            self.face(zone, m, top, col, uv and [uv[1]] * n)
        if not skip_bottom:
            self.face(zone, m, bottom[::-1], col, uv and [uv[0]] * n)
        for i in range(n):
            j = (i + 1) % n
            self.face(zone, m, [bottom[i], bottom[j], top[j], top[i]], col, uv and [uv[0], uv[0], uv[1], uv[1]])

    def box(self, zone, mn, mx, col, m="Solid", inset=0.0, **k):
        (x0, y0, z0), (x1, y1, z1) = mn, mx
        s = inset
        self.solid(zone, m, [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)],
                   [(x0 + s, y0 + s, z1), (x1 - s, y0 + s, z1), (x1 - s, y1 - s, z1), (x0 + s, y1 - s, z1)], col, **k)

    def full(self, zone, mn, mx, col, **k):
        self.box(zone, mn, mx, col, skip_bottom=False, **k)

    def beam(self, zone, a, b, w, col, m="Solid"):
        a, b = Vector(a), Vector(b)
        d = (b - a)
        L = d.length
        q = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        self.push(Matrix.Translation(a) @ q)
        self.full(zone, (-w / 2, -w / 2, 0), (w / 2, w / 2, L), col, m=m)
        self.pop()

    def cyl(self, zone, c, r0, r1, z0, z1, n, col, m="Solid", **k):
        ring = lambda r, z: [(c[0] + r * math.cos(2 * pi * i / n), c[1] + r * math.sin(2 * pi * i / n), z) for i in range(n)]
        self.solid(zone, m, ring(r0, z0), ring(r1, z1), col, **k)

    def push(self, M):
        self.m.append(self.m[-1] @ M)

    def pop(self):
        self.m.pop()


G = Geo()


def T(x, y, z=0, rz=0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, "Z")


ICO = None


def blob(zone, m, c, r, col, squash=0.85, jitter=0.18, uvw=(0, 1), colf=None):
    """Lumpy icosphere (80 faces)."""
    global ICO
    if ICO is None:
        import bmesh
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
        ICO = ([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])
        bm.free()
    off = Vector((R_.uniform(0, 99),) * 3)
    vs = [Vector((p.x, p.y, p.z * squash)) * r * (1 + jitter * noise.noise(p * 1.7 + off) * 1.6) + Vector(c) for p in ICO[0]]
    for f in ICO[1]:
        k = (vs[f[0]].z - c[2]) / r
        cc = tuple(min(1, x * (1 + 0.28 * k) * R_.uniform(0.94, 1.06)) for x in col)
        G.face(zone, m, [vs[i] for i in f], cc, [uvw] * 3)


# ------------------------------------------------------------------ building blocks

def stone_wall(zone, L, H, t, bh=0.42, bl=0.85, col="stone", coping=True, both=True):
    """Coursed stone wall in local space: x 0..L, y 0..t, z 0..H (blocks stay within 2.5 cm of it)."""
    G.box(zone, (0.02, 0.02, 0), (L - 0.02, t - 0.02, H - 0.01), lin(C["stone_d"], 0.8))
    rows = max(1, round(H / bh))
    h = H / rows
    for r in range(rows):
        x = -R_.uniform(0, bl) * (r % 2)
        while x < L - 0.02:
            w = bl * R_.uniform(0.7, 1.3)
            a, b = max(0, x), min(L, x + w)
            x += w
            if b - a < 0.12:
                continue
            p = R_.uniform(0.0, 0.025)
            c = vary(C[col] if R_.random() < 0.7 else C["stone2"], 0.13)
            z0, z1 = r * h + 0.015, (r + 1) * h - 0.015
            for y, s in ((0, -1),) + (((t, 1),) if both else ()):
                q = [(a + 0.015, y + s * p, z0), (b - 0.015, y + s * p, z0), (b - 0.015, y + s * p, z1), (a + 0.015, y + s * p, z1)]
                G.face(zone, "Solid", q if s < 0 else q[::-1], c)
                e = 0.02
                back = [(px, y - s * e, pz) for px, _, pz in q]
                G.face(zone, "Solid", [q[3], q[2], back[2], back[3]] if s < 0 else [back[3], back[2], q[2], q[3]], c)
    if coping:
        x = 0
        while x < L:
            w = min(L - x, R_.uniform(0.8, 1.3))
            G.full(zone, (x + 0.01, -0.05, H), (x + w - 0.01, t + 0.05, H + 0.1), vary(C["stone"], 0.1))
            x += w


def wall_between(zone, a, b, H, t, **k):
    a, b = Vector(a), Vector(b)
    d = b - a
    G.push(T(a.x, a.y, a.z if len(a) > 2 else 0, math.atan2(d.y, d.x)))
    stone_wall(zone, d.to_2d().length, H, t, **k)
    G.pop()


def window(zone, u, z, w=0.8, h=1.05, shutters=True, box=True):
    """On a facade in local space: plane y=0, outside = -y."""
    G.box(zone, (u - w / 2, -0.02, z), (u + w / 2, 0.0, z + h), lin("#2c3a44"), skip_bottom=False)
    for i in range(2):
        for j in range(2):
            a, b = u - w / 2 + 0.05 + i * w / 2, z + 0.05 + j * h / 2
            G.face(zone, "Glass", [(a, -0.024, b), (a + w / 2 - 0.09, -0.024, b), (a + w / 2 - 0.09, -0.024, b + h / 2 - 0.09), (a, -0.024, b + h / 2 - 0.09)], lin(C["glass"]))
    tb = lin(C["timber"])
    for x in (u - w / 2 - 0.05, u + w / 2 - 0.03):
        G.full(zone, (x, -0.07, z - 0.05), (x + 0.08, 0, z + h + 0.05), tb)
    for zz in (z - 0.08, z + h):
        G.full(zone, (u - w / 2 - 0.1, -0.09, zz), (u + w / 2 + 0.1, 0, zz + 0.08), tb)
    if shutters:
        c = lin(R_.choice([C["cloth"][2], C["slate"], "#7c8f55", "#9c4a3a"]))
        for s in (-1, 1):
            x0 = u + s * (w / 2 + 0.28)
            G.full(zone, (x0 - 0.2, -0.05, z), (x0 + 0.2, -0.005, z + h), c)
            for zz in (0.2, 0.75):
                G.full(zone, (x0 - 0.2, -0.065, z + h * zz), (x0 + 0.2, -0.05, z + h * zz + 0.07), lin(C["timber"]))
    if box:
        G.full(zone, (u - w / 2, -0.26, z - 0.26), (u + w / 2, -0.03, z - 0.08), vary(C["wood"]))
        for i in range(5):
            x = u - w / 2 + 0.08 + i * (w - 0.16) / 4
            blob_small(zone, (x, -0.15, z - 0.02), 0.11, lin(R_.choice(["#d8445a", "#f0b83a", "#e9e4f0", "#b04a9a"])))
            blob_small(zone, (x + 0.05, -0.13, z - 0.09), 0.1, lin(C["grass_d"]))


def blob_small(zone, c, r, col, m="Solid"):
    n = 5
    G.cyl(zone, c, r, r * 0.55, c[2] - r * 0.5, c[2] + r * 0.6, n, col, m=m)


def tiled_slope(zone, L, run, rise, cols, tw=0.42, rows=9, th=0.05):
    """Tiles on a slope: x 0..L along the eave, climbs toward +y by run/rise from (y=0,z=0)."""
    sl = math.hypot(run, rise)
    G.push(Matrix.Rotation(math.atan2(rise, run), 4, "X"))
    G.full(zone, (0, 0, -0.08), (L, sl, 0), lin(C["timber"]))
    n = max(1, round(L / tw))
    w = L / n
    dl = sl / rows
    base = R_.choice(cols)
    for r in range(rows):
        for i in range(n + (r % 2)):
            x0 = max(0, (i - 0.5 * (r % 2)) * w)
            x1 = min(L, (i + 1 - 0.5 * (r % 2)) * w)
            if x1 - x0 < 0.05:
                continue
            c = vary(base if R_.random() < 0.65 else R_.choice(cols), 0.12)
            y0, y1 = r * dl - 0.05, (r + 1) * dl + 0.02
            j = R_.uniform(0, 0.02)
            t0, t1 = th + 0.045 + j, 0.02
            G.face(zone, "Solid", [(x0 + .008, y0, t0), (x1 - .008, y0, t0), (x1 - .008, y1, t1 + .02), (x0 + .008, y1, t1 + .02)], c)
            G.face(zone, "Solid", [(x0 + .008, y0, 0), (x1 - .008, y0, 0), (x1 - .008, y0, t0), (x0 + .008, y0, t0)], tuple(v * .8 for v in c))
    G.pop()


def house(zone, w, dep, h, rh, first=False, last=False):
    """Local: facade along x (0..w) at y=0 facing -y, body toward +y."""
    pl = lin(R_.choice(C["plaster"]))
    g = 2.75
    j = 0.32  # jetty of the upper floor (above head height)
    # ground floor: stone plinth + plaster
    G.box(zone, (0.03, 0.03, 0), (w - 0.03, dep, g), pl)
    G.push(T(0, 0)); stone_wall(zone, w, 0.75, 0.06, bh=0.37, bl=0.6, coping=False, both=False); G.pop()
    # upper floors
    G.full(zone, (0.03, -j, g), (w - 0.03, dep, h), tuple(min(1, v * 1.04) for v in pl))
    tb = C["timber"]
    G.full(zone, (0, -j - 0.07, g - 0.05), (w, -j + 0.12, g + 0.17), vary(tb))
    G.full(zone, (0, -j - 0.07, h - 0.2), (w, -j + 0.1, h), vary(tb))
    k = 0.35
    while k < w - 0.1:
        G.full(zone, (k - 0.07, -j - 0.02, g - 0.2), (k + 0.07, 0.05, g - 0.05), vary(C["timber_l"]))
        k += 0.72
    nb = max(3, round(w / 1.9))
    xs = [i * w / nb for i in range(nb + 1)]
    mid = (g + h) / 2 + 0.75
    for i, x in enumerate(xs):
        x0 = min(max(x - 0.08, 0), w - 0.16)
        G.full(zone, (x0, -j - 0.05, g + 0.1), (x0 + 0.16, -j + 0.05, h - 0.1), vary(tb))
    if h - g > 3.0:
        G.full(zone, (0, -j - 0.045, mid - 0.07), (w, -j + 0.04, mid + 0.07), vary(tb))
    for i in range(nb):
        a, b = xs[i] + 0.12, xs[i + 1] - 0.12
        G.push(T(0, -j))
        if i % 2 == 0 or nb < 4:
            window(zone, (a + b) / 2, g + 0.95, w=min(0.85, b - a - 0.9) if b - a < 1.8 else 0.85)
        else:
            for (p, q) in (((a, -0.02, g + 0.15), (b, -0.02, mid - 0.05)), ((b, -0.02, g + 0.15), (a, -0.02, mid - 0.05))):
                G.beam(zone, p, q, 0.11, vary(tb))
        G.pop()
    # door + ground windows
    dw = DIM["door_width"]
    dx = w * 0.5
    dc = lin(R_.choice(["#3f6f73", "#8a3f35", "#4d5e36", "#6b4a7a", "#a5672c"]))
    for i in range(5):
        G.box(zone, (dx - dw / 2 + i * dw / 5 + .008, -0.05, 0.02), (dx - dw / 2 + (i + 1) * dw / 5 - .008, 0.03, D), dc)
    G.full(zone, (dx + dw * .3, -0.1, D * .47), (dx + dw * .36, -0.05, D * .52), lin(C["iron"]))
    for s in (-1, 1):
        G.box(zone, (dx + s * (dw / 2 + .08) - .08, -0.08, 0), (dx + s * (dw / 2 + .08) + .08, 0.03, D + .05), lin(tb))
    G.full(zone, (dx - dw / 2 - .2, -0.1, D + .03), (dx + dw / 2 + .2, 0.03, D + .2), lin(tb))
    for u in (w * 0.2, w * 0.8):
        window(zone, u, 1.0, w=0.85, h=1.0, box=False)
    # end walls (visible from plaza/promenade)
    for on, x, s in ((first, 0, -1), (last, w, 1)):
        if not on:
            continue
        G.push(T(x + (0.03 if s < 0 else -0.03), 0 if s > 0 else dep, 0, pi / 2 if s > 0 else -pi / 2))
        for i in range(5):
            u = min(max(i * dep / 4, .1), dep - .1)
            G.full(zone, (u - .08, -0.05, g + .1), (u + .08, 0.02, h), vary(tb))
        G.full(zone, (0, -0.06, g - .05), (dep, 0.02, g + .15), vary(tb))
        window(zone, dep * .5, g + .95)
        window(zone, dep * .3, 1.0, box=False)
        G.pop()
    # roof: ridge along x
    ov = 0.55
    half = dep / 2 + (j + dep - dep) / 2
    y0, y1, ym = -j, dep, (dep - j) / 2
    run = ym - y0
    rows = 11
    sl_z = -ov * rh / run
    for s in (0, 1):
        G.push(T(0, y0 - ov, h + sl_z) if s == 0 else T(w, y1 + ov, h + sl_z, pi))
        tiled_slope(zone, w, run + ov, rh - sl_z, C["tile"], rows=rows)
        G.pop()
    for x in (0.05, w - 0.05):   # gables
        p = [(x, y0, h), (x, y1, h), (x, ym, h + rh - .05)]
        G.face(zone, "Solid", p, pl); G.face(zone, "Solid", p[::-1], pl)
    x = 0
    while x < w:
        e = min(w, x + .5)
        G.full(zone, (x + .01, ym - .14, h + rh - .02), (e - .01, ym + .14, h + rh + .14), vary(C["tile"][2]))
        x = e
    cx_ = w * R_.uniform(.25, .75)
    G.push(T(cx_, ym + 1.2, h + rh * .35)); G.box(zone, (-.35, -.35, 0), (.35, .35, rh * .65 + .9), vary(C["stone2"]))
    G.full(zone, (-.43, -.43, rh * .65 + .9), (.43, .43, rh * .65 + 1.05), vary(C["stone"])); G.pop()


def cloth_line(zone, a, b, n, drop=1.3, sag=0.35):
    a, b = Vector(a), Vector(b)
    P = lambda t: a.lerp(b, t) - Vector((0, 0, sag * 4 * t * (1 - t)))
    for i in range(8):
        G.beam(zone, P(i / 8), P((i + 1) / 8), 0.02, lin("#4a4038"))
    w = 1 / (n + (n + 1) * .16)
    for k in range(n):
        t0 = (k + 1) * .16 * w + k * w
        col = lin(R_.choice(C["cloth"]))
        hgt = drop * R_.uniform(.7, 1.1)
        ph = R_.random()
        nx, nz = 5, 5
        stripe = R_.random() < .5
        c2 = lin(R_.choice(C["cloth"]))
        for ix in range(nx):
            for iz in range(nz):
                q = []
                uv = []
                for dx, dz in ((0, 1), (1, 1), (1, 0), (0, 0)):
                    p = P(t0 + w * (ix + dx) / nx) - Vector((0, 0, hgt * (iz + dz) / nz))
                    q.append(p); uv.append((ph + (ix + dx) * .06, (iz + dz) / nz))
                c = c2 if stripe and iz in (1, 3) else col
                G.face(zone, "Cloth", q, c, uv)


def conifer(zone, x, y, z, s, lod=0):
    n, lay = (9, 5) if not lod else (6, 3)
    ph = R_.random()
    G.cyl(zone, (x, y), .16 * s, .1 * s, z - .2, z + 1.3 * s, 6, vary(C["timber_l"]))
    base = C["pine"] if R_.random() < .6 else C["pine2"]
    for k in range(lay):
        t = k / lay
        r = (1.75 - 1.35 * t) * s
        z0 = z + (0.75 + 4.6 * t) * s
        z1 = z0 + (2.1 - .5 * t) * s
        rot = R_.uniform(0, 1)
        ring = []
        for i in range(n * 2):
            a = rot + pi * i / n
            rr = r * ((1.0 if i % 2 else .72) + R_.uniform(-.06, .06))
            ring.append((x + rr * math.cos(a), y + rr * math.sin(a), z0 - (.18 * s if i % 2 else 0)))
        top = (x, y, z1)
        w0, w1 = .15 + .5 * t, .4 + .6 * t
        c = lin(base, (.82 + .4 * t) * R_.uniform(.93, 1.07))
        m = len(ring)
        for i in range(m):
            G.face(zone, "Foliage", [ring[i], ring[(i + 1) % m], top], tuple(v * (1.0 if i % 2 else .86) for v in c), [(ph, w0), (ph, w0), (ph, w1)])
        G.face(zone, "Foliage", ring[::-1], tuple(v * .45 for v in c), [(ph, w0)] * m)


def broadleaf(zone, x, y, z, s):
    ph = R_.random()
    G.cyl(zone, (x, y), .22 * s, .13 * s, z - .2, z + 2.2 * s, 7, vary(C["timber_l"]))
    for k in range(3):
        a = R_.uniform(0, 2 * pi)
        G.beam(zone, (x, y, z + 1.7 * s), (x + .9 * s * math.cos(a), y + .9 * s * math.sin(a), z + 2.7 * s), .12 * s, vary(C["timber_l"]))
    base = lin(R_.choice(C["leaf"]))
    blob(zone, "Foliage", (x, y, z + 3.5 * s), 1.35 * s, base, uvw=(ph, .7))
    for k in range(4):
        a = k * pi / 2 + R_.uniform(-.4, .4)
        blob(zone, "Foliage", (x + .95 * s * math.cos(a), y + .95 * s * math.sin(a), z + (2.7 + R_.uniform(0, .5)) * s), R_.uniform(.8, 1.05) * s, base, uvw=(ph + .1 * k, .55))


def rock(zone, x, y, z, r):
    blob(zone, "Solid", (x, y, z + r * .25), r, vary(C["rock"], .15), squash=.7, jitter=.45)


def lamp(zone, x, y, z):
    G.cyl(zone, (x, y), .09, .06, z, z + 2.5, 6, lin(C["iron"]))
    G.box(zone, (x - .16, y - .16, z), (x + .16, y + .16, z + .18), lin(C["iron"]), inset=.04)
    G.full(zone, (x - .14, y - .14, z + 2.5), (x + .14, y + .14, z + 2.55), lin(C["iron"]))
    G.solid(zone, "Glass", [(x - .1, y - .1, z + 2.55), (x + .1, y - .1, z + 2.55), (x + .1, y + .1, z + 2.55), (x - .1, y + .1, z + 2.55)],
            [(x - .14, y - .14, z + 2.9), (x + .14, y - .14, z + 2.9), (x + .14, y + .14, z + 2.9), (x - .14, y + .14, z + 2.9)], lin(C["glass"]))
    G.solid(zone, "Solid", [(x - .2, y - .2, z + 2.9), (x + .2, y - .2, z + 2.9), (x + .2, y + .2, z + 2.9), (x - .2, y + .2, z + 2.9)], [(x, y, z + 3.15)] * 4, lin(C["iron"]), skip_top=True)
    LAMPS.append((round(x, 2), round(y, 2), round(z + 2.7, 2)))
    TRUNKS.append((round(x, 2), round(y, 2), .12))


LAMPS, TRUNKS = [], []


def pavers(zone, x0, x1, y0, y1, size=.42, skip=None, z=0.0, col="cobble"):
    ny = round((y1 - y0) / size)
    dy = (y1 - y0) / ny
    for r in range(ny):
        x = x0 - R_.uniform(0, size)
        while x < x1:
            w = size * R_.uniform(.75, 1.35)
            a, b = max(x0, x), min(x1, x + w)
            x += w
            if b - a < .12:
                continue
            ya, yb = y0 + r * dy, y0 + (r + 1) * dy
            if skip and skip((a + b) / 2, (ya + yb) / 2):
                continue
            h = z + R_.uniform(-.004, .012)
            c = vary(C[col], .16)
            g, e = .018, .035
            lo = [(a + g, ya + g, z - .05), (b - g, ya + g, z - .05), (b - g, yb - g, z - .05), (a + g, yb - g, z - .05)]
            hi = [(a + g + e, ya + g + e, h), (b - g - e, ya + g + e, h), (b - g - e, yb - g - e, h), (a + g + e, yb - g - e, h)]
            G.solid(zone, "Solid", lo, hi, c)


# ------------------------------------------------------------------ zones

def village(L):
    z = "Village"
    VW, S = L["VW"], L["S"]
    A = DIM["alley_width"] / 2
    yb = -S / 2
    # town walls: inner face = collision face
    H, t = DIM["town_wall_height"], .5 * U
    wall_between(z, (-VW - t, yb + 0), (-VW - t, L["y_south"] - t), H, -t if False else t) if False else None
    for sx in (-1, 1):
        a, b = (VW, L["y_south"] - t), (VW, yb)
        if sx < 0:
            a, b = (-VW, yb), (-VW, L["y_south"] - t)
        # direction chosen so local +y (thickness) points outward
        d = Vector(b) - Vector(a)
        G.push(T(a[0], a[1], 0, math.atan2(d.y, d.x)) @ Matrix.Translation((0, -t, 0)))
        stone_wall(z, d.length, H, t, bh=.5, bl=1.1)
        for k in range(int(d.length // 1.6)):
            G.full(z, (k * 1.6 + .3, .02, H + .1), (k * 1.6 + 1.1, t - .02, H + .65), vary(C["stone"], .1))
        G.pop()
    G.push(T(-VW, L["y_south"] - t)); stone_wall(z, 2 * VW, H, t, bh=.5, bl=1.1)
    for k in range(int(2 * VW // 1.6)):
        G.full(z, (k * 1.6 + .3, .02, H + .1), (k * 1.6 + 1.1, t - .02, H + .65), vary(C["stone"], .1))
    G.pop()
    # gate: side walls, two round-cornered towers, arch
    y0, y1 = L["y_gate0"], L["y_gate1"]
    pw = .8 * U
    for sx in (-1, 1):
        a, b = sorted((sx * (A + pw), sx * VW))
        G.push(T(a, y0)); stone_wall(z, b - a, H, y1 - y0, bh=.5, bl=1.0); G.pop()
        a, b = sorted((sx * A, sx * (A + pw)))
        G.push(T(a, y0)); stone_wall(z, b - a, 1.9 * D + 1.2, y1 - y0, bh=.45, bl=.6); G.pop()
        m = (a + b) / 2
        top = 1.9 * D + 1.3
        e = pw / 2 + .22
        ym = (y0 + y1) / 2
        for q in range(4):
            r = pi / 2 * q
            G.push(T(m, ym, top, r)); G.face(z, "Solid", [(-e, -e, 0), (e, -e, 0), (0, 0, 1.6)], vary(C["tile"][0], .15)); G.pop()
    n = 13
    zc, ro, ri = 1.6 * D - .35, A + .02, A - .0
    G.full(z, (-A, y0 + .06, 1.6 * D + .32), (A, y1 - .06, 1.9 * D + .2), vary(C["stone2"], .1))
    for k in range(n):   # segmental arch stones above headroom
        a0, a1 = pi * k / n, pi * (k + 1) / n
        P = lambda a, r: (r * math.cos(a), 1.6 * D + .02 + math.sin(a) * .32 * (r / A) + (r - A) * 1.0 * 0)
        x0, z0 = P(a0, A); x1, z1 = P(a1, A)
        G.solid(z, "Solid", [(x1, y0, z1), (x0, y0, z0), (x0, y1, z0), (x1, y1, z1)],
                [(x1, y0, z1 + .42), (x0, y0, z0 + .42), (x0, y1, z0 + .42), (x1, y1, z1 + .42)], vary(C["stone"], .16), skip_bottom=False)
    for k, sx in enumerate((-1, 1)):   # banners inside the gate
        c = lin(C["cloth"][k * 2])
        for i in range(6):
            x = sx * (A + pw / 2)
            G.face(z, "Cloth", [(x - .3, y1 + .06, 3.4 - i * .3), (x + .3, y1 + .06, 3.4 - i * .3), (x + .3, y1 + .06, 3.1 - i * .3), (x - .3, y1 + .06, 3.1 - i * .3)][::-1],
                   c if i % 3 else lin(C["cloth"][4]), [(k * .4, (i + 1) / 6)] * 2 + [(k * .4, i / 6)] * 2)
    # houses: same rows as the greybox
    hh, rh, hd = DIM["house_height"], DIM["roof_height"], DIM["house_depth"]
    i = 0
    for (ya, ye) in ((L["y_rows_start"], L["y_plaza0"]), (L["y_plaza1"], L["y_prom"])):
        n = max(1, int((ye - ya) // DIM["house_width_nominal"]))
        w = (ye - ya) / n
        for k in range(n):
            for sx in (-1, 1):
                h = hh * (1.0, 1.2, 0.9, 1.1)[i % 4]
                i += 1
                y = ya + k * w
                first, last = k == 0, k == n - 1
                if sx < 0:    # west row: facade at x=-A facing +x  -> local -y = +x
                    G.push(T(-A, y, 0, pi / 2)); house(z, w, hd, h, rh, first, last); G.pop()
                else:
                    G.push(T(A, y + w, 0, -pi / 2)); house(z, w, hd, h, rh, last, first); G.pop()
        for f in (.22, .5, .8):
            y = ya + (ye - ya) * f
            cloth_line(z, (-A + .3, y, 5.3 + R_.uniform(-.3, .3)), (A - .3, y + R_.uniform(-.6, .6), 5.2 + R_.uniform(-.3, .3)), R_.choice((3, 4)))
    # ground
    bx, by, bs, bh = L["belltower"]
    fx, fy, fr = L["fountain"]
    pavers(z, -A, A, L["y_south"], L["y_plaza0"])
    pavers(z, -A - hd, A + hd, L["y_plaza0"], L["y_plaza1"], size=.5,
           skip=lambda x, y: (bx < x < bx + bs and by < y < by + bs) or math.hypot(x - fx, y - fy) < fr)
    pavers(z, -A, A, L["y_plaza1"], L["y_prom"])
    pavers(z, -VW, VW, L["y_prom"], yb, size=.55)
    # bell tower
    G.push(T(bx, by))
    G.box(z, (.03, .03, 0), (bs - .03, bs - .03, bh - 3), lin(C["plaster"][0]))
    for q in range(4):
        G.push(T(bs / 2, bs / 2, 0, q * pi / 2) @ Matrix.Translation((-bs / 2, -bs / 2, 0)))
        for r in range(int((bh - 3) / .5)):
            for s in (0, 1):
                w = .55 if (r + s) % 2 else .35
                a = 0 if s == 0 else bs - w
                G.box(z, (a, -.0, r * .5 + .01), (a + w, .05, r * .5 + .49), vary(C["stone"], .12))
        G.full(z, (-.06, -.06, bh - 3), (bs + .06, .2, bh - 2.75), vary(C["stone"]))
        for s in (0, bs - .55):
            G.box(z, (s, 0, bh - 2.75), (s + .55, .55, bh - .3), vary(C["stone"]))
        G.full(z, (-.1, -.1, bh - .3), (bs + .1, .45, bh), vary(C["stone2"]))
        for zz in (4.2, 8.0):
            window(z, bs / 2, zz, w=.6, h=1.2, shutters=False, box=False)
        G.push(T(-.3, -.3, bh)); 
        n = 14
        for r in range(n):    # pyramid roof side with stepped tiles
            t0, t1 = r / n, (r + 1.15) / n
            a0, a1 = (bs + .6) * .5 * t0, (bs + .6) * .5 * min(1, t1)
            zz0, zz1 = 5.5 * t0, 5.5 * min(1, t1)
            m = max(1, round((bs + .6 - 2 * a0) / .42))
            for i_ in range(m):
                f0, f1 = i_ / m, (i_ + 1) / m
                Wd, Wu = bs + .6 - 2 * a0, bs + .6 - 2 * a1
                G.face(z, "Solid", [(a0 + Wd * f0 + .01, a0 - .05, zz0), (a0 + Wd * f1 - .01, a0 - .05, zz0), (a1 + Wu * f1, a1, zz1), (a1 + Wu * f0, a1, zz1)], vary(C["slate"], .2))
        G.pop(); G.pop()
    G.cyl(z, (bs / 2, bs / 2), .55, .28, bh - 2.1, bh - 1.1, 12, lin("#b08a3c"), skip_bottom=False)
    G.beam(z, (.3, bs / 2, bh - 1), (bs - .3, bs / 2, bh - 1), .15, lin(C["timber"]))
    G.pop()
    # fountain
    ring = lambda r, zz, k=8: [(fx + r * math.cos(i * 2 * pi / k + pi / 8), fy + r * math.sin(i * 2 * pi / k + pi / 8), zz) for i in range(k)]
    for i in range(8):
        a, b = ring(fr, 0), ring(fr - .22, 0)
        jn = (i + 1) % 8
        G.solid(z, "Solid", [a[i], a[jn], b[jn], b[i]], [(*p[:2], .75) for p in (a[i], a[jn], b[jn], b[i])], vary(C["stone"], .1))
    G.face(z, "Water", ring(fr - .2, .58), lin(C["water"]))
    G.cyl(z, (fx, fy), .28, .18, 0, 1.5, 8, vary(C["stone2"]))
    G.cyl(z, (fx, fy), .2, .62, 1.45, 1.75, 10, vary(C["stone"]), skip_bottom=False, skip_top=True)
    G.face(z, "Water", [(fx + .55 * math.cos(i * pi / 5), fy + .55 * math.sin(i * pi / 5), 1.7) for i in range(10)], lin(C["water"]))
    # a stone spindle on top: the village's emblem
    G.cyl(z, (fx, fy), .05, .05, 1.7, 2.5, 6, vary(C["stone_d"]))
    G.cyl(z, (fx, fy), .08, .24, 1.95, 2.12, 8, lin(C["cloth"][1]), skip_bottom=False); G.cyl(z, (fx, fy), .24, .08, 2.12, 2.3, 8, lin(C["cloth"][1]))
    # stalls
    for k, (qx, qy) in enumerate(L["stalls"]):
        G.push(T(qx, qy))
        for i in range(8):
            G.box(z, (-1.2 + i * .3 + .01, -.55, 0), (-1.2 + (i + 1) * .3 - .01, .55, .9), vary(C["wood"], .14))
        G.full(z, (-1.25, -.6, .88), (1.25, .6, .95), vary(C["timber_l"]))
        for sx in (-1.15, 1.15):
            for sy in (-.5, .5):
                G.box(z, (sx - .05, sy - .05, .9), (sx + .05, sy + .05, 2.35 if sy < 0 else 2.75), vary(C["timber"]))
        for i in range(8):
            c = lin(C["cloth"][k * 2 % 6] if i % 2 else C["cloth"][4])
            x0, x1 = -1.4 + i * .35, -1.4 + (i + 1) * .35
            for v in range(3):
                f = lambda t: (-.85 + 1.6 * t, 2.25 + .6 * t)
                (ya_, za), (yb_, zb) = f(v / 3), f((v + 1) / 3)
                G.face(z, "Cloth", [(x0, ya_, za), (x1, ya_, za), (x1, yb_, zb), (x0, yb_, zb)], c, [(k * .3, .12)] * 4)
            G.face(z, "Cloth", [(x0, -.85, 2.25), (x0 + .17, -.85, 1.98), (x1, -.85, 2.25)], c, [(k * .3, .1), (k * .3, .35), (k * .3, .1)])
        for i in range(9):   # rolled cloth and yarn balls for sale
            x = -1 + i * .25
            if i % 3 == 2:
                G.push(T(x, .05, 1.07)); blob(z, "Solid", (0, 0, 0), .13, lin(R_.choice(C["cloth"])), squash=1, jitter=.05); G.pop()
            else:
                G.beam(z, (x, -.4, 1.04), (x, .35, 1.04), .16, lin(R_.choice(C["cloth"])))
        G.pop()
    # riverside parapet
    pt = .2 * U
    for x0, x1 in ((-VW, -L["W"] / 2), (L["W"] / 2, VW)):
        G.push(T(x0, yb - pt)); stone_wall(z, x1 - x0, L["rail"] - .1, pt, bh=.33, bl=.7); G.pop()
    for x, y in ((-A - hd + .5, L["y_plaza0"] + .4), (A + .5, L["y_plaza1"] - .5), (-A - .5, L["y_plaza0"] + .5), (-3.2, yb - .7), (3.2, yb - .7), (-9, yb - .7), (9, yb - .7)):
        lamp(z, x, y, 0)
    # mill outside the wall with a separate wheel node
    mx, my = -19.5 * U, -12.5 * U
    G.push(T(mx + 3.5, my + 3.2, -.35, pi)); house(z, 7, 5.5, 5.2, 3.4, True, True); G.pop()


def bridge(L):
    z = "Forest"
    S, W = L["S"], L["W"]
    hs, hw = S / 2, W / 2
    ov = .16
    pavers(z, -hw, hw, -hs, hs, size=.45)
    G.box(z, (-hw, -hs, -.3), (hw, hs, -.035), lin(C["stone_d"], .7), skip_bottom=False)
    n = 22
    wl = L["water"]
    ro = lambda x: wl - .5 + (abs(wl) + .5 - .42) * math.sqrt(max(0, 1 - (x / (hs - .9)) ** 2))  # arch underside
    for sx in (-1, 1):
        x = sx * (hw + ov)
        for k in range(n):
            y0, y1 = -hs + S * k / n, -hs + S * (k + 1) / n
            za, zb = ro(y0) if abs(y0) < hs - .9 else -4, ro(y1) if abs(y1) < hs - .9 else -4
            za, zb = max(za, -4), max(zb, -4)
            q = [(x, y0, za), (x, y1, zb), (x, y1, 0), (x, y0, 0)]
            rows = 4
            for r in range(rows):
                f = lambda a, b, t: tuple(a[i] + (b[i] - a[i]) * t for i in range(3))
                p = [f(q[0], q[3], r / rows), f(q[1], q[2], r / rows), f(q[1], q[2], (r + 1) / rows), f(q[0], q[3], (r + 1) / rows)]
                G.face(z, "Solid", p if sx > 0 else p[::-1], vary(C["stone"] if r else C["stone2"], .15))
        # parapet: inner face = collision face, visual thickness grows outward
        a, b = (hw - .15 * U, hw + ov)
        for k in range(int(S / .7)):
            y0, y1 = -hs + k * S / int(S / .7), -hs + (k + 1) * S / int(S / .7)
            for r in range(3):
                h = (L["rail"] - .12) / 3
                xa, xb = sorted((sx * a, sx * b))
                G.box(z, (xa, y0 + .01, r * h + .005), (xb, y1 - .01, (r + 1) * h - .01), vary(C["stone"], .14))
        xa, xb = sorted((sx * (a - .03), sx * (b + .05)))
        for k in range(12):
            G.full(z, (xa, -hs + k * S / 12 + .01, L["rail"] - .12), (xb, -hs + (k + 1) * S / 12 - .01, L["rail"]), vary(C["stone2"], .1))
        for y in (-hs + .3, hs - .3):
            G.box(z, (xa - .06, y - .25, 0), (xb + .06, y + .25, L["rail"] + .25), vary(C["stone2"], .1), inset=.02)
            lampx = (xa + xb) / 2
            G.solid(z, "Glass", [(lampx - .1, y - .1, L["rail"] + .25), (lampx + .1, y - .1, L["rail"] + .25), (lampx + .1, y + .1, L["rail"] + .25), (lampx - .1, y + .1, L["rail"] + .25)],
                    [(lampx - .12, y - .12, L["rail"] + .55), (lampx + .12, y - .12, L["rail"] + .55), (lampx + .12, y + .12, L["rail"] + .55), (lampx - .12, y + .12, L["rail"] + .55)], lin(C["glass"]))
            LAMPS.append((round(lampx, 2), y, round(L["rail"] + .5, 2)))
    for k in range(n):   # arch soffit
        y0, y1 = -hs + .9 + (S - 1.8) * k / n, -hs + .9 + (S - 1.8) * (k + 1) / n
        G.face(z, "Solid", [(-hw - ov, y0, ro(y0)), (-hw - ov, y1, ro(y1)), (hw + ov, y1, ro(y1)), (hw + ov, y0, ro(y0))], vary(C["stone_d"], .1))


class Ground:
    """Terrain height: inside the walkable area = the collision surface; outside = shaped hills."""

    def __init__(self, L):
        self.L = L
        objs = [o for o in bpy.data.objects if o.name.startswith("UCX_") and o.get("walk_kind") == "floor" and
                ("Ground" in o.name or "Plateau" in o.name) and "Hill" not in o.name]
        self.bvh = gb.bvh_of(objs)
        self.P = [Vector(p[:2]) for p in L["ground_pts"]]
        self.Z = [p[2] for p in L["ground_pts"]]
        self.y1 = L["sy1"]

    def hit(self, x, y):
        h = self.bvh.ray_cast(Vector((x, y, 60)), Vector((0, 0, -1)), 100)
        return h[0].z if h[0] else None

    def edge(self, x, y, side):
        """(distance outside the walkable area, base height at the nearest edge)."""
        L = self.L
        if side == "S":
            dx = max(0, abs(x) - L["VW"]); dy = max(0, L["y_south"] - y)
            return math.hypot(dx, dy), 0.0
        best = (1e9, 0)
        p = Vector((x, y))
        for i in range(len(self.P) - 1):
            a, b = self.P[i], self.P[i + 1]
            t = max(0, min(1, (p - a).dot(b - a) / (b - a).length_squared))
            d = (p - a.lerp(b, t)).length - L["gw2"]
            if d < best[0]:
                best = (d, self.Z[i] + (self.Z[i + 1] - self.Z[i]) * t)
        cx, y0, y1 = L["sx_c"], L["sy1"], L["sy1"] + L["pd"]
        dx, dy = max(0, abs(x - cx) - L["gw2"]), max(0, y - y1, y0 - y)
        d = math.hypot(dx, dy)
        if d < best[0]:
            best = (d, L["z_top"])
        return max(0, best[0]), best[1]

    def height(self, x, y, side):
        L = self.L
        inside = self.hit(x, y) if side != "S" else (0.0 if abs(x) <= L["VW"] + .01 and y >= L["y_south"] - .01 else None)
        d, base = self.edge(x, y, side)
        if inside is not None and d < 1e-3:
            return inside
        n = noise.noise(Vector((x * .045, y * .045, 3))) * 2.2 + noise.noise(Vector((x * .15, y * .15, 9))) * .5
        far = max(0, d - 14) / 60
        if side == "S":
            rise = n * min(1, d / 8) * .5 + 16 * far ** 1.4 - .35 * min(1, d / 2)
        else:
            rise = 3.4 * (1 - math.exp(-d / 1.6)) + n * min(1, d / 5) + 22 * far ** 1.2
        h = base + rise
        # river valley: pull land down to the shore away from the built quays
        db = abs(y) - L["S"] / 2
        w = min(1, d / 5)
        shore = min(1, max(0, db / (11 + max(0, abs(x) - 26) * .55)))
        shore = shore * shore * (3 - 2 * shore)
        return h * (1 - w) + (L["water"] - .5 + (h - L["water"] + .5) * shore) * w


def axis_lines(lo, hi, fine_lo, fine_hi, extra=(), step=1.0):
    xs = []
    v = fine_lo
    while v <= fine_hi + 1e-6:
        xs.append(v); v += step
    s, v = step, xs[-1]
    while v < hi:
        s = min(s * 1.13, 9); v += s; xs.append(min(v, hi))
    s, v = step, xs[0]
    while v > lo:
        s = min(s * 1.13, 9); v -= s; xs.insert(0, max(v, lo))
    for e in extra:
        k = min(range(len(xs)), key=lambda i: abs(xs[i] - e))
        xs[k] = e
    return sorted(set(round(v, 4) for v in xs))


def terrain(L):
    g = Ground(L)
    route = [Vector(p[:2]) for p in L["P"]]
    def dpath(x, y):
        p = Vector((x, y)); m = 1e9
        for a, b in zip(route, route[1:]):
            t = max(0, min(1, (p - a).dot(b - a) / (b - a).length_squared))
            m = min(m, (p - a.lerp(b, t)).length)
        return m
    S2 = L["S"] / 2
    VW, cx, gw = L["VW"], L["sx_c"], L["gw2"]
    X_S = axis_lines(-230, 230, -VW - 12, VW + 12, (-VW, VW))
    X_N = axis_lines(-230, 230, -24, 32, (-gw, gw, cx - gw, cx + gw))
    patches = [("Village", "S", X_S, [v for v in axis_lines(-190, -S2, L["y_south"] - 10, -S2, (L["y_south"],)) if v <= -S2 + 1e-6]),
               ("Forest", "F", X_N, axis_lines(S2, L["sy1"], S2, L["sy1"] + .01, (S2, L["sy1"]), step=(L["sy1"] - S2) / round(L["sy1"] - S2))),
               ("Forest", "P", X_N, [v for v in axis_lines(L["sy1"], 230, L["sy1"], L["sy1"] + L["pd"] + 14, (L["sy1"], L["sy1"] + L["pd"])) if v >= L["sy1"] - 1e-6])]
    for zone, side, X, Y in patches:
        zs = {}
        for i, x in enumerate(X):
            for j, y in enumerate(Y):
                yy = y
                if side == "F" and j == len(Y) - 1: yy = y - .002   # lower side of the retaining wall
                if side == "P" and j == 0: yy = y + .002
                if side == "F" and j == 0: yy = y + .002
                h = g.height(x, yy, side)
                d, _ = g.edge(x, yy, side)
                if side in "FP" and d > 0:       # meet across the seam away from the wall
                    t = min(1, max(0, (d - .5) / 4))
                    if abs(y - L["sy1"]) < 9:
                        blend = min(1, max(0, (y - L["sy1"] + 9) / 18))
                        tgt = L["sz0"] + (L["z_top"] - L["sz0"]) * blend
                        _, b0 = g.edge(x, yy, side)
                        h += (tgt - b0) * t * (1 - abs(y - L["sy1"]) / 9 * 0)
                inside = d <= 1e-3
                drop = 0
                if inside:
                    drop = .06 if side == "S" else (.07 if side == "F" and dpath(x, y) < L["pw2"] + 1.3 else .02)
                zs[i, j] = h - drop
        for i in range(len(X) - 1):
            for j in range(len(Y) - 1):
                p = [(X[a], Y[b], zs[a, b]) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
                mx, my = (X[i] + X[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2
                steep = max(q[2] for q in p) - min(q[2] for q in p)
                rate = steep / max(1, X[i + 1] - X[i])
                n = noise.noise(Vector((mx * .09, my * .09, 0)))
                c0, c1 = lin(C["grass"]), lin(C["grass2"] if n > 0 else C["grass_d"])
                t = min(1, abs(n) * 1.8)
                c = [a + (b - a) * t for a, b in zip(c0, c1)]
                if rate > .75:
                    k = min(1, (rate - .75) * 1.4); c = [a + (b - a) * k for a, b in zip(c, lin(C["rock"]))]
                zm = sum(q[2] for q in p) / 4
                if zm < L["water"] + .9:
                    k = min(1, (L["water"] + .9 - zm)); c = [a + (b - a) * k for a, b in zip(c, lin(C["bank"]))]
                if side == "S" and abs(mx) < VW and my > L["y_south"]:
                    c = [a + (b - a) * .55 for a, b in zip(c, lin(C["dirt"], .85))]
                c = tuple(min(1, v * R_.uniform(.95, 1.05)) for v in c)
                if (i + j) % 2:
                    tri = ([p[0], p[1], p[2]], [p[0], p[2], p[3]])
                else:
                    tri = ([p[0], p[1], p[3]], [p[1], p[2], p[3]])
                for q in tri:
                    G.face(zone, "Ground", q, c)
    # river + bed, quay walls
    for i in range(-23, 23):
        G.face("Forest", "Water", [(i * 10, -S2 - 9, L["water"]), (i * 10 + 10, -S2 - 9, L["water"]), (i * 10 + 10, S2 + 9, L["water"]), (i * 10, S2 + 9, L["water"])], lin(C["water"]))
    G.face("Forest", "Ground", [(-230, -S2, L["water"] - .9), (230, -S2, L["water"] - .9), (230, S2, L["water"] - .9), (-230, S2, L["water"] - .9)], lin(C["bank"], .7))
    for y, s, zone, w in ((-S2, 1, "Village", VW + 4), (S2, -1, "Forest", gw + 4)):
        G.push(T(-w if s > 0 else w, y, -3.6, 0 if s > 0 else pi) @ Matrix.Translation((0, 0 if s < 0 else 0, 0)))
        G.push(Matrix.Rotation(pi, 4, "Z") @ Matrix.Translation((-2 * w, 0, 0)))
        stone_wall(zone, 2 * w, 3.5, .35, bh=.5, bl=1.1, col="stone2", both=False)
        G.pop(); G.pop()
    return g, dpath


def forest(L, g, dpath):
    z = "Forest"
    pw, gw = L["pw2"], L["gw2"]
    P = L["P"]
    # path: packed earth ribbon + scattered flagstones, exactly on the collision surface
    pts = []
    for a, b in zip(P, P[1:]):
        n = max(1, round((Vector(b[:2]) - Vector(a[:2])).length / .8))
        pts += [tuple(a[i] + (b[i] - a[i]) * k / n for i in range(3)) for k in range(n)]
    pts.append(P[-1])
    cols = 6
    ringL, ringR = gb.ribbon(pts, 1.0)
    grid = []
    for i, (l, r) in enumerate(zip(ringL, ringR)):
        c, d = Vector(pts[i][:2]), Vector(l[:2]) - Vector(pts[i][:2])
        row = []
        for k in range(cols + 1):
            t = 1 - 2 * k / cols
            e = pw + (R_.uniform(-.12, .28) if k in (0, cols) else 0)
            q = c + d * t * e
            zz = g.hit(q.x, max(q.y, L["S"] / 2 + .001))
            row.append((q.x, q.y, (zz if zz is not None else pts[i][2]) + (.004 if k not in (0, cols) else -.05)))
        grid.append(row)
    for i in range(len(grid) - 1):
        for k in range(cols):
            c = vary(C["dirt"], .07) if k not in (0, cols - 1) else tuple((a + b) / 2 for a, b in zip(lin(C["dirt"]), lin(C["grass"])))
            G.face(z, "Ground", [grid[i][k + 1], grid[i + 1][k + 1], grid[i + 1][k], grid[i][k]][::-1] if False else [grid[i][k], grid[i][k + 1], grid[i + 1][k + 1], grid[i + 1][k]], c)
    for i in range(len(pts) - 1):
        for _ in range(3):
            t, o, r = R_.random(), R_.uniform(-pw + .4, pw - .4), R_.uniform(.18, .36)
            a, b = Vector(pts[i][:2]), Vector(pts[i + 1][:2])
            d = (b - a).normalized()
            q = a.lerp(b, t) + Vector((-d.y, d.x)) * o
            zz = g.hit(q.x, q.y)
            if zz is None:
                continue
            m = R_.choice((5, 6, 7)); rot = R_.uniform(0, 6)
            lo = [(q.x + r * math.cos(rot + 2 * pi * k / m) * R_.uniform(.85, 1.1), q.y + r * .8 * math.sin(rot + 2 * pi * k / m), 0) for k in range(m)]
            hz = lambda p: (g.hit(p[0], p[1]) or zz)
            G.solid(z, "Solid", [(x, y, hz((x, y)) - .05) for x, y, _ in lo], [(q.x + (x - q.x) * .88, q.y + (y - q.y) * .88, hz((x, y)) + .016) for x, y, _ in lo], vary(C["cobble"], .14))
    # stairs
    n, tr, ri = L["n_steps"], DIM["stair_tread"], L["riser"]
    for k in range(n):
        x = L["sx_c"] - pw
        while x < L["sx_c"] + pw - .01:
            w = min(L["sx_c"] + pw - x, R_.uniform(.7, 1.2))
            if L["sx_c"] + pw - x - w < .25: w = L["sx_c"] + pw - x
            G.box(z, (x + .006, L["sy0"] + k * tr, L["sz0"] - .1), (x + w - .006, L["sy0"] + (k + 1) * tr + .04, L["sz0"] + (k + 1) * ri), vary(C["stone"], .12), inset=.012)
            x += w
    ct = .2 * U
    for sx in (-1, 1):
        x0, x1 = sorted((L["sx_c"] + sx * pw, L["sx_c"] + sx * (pw + ct)))
        for k in range(n):
            y0, y1 = L["sy0"] + k * tr, L["sy0"] + (k + 1) * tr
            a, b = L["sz0"] + k * ri + L["rail"], L["sz0"] + (k + 1) * ri + L["rail"]
            q0 = [(x0, y0, L["sz0"]), (x1, y0, L["sz0"]), (x1, y1, L["sz0"]), (x0, y1, L["sz0"])]
            q1 = [(x0, y0, a - .1), (x1, y0, a - .1), (x1, y1, b - .1), (x0, y1, b - .1)]
            G.solid(z, "Solid", q0, q1, vary(C["stone2"], .1))
            e = .05
            G.solid(z, "Solid", [(x0 - e, y0, a - .1), (x1 + e, y0, a - .1), (x1 + e, y1, b - .1), (x0 - e, y1, b - .1)], [(x0 - e, y0, a), (x1 + e, y0, a), (x1 + e, y1, b), (x0 - e, y1, b)], vary(C["stone"], .1), skip_bottom=False)
        lamp(z, L["sx_c"] + sx * (pw + .55), L["sy0"] - .5, L["sz0"])
    # retaining wall + parapet on the plateau edge, both sides of the stair
    cx = L["sx_c"]
    pt = .2 * U
    hR = L["z_top"] - L["sz0"]
    for x0, x1 in ((cx - gw - 2.5, cx - pw - ct), (cx + pw + ct, cx + gw + 2.5)):
        G.push(T(x0, L["sy1"], L["sz0"] - .3)); stone_wall(z, x1 - x0, hR + .3 + L["rail"] - .1, pt, bh=.4, bl=.8); G.pop()
    for sx in (-1, 1):   # forest-side river parapet
        a, b = sorted((sx * L["W"] / 2, sx * gw))
        G.push(T(a, L["S"] / 2)); stone_wall(z, b - a, L["rail"] - .1, pt, bh=.33, bl=.7); G.pop()
    # path to the tower door across the plateau
    pavers(z, cx - pw, cx + pw, L["sy1"], L["y_d"], size=.55, z=L["z_top"])
    G.face(z, "Ground", [(cx - pw, L["sy1"], L["z_top"] - .012), (cx + pw, L["sy1"], L["z_top"] - .012), (cx + pw, L["y_d"], L["z_top"] - .012), (cx - pw, L["y_d"], L["z_top"] - .012)], lin(C["dirt"], .7))

    # edge of the walkable area: hedge of rocks and bushes marks the invisible wall
    edges = []
    gL, gR = gb.ribbon(L["ground_pts"], gw + .5)
    for E in (gL, gR):
        edges += list(zip(E, E[1:]))
    y0, y1 = L["sy1"], L["sy1"] + L["pd"]
    e = gw + .5
    edges += [((cx - e, y0), (cx - e, y1)), ((cx - e, y1 + .5), (cx + e, y1 + .5)), ((cx + e, y0), (cx + e, y1))]
    for a, b in edges:
        a, b = Vector(a[:2]), Vector(b[:2])
        n = max(1, int((b - a).length / 1.15))
        for k in range(n):
            q = a.lerp(b, (k + R_.random() * .6) / n)
            zz = g.height(q.x, max(q.y, L["S"] / 2 + .01), "F")
            if R_.random() < .45:
                rock(z, q.x, q.y, zz - .15, R_.uniform(.5, 1.0))
            else:
                blob(z, "Foliage", (q.x, q.y, zz + .3), R_.uniform(.55, .95), lin(R_.choice(C["leaf"][:2] + [C["grass_d"], C["pine2"]])), squash=.8, uvw=(R_.random(), .15))
    # trees: inside the clearing (kept off the path) and dense on the hills
    placed = []
    def ok(x, y, d):
        return all((x - a) ** 2 + (y - b) ** 2 > d * d for a, b in placed)
    tries = 0
    while tries < 5000 and len(placed) < 34:
        tries += 1
        x, y = R_.uniform(-12, 20) * U, R_.uniform(L["S"] / 2 + 3, L["sy0"] - 3)
        d, _ = g.edge(x, y, "F")
        if d > 0 or g.edge(x - 1.3, y, "F")[0] > 0 or g.edge(x + 1.3, y, "F")[0] > 0 or dpath(x, y) < pw + 2.2 or not ok(x, y, 3.0):
            continue
        # keep the view line bridge -> tower open
        t = y / L["cy"]
        if abs(x - L["cx"] * t) < 3.2:
            continue
        placed.append((x, y))
        zz = g.height(x, y, "F")
        s = R_.uniform(.85, 1.35)
        (conifer if R_.random() < .55 else broadleaf)(z, x, y, zz, s)
        TRUNKS.append((round(x, 2), round(y, 2), round(.2 * s, 2)))
    n = 0
    far = []
    while n < 330:
        side = "S" if R_.random() < .3 else "F"
        x = R_.gauss(0, 48) if R_.random() < .7 else R_.uniform(-190, 190)
        y = R_.uniform(-150, L["y_south"] - 5) if side == "S" and abs(x) < 30 else (R_.uniform(-140, -20) if side == "S" else R_.uniform(22, 170))
        d, _ = g.edge(x, y, side)
        if d < 3.5 or abs(x) > 200 or abs(y) > 185:
            continue
        if any((x - a) ** 2 + (y - b) ** 2 < 9 for a, b in far):
            continue
        if side == "S" and abs(x + 19.5) < 8 and abs(y + 12.5) < 8:
            continue
        far.append((x, y)); n += 1
        zz = g.height(x, y, side)
        if d < 22 and R_.random() < .35:
            broadleaf("Vista" if d > 40 else z, x, y, zz, R_.uniform(1, 1.5))
        else:
            conifer("Vista" if d > 40 else z, x, y, zz, R_.uniform(1.1, 2.0), lod=d > 14)
    # a wooden sheep fold on the meadow side
    for k, (x, y) in enumerate([(-9, 13), (-9, 18), (-5.2, 18.6)]):
        zz = g.hit(x, y) or 0
        G.box(z, (x - .07, y - .07, zz - .1), (x + .07, y + .07, zz + 1.1), vary(C["timber_l"]))


def tower(L):
    z = "Tower"
    cx, cy, R, Ri, H, z0, bal, vh = (L[k] for k in ("cx", "cy", "R", "Ri", "H", "z0", "bal", "vh"))
    n = 24
    half = pi / n
    ang0 = -pi / 2 - half
    pol = lambda r, a, zz: (cx + r * math.cos(a), cy + r * math.sin(a), zz)
    rows = round(H / .5)
    rh = H / rows
    ox = R * math.sin(half)
    win = {(4, 4.0), (9, 7.0), (14, 3.2), (17, 10.0), (21, 7.6), (6, 11.6), (3, 16.1), (6, 16.1), (9, 16.1), (12, 16.1), (15, 16.1), (18, 16.1), (21, 16.1)}
    w_h = 1.25
    def opening(k, za, zb):
        if k == 0 and (zb <= vh + .01 or (za >= L["bal"] - z0 - .31 and zb <= L["bal"] - z0 + vh + .01)):
            return True
        return False
    for k in range(n):
        a0, a1 = ang0 + 2 * half * k, ang0 + 2 * half * (k + 1)
        # inner plaster + exact openings; z spans per block column
        wz = [w for (kk, w) in win if kk == k]
        spans = [(0, H)] if k else [(vh, L["bal"] - z0 - .3), (L["bal"] - z0 + vh, H)]
        ia0, ia1 = a0, a1
        inner = [pol(Ri, a0, 0), pol(Ri, a1, 0)]
        oy = cy - Ri * math.cos(half)
        if k == 1: inner[0] = (cx + ox, oy, 0)
        if k == n - 1: inner[1] = (cx - ox, oy, 0)
        e_ = [(inner[1][i] - inner[0][i]) * .004 for i in range(2)]   # overlap neighbours: no hairline gaps
        wide = [(inner[0][0] - e_[0], inner[0][1] - e_[1]), (inner[1][0] + e_[0], inner[1][1] + e_[1])]
        for za, zb in spans:
            cuts = [za]
            for w in wz: cuts += [w, w + w_h]
            cuts.append(zb)
            for c0, c1 in zip(cuts, cuts[1:]):
                hole = c0 in wz
                if hole:
                    u0, u1 = .28, .72
                    mix = lambda p, q, t: tuple(p[i] + (q[i] - p[i]) * t for i in range(2))
                    P0, P1, I0, I1 = pol(R, a0, 0), pol(R, a1, 0), inner[0], inner[1]
                    for (s0, s1) in ((0, u0), (u1, 1)):
                        quad = [mix(I1, I0, 1 - s0), mix(I1, I0, 1 - s1)]
                        G.face(z, "Solid", [(*quad[1], z0 + c0), (*quad[0], z0 + c0), (*quad[0], z0 + c1), (*quad[1], z0 + c1)], vary(C["plaster"][0], .03))
                    o0, o1, i0, i1 = mix(P0, P1, u0), mix(P0, P1, u1), mix(I0, I1, u0), mix(I0, I1, u1)
                    st = vary(C["stone2"], .05)
                    G.face(z, "Solid", [(*o0, z0 + c0), (*o1, z0 + c0), (*i1, z0 + c0), (*i0, z0 + c0)], st)
                    G.face(z, "Solid", [(*i0, z0 + c1), (*i1, z0 + c1), (*o1, z0 + c1), (*o0, z0 + c1)], st)
                    G.face(z, "Solid", [(*o0, z0 + c0), (*i0, z0 + c0), (*i0, z0 + c1), (*o0, z0 + c1)], st)
                    G.face(z, "Solid", [(*i1, z0 + c0), (*o1, z0 + c0), (*o1, z0 + c1), (*i1, z0 + c1)], st)
                    m0, m1 = mix(o0, i0, .5), mix(o1, i1, .5)
                    G.face(z, "Glass", [(*m0, z0 + c0), (*m1, z0 + c0), (*m1, z0 + c1), (*m0, z0 + c1)], lin(C["glass"]))
                    for t in (.5,):
                        mm = mix(m0, m1, t)
                        G.beam(z, (*mm, z0 + c0), (*mm, z0 + c1), .05, lin(C["iron"]))
                        G.beam(z, (*m0, z0 + (c0 + c1) / 2), (*m1, z0 + (c0 + c1) / 2), .05, lin(C["iron"]))
                else:
                    G.face(z, "Solid", [(*wide[1], z0 + c0), (*wide[0], z0 + c0), (*wide[0], z0 + c1), (*wide[1], z0 + c1)], vary(C["plaster"][0], .03))
                    # mortar face just behind the stones
                    G.face(z, "Solid", [pol(R - .03, a0, z0 + c0), pol(R - .03, a1, z0 + c0), pol(R - .03, a1, z0 + c1), pol(R - .03, a0, z0 + c1)], lin(C["stone_d"], .8))
        if k == 0:  # reveals of the two openings
            yo, yi = cy - R * math.cos(half), oy
            for za, zb in ((0, vh), (L["bal"] - z0, L["bal"] - z0 + vh)):
                for s in (-1, 1):
                    q = [(cx + s * ox, yo, z0 + za), (cx + s * ox, yi, z0 + za), (cx + s * ox, yi, z0 + zb), (cx + s * ox, yo, z0 + zb)]
                    G.face(z, "Solid", q if s < 0 else q[::-1], vary(C["stone2"], .06))
                G.face(z, "Solid", [(cx - ox, yo, z0 + zb), (cx - ox, yi, z0 + zb), (cx + ox, yi, z0 + zb), (cx + ox, yo, z0 + zb)], vary(C["stone2"], .06))
        # outer stones: half-brick offset per row
        for r in range(rows):
            za, zb = r * rh, (r + 1) * rh
            if opening(k, za, zb) and not (za < vh < zb): continue
            if k == 0 and ((za < vh < zb) or (za < L["bal"] - z0 + vh < zb) or (za < L["bal"] - z0 - .3 < zb) or (L["bal"] - z0 - .3 <= za < L["bal"] - z0 + vh)):
                continue
            for (s0, s1) in ((0, .5), (.5, 1)) if r % 2 else ((0, .28), (.28, .72), (.72, 1)):
                if any(zb > w + .02 and za < w + w_h - .02 for w in wz) and s1 > .27 and s0 < .73:
                    if r % 2:
                        s0, s1 = (0, .28) if s0 == 0 else (.72, 1)
                    else:
                        if s0 == .28: continue
                p = R_.uniform(-.005, .03)
                am, an = a0 + (a1 - a0) * s0, a0 + (a1 - a0) * s1
                A_, B_ = Vector(pol(R, a0, 0)), Vector(pol(R, a1, 0))
                q0, q1 = A_.lerp(B_, s0), A_.lerp(B_, s1)
                nrm = Vector((math.cos((a0 + a1) / 2), math.sin((a0 + a1) / 2), 0))
                t = (q1 - q0).normalized() * .012
                q0, q1 = q0 + t + nrm * p, q1 - t + nrm * p
                c = vary(C["stone"] if R_.random() < .72 else C["stone2"], .13)
                za_, zb_ = z0 + za + .012, z0 + zb - .012
                G.face(z, "Solid", [(q0.x, q0.y, za_), (q1.x, q1.y, za_), (q1.x, q1.y, zb_), (q0.x, q0.y, zb_)], c)
                bq0, bq1 = q0 - nrm * .06, q1 - nrm * .06
                G.face(z, "Solid", [(q0.x, q0.y, zb_), (q1.x, q1.y, zb_), (bq1.x, bq1.y, zb_), (bq0.x, bq0.y, zb_)], c)
        # string courses, corbels
        for zz, out, h in ((L["bal"] - z0 - .45, .14, .2), (H - .35, .3, .35)):
            if k == 0 and zz < H - 1: continue
            G.solid(z, "Solid", [pol(R - .05, a0, z0 + zz), pol(R + out, a0, z0 + zz), pol(R + out, a1, z0 + zz), pol(R - .05, a1, z0 + zz)],
                    [pol(R - .05, a0, z0 + zz + h), pol(R + out + .06, a0, z0 + zz + h), pol(R + out + .06, a1, z0 + zz + h), pol(R - .05, a1, z0 + zz + h)], vary(C["stone2"], .08), skip_bottom=False)
    # woven ribbon wrapped around the tower: the valley's landmark
    turns, zs0, zs1 = 1.6, 6.0, 13.6
    N = 76
    for i in range(N):
        t0, t1 = i / N, (i + 1) / N
        a0, a1 = pi * .15 + 2 * pi * turns * t0, pi * .15 + 2 * pi * turns * t1
        za, zb = z0 + zs0 + (zs1 - zs0) * t0, z0 + zs0 + (zs1 - zs0) * t1
        for j in range(5):
            c = lin(C["cloth"][(0, 1, 4, 2, 0)[j]])
            h0, h1 = j * .17, (j + 1) * .17
            G.face(z, "Cloth", [pol(R + .1, a0, za + h0), pol(R + .1, a1, zb + h0), pol(R + .1, a1, zb + h1), pol(R + .1, a0, za + h1)], c, [(t0 * 6, .06), (t1 * 6, .06), (t1 * 6, .02), (t0 * 6, .02)])
    # bell-shaped slate roof
    rr = DIM["tower_roof_height"]
    m = 18
    prof = lambda t: (R + .75) * (1 - t) ** 1.35 * (1 + .25 * t) + .04
    for r in range(m):
        t0, t1 = r / m, (r + 1) / m
        r0, r1 = prof(t0) + .05, prof(min(1, t1 + .12 / m))
        cnt = max(8, round(2 * pi * r0 / .5))
        for i in range(cnt):
            a0, a1 = 2 * pi * (i + .5 * (r % 2)) / cnt, 2 * pi * (i + 1 + .5 * (r % 2)) / cnt
            c = vary(C["slate"], .22)
            G.face(z, "Solid", [pol(r0, a0 + .01, z0 + H + rr * t0 - .05), pol(r0, a1 - .01, z0 + H + rr * t0 - .05), pol(r1, a1, z0 + H + rr * t1), pol(r1, a0, z0 + H + rr * t1)], c)
    N = 24
    G.face(z, "Solid", [pol(R + .8, -2 * pi * i / N, z0 + H - .06) for i in range(N)], lin(C["timber"]))
    G.cyl(z, (cx, cy), .05, .03, z0 + H + rr - .2, z0 + H + rr + 1.5, 6, lin("#c9a24a"))
    for i in range(5):
        x = cx + i * .32
        G.face(z, "Cloth", [(x, cy, z0 + H + rr + 1.4 - i * .05), (x + .32, cy, z0 + H + rr + 1.35 - i * .05), (x + .32, cy, z0 + H + rr + .8 + i * .04), (x, cy, z0 + H + rr + .75 + i * .04)], lin(C["cloth"][0]), [(.2, i / 5), (.2, (i + 1) / 5)] * 1 + [(.2, (i + 1) / 5), (.2, i / 5)])
    # door frame, balcony
    fd, dw = .10 * U, DIM["door_width"]
    y = L["y_d"]
    for s in (-1, 1):
        a, b = sorted((cx + s * dw / 2, cx + s * L["vw"] / 2))
        G.full(z, (a, y - .06, z0), (b, y + fd, z0 + vh), vary(C["timber"]))
    G.full(z, (cx - dw / 2, y - .06, z0 + D), (cx + dw / 2, y + fd, z0 + vh), vary(C["timber"]))
    for i in range(9):
        a0, a1 = pi * i / 9, pi * (i + 1) / 9
        f = lambda a, r: (cx + r * math.cos(a), z0 + vh - .1 + r * .75 * math.sin(a))
        (x0, zz0), (x1, zz1), (x2, zz2), (x3, zz3) = f(a0, .78), f(a1, .78), f(a1, 1.12), f(a0, 1.12)
        G.solid(z, "Solid", [(x0, y - .12, zz0), (x3, y - .12, zz3), (x2, y - .12, zz2), (x1, y - .12, zz1)], [(x0, y, zz0), (x3, y, zz3), (x2, y, zz2), (x1, y, zz1)], vary(C["stone"], .15), skip_bottom=False)
    for s in (-1, 1):
        lx = cx + s * 1.25
        G.full(z, (lx - .05, y - .4, z0 + 2.15), (lx + .05, y + .05, z0 + 2.2), lin(C["iron"]))
        G.solid(z, "Glass", [(lx - .09, y - .42, z0 + 1.8), (lx + .09, y - .42, z0 + 1.8), (lx + .09, y - .24, z0 + 1.8), (lx - .09, y - .24, z0 + 1.8)], [(lx - .12, y - .45, z0 + 2.1), (lx + .12, y - .45, z0 + 2.1), (lx + .12, y - .21, z0 + 2.1), (lx - .12, y - .21, z0 + 2.1)], lin(C["glass"]))
        LAMPS.append((round(lx, 2), round(y - .33, 2), round(z0 + 2, 2)))
    bx, by = 2 * U, y - 1.5 * U
    k = 12
    for i in range(k):
        a, b = cx - bx + 2 * bx * i / k, cx - bx + 2 * bx * (i + 1) / k
        G.full(z, (a + .008, by, bal - .12), (b - .008, y + (.5 if abs((a + b) / 2 - cx) < .6 else .02), bal), vary(C["wood"], .12))
    for x in (-1.6, -.55, .55, 1.6):
        G.full(z, (cx + x - .09, by + .05, bal - .32), (cx + x + .09, y + .05, bal - .12), vary(C["timber"]))
        G.beam(z, (cx + x, by + .3, bal - .3), (cx + x, y + .02, bal - 1.5), .14, vary(C["timber"]))
    for (x0, y0, x1, y1) in ((cx - bx + .06, by + .06, cx + bx - .06, by + .06), (cx - bx + .06, by + .06, cx - bx + .06, y), (cx + bx - .06, by + .06, cx + bx - .06, y)):
        for zz in (L["rail"], .12):
            G.beam(z, (x0, y0, bal + zz - .05), (x1, y1, bal + zz - .05), .1, vary(C["timber"]))
        c = max(3, round(math.hypot(x1 - x0, y1 - y0) / .22))
        for i in range(c + 1):
            t = i / c
            G.box(z, (x0 + (x1 - x0) * t - .025, y0 + (y1 - y0) * t - .025, bal + .05), (x0 + (x1 - x0) * t + .025, y0 + (y1 - y0) * t + .025, bal + L["rail"] - .08), vary(C["timber_l"]))
    # interior: flagstone floor, wooden spiral with posts, top room planks, loom, shelves, rug
    fl = Ri * math.cos(half)
    for i in range(-10, 10):
        for j in range(-10, 10):
            x, yy = (i + .5 * (j % 2)) * .5, j * .5
            if math.hypot(x + .25, yy + .25) < fl - .28:
                G.face(z, "Solid", [(cx + x + .01, cy + yy + .01, z0 + .004), (cx + x + .49, cy + yy + .01, z0 + .004), (cx + x + .49, cy + yy + .49, z0 + .004), (cx + x + .01, cy + yy + .49, z0 + .004)], vary(C["cobble"], .1))
    rin, rout, th0, da, ns, ir = (L[k] for k in ("r_in", "r_out", "th0", "da", "ns", "ir"))
    rail = L["rail"]
    for k in range(ns):
        a0, a1 = th0 + k * da, th0 + (k + 1) * da
        zt = z0 + (k + 1) * ir
        zb = z0 if zt - z0 < 2.3 else zt - .09
        c = vary(C["wood"], .1)
        rz = fl + .06
        G.solid(z, "Solid", [pol(rin, a0, zb), pol(rz, a0, zb), pol(rz, a1 + .01, zb), pol(rin, a1 + .01, zb)], [pol(rin, a0, zt), pol(rz, a0, zt), pol(rz, a1 + .01, zt), pol(rin, a1 + .01, zt)], c, skip_bottom=False)
        am = (a0 + a1) / 2
        p = pol(rin - .04, am, zt)
        G.beam(z, p, (p[0], p[1], zt + rail - ir / 2), .035, vary(C["timber_l"]))
        q0, q1 = pol(rin - .04, a0, zt - ir + rail), pol(rin - .04, a1, zt + rail)
        G.beam(z, q0, q1, .08, lin(C["timber"]))
        s0, s1 = pol(rin - .04, a0, zt - ir - .12), pol(rin - .04, a1, zt - .12)
        G.beam(z, s0, s1, .16, lin(C["timber"]))
    op0, th1 = L["op0"], L["th1"]
    pl = .3
    m = int(fl / pl) + 1
    for i in range(-m, m):   # planks clipped by the stair opening, tested per small cell
        run = None
        N = 60
        for j in range(N + 1):
            yy = -fl + 2 * fl * j / N
            x = i * pl + pl / 2
            rad = math.hypot(x, yy)
            a = math.atan2(yy, x)
            in_open = rad > rin and ((a - op0) % (2 * pi)) < (th1 - op0)
            solid = rad < fl - .05 and not in_open and j < N
            if solid and run is None: run = yy
            if not solid and run is not None:
                G.full(z, (cx + i * pl + .006, cy + run, bal - .1), (cx + (i + 1) * pl - .006, cy + yy, bal + .003), vary(C["wood"], .12)); run = None
    for i in range(24):   # floor underside + trim along the opening
        a0, a1 = 2 * pi * i / 24, 2 * pi * (i + 1) / 24
    nn = 14
    for i in range(nn):
        a0, a1 = op0 + (th1 - op0) * i / nn, op0 + (th1 - op0) * (i + 1) / nn
        G.beam(z, pol(rin - .04, a0, bal + rail - .04), pol(rin - .04, a1, bal + rail - .04), .08, lin(C["timber"]))
        G.beam(z, pol(rin - .04, a0, bal - .1), pol(rin - .04, a1, bal - .1), .2, lin(C["timber"]))
        G.beam(z, pol(rin - .04, a0, bal), pol(rin - .04, a0, bal + rail), .04, vary(C["timber_l"]))
    G.beam(z, pol(rin - .04, op0 - .01, bal + rail - .04), pol(fl, op0 - .01, bal + rail - .04), .08, lin(C["timber"]))
    G.beam(z, pol(rin - .04, op0 - .01, bal - .1), pol(fl, op0 - .01, bal - .1), .2, lin(C["timber"]))
    for i in range(6):
        G.beam(z, pol(rin + (fl - rin) * i / 6, op0 - .01, bal), pol(rin + (fl - rin) * i / 6, op0 - .01, bal + rail), .04, vary(C["timber_l"]))
    for i in range(8):   # ceiling beams
        a = 2 * pi * i / 8
        G.beam(z, pol(fl, a, z0 + H - .9), pol(.15, a, z0 + H - .15), .16, vary(C["timber"]))
    for i in range(18):  # rug
        a0, a1 = 2 * pi * i / 18, 2 * pi * (i + 1) / 18
        for j, rr_ in enumerate((0, .45, .8, 1.1, 1.4)):
            if j == 4: break
            rb = (0, .45, .8, 1.1, 1.4)[j + 1]
            G.face(z, "Solid", ([pol(rr_, a0, bal + .012)] if rr_ == 0 else [pol(rr_, a1, bal + .012), pol(rr_, a0, bal + .012)]) + [pol(rb, a0, bal + .012), pol(rb, a1, bal + .012)], lin(C["cloth"][(1, 0, 4, 2)[j]]))
    lx, ly = L["loom"]
    G.push(T(lx, ly, bal))
    tb = C["timber"]
    for sx in (-.92, .92):
        for sy in (-.38, .38):
            G.box(z, (sx - .06, sy - .06, 0), (sx + .06, sy + .06, 1.9 if sy > 0 else 1.05), vary(tb))
        for zz in (.35, .98):
            G.full(z, (sx - .05, -.4, zz - .05), (sx + .05, .4, zz + .05), vary(tb))
    for sy, zz in ((-.38, .95), (.38, 1.0), (.38, 1.82)):
        G.beam(z, (-.95, sy, zz), (.95, sy, zz), .1, vary(C["timber_l"]))
    for i in range(46):     # warp threads
        x = -.8 + 1.6 * i / 45
        G.beam(z, (x, -.33, 1.0), (x, .33, 1.86), .008, lin("#f3ead6"))
    G.full(z, (-.8, -.85, .42), (.8, -.55, .48), vary(C["wood"]))
    for sx in (-.7, .7): G.box(z, (sx - .05, -.8, 0), (sx + .05, -.6, .42), vary(tb))
    G.pop()
    for k in (8, 10, 11, 13):   # thread shelves on the wall
        a = ang0 + half * (2 * k + 1)
        G.push(Matrix.Translation((cx, cy, bal)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((fl - .02, 0, 0)))
        for zz in ((.6, 1.0) if k in (8, 10, 11) else (.6,)):
            G.full(z, (-.28, -.5, zz - .04), (0, .5, zz), vary(C["wood"]))
            for i in range(6):
                G.cyl(z, (-.15, -.4 + i * .16), .06, .06, zz, zz + .2, 6, lin(R_.choice(C["cloth"])))
        G.pop()


def door_leaf(L):
    """Separate object with its origin on the hinge, like the greybox leaf."""
    G2 = Geo()
    w, t, h = DIM["door_width"] + .04 * U, DIM["door_leaf_thickness"], D + .02 * U
    for i in range(6):
        a, b = w * i / 6, w * (i + 1) / 6
        G2.full("X", (a + .005, .005, .01), (b - .005, t - .005, h), vary("#3f6f73", .1))
    for zz in (.35, 1.75):
        G2.full("X", (0, 0, zz), (w * .82, t, zz + .1), lin(C["iron"]))
    G2.full("X", (w - .16, -.05, 1.0), (w - .1, t + .05, 1.06), lin("#c9a24a"))
    for i in range(3):   # spindle emblem
        z0 = 1.2 + i * .1
        r = (.05, .13, .05)[i]
        G2.full("X", (w / 2 - r, -.004, z0), (w / 2 + r, t + .004, z0 + .09), lin("#e39b2d"))
    return G2


def wheel():
    G2 = Geo()
    r, w, n = 2.2, .9, 12
    for s in (-w / 2, w / 2):
        for i in range(n):
            a0, a1 = 2 * pi * i / n, 2 * pi * (i + 1) / n
            G2.beam("X", (s, r * math.cos(a0), r * math.sin(a0)), (s, r * math.cos(a1), r * math.sin(a1)), .16, vary(C["timber_l"]))
            if i % 2 == 0:
                G2.beam("X", (s, 0, 0), (s, r * math.cos(a0), r * math.sin(a0)), .12, vary(C["timber"]))
    for i in range(n):
        a = 2 * pi * i / n
        G2.push(Matrix.Rotation(a, 4, "X"))
        G2.full("X", (-w / 2, r - .28, -.03), (w / 2, r + .25, .03), vary(C["wood"]))
        G2.pop()
    G2.beam("X", (-w / 2 - 1.6, 0, 0), (w / 2 + .1, 0, 0), .22, lin(C["iron"]))
    return G2


def boat():
    G2 = Geo()
    prof = [(-1.7, .12, .5), (-1.1, .5, .38), (0, .62, .34), (1.1, .5, .38), (1.8, .06, .58)]
    for (x0, w0, h0), (x1, w1, h1) in zip(prof, prof[1:]):
        for s in (-1, 1):
            lo0, lo1, hi0, hi1 = (x0, s * w0 * .55, -.12), (x1, s * w1 * .55, -.12), (x0, s * w0, h0), (x1, s * w1, h1)
            c = vary(C["wood"])
            for q in ([lo0, lo1, hi1, hi0], [hi0, hi1, lo1, lo0]):
                G2.face("X", "Solid", q, c)
        G2.face("X", "Solid", [(x0, -w0 * .55, -.05), (x1, -w1 * .55, -.05), (x1, w1 * .55, -.05), (x0, w0 * .55, -.05)], vary(C["timber_l"]))
    for x in (-.7, .5):
        G2.full("X", (x - .12, -.55, .2), (x + .12, .55, .25), vary(C["wood"]))
    for i, c in enumerate((0, 1, 2, 4)):
        G2.full("X", (-.35 + i * .2, -.3, -.02), (-.18 + i * .2, .3, .18), lin(C["cloth"][c]))
    return G2


# ------------------------------------------------------------------ AO bake + objects

def ao_bvh():
    v, f = [], []
    for (zone, m), b in G.d.items():
        if m in ("Water", "Cloth", "Glass"):
            continue
        o = len(v)
        v += b["v"]
        f += [tuple(i + o for i in q) for q in b["f"]]
    return BVHTree.FromPolygons(v, f)


HEMI = []
for i in range(9):
    zz = 1 - (i + .5) / 9 * .92
    a = i * 2.39996
    HEMI.append(Vector((math.cos(a) * math.sqrt(1 - zz * zz), math.sin(a) * math.sqrt(1 - zz * zz), zz)))


def make_mesh(name, b, m, bvh, coll, origin=None):
    me = bpy.data.meshes.new(name)
    o = Vector(origin or (0, 0, 0))
    me.from_pydata([p - o for p in b["v"]], [], b["f"])
    me.update()
    col = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    uv = me.uv_layers.new(name="UVMap") if m in ("Foliage", "Cloth") else None
    cache = {}
    data = [1.0] * (len(me.loops) * 4)
    uvd = [0.0] * (len(me.loops) * 2)
    for fi, p in enumerate(me.polygons):
        n = p.normal
        c = b["c"][fi]
        q = n.to_track_quat("Z", "Y")
        for k, li in enumerate(p.loop_indices):
            ao = 1.0
            if bvh and m in ("Solid", "Ground", "Foliage"):
                w = b["v"][b["f"][fi][k]]
                ctr = p.center + o
                key = (round(w.x, 2), round(w.y, 2), round(w.z, 2), round(n.x, 1), round(n.y, 1), round(n.z, 1))
                ao = cache.get(key)
                if ao is None:
                    if m == "Ground" and (abs(w.x) > 40 or w.y > 90 or w.y < -72):
                        ao = 1.0
                    else:
                        s = w.lerp(ctr, .12) + n * .03
                        occ = 0
                        reach = 2.4 if m != "Foliage" else 1.2
                        for h in HEMI:
                            r = bvh.ray_cast(s, q @ h, reach)
                            if r[0] is not None:
                                occ += 1 - r[3] / reach * .8
                        ao = 1 - .78 * occ / len(HEMI)
                    cache[key] = ao
            data[li * 4:li * 4 + 3] = [c[0] * ao, c[1] * ao, c[2] * ao]
            if uv:
                u_, w_ = b["uv"][fi][k]
                uvd[li * 2:li * 2 + 2] = (u_ % 1.0 if m == "Foliage" else u_, 1 - w_)  # glTF flips v
    col.data.foreach_set("color", data)
    if uv:
        uv.data.foreach_set("uv", uvd)
    ob = bpy.data.objects.new(name, me)
    ob.location = o
    coll.objects.link(ob)
    me.materials.append(material(m))
    ob["role"], ob["provenance"], ob["zone"] = "visual", "designed", name.split("_")[0]
    return ob


MAT = {}


def material(k):
    if k in MAT:
        return MAT[k]
    m = bpy.data.materials.new("GB_" + k)
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    a = nt.nodes.new("ShaderNodeVertexColor")
    a.layer_name = "Col"
    nt.links.new(a.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = {"Water": .12, "Glass": .2}.get(k, .9)
    m.use_backface_culling = k not in ("Cloth", "Foliage", "Water")
    if k == "Glass":
        b.inputs["Emission Color"].default_value = (*lin(C["glass"]), 1)
        b.inputs["Emission Strength"].default_value = .6
    MAT[k] = m
    return m


def export(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_extras=True,
                              export_animations=False, export_vertex_color="MATERIAL")


def main():
    global G
    b, L = gb.build_world()
    bpy.context.view_layer.update()
    issues = gb.validate(L)["issues"]
    assert not issues, issues
    # drop greybox visuals, keep collision + bookmarks
    for zc in gb.ZONES:
        for o in list(bpy.data.collections[zc].objects):
            bpy.data.objects.remove(o)
    village(L)
    bridge(L)
    g, dpath = terrain(L)
    forest(L, g, dpath)
    tower(L)
    # mountains
    for (x, y, h, w) in [(-150, 235, 70, 150), (-40, 260, 105, 170), (75, 240, 82, 150), (185, 220, 60, 140), (-235, 120, 60, 130), (240, 90, 66, 130), (-230, -70, 52, 130), (235, -60, 58, 130), (-90, -215, 50, 150), (80, -220, 62, 160)]:
        n = 9
        cx_ = Vector((x, y))
        to = (-cx_).normalized(); si = Vector((-to.y, to.x))
        off = R_.uniform(0, 50)
        ridge = [(cx_ + si * w * (i / n - .5), h * (1 - abs(i / n - .5) * 2) ** .9 * (1 + .25 * noise.noise(Vector((i * .9, off, 0))))) for i in range(n + 1)]
        for i in range(n):
            (p, hp), (q, hq) = ridge[i], ridge[i + 1]
            fp, fq = p + to * 45, q + to * 45
            snow = lambda hh: lin("#e8edf2") if hh > h * .72 else lin("#7f93a6", R_.uniform(.9, 1.1))
            mp, mq = p.lerp(fp, .4), q.lerp(fq, .4)
            G.face("Vista", "Ground", [(*fp, -6), (*fq, -6), (*mq, hq * .55), (*mp, hp * .55)][::-1], lin("#6f8a80", R_.uniform(.92, 1.08)))
            G.face("Vista", "Ground", [(*mp, hp * .55), (*mq, hq * .55), (*q, hq), (*p, hp)][::-1], snow((hp + hq) / 2))
    print("faces:", {k: len(v["f"]) for k, v in G.d.items()}, flush=True)
    bvh = ao_bvh()
    out = {}
    for (zone, m), bk in G.d.items():
        out.setdefault(zone, []).append(make_mesh(f"{zone}_{m}", bk, m, bvh if zone != "Vista" else None, bpy.data.collections[zone]))
    main_G = G
    parts = [("Tower", "Tower_DoorLeaf", door_leaf(L), L["hinge"], 0), ("Village", "Village_MillWheel", wheel(), None, 0), ("Forest", "Forest_Boat", boat(), None, 0)]
    mx = (-19.5 * U, -12.5 * U)
    pos = {"Village_MillWheel": (mx[0] + .2, -L["S"] / 2 + .9, L["water"] + 1.55), "Forest_Boat": (8.6, L["S"] / 2 - 1.6, L["water"] + .12)}
    for zone, name, g2, org, _ in parts:
        bk = list(g2.d.values())[0]
        ob = make_mesh(name, bk, "Solid", None, bpy.data.collections[zone])
        ob.location = org or pos[name]
        out[zone].append(ob)
    gb.set_door_props(bpy.data.objects["Tower_DoorLeaf"])
    d = os.path.join(gb.EXPORTS, "dressed")
    os.makedirs(d, exist_ok=True)
    for zone, objs in out.items():
        export(objs, os.path.join(d, zone + ".glb"))
        print(zone, round(os.path.getsize(os.path.join(d, zone + ".glb")) / 1e6, 2), "MB", flush=True)
    # scatter for instanced grass/flowers in the web app
    sc = []
    while len(sc) < 5200:
        near = R_.random() < .8
        x, y = (R_.uniform(-14, 22), R_.uniform(L["S"] / 2 + .4, L["sy1"] + L["pd"] + 2)) if near else (R_.uniform(-28, 32), R_.uniform(8, 82))
        if y < L["sy1"] and dpath(x, y) < L["pw2"] + .25: continue
        if y > L["sy0"] - .4 and abs(x - L["sx_c"]) < L["pw2"] + .5 and y < L["y_d"]: continue
        if abs(y - L["sy1"]) < .5 or math.hypot(x - L["cx"], y - L["cy"]) < L["R"] + .25: continue
        zz = g.height(x, y, "P" if y > L["sy1"] else "F")
        kind = 0 if R_.random() < .82 else 1
        if noise.noise(Vector((x * .2, y * .2, 5))) < -.25 and kind == 0: continue
        sc.append([round(x, 2), round(y, 2), round(zz - .03, 3), round(R_.uniform(0, 6.28), 2), round(R_.uniform(.7, 1.4), 2), kind])
    web = os.path.join(gb.ROOT, "web", "data")
    os.makedirs(web, exist_ok=True)
    json.dump(sc, open(os.path.join(web, "scatter.json"), "w"), separators=(",", ":"))
    J = {k: L[k] for k in ("U", "D", "S", "W", "VW", "y_south", "y_plaza0", "y_plaza1", "y_prom", "P", "sx_c", "sy0", "sy1", "sz0", "z_top", "n_steps", "gw2", "pw2", "pd", "cx", "cy", "z0", "y_d", "R", "Ri", "H", "bal", "r_in", "r_out", "r_walk", "th0", "th1", "op0", "da", "ns", "ir", "hinge", "loom", "fountain", "water", "rail", "route")}
    J["pivots"] = {k: [round(c, 4) for c in v] for k, v in pos.items()}
    J["eye"], J["lamps"], J["trunks"] = DIM["eye_height"], LAMPS, TRUNKS
    J["start"] = [0, L["y_south"] + .5 * U, 0]
    json.dump(J, open(os.path.join(web, "layout.json"), "w"), indent=1)
    if "--render" in gb.ARGS:
        gb.setup_render()
        for i, o in enumerate(bpy.data.collections["Review_Bookmarks"].objects):
            o.hide_render = False
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(gb.BLENDER_DIR, "WorldDressed.blend"), compress=True)
    if "--render" in gb.ARGS:
        gb.RENDERS = os.path.join(gb.REVIEW, "renders_dressed")
        s = bpy.context.scene
        s.cycles.samples = 12
        s.render.resolution_x, s.render.resolution_y = 960, 540
        gb.render_views()


if __name__ == "__main__":
    main()
