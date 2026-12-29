"""Weaver's Valley greybox builder (design v2, step 0 + step 1).

Run with Blender:
    blender -b -P tools/build_greybox.py
or with the `bpy` pip module:
    python tools/build_greybox.py

It reads review/dimensions.csv (the single scale table, anchored on door height),
then builds and writes:
    blender/AxisTest.blend + exports/AxisTest.glb     step 0: axis/unit/hinge test asset
    blender/World.blend                               step 1: route greybox + separate collision
    exports/<Zone>.glb, exports/<Zone>_COL.glb        visual and collision exported separately
    review/route-check.md, review/route-profile.csv   automatic route checks (Blender side)
    review/bookmarks.csv                              eye-level review cameras
    review/renders/*.png                              preview renders (skip with --no-render)

Blender convention (design v2 section 3): 1 unit = 1 m, +Z up, +Y = from bridge toward
the tower, world origin = top centre of the bridge deck.
"""

import csv
import math
import os
import random
import sys

import bpy  # must come before bmesh/mathutils when bpy is a pip module
import bmesh
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REVIEW = os.path.join(ROOT, "review")
EXPORTS = os.path.join(ROOT, "exports")
BLENDER_DIR = os.path.join(ROOT, "blender")
RENDERS = os.path.join(REVIEW, "renders")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
DO_RENDER = "--no-render" not in ARGS

ZONES = ("Village", "Forest", "Tower", "Vista")


# --------------------------------------------------------------------------- scale table

def load_dimensions(path):
    """Read the scale table. Rows with basis=door are door_ratio x door_height; the
    value column of those rows is rewritten so the table always shows real metres."""
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    door = next(float(r["value"]) for r in rows if r["key"] == "door_height")
    dims = {}
    changed = False
    for r in rows:
        if r["basis"] == "door":
            v = round(float(r["door_ratio"]) * door, 4)
            if abs(v - float(r["value"])) > 1e-4:
                changed = True
            r["value"] = f"{v:g}"
        elif r["basis"] == "anchor":
            r["door_ratio"] = "1.000000"
        dims[r["key"]] = float(r["value"])
    if changed:
        with open(path, "w", newline="", encoding="utf-8-sig") as f:
            w = csv.DictWriter(f, fieldnames=["key", "basis", "door_ratio", "value", "unit", "note"])
            w.writeheader()
            w.writerows(rows)
        print("dimensions.csv: value column of door-based rows updated from door_ratio")
    return dims


DIM = load_dimensions(os.path.join(REVIEW, "dimensions.csv"))
D = DIM["door_height"]
U = D / 2.1  # layout coordinates below were authored at D = 2.1 m and scale with D


# --------------------------------------------------------------------------- scene helpers

MATS = {}
PALETTE = {
    "floor": (0.62, 0.62, 0.60, 1), "path": (0.78, 0.70, 0.52, 1), "wall": (0.45, 0.45, 0.48, 1),
    "house": (0.82, 0.80, 0.76, 1), "roof": (0.55, 0.30, 0.25, 1), "tower": (0.70, 0.72, 0.78, 1),
    "door": (0.95, 0.55, 0.10, 1), "frame": (0.35, 0.22, 0.12, 1), "rail": (0.30, 0.30, 0.32, 1),
    "water": (0.20, 0.40, 0.65, 1), "tree": (0.22, 0.45, 0.25, 1), "trunk": (0.35, 0.25, 0.15, 1),
    "vista": (0.55, 0.62, 0.72, 1), "ref": (0.95, 0.95, 0.20, 1),
    "axis_x": (0.9, 0.1, 0.1, 1), "axis_y": (0.1, 0.8, 0.1, 1), "axis_z": (0.1, 0.3, 0.95, 1),
    "collision": (1.0, 0.0, 0.8, 1),
}


def mat(key):
    if key in MATS:
        return MATS[key]
    m = bpy.data.materials.new("GB_" + key)
    col = PALETTE[key]
    m.diffuse_color = col
    m.use_backface_culling = False
    if bpy.app.version < (5, 0, 0):
        m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF") if m.node_tree else None
    if bsdf:
        bsdf.inputs["Base Color"].default_value = col
        bsdf.inputs["Roughness"].default_value = 0.8
    if key == "collision":
        nt = m.node_tree
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        mix = nt.nodes.new("ShaderNodeMixShader")
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = col
        em.inputs["Strength"].default_value = 1.0
        mix.inputs["Fac"].default_value = 0.45
        nt.links.new(tr.outputs[0], mix.inputs[1])
        nt.links.new(em.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], out.inputs["Surface"])
    MATS[key] = m
    return m


def collection(name, parent=None):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    p = parent or bpy.context.scene.collection
    if c.name not in [x.name for x in p.children]:
        p.children.link(c)
    return c


