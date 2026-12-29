"""3단계의 마지막 수단: 몸을 만드는 모델이 모두 안 될 때, 영상에 보인 앞모습만이라도 세운다 (ActionMeshV2 venv에서 실행, 그래픽카드는 쓰지 않는다)
   python step3_relief.py <작업폴더>
배경을 만들 때 원래 화면(주인공이 있는)도 한 번 3D로 폈다(ref.ply). 거기서 주인공 자리의 점들만 떼어 온다. 앞과 비스듬한 옆에서는 제대로 보이고, 뒤에는 앞모습이 비쳐 보인다.
출력: laid.npz asset.glb fit.json (step4_dress.py가 그대로 받는다)"""
import json, sys
from pathlib import Path

import cv2
import numpy as np
import trimesh

W = 768; J = Path(sys.argv[1]); T = json.loads((J / "track.json").read_text()); src = J / "ref.ply"
if not src.exists(): sys.exit("주인공이 있는 화면의 점이 없습니다")
b = src.read_bytes(); n = b.index(b"end_header\n") + 11; a = np.frombuffer(b, "<f4", 2 * W * W * 14, n).reshape(2, W, W, 14).astype(np.float64); w, h = T["width"], T["height"]; f = 30 / (36 ** 2 + 24 ** 2) ** .5 * (w * w + h * h) ** .5      # SHARP의 기본 시야각
m = cv2.resize(cv2.imread(str(J / "mask.png"), 0), (W, W), interpolation=cv2.INTER_AREA) > 140; al = 1 / (1 + np.exp(-a[..., 6])); z = np.where(al[0] > .4, a[0, ..., 2], a[1, ..., 2]); core = cv2.erode(m.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0; core = core if core.sum() > 60 else m
if m.sum() < 60: sys.exit("주인공이 너무 작습니다")
mid = float(np.median(z[core])); r = T["ref_half"]; cx, cy = T["ref_center"]; thick = 1.1 * r * mid / f; ok = m[None] & (np.abs(a[..., 2] - mid) < thick) & (al > .08); X = a[ok]
A = cv2.imread(str(sorted((J / "crops").glob("*.png"))[0]), -1)[..., 3] > 127; ys, xs = np.where(A); q = np.array([xs.min(), xs.max() + 1, ys.min(), ys.max() + 1]) / len(A) * 2 - 1; hw, hh = (q[1] - q[0]) / 2, (q[3] - q[2]) / 2; k = max(hw, hh) / .95; ox, oy = q[:2].mean(), q[2:].mean()
unit = r * mid / f                                       # 오려 낸 그림의 절반 너비가 그 거리에서 몇 미터인지


def model(p): s = f / p[:, 2]; u, v = (p[:, 0] * s + w / 2 - cx) / r, (p[:, 1] * s + h / 2 - cy) / r; return np.stack([(u - ox) / k, -(v - oy) / k, -(p[:, 2] - mid) / unit / k], 1)


V = model(X[:, :3]); size = np.exp(X[:, 7:10]) / unit / k; rot = X[:, [11, 12, 13, 10]] * [1, -1, -1, 1]      # y와 z가 뒤집힌 좌표
rot /= np.linalg.norm(rot, axis=1, keepdims=True); np.savez(J / "laid.npz", X=V, rot=rot, sc=size.astype(np.float32), rgb=np.clip(.5 + .28209479 * X[:, 3:6], 0, 1).astype(np.float32), al=al[ok].astype(np.float32), fill=np.zeros(len(V), bool))
g = 6; z = np.where(m, np.clip(z, mid - thick, mid + thick), np.nan); yy, xx = np.mgrid[g // 2:W:g, g // 2:W:g]; zz = z[yy, xx]; on = np.isfinite(zz); at = np.full(on.shape, -1); at[on] = np.arange(on.sum()); P = np.stack([(xx[on] + .5) / W * w - w / 2, (yy[on] + .5) / W * h - h / 2, np.full(on.sum(), f)], 1) * (zz[on] / f)[:, None]; F = []      # 뼈를 놓을 성긴 표면
for i in range(on.shape[0] - 1):
    for j in range(on.shape[1] - 1):
        c = [at[i, j], at[i + 1, j], at[i, j + 1], at[i + 1, j + 1]]
        for t in ((0, 1, 2), (2, 1, 3)):
            if min(c[x] for x in t) >= 0: F.append([c[x] for x in t])
if len(F) < 8: sys.exit("앞모습을 세우지 못했습니다")
trimesh.Trimesh(model(P), np.array(F), process=False).export(J / "asset.glb"); (J / "fit.json").write_text(json.dumps(dict(yaw=0., pitch=0., cx=float(ox), cy=float(oy), half_height=float(hh), model_half_height=float(hh / k), side_view=False, iou=1.))); print(f"앞모습의 점 {len(V):,}개, 표면 {len(F):,}개"); print("::주인공의 앞모습을 세웠어요", flush=True)
