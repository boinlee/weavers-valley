"""2단계 뒤 (2): 360도 그림을 진짜 3D 공간으로 (NUI venv에서 실행)
   python step2_around.py <작업폴더> <NUI폴더>
입력 around/pano.png (없으면 배경을 뒤집어 이은 그림), scene/scene.ply
출력 around/pano.jpg  둘레의 그림 (가로 360도)
     around/around.json  방향마다의 거리. 화면에서는 그림을 이 거리만큼 휘어 놓은 껍질이 된다: 발밑의 땅, 벽, 산, 하늘
     around/ring.spz  울타리나 풀처럼 앞으로 튀어나온 것들. 옆에서도 뒤가 보여야 하므로 색 점(Gaussian)으로 따로 둔다
SHARP가 다섯 방향을 하나씩 3D로 펴고, 겹치는 자리에서 거리를 맞춘다. 가장 가까운 앞 화면은 원래의 scene.ply가 맡는다."""
import argparse, base64, gzip, json, math, os, sys, traceback, warnings
from pathlib import Path

import check_gpu  # noqa: F401
import cv2
import numpy as np
import panorama as Q
from splats import Splats, blend, join, layers, pairs, reduce, sig, spz, C0, W

warnings.filterwarnings("ignore"); GW, GH = 1024, 512; STRAY = 1.5; N, FOV = 5, 84.; YAW = [0, 72, -72, 144, -144]; TW, TH = 720, 360      # 계산용 격자, 둘러보는 방향들, 화면으로 보내는 격자


def say(s): print("::" + s, flush=True)


class Sharp:
    """그림 한 장 -> 색 점 2겹 x 768 x 768 (카메라 좌표). NUI의 scripts/sharp_predict.py와 같은 계산인데, 모델을 한 번만 읽고 시야각을 직접 준다"""
    def __init__(s, nui):
        sys.path[:0] = [str(nui / "third_party/ml-sharp/src"), str(nui)]
        import torch
        from sharp.models import PredictorParams, create_predictor
        s.t = torch; s.dev = "cuda" if torch.cuda.is_available() else "cpu"; torch.set_num_threads(max(1, os.cpu_count() or 4)); s.m = create_predictor(PredictorParams()); s.m.load_state_dict(torch.load(nui / "checkpoints/sharp_2572gikvuh.pt", map_location="cpu", weights_only=True)); s.m = s.m.eval().to(s.dev)
    def __call__(s, bgr, f):
        from sharp.utils.gaussians import unproject_gaussians
        t = s.t; h, w = bgr.shape[:2]
        with t.no_grad():
            x = t.from_numpy(bgr[..., ::-1].copy()).float().to(s.dev).permute(2, 0, 1) / 255; x = t.nn.functional.interpolate(x[None], size=(1536, 1536), mode="bilinear", align_corners=True); p = s.m(x, t.tensor([f / w], device=s.dev, dtype=t.float32)); K = t.tensor([[f, 0, w / 2, 0], [0, f, h / 2, 0], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=t.float32); K[0] *= 1536 / w; K[1] *= 1536 / h; g = unproject_gaussians(p.to("cpu"), t.eye(4), K, (1536, 1536))
        n = lambda v: v.reshape(-1, *v.shape[2:]).float().numpy(); return n(g.mean_vectors), n(g.singular_values), n(g.quaternions), n(g.colors), n(g.opacities)


def table(m, s, q, c, a):
    """scene.ply와 같은 배열 (2, 768, 768, 14): 다듬기(clean.py)가 그대로 통하게"""
    a = np.clip(a, 1e-6, 1 - 1e-6); return np.concatenate([m, (srgb(c) - .5) / C0, np.log(a / (1 - a))[:, None], np.log(np.maximum(s, 1e-9)), q], 1).astype("<f4").reshape(2, W, W, 14)


def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - .055)


def splats(a):
    a = a.astype(np.float64); q = a[..., 10:14] / np.linalg.norm(a[..., 10:14], axis=-1, keepdims=True); w, x, y, z = np.moveaxis(q, -1, 0); R = np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(*a.shape[:3], 3, 3); V = R * np.exp(a[..., None, 7:10]); return Splats(a[..., :3], V @ np.swapaxes(V, -1, -2), np.clip(.5 + C0 * a[..., 3:6], 0, 1), sig(a[..., 6]))


