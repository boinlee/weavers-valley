"""배경 세계(scene.ply) 다듬기. 정면에서 본 모습은 그대로 두고, 옆으로 움직였을 때 허공에 떠다니던 티를 없앤다.
   python clean.py scene.ply      (step2_scene.py가 부른다)
1. 사진 맨 가장자리 몇 칸은 거리가 잘못 계산되어 앞뒤로 튀어 나간다 -> 바로 안쪽 점과 같은 거리로
2. 가까운 물건과 먼 배경 사이에 비스듬히 걸린 막 -> 색이 닮은 쪽 표면으로
3. 기둥이나 나무줄기처럼 가늘고 긴 것은 높이마다 거리가 조금씩 흔들려, 옆에서 보면 구불구불하다 -> 공간에서 곧은 선이 되게
SHARP의 결과는 2겹 x 768 x 768 격자라 이웃한 점을 바로 알 수 있다. 점은 카메라에서 본 방향 그대로 앞뒤로만 옮긴다."""
import sys
from pathlib import Path

import numpy as np

W = 768; N = 2 * W * W; EDGE = 5


def load(path):
    b = Path(path).read_bytes(); h = b.index(b"end_header\n") + 11; return b[:h], np.frombuffer(b[h:h + N * 56], "<f4").reshape(2, W, W, 14).copy(), b[h + N * 56:]


def slide(a, l, y, x, k):
    """점들을 보는 방향으로 k배 거리에 옮긴다. 앞뒤로 길쭉한 점은 멀리 가면 줄무늬가 되니 카메라를 보는 납작한 원으로 바꾼다"""
    p = a[l, y, x]; s = np.sort(p[:, 7:10], axis=1)[:, 1] + np.log(k); m = p[:, :3] * k[:, None]; r = m / np.linalg.norm(m, axis=1, keepdims=True); q = np.stack([1 + r[:, 2], -r[:, 1], r[:, 0], 0 * k], 1)
    p[:, :3] = m; p[:, 7:10] = np.stack([s, s, s - 2.3], 1); p[:, 10:14] = q / np.linalg.norm(q, axis=1, keepdims=True); a[l, y, x] = p


def border(a):
    y, x = np.mgrid[:W, :W]; i, j = y.clip(EDGE, W - 1 - EDGE), x.clip(EDGE, W - 1 - EDGE); n = 0
    for l in range(2):
        L = np.log(np.maximum(a[l, ..., 2], 1e-3)); d = L[i, j] - L; Y, X = np.where(np.abs(d) > .03); slide(a, l, Y, X, np.exp(d[Y, X])); n += len(Y)
    return n


def veil(a, R=8):
    from scipy.ndimage import maximum_filter, minimum_filter
    n = 0; oy, ox = (v.ravel() for v in np.mgrid[-R:R + 1:2, -R:R + 1:2])
    for l in range(2):
        L = np.log(np.maximum(a[l, ..., 2], 1e-3)); lo, hi = minimum_filter(L, 2 * R + 1), maximum_filter(L, 2 * R + 1); gap = hi - lo; steep = maximum_filter(L, 3) - minimum_filter(L, 3)
        y, x = np.where((gap > .7) & (steep > .2) & (L - lo > np.maximum(.08, .1 * gap)) & (hi - L > .2 * gap))
        for s in range(0, len(y), 20000):
            i, j = y[s:s + 20000], x[s:s + 20000]; p, q = (i[:, None] + oy).clip(0, W - 1), (j[:, None] + ox).clip(0, W - 1); m = L[p, q]; g, o, t = gap[i, j][:, None], lo[i, j][:, None], hi[i, j][:, None]; w = 1 / (1 + np.exp(-a[l, p, q, 6])) + .02
            near, far = w * (m - o <= np.maximum(.08, .1 * g)), w * (t - m <= .2 * g); c = a[l, p, q, 3:6]; mean = lambda v, k: (v * k[..., None]).sum(1) / np.maximum(k.sum(1), 1e-6)[:, None]; me = a[l, i, j, 3:6]
            pick = np.where((np.linalg.norm(me - mean(c, near), axis=1) <= np.linalg.norm(me - mean(c, far), axis=1))[:, None], near, far); ok = pick.sum(1) > 0; slide(a, l, i[ok], j[ok], np.exp(mean(m[..., None], pick)[ok, 0] - L[i, j][ok]).astype(np.float32)); n += int(ok.sum())
    return n


