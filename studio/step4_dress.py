"""4단계 (뒷부분): 색 점(Gaussian) 주인공에 움직임을 붙이고, 영상의 모든 프레임으로 색을 다듬는다 (ActionMeshV2 venv에서 실행, 그래픽카드는 쓰지 않는다)
   python step4_dress.py <작업폴더>
step3_splat.py의 점들과 step4_move.py의 움직임은 같은 첫 장면에서 나와서 서로 겹친다. 순서대로
  1. 영상 속 윤곽에 맞춰 점들을 모델 위에 정확히 올리고
  2. 뼈 256개로 움직임을 옮겨 붙이고 (앱의 Spark가 한 번에 다룰 수 있는 개수)
  3. 프레임마다 실제로 보이는 점을 찾아 그 자리의 영상 색을 모은다. 한 번도 안 보인 곳은 이웃의 색 차이만 부드럽게 이어받는다.
사진처럼 움직임이 없는 주인공은 몸 전체를 부드럽게 휘어 살아 있는 듯한 움직임을 지어낸다 (lively).
출력: anim/hero.json (점, 뼈, 움직임), dress.json (프레임마다 맞춘 크기와 위치)"""
import base64, gzip, json, math, struct, sys, time
from pathlib import Path

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter1d, maximum_filter
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import dijkstra
from scipy.sparse.linalg import cg
from scipy.spatial import cKDTree

BONES, FAR = 256, 1 / 3.6; T0 = time.time()      # FAR: 1 / 영상 카메라까지의 거리 (모델 키의 절반이 1일 때)


def lap(s): print(f"{s}  ({time.time() - T0:.0f}초)", flush=True)


# ---------------------------------------------------------------- animated.glb 읽기
KIND = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; WIDE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def matrix(q):
    x, y, z, w = np.moveaxis(q, -1, 0); return np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(*q.shape[:-1], 3, 3)


def moving(path):
    """움직이는 모델 -> 점 [프레임, 점, 3], 면"""
    b = path.read_bytes(); n = struct.unpack("<I", b[12:16])[0]; g = json.loads(b[20:20 + n]); b = b[28 + n:]

    def get(i):
        a = g["accessors"][i]; v = g["bufferViews"][a["bufferView"]]; t, k = np.dtype(KIND[a["componentType"]]), WIDE[a["type"]]; o = v.get("byteOffset", 0) + a.get("byteOffset", 0); s = (v.get("byteStride") or t.itemsize * k) // t.itemsize; r = np.frombuffer(b, t, (a["count"] - 1) * s + k, o); return np.stack([r[j::s][:a["count"]] for j in range(k)], 1)
    p = g["meshes"][0]["primitives"][0]; v, f = get(p["attributes"]["POSITION"]), get(p["indices"]).reshape(-1, 3).astype(int); sk = g["skins"][0]; J = sk["joints"]; at = {n: i for i, n in enumerate(J)}; inv = get(sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1); an = g["animations"][0]; F, K = g["accessors"][an["samplers"][0]["input"]]["count"], len(J)
    TR, RO, up = np.zeros((F, K, 3)), np.tile([0, 0, 0, 1.], (F, K, 1)), {c: n for n, d in enumerate(g["nodes"]) for c in d.get("children", [])}
    for i, n in enumerate(J): TR[:, i] = g["nodes"][n].get("translation", [0, 0, 0]); RO[:, i] = g["nodes"][n].get("rotation", [0, 0, 0, 1])
    for c in an["channels"]:
        i, w = at[c["target"]["node"]], c["target"]["path"]
        if w == "translation": TR[:, i] = get(an["samplers"][c["sampler"]]["output"])
        elif w == "rotation": RO[:, i] = get(an["samplers"][c["sampler"]]["output"])
    M = np.zeros((F, K, 4, 4)); M[..., :3, :3] = matrix(RO); M[..., :3, 3] = TR; M[..., 3, 3] = 1; W = M.copy()
    for i, n in enumerate(J):
        if up.get(n) in at: W[:, i] = M[:, at[up[n]]] @ M[:, i]
    A = W @ inv[None]; jo, we = get(p["attributes"]["JOINTS_0"]).astype(int), get(p["attributes"]["WEIGHTS_0"]); h = np.concatenate([v, np.ones((len(v), 1))], 1); P = np.stack([np.einsum("nk,nkij,nj->ni", we, A[t][jo][:, :, :3], h) for t in range(F)]).astype(np.float32)
    u, inv = np.unique(np.round(v * 1e5).astype(np.int64), axis=0, return_inverse=True); inv = inv.reshape(-1); first = np.full(len(u), -1); first[inv[::-1]] = np.arange(len(v))[::-1]; f = inv[f]; f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]; return P[:, first], f      # 색 때문에 갈라졌던 점은 다시 하나로


# ---------------------------------------------------------------- 보는 방향, 비추기
def turn(v, yaw, pitch):
    """step3_character.py와 같은 회전: 모델 -> 영상을 보는 방향"""
    y, p = np.radians(yaw), np.radians(pitch); R = np.array([[np.cos(y), 0, -np.sin(y)], [0, 1, 0], [np.sin(y), 0, np.cos(y)]]) @ np.array([[1, 0, 0], [0, np.cos(p), np.sin(p)], [0, -np.sin(p), np.cos(p)]]); return v @ R, R


def disc(u, v, N, r=0): im = np.zeros((N, N), np.uint8); x, y = ((u + 1) / 2 * N).astype(int), ((v + 1) / 2 * N).astype(int); ok = (x >= 0) & (y >= 0) & (x < N) & (y < N); im[y[ok], x[ok]] = 1; return cv2.dilate(cv2.morphologyEx(im, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)), np.ones((2 * r + 1,) * 2, np.uint8)) > 0 if r else cv2.morphologyEx(im, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) > 0
def iou(a, b): return (a & b).sum() / max(1, (a | b).sum())


