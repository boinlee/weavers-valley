"""사방 풍경의 계산 시험 (모델 없이): 거리를 아는 가짜 세계(평평한 땅, 기둥 여섯 개, 먼 산과 하늘)를 SHARP가 방향마다 다른 배율과 완만한 오차로 폈다고 치고,
step2_around.py가 배율과 오차를 걷어 내고 진짜 거리로 이어 붙이는지, 발밑의 땅을 제대로 메우는지, 기둥이 색 점으로 남는지 본다.
그다음, 발밑은 가까운 눈둑이고 그 너머가 낮은 땅인 세계에서 옆 방향의 SHARP가 눈둑을 아주 멀다고 잘못 본 때에도 절벽 없이 이어지는지,
하늘이 비친 얼음을 깊은 구덩이로 잘못 본 때에도 땅이 평평하게 남는지 본다.
   python tests/test_around.py <임시 폴더>        (NUI venv의 python. cv2, numpy, scipy)"""
import base64, gzip, json, math, os, sys, types
from pathlib import Path

os.environ["VALLEY_CPU"] = "1"; ROOT = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(ROOT / "studio")); sys.dont_write_bytecode = True
import cv2, numpy as np  # noqa: E401, E402
import panorama as Q, step2_around as A  # noqa: E401, E402

J = Path(sys.argv[1]); [(J / d).mkdir(parents=True, exist_ok=True) for d in ("scene", "around")]; TALL = 1.6; LOW = 0.; ICE = 0.; POST = [(math.radians(a), r) for a, r in ((8, 6.), (30.2, 5.5), (70, 4.), (100, 7.), (-60, 5.), (170, 4.5), (-130, 6.))]


def truth(d):
    """방향(x 오른쪽, y 아래, z 앞) -> 거리, 기둥인지"""
    t = np.where(d[..., 1] > 1e-3, TALL / np.maximum(d[..., 1], 1e-3), 1e9); bank = LOW / np.maximum(d[..., 1], 1e-3); t = np.where((d[..., 1] > 1e-3) & (bank * np.hypot(d[..., 0], d[..., 2]) < 3 * LOW), bank, t) if LOW else t; wall = 45 / np.maximum(np.hypot(d[..., 0], d[..., 2]), 1e-6); t = np.minimum(np.minimum(t, wall), 60.); yaw, _ = Q.angles(d); flat = np.hypot(d[..., 0], d[..., 2]); post = np.zeros(t.shape, bool)
    for a, r in POST: q = r / np.maximum(flat, 1e-6); y = q * d[..., 1]; hit = (np.abs(np.angle(np.exp(1j * (yaw - a)))) < .11 / r) & (y > -.6) & (y < TALL) & (q < t); t = np.where(hit, q, t); post |= hit
    return t, post


def sharp(v, scale, wave, wrong=0.):
    """화면 v를 편 색 점들 (카메라 좌표): 배율과 물결 모양의 오차가 섞여 있다. wrong: 발밑의 가까운 땅을 이만큼(로그) 멀다고 본다"""
    n = A.W; c = (np.arange(n) + .5) / n; x, y = np.meshgrid((c - .5) * v.w / v.f, (c - .5) * v.h / v.f); d = np.stack([x, y, np.ones_like(x)], -1); d /= np.linalg.norm(d, axis=-1, keepdims=True); t, post = truth(d @ v.R.T); t = t * scale * np.exp(wave * np.sin(2.2 * x + 1) * np.cos(1.7 * y)); t = t * np.exp(wrong * np.clip((np.degrees(-Q.angles(d @ v.R.T)[1]) - 12) / 6, 0, 1)); g = d @ v.R.T; q, z = Q.angles(g); t = t * np.exp(ICE * ((np.abs(np.degrees(q) - 72) < 22) & (np.abs(np.degrees(z) + 21) < 12))); m = d * t[..., None]; s = t * v.w / v.f / n * .6
    m = np.stack([m, m * 1.004]).reshape(-1, 3); s = np.repeat(np.stack([s, s]).reshape(-1, 1), 3, 1) * [1, 1, .1]; q = np.tile([1., 0, 0, 0], (len(m), 1)); col = np.where(np.stack([post, post]).reshape(-1, 1), [.5, .1, .05], [.4, .5, .6]); return m, s, q, col, np.r_[np.full(n * n, .93), np.full(n * n, .3)]


