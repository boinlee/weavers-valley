"""Checks isolate_object.py against ground truth: SH sign table, rotation maths, pixel pick, clutter removal."""
import json, os, subprocess, sys, tempfile
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "laptop"))
import isolate_object as iso
rng = np.random.default_rng(1)
def R(q):
    w, x, y, z = (q / np.linalg.norm(q, axis=1, keepdims=True)).T
    return np.stack([1-2*(y*y+z*z), 2*(x*y-w*z), 2*(x*z+w*y), 2*(x*y+w*z), 1-2*(x*x+z*z), 2*(y*z-w*x), 2*(x*z-w*y), 2*(y*z+w*x), 1-2*(x*x+y*y)], 1).reshape(-1, 3, 3)
def sh(d):  # 3DGS real SH basis, degrees 1..3
    x, y, z = d.T
    return np.stack([-.4886*y, .4886*z, -.4886*x, 1.0925*x*y, -1.0925*y*z, .3154*(2*z*z-x*x-y*y), -1.0925*x*z, .5463*(x*x-y*y),
                     -.5900*y*(3*x*x-y*y), 2.8906*x*y*z, -.4570*y*(4*z*z-x*x-y*y), .3732*z*(2*z*z-3*x*x-3*y*y), -.4570*x*(4*z*z-x*x-y*y), 1.4453*z*(x*x-y*y), -.5900*x*(x*x-3*y*y)], 1)
n = 4000
names = ["x", "y", "z", "nx", "ny", "nz", "f_dc_0", "f_dc_1", "f_dc_2"] + [f"f_rest_{i}" for i in range(45)] + ["opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
a = np.zeros(n * 2 + 60, dtype=[(k, "<f4") for k in names])
for k in names: a[k] = rng.normal(size=len(a))
obj = rng.normal(size=(n, 3)) * [.08, .15, .08] + [.4, .3, 2.0]     # the object
bg = rng.uniform([-3, -2, 4], [3, 2, 5], size=(n, 3))                # a wall behind it
dust = np.array([.4, .3, 2]) + rng.uniform(-1, 1, (60, 3)) * .02 + [0, .72, 0]   # detached speck inside the radius
p = np.concatenate([obj, bg, dust]); a["x"], a["y"], a["z"] = p.T; a["opacity"] = 3; a["f_dc_0"] = np.arange(len(a))
d = tempfile.mkdtemp(); src, out, cam = (os.path.join(d, f) for f in ("scene.ply", "obj.ply", "camera.json"))
iso.write_ply(src, a); assert (iso.read_ply(src) == a).all(), "round trip"
json.dump(dict(width=1600, height=1200, focal_px=1400.0), open(cam, "w"))
px = [1400 * .4 / 2 + 800, 1400 * .3 / 2 + 600]
subprocess.run([sys.executable, iso.__file__, src, out, "--pixel", *map(str, px), "--camera", cam, "--radius", "0.8"], check=True)
b = iso.read_ply(out); idx = b["f_dc_0"].astype(int)
assert (idx < n).mean() == 1 and len(b) > .97 * n, ("kept wrong points", len(b), (idx >= n).sum())
F = np.diag([1., -1, -1]); q0 = np.stack([a[f"rot_{i}"][idx] for i in range(4)], 1).astype(float); q1 = np.stack([b[f"rot_{i}"] for i in range(4)], 1).astype(float)
assert np.abs(R(q1) - F @ R(q0)).max() < 1e-4, "rotation"
P1 = np.stack([b["x"], b["y"], b["z"]], 1); assert np.abs((P1 - P1.mean(0)) - (p[idx] - p[idx].mean(0)) @ F).max() < 1e-4, "position"
v = rng.normal(size=(200, 3)); v /= np.linalg.norm(v, axis=1, keepdims=True)
for c in range(3):  # colour seen along v before == colour seen along F v after
    c0 = np.stack([a[f"f_rest_{c*15+i}"][idx[:50]] for i in range(15)], 1); c1 = np.stack([b[f"f_rest_{c*15+i}"][:50] for i in range(15)], 1)
    assert np.abs(c0 @ sh(v).T - c1 @ sh(v @ F).T).max() < 1e-3, "view-dependent colour"
print("isolate_object: all checks passed,", len(b), "of", n, "object Gaussians kept, 0 background")
