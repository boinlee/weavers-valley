"""앞모습의 구멍 막기(step4_dress.py의 front)의 시험: 달걀 모양의 몸에서 앞면 일부를 떼어 내고, 그 자리만 원래 깊이와 색으로 막히는지. 멀쩡한 몸과 다리 사이로 보이는 먼 다리는 그대로 두는지
   ActionMeshV2 venv에서:  python tests/test_front.py"""
import sys
from pathlib import Path

import cv2
import numpy as np

F = Path(__file__).resolve().parent.parent / "studio/step4_dress.py"; src = F.read_text(); sys.path.insert(0, str(F.parent)); sys.dont_write_bytecode = True; sys.argv = ["x", "x"]; g = {"__name__": "dress", "__file__": str(F)}; exec(compile(src[: src.rindex("\nmain()")], str(F), "exec"), g)
r = np.random.default_rng(0); n = 90000; d = r.normal(size=(n, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True); S = np.array([.62, .85, .5]); X = d * S; color = lambda p: np.stack([.45 + .35 * p[:, 0], .5 + .3 * p[:, 1], np.full(len(p), .4)], 1).astype(np.float32); back = d[:, 2] < 0; rgb = color(X); rgb[back] = (.15, .2, .75); fit = dict(yaw=0., pitch=0., cx=0., cy=0.); k = 1.
C = 512; y, x = np.mgrid[:C, :C]; u, v = (x + .5) / C * 2 - 1, -((y + .5) / C * 2 - 1); inside = (u / S[0]) ** 2 + (v / S[1]) ** 2 < 1; a4 = np.zeros((C, C, 4), np.uint8); a4[..., :3] = (color(np.stack([u.ravel(), v.ravel()], 1)).reshape(C, C, 3) * 255).clip(0, 255); a4[..., 3] = inside * 255
body = lambda m: [X[m], np.tile([0, 0, 0, 1.], (m.sum(), 1)), np.full((m.sum(), 3), .009, np.float32), rgb[m], np.full(m.sum(), .95, np.float32)]
whole = body(np.ones(n, bool)); assert len(g["front"](whole, fit, k, a4)[0]) == n, "멀쩡한 몸을 건드림"
gone = (np.hypot(X[:, 0] + .15, X[:, 1] + .2) < .17) & ~back; L = body(~gone); M = g["front"](L, fit, k, a4); new = slice(len(L[0]), None); P, c = M[0][new], M[3][new]; assert len(P) > 500, "구멍을 못 찾음"
at = np.hypot(P[:, 0] + .15, P[:, 1] + .2); z = S[2] * np.sqrt(np.maximum(0, 1 - (P[:, 0] / S[0]) ** 2 - (P[:, 1] / S[1]) ** 2)); print("막은 점", len(P), "구멍 가운데서 가장 먼 점", round(float(at.max()), 3), "깊이 오차", round(float(np.abs(P[:, 2] - z).max()), 3), "색 오차", round(float(np.abs(c - color(P)).max()), 3)); assert at.max() < .22 and np.abs(P[:, 2] - z).max() < .06 and np.abs(c - color(P)).max() < .03
# 앞다리 둘 사이로 보이는 먼 다리: 깊지만 색이 영상과 같다
leg = lambda x0, z0, w: np.stack([x0 + w * np.cos(t), r.uniform(-.8, .3, 30000), z0 + w * np.sin(t)], 1) if (t := r.uniform(0, 2 * np.pi, 30000)) is not None else 0
Y = np.concatenate([leg(-.3, .3, .16), leg(.3, .3, .16), leg(0., -.4, .2)]); e = [Y, np.tile([0, 0, 0, 1.], (len(Y), 1)), np.full((len(Y), 3), .009, np.float32), color(Y), np.full(len(Y), .95, np.float32)]; a = a4.copy(); a[..., 3] = ((np.abs(u) < .46) & (v > -.8) & (v < .3)) * 255; assert len(g["front"](e, fit, k, a)[0]) == len(Y), "먼 다리를 구멍으로 봄"; print("front: all checks passed")