w, h = 1280, 720; f = 30 / (36 ** 2 + 24 ** 2) ** .5 * math.hypot(w, h); front = Q.View(w, h, f); raw = A.table(*sharp(front, 1., .0)).copy(); cell = (np.arange(A.W) + .5) / A.W; rim = np.clip(1 - np.minimum(cell, 1 - cell)[None] / .05, 0, 1) * (cell[:, None] > .3) * (cell[:, None] < .7); bad = .25 * rim[None, ..., None]; raw[..., :3] *= np.exp(bad); raw[..., 7:10] += bad; names = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
(J / "scene/scene.ply").write_bytes(("ply\nformat binary_little_endian 1.0\nelement vertex %d\n" % (2 * A.W ** 2) + "".join(f"property float {n}\n" for n in names) + "end_header\n").encode() + raw.tobytes()); (J / "scene/camera.json").write_text(json.dumps(dict(width=w, height=h, focal_px=f, fov_y=math.degrees(2 * math.atan(h / 2 / f)), median_depth=5.)))
P = Q.Pano(); t, post = truth(P.rays()); P.rgb = np.where(post[..., None], [30, 60, 170], np.where((P.rays()[..., 1] > 0)[..., None], [120, 170, 200], [220, 180, 150])).astype(np.uint8); cv2.imwrite(str(J / "around/pano.png"), P.rgb)


class Fake:
    turn = 0
    def __init__(s, nui): pass
    def __call__(s, im, f): i = Fake.turn; Fake.turn += 1; return sharp(Q.square(1536, A.FOV, A.YAW[i]), [1.3, .7, 1.6, .85, 1.2][i], [.04, .08, -.07, .06, -.08][i], 1.9 if LOW and i else 0.)


def border():
    """앞 화면의 왼쪽과 오른쪽 끝에서 점들이 진짜 거리와 얼마나 어긋나 있는지"""
    b = (J / "scene/scene.ply").read_bytes(); a = np.frombuffer(b, "<f4", 2 * A.W ** 2 * 14, b.index(b"end_header\n") + 11).reshape(2, A.W, A.W, 14)[0, ..., :3].astype(np.float64); r = np.linalg.norm(a, axis=-1); t, post = truth(a / r[..., None]); m = (rim > .5) & ~post; return float(np.median(np.abs(np.log(r / t))[m])), a / r[..., None]


def snap():
    """화면 오른쪽 끝 가까이에 선 말뚝(30.2도)이 토막 나지 않았는지: 줄마다 잰 거리가 고르지 않은 정도"""
    b = (J / "scene/scene.ply").read_bytes(); a = np.frombuffer(b, "<f4", 2 * A.W ** 2 * 14, b.index(b"end_header\n") + 11).reshape(2, A.W, A.W, 14)[0, ..., :3].astype(np.float64); d = a / np.linalg.norm(a, axis=-1, keepdims=True); m = truth(d)[1] & (np.abs(np.degrees(np.arctan2(d[..., 0], d[..., 2])) - 30.2) < 1.2); z = np.array([np.median(a[i, m[i], 2]) for i in range(A.W) if m[i].sum() > 2]); return float(np.quantile(np.abs(z / np.median(z) - 1), .95)), len(z)


