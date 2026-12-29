"""색 점(Gaussian) 묶음을 읽고, 합치고, 이어 붙이고, SPZ로 적는 도구 (pack_example.py가 쓴다)"""
import gzip, math, struct

import numpy as np

W = 768; PITCH = 1.41 / W; C0 = .28209479177387814
sig = lambda x: 1 / (1 + np.exp(-x))


class Splats:
    """가운데, 공분산, 색(0~1), 불투명도"""
    def __init__(s, m, C, c, a): s.m, s.C, s.c, s.a = m, C, c, a
    def __getitem__(s, i): return Splats(s.m[i], s.C[i], s.c[i], s.a[i])
    def flat(s): return Splats(s.m.reshape(-1, 3), s.C.reshape(-1, 3, 3), s.c.reshape(-1, 3), s.a.reshape(-1))


def join(L): return Splats(*[np.concatenate(x) for x in zip(*[(s.m, s.C, s.c, s.a) for s in L])])


def read(path):
    b = path.read_bytes(); h = b.index(b"end_header\n") + 11; n = 2 * W * W; a = np.frombuffer(b[h:h + n * 56], "<f4").reshape(n, 14).astype(np.float64)
    q = a[:, 10:14] / np.linalg.norm(a[:, 10:14], axis=1, keepdims=True); w, x, y, z = q.T; R = np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(-1, 3, 3)
    V = R * np.exp(a[:, None, 7:10]); C = V @ V.transpose(0, 2, 1); r = lambda v, *s: v.reshape(2, W, W, *s)
    return Splats(r(a[:, :3], 3), r(C, 3, 3), r(np.clip(.5 + C0 * a[:, 3:6], 0, 1), 3), r(sig(a[:, 6])))


def blend(m, C, c, w):
    """무게 w로 합치기 (마지막에서 둘째 축을 따라): 가운데, 공분산, 색"""
    s = np.maximum(w.sum(-1, keepdims=True), 1e-9); k = w / s; M = (k[..., None] * m).sum(-2); d = m - M[..., None, :]
    return M, (k[..., None, None] * (C + d[..., :, None] * d[..., None, :])).sum(-3), (k[..., None] * c).sum(-2)


def layers(S, grow):
    """한 칸의 두 점을 가까운 것부터 놓고, 거의 같은 자리에 있거나 멀리서 앞의 것에 가려 안 보이면 하나로. 나머지 뒤쪽 점은 따로 남긴다"""
    swap = S.m[1, ..., 2] < S.m[0, ..., 2] * .985; pick = lambda v: np.where(swap.reshape(1, W, W, *[1] * (v.ndim - 3)), v[::-1], v); S = Splats(pick(S.m), pick(S.C), pick(S.c), pick(S.a))
    z0, z1 = S.m[0, ..., 2], S.m[1, ..., 2]; off = np.linalg.norm(S.m[1, ..., :2] / z1[..., None] - S.m[0, ..., :2] / z0[..., None], axis=-1) / PITCH; hid = (1 - S.a[0]) * S.a[1] / np.maximum(1e-6, S.a[0] + (1 - S.a[0]) * S.a[1])
    same = (np.abs(z1 / z0 - 1) < .012) & ((off < 1.2) | (off < 4) & (hid < .25)) | (z0 * grow > 12) & (hid < .12) & (off < 4); near = (np.abs(z1 / z0 - 1) < .012)
    a0, a1 = S.a[0], S.a[1] * same; w = np.stack([a0, (1 - a0) * a1], -1); far = same & ~near; M, C, c = blend(np.moveaxis(S.m, 0, -2), np.moveaxis(S.C, 0, -3), np.moveaxis(S.c, 0, -2), w)
    M[far], C[far] = S.m[0][far], S.C[0][far]; return Splats(M, C, c, w.sum(-1)), Splats(S.m[1], S.C[1], S.c[1], S.a[1] * ~same)


def pairs(B, edge):
    """남은 뒤쪽 점: 가까이 갔을 때 앞의 것 너머로만 보이니 2x2칸에 고른 것은 하나로"""
    B.a[(np.abs(B.m[..., 0] / B.m[..., 2]) > edge) | (B.a < .04)] = 0; c, z, a = grid(B.c, 2), grid(B.m[..., 2], 2), grid(B.a, 2); ok = (a.min(2) > .3) & ((c.max(2) - c.min(2)).max(-1) < 14 / 255) & (z.max(2) / z.min(2) < 1.02)
    M, C, k = blend(grid(B.m, 2)[ok], grid(B.C, 2)[ok], c[ok], a[ok]); rest = ~np.kron(ok, np.ones((2, 2), bool)) & (B.a > 0); return join([spread(Splats(M, C, k, a[ok].mean(-1)), 2), B[rest]])


def grid(v, k): n = W // k; return np.moveaxis(v.reshape(n, k, n, k, *v.shape[2:]), 2, 1).reshape(n, n, k * k, *v.shape[2:])