def peek(im, x, y):
    """그림에서 점 자리(소수)의 값. remap은 한 줄에 32767개까지만 받아서 네모로 접는다"""
    n = len(x); m = -(-n // 256) * 256; f = lambda v: np.pad(v.astype(np.float32), (0, m - n)).reshape(-1, 256); r = cv2.remap(im, f(x), f(y), cv2.INTER_LINEAR); return r.reshape(m, *r.shape[2:])[:n]


def climb(score, q, step, rounds=5):
    """값을 하나씩 조금 바꿔 보며 점수가 가장 높은 곳으로"""
    best = score(q)
    for _ in range(rounds):
        for d in range(len(q)):
            for s in (-1, 1):
                while True:
                    n = list(q); n[d] += s * step[d]; v = score(n)
                    if v <= best + 1e-4: break
                    best, q = v, n
        step = [s / 2 for s in step]
    return q, best


def light(im, a):
    """맞춰 보기 쉽게: 회색, 바깥은 중간 밝기"""
    g = cv2.cvtColor(im, cv2.COLOR_RGB2GRAY).astype(np.float32); return (g * a + 127 * (1 - a)).astype(np.uint8)


def spread(P, F, n):
    """모델 위에 고르게 퍼진 뼈 자리 n개와, 점마다 가까운 뼈 4개 (표면을 따라 잰 거리: 팔이 배에 붙지 않게)"""
    E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); E = np.unique(np.sort(E, 1), axis=0); d = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1) + 1e-6; m = len(P); G = coo_matrix((np.r_[d, d], (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), (m, m)).tocsr(); n = min(n, m)
    pick = [int(np.argmax(np.linalg.norm(P - P.mean(0), axis=1)))]; far = np.linalg.norm(P - P[pick[0]], axis=1)
    for _ in range(n - 1): j = int(far.argmax()); pick.append(j); far = np.minimum(far, np.linalg.norm(P - P[j], axis=1))
    gap = np.median(np.sort(cKDTree(P[pick]).query(P[pick], 2)[0][:, 1])); D = dijkstra(G, indices=pick, limit=5 * gap); near = np.argsort(D, 0)[:4].T; dn = np.take_along_axis(D.T, near, 1); lost = ~np.isfinite(dn[:, 0])
    if lost.any(): dd, jj = cKDTree(P[pick]).query(P[lost], 4); near[lost], dn[lost] = jj, dd
    w = np.exp(-(np.where(np.isfinite(dn), dn, 1e9) / (.9 * gap)) ** 2); w[:, 0] += 1e-9; return pick, near, w / w.sum(1, keepdims=True), D, G


def snug(A, G, X, rounds=(60., 25., 10., 5., 3.)):
    """모양 모델의 몸(A)을 새 점들의 몸(X)에 부드럽게 포갠다 -> 옮긴 자리. 손이나 다리의 자리가 조금 달라도 같은 부위끼리 만나게: 처음에는 뻣뻣하게, 갈수록 유연하게"""
    B = (G > 0).astype(float); L = diags(np.asarray(B.sum(1)).ravel()) - B; Y = A.astype(float).copy(); T = cKDTree(X); some = X[:: max(1, len(X) // 40000)]; m = len(A); reach = .12 * np.ptp(X, 0).max()
    for stiff in rounds:
        d, j = T.query(Y); w = np.exp(-(d / reach) ** 2); num = (X[j] - Y) * w[:, None]; den = w.copy(); d, j = cKDTree(Y).query(some); u = np.exp(-(d / reach) ** 2) * m / len(some); np.add.at(num, j, (some - Y[j]) * u[:, None]); np.add.at(den, j, u); M = diags(den + 1e-3) + stiff * L; Y += np.stack([cg(M, num[:, c], rtol=1e-3, maxiter=300)[0] for c in range(3)], 1)
    return Y


def bones(P, pick, D):
    """뼈마다 둘레 점들이 프레임마다 어떻게 돌고 옮겨 갔는지 -> 회전, 이동 (x' = R x + t)"""
    T, K = len(P), len(pick); R, t = np.zeros((T, K, 3, 3)), np.zeros((T, K, 3))
    for b in range(K):
        j = np.argsort(D[b])[:80]; j = j[np.isfinite(D[b][j])]; j = j if len(j) >= 8 else np.argsort(np.linalg.norm(P[0] - P[0][pick[b]], axis=1))[:24]; w = np.exp(-(D[b][j] / max(1e-6, np.median(D[b][j]))) ** 2)[:, None] if np.isfinite(D[b][j]).all() else np.ones((len(j), 1)); w = w / w.sum(); a = P[0][j].astype(float); ca = (a * w).sum(0)
        for i in range(T):
            c = P[i][j].astype(float); cc = (c * w).sum(0); U, _, Vt = np.linalg.svd(((a - ca) * w).T @ (c - cc)); s = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))]); R[i, b] = Vt.T @ s @ U.T; t[i, b] = cc - R[i, b] @ ca
    return R, t


def quat(R):
    """회전 행렬 -> xyzw"""
    m = R.reshape(-1, 3, 3); q = np.zeros((len(m), 4)); K = np.zeros((len(m), 4, 4)); a = lambda i, j: m[:, i, j]
    K[:, 0, 0] = a(0, 0) - a(1, 1) - a(2, 2); K[:, 1, 1] = a(1, 1) - a(0, 0) - a(2, 2); K[:, 2, 2] = a(2, 2) - a(0, 0) - a(1, 1); K[:, 3, 3] = a(0, 0) + a(1, 1) + a(2, 2); K[:, 0, 1] = K[:, 1, 0] = a(0, 1) + a(1, 0); K[:, 0, 2] = K[:, 2, 0] = a(0, 2) + a(2, 0); K[:, 1, 2] = K[:, 2, 1] = a(1, 2) + a(2, 1); K[:, 0, 3] = K[:, 3, 0] = a(2, 1) - a(1, 2); K[:, 1, 3] = K[:, 3, 1] = a(0, 2) - a(2, 0); K[:, 2, 3] = K[:, 3, 2] = a(1, 0) - a(0, 1)
    q = np.linalg.eigh(K)[1][:, :, -1]; return (q * np.where(q[:, 3:] < 0, -1, 1)).reshape(*R.shape[:-2], 4)


def mulq(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0); return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def skin(X, near, w, R, t, i): return np.einsum("nk,nkd->nd", w, np.einsum("nkij,nj->nki", R[i][near], X) + t[i][near])      # 앱은 dual quaternion으로 섞지만 차이는 눈에 안 띈다


def reshape(P, F, a4, fit, k, N):
    """모양 모델이 영상보다 길쭉하거나 뚱뚱하게 나오면(옆모습 물고기 등) 첫 장면의 윤곽에 맞춰 가로와 세로를 바로잡는다"""
    R = turn(P[0][:1].astype(float), fit["yaw"], fit["pitch"])[1]; V = P[0] @ R; w = np.random.default_rng(1).dirichlet([1, 1, 1], len(F)); D = np.einsum("nk,nkd->nd", w, V[F]); D = np.concatenate([D, V]); s1 = 1 / (1 - FAR * (D[:, 2] - D[:, 2].mean())); x, y = D[:, 0] * k * s1, -D[:, 1] * k * s1
    want = cv2.resize((a4[..., 3] > 127).astype(np.uint8), (N, N), interpolation=cv2.INTER_AREA) > 0; q, hit = climb(lambda q: iou(disc(fit["cx"] + x * q[0] + q[2], fit["cy"] + y * q[1] + q[3], N), want) if .62 < q[0] / q[1] < 1.6 and .6 < q[0] * q[1] < 1.6 else 0, [1., 1., 0., 0.], [.08, .08, .03, .03], 6)
    print("모양을 영상 비율로:", np.round(q, 3), "방향", fit["yaw"], "겹침", round(float(hit), 3)); return ((P @ R) * [q[0], q[1], 1.] + [q[2] / k, -q[3] / k, 0]) @ R.T, hit


def cover(P, F, a4, n=150000):
    """모델 표면을 고르게 덮는 납작한 점들. 색은 비워 두고(전체의 가운데 색) 나중에 영상에서 모은다"""
    tri = P[F]; c = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); area = np.linalg.norm(c, axis=1) / 2; at = np.cumsum(area); f = np.searchsorted(at, (np.arange(n) + .5) / n * at[-1]).clip(0, len(F) - 1); i = np.arange(n); u, v = (.5 + i * .7548776662466927) % 1, (.5 + i * .5698402909980532) % 1; o = u + v > 1; u[o], v[o] = 1 - u[o], 1 - v[o]
    w = np.stack([1 - u - v, u, v], 1); X = np.einsum("nk,nkd->nd", w, tri[f]); vn = np.zeros_like(P); [np.add.at(vn, F[:, a], c) for a in range(3)]; vn /= np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12; m = np.einsum("nk,nkd->nd", w, vn[F[f]]); m /= np.linalg.norm(m, axis=1, keepdims=True) + 1e-12
    ax = np.cross([0, 0, 1.], m); s = np.linalg.norm(ax, axis=1); h = np.arctan2(s, m[:, 2]) / 2; ax /= np.maximum(s, 1e-9)[:, None]; r = float(.75 * (at[-1] / n) ** .5); return X, np.c_[ax * np.sin(h)[:, None], np.cos(h)], np.tile([r, r, r * .15], (n, 1)).astype(np.float32), np.tile(np.median(a4[a4[..., 3] > 200][:, :3], 0) / 255, (n, 1)).astype(np.float32), np.full(n, .93, np.float32)