was, way = border(); A.Sharp = Fake; sys.argv = ["x", str(J), str(J)]; A.main(); now, way2 = border(); print("화면 테두리의 거리 오차", round(was, 3), "->", round(now, 3)); assert was > .12 and now < .05 and np.abs(way - way2).max() < 1e-3, (was, now); cut, rows = snap(); print("테두리 가까이 선 말뚝의 휘어짐", round(cut, 3), "줄", rows); assert cut < .04 and rows > 60; d = json.loads((J / "around/around.json").read_text()); u = np.frombuffer(gzip.decompress(base64.b64decode(d["depth"])), "<u2").reshape(d["h"], d["w"]); L = d["lo"] + u / 65535 * (d["hi"] - d["lo"])
yaw = (np.arange(d["w"]) + .5) / d["w"] * 2 * np.pi - np.pi; pit = np.pi / 2 - (np.arange(d["h"]) + .5) / d["h"] * np.pi; D = Q.ray(yaw[None], pit[:, None]); t, post = truth(D); e = L - np.log(np.minimum(t, 1e3)); wide = cv2.dilate(post.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0; Y, X = np.meshgrid(pit, yaw, indexing="ij"); near = ~wide & (t < 30)
side = near & (Y > np.radians(-34)) & (np.abs(X) > np.radians(36)); feet = Y < np.radians(-45); say = lambda n, m: (print(f"{n}: 거리 오차 가운데 {np.median(np.abs(e[m])):.3f}, 90% {np.quantile(np.abs(e[m]), .9):.3f}"), np.quantile(np.abs(e[m]), .9))[1]
a, b, c = say("옆과 뒤", side), say("발밑", feet), say("뒤쪽(145~180도)", near & (np.abs(X) > np.radians(145)) & (Y > np.radians(-34))); behind = [np.median(L[wide & post & (np.abs(np.angle(np.exp(1j * (X - x)))) < .2)]) - math.log(r) for x, r in POST[2:]]; print("기둥 자리의 껍질은 뒤로 물러났는지:", np.round(behind, 2))
from splats import C0  # noqa: E402, F401
z = gzip.decompress((J / "around/ring.spz").read_bytes()); n = int.from_bytes(z[8:12], "little"); bits = z[13]; p = np.frombuffer(z, np.uint8, n * 9, 16).reshape(n, 3, 3).astype(np.int32); p = (p[..., 0] | p[..., 1] << 8 | p[..., 2] << 16); p = np.where(p >= 1 << 23, p - (1 << 24), p) / (1 << bits); got = [int(((np.hypot(p[:, 0] - r * math.sin(x), p[:, 2] - r * math.cos(x)) < .5) & (p[:, 1] < 1.2) & (p[:, 1] > -.7)).sum()) for x, r in POST]; print("기둥마다 남은 점:", got, "모두", n)
assert a < .06 and b < .08 and c < .08, (a, b, c); assert min(behind) > .1, behind; assert min(got[2:]) > 60, got; assert d["solid"] and d["ring"], d["ring"]
# 모델이 없을 때: 거울처럼 이어 붙인 거리도 발밑은 평평한 땅이어야 한다
class Gone:
    def __init__(s, nui): raise RuntimeError("no model")


A.Sharp = Gone
try: A.main(); raise AssertionError("실패를 알리지 않음")
except SystemExit as e: assert "no model" in str(e)
d = json.loads((J / "around/around.json").read_text()); u = np.frombuffer(gzip.decompress(base64.b64decode(d["depth"])), "<u2").reshape(d["h"], d["w"]); L = d["lo"] + u / 65535 * (d["hi"] - d["lo"]); e = L - np.log(t); b = say("모델 없이, 발밑", feet); assert not d["solid"] and d["ring"] is None and b < .12, b; 
# 발밑이 가까운 눈둑인 세계: 옆 방향은 눈둑을 거의 일곱 배 멀다고 보았다. 그다음은 평평한 얼음: 오른쪽에 비친 하늘을 네 배 넘게 깊은 구덩이로 보았다
def world(name):
    Fake.turn = 0; K = J / name; [(K / x).mkdir(parents=True, exist_ok=True) for x in ("scene", "around")]; (K / "scene/scene.ply").write_bytes((J / "scene/scene.ply").read_bytes().split(b"end_header\n")[0] + b"end_header\n" + A.table(*sharp(front, 1., .0)).tobytes()); (K / "scene/camera.json").write_text((J / "scene/camera.json").read_text()); cv2.imwrite(str(K / "around/pano.png"), P.rgb); A.Sharp = Fake; sys.argv = ["x", str(K), str(K)]; A.main()
    d = json.loads((K / "around/around.json").read_text()); u = np.frombuffer(gzip.decompress(base64.b64decode(d["depth"])), "<u2").reshape(d["h"], d["w"]); t, post = truth(D); return d["lo"] + u / 65535 * (d["hi"] - d["lo"]) - np.log(np.minimum(t, 1e3)), ~(cv2.dilate(post.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0) & (t < 30)


LOW = .3; e, near = world("bank"); rim = np.abs(np.degrees(Y) + math.degrees(math.atan(1 / 3))) < 4; a, b = say("눈둑 세계의 옆과 뒤", near & ~rim & (Y > np.radians(-34)) & (np.abs(X) > np.radians(36))), say("눈둑 세계의 발밑", Y < np.radians(-45)); assert a < .3 and b < .15, (a, b)
LOW = 0.; ICE = 1.5; e, near = world("ice"); a, b = say("비친 하늘 자리", near & (np.abs(np.degrees(X) - 72) < 24) & (np.abs(np.degrees(Y) + 21) < 14)), say("그 밖의 옆과 뒤", near & (Y > np.radians(-34)) & (np.abs(X) > np.radians(36)) & (np.abs(np.degrees(X) - 72) > 30)); assert a < .2 and b < .1, (a, b); print("around: all checks passed")