def mesh_object(name, verts, faces, coll, mat_key, origin=(0, 0, 0), **props):
    """Create a mesh object. verts are world coordinates; the object origin is set to
    `origin` (so the stored mesh is local to it)."""
    o = Vector(origin)
    me = bpy.data.meshes.new(name)
    me.from_pydata([Vector(v) - o for v in verts], [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.update()
    ob = bpy.data.objects.new(name, me)
    ob.location = o
    coll.objects.link(ob)
    me.materials.append(mat(mat_key))
    for k, v in props.items():
        ob[k] = v
    return ob


def prism_geom(bottom, top):
    """Closed solid from two rings of 3D points (same count, CCW seen from above)."""
    n = len(bottom)
    verts = list(bottom) + list(top)
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    return verts, faces


def prism_xy(poly, z0, z1):
    return prism_geom([(x, y, z0) for x, y in poly], [(x, y, z1) for x, y in poly])


def box_geom(mn, mx):
    (x0, y0, z0), (x1, y1, z1) = mn, mx
    return prism_xy([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1)


def merge(parts):
    verts, faces = [], []
    for v, f in parts:
        off = len(verts)
        verts += list(v)
        faces += [tuple(i + off for i in face) for face in f]
    return verts, faces


def clip(poly, a, b, c):
    """Sutherland-Hodgman: keep the part of convex polygon with a*x + b*y <= c."""
    out = []
    n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        fp, fq = a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c
        if fp <= 0:
            out.append(p)
        if fp * fq < 0:
            t = fp / (fp - fq)
            out.append((p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])))
    return out


class Builder:
    """Puts each piece in <Zone> (visual) and, when it should block or carry the
    player, an identical-or-simplified convex copy in <Zone>_COL named UCX_..."""

    def __init__(self):
        self.vis = {z: collection(z) for z in ZONES}
        self.col = {z: collection(z + "_COL") for z in ZONES if z != "Vista"}
        self.counter = {}

    def add(self, zone, name, geom, mat_key, collide=True, walk="none", col_geom=None, origin=(0, 0, 0)):
        ob = mesh_object(f"{zone}_{name}", *geom, self.vis[zone], mat_key, origin=origin,
                         zone=zone, provenance="designed", role="visual", walk_kind=walk)
        if collide:
            self.add_col(zone, name, col_geom or geom, walk, origin=origin)
        return ob

    def add_col(self, zone, name, geom, walk="block", origin=(0, 0, 0)):
        key = f"{zone}_{name}"
        i = self.counter.get(key, 0)
        self.counter[key] = i + 1
        ob = mesh_object(f"UCX_{key}_{i:02d}", *geom, self.col[zone], "collision", origin=origin,
                         zone=zone, provenance="designed", role="collision", walk_kind=walk)
        ob.display_type = "WIRE"
        ob.hide_render = True
        return ob


# --------------------------------------------------------------------------- door (shared by test + world)

def door_leaf_geom(hinge):
    """Leaf slightly wider/taller than the clear opening so it laps the frame.
    Origin = hinge line at threshold level; leaf runs +X from the hinge, thickness +Y.
    Opening = +90 deg about +Z (swings toward +Y, i.e. inward into the tower)."""
    lap = 0.02 * U
    w = DIM["door_width"] + 2 * lap
    t = DIM["door_leaf_thickness"]
    hx, hy, hz = hinge
    return box_geom((hx, hy, hz + 0.01), (hx + w, hy + t, hz + D + lap))


def set_door_props(ob):
    ob["hinge_axis"] = "+Z (Blender)"
    ob["open_angle_deg"] = 90.0
    ob["open_direction"] = "inward (+Y, into tower)"


def key_door_anim(ob, frames=(1, 30)):
    ob.rotation_mode = "XYZ"
    ob.rotation_euler = (0, 0, 0)
    ob.keyframe_insert("rotation_euler", frame=frames[0])
    ob.rotation_euler = (0, 0, math.radians(90))
    ob.keyframe_insert("rotation_euler", frame=frames[1])
    ob.rotation_euler = (0, 0, 0)


# --------------------------------------------------------------------------- step 0: axis test

def build_axis_test():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_units()
    coll = collection("AxisTest")
    hw = DIM["door_width"] / 2 + 0.02 * U
    # door leaf: hinge at world origin-ish so the GLB node translation is easy to read
    hinge = (-hw, 0.0, 0.0)
    leaf = mesh_object("AxisTest_DoorLeaf", *door_leaf_geom(hinge), coll, "door", origin=hinge,
                       provenance="designed", role="visual")
    set_door_props(leaf)
    key_door_anim(leaf)
    # reference bar: exactly door_height tall, standing on Z=0
    mesh_object("AxisTest_RefBar_DoorHeight", *box_geom((-1.2, -0.05, 0), (-1.1, 0.05, D)), coll, "ref",
                height_m=D, expected_unreal_cm=round(D * 100, 1))
    # axis arrows (1 m) along Blender +X, +Y, +Z; arrowheads make direction unambiguous
    for axis, key in (("X", "axis_x"), ("Y", "axis_y"), ("Z", "axis_z")):
        shaft = box_geom((0, -0.02, -0.02), (0.85, 0.02, 0.02))
        head = prism_geom([(0.85, -0.08, -0.08), (0.85, 0.08, -0.08), (0.85, 0.08, 0.08), (0.85, -0.08, 0.08)],
                          [(1.0, 0, 0)] * 4)
        v, f = merge([shaft, head])
        rot = {"X": Matrix.Identity(3), "Y": Matrix.Rotation(math.radians(90), 3, "Z"),
               "Z": Matrix.Rotation(math.radians(-90), 3, "Y")}[axis]
        base = Vector((-2.5, -1.5, 0.0))
        v = [rot @ Vector(p) + base for p in v]
        mesh_object(f"AxisTest_Arrow_Blender_Pos{axis}", v, f, coll, key, origin=base,
                    meaning=f"Blender +{axis}" + (" = toward tower" if axis == "Y" else ""))
    # 1 m floor tile so units are visible at a glance
    mesh_object("AxisTest_Floor_1m_Grid", *box_geom((-3, -2, -0.02), (1, 2, 0)), coll, "floor")
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = 1, 30
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLENDER_DIR, "AxisTest.blend"))
    export_glb([o for o in coll.objects], os.path.join(EXPORTS, "AxisTest.glb"), animations=True)
    return leaf


# --------------------------------------------------------------------------- step 1: world

def setup_units():
    MATS.clear()  # materials die with read_factory_settings
    s = bpy.context.scene
    s.unit_settings.system = "METRIC"
    s.unit_settings.scale_length = 1.0
    s.unit_settings.length_unit = "METERS"


def ribbon(points, half_w):
    """Left/right edge points (miter joints) for a polyline of (x, y, z) points."""
    L, R = [], []
    n = len(points)
    for i in range(n):
        p = Vector(points[i][:2])
        dirs = []
        if i > 0:
            dirs.append((p - Vector(points[i - 1][:2])).normalized())
        if i < n - 1:
            dirs.append((Vector(points[i + 1][:2]) - p).normalized())
        nrm = [Vector((-d.y, d.x)) for d in dirs]
        m = (nrm[0] + nrm[-1]).normalized()
        k = half_w / m.dot(nrm[0])
        z = points[i][2]
        L.append((*(p + m * k), z))
        R.append((*(p - m * k), z))
    return L, R


def seg_slab(a0, a1, b1, b0, thickness):
    """Slab under the quad a0-a1-b1-b0 (top surface), extruded down by thickness."""
    top = [a0, b0, b1, a1]
    # order CCW seen from above
    cx = sum(p[0] for p in top) / 4
    cy = sum(p[1] for p in top) / 4
    top.sort(key=lambda p: math.atan2(p[1] - cy, p[0] - cx))
    bottom = [(x, y, z - thickness) for x, y, z in top]
    return prism_geom(bottom, top)


