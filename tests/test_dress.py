"""step4_dress.py의 시험: 색을 아는 가짜 물고기(뼈 두 개로 꼬리를 흔든다)를 만들고, 영상에서 색을 제대로 모으는지, 안 보인 쪽을 거울처럼 채우는지, 움직임이 그대로인지 본다.
   ActionMeshV2 venv에서:  python tests/test_dress.py"""
import base64, gzip, json, struct, subprocess, sys, tempfile
from pathlib import Path

import cv2
import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parent.parent; J = Path(tempfile.mkdtemp()); (J / "crops").mkdir(); (J / "anim").mkdir(); T, C = 9, 480


def paint(p):
    """옆에서 보이는 무늬: 머리는 노랑, 몸은 파랑, 꼬리는 빨강, 배는 흰색"""
    c = np.tile([40, 90, 220], (len(p), 1)); c[p[:, 0] > .45] = [240, 200, 40]; c[p[:, 0] < -.4] = [220, 40, 40]; c[(p[:, 1] < -.18)] = [245, 245, 245]; return c


m = trimesh.creation.icosphere(subdivisions=5); v = m.vertices * [.9, .4, .22]; f = np.asarray(m.faces); bend = np.radians(24) * np.sin(np.linspace(0, 2 * np.pi, T)); w1 = np.clip((-v[:, 0] - .1) / .4, 0, 1)      # 꼬리 쪽 뼈의 무게
rotY = lambda a: np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]]); pivot = np.array([-.1, 0, 0]); pose = [v * (1 - w1)[:, None] + ((v - pivot) @ rotY(a).T + pivot) * w1[:, None] for a in bend]
# 뼈 두 개짜리 glb
quats = np.array([[0, np.sin(a / 2), 0, np.cos(a / 2)] for a in bend]); inv = np.stack([np.eye(4), np.eye(4)]); inv[1, :3, 3] = -pivot; bufs, views, acc = b"", [], []


def add(a, kind, t):
    global bufs
    b = a.tobytes(); views.append(dict(buffer=0, byteOffset=len(bufs), byteLength=len(b))); bufs += b + b"\0" * (-len(b) % 4); acc.append(dict(bufferView=len(views) - 1, componentType=t, count=len(a), type=kind)); return len(acc) - 1


g = dict(asset=dict(version="2.0"), meshes=[dict(primitives=[dict(attributes=dict(POSITION=add(v.astype("<f4"), "VEC3", 5126), JOINTS_0=add(np.tile([0, 1, 0, 0], (len(v), 1)).astype("<u2"), "VEC4", 5123), WEIGHTS_0=add(np.c_[1 - w1, w1, w1 * 0, w1 * 0].astype("<f4"), "VEC4", 5126)), indices=add(f.astype("<u4").reshape(-1), "SCALAR", 5125))])], nodes=[dict(mesh=0, skin=0), dict(children=[2]), dict(translation=pivot.tolist())], scenes=[dict(nodes=[0, 1])],
         skins=[dict(joints=[1, 2], inverseBindMatrices=add(inv.transpose(0, 2, 1).astype("<f4").reshape(-1, 16), "MAT4", 5126))], animations=[dict(channels=[dict(sampler=0, target=dict(node=2, path="rotation"))], samplers=[dict(input=add((np.arange(T) / 12).astype("<f4"), "SCALAR", 5126), output=add(quats.astype("<f4"), "VEC4", 5126))])], accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(bufs))])
js = json.dumps(g).encode(); js += b" " * (-len(js) % 4); (J / "anim/animated.glb").write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(bufs)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(bufs), b"BIN\0") + bufs)
# 영상: 옆(+Z)에서 본 모습
for i, p in enumerate(pose):
    im = np.zeros((C, C, 4), np.uint8); q = np.round(np.stack([(p[:, 0] * .8 + 1) / 2 * C, (1 - p[:, 1] * .8) / 2 * C], 1) * 16).astype(np.int32); tri = p[f]; n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])[:, 2] > 0; col = paint(v[f].mean(1))
    for k in np.where(n)[0][np.argsort(tri[n][:, :, 2].mean(1))]: cv2.fillConvexPoly(im, q[f[k]], (*col[k][::-1].tolist(), 255), shift=4)
    cv2.imwrite(str(J / f"crops/{i:04d}.png"), im)
(J / "fit.json").write_text(json.dumps(dict(yaw=0., pitch=0., cx=0., cy=0., half_height=.8 * .4, model_half_height=.4))); (J / "track.json").write_text(json.dumps(dict(fps=12)))