def reach(a):
    """칸마다 눈에서 보이는 표면까지의 거리 (앞 겹이 거의 비치면 뒤 겹)"""
    t = np.linalg.norm(a[..., :3], axis=-1); o = sig(a[..., 6]); near = np.where(t[1] < t[0], 1, 0); f = np.take_along_axis(t, near[None], 0)[0]; b = np.take_along_axis(t, 1 - near[None], 0)[0]; return np.where(np.take_along_axis(o, near[None], 0)[0] > .4, f, b).astype(np.float32)


def pull(d, v, a, margin):
    """방향 d마다 화면 v의 칸 값 a(768x768). 화면 밖은 nan"""
    x, y = v.at(d); u, w = (x + .5) / v.w * W - .5, (y + .5) / v.h * W - .5; e = (1 - margin) * W / 2 + 1; ok = np.isfinite(u) & (u > e) & (u < W - 1 - e) & (w > e) & (w < W - 1 - e); g = cv2.remap(a, np.where(ok, u, 0).astype(np.float32), np.where(ok, w, 0).astype(np.float32), cv2.INTER_LINEAR); return np.where(ok, g, np.nan)


def before(v, placed):
    """화면 v의 칸마다, 먼저 놓인 화면들(화면, 거리의 로그, 믿을 테두리)에서 잰 거리. 화면 깊이의 로그로"""
    c = (np.arange(W) + .5) / W; x, y = np.meshgrid((c - .5) * v.w / v.f, (c - .5) * v.h / v.f); d = np.stack([x, y, np.ones_like(x)], -1); n = np.linalg.norm(d, axis=-1); d = d / n[..., None] @ v.R.T; out = np.full((W, W), np.nan)
    for u, a, margin in placed: g = pull(d, u, a, margin); out = np.where(np.isfinite(out), out, g)
    return out - np.log(n)


class Grid:
    """한 바퀴를 두른 계산용 격자"""
    def __init__(s): s.P = Q.Pano(GW); s.d = s.P.rays(); s.yaw, s.pit = Q.angles(s.d)
    def take(s, v, a, margin=.985):
        """화면 v의 칸 값 a(768x768)를 격자로. 화면 밖은 nan"""
        return pull(s.d, v, a, margin)
    def give(s, v, g):
        """격자의 값을 화면 v의 칸 자리에서 읽는다 (768x768)"""
        c = (np.arange(W) + .5) / W; x, y = np.meshgrid((c - .5) * v.w / v.f, (c - .5) * v.h / v.f); d = np.stack([x, y, np.ones_like(x)], -1); d = d / np.linalg.norm(d, axis=-1, keepdims=True) @ v.R.T; x, y = s.P.xy(d); return cv2.remap(np.concatenate([g[:, -4:], g, g[:, :4]], 1).astype(np.float32), x + 4, np.clip(y, 0, GH - 1), cv2.INTER_LINEAR)


def wide(f, a, r):
    """좌우가 이어진 격자에서 필터를 쓴다"""
    return f(np.concatenate([a[:, -r:], a, a[:, :r]], 1))[:, r:-r]


def ground(G, L):
    """땅의 평면: 아래쪽 방향들의 1/거리에 가장 잘 맞는 곧은 식 -> 방향마다 땅까지의 거리(로그). 평평한 땅이 뚜렷하지 않으면 None"""
    low = np.isfinite(L) & (G.pit < np.radians(-9))
    if low.sum() < 2000: return None
    A, u, w = G.d[low], np.exp(-L[low]), np.cos(G.pit[low]); k = np.ones(len(u))
    for _ in range(15): x = np.linalg.lstsq(A * (w * k)[:, None], u * w * k, rcond=None)[0]; e = np.abs(u - A @ x) / u; k = 1 / (1 + (e / .05) ** 2)
    if (e < .1).mean() < .45 or x[1] < .9 * np.linalg.norm(x): return None                    # 절반쯤은 맞고, 25도 넘게 기울지 않아야
    v = G.d @ x; low = np.minimum(v, G.d[..., 1] * x[1]); more = np.where(np.isfinite(L), L + np.log(np.maximum(low, 1e-9)), np.nan); sink = np.array([np.nanquantile(r, .7) if np.isfinite(r).sum() > GW / 360 * 8 else 0. for r in more]); G.bed = low, np.linalg.norm(x), cv2.dilate(np.maximum(sink, 0)[:, None], np.ones((9, 1), np.uint8)); return np.where((v > .12 * np.linalg.norm(x)) & (G.pit < np.radians(-6)), -np.log(np.maximum(v, 1e-6)), np.nan)      # 눈높이의 여덟 배보다 먼 땅은 언덕일 수도 있으니 쓰지 않는다


