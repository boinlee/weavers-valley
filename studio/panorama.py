"""한 장의 배경 그림을 둘러싸는 360도 그림으로: 방향과 픽셀을 오가는 계산과, 그림을 좌우로 뒤집어 이어 한 바퀴를 닫는 기본 채우기.
방향은 yaw(오른쪽이 +), pitch(위가 +). 카메라는 x 오른쪽, y 아래, z 앞 (scene.ply와 같다)."""
import math

import cv2
import numpy as np


def ray(yaw, pitch): yaw, pitch = np.broadcast_arrays(yaw, pitch); c = np.cos(pitch); return np.stack([np.sin(yaw) * c, -np.sin(pitch), np.cos(yaw) * c], -1)
def angles(d): return np.arctan2(d[..., 0], d[..., 2]), np.arctan2(-d[..., 1], np.hypot(d[..., 0], d[..., 2]))


class View:
    """한 방향을 보는 네모난 화면 (각도는 라디안, f는 픽셀)"""
    def __init__(s, w, h, f, yaw=0., pitch=0.):
        s.w, s.h, s.f = w, h, f; a, b = math.cos(yaw), math.sin(yaw); c, d = math.cos(pitch), math.sin(pitch); s.R = np.array([[a, 0, b], [0, 1, 0], [-b, 0, a]]) @ np.array([[1, 0, 0], [0, c, -d], [0, d, c]]); s.yaw, s.pitch = yaw, pitch      # 화면 좌표 -> 세계
    def rays(s): x, y = np.meshgrid((np.arange(s.w) + .5 - s.w / 2) / s.f, (np.arange(s.h) + .5 - s.h / 2) / s.f); d = np.stack([x, y, np.ones_like(x)], -1); return (d / np.linalg.norm(d, axis=-1, keepdims=True)) @ s.R.T
    def at(s, d): q = d @ s.R; z = q[..., 2]; k = np.where(z > 1e-3, z, np.nan); return q[..., 0] / k * s.f + s.w / 2 - .5, q[..., 1] / k * s.f + s.h / 2 - .5


def square(n, fov, yaw=0., pitch=0.): return View(n, n, n / 2 / math.tan(math.radians(fov) / 2), math.radians(yaw), math.radians(pitch))


