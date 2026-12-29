"""The laptop's graphics card runs these models in half precision, which nothing in a CPU test touches by itself.
Runs the same code paths in bfloat16/float16 on the CPU, so that a type mismatch shows up here and not on the laptop.
usage (ActionMeshV2 venv): python tests/dtypes.py <sam folder> <image> x y [<TripoSG folder>]"""
import sys, time
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent; sys.path[:0] = [str(ROOT / "studio"), str(ROOT / "studio/shims")]
import cv2, numpy as np, torch
from step1_cut import Sam
torch.set_num_threads(4); f = cv2.imread(sys.argv[2]); f = cv2.resize(f, (640, round(640 * f.shape[0] / f.shape[1]) // 8 * 8)); rgb = cv2.cvtColor(f, cv2.COLOR_BGR2RGB); pt = [[float(sys.argv[3]), float(sys.argv[4])]]; iou = lambda a, b: (a & b).sum() / max(1, (a | b).sum())
R = {}
for name, dt in (("float32", torch.float32), ("bfloat16", torch.bfloat16)):
    s = Sam(sys.argv[1], "cpu"); s.dt = dt; t = time.time(); a, _ = s.at(rgb, pt); b, _ = s.at(rgb, [pt[0], [pt[0][0] + .02, pt[0][1] + .02]]); g = s.grid(rgb, 3); s.free()
    v = [np.roll(rgb, 6 * i, 1) for i in range(4)]; m = s.track(v, 1, a); R[name] = [a, b, *m]; print(f"{name}: click, two clicks, grid ({len(g)}), tracking ran in {time.time() - t:.0f}s; mask {100 * a.mean():.1f}% of the picture", flush=True)
d = [iou(x, y) for x, y in zip(R["float32"], R["bfloat16"])]; print("agreement (IoU):", " ".join(f"{x:.3f}" for x in d)); assert min(d) > .95
print("SAM half precision: passed")