def bed(G, L):
    """그려 넣은 쪽의 땅이 앞에서 본 평면보다 아래로 꺼져 있으면 평면 가까이로 올린 거리. 얼음, 물, 대리석에 비친 하늘을 SHARP는 깊은 구덩이로 본다. 기운 땅이 뒤에서 지평선 위로 올라오지 않게 발밑 높이의 수평면보다는 올리지 않는다(low). 지평선에 가까울수록 느슨하게, 앞 화면에서도 그 높이가 낮게 보이면(sink: 둑 너머의 물, 계단 아래) 그만큼은 그대로 둔다"""
    if getattr(G, "bed", None) is None: return L
    v, n, sink = G.bed; ok = np.isfinite(L) & (v > .03 * n); f = -np.log(np.maximum(v, 1e-9)); room = .1 + 1.4 * np.clip((.12 * n - v) / (.09 * n), 0, 1); f = f + 1.2 * sink; over = np.where(ok, np.maximum(L - f, 0), 0); return np.where(over > 0, f + room * (1 - np.exp(-over / room)), L)


def level(G, r, ok):
    """땅이 평평하지 않거나 이 방향의 땅이 거기에 맞지 않을 때: 겹치는 띠에서 잰 차이를 세로 각도마다 하나씩 구한 것. 앞쪽의 눈밭, 식탁 같은 가까운 바닥이 이 방향에서도 같은 높이로 이어진다"""
    have = np.where(ok.sum(1) > GW / 360 * 6)[0]
    if len(have) < GH / 180 * 8: return np.zeros((GH, 1))
    m = np.interp(np.arange(GH), have, [np.median(r[j][ok[j]]) for j in have]); return np.clip(cv2.GaussianBlur(m.astype(np.float32)[:, None], (1, 31), GH / 180 * 1.6), -4, 4)


def fit(G, ref, mine, flat=None, first=False):
    """새 방향의 거리(로그)를 이미 놓인 것에 맞추는 보정: 전체 배율 + 겹치는 자리에서 멀어질수록 사라지는 부드러운 차이. flat: 앞에서 본 땅을 늘인 평면. 이 방향의 땅도 거기에 맞아야 한 바퀴 돌아도 어긋나지 않는다"""
    both = np.isfinite(ref) & np.isfinite(mine)
    if both.sum() < 200: return np.zeros_like(mine), 0.
    mid = lambda r, w: (lambda o: float(r[o][np.searchsorted(np.cumsum(w[o]), w.sum() / 2)]))(np.argsort(r)); near = lambda r, ok: np.where(ok, np.clip(np.exp(np.nanmedian(ref[both]) - np.where(ok, r, 0)), .05, 1), 0) * np.cos(G.pit)      # 가까운 곳일수록 무겁게
    r, w = np.where(both, ref - mine, 0), near(ref, both); s = mid(r[both], w[both]); w = w * (np.abs(r - s) < .5); know = both; lean = 0.; on = False
    if flat is not None:
        more = ~both & np.isfinite(flat) & np.isfinite(mine) & (np.abs(flat - mine - s) < .4)
        if more.sum() > 1500:                                      # 평면에 맞춘 배율이 겹치는 곳(언덕, 하늘)에도 맞을 때만
            r1 = np.where(more, flat - mine, r); w1 = w + .7 * near(flat, more); s1 = mid(r1[both | more], w1[both | more]); top = np.nanmax(ref) - .4; fine = (np.abs(r - s1) < .4) | (np.nan_to_num(ref) > top) & (np.nan_to_num(mine) + s1 > top); on = (fine * np.cos(G.pit))[both].sum() > .6 * np.cos(G.pit)[both].sum()
            if on: r, s, know = r1, s1, both | more; w = w1 * (np.abs(r - s) < .4)
    g = lambda a, k: wide(lambda x: cv2.GaussianBlur(x, (0, 0), k), a.astype(np.float32), 96); k = GW / 360 * 5
    if not on:                                                     # 크게 어긋난 곳도 둘레와 고르게 어긋나 있으면 이미 놓인 쪽(먼저 영상 화면)을 따르고, 혼자 튀는 것만 뺀다
        if not first: lean = level(G, r - s, both); r = np.where(both, r - lean, 0)
        w = own = near(ref, both)
        for _ in range(4): w = own * (np.abs(r - s - g(w * (r - s), k / 2) / np.maximum(g(w, k / 2), 1e-4)) < .3)
    W0 = g(w, k); R = np.where(W0 > 1e-3, g(w * (r - s), k) / np.maximum(W0, 1e-3), 0); three = lambda a: np.concatenate([a, a, a], 1); ext = Q.spread(three(R), three(W0 > .02))[..., 0][:, GW:2 * GW]
    far = cv2.distanceTransform((~three(know)).astype(np.uint8), cv2.DIST_L2, 5)[:, GW:2 * GW] / GW * 360; lim = .6 if on else 1.6; return s + lean + np.clip(ext, -lim, lim) * np.exp(-far / 22), s