def lay(J, fit, P, F, crop, k, N):
    """step3_splat.py의 점들(위가 +Y, TripoSplat의 +X가 +Z)을 영상 윤곽과 모델에 맞춰 올린다. 잘 안 겹치면 None"""
    S = np.load(J / "splat.npz")
    X, rgb, al, sc = S["xyz"].astype(np.float64), S["rgb"].astype(np.float32), S["alpha"].astype(np.float32), S["scale"].astype(np.float32); keep = (al > .02) & (sc.max(1) < .12); cam = S["camera"].reshape(-1); d = np.array([cam[1], cam[2], cam[0]]) if cam.size == 5 else np.array([0, 0, 1.]); d /= np.linalg.norm(d); near_k = float(np.clip(cam[3], 0, .8)) if cam.size == 5 else 0.
    A = crop[0][..., 3] > 127; small = cv2.resize(A.astype(np.uint8), (N, N), interpolation=cv2.INTER_AREA) > 0; ys, xs = np.where(A); H = A.shape[0]; box = np.array([xs.min(), xs.max() + 1, ys.min(), ys.max() + 1]) / H * 2 - 1; solid = np.where((al > .3) & keep)[0]; rng = np.random.default_rng(0); some = rng.choice(solid, min(40000, len(solid)), replace=False)

    def view(q):                                                    # 보는 방향(좌우, 위아래 각도)에 따른 축 세 개
        yaw, el = np.arctan2(d[0], d[2]) + q[0], np.arcsin(np.clip(d[1], -1, 1)) + q[1]; z = np.array([np.sin(yaw) * np.cos(el), np.sin(el), np.cos(yaw) * np.cos(el)]); r = np.cross([0, 1, 0], z); r /= np.linalg.norm(r); return np.stack([r, np.cross(z, r), z])
    def flat(V, x): p = x @ V.T; s = 1 / (1 - near_k * p[:, 2]); return p[:, 0] * s, p[:, 1] * s, p[:, 2]
    def place(q, x):
        u, v, z = flat(view(q), x); lo, hi = np.percentile(u, [.3, 99.7]), np.percentile(v, [.3, 99.7]); s = ((box[1] - box[0]) * (box[3] - box[2]) / ((lo[1] - lo[0]) * (hi[1] - hi[0]))) ** .5 * np.exp(q[2]); return s * (u - lo.mean()) + (box[0] + box[1]) / 2 + q[3], -s * (v - hi.mean()) + (box[2] + box[3]) / 2 + q[4], z, s, lo.mean(), hi.mean()
    # 위아래 각도는 새 모델이 스스로 예측한 것을 믿는다. 윤곽만 보면 몸이 8도쯤 기울어도 비슷하게 겹쳐서 주인공이 앞으로 넘어질 듯 서게 된다
    q, hit = climb(lambda q: iou(disc(*place(q, X[some])[:2], N), small) - .03 * abs(q[0]) - .15 * abs(q[1]), [0., 0., 0., 0., 0.], [.08, .08, .04, .03, .03]); u, v, z, s, mu, mv = place(q, X); V = view(q); g = s / k; print("점들과 영상 윤곽이 겹치는 정도", round(hit, 3), "각도", np.round(np.degrees(q[:2]), 1), "카메라", np.round(cam, 3))
    if hit < .72: print("영상과 잘 겹치지 않아 쓰지 않습니다"); return None
    Q = X @ V.T * g; Q[:, 0] += ((box[0] + box[1]) / 2 + q[3] - fit["cx"]) / k - mu * g; Q[:, 1] += -((box[2] + box[3]) / 2 + q[4] - fit["cy"]) / k - mv * g
    PV, RV = turn(P[0].astype(np.float64), fit["yaw"], fit["pitch"]); M = 96                                    # 앞면의 깊이를 모델과 맞춘다

    def depth(x, y, z, n=M):
        o = np.full(n * n, -np.inf); a, b = ((x + 1) / 2 * n).astype(int), ((y + 1) / 2 * n).astype(int); ok = (a >= 0) & (b >= 0) & (a < n) & (b < n); np.maximum.at(o, b[ok] * n + a[ok], z[ok]); return o.reshape(n, n)
    to = lambda p, c=fit: (c["cx"] + p[:, 0] * k, c["cy"] - p[:, 1] * k); tri = PV[F]; w3 = rng.dirichlet([1, 1, 1], len(F) * 2); dense = np.einsum("nk,nkd->nd", w3, np.concatenate([tri, tri])); a, b = depth(*to(dense), dense[:, 2]), depth(*to(Q[solid]), Q[solid, 2]); ok = np.isfinite(a) & np.isfinite(b); Q[:, 2] += np.median((a - b)[ok]); print("앞면 깊이 차이", np.round(np.percentile(np.abs((a - b)[ok] - np.median((a - b)[ok])), [50, 90]), 3))
    X = Q @ RV.T; rot = S["rot"][:, [1, 2, 3, 0]].astype(np.float64); rot = mulq(quat((RV @ V)[None])[0][None], rot / np.linalg.norm(rot, axis=1, keepdims=True)); sc = sc * g
    off = cv2.distanceTransform((~A).astype(np.uint8), cv2.DIST_L2, 5) / H * 2; ui, vi = ((u + 1) / 2 * H).astype(int).clip(0, H - 1), ((v + 1) / 2 * H).astype(int).clip(0, H - 1); keep &= off[vi, ui] < .035; X, rot, sc, rgb, al = X[keep], rot[keep], sc[keep], rgb[keep], al[keep]; return X, rot, sc, rgb, al


def skinned(X, rot, sc, rgb, al, n=224):
    """점들 -> 닫힌 표면. 점마다 납작한 원판을 격자에 찍고, 틈을 메우고, 속을 채운 뒤 겉면만 뜬다. 움직임 모델은 눈에 보이는 바로 이 몸으로 움직임을 계산한다"""
    from scipy.ndimage import binary_dilation, binary_erosion, binary_fill_holes, gaussian_filter
    from skimage.measure import marching_cubes
    import trimesh
    k = al > .3; X, sc, q, c = X[k], sc[k], rot[k] / np.linalg.norm(rot[k], axis=1, keepdims=True), rgb[k]; R = matrix(q); pts = [X]
    for a in (-1.2, -.6, .6, 1.2):
        for b in range(3): pts.append(X + R[:, :, b] * (sc[:, b] * a)[:, None])
    pts = np.concatenate(pts); lo, hi = np.percentile(X, .02, axis=0), np.percentile(X, 99.98, axis=0); h = float((hi - lo).max()) / n; pad = 10; lo = lo - pad * h; dim = np.ceil((hi - lo) / h).astype(int) + pad; g = np.zeros(dim, bool); f = ((pts - lo) / h).astype(int); ok = ((f >= 1) & (f < dim - 1)).all(1); g[tuple(f[ok].T)] = True
    near = binary_erosion(binary_fill_holes(binary_dilation(g, iterations=2)), iterations=2); core = binary_erosion(binary_fill_holes(binary_dilation(g, iterations=7)), iterations=11); solid = binary_fill_holes(near | core | g)      # core: 틈이 조금 큰 곳이 있어도 속은 채운다. 많이 깎아서 팔과 배 사이가 붙지는 않게
    v, fa, _, _ = marching_cubes(gaussian_filter(solid.astype(np.float32), .9), .38); m = trimesh.Trimesh((v + .5) * h + lo, fa[:, ::-1], process=True); part = m.split(only_watertight=False); big = max(len(x.faces) for x in part); m = trimesh.util.concatenate([x for x in part if len(x.faces) > .004 * big]); m.volume < 0 and m.invert()
    trimesh.smoothing.filter_taubin(m, iterations=6); import fast_simplification; v, fa = fast_simplification.simplify(m.vertices.astype(np.float32), m.faces.astype(np.int32), target_count=min(60000, len(m.faces) - 1)) if len(m.faces) > 60000 else (m.vertices, m.faces); m = trimesh.Trimesh(v, fa, process=False); part = m.split(only_watertight=False); m = max(part, key=lambda x: len(x.faces)) if max(len(x.faces) for x in part) > .97 * len(m.faces) else m
    j = cKDTree(X).query(np.asarray(m.vertices), 6)[1]; col = c[j].mean(1); m.visual = trimesh.visual.ColorVisuals(m, vertex_colors=np.c_[np.clip(col * 255, 0, 255), np.full(len(col), 255)].astype(np.uint8)); print(f"표면: 점 {len(m.vertices):,}개, 면 {len(m.faces):,}개, 조각 {len(part)}개, 닫힘 {m.is_watertight}, 부피 {m.volume:.3f}"); return m