def strands(M, L, step=.04):
    """가는 것의 자리(M)를 위에서 아래로 따라간 가닥들. 한 줄 안에서도 거리가 갑자기 바뀌면 다른 토막으로 보고, 윗줄에서 거리와 자리가 가장 비슷한 토막에 하나씩 잇는다 -> [(줄, 왼쪽, 오른쪽)] 목록"""
    live, done = [], []
    for y in range(M.shape[0]):
        m = M[y] > 0; cut = np.flatnonzero(np.r_[True, (m[1:] != m[:-1]) | (np.abs(np.diff(L[y])) > step), True]); S = [(int(l), int(r), float(np.sort(L[y, l:r])[(r - l) * 3 // 10])) for l, r in zip(cut[:-1], cut[1:]) if m[l] and r - l >= 2]; D = []
        for i, (l, r, u) in enumerate(S):
            for j, (t, v) in enumerate(live):
                _, p, q = t[-1]
                if q > l and p < r and abs(u - v) < step: D.append((abs(u - v) + .03 * abs((l + r) - (p + q)) / (q - p + r - l), i, j))
        a, b = {}, set()
        for _, i, j in sorted(D):
            if i not in a and j not in b: a[i] = j; b.add(j)
        now = []
        for i, (l, r, u) in enumerate(S): t = live[a[i]][0] if i in a else []; t.append((y, l, r)); now.append((t, u))
        done += [t for j, (t, _) in enumerate(live) if j not in b]; live = now
    return done + [t for t, _ in live]


def upright(L, step=.05, far=.08, tall=22, part=.38):
    """서 있는 가는 것의 자리: 위아래로는 거리가 매끈하게 이어지고, 이어지는 동안 여러 줄에서 양옆이 모두 더 먼 곳. 줄이 걸린 높이에서는 옆이 멀지 않지만 위아래가 이어지므로 함께 잡힌다"""
    import cv2
    out = cv2.morphologyEx(L, cv2.MORPH_CLOSE, np.ones((1, 81), np.uint8)) - L; edge = out > far; near = L < np.quantile(L, .5) + 1.6; run = np.zeros((W, W), np.int64); run[1:] = np.cumsum(np.abs(np.diff(L, axis=0)) > step, axis=0); run += np.arange(W)[None] * W; k = run.ravel(); E = edge.ravel() & near.ravel(); y = np.repeat(np.arange(W), W); n = W * W; a, b = np.full(n, W), np.full(n, -1); np.minimum.at(a, k[E], y[E]); np.maximum.at(b, k[E], y[E])
    size = b - a + 1; hits = np.bincount(k[E], minlength=n); ok = (size >= tall) & (hits >= part * size); F = (out.ravel() > .025) & near.ravel() & ok[k]; q = F & (y <= b[k] + 40) & (y >= a[k] - 40); np.minimum.at(a, k[q], y[q]); np.maximum.at(b, k[q], y[q]); M = (ok[k] & (y >= a[k]) & (y <= b[k])).reshape(W, W).astype(np.uint8); return cv2.medianBlur(cv2.morphologyEx(M, cv2.MORPH_CLOSE, np.ones((9, 3), np.uint8)), 3)


def slim(t, L):
    """다른 것과 겹쳐 갑자기 굵어지거나 거리가 튀는 줄: 가닥의 끝이면 잘라 내고, 가운데면 위아래의 자리로 고쳐 적는다"""
    t = np.array(t); w = (t[:, 2] - t[:, 1]).astype(float); u = np.array([np.sort(L[i, p:q])[(q - p) * 3 // 10] for i, p, q in t]); near = lambda v, n: np.array([np.median(v[max(0, i - n):i + n + 1]) for i in range(len(v))]); ok = (w <= 1.5 * np.median(w) + 2) & (np.abs(u - near(u, 20)) < .06); k = np.flatnonzero(ok)
    if len(k) < 9: return None
    t, ok, w = t[k[0]:k[-1] + 1], ok[k[0]:k[-1] + 1], w[k[0]:k[-1] + 1]; y = np.arange(len(t)); c = np.interp(y, y[ok], (t[ok, 1] + t[ok, 2]) / 2); r = np.interp(y, y[ok], w[ok]) / 2; t[~ok, 1] = np.round(c - r)[~ok]; t[~ok, 2] = np.maximum(np.round(c + r)[~ok], t[~ok, 1] + 1); t[:, 1:] = t[:, 1:].clip(0, W); return t if (t[:, 2] > t[:, 1]).all() else None


def join(T, L):
    """줄이 걸리거나 풀에 가려 끊긴 가닥을 다시 잇는다: 같은 선 위에 있고 굵기와 거리가 비슷한 것끼리"""
    mid = lambda r: (r[:, 1] + r[:, 2]) / 2; size = lambda r: float(np.median(r[:, 2] - r[:, 1])); dist = lambda r: float(np.median([np.sort(L[i, p:q])[(q - p) * 3 // 10] for i, p, q in r])); T = sorted((t for t in (slim(t, L) for t in T if len(t) >= 9) if t is not None), key=lambda t: t[0, 0]); top = np.array([[t[0, 0], mid(t[:6]).mean(), size(t[:24]), dist(t[:24])] for t in T]).reshape(-1, 4); free, out = np.ones(len(T), bool), []
    for i, t in enumerate(T):
        if not free[i]: continue
        free[i] = False; new = np.zeros(len(t), bool)                    # new: 사이를 이으려고 채운 줄 (앞에 다른 것이 가린 자리)
        while True:
            e = t[-24:]; k = np.polyfit(e[:, 0], mid(e), 1) if len(e) > 12 else (0., mid(e).mean()); w = size(e); gap = top[:, 0] - t[-1, 0]; off = np.abs(np.polyval(k, top[:, 0]) - top[:, 1]); ok = free & (gap > 0) & (gap <= 90) & (off < max(4, .45 * w)) & (top[:, 2] > .45 * w) & (top[:, 2] < 2.2 * w)
            if ok.any(): ok &= np.abs(top[:, 3] - dist(e)) < .14
            if not ok.any(): break
            j = int(np.where(ok, off + gap / 9, 1e9).argmin()); s = T[j]; free[j] = False; y = np.arange(t[-1, 0] + 1, s[0, 0]); f = (y - t[-1, 0]) / (s[0, 0] - t[-1, 0]); fill = np.stack([y, np.round(t[-1, 1] + (s[0, 1] - t[-1, 1]) * f), np.round(t[-1, 2] + (s[0, 2] - t[-1, 2]) * f)], 1).astype(int); fill[:, 2] = np.maximum(fill[:, 2], fill[:, 1] + 1); t = np.concatenate([t, fill, s]); new = np.r_[new, np.ones(len(fill), bool), np.zeros(len(s), bool)]
        out.append((t, new))
    return out


def straight(a, tall=22, wide=64, most=.085):
    """가늘고 긴 것마다 줄별 1/거리를 곧은 식에 맞춘다 (공간의 곧은 선은 화면에서 1/거리가 곧은 식이 된다). 화면에서 똑바로 선 말뚝과 나무는 밑동의 거리로 똑바로 세운다.
    카메라에서 본 방향 그대로 앞뒤로만 옮기므로 정면 모습은 그대로다"""
    import cv2
    n = 0; both = [np.log(np.maximum(a[l, ..., 2], 1e-3)).astype(np.float32) for l in range(2)]; done = np.zeros((W, W), bool)
    for l in range(2):
        L = both[l]; K = np.zeros((W, W), np.float32)
        for t, new in join(strands(upright(L), L), L):
            size = (t[:, 2] - t[:, 1]).astype(float); w = np.median(size); off = lambda v: np.quantile(np.abs(np.polyval(np.polyfit(t[~new, 0], v[~new], 1), t[:, 0]) - v)[~new], .9)
            if len(t) < tall or w > wide or (~new).sum() < 9 or off((t[:, 1] + t[:, 2]) / 2.) > 1.5 + .05 * w or off(size) > 2 + .12 * w: continue      # 그림에서도 곧고 굵기가 고른 것만. 얽힌 산호 가지나 덤불은 여러 가닥이 섞인 것이라 펴면 조각난다
            # 뒤에 겹친 것보다 앞의 것을 따라가게, 가운데 값보다 조금 가까운 쪽을 잰다
            y = t[:, 0].astype(float); u = np.array([np.sort(L[i, p:q])[(q - p) * 3 // 10] for i, p, q in t]); v = np.exp(-u); c = (y - y.mean()) / len(y)
            for wide_ in (.3, .08, .025):                                # 되도록 모든 줄을 지나는 선으로. 다른 물건이 섞여 안 되면 대부분을 지나는 선으로
                w = 1. - new
                for _ in range(20): s = np.sqrt(w); x = np.linalg.lstsq(np.stack([np.ones_like(c), c], 1) * s[:, None], v * s, rcond=None)[0]; e = np.abs(v / np.maximum(x[0] + x[1] * c, 1e-6) - 1); w = (1. - new) / (1 + (e / wide_) ** 2)
                line = -np.log(np.maximum(x[0] + x[1] * c, 1e-6)); ok = np.abs(line - u) < most
                if ok[~new].mean() > .985: break
            if ok[~new].mean() < .7: continue                                  # 곧은 것이 아니다 (겹친 물건, 풀)
            rough = np.quantile(np.abs(line - u)[~new], .9)
            goal = line; at = lambda e: a[l, t[e][0], (t[e][1] + t[e][2]) // 2, :3].astype(float); (x0, y0, z0), (x1, y1, z1) = at(0), at(-1); tall_ = y1 / z1 - y0 / z0      # 맨 위와 맨 아래의 방향
            half = t[:max(6, len(t) // 2)]; w = (half[:, 2] - half[:, 1]) // 2 + 4; open_ = np.median(np.minimum(L[half[:, 0], np.clip(half[:, 1] - w, 0, W - 1)], L[half[:, 0], np.clip(half[:, 2] + w - 1, 0, W - 1)]) - u[:len(half)]) > .1      # 위쪽 절반의 양옆이 뚜렷이 더 먼 것만
            if open_ and (rough > .015 or len(t) > 90) and abs(x1 / z1 - x0 / z0) < .16 * tall_ and abs(np.exp(line[0] - line[-1]) - 1) < 1.8 * tall_: goal = np.full(len(t), line[-1])      # 바닥에 그어진 줄은 위로 갈수록 훨씬 빨리 멀어져서 여기에 들지 않는다
            if goal is line and rough < .008: continue                         # 이미 곧다
            hold = np.ones(len(t)); m = min(16, len(t) // 4); far = np.convolve(np.pad(~ok & ~new, 9, mode="edge"), np.ones(19), "valid"); hold = np.clip(1 - far / 6, 0, 1); hold = np.convolve(np.pad(hold, 6, mode="edge"), np.ones(13) / 13, "valid")      # 선에서 벗어난 줄 가까이에서는 서서히
            for e, step in ((0, -1), (-1, 1)):                           # 같은 거리로 더 이어지는 끝에서는 서서히 원래 자리로 돌아가 계단이 생기지 않게
                i, p, q = t[e]; j = np.clip(i + step * np.arange(1, 5), 0, W - 1); nxt = L[j, p:q]
                if nxt.size and np.abs(np.quantile(nxt, .3) - u[e]) < .05: r = np.clip(np.arange(1, m + 1) / m, 0, 1); hold[(slice(0, m) if e == 0 else slice(len(t) - m, None))] = r if e == 0 else r[::-1]
            for (i, p, q), g, to, f in zip(t, line, goal, hold): m = np.abs(g - L[i, p:q]) < most * 1.3; r = np.median(L[i, p:q][m]) if m.any() else g; K[i, p:q][m] = (to - r) * f + 1e-9
        near = np.where(K != 0, 1, 0).astype(np.float32); s = cv2.blur(K, (5, 1)); m = cv2.blur(near, (5, 1)); L1 = cv2.blur(np.where(K != 0, L, 0), (5, 1)) / np.maximum(m, 1e-6); K = np.where((K == 0) & (m > 0) & (np.abs(L - L1) < .05), s / np.maximum(m, 1e-6), K)      # 가장자리의 반투명한 점도 함께
        for o in ((0, 1) if l == 0 else (1,)):                       # 같은 물건을 그리는 뒤층의 점도 함께. 앞층만 옮기면 말뚝이 둘로 보인다
            y, x = np.nonzero((K != 0) & (np.abs(both[o] - L) < .1) & ~(done & (l == 1))); k = K[y, x]; a[o, y, x, :3] *= np.exp(k)[:, None]; a[o, y, x, 7:10] += k[:, None]; n += len(y)
            if o > l: done[y, x] = True
    return n


def path(t, free):
    """가닥이 지나는 길 (줄마다 칸 자리). free: 가지처럼 구불구불해도 되는 것은 앞뒤 서른 줄을 고른 길, 아니면 곧은 선"""
    if not free: return np.polyval(np.polyfit(t[:, 0] - t[0, 0], t[:, 1], 1), t[:, 0] - t[0, 0])
    y = np.arange(t[0, 0], t[-1, 0] + 1); x = np.interp(y, t[:, 0], t[:, 1]); k = min(15, len(x) // 3); x = np.concatenate([2 * x[0] - x[k:0:-1], x, 2 * x[-1] - x[-2:-k - 2:-1]]); g = np.exp(-.5 * (np.arange(-k, k + 1) / (k / 2.2)) ** 2); return np.interp(t[:, 0], y, np.convolve(x, g / g.sum(), "valid"))


def lines(a, least=.045, free=False):
    """그림에서 똑바로 이어지고 양옆과 색이 다른 가는 줄들 -> [(줄, 칸) 배열, 굵기] 목록. free: 가지처럼 구불구불하게 이어지는 것도"""
    import cv2
    from scipy.ndimage import maximum_filter1d
    c = np.clip(.5 + .28209479 * a[0, ..., 3:6], 0, 1); I = np.where(c <= .0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-9), 1 / 2.4) - .055).astype(np.float32); R, S = np.zeros((W, W), np.float32), np.zeros((W, W), int); size = lambda v: np.linalg.norm(v, axis=-1)
    for w in (3, 5, 7, 11, 15) + ((21, 29) if free else ()):                                      # 굵기마다: 가운데가 왼쪽과도 오른쪽과도 다르고, 왼쪽과 오른쪽은 비슷한 자리
        o = max(2, w // 2) | 1; k = w // 2 + 2 + o // 2; m, side = cv2.blur(I, (w, 9)), cv2.blur(I, (o, 9)); l, r = np.roll(side, k, 1), np.roll(side, -k, 1); v = np.minimum(size(m - l), size(m - r)) - size(l - r); v[:, :k + w] = v[:, -k - w:] = 0; b = v > R * 1.05; R[b] = v[b]; S[b] = w
    top = (R >= maximum_filter1d(R, 5, axis=1) - 1e-6) & (R > least); live, done = [], []
    for y in range(W):                                               # 위에서 아래로 잇는다
        xs, used, now = np.flatnonzero(top[y]), set(), []
        for t in live:
            gap = y - t[-1][0]; e = np.array(t[-20:], float); go = np.polyval(np.polyfit(e[:, 0], e[:, 1], 1), y) if len(t) > 8 else t[-1][1]; near = [i for i in range(len(xs)) if i not in used and abs(xs[i] - go) <= (1.6 if len(t) > 8 else 1.1) + .15 * gap]
            if near: i = min(near, key=lambda i: abs(xs[i] - go)); used.add(i); t.append((y, int(xs[i]))); now.append(t)
            elif gap <= 7: now.append(t)
            else: done.append(t)
        live = now + [[(y, int(x))] for i, x in enumerate(xs) if i not in used]
    out = []; one = cv2.blur(I, (3, 1))
    for t in done + live:
        t = np.array(t)
        if len(t) < 24: continue
        y, x = t.T; k = S[y, x] // 2 + 3; c = np.minimum(size(one[y, x] - one[y, np.clip(x - k, 0, W - 1)]), size(one[y, x] - one[y, np.clip(x + k, 0, W - 1)])); on = np.flatnonzero(c > .3 * np.median(c))
        if not len(on): continue
        t = t[min(on[0], 5):max(on[-1] + 1, len(t) - 5)]; n = t[-1, 0] - t[0, 0]      # 위아래로 번져 잡힌 끝을 잘라 낸다. 밑동의 자리가 정확해야 한다
        if n >= 24 and len(t) >= .8 * n and np.quantile(np.abs(path(t, free) - t[:, 1]), .9) < 1.6: out.append((t, S[t[:, 0], t[:, 1]]))
    return out


def landing(a):
    """점마다 화면에서 실제로 놓이는 자리 (줄, 칸). 제 칸과 거의 같지만, 앞의 물건 뒤로 밀어 넣어 둔 배경의 점들은 크게 벗어나 있다"""
    z = np.maximum(a[..., 2], 1e-3); j = np.arange(W); k = slice(W // 8, -W // 8); o = []
    for q, t in ((a[..., 1] / z, (0, 2, 1)), (a[..., 0] / z, (0, 1, 2))): p = np.polyfit(j[k], np.median(q.transpose(t)[0][k], 0)[k], 1); o.append((q - p[1]) / (p[0] if abs(p[0]) > 1e-9 else 1))
    return np.stack(o, -1)


def stand(a):
    """그려 넣은 풍경의 말뚝과 나무줄기는 뒤의 언덕에 그림처럼 붙어 있어 옆으로 걸어가면 눕는다. 그림에서 찾아 밑동의 거리로 똑바로 세운다.
    바닥의 줄무늬는 지평선까지 올라오지 않거나, 위로 갈수록 가늘어지거나, 훨씬 빨리 멀어져서 걸러진다. 비스듬하거나 옆으로 뻗은 것은 rods가 맡는다"""
    n = 0; done = np.zeros((W, W), bool); land = landing(a); L = np.log(np.maximum(a[..., 2], 1e-3)); v = a[0, ..., 1] / np.maximum(a[0, ..., 2], 1e-3); u = a[0, ..., 0] / np.maximum(a[0, ..., 2], 1e-3); mid = lambda y, x: float(np.median(L[0][y, np.clip(x, 0, W - 1)]))
    for t, w in sorted(lines(a), key=lambda q: -len(q[0])):          # 긴 것부터. 한 말뚝이 두 번 잡히기도 하니 옮긴 점은 다시 옮기지 않는다
        y, x = t.T; k = max(3, len(t) // 3); w0, w1 = np.median(w[:k]), np.median(w[-k:]); high = v[y[-1], x[-1]] - v[y[0], x[0]]; r = int(np.median(w)) // 2 + 5; top, low = mid(y[:5], x[:5]), mid(y[-5:], x[-5:])
        if len(t) < 5 * np.median(w): continue
        up = w1 <= 1.7 * max(w0, 3) and abs(u[y[-1], x[-1]] - u[y[0], x[0]]) <= .16 * high and v[y[0], x[0]] <= .045 and v[y[-1], x[-1]] >= .03 and .04 < top - low < (1.3 if v[y[0], x[0]] < .01 else min(.7, 2.5 * high + .15))      # 꼭대기가 지평선에 닿으면 바닥의 줄일 수 없다
        if up and not any(abs(mid(y[-5:], x[-5:] + s * r) - low) > .12 or mid(y[:5], x[:5] + s * r) < top - .1 for s in (-1, 1)): goal = np.full(len(t), low)      # 밑동은 땅에 닿아 있고, 꼭대기의 옆은 더 가깝지 않은 것만 (두 물건 사이의 틈이 아니게)
        else: continue
        n += carry(a, L, t, w, goal, done, land)
    return n


def carry(a, L, t, w, goal, done, land, free=False, most=9., all_=False):
    """가닥 t(굵기 w)의 점들을 줄마다 정한 거리 goal(로그)로 앞뒤로만 옮긴다. 두 층 모두, 가운데와 거리가 비슷한 것만. all_: 거리가 들쭉날쭉한 것은 굵기 안의 점을 모두.
    제 칸에서 멀리 벗어나, 가닥 밖에 놓이거나(land) 색이 가닥보다 양옆의 배경에 가까운 것은 뒤에 숨어 있던 배경의 점이라 두고 간다. 함께 당겨 오면 엉뚱한 자리에 얼룩으로 뜬다"""
    y, x = t.T; h = path(t, free); n = 0; own = np.median(a[0, y, x, 3:6], 0)
    for i in range(max(0, y[0] - 1), min(W, y[-1] + 1)):
        j = int(round(np.interp(i, y, h))); m = int(np.interp(i, y, w)) // 2; g = m + 2; c = slice(max(0, j - g), j + g + 1)
        if not 0 <= j < W: continue
        d = np.interp(i, y, goal) - L[:, i, c]; near = np.abs(L[:, i, c] - L[0, i, j]) < .15; near |= all_ & (np.abs(np.arange(W)[c] - j) <= m + 1); k = a[:, i, c, 3:6]; behind = np.abs(k[..., None, :] - a[0, i, [max(0, j - g - 3), min(W - 1, j + g + 3)], 3:6]).max(-1).min(-1) < np.abs(k - own).max(-1); r, q = land[:, i, c, 0], land[:, i, c, 1]; away = np.hypot(r - i, q - np.arange(W)[c]) > 3; out = (r < y[0] - 3) | (r > y[-1] + 3) | (np.abs(q - np.interp(r, y, h)) > np.interp(r, y, w) / 2 + 2); d[~near | (np.abs(d) > most) | away & (behind | out)] = 0; d[:, done[i, c]] = 0; done[i, c] = True; a[:, i, c, :3] *= np.exp(d)[..., None]; a[:, i, c, 7:10] += d[..., None]; n += int((d != 0).sum())
    return n


def still(a, k):
    """칸마다 앞뒤로 옮길 양 k(768x768)를 두 층의 점마다로 펴되, 앞에 선 가는 것(기둥, 가지, 줄)은 0으로. k는 그 방향의 배경(땅, 울타리, 하늘)마다 달라서, 함께 옮기면 곧은 기둥이 뒤의 배경을 따라 구불구불해진다"""
    import cv2
    K = np.repeat(k[None], 2, 0); L = np.log(np.maximum(a[..., 2], 1e-3)).astype(np.float32); e = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41)); far = cv2.morphologyEx(np.pad(L[0], 41, mode="edge"), cv2.MORPH_CLOSE, e)[41:-41, 41:-41]; K[L < far - .12] = 0
    for free in (False, True):
        A, M, H = (v.transpose(0, 2, 1, *range(3, v.ndim)) if free else v for v in (a, L, K))
        for t, w in lines(A, free=free):
            y, h = t[:, 0], path(t, free)
            for i in range(y[0], y[-1] + 1): j = int(round(np.interp(i, y, h))); g = int(np.interp(i, y, w)) // 2 + 2; c = slice(max(0, j - g), j + g + 1); H[:, i, c] = np.where(np.abs(M[:, i, c] - M[0, i, min(W - 1, max(0, j))]) < .15, 0, H[:, i, c])
    return K


def chain(T, a):
    """가로대나 다른 기둥에 가려 끊긴 토막, 밝은 줄과 그늘로 나뉘어 잡힌 토막을 한 기둥으로: 한 줄 위에 있고, 사이가 멀지 않고, 맞닿는 데서 거리가 이어지는 것"""
    L = np.log(np.maximum(a[0, ..., 2], 1e-3)); T = sorted(T, key=lambda q: -len(q[0])); used, out = set(), []; at = lambda t, e: float(np.median(L[t[e, 0], t[e, 1]])); top, low = slice(0, 7), slice(-7, None)
    for i, (t, w) in enumerate(T):
        if i in used: continue
        more, wide = True, float(np.median(w))
        while more:
            more = False; h = np.polyfit(t[:, 0], t[:, 1], 1)
            for j, (q, v) in enumerate(T):
                below, above = q[0, 0] - t[-1, 0], t[0, 0] - q[-1, 0]; gap = max(below, above); n = max(wide, float(np.median(v)))
                if j == i or j in used or not -.5 * min(len(q), len(t)) < gap < max(24, .5 * len(t)) or np.quantile(np.abs(np.polyval(h, q[:, 0]) - q[:, 1]), .9) > max(3, .35 * n) or abs(at(t, low) - at(q, top) if below > above else at(t, top) - at(q, low)) > .2: continue
                t = np.concatenate([t, q]); t = t[np.argsort(t[:, 0], kind="stable")]; wide = n; w = np.full(len(t), wide); used.add(j); more = True; break
        out.append((t, w))
    return out


def rods(a, seen=None):
    """그네 다리, 나뭇가지, 난간, 전선처럼 비스듬하거나 옆으로 뻗은 가는 것: 그림의 줄을 따라 1/거리를 매끈한 식에 맞춘다 (평평한 바닥이나 벽에 그어진 줄은 이미 그 식대로라 그대로다).
    seen: 먼저 놓인 방향에서 잰 거리(로그). 거기서 앞으로 나와 있던 것이면, 이 방향에서 뒤의 언덕에 그려진 무늬로 보았더라도 그 거리로 이어 붙인다. 경계에서 토막 나지 않게"""
    n = 0; land = landing(a)
    for free in (False, True):                                       # 위아래로 뻗은 곧은 것, 옆으로 뻗은 구불구불한 것 (돌려서 같은 방법으로)
        A = a.transpose(0, 2, 1, 3) if free else a; far = None if seen is None else seen.T if free else seen; done = np.zeros((W, W), bool); L = np.log(np.maximum(A[..., 2], 1e-3)); last = W - 1
        def smooth(c, q, k, tol=.05):                                # 1/거리의 매끈한 식 (튀는 값은 가볍게)
            m = np.ones(len(q)); B = np.stack([c ** n_ for n_ in range(k)], 1)
            for _ in range(20): e = np.sqrt(m); f = np.linalg.lstsq(B * e[:, None], q * e, rcond=None)[0]; m = 1 / (1 + ((q / np.maximum(B @ f, 1e-6) - 1) / tol) ** 2)
            return lambda c: -np.log(np.maximum(np.stack([c ** n_ for n_ in range(k)], 1) @ f, 1e-6))
        for t, w in sorted(lines(A, free=True) if free else chain(lines(A), A), key=lambda q: -len(q[0])):
            if len(t) < max(40, 4 * np.median(w)): continue
            y, x = t.T; r = int(np.median(w)) // 2 + 5; side = lambda M, z: np.minimum(M[y, np.clip(x - r, 0, last)], M[y, np.clip(x + r, 0, last)]) - z; z = np.array([np.median(L[0, i, max(0, j - 1):j + 2]) for i, j in t]); c = (y - y.mean()) / len(y)
            goal = smooth(c, np.exp(-z), 3 if free else 2)(c); even = (np.abs(goal - z) < .08).mean() > .6; most, all_, shift = .5, False, 0.
            if not free and not even and np.quantile(side(L[0], z), .35) > .06: g = smooth(c, np.exp(-z), 2, .2)(c); even = np.quantile(np.abs(g - z), .9) < .3; goal = g if even else goal      # 배경에서 떨어져 앞에 선 곧은 것인데 거리가 휘어 재진 것: 모든 줄을 고르게 지나는 선으로
            if far is not None:
                s = far[y, x]; ok = np.isfinite(s)
                if ok.sum() >= 12:
                    f = smooth(c[ok], np.exp(-s[ok]), 2); stood = side(far, s)[ok]; stood = stood[np.isfinite(stood)]; mid = float(np.median((s - goal)[ok])); lo, hi = c[ok].min(), c[ok].max(); room = .25 * (hi - lo)
                    if len(stood) and np.median(stood) > .12 and np.quantile(np.abs(f(c[ok]) - s[ok]), .7) < .08:      # 먼저 놓인 쪽에서 앞으로 나와 있던 것
                        if even and abs(mid) < .5:                   # 겹치는 동안은 그쪽을 따르고, 벗어난 뒤에는 경계에서의 차이를 그대로 이어 간다
                            e = s[ok] - goal[ok]; g = np.abs(e - np.median(e)) < .12; shift = np.polyval(np.polyfit(c[ok][g], e[g], 1), np.clip(c, lo, hi)) if g.sum() >= 12 else mid
                        else: goal, even, most, all_ = f(np.clip(c, lo - room, hi + room)), True, 4., True      # 여기서는 뒤의 무늬로 보았다: 먼저 놓인 쪽의 거리를 그대로 이어 간다
                    elif even and np.median(side(L[0], z)) > .05 and abs(mid) < .5: shift = mid
            if not even or not all_ and np.max(np.abs(shift)) < .01 and np.quantile(np.abs(goal - z), .97) < .008: continue
            n += carry(A, L, t, w, goal + shift, done, land.transpose(0, 2, 1, 3)[..., ::-1] if free else land, free, most, all_)
    return n


def tidy(a):
    """배경 한 장의 가는 것들을 다듬는다: 말뚝과 기둥(straight), 가지와 난간(rods)"""
    return straight(a) + rods(a)


def main(ply):
    head, a, rest = load(ply); b, v = border(a), veil(a); old = a.copy()
    try: s = tidy(a)
    except Exception as e: a, s = old, 0; print(f"기둥 펴기는 건너뜁니다: {type(e).__name__}: {e}", flush=True)
    Path(ply).write_bytes(head + a.astype("<f4").tobytes() + rest); print(f"다듬은 점: 가장자리 {b:,}개, 경계 {v:,}개, 곧게 편 것 {s:,}개", flush=True)


if __name__ == "__main__": main(sys.argv[1])