def floor(G, L):
    """위아래로 아무 방향도 닿지 않은 곳: 둘레의 거리에 가장 잘 맞는 평평한 면으로 잇는다 (땅, 천장). 평면에서는 1/거리가 방향에 대해 곧은 식이 된다"""
    out = L.copy(); hole = ~np.isfinite(L)
    for side in (1, -1):
        h = hole & (np.sign(G.pit) == side)
        if not h.any(): continue
        rim = ~hole & (np.sign(G.pit) == side) & (wide(lambda x: cv2.dilate(x, np.ones((25, 25), np.uint8)), h.astype(np.uint8), 16) > 0); A, u, w = G.d[rim], np.exp(-L[rim]), np.cos(G.pit[rim]); k = np.ones(len(u))
        for _ in range(12): x = np.linalg.lstsq(A * (w * k)[:, None], u * w * k, rcond=None)[0]; e = np.abs(u - A @ x); k = 1 / (1 + (e / (np.median(e) + 1e-6)) ** 2)
        plane = G.d @ x; lo, hi = np.quantile(u, .02) * .5, np.quantile(u, .98) * 3.6; plane = np.clip(plane, max(lo, 1e-4), hi); rest = np.where(rim, np.exp(-np.where(hole, 0, L)) - plane, 0); three = lambda a: np.concatenate([a, a, a], 1); more = Q.spread(three(rest), three(rim))[..., 0][:, GW:2 * GW]; far = cv2.distanceTransform(three(h).astype(np.uint8), cv2.DIST_L2, 5)[:, GW:2 * GW] / GW * 360
        out[h] = -np.log(np.clip(plane + more * np.exp(-far / 14), max(lo, 1e-4), hi))[h]
    return out


def mirror(G, L0, half, top):
    """SHARP를 더 쓸 수 없을 때: 거리도 그림처럼 좌우로 뒤집어 잇는다"""
    a, _ = Q.fold(G.yaw, half * .97); x, y = G.P.xy(Q.ray(a, G.pit)); L = cv2.remap(np.nan_to_num(L0, nan=-99).astype(np.float32), x, y, cv2.INTER_NEAREST); return np.where((L > -50) & (np.abs(G.pit) < np.arctan(math.tan(top) * np.cos(a)) * .97), L, np.nan)


def sky(G, P, know, L, lim, n=1024):
    """머리 위: 둘레에 하늘이 보이면 하늘끼리만 이어 메운다. 위에서 잘린 나무나 건물의 색이 하늘로 번지지 않게 (step2_paint.py의 poles는 아직 거리를 몰라서 가리지 못한다)"""
    v = Q.square(n, 128, 0, 90); im, k = P.see(v), P.see(v, know); hole = cv2.dilate((k < .6).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (81, 81))) > 0; far = (G.P.see(v, np.exp(L - lim).astype(np.float32)) > .4) & ~hole; far = cv2.erode(far.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0; rim = ~hole & (cv2.dilate(hole.astype(np.uint8), np.ones((61, 61), np.uint8)) > 0)
    if not hole.any() or (far & rim).sum() < .2 * rim.sum(): return False                      # 천장이나 나뭇잎으로 덮인 곳
    fill = cv2.GaussianBlur(Q.spread(im, far).astype(np.float32), (0, 0), 16).clip(0, 255).astype(np.uint8); P.put(v, fill, np.clip(cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 14) * 2, 0, 1)); return True