def front(L, fit, k, a4, N=192):
    """앞모습에 뚫린 구멍. 새 모델은 가끔 배나 볼의 앞면을 빠뜨려 몸속 뒷면이 들여다보인다. 첫 장면에는 그 자리가 그대로 찍혀 있으니, 둘레의 깊이를 매끈하게 잇고 영상의 색으로 막는다.
    구멍으로 보는 자리: 윤곽 안인데 점이 없거나, 앞면이 움푹 꺼져 뒷면만 있고 색도 영상과 다른 곳. 다리 사이로 보이는 먼 다리처럼 제대로 보이는 깊은 곳은 색이 영상과 같다. 벌린 입처럼 작은 곳은 patched에 맡긴다"""
    X, rot, sc, rgb, al = L; R = turn(np.zeros((1, 3)), fit["yaw"], fit["pitch"])[1]; Q = X @ R; i = np.where(al > .3)[0]; i = i[np.argsort(Q[i, 2])]; A = cv2.erode((cv2.resize(a4[..., 3], (N, N), interpolation=cv2.INTER_AREA) > 127).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0; pic = cv2.resize(a4[..., :3], (N, N), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    u, v, z, r = (fit["cx"] + Q[i, 0] * k + 1) / 2 * N, (fit["cy"] - Q[i, 1] * k + 1) / 2 * N, Q[i, 2], np.sort(sc[i], 1)[:, 1] * k / 2 * N * 1.25; F, B, C = np.full((N, N), -np.inf), np.full((N, N), np.inf), np.zeros((N, N, 3), np.float32)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            a, b = np.floor(u).astype(int) + dx, np.floor(v).astype(int) + dy; ok = (a >= 0) & (b >= 0) & (a < N) & (b < N) & (np.hypot(a + .5 - u, b + .5 - v) < np.maximum(r, .75)); np.minimum.at(B, (b[ok], a[ok]), z[ok]); G = np.full((N, N), -1); G[b[ok], a[ok]] = np.where(ok)[0]; w = G >= 0; new = w & (z[G] > F); F[new] = z[G[new]]; C[new] = rgb[i[G[new]]]      # 뒤에서 앞으로 놓으니 마지막 것이 가장 앞
    none = ~np.isfinite(F); H = float(np.ptp(np.percentile(z, [2, 98]))); low = float(z.min()) - H; f = np.where(none | ~A, low, F).astype(np.float32); t = np.where(none | ~A, 0, F - B).astype(np.float32); K = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (43, 43)); E, thick = cv2.morphologyEx(f, cv2.MORPH_CLOSE, K), cv2.morphologyEx(t, cv2.MORPH_CLOSE, K)
    pit = A & (none | (E - f > .14 * H) & (t < .4 * thick)); n, lab, st, _ = cv2.connectedComponentsWithStats(pit.astype(np.uint8), connectivity=4); hole = np.zeros((N, N), bool)
    for j in range(1, n):
        m = lab == j; rim = (cv2.dilate(m.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0) & ~m; off = np.where(none[m], 1., np.abs(C[m] - pic[m]).mean(1)).mean()
        if max(20, .012 * A.sum()) <= m.sum() < .14 * A.sum() and (rim & A & ~pit).sum() > .55 * rim.sum() and off > .085: hole |= m
    if not hole.any(): return L
    hole = cv2.dilate(hole.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & A; know = A & ~pit & ~hole; d = np.where(know, F, 0).astype(np.float32); d[hole] = E[hole]; box = lambda x: cv2.boxFilter(x.astype(np.float32), -1, (3, 3), normalize=False, borderType=cv2.BORDER_CONSTANT); use = (know | hole).astype(np.float32); w = np.maximum(box(use), 1)
    for _ in range(500): d = np.where(hole, box(d * use) / w, d)      # 둘레의 깊이를 매끈하게 잇기
    e = 4; big = cv2.resize(d * use, (N * e, N * e), interpolation=cv2.INTER_LINEAR) / np.maximum(cv2.resize(use, (N * e, N * e), interpolation=cv2.INTER_LINEAR), 1e-3); y, x = np.where(cv2.resize(hole.astype(np.uint8), (N * e, N * e), interpolation=cv2.INTER_NEAREST) > 0); s = 2 / N / e / k; g = np.stack([-cv2.Sobel(big, cv2.CV_32F, 1, 0, scale=1 / 8)[y, x] / s, cv2.Sobel(big, cv2.CV_32F, 0, 1, scale=1 / 8)[y, x] / s, np.ones(len(y))], 1); g[:, :2] = np.clip(g[:, :2], -2.5, 2.5); g /= np.linalg.norm(g, axis=1, keepdims=True)
    p = np.stack([((x + .5) / (N * e) * 2 - 1 - fit["cx"]) / k, -((y + .5) / (N * e) * 2 - 1 - fit["cy"]) / k, big[y, x] - .3 * s], 1); ax = np.stack([-g[:, 1], g[:, 0], 0 * g[:, 0]], 1); m = np.linalg.norm(ax, axis=1); h = np.arctan2(m, g[:, 2]) / 2; ax /= np.maximum(m, 1e-9)[:, None]; q = mulq(quat(R[None])[0][None], np.c_[ax * np.sin(h)[:, None], np.cos(h)]); S = len(a4); col = a4[((y + .5) / (N * e) * S).astype(int).clip(0, S - 1), ((x + .5) / (N * e) * S).astype(int).clip(0, S - 1), :3] / 255.
    print(f"앞모습의 구멍을 막은 점 {len(y):,}개 (윤곽의 {hole.sum() / A.sum():.1%})"); return [np.concatenate([a, b]).astype(a.dtype) for a, b in zip(L, (p @ R.T, q, np.tile([s * 1.15, s * 1.15, s * .3], (len(y), 1)), col, np.full(len(y), .95)))]


def patched(L, P, F, n=220000):
    """새 모델이 만들지 않은 곳(벌린 입, 가려졌던 발목)은 점이 비어서 몸속이 들여다보인다. 닫힌 표면에서 그 자리를 찾아 납작한 점으로 메운다. 색은 둘레에서 가져오고, 영상의 어느 장면에서든 보이면 나중에 진짜 색이 된다"""
    X, rot, sc, rgb, al = L; see = np.where(al > .3)[0]; tree = cKDTree(X[see]); C = cover(P, F, np.full((1, 1, 4), 255, np.uint8), n); d, j = tree.query(C[0], 8); near = float(np.median(d[:, 0])); gap = d[:, 0] > max(.018, 2.2 * near)      # near: 점과 표면 사이의 보통 거리
    if gap.sum() < 40 or gap.mean() > .2: return L
    k = gap | (cKDTree(C[0][gap]).query(C[0])[0] < 1.5 * near) & (d[:, 0] > 1.2 * near); w = 1 / (d[k] + .4 * near); col = (rgb[see[j[k]]] * w[..., None]).sum(1) / w.sum(1)[:, None]; r = C[1][k]; m = np.stack([2 * (r[:, 0] * r[:, 2] + r[:, 1] * r[:, 3]), 2 * (r[:, 1] * r[:, 2] - r[:, 0] * r[:, 3]), 1 - 2 * (r[:, 0] ** 2 + r[:, 1] ** 2)], 1)
    print(f"빈 곳을 메운 점 {int(k.sum()):,}개"); return [np.concatenate([a, b]).astype(a.dtype) for a, b in zip(L, (C[0][k] - m * .65 * near, r, C[2][k] * 1.15, col, np.full(k.sum(), .95)))]


def upright(J, P, F, a4, N=160):
    """맞춤 정보와, 영상의 비율로 바로잡은 모양"""
    fit = json.loads((J / "fit.json").read_text()); k = fit["half_height"] / fit["model_half_height"]; fits = [fit] + ([dict(fit, yaw=0., pitch=0.)] if abs(fit["yaw"]) > 12 or abs(fit["pitch"]) > 8 else []); L = [reshape(P, F, a4, x, k, N) for x in fits]      # 예전 방식은 길쭉하게 나온 모양을 억지로 돌려 맞춰 놓기도 했다. 비율만 바꿔도 비슷하게 맞으면 영상을 보는 방향 그대로 둔다
    if len(L) > 1 and L[1][1] > L[0][1] - .05: fit = fits[1]; L = L[1:]; (J / "fit.json").write_text(json.dumps(fit))
    return fit, k, L[0][0].astype(np.float32)


def alone(a4):
    """모양 모델 없이: 영상 속 윤곽만으로 정한 자리와 크기, 그리고 깊이를 맞출 때 쓸 달걀 모양"""
    import trimesh
    A = a4[..., 3] > 127; ys, xs = np.where(A); q = np.array([xs.min(), xs.max() + 1, ys.min(), ys.max() + 1]) / len(A) * 2 - 1; w, h = (q[1] - q[0]) / 2, (q[3] - q[2]) / 2; k = max(w, h) / .95; m = trimesh.creation.icosphere(subdivisions=4)
    return dict(yaw=0., pitch=0., cx=float(q[:2].mean()), cy=float(q[2:].mean()), half_height=float(h), model_half_height=float(h / k), side_view=False, iou=1.), k, (np.asarray(m.vertices) * [w / k, h / k, .7 * min(w, h) / k]).astype(np.float32)[None], np.asarray(m.faces)


def body(J):
    """움직임을 계산하기 전에: 새 모델의 점들을 제자리에 올리고(laid.npz), 그 몸의 표면을 떠서 움직임 모델에 넣을 asset.glb를 바꾼다"""
    import os, trimesh
    a4 = cv2.cvtColor(cv2.imread(str(sorted((J / "crops").glob("*.png"))[0]), -1), cv2.COLOR_BGRA2RGBA); own = (J / "asset.glb").exists()
    if own: m = trimesh.load(J / "asset.glb", force="mesh", process=False); P, F = np.asarray(m.vertices, np.float32)[None], np.asarray(m.faces); fit, k, P = upright(J, P, F, a4)
    else: fit, k, P, F = alone(a4)
    L = lay(J, fit, P, F, [a4], k, 160)
    if L is None: sys.exit("새 몸이 영상과 덜 겹쳐서 모양 모델로 움직임을 계산합니다")
    try: L = front(L, fit, k, a4)
    except Exception as e: print("앞모습의 구멍 찾기는 건너뜁니다:", type(e).__name__, e)
    if not own: z = np.percentile(L[0][:, 2], [2, 98]).mean(); L[0][:, 2] -= z; (J / "fit.json").write_text(json.dumps(fit))      # 몸의 한가운데가 원점에 오게
    s = skinned(*L); first = len(L[0]); L = patched(L, np.asarray(s.vertices, np.float64), np.asarray(s.faces))
    if len(s.faces) < 2000 or s.volume < .02 * float(np.prod(np.ptp(L[0], 0))): sys.exit("새 몸의 표면을 뜨지 못해서 모양 모델로 움직임을 계산합니다")
    b = s.export(file_type="glb", include_normals=True); n = struct.unpack("<I", b[12:16])[0]; g = json.loads(b[20:20 + n]); g["materials"] = [dict(pbrMetallicRoughness=dict(metallicFactor=0., roughnessFactor=.8))]; g["meshes"][0]["primitives"][0]["material"] = 0; h = json.dumps(g).encode(); h += b" " * (-len(h) % 4); rest = b[20 + n:]; t = J / "asset.tmp"
    t.write_bytes(struct.pack("<4sII", b"glTF", 2, 20 + len(h) + len(rest)) + struct.pack("<I4s", len(h), b"JSON") + h + rest); own and os.replace(J / "asset.glb", J / "asset_shape.glb"); os.replace(t, J / "asset.glb"); np.savez(J / "laid.npz", fill=np.arange(len(L[0])) >= first, **dict(zip(("X", "rot", "sc", "rgb", "al"), L))); lap("움직임을 계산할 몸이 준비됨")


def lively(J, fps=12):
    """움직임이 없는 주인공(사진)에게: 땅에 섰으면 숨 쉬고, 둘러보고, 폴짝 뛴다. 땅에서 떨어져 있으면 헤엄치듯 몸을 물결치며 떠 있는다 -> 점 [프레임, 점, 3], 면. 첫 장면과 마지막 장면은 원래의 자세다"""
    import trimesh
    m = trimesh.load(J / "asset.glb", force="mesh", process=False); v, f = np.asarray(m.vertices, float), np.asarray(m.faces); u, inv = np.unique(np.round(v * 1e5).astype(np.int64), axis=0, return_inverse=True); inv = inv.reshape(-1); first = np.full(len(u), -1); first[inv[::-1]] = np.arange(len(v))[::-1]; f = inv[f]; f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]; v = v[first]
    place = json.loads((J / "place.json").read_text()) if (J / "place.json").exists() else {}; lands = .78 < place.get("below", 0) / max(1e-6, place.get("depth", 1)) < 1.36; lo, hi = v.min(0), v.max(0); H = hi[1] - lo[1]; c = (lo + hi) / 2; h = (v[:, 1] - lo[1]) / H; ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); out = []
    if lands:
        n = 5 * fps; top = v[h > np.quantile(h, .8)]; p = (top.min(0) + top.max(0)) / 2; span = max(np.ptp(v[:, 0]), np.ptp(v[:, 2])); w = ease(.42, .86, h) * np.exp(-(np.hypot(v[:, 0] - p[0], v[:, 2] - p[2]) / (.55 * max(span, .6 * H))) ** 4)      # 고개와 어깨: 위쪽일수록, 머리에서 가까울수록 많이 돈다
        for i in range(n + 1):
            t = i / fps; look = ease(.5, 1.1, t) - 1.8 * ease(1.9, 2.8, t) + .8 * ease(3.3, 3.9, t); breath = math.sin(2 * math.pi * t / 2.5) * (1 - ease(3.7, 4., t)); crouch = ease(3.95, 4.15, t) - ease(4.15, 4.28, t) + .8 * (ease(4.58, 4.68, t) - ease(4.7, 5., t)); air = max(0., 1 - ((t - 4.42) / .2) ** 2) if abs(t - 4.42) < .2 else 0.; stretch = .012 * breath - .11 * crouch + .05 * air
            Y = v.copy(); a = np.radians(24) * look * w; x, z = v[:, 0] - p[0], v[:, 2] - p[2]; Y[:, 0], Y[:, 2] = p[0] + np.cos(a) * x + np.sin(a) * z, p[2] - np.sin(a) * x + np.cos(a) * z; b = np.radians(5) * look * w; dy = v[:, 1] - (lo[1] + .6 * H); Y[:, 0] += -np.sin(b) * dy
            wide = 1 - .55 * stretch + .012 * breath * np.sin(np.pi * np.clip(h, 0, 1)); Y[:, 0] = c[0] + (Y[:, 0] - c[0]) * wide; Y[:, 2] = c[2] + (Y[:, 2] - c[2]) * wide; Y[:, 1] = lo[1] + (Y[:, 1] - lo[1]) * (1 + stretch) + .15 * H * air; out.append(Y)
    else:
        n = 4 * fps; d = v - c; ax = np.linalg.svd(d[:: max(1, len(d) // 5000)] * [1, .35, 1], full_matrices=False)[2][0]; ax[1] = 0; ax /= np.linalg.norm(ax) + 1e-9; side = np.array([-ax[2], 0, ax[0]]); s = d @ ax; L = np.abs(s).max(); s = s / L
        for i in range(n + 1):
            t = i / n * 2 * math.pi; on = float(ease(0, .12, i / n) * (1 - ease(.88, 1, i / n))); bend = .085 * L * (.2 + .8 * s ** 2) * np.sin(3 * t - 1.7 * s); roll = np.radians(4) * math.sin(t); Y = v + side * bend[:, None] * on; q = Y - c; y, z = q[:, 1], q @ side; Y = Y + on * ((np.cos(roll) - 1) * y - np.sin(roll) * z)[:, None] * np.array([0, 1., 0]) + on * (np.sin(roll) * y + (np.cos(roll) - 1) * z)[:, None] * side; Y[:, 1] += .05 * H * math.sin(2 * t) * on; out.append(Y)
    print("움직임을 지어냈습니다:", "땅에 선 몸" if lands else "떠 있는 몸", len(out), "프레임", flush=True); return np.stack(out).astype(np.float32), f


def main():
    J = Path(sys.argv[1])
    if "--body" in sys.argv: return body(J)
    alive = (J / "anim/animated.glb").exists(); (J / "anim").mkdir(exist_ok=True); P, F = moving(J / "anim/animated.glb") if alive else lively(J); files = sorted((J / "crops").glob("*.png"))[:len(P) if alive else 1]; crop = [cv2.cvtColor(cv2.imread(str(f), -1), cv2.COLOR_BGRA2RGBA) for f in files]; T, N = len(crop), 160; lap(f"움직임 {P.shape[0]}프레임, 점 {P.shape[1]:,}개")
    laid = dict(np.load(J / "laid.npz")) if (J / "laid.npz").exists() else None; same = laid is not None and np.median(cKDTree(P[0]).query(laid["X"][::50])[0]) < .02      # 움직임이 바로 이 점들의 몸으로 계산됐는지
    if same: fit = json.loads((J / "fit.json").read_text()); k = fit["half_height"] / fit["model_half_height"]
    else: fit, k, P = upright(J, P, F, crop[0], N)
    # ---- 1. 점들: 새 모델이 만든 것을 영상 윤곽에 맞춰 올리거나, 없으면 모델 표면을 촘촘히 덮는다
    R0 = turn(P[0][:1].astype(float), fit["yaw"], fit["pitch"])[1]; got = tuple(laid[x] for x in ("X", "rot", "sc", "rgb", "al")) if same else lay(J, fit, P, F, crop, k, N) if (J / "splat.npz").exists() else None
    X, rot, sc, rgb, al = got or cover(P[0].astype(float), F, crop[0]); RV = R0; got_model = got is not None; lap(f"점 {len(X):,}개" + ("를 모델에 올림" if got else "로 모델 표면을 덮음"))
    # ---- 2. 뼈. 다른 몸(모양 모델)의 움직임을 옮겨 올 때는 영상을 보는 방향으로 짝을 짓는다 (두 몸은 그 방향으로만 정확히 겹친다)
    pick, vn, vw, D, G = spread(P[0], F, BONES); R, t = bones(P, pick, D); flat = RV * [1, 1, .35]; own, at = (snug(P[0] @ flat, G, X[al > .3] @ flat), X @ flat) if got_model and not same else (P[0], X); dist, j = cKDTree(own).query(at, 4); jw = 1 / (dist + .004); jw /= jw.sum(1, keepdims=True); W = np.zeros((len(X), len(pick)), np.float32); rows = np.arange(len(X))
    for a in range(4):
        for b in range(4): np.add.at(W, (rows, vn[j[:, a], b]), jw[:, a] * vw[j[:, a], b])
    if got_model:                                                   # 이웃한 점들은 비슷하게 움직이도록 뼈의 무게를 고르게 편다 (다리와 배가 만나는 곳이 찢어지지 않게)
        kn = cKDTree(X).query(X, 13)[1]; A_ = coo_matrix((np.full(kn.size, 1 / 13, np.float32), (np.repeat(rows, 13), kn.ravel())), (len(X), len(X))).tocsr()
        for _ in range(2 if same else 6): W = A_ @ W
    near = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, near, 1); w /= w.sum(1, keepdims=True); err = max(np.sqrt(((skin(P[0], vn, vw, R, t, i) - P[i]) ** 2).sum(1).mean()) for i in range(T)); lap(f"뼈 {len(pick)}개, 움직임 오차 {err:.4f}")
    # ---- 3. 프레임마다 맞추고, 보이는 점의 색을 모은다
    fn = np.cross(P[0][F[:, 1]] - P[0][F[:, 0]], P[0][F[:, 2]] - P[0][F[:, 0]]); nrm = np.zeros_like(P[0]); [np.add.at(nrm, F[:, a], fn) for a in range(3)]; nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9; nrm = nrm[j[:, 0]]; solid = al > .25; got, sum4, sure, nudge = np.zeros((len(X), 3)), np.zeros(len(X)), np.zeros(len(X)), []; pose0 = None; far = FAR; Z = 320; dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    # A later colour fill must never paint over a source sample. Keep
    # independent support per frame, before the surface flood or mirroring.
    votes = np.zeros(len(X), dtype=np.uint16)
    for i in range(T):
        Y = skin(X, near, w, R, t, i) @ RV; a4 = crop[i]; am = a4[..., 3] > 127; ss = cv2.resize(am.astype(np.uint8), (N, N), interpolation=cv2.INTER_AREA) > 0; s1 = 1 / (1 - far * (Y[:, 2] - Y[:, 2].mean())); bu, bv = Y[:, 0] * k * s1, -Y[:, 1] * k * s1; pose0 = pose0 or [1., 0., 0.]; pts = np.where(solid)[0][::max(1, int(solid.sum() / 30000))]
        shape = lambda q: (fit["cx"] + bu * q[0] + q[1], fit["cy"] + bv * q[0] + q[2]); pose0, hit = climb(lambda q: iou(disc(*[c[pts] for c in shape(q)], N), ss), pose0, [.03, .02, .02], 4); nudge.append([round(float(c), 4) for c in pose0] + [round(float(hit), 3)]); uu, vv = shape(pose0); zz = Y[:, 2]
        x, y = ((uu + 1) / 2 * Z).astype(int), ((vv + 1) / 2 * Z).astype(int); ins = (x >= 1) & (y >= 1) & (x < Z - 1) & (y < Z - 1); top = np.full(Z * Z, -np.inf); m = ins & solid; np.maximum.at(top, y[m] * Z + x[m], zz[m]); top = maximum_filter(top.reshape(Z, Z), 5); see = ins.copy(); behind = np.full(len(zz), 9.); behind[ins] = top[y[ins], x[ins]] - zz[ins]; see &= behind < .07
        m = see & solid; num = np.zeros((Z * Z, 3)); den = np.zeros(Z * Z); np.add.at(num, y[m] * Z + x[m], rgb[m] * al[m, None]); np.add.at(den, y[m] * Z + x[m], al[m]); num, den = cv2.GaussianBlur(num.reshape(Z, Z, 3), (0, 0), 1), cv2.GaussianBlur(den.reshape(Z, Z), (0, 0), 1); mine = (np.clip(num / np.maximum(den, 1e-4)[..., None], 0, 1) * 255).astype(np.uint8); ma = np.clip(den * 3, 0, 1).astype(np.float32)
        if i == 0 and not got_model: fl = np.zeros((Z, Z, 2), np.float32)                      # 표면을 덮은 점들은 아직 색이 없지만 첫 장면과 이미 정확히 겹친다
        film = cv2.resize(a4[..., :3], (Z, Z), interpolation=cv2.INTER_AREA); fa = cv2.resize(a4[..., 3], (Z, Z), interpolation=cv2.INTER_AREA).astype(np.float32) / 255; fl = fl if i == 0 and not got_model else dis.calc(light(mine, ma), light(film, fa), None); fl = cv2.GaussianBlur(fl, (0, 0), 3); big = np.linalg.norm(fl, axis=2); fl[big > .08 * Z] = 0
        L = a4.shape[0]; solidm = cv2.erode((a4[..., 3] > 200).astype(np.uint8), np.ones((5, 5), np.uint8)); fx, fy = peek(fl, (uu + 1) / 2 * Z, (vv + 1) / 2 * Z).T; px, py = (uu + 1) / 2 * L + fx * L / Z, (vv + 1) / 2 * L + fy * L / Z; c = peek(a4[..., :3], px, py) / 255.; inside = peek(solidm.astype(np.float32), px, py)
        face = np.einsum("nd,nd->n", np.einsum("nij,nj->ni", R[i][near[:, 0]], nrm) @ RV, np.tile([0, 0, 1.], (len(X), 1))); ok = see * (inside > .95)
        if i == 0:
            if not got_model: ok = (inside > .95) * np.where(see, 1, .8 * np.clip(1.4 - behind / .4, 0, 1))      # 모양 모델은 부리나 이마를 실제보다 내밀기도 한다. 바로 뒤에 있는 앞면(눈 등)에도 같은 자리의 색을 준다
            g0 = np.clip((face - .08) / .22, 0, 1) * ok
            votes += (g0 > .5) & see
            c0 = c; rgb0 = rgb; rgb = rgb * (1 - g0[:, None]) + c * g0[:, None]; continue      # 점들이 나온 바로 그 장면: 조금이라도 보인 곳은 영상 그대로. 다음 장면부터는 이 색을 입힌 모습과 견준다
        g1 = np.clip((face - .3) / .4, 0, 1) * ok * np.clip((hit - .6) / .25, 0, 1); b = near[:, 0]; both = g0 * g1; e = np.abs(c - c0).mean(1); E = (np.bincount(b, e * both, len(pick)) + 3 * (e * both).sum() / max(1, both.sum())) / (np.bincount(b, both, len(pick)) + 3); g1 = g1 * np.exp(-(E[b] / .1) ** 2)      # 뼈 둘레마다 첫 장면과 색이 맞는지: 눈을 감거나 어긋난 부위는 쓰지 않는다
        votes += g1 > .5
        got += c * (g1 ** 4)[:, None]; sum4 += g1 ** 4; sure = np.maximum(sure, g1)      # 나머지 장면: 가장 똑바로 보인 순간들의 색을 주로
    rgb = rgb0; lap("모든 프레임에서 색을 모음"); more = sure * (1 - g0); conf = g0 + more; film = (c0 * g0[:, None] + got / np.maximum(sum4, 1e-9)[:, None] * more[:, None]) / np.maximum(conf, 1e-6)[:, None]; gap = np.where(conf[:, None] > .02, film - rgb, 0)
    m = len(P[0]); B = (G > 0).astype(float); L = diags(np.asarray(B.sum(1)).ravel()) - B

    def flood(v, w, fade):                                          # 아는 곳(w)의 값 v를 표면을 따라 모르는 곳으로 부드럽게 퍼뜨린다
        vc, vd = np.zeros(m), np.zeros((m, v.shape[1])); np.add.at(vc, j[:, 0], w); np.add.at(vd, j[:, 0], v * w[:, None]); vd /= np.maximum(vc, 1e-6)[:, None]; vc = np.minimum(1, vc / 3); M = L + diags(20 * vc + fade); x = np.stack([cg(M, 20 * vc * vd[:, c], rtol=1e-4, maxiter=600)[0] for c in range(v.shape[1])], 1); return np.einsum("nk,nkd->nd", jw, x[j])
    if got_model:                                                   # 다른 장면에서 가져온 색은 몇 픽셀 어긋날 수 있다. 새 모델이 또렷하게 만든 무늬(반대쪽 눈 등)가 그 색에서는 사라졌으면, 무늬는 두고 둘레의 색 차이만 받는다
        wide = lambda v: [v := A_ @ v for _ in range(10)][-1]; mine_, seen_ = rgb - wide(rgb), (rgb + gap) - wide(rgb + gap); size = np.linalg.norm(mine_, axis=1); same_ = (mine_ * seen_).sum(1) / np.maximum(size ** 2, 1e-6); lost_ = np.clip((size - .12) / .1, 0, 1) * np.clip((.75 - same_) / .3, 0, 1) * (more > g0)
        hold = conf[:, None] * (conf > .02)[:, None]; soft = wide(gap * hold) / np.maximum(wide(hold), .05); keep_ = wide(lost_[:, None]).clip(0, .34) / .34; keep_ = np.maximum(keep_, lost_[:, None]); guess = laid["fill"] if same and "fill" in laid else np.zeros(len(X), bool); keep_[guess] = 0;      # 메워 넣은 점의 색은 짐작일 뿐이라 영상의 색을 따른다
        rel = np.clip(rgb / np.maximum(wide(rgb), .05), 0, 1); rel[guess] = 1; gap = gap * (1 - keep_) + soft * rel * keep_; print(f"모델의 또렷한 무늬를 지킨 점 {int((keep_ > .5).sum()):,}개")
    if got_model: rgb = np.clip(rgb + conf[:, None] * gap + (1 - conf)[:, None] * flood(gap, conf, .004) * rel, 0, 1)      # 새 모델이 만든 색에, 보인 이웃과의 색 차이만 이어받는다 (멀어질수록 0으로). rel: 둘레보다 어두운 곳은 그만큼만 밝아진다. 까만 눈은 까맣게 남는다
    else:
        # 빛: 보인 곳에서 방향마다 얼마나 밝은지 (위는 하늘빛, 아래는 땅에서 되비친 빛) -> 걷어 내고 퍼뜨린 뒤 다시 비춘다
        A = np.c_[np.ones(len(X)), nrm[:, 0], nrm[:, 1]]; g = conf > .5; K = np.linalg.lstsq(A[g] * conf[g, None], film[g] @ [.3, .59, .11] * conf[g], rcond=None)[0]; lit = 1 + .8 * (np.clip(A @ K / max(K[0], .02), .68, 1.28)[:, None] - 1); base = np.where(conf[:, None] > .02, film, 0) / lit; have = conf.copy()
        # 좌우가 닮은 몸이면 안 보인 쪽은 보인 쪽의 거울 자리에서 가져온다 (옆모습으로 나온 물고기나 라마의 반대편)
        c0_ = (X.min(0) + X.max(0)) / 2; q = X[::max(1, len(X) // 4000)] - c0_; tq = cKDTree(q); span = np.ptp(X, 0).max(); axis = lambda f: np.array([np.cos(f), 0, np.sin(f)]); A_ = np.radians(np.arange(0, 180, 6))
        e = np.array([tq.query(q - 2 * (q @ axis(f))[:, None] * axis(f))[0].mean() / span for f in A_]); slim = np.array([np.ptp(q @ axis(f + np.pi / 2)) / max(1e-6, np.ptp(q @ axis(f))) for f in A_]); b = int(e.argmin()); longer = np.where((slim > 2.5) & (e < 1.35 * e[b]))[0]      # 앞뒤도 닮은 몸이면 길쭉한 쪽이 앞뒤다
        if len(longer): b = int(longer[e[longer].argmin()])
        f = A_[b]; flips = abs(float(axis(f) @ RV[:, 2])) > .8; print("닮은 정도", round(e[b], 4), "거울 방향", round(float(np.degrees(f))), "도", "길쭉함", round(slim[b], 1))
        if e[b] < .035 and not (flips and slim[b] < 2):              # 마주 본 주인공의 얼굴이 뒤통수에 찍히지 않게
            n = axis(f); know = np.where(conf > .6)[0]; Y = X - 2 * ((X - c0_) @ n)[:, None] * n; ny = nrm - 2 * (nrm @ n)[:, None] * n; d2, k2 = cKDTree(X[know]).query(Y, 6); src = know[k2]; w2 = (np.einsum("nd,nkd->nk", ny, nrm[src]) > .3) * np.exp(-(d2 / (.02 * span)) ** 2); t2 = np.clip(w2.sum(1), 0, 1); twin = np.einsum("nk,nkd->nd", w2 / np.maximum(w2.sum(1), 1e-6)[:, None], base[src])      # 점마다 거울 자리의 색
            twin = twin + flood(base - twin, conf * t2, .003); a = (1 - conf) * t2; base = (base * have[:, None] + twin * a[:, None]) / np.maximum(have + a, 1e-6)[:, None]; have = have + a; print(f"거울 자리에서 받은 점 {100 * (a > .5).mean():.0f}%")      # 양쪽이 다 보인 가운데 띠에서 두 쪽의 색 차이를 재서 이음매 없이 잇는다
        q = flood(np.c_[base, np.ones(len(X))], have, 1e-5); full = q[:, :3] / np.maximum(q[:, 3:], 1e-3); lost = q[:, 3] < .05      # 본 곳과 이어지지 않은 조각은 가장 가까운 본 곳의 색
        if lost.any() and (have > .5).any(): sure_ = np.where(have > .5)[0]; full[lost] = base[sure_[cKDTree(X[sure_]).query(X[lost])[1]]]
        rgb = np.clip((base * have[:, None] + full * (1 - have)[:, None]) * lit, 0, 1)
    lap(f"영상 색을 직접 받은 점 {100 * (conf > .5).mean():.0f}%, 겹침 {np.mean([n[3] for n in nudge]):.2f}")
    low, high = np.percentile(X[al > .3, 1], [.3, 99.7]); foot = X[(al > .3) & (X[:, 1] < low + .05 * (high - low))]; fx, fz = np.percentile(foot[:, 0], [8, 92]), np.percentile(foot[:, 2], [8, 92]); shade = dict(at=[round(float(c), 4) for c in (fx.mean(), np.percentile(X[al > .3, 1], .6), fz.mean())], r=[round(float(max(.06, np.ptp(c) / 2 + .05)), 4) for c in (fx, fz)])      # 그림자가 놓일 자리: 발이 디딘 넓이
    save(J, X, rot, sc, rgb, al, near, w, R, t, json.loads((J / "track.json").read_text())["fps"] if alive else 12, evidence=(conf > .02, votes >= 2) if alive else None); nudge = nudge if alive else nudge * json.loads((J / "track.json").read_text())["frames"]; n = np.array(nudge); n[:, :3] = gaussian_filter1d(n[:, :3], 1.5, axis=0, mode="nearest"); nudge = n.round(4).tolist()      # 프레임마다 조금씩 떨리지 않게
    dress = dict(nudge=nudge, bones=len(pick), error=float(err), seen=float((conf > .5).mean()), shade=shade)
    if alive:
        from eye_track import measure
        track = json.loads((J / "track.json").read_text())
        # Exclude synthetic padding from short clips and undo the reversal
        # used by the motion solver before recording the eyelid timing.
        count = track.get("frames", 0)
        if track.get("kind") == "film" and 5 <= count <= len(crop):
            eyes = measure(crop[:count])
            if eyes:
                if track.get("reverse"):
                    eyes["open"].reverse()
                dress["filmEyes"] = eyes
    (J / "dress.json").write_text(json.dumps(dress))
    print("::주인공에 영상의 색과 움직임을 입혔어요", flush=True)


def save(J, X, rot, sc, rgb, al, near, w, R, t, fps, *, evidence=None):
    """앱이 읽는 파일 하나로. 점마다 24바이트: 위치 3x2, 크기 3, 회전 3+1, 색 3, 투명도, 뼈 4, 무게 3 (넷째는 나머지)"""
    lo, hi = X.min(0), X.max(0); key = ((X - lo) / (hi - lo) * 1023).astype(np.int64); m = np.zeros(len(X), np.int64)
    for b in range(10):
        for a in range(3): m |= ((key[:, a] >> b) & 1) << (3 * b + a)
    o = np.argsort(m); X, rot, sc, rgb, al, near, w = X[o], rot[o], sc[o], rgb[o], al[o], near[o], w[o]                    # 가까운 점끼리 모으면 더 작게 눌린다
    pos = np.round((X - lo) / (hi - lo) * 65535).astype("<u2"); s8 = np.clip(np.round((np.log(np.maximum(sc, 1e-7)) + 12) * 16), 0, 255).astype(np.uint8); rot = rot / np.linalg.norm(rot, axis=1, keepdims=True) * np.where(rot[:, 3:] < 0, -1, 1); r8 = np.round(rot[:, :3] * 127 + 128).astype(np.uint8); c8 = np.round(rgb * 255).astype(np.uint8); a8 = np.round(np.clip(al, 0, 1) * 255).astype(np.uint8); w8 = np.round(w[:, :3] * 255).astype(np.uint8); n8 = near.astype(np.uint8); q = quat(R); T = len(R)
    if json.loads((J / "track.json").read_text()).get("reverse") and (J / "anim/animated.glb").exists(): q, t = q[::-1].copy(), t[::-1]                  # 거꾸로 놓고 계산한 움직임을 원래 순서로 (step1_cut.py의 backwards)
    for i in range(1, T): q[i] *= np.where((q[i] * q[i - 1]).sum(-1, keepdims=True) < 0, -1, 1)
    parts = [pos.T.tobytes(), s8.T.tobytes(), r8.T.tobytes(), c8.T.tobytes(), a8.tobytes(), n8.T.tobytes(), w8.T.tobytes(), q.astype("<f4").tobytes(), t.astype("<f4").tobytes()]; z = gzip.compress(b"".join(parts), 9, mtime=0)
    # The colour and skinning bytes keep their original layout. Apply
    # exactly the same Morton order to these optional bit planes.
    extra = {}
    if evidence is not None:
        bits = [base64.b64encode(np.packbits(mask[o], bitorder="little")).decode()
                for mask in evidence]
        extra["filmColor"] = dict(v=1, seen=bits[0], repeated=bits[1])
    (J / "anim/hero.json").write_text(json.dumps(dict(**extra, v=1, count=len(X), bones=R.shape[1], frames=T, fps=fps, lo=[round(float(c), 6) for c in lo], hi=[round(float(c), 6) for c in hi], data=base64.b64encode(z[10:]).decode()))); lap(f"hero.json {(J / 'anim/hero.json').stat().st_size / 1e6:.1f} MB")


main()
