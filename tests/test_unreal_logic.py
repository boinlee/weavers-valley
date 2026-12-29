"""Feeds the real AxisTest.glb bounds through plausible importers and checks the Unreal script's decisions (no Unreal needed)."""
import importlib.util, os, sys, types
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.modules["unreal"] = types.ModuleType("unreal")
def load(n, p):
    s = importlib.util.spec_from_file_location(n, os.path.join(R, p)); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
u = load("iv", "unreal/import_valley.py")
src = open(os.path.join(R, "tools/check_glb.py")).read().replace("\nmain()\n", "\n"); cg = types.ModuleType("cg"); cg.__file__ = os.path.join(R, "tools/check_glb.py"); exec(compile(src, "check_glb", "exec"), cg.__dict__)
js, b = cg.load(os.path.join(R, "exports/AxisTest.glb"))
def bounds(conv, scale=100, bake=False):
    o = {}
    for n in js["nodes"]:
        p = cg.accessor(js, b, js["meshes"][n["mesh"]]["primitives"][0]["attributes"]["POSITION"]); t = n.get("translation", [0, 0, 0]) if bake else [0, 0, 0]
        q = [[c * scale for c in conv(*(a + d for a, d in zip(v, t)))] for v in p]; o[n["name"]] = tuple(tuple(f(c) for c in zip(*q)) for f in (min, max))
    return o
import math
for name, conv in dict(xz_y=lambda x, y, z: (x, z, y), z_x_y=lambda x, y, z: (z, x, y), negz_x_y=lambda x, y, z: (-z, x, y), x_negz_y=lambda x, y, z: (x, -z, y)).items():
    m, rows, ok = u.judge(bounds(conv)); assert ok, (name, rows)
    P = lambda x, y, z: tuple(100 * c for c in conv(x, z, -y))  # Blender -> glTF -> importer
    for p in ((1, 2, 3), (6.48, 60.55, 5.2)): assert all(abs(a - c) < 1e-6 for a, c in zip(u.to_unreal(m, p), P(*p))), name
    s = math.radians(90 * u.open_yaw_sign(m)); ex, ey, _ = P(1, 0, 0); r = (ex * math.cos(s) - ey * math.sin(s), ex * math.sin(s) + ey * math.cos(s)); t = P(0, 1, 0)
    assert abs(r[0] - t[0]) < 1e-6 and abs(r[1] - t[1]) < 1e-6, ("door sign", name); print("ok", name, "door yaw", 90 * u.open_yaw_sign(m))
assert not u.judge(bounds(lambda x, y, z: (x, z, y), scale=1))[2], "wrong unit must fail"
assert not u.judge(bounds(lambda x, y, z: (x, y, z)))[2], "Y-up must fail"
assert not u.judge(bounds(lambda x, y, z: (x, z, y), bake=True))[2], "baked pivot must fail"
print("unreal logic: wrong unit, wrong up axis and lost pivot are all caught")