def standing(L, walk, lim):
    """앞으로 튀어나와 따로 색 점으로 둘 것들. 끝까지 걸어갔을 때 뒤와 어긋나 보이는 것만 -> 고른 자리, 좁은 물건의 자리, 그 뒤의 거리, 고르게 한 거리"""
    # 먼 하늘과 산의 들쭉날쭉함은 넓게 본 가운데 값으로 (SHARP는 매끈한 하늘에 줄무늬 같은 잡음을 남긴다)
    q = np.clip((L - (lim - 2.6)) / 2.6 * 255, 0, 255).astype(np.uint8); calm = wide(lambda x: cv2.GaussianBlur(cv2.medianBlur(x, 25).astype(np.float32), (0, 0), 2), q, 32) / 255 * 2.6 + lim - 2.6; k = np.clip((L - (lim - 2.1)) / .6, 0, 1); L = L * (1 - k) + calm * k
    r = 15; K = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)); back = wide(lambda x: cv2.morphologyEx(x, cv2.MORPH_CLOSE, K), L.astype(np.float32), 40); u = (walk * np.exp(-L)).astype(np.float32); thin = (u - walk * np.exp(-back) > .02) & (L < back - .06)      # 둘레보다 가깝고 폭이 좁은 것
    bend = wide(lambda x: np.maximum.reduce([np.abs(cv2.filter2D(x, -1, np.float32(k))) for k in ([[1, -2, 1]], [[1], [-2], [1]], [[1, 0, 0], [0, -2, 0], [0, 0, 1]], [[0, 0, 1], [0, -2, 0], [1, 0, 0]])]), u, 4); edge = (bend > .035) & (bend > .07 * u)      # 거리가 갑자기 바뀌는 가장자리. 평평한 면에서는 1/거리가 곧은 식이라 0이다
    n, lab, st, _ = cv2.connectedComponentsWithStats((thin | edge).astype(np.uint8), connectivity=8); some = np.isin(lab, 1 + np.where(st[1:, 4] >= 6)[0]); return wide(lambda x: cv2.dilate(x, np.ones((5, 5), np.uint8)), some.astype(np.uint8), 4).astype(np.float32), thin & some, back, L


def sector(U, v, front, yaw, tx, ty):
    """한 방향(yaw, 화면 v)의 점들 가운데 제 구역에 있는 것. 옆 방향이나 앞 화면(기울기 tx, ty 안쪽)으로 넘어간 것은 뺀다.
    이 방향의 앞면(칸마다 거리의 로그 front) 뒤에 숨은 배경의 점은 번지는 폭까지 셈한다. 거리가 조금 다르게 재진 이웃에서는 앞의 것보다 앞에 놓여 얼룩으로 보인다"""
    m = U.m @ v.R.T; t = np.linalg.norm(m, axis=-1); x, y = v.at(m / t[:, None]); i, j = (np.clip(np.nan_to_num((q + .5) / n * W - .5), 0, W - 1).round().astype(int) for q, n in ((y, v.h), (x, v.w))); hid = np.log(t) > front[i, j] + .06; r = 2 * np.sqrt(np.trace(U.C, axis1=-2, axis2=-1)) * hid
    side = np.abs(np.angle(np.exp(1j * (Q.angles(m)[0] - math.radians(yaw))))) <= math.pi / N + .008 - r / t; film = (m[:, 2] > 0) & (np.abs(m[:, 0]) < m[:, 2] * tx * .985 + r) & (np.abs(m[:, 1]) < m[:, 2] * ty * .98 + r); return side & ~film


def tuck(G, R, L, pick, inside):
    """고른 자리(pick) 밖으로 삐져나온 점을 뺀다. 거기서는 껍질 그림이나 앞 화면이 이미 제 색을 보여 준다: 제 칸에서 멀리 밀려난 점은 얼룩이 되고, 앞면(거리 L)보다 뒤에 있어야 할 점은 찢긴 줄처럼 보인다"""
    far = np.linalg.norm(R.m, axis=-1); x, y = G.P.xy(R.m / far[:, None]); i, j = np.clip(np.round(y), 0, GH - 1).astype(int), np.round(x).astype(int) % GW; size = np.sqrt(np.trace(R.C, axis1=-2, axis2=-1)) / far * GW / (2 * math.pi); bare = (pick < .5) & ~inside; out = wide(lambda q: cv2.distanceTransform(q, cv2.DIST_L2, 5), (pick < .5).astype(np.uint8), 8)[i, j] > STRAY
    for k in range(5): N = wide(lambda q: cv2.erode(q, np.ones((2 * k + 1, 2 * k + 1), np.uint8)), np.where(bare, L, 99).astype(np.float32), 8); out |= (size >= k) & (np.log(far) > N[i, j] + .12)
    return R[~out]


def upright(a, drawn=False, seen=None):
    import clean
    for f in ([clean.stand] if drawn else []) + [clean.straight, lambda b: clean.rods(b, seen)]:               # drawn: AI가 그려 넣은 쪽. seen: 먼저 놓인 방향에서 잰 거리
        b = a.copy()
        try: f(b); a = b
        except Exception: traceback.print_exc()
    return a