class Pano:
    """가로 360도, 세로 180도로 펼친 그림. know: 진짜이거나 이미 그려 넣은 정도"""
    def __init__(s, w=4096, rgb=None): s.w, s.h = w, w // 2; s.rgb = np.zeros((s.h, s.w, 3), np.uint8) if rgb is None else rgb; s.know = np.zeros((s.h, s.w), np.float32)
    def rays(s): return ray((np.arange(s.w) + .5)[None] / s.w * 2 * np.pi - np.pi, np.pi / 2 - (np.arange(s.h) + .5)[:, None] / s.h * np.pi)
    def xy(s, d): y, p = angles(d); return ((y + np.pi) / (2 * np.pi) * s.w - .5).astype(np.float32), ((np.pi / 2 - p) / np.pi * s.h - .5).astype(np.float32)
    def see(s, v, what=None):
        """그 화면에 보이는 모습 (화면이 더 거칠면 먼저 부드럽게 해서 계단이 안 생기게)"""
        a = s.rgb if what is None else what; small = s.w / (2 * np.pi) / v.f; pad = 64; a = np.concatenate([a[:, -pad:], a, a[:, :pad]], 1); a = cv2.GaussianBlur(a, (0, 0), .42 * small) if small > 1.3 else a; x, y = s.xy(v.rays()); return cv2.remap(a, x + pad, np.clip(y, 0, s.h - 1), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    def put(s, v, im, weight, sure=None):
        """화면의 그림을 무게(0~1)만큼 섞어 넣는다"""
        d = s.rays(); x, y = v.at(d); ok = np.isfinite(x) & (x > 0) & (x < v.w - 1) & (y > 0) & (y < v.h - 1); x, y = np.where(ok, x, -9).astype(np.float32), np.where(ok, y, -9).astype(np.float32); small = v.f * 2 * np.pi / s.w; im = cv2.GaussianBlur(im, (0, 0), .42 * small) if small > 1.3 else im
        g = cv2.remap(im, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE); k = cv2.remap(weight.astype(np.float32), x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0) * ok; sure_ = None if sure is None else (cv2.remap(sure.astype(np.float32), x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0) > .97).astype(np.float32); s.rgb = np.clip(s.rgb * (1 - k[..., None]) + g * k[..., None] + .5, 0, 255).astype(np.uint8); s.know = np.maximum(s.know, (k > .97).astype(np.float32) if sure is None else sure_ * ok)


def sectors(half, stretch=1.35):
    """한 바퀴를 닫는 조각 수(짝수)와 앞면을 뺀 조각 하나의 너비. 뒤집은 것과 그대로인 것이 번갈아 와야 이음매가 맞는다"""
    n = max(2, 2 * int(round(math.pi / (2 * half * stretch) + 1e-9))); return n, (2 * math.pi - 2 * half) / (n - 1)


def fold(yaw, half):
    """어느 방향이든 앞면의 어느 방향을 베낄지: (앞면에서의 yaw, 뒤집혔는지)"""
    n, w = sectors(half); y = np.mod(yaw - half, 2 * np.pi); front = y >= (n - 1) * w - 1e-9; k = np.minimum((y / w).astype(int), n - 2); t = y / w - k; flip = (k % 2 == 0) & ~front; u = np.where(flip, 1 - t, t); return np.where(front, y - 2 * np.pi + half, (2 * u - 1) * half), flip


def strip(im):
    """맨 위와 맨 아래에서 비슷한 색이 이어지는 두께 (하늘, 땅). 그 안에서만 되풀이해야 산이나 건물이 하늘에 거꾸로 비치지 않는다"""
    a = cv2.GaussianBlur(cv2.resize(im, (48, 90), interpolation=cv2.INTER_AREA), (0, 0), 1.2).astype(np.float32)
    def one(b): e = np.abs(b - b[:4].mean(0)).max(-1); bad = np.where((np.quantile(e, .8, axis=1) > 26))[0]; return float(np.clip((bad[0] if len(bad) else 45) * .9 / 90, .05, .36))
    return one(a), one(a[::-1])


def close(im, fov_y, pano=None):
    """그림 한 장 -> 한 바퀴 닫힌 360도 그림. 위아래로 모자란 곳은 하늘과 땅의 띠를 되풀이하고 멀어질수록 부드럽게 한다 -> (360도 그림, f, 앞면의 절반 너비)"""
    P = pano or Pano(); h, w = im.shape[:2]; f = h / 2 / math.tan(fov_y / 2); half = math.atan(w / 2 / f) * .995; yaw, pit = angles(P.rays()); a, _ = fold(yaw, half); top = np.arctan(h / 2 / f * np.cos(a)) * .99      # 그 자리에서 그림이 닿는 높이
    over = np.maximum(0, np.abs(pit) - top); up, down = strip(im); reach = 2 * top * np.where(pit > 0, up, down); k = np.mod(over, 2 * reach); q = np.where(over > 0, np.sign(pit) * (top - np.minimum(k, 2 * reach - k)), pit); r = ray(a, q)
    out = cv2.remap(im, (r[..., 0] / r[..., 2] * f + w / 2 - .5).astype(np.float32), (r[..., 1] / r[..., 2] * f + h / 2 - .5).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE); wide = np.concatenate([out[:, -256:], out, out[:, :256]], 1)
    soft = lambda k: cv2.resize(cv2.GaussianBlur(cv2.resize(wide, None, fx=1 / k, fy=1 / k, interpolation=cv2.INTER_AREA), (0, 0), P.w / 700), (wide.shape[1], wide.shape[0]))[:, 256:-256]; step = lambda a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((over - a) / (b - a), 0, 1))[..., None]; m1, m2 = step(0, .3), step(.25, .9)
    out = out * (1 - m1) + soft(2) * m1; out = out * (1 - m2) + soft(8) * m2; pole = np.clip((np.abs(pit) - 1.1) / .4, 0, 1)[..., None]; mean = np.where(pit[..., None] > 0, out[: P.h // 7].mean((0, 1)), out[-P.h // 7:].mean((0, 1))); P.rgb = np.clip(out * (1 - pole) + mean * pole, 0, 255).astype(np.uint8); return P, f, half


def extend(rgb, know, base):
    """아직 안 그린 곳의 밑그림: 지금까지 그린 그림을 양쪽 끝에서 거울처럼 되비춘다. 경계에서 끊기지 않아 그림 모델이 자연스럽게 이어 그린다. 옆으로 넓게 아는 높이에서만 되비추고, 그 위와 아래는 끝의 띠를 되풀이하며 흐리게 한다"""
    H, W = know.shape; k = know > .5; run = []
    for y in range(H):
        on = np.where(k[y])[0]
        if len(on) < W // 24 or len(on) == W: run.append((0, 0, len(on))); continue
        gap = np.diff(np.append(on, on[0] + W)); i = int(gap.argmax()); run.append((int(on[i]), int(gap[i]) - 1, W - int(gap[i]) + 1))      # 가장 넓은 빈 구간의 왼쪽 끝, 너비, 아는 너비
    w_ = np.array([r[2] for r in run]); good = np.where(w_ >= .85 * w_.max())[0]
    if w_.max() < W // 24 or len(good) < H // 24: return np.where(k[..., None], rgb, base)
    out = base.astype(np.float32); y0, y1 = good.min(), good.max()
    for y in range(y0, y1 + 1):
        b, g, w = run[y]
        if g < 1: out[y] = rgb[y]; continue
        t = np.arange(1, g + 1); back = lambda d: w - 1 - np.abs((d - 1) % (2 * w - 2) - (w - 1)); m = np.clip((t / (g + 1) - .4) / .2, 0, 1)[:, None]; m = m * m * (3 - 2 * m); out[y] = rgb[y]; out[y, (b + t) % W] = rgb[y, (b - back(t)) % W] * (1 - m) + rgb[y, (b + g + 1 + back(g + 1 - t)) % W] * m      # 왼쪽 끝과 오른쪽 끝에서 채우고 한가운데서 섞는다
    band = max(4, min(H // 26, (y1 - y0) // 4)); wide = lambda v: np.concatenate([v[:, -200:], v, v[:, :200]], 1)
    for e, d, far in ((y0, -1, y0), (y1, 1, H - 1 - y1)):
        if far < 1: continue
        o = np.arange(1, far + 1); q = band - np.abs((o - 1) % (2 * band) - band); f = out[e - d * q].copy(); step = lambda a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((o - a) / (b - a), 0, 1))[:, None, None]
        for n, lo, hi in ((9, 0, band * .7), (34, band * .5, band * 2.5)): z = wide(f); z = cv2.resize(cv2.GaussianBlur(cv2.resize(z, None, fx=.25, fy=.25, interpolation=cv2.INTER_AREA), (0, 0), n / 4), (z.shape[1], z.shape[0]))[:, 200:-200]; m = step(lo, hi); f = f * (1 - m) + z * m
        out[e + d * o] = f
    out = match(np.clip(out + .5, 0, 255).astype(np.uint8), rgb, know, H); out[k] = rgb[k]; return out


def spread(v, know):
    """아는 곳의 값을 모르는 곳으로 부드럽게 잇는다"""
    v = np.atleast_3d(v.astype(np.float32)); k = know.astype(np.float32); L = [(v * k[..., None], k)]
    while min(L[-1][1].shape) > 3: a, b = L[-1]; L.append((np.atleast_3d(cv2.pyrDown(a)), cv2.pyrDown(b)))
    o = L[-1][0] / np.maximum(L[-1][1], 1e-6)[..., None]
    for a, b in L[-2::-1]: u = np.atleast_3d(cv2.pyrUp(o, dstsize=b.shape[::-1])); w = np.clip(b * 1.0, 0, 1)[..., None]; o = np.where(b[..., None] > 1e-4, a / np.maximum(b, 1e-4)[..., None] * w + u * (1 - w), u)
    return o


def match(new, old, know, n=0):
    """새로 그린 그림의 색을 이미 있는 그림과의 경계에서 맞추고, 그 차이를 안쪽으로 갈수록 줄인다"""
    n = n or know.shape[0]; rim = (know > .9) & (cv2.dilate((know < .5).astype(np.uint8), np.ones((n // 14 | 1, n // 14 | 1), np.uint8)) > 0)
    if rim.sum() < 60: return new
    d = cv2.GaussianBlur(spread(np.clip(old.astype(np.float32) - new, -48, 48), rim), (0, 0), n / 50); far = cv2.distanceTransform((know < .5).astype(np.uint8), cv2.DIST_L2, 5) / n; return np.clip(new + d * np.exp(-far / .35)[..., None], 0, 255).astype(np.uint8)


def merge(new, old, know, real):
    """새 그림과 이미 있는 그림을 겹치는 자리에서 섞는다: 밝기와 색은 넓게, 무늬는 좁게. 영상에서 온 진짜 그림(real)은 가장자리만 살짝 -> (섞은 그림, 바뀐 정도)"""
    n = know.shape[0]; k = (know > .9).astype(np.float32); step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); din = cv2.distanceTransform((k > 0).astype(np.uint8), cv2.DIST_L2, 5) / n; dr = cv2.distanceTransform((real > .5).astype(np.uint8), cv2.DIST_L2, 5) / n
    lo, hi = 1 - step(.01, .2, din), 1 - step(.03, .08, din); near = 1 - step(0, .008, dr); lo, hi = np.minimum(lo, near)[..., None], np.minimum(hi, near)[..., None]; g = lambda v, m: cv2.GaussianBlur(v * m[..., None], (0, 0), n / 36) / np.maximum(cv2.GaussianBlur(m, (0, 0), n / 36), 1e-3)[..., None]; a, b = new.astype(np.float32), old.astype(np.float32); la, lb = g(a, np.ones_like(k)), g(b, k)
    out = np.where(k[..., None] > 0, la * lo + lb * (1 - lo) + (a - la) * hi + (b - lb) * (1 - hi), a); return np.clip(out, 0, 255).astype(np.uint8), np.where(k > 0, np.clip(lo[..., 0] * 40, 0, 1), 1.).astype(np.float32)
