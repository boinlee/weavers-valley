"""The 3D character's faces must point outward: otherwise the video frame is painted on the back of its head
and the motion model gets an inside-out body. Dense, off-centre shapes in both sign conventions.
usage (any Python with numpy, scipy, scikit-image, torch, trimesh): python tests/test_shape.py"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "studio/shims"))
import numpy as np, torch, trimesh
from diso import DiffDMC
g = np.mgrid[:300, :300, :300].astype(np.float32); ball = lambda c, s: 1 - np.sqrt(sum(((g[i] - c[i]) / s[i]) ** 2 for i in range(3)))
S = {"ball": ball((150, 150, 150), (120, 120, 120)), "corner ball": ball((210, 200, 80), (80, 90, 70)), "body and tail": np.maximum(ball((100, 150, 150), (80, 60, 40)), ball((220, 150, 150), (60, 20, 15))),
     "ring": 1 - np.sqrt((np.hypot(g[0] - 150, g[1] - 150) - 90) ** 2 + (g[2] - 150) ** 2) / 40}
for name, a in S.items():
    for sign in (1, -1):
        v, f = DiffDMC()(torch.tensor(a * sign)); m = trimesh.Trimesh(v.numpy(), f.numpy()[:, ::-1], process=False)      # TripoSG flips the faces it gets
        print(f"{name:14s} sign {sign:+d}: {len(f)} faces, volume {m.volume:.0f}"); assert m.is_watertight and m.volume > 0, name
print("shape orientation: passed")