def hem(G, L0, M, zone=5.):
    """앞 화면의 테두리. 화면 끝에서는 그 너머를 모르고 잰 거리라 틀리기 쉽고, 둘레와 만나는 곳이 종이처럼 들뜬다. 바깥까지 함께 보고 잰 거리(M)로 끝으로 갈수록 옮겨 가게 할 양을 돌려준다.
    말뚝이나 그네 기둥은 두 쪽이 한두 칸 어긋나 있어 따로 재면 토막토막 부러지므로, 몇 도 안에서 고르게 나타나는 차이만 쓰고 혼자 튀는 칸은 가볍게 친다"""
    inside = np.isfinite(L0); deep = cv2.distanceTransform(inside.astype(np.uint8), cv2.DIST_L2, 5) / GW * 360; t = np.clip(1 - deep / zone, 0, 1); d = np.where(inside & np.isfinite(M), np.nan_to_num(M) - np.nan_to_num(L0), 0).clip(-1, 1).astype(np.float32); ok = (inside & np.isfinite(M)).astype(np.float32)
    from scipy.ndimage import distance_transform_edt
    far, (i, j) = distance_transform_edt(~inside, return_indices=True); near = far < 9; d = np.where(near, d[i, j], 0); w = near * ok[i, j]; g = lambda x, k: wide(lambda q: cv2.GaussianBlur(q, (0, 0), GW / 360 * k), x.astype(np.float32), 24)      # 맨 끝의 몇 칸은 거리를 읽지 않았으니 바로 안쪽만큼 옮긴다
    for _ in range(8): D = g(d * w, 1.1) / np.maximum(g(w, 1.1), 1e-4); w = near * ok[i, j] / (1 + ((d - D) / .06) ** 2)
    w = near * ok[i, j] / (1 + ((d - D) / .08) ** 2) ** 2; D = (g(d * w, .4) + .02 * D) / (g(w, .4) + .02); return np.where(near, D * t * t * (3 - 2 * t), 0)