def build_world():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_units()
    b = Builder()
    random.seed(7)

    S = DIM["bridge_span"]
    W = DIM["bridge_deck_width"]
    rail = DIM["rail_height"]
    gt = DIM["ground_thickness"]
    A = DIM["alley_width"]
    hd = DIM["house_depth"]
    VW = A / 2 + hd + 3 * U          # village half width (3 m back strip behind houses)
    y_bank_v = -S / 2                # village river bank
    y_south = y_bank_v - DIM["village_length"]
    wall_t = 0.5 * U

    # ---------------- Village
    b.add("Village", "Ground", box_geom((-VW, y_south, -gt), (VW, y_bank_v, 0)), "floor", walk="floor")
    wh = DIM["town_wall_height"]
    b.add("Village", "TownWall_W", box_geom((-VW - wall_t, y_south - wall_t, -gt), (-VW, y_bank_v, wh)), "wall")
    b.add("Village", "TownWall_E", box_geom((VW, y_south - wall_t, -gt), (VW + wall_t, y_bank_v, wh)), "wall")
    b.add("Village", "TownWall_S", box_geom((-VW, y_south - wall_t, -gt), (VW, y_south, wh)), "wall")
    # gate: two pillars + lintel, then side walls that close the gap to the town walls
    y_gate0, y_gate1 = y_south + 0.8 * U, y_south + 1.6 * U
    pw = 0.8 * U
    for side, sx in (("W", -1), ("E", 1)):
        x0, x1 = sorted((sx * A / 2, sx * (A / 2 + pw)))
        b.add("Village", f"Gate_Pillar_{side}", box_geom((x0, y_gate0, 0), (x1, y_gate1, 1.9 * D)), "wall")
        gx0, gx1 = sorted((sx * (A / 2 + pw), sx * VW))
        b.add("Village", f"Gate_SideWall_{side}", box_geom((gx0, y_gate0, 0), (gx1, y_gate1, wh)), "wall")
    b.add("Village", "Gate_Lintel", box_geom((-A / 2 - pw, y_gate0, 1.6 * D), (A / 2 + pw, y_gate1, 1.9 * D)), "wall")

    # houses: terraced rows on both sides of the alley, a plaza in the middle
    y_rows_start = y_gate1
    y_prom = y_bank_v - DIM["promenade_length"]
    mid = (y_rows_start + y_prom) / 2
    y_plaza0, y_plaza1 = mid - DIM["plaza_length"] / 2, mid + DIM["plaza_length"] / 2
    hh, rh = DIM["house_height"], DIM["roof_height"]
    house_i = 0
    for (ya, yb_) in ((y_rows_start, y_plaza0), (y_plaza1, y_prom)):
        n = max(1, int((yb_ - ya) // DIM["house_width_nominal"]))
        w = (yb_ - ya) / n
        for k in range(n):
            y0, y1 = ya + k * w, ya + (k + 1) * w
            for side, sx in (("W", -1), ("E", 1)):
                x0, x1 = sorted((sx * A / 2, sx * (A / 2 + hd)))
                h = hh * (1.0, 1.2, 0.9, 1.1)[house_i % 4]
                house_i += 1
                nm = f"House_{house_i:02d}"
                b.add("Village", nm, box_geom((x0, y0, 0), (x1, y1, h)), "house")
                xm = (x0 + x1) / 2
                roof = prism_geom([(x0 - 0.3, y0, h), (x1 + 0.3, y0, h), (xm, y0, h + rh)],
                                  [(x0 - 0.3, y1, h), (x1 + 0.3, y1, h), (xm, y1, h + rh)])
                b.add("Village", nm + "_Roof", roof, "roof", collide=False)
                # door-sized plate on the alley facade: makes scale readable everywhere
                fx = sx * A / 2
                fx0, fx1 = sorted((fx, fx - sx * 0.03))
                yc = (y0 + y1) / 2
                b.add("Village", nm + "_DoorPlate",
                      box_geom((fx0, yc - DIM["door_width"] / 2, 0), (fx1, yc + DIM["door_width"] / 2, D)),
                      "door", collide=False)
    # bell tower inside the plaza (landmark + common reference point)
    bs = DIM["belltower_size"]
    bx0, by0 = -(A / 2 + hd) + 0.5 * U, (y_plaza0 + y_plaza1) / 2 - bs / 2  # west side: keeps the tower view clear
    bh = DIM["belltower_height"]
    b.add("Village", "BellTower", box_geom((bx0, by0, 0), (bx0 + bs, by0 + bs, bh)), "wall")
    b.add("Village", "BellTower_Roof",
          prism_geom([(bx0, by0, bh), (bx0 + bs, by0, bh), (bx0 + bs, by0 + bs, bh), (bx0, by0 + bs, bh)],
                     [(bx0 + bs / 2, by0 + bs / 2, bh + 2 * bs)] * 4), "roof", collide=False)
    # plaza furniture that blocks the player (kept clear of the route centreline)
    ym = (y_plaza0 + y_plaza1) / 2
    fx_, fr = 5.6 * U, 1.35 * U
    ring = [(fx_ + fr * math.cos(k * math.pi / 4 + math.pi / 8), ym + fr * math.sin(k * math.pi / 4 + math.pi / 8)) for k in range(8)]
    b.add("Village", "Fountain", prism_xy(ring, 0, 0.75), "wall")
    stalls = [(7.2 * U, y_plaza0 + 1.3 * U), (7.2 * U, y_plaza1 - 1.3 * U), (-7.0 * U, y_plaza0 + 1.3 * U)]
    for k, (qx, qy) in enumerate(stalls):
        b.add("Village", f"Stall_{k}", box_geom((qx - 1.2 * U, qy - 0.55 * U, 0), (qx + 1.2 * U, qy + 0.55 * U, 0.95)), "door")
    # riverside parapet, open where the bridge lands
    pt = 0.2 * U
    for side, (x0, x1) in (("W", (-VW, -W / 2)), ("E", (W / 2, VW))):
        b.add("Village", f"RiverParapet_{side}", box_geom((x0, y_bank_v - pt, 0), (x1, y_bank_v, rail)), "rail")

    # ---------------- Forest: bridge, water, path, ground, hills, stairs, plateau
    bt = DIM["bridge_deck_thickness"]
    br = DIM["bridge_bearing"]
    # visual deck stops at the banks (no coplanar faces with the ground); collision overlaps them
    b.add("Forest", "Bridge_Deck", box_geom((-W / 2, -S / 2, -bt), (W / 2, S / 2, 0)), "path", walk="floor",
          col_geom=box_geom((-W / 2, -S / 2 - br, -bt), (W / 2, S / 2 + br, 0)))
    rt = 0.15 * U
    for side, sx in (("W", -1), ("E", 1)):
        x0, x1 = sorted((sx * W / 2, sx * (W / 2 - rt)))
        y0, y1 = -S / 2 - br, S / 2 + br
        ri0, ri1 = x0 + 0.015, x1 - 0.015  # rails inset from posts: no coincident faces
        parts = [box_geom((ri0, y0, rail - 0.08), (ri1, y1, rail)), box_geom((ri0, y0, rail / 2 - 0.04), (ri1, y1, rail / 2 + 0.04))]
        n = int((y1 - y0) // (2 * U))
        for k in range(n + 1):
            py = y0 + k * (y1 - y0) / n
            parts.append(box_geom((x0, max(py - 0.06, y0), 0), (x1, min(py + 0.06, y1), rail - 0.08)))
        b.add("Forest", f"Bridge_Rail_{side}", merge(parts), "rail",
              col_geom=box_geom((x0, y0, 0), (x1, y1, rail)))
    b.add("Forest", "Bridge_Pier", box_geom((-W / 2 + 0.3, -0.6, -gt), (W / 2 - 0.3, 0.6, -bt)), "wall", collide=False)
    wl = DIM["water_level"]
    b.add("Forest", "River_Water", prism_xy([(-40 * U, -S / 2), (40 * U, -S / 2), (40 * U, S / 2), (-40 * U, S / 2)], wl - 0.02, wl),
          "water", collide=False)

    rise = DIM["forest_ramp_rise"]
    y_bank_f = S / 2
    P = [(0, y_bank_f, 0.0), (0, y_bank_f + 15 * U, 0.3 * rise), (7 * U, y_bank_f + 31 * U, 0.65 * rise),
         (7 * U, y_bank_f + 45 * U, rise)]
    # stairs straight on from the last ramp point (+Y)
    n_steps = math.ceil(DIM["stair_rise"] / DIM["stair_riser_max"] - 1e-9)
    riser = DIM["stair_rise"] / n_steps
    tread = DIM["stair_tread"]
    sx_c, sy0, sz0 = P[-1]
    sy1 = sy0 + n_steps * tread
    z_top = sz0 + DIM["stair_rise"]
    ground_pts = P + [(sx_c, sy1, rise)]  # flat landing beside the stairs, at the stair foot level

    pw2 = DIM["forest_path_width"] / 2
    gw2 = DIM["forest_ground_width"] / 2
    gL, gR = ribbon(ground_pts, gw2)
    # ground is split into three strips that share the path edge points, so the walk
    # collision under the path is exactly the visible path surface (also at bends)
    pL, pR = ribbon(ground_pts, pw2)
    path_parts = []
    for i in range(len(P) - 1):
        path_parts.append(seg_slab(pL[i], pL[i + 1], pR[i + 1], pR[i], 0.1))
    b.add("Forest", "Path", merge(path_parts), "path", collide=False)
    lo = lambda p: (p[0], p[1], p[2] - 0.03)
    for i in range(len(ground_pts) - 1):
        strips = {"L": (gL, pL), "R": (pR, gR), "Mid": (pL, pR)}
        vis_parts = []
        for nm, (E1, E2) in strips.items():
            if nm == "Mid" and i < len(P) - 1:
                below = lambda p: (p[0], p[1], p[2] - 0.1)  # fill under the 0.1 m path slab
                vis_parts.append(seg_slab(below(E1[i]), below(E1[i + 1]), below(E2[i + 1]), below(E2[i]), gt - 0.1))
            else:
                vis_parts.append(seg_slab(lo(E1[i]), lo(E1[i + 1]), lo(E2[i + 1]), lo(E2[i]), gt))
        b.add("Forest", f"Ground_{i:02d}", merge(vis_parts), "floor", walk="floor", collide=False)
        for nm, (E1, E2) in strips.items():
            b.add_col("Forest", f"Ground_{i:02d}_{nm}", seg_slab(E1[i], E1[i + 1], E2[i + 1], E2[i], gt), walk="floor")
        # hills: slanted walls along both ground edges
        hh_f = DIM["forest_hill_height"]
        for side, E in (("L", gL), ("R", gR)):
            a0, a1 = Vector(E[i]), Vector(E[i + 1])
            d = (a1 - a0).to_2d().normalized()
            out = Vector((-d.y, d.x)) * (3 * U) * (1 if side == "L" else -1)
            q = [a0, a1, a1 + out.to_3d(), a0 + out.to_3d()]
            bottom = [(p.x, p.y, p.z - gt) for p in q]
            top = [(p.x, p.y, p.z + hh_f) for p in q]
            if side == "R":
                bottom, top = bottom[::-1], top[::-1]
            b.add("Forest", f"Hill_{side}_{i:02d}", prism_geom(bottom, top), "tree")
    # bank parapet on the forest side
    for side, (x0, x1) in (("W", (-gw2, -W / 2)), ("E", (W / 2, gw2))):
        b.add("Forest", f"RiverParapet_{side}", box_geom((x0, y_bank_f, 0), (x1, y_bank_f + pt, rail)), "rail")

    # stairs: box steps for the eye, one smooth ramp for collision (no camera bob in VR)
    steps = []
    for k in range(n_steps):
        steps.append(box_geom((sx_c - pw2, sy0 + k * tread, sz0 - 0.2), (sx_c + pw2, sy1, sz0 + (k + 1) * riser)))
    ramp = prism_geom([(sx_c - pw2, sy0, sz0 - 0.2), (sx_c + pw2, sy0, sz0 - 0.2), (sx_c + pw2, sy1, sz0 - 0.2), (sx_c - pw2, sy1, sz0 - 0.2)],
                      [(sx_c - pw2, sy0, sz0), (sx_c + pw2, sy0, sz0), (sx_c + pw2, sy1, z_top), (sx_c - pw2, sy1, z_top)])
    stair_ob = b.add("Forest", "Stairs", merge(steps), "path", walk="stair", col_geom=ramp)
    stair_ob["step_count"] = n_steps
    stair_ob["riser_m"] = round(riser, 4)
    stair_ob["tread_m"] = tread
    ct = 0.2 * U
    for side, (x0, x1) in (("W", (sx_c - pw2 - ct, sx_c - pw2)), ("E", (sx_c + pw2, sx_c + pw2 + ct))):
        poly = [(x0, sy0, sz0), (x1, sy0, sz0), (x1, sy1, sz0), (x0, sy1, sz0)]
        top = [(x0, sy0, sz0 + rail), (x1, sy0, sz0 + rail), (x1, sy1, z_top + rail), (x0, sy1, z_top + rail)]
        b.add("Forest", f"Stair_Cheek_{side}", prism_geom(poly, top), "rail")

    # plateau the tower stands on
    pd = DIM["tower_plateau_depth"]
    px0, px1 = sx_c - gw2, sx_c + gw2
    b.add("Forest", "Plateau", box_geom((px0, sy1, sz0 - 1.0), (px1, sy1 + pd, z_top)), "floor", walk="floor")
    for side, (x0, x1) in (("W", (px0, sx_c - pw2 - ct)), ("E", (sx_c + pw2 + ct, px1))):
        b.add("Forest", f"Plateau_Parapet_{side}", box_geom((x0, sy1, z_top), (x1, sy1 + pt, z_top + rail)), "rail")
    hh_f = DIM["forest_hill_height"]
    b.add("Forest", "Plateau_Hill_W", box_geom((px0 - 3 * U, sy1, sz0 - gt), (px0, sy1 + pd, z_top + hh_f)), "tree")
    b.add("Forest", "Plateau_Hill_E", box_geom((px1, sy1, sz0 - gt), (px1 + 3 * U, sy1 + pd, z_top + hh_f)), "tree")
    b.add("Forest", "Plateau_Hill_N", box_geom((px0 - 3 * U, sy1 + pd, sz0 - gt), (px1 + 3 * U, sy1 + pd + 3 * U, z_top + hh_f)), "tree")

    # trees (visual only, no collision by design)
    tree_parts = []
    for i in range(len(P) - 1):
        a, c = Vector(P[i]), Vector(P[i + 1])
        seg_len = (c - a).to_2d().length
        d = (c - a).to_2d().normalized()
        nrm = Vector((-d.y, d.x))
        for _ in range(int(seg_len / (2.2 * U))):
            t = random.random()
            side = random.choice((-1, 1))
            off = random.uniform(pw2 + 1.5 * U, gw2 - 1.8 * U)
            base = a.to_2d() + d * seg_len * t + nrm * off * side
            z = a.z + (c.z - a.z) * t - 0.03
            r_t, h_t = 0.2 * U, 2.5 * U
            ring = [(base.x + r_t * math.cos(k * math.pi / 3), base.y + r_t * math.sin(k * math.pi / 3)) for k in range(6)]
            tree_parts.append(prism_xy(ring, z, z + h_t))
            r_c, h_c = random.uniform(1.4, 2.0) * U, random.uniform(4.0, 6.0) * U
            ring = [(base.x + r_c * math.cos(k * math.pi / 4), base.y + r_c * math.sin(k * math.pi / 4), z + h_t * 0.7) for k in range(8)]
            tree_parts.append(prism_geom(ring, [(base.x, base.y, z + h_t * 0.7 + h_c)] * 8))
    b.add("Forest", "Trees", merge(tree_parts), "tree", collide=False)

    # ---------------- Tower
    R = DIM["tower_radius"]
    cx, cy = sx_c, sy1 + pd * 0.55
    z0 = z_top
    H = DIM["tower_height"]
    fw = DIM["door_frame_width"]
    vw = DIM["door_width"] + 2 * fw
    vd = 1.6 * U  # clear depth checked behind the door
    vh = DIM["vestibule_height"]
    nseg = 24
    half = math.pi / nseg
    circle = [(cx + R * math.cos(-math.pi / 2 + half + k * 2 * half), cy + R * math.sin(-math.pi / 2 + half + k * 2 * half))
              for k in range(nseg)]  # flat edge centred on the front (-Y) face
    y_d = cy - R * math.cos(half)
    # hollow tower: 24 convex wall blocks; block 0 faces -Y and has the door + balcony openings
    wt = DIM["tower_wall_thickness"]
    Ri = R - wt
    bal = z0 + DIM["balcony_height"]
    ang0 = -math.pi / 2 - half
    pol = lambda r, a: (cx + r * math.cos(a), cy + r * math.sin(a))
    for k in range(nseg):
        a0, a1 = ang0 + k * 2 * half, ang0 + (k + 1) * 2 * half
        poly = [pol(R, a0), pol(R, a1), pol(Ri, a1), pol(Ri, a0)]
        ox, oy = R * math.sin(half), cy - Ri * math.cos(half)
        if k == 1:            # parallel cheeks beside the openings (block 0 gap)
            poly[3] = (cx + ox, oy)
        elif k == nseg - 1:
            poly[2] = (cx - ox, oy)
        spans = [(z0, z0 + H)] if k else [(z0 + vh, bal - 0.3), (bal + vh, z0 + H)]
        for m, (za, zb) in enumerate(spans):
            b.add("Tower", f"Wall_{k:02d}_{m}", prism_xy(poly, za, zb), "tower")
    b.add("Tower", "Roof", prism_geom([(x, y, z0 + H) for x, y in circle],
                                       [(cx, cy, z0 + H + DIM["tower_roof_height"])] * nseg), "roof", collide=False)
    # balcony, reached through the opening above the door
    bx, byy = 2 * U, y_d - 1.5 * U
    b.add("Tower", "Balcony", box_geom((cx - bx, byy, bal - 0.3), (cx + bx, y_d + wt, bal)), "floor", walk="floor")
    for nm, mn, mx in (("S", (cx - bx, byy), (cx + bx, byy + 0.12)), ("W", (cx - bx, byy), (cx - bx + 0.12, y_d + 0.1)),
                       ("E", (cx + bx - 0.12, byy), (cx + bx, y_d + 0.1))):
        b.add("Tower", f"Balcony_Rail_{nm}", box_geom((*mn, bal), (*mx, bal + rail)), "rail")

    # ---------------- Tower interior: spiral stair along the wall, top room
    sw = DIM["spiral_stair_width"]
    r_out = Ri + 0.1
    r_in = Ri * math.cos(half) - sw
    r_walk = (Ri * math.cos(half) + r_in) / 2
    ns = math.ceil(DIM["balcony_height"] / DIM["stair_riser_max"] - 1e-9)
    ir = DIM["balcony_height"] / ns
    da = tread / r_walk
    th0 = -math.pi / 2 + math.radians(50)
    th1 = th0 + ns * da
    solid_h = 2.3  # low part is solid down to the floor: nothing to wedge under
    def sector(a0, a1, ra, rb, zt0, zt1, zb0, zb1):
        return prism_geom([(*pol(ra, a0), zb0), (*pol(rb, a0), zb0), (*pol(rb, a1), zb1), (*pol(ra, a1), zb1)],
                          [(*pol(ra, a0), zt0), (*pol(rb, a0), zt0), (*pol(rb, a1), zt1), (*pol(ra, a1), zt1)])
    parts = []
    for k in range(ns):
        zt = z0 + (k + 1) * ir
        zb = z0 if zt - z0 < solid_h else zt - ir - 0.2
        parts.append(sector(th0 + k * da, th0 + (k + 1) * da, r_in, r_out, zt, zt, zb, zb))
    ob = b.add("Tower", "Spiral", merge(parts), "path", walk="stair", collide=False)
    ob["step_count"], ob["riser_m"], ob["tread_m"] = ns, round(ir, 4), tread
    rail_parts = []
    grp = 3
    for k in range(0, ns, grp):
        k1 = min(ns, k + grp)
        a0, a1 = th0 + k * da, th0 + k1 * da
        za, zb = z0 + k * ir, z0 + k1 * ir
        lo_ = (z0, z0) if zb - z0 < solid_h else (za - 0.3, zb - 0.3)
        b.add_col("Tower", "Spiral", sector(a0, a1, r_in, r_out, za, zb, *lo_), walk="stair")
        g = sector(a0, a1, r_in - 0.08, r_in, za + rail, zb + rail, za, zb)
        rail_parts.append(g)
        b.add_col("Tower", "SpiralRail", g)
    b.add("Tower", "SpiralRail", merge(rail_parts), "rail", collide=False)
    # top floor: opening above the last part of the stair where headroom would be < D
    head_steps = math.ceil((D + 0.35) / ir)
    op0 = th0 + (ns - head_steps) * da
    full = 2 * math.pi
    n_f = math.ceil((op0 + full - th1) / (2 * half))
    fa = [th1 + (op0 + full - th1) * k / n_f for k in range(n_f + 1)]
    n_o = 5
    oa = [op0 + (th1 - op0) * k / n_o for k in range(1, n_o)]
    disc = [pol(r_in, a) for a in fa + [a + full for a in oa]]
    b.add("Tower", "TopFloor_Disc", prism_xy(disc, bal - 0.25, bal), "floor", walk="floor")
    for k in range(n_f):
        b.add("Tower", f"TopFloor_{k:02d}", prism_xy([pol(r_in, fa[k]), pol(r_out, fa[k]), pol(r_out, fa[k + 1]), pol(r_in, fa[k + 1])], bal - 0.25, bal), "floor", walk="floor")
    oall = [op0] + oa + [th1]
    for k in range(n_o):
        b.add("Tower", f"TopRail_{k}", sector(oall[k], oall[k + 1], r_in - 0.08, r_in, bal + rail, bal + rail, bal, bal), "rail")
    e = 0.08 / r_walk
    b.add("Tower", "TopRail_End", sector(op0 - e, op0, r_in - 0.08, r_out, bal + rail, bal + rail, bal, bal), "rail")
    loom = (cx, cy + 1.6 * U)
    b.add("Tower", "Loom", box_geom((loom[0] - 1.0, loom[1] - 0.45, bal), (loom[0] + 1.0, loom[1] + 0.45, bal + 1.9)), "door")

    # frame (jambs + head) in front of the leaf, leaf behind it with origin on the hinge line
    fd = 0.10 * U
    b.add("Tower", "DoorFrame_JambW", box_geom((cx - vw / 2, y_d, z0), (cx - DIM["door_width"] / 2, y_d + fd, z0 + vh)), "frame")
    b.add("Tower", "DoorFrame_JambE", box_geom((cx + DIM["door_width"] / 2, y_d, z0), (cx + vw / 2, y_d + fd, z0 + vh)), "frame")
    b.add("Tower", "DoorFrame_Head", box_geom((cx - DIM["door_width"] / 2, y_d, z0 + D), (cx + DIM["door_width"] / 2, y_d + fd, z0 + vh)), "frame")
    hinge = (cx - DIM["door_width"] / 2 - 0.02 * U, y_d + fd + 0.005, z0)  # 5 mm gap behind the frame
    leaf_geom = door_leaf_geom(hinge)
    leaf = b.add("Tower", "DoorLeaf", leaf_geom, "door", origin=hinge, walk="door")
    set_door_props(leaf)
    leaf_col = bpy.data.objects[f"UCX_Tower_DoorLeaf_00"]
    for o in (leaf, leaf_col):
        key_door_anim(o)  # Blender preview only; not exported in World GLBs
    hinge_empty = bpy.data.objects.new("Tower_DoorHinge_Marker", None)
    hinge_empty.empty_display_type = "SINGLE_ARROW"
    hinge_empty.empty_display_size = D
    hinge_empty.location = hinge
    b.vis["Tower"].objects.link(hinge_empty)

    # ---------------- Vista: far silhouette cards, no collision
    cards = []
    for k, (x, y, h, w_) in enumerate([(-110, 190, 55, 90), (-30, 220, 80, 110), (50, 200, 65, 100), (130, 185, 45, 80), (-160, 120, 40, 70), (170, 110, 50, 80)]):
        x, y, h, w_ = x * U, y * U, h * U, w_ * U
        cards.append(prism_geom([(x - w_ / 2, y, -5), (x + w_ / 2, y, -5), (x, y, h)],
                                [(x - w_ / 2, y + 0.5, -5), (x + w_ / 2, y + 0.5, -5), (x, y + 0.5, h)]))
    b.add("Vista", "Mountains", merge(cards), "vista", collide=False)

    # ---------------- markers + review bookmarks
    route_end = (cx, y_d - 0.8 * U)
    markers = {
        "PlayerStart": ((0, y_south + 0.5 * U, 0), (0, 1, 0)),
    }
    for nm, (loc, fwd) in markers.items():
        e = bpy.data.objects.new(nm, None)
        e.empty_display_type = "ARROWS"
        e.location = loc
        bpy.context.scene.collection.objects.link(e)
    eye = DIM["eye_height"]
    cams = [
        ("CAM_01_VillageGate", (0, y_south + 0.5 * U, eye), (0, y_plaza0, eye)),
        ("CAM_02_Plaza_TowerView", (0, y_plaza0 + 1, eye), (cx, cy, z0 + H * 0.7)),
        ("CAM_03_BridgeCenter", (0, 0, eye), (P[1][0], P[1][1], P[1][2] + eye)),
        ("CAM_04_ForestBend", (P[2][0], P[2][1] - 3 * U, P[2][2] + eye), (sx_c, sy1, z_top + eye)),
        ("CAM_05_StairFoot", (sx_c, sy0 - 4 * U, sz0 + eye), (cx, y_d, z0 + D * 0.8)),
        ("CAM_07_TopRoom", (cx + 1.2, cy - 2.6, bal + eye), (cx - 0.3, cy + 2, bal + 1.0)),
        ("CAM_08_Balcony", (cx, y_d - 0.9, bal + eye), (0, 0, 0)),
        ("CAM_06_TowerDoor", (cx - 0.5, y_d - 2.5 * U, z0 + eye), (cx, y_d, z0 + D * 0.6)),
    ]
    cam_coll = collection("Review_Bookmarks")
    for nm, loc, target in cams:
        cd = bpy.data.cameras.new(nm)
        cd.lens, cd.sensor_width = 16, 36  # ~97 deg horizontal, close to a VR view
        co = bpy.data.objects.new(nm, cd)
        co.location = loc
        co.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cam_coll.objects.link(co)
    cd = bpy.data.cameras.new("CAM_MAP_Top")
    cd.type = "ORTHO"
    cd.ortho_scale = 150 * U
    co = bpy.data.objects.new("CAM_MAP_Top", cd)
    co.location = (7 * U, (y_south + cy) / 2 + 3, 120)
    co.rotation_euler = (0, 0, math.radians(90))
    cam_coll.objects.link(co)

    route = [(0, y_south + 0.5 * U), (0, y_bank_v), (0, y_bank_f)] + [p[:2] for p in P[1:]] + [(sx_c, sy1), route_end]
    layout = dict(P=P, sy0=sy0, sy1=sy1, z_top=z_top, n_steps=n_steps, riser=riser, y_d=y_d, cx=cx, cy=cy, z0=z0,
                  hinge=hinge, route=route, vw=vw, vd=vd,
                  U=U, D=D, S=S, W=W, VW=VW, y_south=y_south, y_gate0=y_gate0, y_gate1=y_gate1, y_rows_start=y_rows_start,
                  y_plaza0=y_plaza0, y_plaza1=y_plaza1, y_prom=y_prom, sx_c=sx_c, sz0=sz0, gw2=gw2, pw2=pw2, pd=pd,
                  ground_pts=ground_pts, R=R, Ri=Ri, H=H, bal=bal, r_in=r_in, r_out=r_out, r_walk=r_walk, th0=th0,
                  da=da, ns=ns, ir=ir, th1=th1, op0=op0, loom=loom, fountain=(fx_, ym, fr), stalls=stalls,
                  belltower=(bx0, by0, bs, bh), water=wl, rail=rail, vh=vh)
    return b, layout


# --------------------------------------------------------------------------- validation (Blender side)

def bvh_of(objs):
    verts, polys = [], []
    for o in objs:
        m = o.matrix_world
        off = len(verts)
        verts += [m @ v.co for v in o.data.vertices]
        polys += [[i + off for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, polys)


def tagged_bvh(objs):
    """Per-object BVHs so a ray hit can tell which object (and walk_kind) it hit."""
    return [(o, bvh_of([o])) for o in objs]


def ray(tagged, origin, direction, dist=1e4):
    best = None
    for o, t in tagged:
        hit = t.ray_cast(Vector(origin), Vector(direction), dist)
        if hit[0] is not None and (best is None or hit[3] < best[3]):
            best = (hit[0], hit[1], o, hit[3])
    return best


def validate(layout):
    col_objs = [o for o in bpy.data.objects if o.get("role") == "collision"]
    vis_walk = [o for o in bpy.data.objects if o.get("role") == "visual" and o.get("walk_kind") in ("floor", "stair")]
    vis_walk += [bpy.data.objects["Forest_Path"]]
    C = tagged_bvh(col_objs)
    V = tagged_bvh(vis_walk)
    leaf = bpy.data.objects["Tower_DoorLeaf"]
    leaf_col = bpy.data.objects["UCX_Tower_DoorLeaf_00"]
    C_static = [(o, t) for o, t in C if o != leaf_col]

    # sample the route centreline
    pts = layout["route"]
    samples = []
    step = 0.2
    s_acc = 0.0
    for a, c in zip(pts, pts[1:]):
        a, c = Vector(a), Vector(c)
        L = (c - a).length
        n = max(1, int(L / step))
        for k in range(n):
            samples.append((s_acc + L * k / n, a + (c - a) * (k / n)))
        s_acc += L
    samples.append((s_acc, Vector(pts[-1])))

    rows, issues = [], []
    z_prev = 0.0
    max_slope = 0.0
    min_width = (1e9, None)
    min_head = (1e9, None)
    max_dz = 0.0
    max_vis_gap = 0.0
    slope_lim = DIM["walk_slope_max"]
    for i, (s, p) in enumerate(samples):
        h = ray(C_static, (p.x, p.y, z_prev + 2.0), (0, 0, -1), 20)
        if h is None:
            issues.append(f"s={s:.1f} m ({p.x:.1f},{p.y:.1f}): 아래에 충돌 바닥 없음 (공중 구간)")
            rows.append((s, p.x, p.y, "", "", "", "", "", ""))
            continue
        z = h[0].z
        kind = h[2].get("walk_kind")
        hv = ray(V, (p.x, p.y, z + 1.0), (0, 0, -1), 5)
        zv = hv[0].z if hv else None
        if hv and hv[2].get("walk_kind") == "stair":
            kind = "stair"
        if zv is None:
            issues.append(f"s={s:.1f} m: 보이는 바닥 없음 (충돌만 있음)")
        else:
            gap = abs(zv - z)
            tol = DIM["stair_riser_max"] if kind == "stair" else 0.05
            if gap > tol:
                issues.append(f"s={s:.1f} m: 보이는 바닥과 충돌 바닥 차이 {gap:.3f} m (> {tol} m)")
            if kind != "stair":
                max_vis_gap = max(max_vis_gap, gap)
        # direction of travel for the side rays
        j = min(i + 1, len(samples) - 1)
        d = (samples[j][1] - samples[max(j - 1, 0)][1])
        d = d.normalized() if d.length > 1e-6 else Vector((0, 1))
        nrm = Vector((-d.y, d.x, 0))
        width = 0.0
        for zz in (0.3, 1.0, 1.7):
            o = (p.x, p.y, z + zz)
            l_ = ray(C_static, o, nrm, 50)
            r_ = ray(C_static, o, -nrm, 50)
            w = (l_[3] if l_ else 50) + (r_[3] if r_ else 50)
            width = w if zz == 0.3 else min(width, w)
        if width < min_width[0]:
            min_width = (width, s)
        up = ray(C_static, (p.x, p.y, z + 0.05), (0, 0, 1), 50)
        head = up[3] + 0.05 if up else 50
        if head < min_head[0]:
            min_head = (head, s)
        dz = z - z_prev if i else 0.0
        slope = 0.0
        if i:
            ds = s - samples[i - 1][0]
            slope = math.degrees(math.atan2(abs(dz), ds)) if ds > 1e-6 else 0
            on_stair = kind == "stair" or rows[-1][8] == "stair"
            if not on_stair:
                max_slope = max(max_slope, slope)
                if slope > slope_lim + 0.05:
                    issues.append(f"s={s:.1f} m: 경사 {slope:.1f}° > {slope_lim}°")
            if abs(dz) > DIM["stair_riser_max"] + 0.005:
                issues.append(f"s={s:.1f} m: 높이 점프 {dz:.3f} m > 단높이 상한")
            max_dz = max(max_dz, abs(dz))
        rows.append((s, p.x, p.y, z, zv if zv is not None else "", width, head, slope, kind))
        z_prev = z
    if min_width[0] < DIM["alley_min_width"]:
        issues.append(f"최소 통로 폭 {min_width[0]:.2f} m (s={min_width[1]:.1f}) < {DIM['alley_min_width']} m")
    if min_head[0] < D:
        issues.append(f"최소 머리 위 여유 {min_head[0]:.2f} m (s={min_head[1]:.1f}) < 문 높이 {D} m")

    # door checks
    door = {}
    cx, y_d, z0 = layout["cx"], layout["y_d"], layout["z0"]
    hit = ray(C, (cx, y_d - 1.0, z0 + 1.0), (0, 1, 0), 3)
    door["closed_blocks"] = bool(hit and hit[2] == leaf_col)
    jw = ray(C_static, (cx, y_d + 0.05, z0 + 1.0), (-1, 0, 0), 5)
    je = ray(C_static, (cx, y_d + 0.05, z0 + 1.0), (1, 0, 0), 5)
    door["clear_width"] = (jw[3] if jw else 0) + (je[3] if je else 0)
    hd_ = ray(C_static, (cx, y_d + 0.05, z0 + 0.05), (0, 0, 1), 5)
    door["clear_height"] = (hd_[3] + 0.05) if hd_ else 0
    lb = [leaf.matrix_world @ v.co for v in leaf.data.vertices]
    door["leaf_height"] = max(v.z for v in lb) - min(v.z for v in lb)
    door["hinge"] = tuple(round(c, 4) for c in leaf.location)
    leaf.rotation_euler = (0, 0, math.radians(90))
    leaf_col.rotation_euler = (0, 0, math.radians(90))
    bpy.context.view_layer.update()
    open_bvh = bvh_of([leaf_col])
    door["open_overlaps"] = [o.name for o, t in C_static if t.overlap(open_bvh)]
    C_open = C_static + [(leaf_col, open_bvh)]
    lb_open = [leaf.matrix_world @ v.co for v in leaf.data.vertices]
    door["open_leaf_max_y"] = max(v.y for v in lb_open)
    hit = ray(C_open, (cx, y_d - 1.0, z0 + 1.0), (0, 1, 0), 1.0 + layout["vd"] - 0.05)
    door["open_passable"] = hit is None
    leaf.rotation_euler = (0, 0, 0)
    leaf_col.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.update()
    if not door["closed_blocks"]:
        issues.append("닫힌 문이 통로를 막지 않음")
    if not door["open_passable"]:
        issues.append("90° 열린 문 통과 불가")
    if door["open_overlaps"]:
        issues.append(f"열린 문이 충돌체와 겹침: {door['open_overlaps']}")
    if abs(door["clear_width"] - DIM["door_width"]) > 0.005:
        issues.append(f"문 유효 폭 {door['clear_width']:.3f} m != {DIM['door_width']}")
    if abs(door["clear_height"] - D) > 0.005:
        issues.append(f"문 유효 높이 {door['clear_height']:.3f} m != {D}")

    # tower interior: walk the spiral centreline up, then across the top room to the balcony
    L_ = layout
    pol = lambda r, a: (L_["cx"] + r * math.cos(a), L_["cy"] + r * math.sin(a))
    inner = [(L_["cx"], y_d + 1.0), pol(L_["r_walk"], L_["th0"] - 0.25)]
    n_in = L_["ns"] * 2
    inner += [pol(L_["r_walk"], L_["th0"] + (L_["th1"] - L_["th0"]) * k / n_in) for k in range(n_in + 1)]
    inner += [pol(L_["r_walk"], L_["th1"] + 0.25), pol(1.9, L_["th1"] + 0.35), (L_["cx"], L_["cy"] - 2.0), (L_["cx"], y_d - 0.8)]
    zi, head_i, width_i, holes, jump, n_i = z0, 1e9, 1e9, 0, 0.0, 0
    for a, c in zip(inner, inner[1:]):
        a, c = Vector(a), Vector(c)
        m_ = max(1, int((c - a).length / 0.1))
        for k in range(m_):
            q = a + (c - a) * (k / m_)
            h = ray(C_static, (q.x, q.y, zi + 0.6), (0, 0, -1), 3)
            n_i += 1
            if h is None or h[0].z < zi - 0.6:
                holes += 1
                continue
            jump = max(jump, abs(h[0].z - zi))
            zi = h[0].z
            up = ray(C_static, (q.x, q.y, zi + 0.05), (0, 0, 1), 50)
            head_i = min(head_i, up[3] + 0.05 if up else 50)
            d_ = (c - a).normalized()
            o = (q.x, q.y, zi + 0.6)
            l_, r_ = ray(C_static, o, (-d_.y, d_.x, 0), 50), ray(C_static, o, (d_.y, -d_.x, 0), 50)
            width_i = min(width_i, (l_[3] if l_ else 50) + (r_[3] if r_ else 50))
    interior = dict(n=n_i, holes=holes, jump=jump, head=head_i, width=width_i, end_z=zi - z0)
    if holes: issues.append(f"탑 내부 동선에 바닥 없는 곳 {holes}")
    if jump > DIM["stair_riser_max"] + 0.005: issues.append(f"탑 내부 높이 점프 {jump:.3f} m")
    if head_i < D: issues.append(f"탑 내부 머리 위 여유 {head_i:.2f} m < {D} m")
    if width_i < DIM["interior_min_width"]: issues.append(f"탑 내부 최소 폭 {width_i:.2f} m")
    if abs(zi - z0 - DIM["balcony_height"]) > 0.01: issues.append("탑 내부 동선이 발코니 높이에 닿지 않음")

    with open(os.path.join(REVIEW, "route-profile.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["s_m", "x", "y", "z_collision", "z_visual", "width_m", "headroom_m", "slope_deg", "floor_kind"])
        for r in rows:
            w.writerow([f"{v:.3f}" if isinstance(v, float) else v for v in r])
    summary = dict(length=samples[-1][0], max_slope=max_slope, min_width=min_width, min_head=min_head,
                   max_dz=max_dz, max_vis_gap=max_vis_gap, door=door, interior=interior, issues=issues, n=len(samples))
    return summary


# --------------------------------------------------------------------------- export / render / reports

def export_glb(objs, path, animations=False):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                              export_extras=True, export_cameras=False, export_lights=False,
                              export_animations=animations, export_apply=True)
    bpy.ops.object.select_all(action="DESELECT")


def export_zones():
    out = []
    for z in ZONES:
        vis = [o for o in bpy.data.collections[z].objects if o.type == "MESH"]
        export_glb(vis, os.path.join(EXPORTS, f"{z}.glb"))
        out.append((f"{z}.glb", len(vis)))
        if z + "_COL" in bpy.data.collections:
            col = list(bpy.data.collections[z + "_COL"].objects)
            export_glb(col, os.path.join(EXPORTS, f"{z}_COL.glb"))
            out.append((f"{z}_COL.glb", len(col)))
    return out


def setup_render():
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 24
    s.cycles.use_denoising = True
    s.render.resolution_x, s.render.resolution_y = 1280, 720
    s.render.film_transparent = False
    world = bpy.data.worlds.new("Sky")
    world.color = (0.62, 0.74, 0.88)
    if bpy.app.version < (5, 0, 0):
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.62, 0.74, 0.88, 1)
        bg.inputs["Strength"].default_value = 0.8
    s.world = world
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 3.0
    so = bpy.data.objects.new("Sun", sun)
    so.rotation_euler = Euler((math.radians(50), math.radians(10), math.radians(-35)))
    s.collection.objects.link(so)


def render_views():
    os.makedirs(RENDERS, exist_ok=True)
    s = bpy.context.scene
    made = []
    for co in bpy.data.collections["Review_Bookmarks"].objects:
        s.camera = co
        s.render.filepath = os.path.join(RENDERS, co.name + ".png")
        bpy.ops.render.render(write_still=True)
        made.append(co.name + ".png")
    # collision overlay map: collision shown as translucent magenta on top of the visual scene
    for z in ZONES:
        if z + "_COL" in bpy.data.collections:
            for o in bpy.data.collections[z + "_COL"].objects:
                o.hide_render = False
    for o in bpy.data.collections["Vista"].objects:
        o.hide_render = True
    s.camera = bpy.data.objects["CAM_MAP_Top"]
    s.render.filepath = os.path.join(RENDERS, "MAP_Top_Collision.png")
    bpy.ops.render.render(write_still=True)
    made.append("MAP_Top_Collision.png")
    for z in ZONES:
        if z + "_COL" in bpy.data.collections:
            for o in bpy.data.collections[z + "_COL"].objects:
                o.hide_render = True
    for o in bpy.data.collections["Vista"].objects:
        o.hide_render = False
    return made


def write_bookmarks():
    with open(os.path.join(REVIEW, "bookmarks.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["name", "blender_x_m", "blender_y_m", "blender_z_m", "blender_rot_x_deg", "blender_rot_y_deg",
                    "blender_rot_z_deg", "lens_mm", "unreal_location_cm", "unreal_rotation", "note"])
        for co in bpy.data.collections["Review_Bookmarks"].objects:
            r = co.rotation_euler
            w.writerow([co.name, *(f"{c:.3f}" for c in co.location), *(f"{math.degrees(a):.2f}" for a in r),
                        co.data.lens if co.data.type == "PERSP" else "ortho", "", "",
                        "Unreal 값은 axis-test.md 결과(축 매핑) 확정 후 기입"])


def write_report(summary, layout, exports, dims_used):
    s = summary
    d = s["door"]
    ok = not s["issues"]
    L = []
    L.append("# 경로 그레이박스 자동 검사 (Blender 쪽)\n")
    L.append(f"생성: `tools/build_greybox.py` 실행 결과. 문 높이 D = {D} m 기준.\n")
    L.append("Unreal에서의 키보드 왕복·VR 확인은 이 검사에 포함되지 않습니다 (Unreal 미실행).\n")
    L.append(f"## 결과: {'통과' if ok else '문제 있음'}\n")
    L.append("| 항목 | 측정값 | 기준 | 판정 |\n|---|---|---|---|")
    L.append(f"| 경로 길이 (마을 입구 → 탑 문 앞) | {s['length']:.1f} m | - | - |")
    L.append(f"| 샘플 수 (0.2 m 간격) | {s['n']} | - | - |")
    L.append(f"| 공중 구간 (충돌 바닥 없음) | {sum('공중' in i for i in s['issues'])} 곳 | 0 | {'OK' if not any('공중' in i for i in s['issues']) else 'X'} |")
    L.append(f"| 최대 보행 경사 (계단 제외) | {s['max_slope']:.1f}° | ≤ {DIM['walk_slope_max']:g}° | {'OK' if s['max_slope'] <= DIM['walk_slope_max'] + 0.05 else 'X'} |")
    L.append(f"| 샘플 간 최대 높이 변화 | {s['max_dz']:.3f} m | ≤ {DIM['stair_riser_max']} m | {'OK' if s['max_dz'] <= DIM['stair_riser_max'] + 0.005 else 'X'} |")
    L.append(f"| 최소 통로 폭 (무릎·가슴·머리 높이) | {s['min_width'][0]:.2f} m (s={s['min_width'][1]:.1f} m) | ≥ {DIM['alley_min_width']} m | {'OK' if s['min_width'][0] >= DIM['alley_min_width'] else 'X'} |")
    L.append(f"| 최소 머리 위 여유 | {s['min_head'][0]:.2f} m (s={s['min_head'][1]:.1f} m) | ≥ D {D} m | {'OK' if s['min_head'][0] >= D else 'X'} |")
    L.append(f"| 보이는 바닥 vs 충돌 바닥 최대 차이 (계단 제외) | {s['max_vis_gap'] * 100:.1f} cm | ≤ 5 cm | {'OK' if s['max_vis_gap'] <= 0.05 else 'X'} |")
    L.append(f"| 계단 | {layout['n_steps']}단 x {layout['riser']:.3f} m, 디딤 {DIM['stair_tread']} m | 단높이 ≤ {DIM['stair_riser_max']} m | {'OK' if layout['riser'] <= DIM['stair_riser_max'] else 'X'} |")
    L.append("")
    L.append("## 탑 문 (힌지)\n")
    L.append("| 항목 | 값 | 판정 |\n|---|---|---|")
    L.append(f"| 힌지 위치 (= 문짝 오브젝트 원점, Blender m) | {d['hinge']} | - |")
    L.append(f"| 힌지 축 / 열림 | +Z 축, +90° = 안쪽(+Y, 탑 안) | - |")
    L.append(f"| 문 유효 폭 (문설주 사이) | {d['clear_width']:.3f} m | {'OK' if abs(d['clear_width'] - DIM['door_width']) <= 0.005 else 'X'} |")
    L.append(f"| 문 유효 높이 (문턱 ~ 문틀 머리) | {d['clear_height']:.3f} m | {'OK' if abs(d['clear_height'] - D) <= 0.005 else 'X'} |")
    L.append(f"| 문짝 높이 (문틀과 겹침 포함) | {d['leaf_height']:.3f} m | - |")
    L.append(f"| 닫힌 문이 통로를 막음 | {d['closed_blocks']} | {'OK' if d['closed_blocks'] else 'X'} |")
    L.append(f"| 90° 열린 문짝이 다른 충돌체와 겹침 | {d['open_overlaps'] or '없음'} | {'OK' if not d['open_overlaps'] else 'X'} |")
    L.append(f"| 90° 열린 상태로 현관까지 통과 | {d['open_passable']} | {'OK' if d['open_passable'] else 'X'} |")
    L.append("")
    q = s["interior"]
    L.append("## 탑 내부 (문 → 나선 계단 → 꼭대기 방 → 발코니)\n")
    L.append("| 항목 | 측정값 | 기준 | 판정 |\n|---|---|---|---|")
    L.append(f"| 바닥 없는 곳 | {q['holes']} / {q['n']} 샘플 | 0 | {'OK' if not q['holes'] else 'X'} |")
    L.append(f"| 나선 계단 | {layout['ns']}단 x {layout['ir']:.3f} m | 단높이 ≤ {DIM['stair_riser_max']} m | {'OK' if layout['ir'] <= DIM['stair_riser_max'] else 'X'} |")
    L.append(f"| 최소 폭 | {q['width']:.2f} m | ≥ {DIM['interior_min_width']} m | {'OK' if q['width'] >= DIM['interior_min_width'] else 'X'} |")
    L.append(f"| 최소 머리 위 여유 | {q['head']:.2f} m | ≥ D {D} m | {'OK' if q['head'] >= D else 'X'} |")
    L.append(f"| 도착 높이 (문턱 기준) | {q['end_z']:.2f} m | {DIM['balcony_height']} m | {'OK' if abs(q['end_z'] - DIM['balcony_height']) < 0.01 else 'X'} |")
    L.append("")
    if s["issues"]:
        L.append("## 발견된 문제\n")
        L += [f"- {i}" for i in s["issues"][:50]]
        L.append("")
    L.append("## 내보낸 파일\n")
    L.append("| 파일 | 오브젝트 수 |\n|---|---|")
    L += [f"| exports/{n} | {c} |" for n, c in exports]
    L.append("")
    L.append("상세 프로필: `review/route-profile.csv` (0.2 m 간격 높이·폭·경사).")
    with open(os.path.join(REVIEW, "route-check.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")


def main():
    for p in (EXPORTS, BLENDER_DIR, RENDERS):
        os.makedirs(p, exist_ok=True)
    build_axis_test()
    b, layout = build_world()
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = 1, 30
    bpy.context.view_layer.update()
    summary = validate(layout)
    exports = export_zones()
    write_bookmarks()
    write_report(summary, layout, exports, DIM)
    if DO_RENDER:
        setup_render()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLENDER_DIR, "World.blend"))
    if DO_RENDER:
        render_views()
    print("route length %.1f m, issues: %d" % (summary["length"], len(summary["issues"])))
    for i in summary["issues"][:20]:
        print("  -", i)


if __name__ == "__main__":
    main()