def run(name):
    """단계를 돌리고 앱이 읽는 파일을 풀어서: 보인 쪽과 반대쪽 색, 움직인 뒤의 모양"""
    r = subprocess.run([sys.executable, "-W", "ignore", str(ROOT / "studio/step4_dress.py"), str(J)], capture_output=True, text=True); assert r.returncode == 0, r.stdout[-800:] + r.stderr[-1500:]
    h = json.loads((J / "anim/hero.json").read_text()); b = gzip.decompress(bytes([31, 139, 8, 0, 0, 0, 0, 0, 2, 255]) + base64.b64decode(h["data"])); n, B, lo, hi = h["count"], h["bones"], np.array(h["lo"]), np.array(h["hi"]); at = [0]

    def take(t, k): a = np.frombuffer(b, t, k, at[0]); at[0] += a.nbytes; return a
    X = take("<u2", n * 3).reshape(3, n).T / 65535 * (hi - lo) + lo; take("u1", n * 6); rgb = take("u1", n * 3).reshape(3, n).T.astype(int); take("u1", n); bone = take("u1", n * 4).reshape(4, n).T; wt = take("u1", n * 3).reshape(3, n).T / 255; Q = take("<f4", h["frames"] * B * 4).reshape(-1, B, 4); P = take("<f4", h["frames"] * B * 3).reshape(-1, B, 3); assert at[0] == len(b)
    hue = lambda c: c / np.maximum(c.max(1, keepdims=True), 1); far = np.minimum.reduce([abs(X[:, 0] - .45), abs(X[:, 0] + .4), abs(X[:, 1] + .18)]) > .05; good = np.abs(hue(rgb) - hue(paint(X))).max(1) < .22; T4 = np.array([[40, 90, 220], [240, 200, 40], [220, 40, 40], [245, 245, 245]]); T8 = np.r_[T4, T4 * .55 + 51]; kind = np.linalg.norm(rgb[:, None] - T8[None], axis=2).argmin(1) % 4 == np.linalg.norm(paint(X)[:, None] - T4[None], axis=2).argmin(1)      # kind: 새 모델이 흐리게 만든 색이라도 무늬는 맞는지
    seen, back = good[far & (X[:, 2] > .08)].mean(), (kind if "새" in name else good)[far & (X[:, 2] < -.08)].mean(); W = np.c_[wt, 1 - wt.sum(1)]; i = 2; x, y, z, s = np.moveaxis(Q[i][bone].astype(float), -1, 0); R = np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * s), 2 * (x * z + y * s), 2 * (x * y + z * s), 1 - 2 * (x * x + z * z), 2 * (y * z - x * s), 2 * (x * z - y * s), 2 * (y * z + x * s), 1 - 2 * (x * x + y * y)], -1).reshape(n, 4, 3, 3)
    e = float(np.percentile(cKDTree(pose[i]).query(np.einsum("nk,nkd->nd", W, np.einsum("nkij,nj->nki", R, X) + P[i][bone]))[0], 95)); print(name, "보인 쪽 색", round(seen, 3), "반대쪽 색", round(back, 3), "움직인 뒤 표면과의 거리", round(e, 4)); assert seen > .97 and back > .93 and e < .035; return r.stdout


from scipy.spatial import cKDTree  # noqa: E402
assert "표면을 덮음" in run("모양 모델만:")
# 새 모델의 점들이 있을 때: 크기와 자리가 다르고(0.5배, 옆으로 치우침), 조금 다른 방향에서 본 것으로 나오고, 색은 전체가 흐리다
q, k = trimesh.sample.sample_surface(trimesh.Trimesh(v, f, process=False), 40000, seed=3); a = np.radians(20); M = rotY(a); d = M.T @ [0, 0, 1.]; col = paint(q) / 255 * .55 + .2
np.savez(J / "splat.npz", xyz=(q @ M * .5 + [.03, -.02, .01]).astype("f4"), rot=np.tile([1, 0, 0, 0], (len(q), 1)).astype("f4"), scale=np.full((len(q), 3), .006, "f4"), rgb=col.astype("f4"), alpha=np.full(len(q), .9, "f4"), camera=np.array([d[2], d[0], d[1], .1, .6], "f4")); assert "모델에 올림" in run("새 모델의 점들:")
# 거꾸로 놓고 계산한 움직임(track.json의 reverse)은 원래 순서로 돌아와야 한다
def frames(): h = json.loads((J / "anim/hero.json").read_text()); b = gzip.decompress(bytes([31, 139, 8, 0, 0, 0, 0, 0, 2, 255]) + base64.b64decode(h["data"])); k = h["frames"] * h["bones"] * 3; return np.frombuffer(b[-4 * k:], "<f4").reshape(h["frames"], -1)
a = frames(); (J / "track.json").write_text(json.dumps(dict(fps=12, reverse=True))); subprocess.run([sys.executable, "-W", "ignore", str(ROOT / "studio/step4_dress.py"), str(J)], check=True, capture_output=True); b = frames(); assert np.allclose(a[::-1], b, atol=1e-5) and not np.allclose(a, b, atol=1e-3); (J / "track.json").write_text(json.dumps(dict(fps=12))); print("거꾸로 계산한 움직임도 원래 순서로 돌아옴")
# 모양 모델 없이(--body): 점들만으로 제자리에 올리고, 움직임을 계산할 닫힌 몸을 뜬다
import shutil  # noqa: E402
shutil.rmtree(J / "anim"); (J / "fit.json").unlink(); (J / "laid.npz").unlink(missing_ok=True); r = subprocess.run([sys.executable, "-W", "ignore", str(ROOT / "studio/step4_dress.py"), str(J), "--body"], capture_output=True, text=True); assert r.returncode == 0 and not (J / "asset_shape.glb").exists(), r.stdout[-800:] + r.stderr[-1500:]
fit = json.loads((J / "fit.json").read_text()); s = .8 / (fit["half_height"] / fit["model_half_height"]); b = trimesh.load(J / "asset.glb", force="mesh"); e = float(np.percentile(cKDTree(v * s).query(b.vertices)[0], 95)); print("모양 모델 없이: 표면과의 거리", round(e, 4), "닫힘", b.is_watertight, "가운데", np.round([fit["cx"], fit["cy"]], 3)); assert e < .05 and b.is_watertight and abs(fit["cx"]) < .02 and abs(fit["cy"]) < .02 and (J / "laid.npz").exists()
print("dress: all checks passed")