def skin(P, shell, inside, thin, walk):
    """껍질에 입힐 그림. 튀어나온 것은 색 점이 맡으니 지우고 둘레의 색으로 메운다.
    앞 화면 안쪽은 원래의 점들이 맡고 껍질은 조금 뒤에서 그 틈으로만 비친다. 가까운 곳은 옆으로 걸을 때 무늬가 이중으로 보이지 않게 흐리게 하고, 걸어도 거의 안 어긋나는 먼 곳(산, 하늘)은 또렷하게 둔다. 아주 먼 점들은 껍질보다 뒤에 있어서 껍질의 그림만 보인다"""
    big = lambda a: cv2.resize(a, (P.w, P.h), interpolation=cv2.INTER_LINEAR); e = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * n + 1, 2 * n + 1)); small = lambda a: cv2.resize(a, (GW, GH), interpolation=cv2.INTER_AREA); step = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1)); pic = P.rgb.copy()
    def fill(ok):      # 가까이 아는 색이 있으면 그 색으로, 없으면 넓게 퍼뜨린 색으로
        z = small(pic).astype(np.float32); o = Q.spread(z, ok).astype(np.float32); k = ok.astype(np.float32)
        for n in (9, 3.5, 1.5): w = cv2.GaussianBlur(k, (0, 0), n); m = np.clip(w / .12, 0, 1)[..., None]; o = o * (1 - m) + cv2.GaussianBlur(z * k[..., None], (0, 0), n) / np.maximum(w, 1e-4)[..., None] * m
        return big(o)
    hide = big(wide(lambda x: cv2.dilate(x, np.ones((3, 3), np.uint8)), thin.astype(np.uint8), 4)) > 0
    if hide.any(): m = cv2.GaussianBlur(hide.astype(np.float32), (0, 0), 2)[..., None]; pic = (pic * (1 - m) + fill(cv2.resize(hide.astype(np.uint8), (GW, GH), interpolation=cv2.INTER_NEAREST) == 0) * m).clip(0, 255).astype(np.uint8)
    deep = cv2.distanceTransform(inside.astype(np.uint8), cv2.DIST_L2, 5) / GW * 360; k = big(step((deep - .6) / 1.6).astype(np.float32))[..., None]; inner = big(cv2.GaussianBlur(small(pic), (0, 0), 5)).astype(np.float32); far = (step((shell - math.log(4 * walk)) / math.log(7 / 4)) * inside).astype(np.float32); core = (far > .5) & (cv2.dilate((inside & (far < .5)).astype(np.uint8), e(2)) == 0)
    if core.sum() > 40: m = big(cv2.GaussianBlur(core.astype(np.float32), (0, 0), .8))[..., None]; g = big(cv2.GaussianBlur(cv2.dilate(far, e(1)), (0, 0), 1))[..., None]; inner = inner * (1 - g) + (pic * m + fill(core) * (1 - m)) * g      # 가까운 물건의 테두리 색이 먼 그림에 묻어 유령처럼 남지 않게, 테두리에서는 먼 쪽 색으로 메운다
    return (pic * (1 - k) + inner * k).clip(0, 255).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("job", type=Path); ap.add_argument("nui", type=Path); o = ap.parse_args(); J = o.job.resolve(); nui = o.nui.resolve(); A = J / "around"; A.mkdir(exist_ok=True); say("사방의 풍경을 3D로 펴고 있어요")
    cam = json.loads((J / "scene/camera.json").read_text()); f, w, h = cam["focal_px"], cam["width"], cam["height"]; half, top = math.atan(w / 2 / f), math.atan(h / 2 / f); import clean
    if (A / "pano.png").exists(): P = Q.Pano(rgb=cv2.imread(str(A / "pano.png")))
    else: import step2_paint; P = step2_paint.start(J)[0]
    G = Grid(); front = Q.View(w, h, f); _, a0, _ = clean.load(J / "scene/scene.ply"); L0 = np.log(G.take(front, reach(a0), .97)); z = a0[..., 2]; walk = max(1e-3, min(.5 * float(np.median(z)), 1.4 * float(np.quantile(z, .15)))); lim = math.log(28 * walk); L0 = np.minimum(L0, lim)      # walk: 걸어 다닐 수 있는 거리 (web/js/main.js의 reach). 그 28배보다 먼 산과 하늘은 걸어도 거의 안 움직이니 모두 같은 거리로 본다
    edge = cv2.distanceTransform(np.isfinite(L0).astype(np.uint8), cv2.DIST_L2, 5) / GW * 360; ref = np.where(edge > min(4., .3 * edge.max()), L0, np.nan)      # 화면 테두리의 거리는 믿지 않고, 바깥까지 함께 본 쪽을 따른다
    keep = []; mean = {}; flat = None; tx, ty = (np.abs(np.degrees(np.arctan(((np.arange(W) + .5) / W - .5) * n / f))) for n in (w, h)); sure = (tx < math.degrees(half) - min(4, .3 * math.degrees(half)))[None] & (ty < math.degrees(top) - min(4, .3 * math.degrees(top)))[:, None]; placed = [(front, np.where(sure, np.log(reach(a0)), np.nan), .97)]; report = dict(steps=[])
    try:
        S = None; hold = os.environ.get("VALLEY_KEEP")                              # hold: 시험용. SHARP의 결과를 남겨 두고 다음에 다시 쓴다
        for i, yaw in enumerate(YAW):
            say(f"사방의 풍경을 3D로 펴고 있어요 ({i + 1}/{N})"); v = Q.square(1536, FOV, yaw); old = A / f"sharp{i}.npy"
            if hold and old.exists(): a = np.load(old).astype("<f4")
            else: S = S or Sharp(nui); a = table(*S(P.see(v), v.f)); clean.border(a); clean.veil(a); hold and np.save(old, a)
            mine = np.minimum(np.log(G.take(v, reach(a))), lim + 1); fix, s = fit(G, ref, mine, flat, i == 0); put = np.minimum(mine + fix, lim); flat = ground(G, np.where(np.isfinite(ref), ref, put)) if i == 0 else flat; up = bed(G, put); k = G.give(v, np.where(up < put - 1e-6, up - mine, fix))
            a = a.copy(); a[..., :3] *= np.exp(k)[None, ..., None]; a[..., 7:10] += k[None, ..., None]; a = upright(a, True, before(v, placed)); placed.append((v, np.log(reach(a)), .985)); mine = np.minimum(np.log(G.take(v, reach(a))), lim)      # 거리를 다 맞춘 다음에 말뚝을 세운다
            away = np.abs(np.angle(np.exp(1j * (G.yaw - math.radians(yaw))))); mean[i] = (away, mine); keep.append((v, a)); ref = np.where(np.isfinite(ref), ref, mine); report["steps"].append(dict(yaw=yaw, scale=round(math.exp(s), 3), flat=flat is not None)); print(report["steps"][-1], flush=True)
        del S
    except Exception as e: traceback.print_exc(); report["why"] = f"{type(e).__name__}: {e}"; keep = []
    if keep:                                                       # 방향의 경계에서는 두 쪽을 섞는다
        num, den = np.zeros((GH, GW)), np.zeros((GH, GW)); half_step = math.pi / N
        for away, mine in mean.values(): k = np.clip((half_step + .06 - away) / .12, 0, 1) * np.isfinite(mine); num += np.nan_to_num(mine) * k; den += k
        L = np.where(den > 1e-3, num / np.maximum(den, 1e-3), np.nan)
    else: L = mirror(G, L0, half, top)
    if keep:                                                       # 화면 테두리의 점들을 둘레와 이어지게 앞뒤로 옮긴다 (보는 방향 그대로라 정면 모습은 같다)
        try:
            move = hem(G, L0, L); k = np.clip(G.give(front, move), -1, 1); k[np.abs(k) < 1e-3] = 0; head, a0, rest = clean.load(J / "scene/scene.ply"); K = clean.still(a0, k); a0[..., :3] *= np.exp(K)[..., None]; a0[..., 7:10] += K[..., None]; a0 = upright(a0)
            (J / "scene/scene.ply").write_bytes(head + a0.astype("<f4").tobytes() + rest); L0 = np.where(np.isfinite(L0), np.minimum(np.log(G.take(front, reach(a0), .97)), lim), np.nan); print(f"테두리를 둘레에 맞춘 정도: 가운데 값 {np.median(np.abs(k[k != 0])) if (k != 0).any() else 0:.3f}", flush=True)
        except Exception: traceback.print_exc()
    inside = np.isfinite(L0); L = np.where(inside, L0, L); L = floor(G, L)
    if (A / "know.png").exists() and keep:
        try: report["sky"] = sky(G, P, cv2.imread(str(A / "know.png"), 0).astype(np.float32) / 255, L, lim)
        except Exception: traceback.print_exc()
    pick, thin, back, L = standing(L, walk, lim); report["walk"] = round(walk, 3)
    parts = []; grow = json.loads((J / "world.json").read_text()).get("grow", 1.) if (J / "world.json").exists() else 1.
    for (v, a), yaw in zip(keep, YAW):
        T = splats(a); T.a = T.a * ~(np.log(np.linalg.norm(T.m, axis=-1)) > lim); F, B = layers(T, grow); c = (np.arange(W) + .5) / W; x, y = np.meshgrid((c - .5) * v.w / v.f, (c - .5) * v.h / v.f); d = np.stack([x, y, np.ones_like(x)], -1) @ v.R.T; ya, pi = Q.angles(d)
        mine = np.abs(np.angle(np.exp(1j * (ya - math.radians(yaw))))) <= math.pi / N + .004; pic = (d[..., 2] > 0) & (np.abs(d[..., 0]) < d[..., 2] * w / 2 / f * .995) & (np.abs(d[..., 1]) < d[..., 2] * h / 2 / f * .99); ok = mine & ~pic & (G.give(v, pick) > .5); F.a = F.a * ok; B.a = B.a * ok; B = pairs(B, 9.); near, _ = reduce(F, grow); near = near[near.a > .04]
        U = join([near, B]); own = sector(U, v, np.log(reach(a)), yaw, w / 2 / f, h / 2 / f); U = U[own]; m = U.m @ v.R.T
        parts.append(Splats(m, v.R @ U.C @ v.R.T, U.c, U.a))
    if parts: R = tuck(G, join(parts), L, pick, inside); R = R[np.lexsort((R.m[:, 0], R.m[:, 1], R.m[:, 2] // .5))]; (A / "ring.spz").write_bytes(spz(R)); print(f"튀어나온 것들의 점 {len(R.a):,}개, {(A / 'ring.spz').stat().st_size / 1e6:.1f} MB", flush=True)
    # 껍질: 튀어나온 것을 뺀 거리와 그림. 앞 화면에서는 원래의 점들보다 조금 뒤에 둔다
    shell = np.where(thin, back, L); shell = shell + np.where(inside, .045, .012); pic = skin(P, shell, inside, thin & (inside | bool(parts)), walk)
    cv2.imwrite(str(A / "pano.jpg"), pic, [cv2.IMWRITE_JPEG_QUALITY, 88]); g = cv2.resize(shell.astype(np.float32), (TW, TH), interpolation=cv2.INTER_AREA); lo, hi = float(g.min()), float(g.max()); u = np.round((g - lo) / max(hi - lo, 1e-6) * 65535).astype("<u2")
    (A / "around.json").write_text(json.dumps(dict(version=1, w=TW, h=TH, lo=lo, hi=hi, depth=base64.b64encode(gzip.compress(u.tobytes(), 9, mtime=0)).decode(), pano="pano.jpg", ring="ring.spz" if parts else None, half=half, top=top, solid=bool(keep), **report))); hold and np.save(A / "log.npy", L.astype(np.float32)); say("사방이 이어진 공간이 됐어요")
    if report.get("why"): sys.exit(f"SHARP 없이 거리도 뒤집어 이었습니다. {report['why']}")


if __name__ == "__main__": main()