def smooth(F, k, tol, grow):
    """k x k 칸이 둘레 한 칸까지 매끈한가: 색이 고르고, 꽉 차 있고, 평평하다 (먼 하늘의 울퉁불퉁한 거리는 어차피 잡음이라 봐준다)"""
    c = grid(F.c, k); col = (c.max(2) - c.min(2)).max(-1) < tol / 255; full = grid(F.a, k).min(2) > .8; q = grid(1 / F.m[..., 2], k); y, x = np.mgrid[:k, :k] - (k - 1) / 2; x, y = x.ravel(), y.ravel(); m = q.mean(2, keepdims=True); gx, gy = (q * x).sum(2, keepdims=True) / (x * x).sum(), (q * y).sum(2, keepdims=True) / (y * y).sum()
    far = grow / m[..., 0] > 10; ok = col & full & (np.abs(q - m - gx * x - gy * y).max(2) < np.where(far, .3, .006) * m[..., 0]); mean = c.mean(2); p = np.pad(ok, 1, constant_values=False); r = ok.copy(); lz = np.log(m[..., 0]); pm, pz = np.pad(mean, ((1, 1), (1, 1), (0, 0)), mode="edge"), np.pad(lz, 1, mode="edge"); n = W // k
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)): s = np.s_[1 + dy:1 + dy + n, 1 + dx:1 + dx + n]; r &= p[s] & (np.abs(pm[s] - mean).max(-1) < 1.6 * tol / 255) & (np.abs(pz[s] - lz) < np.where(far, .5, .03 * k))
    return r


GROW = {1: 1., 2: 1.55, 4: 1.9, 8: 2.05}


def spread(S, k):
    """합친 점은 넓은 두 방향으로 키워 틈이 없게"""
    if k == 1 or not len(S.a): return S
    e, V = np.linalg.eigh(S.C); f = np.array([1., GROW[k], GROW[k]]) ** 2; return Splats(S.m, (V * (e * f)[:, None, :]) @ V.transpose(0, 2, 1), S.c, S.a)


def reduce(F, grow, least=1, tol=(4.5, 5., 5.5)):
    """매끈한 곳일수록 큰 칸 하나로. least: 가장 촘촘한 칸 크기"""
    out, free = [], np.ones((W, W), bool)
    for k, t in ((8, tol[2]), (4, tol[1]), (2, tol[0])):
        ok = (np.ones((W // k, W // k), bool) if k == least else smooth(F, k, t, grow)) & grid(free, k).all(2); w = grid(F.a, k)[ok]; M, C, c = blend(grid(F.m, k)[ok], grid(F.C, k)[ok], grid(F.c, k)[ok], w); out.append(spread(Splats(M, C, c, w.mean(-1)), k)); free &= ~np.kron(ok, np.ones((k, k), bool))
        if k == least: break
    if least == 1: out.append(F[free])
    return join(out), [len(o.a) for o in out]


def spz(S):
    """Niantic SPZ 2판"""
    e, V = np.linalg.eigh(S.C); e = np.sqrt(np.maximum(e, 1e-14)); V[np.linalg.det(V) < 0, :, 0] *= -1; R = V; t = np.trace(R, axis1=1, axis2=2); q = np.zeros((len(t), 4))      # w x y z
    q[:, 0] = np.sqrt(np.maximum(0, 1 + t)) / 2
    for i in range(3): j, k = (i + 1) % 3, (i + 2) % 3; q[:, i + 1] = np.sqrt(np.maximum(0, 1 + R[:, i, i] - R[:, j, j] - R[:, k, k])) / 2 * np.where(R[:, k, j] - R[:, j, k] < 0, -1, 1)
    small = q[:, 0] < .1                                                                    # w가 0에 가까우면 부호를 다른 성분으로 정한다
    for i in np.where(small)[0]:
        r = R[i]; k = int(np.argmax(np.diag(r))); a, b = (k + 1) % 3, (k + 2) % 3; s = 2 * math.sqrt(max(1e-12, 1 + r[k, k] - r[a, a] - r[b, b])); v = [0, 0, 0]; v[k] = s / 4; v[a] = (r[a, k] + r[k, a]) / s; v[b] = (r[b, k] + r[k, b]) / s; w = (r[b, a] - r[a, b]) / s; q[i] = np.array([w, *v]) * (1 if w >= 0 else -1)
    q /= np.linalg.norm(q, axis=1, keepdims=True); top = np.abs(S.m).max(); bits = max(8, min(20, int(math.floor(23 - math.log2(top + 1e-6))) - (1 if math.log2(top + 1e-6) % 1 == 0 else 0))); p = np.round(S.m * (1 << bits)).astype(np.int32)
    u8 = lambda v: np.clip(np.round(v), 0, 255).astype(np.uint8); P = np.stack([p & 255, p >> 8 & 255, p >> 16 & 255], -1).astype(np.uint8)
    body = struct.pack("<IIIBBBB", 0x5053474e, 2, len(p), 0, bits, 0, 0) + P.tobytes() + u8(S.a * 255).tobytes() + u8(((S.c - .5) / C0 * .15 + .5) * 255).tobytes() + u8((np.log(e) + 10) * 16).tobytes() + u8(q[:, 1:] * 127.5 + 127.5).tobytes(); return gzip.compress(body, 9, mtime=0)
