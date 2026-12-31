"""1단계: 영상이나 사진 -> 주인공 오려내기 + 주인공 없는 배경 (ActionMeshV2 venv에서 실행)
   python step1_cut.py <작업폴더> [--sam 폴더]
입력  : 작업폴더/video.* (사진도 이 이름), options.json {"clicks":[[x,y],..](0~1), "time":초, "land":배경만}  (clicks가 없으면 자동으로 고른다)
출력  : ref.png plate.png hole.png crops/0000.png.. track.json
track.json의 kind: film 움직임이 있는 영상, still 사진이거나 한 순간만 쓸 수 있는 영상(움직임은 step4_dress.py가 지어낸다), land 주인공 없는 배경.
영상으로 안 되면 그 장면 한 장으로, 그래도 주인공이 없으면 배경만으로: 열 수 있는 파일이면 무엇이든 세계가 된다."""
import argparse, json, os, re, sys, traceback, warnings
from pathlib import Path

import cv2
import numpy as np

FPS, MAX_FRAMES, MIN_FRAMES, SIDE, CROP, FINE = 12, int(os.environ.get("CUT_FRAMES", 49)), 16, 1280, 640, 1024


def say(s): print("::" + s, flush=True)     # 화면에 보여 줄 진행 문구
def fail(s): print("!!" + s, flush=True); sys.exit(2)


class Bad(Exception): """이 장면으로는 안 되는 이유 (화면에 보여 줄 말)"""


def readable(path, J, t):
    """OpenCV가 못 읽는 형식이면 필요한 부분만 H.264로 바꾼다 -> (파일, 앞에서 잘라 낸 시간)"""
    c = cv2.VideoCapture(str(path)); ok = c.isOpened() and all(c.read()[0] for _ in range(3)); c.release()
    if ok: return path, 0.
    import subprocess
    say("영상 형식을 바꾸고 있어요"); off = max(0., (t or 0) - 15); out = J / "converted.mp4"
    try:
        import imageio_ffmpeg
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-ss", str(off), "-i", str(path), "-t", "900" if t is None else "30", "-an", "-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", str(out)], check=True, stdin=subprocess.DEVNULL)
    except Exception as e: print("변환 실패:", e); fail("영상을 열 수 없어요. MP4, MOV, WEBM 파일인지 확인해 주세요.")
    return out, off


def small(f): return cv2.resize(f, (96, 54), interpolation=cv2.INTER_AREA)
def hist(s): h = cv2.calcHist([cv2.cvtColor(s, cv2.COLOR_BGR2HSV)], [0, 1, 2], None, [12, 4, 4], [0, 180, 0, 256, 0, 256]); return cv2.normalize(h, None, 1, 0, cv2.NORM_L1)
def alike(a, b):
    """조금 움직였어도 같은 장면이면 1에 가깝다. 색이 비슷한 장면(바닷속)끼리도 구별한다."""
    a, b = [cv2.GaussianBlur(cv2.cvtColor(x, cv2.COLOR_BGR2GRAY), (3, 3), 0) for x in (a, b)]; return float(cv2.matchTemplate(b, a[12:42, 20:76], cv2.TM_CCOEFF_NORMED).max())


def cuts(G, ratio):
    """이어진 작은 그림들에서 장면이 바뀌는 자리. 컷은 한순간에 화면 전체가 바뀌고, 빠른 동작은 여러 프레임에 걸쳐 일부만 바뀐다."""
    d = np.array([0.] + [float(np.abs(a.astype(np.int16) - b).mean()) for a, b in zip(G, G[1:])]); g = lambda i: d[i] if 0 < i < len(d) else 0.; out = []
    for i in range(1, len(G)):
        if d[i] < 5 or d[i] < ratio * (1 + min(max(g(i - 1), g(i + 1)), max(g(i - 1), g(i + 2)), max(g(i - 2), g(i + 1)))): continue      # 두 장면이 한 프레임에 섞인 컷도 있다
        if (np.abs(G[i].astype(np.int16) - G[i - 1]).max(2) > 3).mean() < .6: continue
        if alike(G[i - 1], G[i]) < .8 or np.abs(hist(G[i - 1]) - hist(G[i])).sum() > .9:
            if not out or i > out[-1] + 1: out.append(i)
    return out, d


def own(a, b):
    """카메라가 움직인 만큼 밀어 맞춘 뒤에도 남는 움직임"""
    p, q = [cv2.cvtColor(x, cv2.COLOR_BGR2GRAY).astype(np.float32) for x in (a, b)]; (dx, dy), _ = cv2.phaseCorrelate(p, q, cv2.createHanningWindow((96, 54), cv2.CV_32F))
    if abs(dx) > 24 or abs(dy) > 14: dx = dy = 0.
    r = np.abs(cv2.warpAffine(p, np.float32([[1, 0, dx], [0, 1, dy]]), (96, 54), borderMode=cv2.BORDER_REPLICATE) - q); return float(min(r[6:-6, 10:-10].mean(), np.abs(p - q).mean()))


def shots(path):
    """앞쪽 15분을 빠르게 훑어 만든 장면 목록 [(시작초, 끝초, 스스로 움직이는 정도)]. 자동으로 고를 때만 쓴다"""
    c = cv2.VideoCapture(str(path)); fps = c.get(cv2.CAP_PROP_FPS) or 24.; step = max(1, round(fps / 6)); i = 0; T, G, t = [], [], 0.
    while t < 900 and c.grab():
        t = max(t, c.get(cv2.CAP_PROP_POS_MSEC) / 1000 or i / fps)
        if i % step == 0:
            ok, f = c.retrieve()
            if ok: T.append(t); G.append(small(f))
        i += 1
    c.release()
    if len(G) < 2: return []
    k, _ = cuts(G, 1.6); d = np.array([0.] + [own(a, b) for a, b in zip(G, G[1:])]); e = [0, *k, len(G)]; return [(T[a], T[b] if b < len(T) else T[-1], float(np.mean(d[a + 1:b])) if b - a > 1 else 0.) for a, b in zip(e, e[1:])]


def play(path, a, b):
    """a초부터 b초까지의 프레임을 하나씩 (시각, 꺼내는 함수). 프레임 간격이 들쭉날쭉한 휴대폰 영상도 실제 시각으로 읽는다"""
    c = cv2.VideoCapture(str(path)); fps = c.get(cv2.CAP_PROP_FPS) or 24.; pad = .5
    while True:                                          # 찾아간 곳이 너무 뒤면 더 앞에서 다시
        s = max(0., a - pad); c.set(cv2.CAP_PROP_POS_MSEC, s * 1000); ok = c.grab(); t = c.get(cv2.CAP_PROP_POS_MSEC) / 1000
        if s == 0 or (ok and t <= a): break
        pad = pad * 4 if pad < 100 else 1e9
    if s == 0 and not (ok and t <= a + .5): c.release(); c = cv2.VideoCapture(str(path)); ok = c.grab(); t = 0.
    while ok and t < b:
        if t >= a - 1e-3: yield t, lambda: c.retrieve()[1]
        ok = c.grab(); n = c.get(cv2.CAP_PROP_POS_MSEC) / 1000; t = n if n > t else t + 1 / fps      # 시각이 없는 파일은 프레임 수로 센다
    c.release()


def segment(path, t, L):
    """t초가 들어 있는, 컷이 바뀌지 않는 구간 (프레임 단위로 정확하게, 앞뒤 L초까지만)"""
    T, G = [], []
    for q, get in play(path, max(0., t - L - .7), t + L + .7):
        # Check every presentation time within this short window. Dropping
        # alternating frames at 60 fps can assign a cut to the next place.
        f = get()
        if f is None:
            continue
        T.append(q)
        stride = max(1, min(f.shape[0]//216, f.shape[1]//384))
        G.append(small(f[::stride,::stride]))
    if len(G) < 2:
        raise Bad("고른 순간의 영상을 읽지 못했어요. 다른 장면을 골라 주세요.")
    k, _ = cuts(G, 3)
    at = max(0, int(np.searchsorted(T, t+1e-6, side='right'))-1)
    a = max([0, *[i for i in k if i <= at]])
    b = min([len(T), *[i for i in k if i > at]])
    end = T[b] if b<len(T) else T[-1]+(T[-1]-T[-2])
    return T[a], end, a>0, b<len(T)


def source_window(times, first, stop, shot_end, offset, rate):
    """Preserve the exclusive cut time even after actor subsampling."""
    start=float(times[first])
    end=float(times[stop]) if stop<len(times) else float(times[stop-1])+1/rate
    end=min(end,shot_end)
    return dict(start=round(start+offset,6), seconds=round(end-start,6), timed=True)


def read(path, a, b):
    """a초부터 b초까지를 1초에 최대 12장으로 -> 시각들, 그림들 (긴 쪽 1280 이하)"""
    T, F = [], []
    for t, get in play(path, a, b):
        if T and t < a + len(T) / FPS - .012: continue
        f = get()
        if f is None: continue
        k = SIDE / max(f.shape[:2]); f = cv2.resize(f, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else f; T.append(t); F.append(f)
        if len(F) == MAX_FRAMES: break
    return np.array(T), F


def full(path, times):
    """계산은 긴 쪽 1280으로 하지만, 오려 낸 주인공의 색은 원본 크기에서 가져온다 -> 그 시각들의 원본 그림들, 몇 배 큰지"""
    F, want = [], list(times); k = 1.
    for t, get in play(path, want[0] - .002, want[-1] + .02):
        if len(F) < len(want) and abs(t - want[len(F)]) < .004:
            f = get()
            if f is None: return [], 1.
            F.append(f); k = max(f.shape[:2]) / SIDE
            if k < 1.05: return [], 1.
    return (F, k) if len(F) == len(want) else ([], 1.)


def letterbox(frames):
    """영화의 검은 띠를 잘라 낸다 -> 그림들, 남은 부분의 (왼쪽, 위). 아래 띠에 자막이 있어도 된다. 크기는 8의 배수로 맞춘다."""
    m = np.max([f.max(2) for f in frames[:: max(1, len(frames) // 8)]], 0); h, w = m.shape

    def bar(v, side):                                    # v: 줄마다 (제일 밝은 값, 가운데 값)
        n = len(v); a = next((i for i in range(n // 3) if v[i][0] > 24), 0); b = next((i for i in range(n // 3) if v[n - 1 - i][0] > 24), 0)
        if a > .02 * n and all(x[1] <= 24 for x in v[n - a + 2:]): return a, a
        return (a, b) if min(a, b) > .02 * n and abs(a - b) < .03 * n else (0, 0)
    t, b = bar([(r.max(), np.median(r)) for r in m], h); l, r = bar([(c.max(), np.median(c)) for c in m.T], w); t, b, l, r = [x + 1 if x else 0 for x in (t, b, l, r)]
    H, W = (h - t - b) // 8 * 8, (w - l - r) // 8 * 8; return [f[t:t + H, l:l + W].copy() for f in frames], (l, t)


def homographies(frames, masks):
    """카메라 움직임: 각 프레임 -> 0번 프레임 (배경 특징점으로 계산)"""
    orb = cv2.ORB_create(1500); K = []
    for f, m in zip(frames, masks):
        bg = 255 - cv2.dilate((m * 255).astype(np.uint8), np.ones((15, 15), np.uint8)); K.append(orb.detectAndCompute(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), bg))
    H = [np.eye(3)]; bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True); d = np.hypot(*frames[0].shape[:2])
    for i in range(1, len(frames)):
        h = np.eye(3); (ka, da), (kb, db) = K[i], K[i - 1]
        if da is not None and db is not None and len(ka) > 30 and len(kb) > 30:
            m = bf.match(da, db)
            if len(m) > 25:
                p, q = np.float32([ka[x.queryIdx].pt for x in m]), np.float32([kb[x.trainIdx].pt for x in m])
                A, inl = cv2.estimateAffinePartial2D(p, q, ransacReprojThreshold=2.5)
                if A is not None and inl.sum() > 20 and .9 < np.hypot(A[0, 0], A[1, 0]) < 1.1 and np.hypot(A[0, 2], A[1, 2]) < .2 * d: h[:2] = A
                if np.abs(h - np.eye(3)).max() < .35 and np.abs(h[:2, :2] - np.eye(2)).max() < 8e-4: h = np.eye(3)   # 고정 카메라의 떨림 무시
        H.append(H[-1] @ h)
    return H


def spread(m, p, n=3):
    """마스크 안쪽 깊숙한 곳에서 서로 먼 점 n개 (처음 누른 점 p를 앞에)"""
    d = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5); P = [list(p)]; yy, xx = np.mgrid[:m.shape[0], :m.shape[1]]; r = np.hypot(xx - p[0], yy - p[1])
    for _ in range(n): j = np.unravel_index(np.argmax(np.minimum(d, .35 * d.max()) * r), d.shape); P.append([float(j[1]), float(j[0])]); r = np.minimum(r, np.hypot(xx - j[1], yy - j[0]))
    return P


class Sam:
    def __init__(self, folder, dev=None):
        import torch
        from transformers import Sam2Model, Sam2Processor, Sam2VideoModel, Sam2VideoProcessor
        self.t = torch; self.dev = dev or ("cuda" if torch.cuda.is_available() else "cpu"); self.seen = None; self.dt = torch.bfloat16 if self.dev == "cuda" else torch.float32
        self.f = folder; self.I = (Sam2Model, Sam2Processor); self.V = (Sam2VideoModel, Sam2VideoProcessor)

    def look(self, rgb):
        """사진 한 장을 모델에 넣어 둔다. 같은 사진이면 다시 계산하지 않는다"""
        M, P = self.I; key = hash(rgb.tobytes())
        if not self.seen: self.seen = [M.from_pretrained(self.f, torch_dtype=self.dt).to(self.dev).eval(), P.from_pretrained(self.f), None, None, None]
        m, p = self.seen[:2]
        if self.seen[2] != key: inp = p(images=rgb, return_tensors="pt").to(self.dev); self.seen[2:] = [key, m.get_image_embeddings(inp["pixel_values"].to(self.dt)), inp["original_sizes"].cpu()]

    def ask(self, sets, multi, boxes=None):
        """점 묶음마다 (상자가 있으면 함께) 물체 후보들 -> (묶음, 후보, 높이, 너비) 마스크, 점수"""
        m, p, _, emb, size = self.seen; q = p(input_points=[sets], input_labels=[[[1] * len(x) for x in sets]], original_sizes=size, return_tensors="pt", **({"input_boxes": [boxes]} if boxes else {})).to(self.dev)
        o = m(input_points=q["input_points"].to(self.dt), input_labels=q["input_labels"], image_embeddings=emb, multimask_output=multi, **({"input_boxes": q["input_boxes"].to(self.dt)} if boxes else {})); return p.post_process_masks(o.pred_masks.float().cpu(), size)[0].numpy() > 0, o.iou_scores[0].float().cpu().numpy()

    def around(self, m):
        """마스크를 감싸는 상자로 다시 물은 후보들 [(마스크, 점수, 넓이비, 원래 것을 담은 비율)]: 다리, 깃털처럼 가는 부분이 더 들어온다"""
        h, w = m.shape; ys, xs = np.where(m); a, b = np.ptp(xs), np.ptp(ys); n = m.sum()
        B = [float(max(0, xs.min() - .06 * a)), float(max(0, ys.min() - .06 * b)), float(min(w - 1, xs.max() + .06 * a)), float(min(h - 1, ys.max() + .1 * b))]
        ms, sc = self.ask([spread(m, (float(xs.mean()), float(ys.mean())), 4)], True, [B]); return [(x, float(q), x.sum() / n, (x & m).sum() / n) for x, q in zip(ms[0], sc[0])]

    def every(self, rgb, m):
        """마스크에 딸린 것까지 넉넉히 담은 마스크: 덜 오려진 발이나 깃털도 배경에서는 지워야 한다"""
        out = m.copy()
        with self.t.inference_mode():
            self.look(rgb)
            for x, q, big, hold in self.around(m): out |= x if hold > .85 and big < 1.3 and q > .6 else m
        self.free(); return out

    def at(self, rgb, pts, want=None):
        """누른 곳(하나 이상)이 가리키는 물체 하나. 한 곳만 눌렀을 때는 부리나 셔츠 같은 부분보다 전체를 고른다.
        want는 고를 때 화면에서 본 윤곽: 있으면 그것과 가장 비슷한 후보를 쓴다"""
        h, w = rgb.shape[:2]; P = [[x * w, y * h] for x, y in pts]
        with self.t.inference_mode():
            self.look(rgb); ms, sc = self.ask([P], len(P) == 1); j = int(sc[0].argmax()); A = [(ms[0, j], float(sc[0, j]))]; C = [m for m in ms[0] if m.sum() > 60]
            if len(P) == 1 and C:
                again, s2 = self.ask([spread(m, P[0]) for m in C], False)      # 후보 안쪽의 점 몇 개로 다시 물어 같은 모양이 나오면 진짜 한 물체다
                v = [s2[i, 0] * (m & again[i, 0]).sum() / max(1, (m | again[i, 0]).sum()) * min(1, m.mean() / .04) ** .25 * (.8 if m.mean() > .45 else 1) for i, m in enumerate(C)]
                A = [(again[i, 0], float(s2[i, 0])) for i in np.argsort(v)[::-1]] + [(m, float(q)) for m, q in zip(ms[0], sc[0])]
            if A[0][0].sum() > 60: A = sorted(((x, q) for x, q, big, hold in self.around(A[0][0]) if hold > .95 and big < 1.2 and q > .85 * A[0][1]), key=lambda c: -c[1])[:1] + A
        if want is None or not want.any(): return A[0]
        same = [(m & want).sum() / max(1, (m | want).sum()) for m, _ in A]; j = int(np.argmax(same)); return A[j] if same[j] > .85 else (want, .9) if same[j] > .4 else A[0]

    def grid(self, rgb, n=9):
        """사진 한 장을 격자로 찍어 얻은 물체 후보들"""
        h, w = rgb.shape[:2]; pts = [[[(i + .5) * w / n, (j + .5) * h / n]] for j in range(n) for i in range(n)]; out = []
        with self.t.inference_mode():
            self.look(rgb)
            for k in range(0, len(pts), 27): ms, sc = self.ask(pts[k:k + 27], True); out += [(ms[i, j], float(sc[i, j])) for i in range(ms.shape[0]) for j in range(ms.shape[1])]
        return out

    def track(self, rgbs, k, mask):
        self.free(); M, P = self.V; m = M.from_pretrained(self.f, torch_dtype=self.dt).to(self.dev).eval(); p = P.from_pretrained(self.f); h, w = rgbs[0].shape[:2]; res = [None] * len(rgbs)
        with self.t.inference_mode():
            for rev in (False, True):
                if rev and k == 0: break
                s = p.init_video_session(video=rgbs, inference_device=self.dev, processing_device="cpu", video_storage_device="cpu", dtype=self.dt)
                p.add_inputs_to_inference_session(inference_session=s, frame_idx=k, obj_ids=1, input_masks=mask); m(inference_session=s, frame_idx=k)
                for o in m.propagate_in_video_iterator(s, start_frame_idx=k, reverse=rev):
                    res[o.frame_idx] = p.post_process_masks([o.pred_masks.float().cpu()], original_sizes=[[h, w]], binarize=True)[0][0, 0].numpy().astype(bool)
        del m; self.free(); return res

    def free(self):
        import gc; self.seen = None; gc.collect()
        if self.dev == "cuda": self.t.cuda.empty_cache()


def pick(sam, frames, k):
    """자동 선택: 스스로 움직이고, 화면 가운데 가깝고, 적당히 큰 물체 -> 마스크, 얼마나 주인공다운지"""
    h, w = frames[0].shape[:2]; none = [np.zeros((h, w), bool)] * len(frames); mv = np.zeros((h, w), np.float32); idx = [i for i in range(max(0, k - 8), min(len(frames), k + 9), 4) if i != k]
    g = lambda f: cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (0, 0), 2).astype(np.float32); base = g(frames[k])
    for i in idx:
        a, b = sorted((i, k)); H = homographies(frames[a:b + 1], none[a:b + 1])[-1]; H = H if i == b else np.linalg.inv(H)
        warp = cv2.warpPerspective(g(frames[i]), H, (w, h), borderMode=cv2.BORDER_REPLICATE); mv += np.abs(warp - base)
    mv /= max(1, len(idx)); yy, xx = np.mgrid[:h, :w]; seen = []; busy = np.maximum(0, mv - np.median(mv) - 1); total = max(1., float(busy.sum()))
    for m, iou in sam.grid(cv2.cvtColor(frames[k], cv2.COLOR_BGR2RGB)):
        a = m.mean()
        if not .006 < a < .5 or iou < .6: continue
        edge = (m[:, 0].mean() + m[:, -1].mean() + m[0].mean() + m[-1].mean())
        ring = cv2.dilate(m.astype(np.uint8), np.ones((31, 31), np.uint8)).astype(bool) & ~m
        if not ring.any(): continue
        rel = min(3, float(mv[m].mean() + 2) / float(mv[ring].mean() + 2)); c = np.hypot(xx[m].mean() / w - .5, yy[m].mean() / h - .5)
        thick = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5).max() / m.sum() ** .5; part = float(busy[m].sum()) / total      # 통통한 정도 (동그라미 .56, 동물 .25~.45, 흔들리는 가지나 글자는 .15 아래), 화면의 움직임 가운데 이 물체의 몫
        score = iou ** 3 * rel ** 1.5 * (float(mv[m].mean()) + 1) ** .5 * a ** .5 * min(1, a / .025) ** 1.5 * (part + .01) ** .35 * min(1, thick / .25) * np.exp(-1.6 * c) * np.exp(-3 * edge)
        seen.append((score, m))
    if not seen: return None, 0.
    seen.sort(key=lambda x: -x[0]); s0, m0 = seen[0]
    for s, m in seen[1:12]:                       # 부품(줄무늬, 눈)보다 전체를 고른다
        if m.sum() > m0.sum() and (m & m0).sum() > .9 * m0.sum() and s > .55 * s0 and mv[m & ~m0].mean() > .5 * mv[m0].mean(): m0 = m      # 같이 움직이는 부분만 합친다
    return m0, float(s0)


def scout(video, sam):
    """자동일 때: 후보 장면을 1.5초씩 보고, 스스로 움직이는 주인공이 뚜렷한 장면부터 차례로"""
    out = []
    for a, b, v in sorted((x for x in shots(video) if x[1] - x[0] > .7), key=lambda s: -min(s[1] - s[0], 5) * (s[2] + .3))[:8]:
        t = (a + b) / 2; T, F = read(video, max(a + .05, t - .75), min(b - .05, t + .75))
        if len(F) < 6: continue
        F, _ = letterbox(F); k = 640 / max(F[0].shape[:2]); F = [cv2.resize(f, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) for f in F] if k < 1 else F; m, q = pick(sam, F, len(F) // 2)
        q *= min(1, (b - a) / 2.5) ** .5; print(f"장면 {a:.1f}~{b:.1f}초: 움직임 {v:.1f}, 주인공 점수 {q:.2f}, 넓이 {0 if m is None else 100 * m.mean():.1f}%", flush=True); out.append((q, float(T[len(F) // 2])))
    best = [t for q, t in sorted(out, reverse=True) if q > .1][:3]      # 진짜 주인공은 0.17 이상, 풍경만 있는 영상의 산이나 바위는 0.05 이하였다
    if not best: raise Bad("움직이는 주인공을 찾지 못했어요. 화면에서 직접 눌러 골라 주세요." if out else "영상이 너무 짧아요. 컷이 바뀌지 않고 2초 이상 이어지는 영상을 넣어 주세요.")
    return best


def tidy(m, part=.08):
    n, lab, st, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)), connectivity=8)
    if n < 2: return np.zeros_like(m)
    a = st[1:, 4]; return np.isin(lab, 1 + np.where(a >= part * a.max())[0])


def embrace(M):
    """주인공이 품거나 손에 쥔 것까지 덮은 모양들. 주인공이 든 사과는 주인공도 배경도 아닌데, 그대로 두면 배경 공중에 남는다"""
    a = [m.sum() for m in M if m.any()]; r = max(4, round(.1 * float(np.median(a)) ** .5)) if a else 4; k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)); return [cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, k) > 0 for m in M]


def background(frames, M, H, r=0):
    """주인공이 비켜난 순간들을 모아 만든 배경 (r번 프레임 기준) 과 확실한 곳"""
    h, w = frames[0].shape[:2]; D = [cv2.dilate(m.astype(np.uint8), np.ones((13, 13), np.uint8)) for m in M]; U = np.max([cv2.warpPerspective(d, hh, (w, h)) for d, hh in zip(D, H)], 0)
    ys, xs = np.where(U > 0); z = np.s_[max(0, ys.min() - 24):min(h, ys.max() + 24), max(0, xs.min() - 24):min(w, xs.max() + 24)]; S, K = [], []; ref = frames[r][z].astype(np.int16)
    K_ok = [m.any() for m in M]                              # 주인공을 놓친 프레임은 배경 계산에 쓰지 않는다
    for i in range(len(frames)):
        f = cv2.warpPerspective(frames[i], H[i], (w, h))[z]; v = cv2.warpPerspective(1 - D[i], H[i], (w, h), flags=cv2.INTER_NEAREST)[z].astype(bool); near = v & (D[r][z] == 0)
        if i != r and near.sum() > 200: f = np.clip(f.astype(np.int16) + np.median((ref - f)[near], 0).astype(np.int16), 0, 255).astype(np.uint8)   # 밝기 맞춤
        if K_ok[i]: S.append(f); K.append(v)
    S, K = np.array(S), np.array(K); cnt = K.sum(0); md, sp = np.zeros(S.shape[1:], np.float32), np.full(S.shape[1:3], 99., np.float32)
    for y in range(0, S.shape[1], 64):                       # 줄 묶음 단위로 계산해 메모리를 아낀다
        q = np.where(K[:, y:y + 64, :, None], S[:, y:y + 64], np.nan).astype(np.float32)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore"); m_ = np.nanmedian(q, 0); md[y:y + 64] = np.nan_to_num(m_); sp[y:y + 64] = np.nan_to_num(np.nanmean(np.abs(q - m_), 0).mean(-1), nan=99)
    bg = frames[r].copy(); ok = np.zeros((h, w), bool); g = (cnt >= min(3, max(2, len(S) // 6))) & (sp < 22); b = bg[z]; b[g] = md[g].astype(np.uint8); ok[z] = g; return bg, ok


def drop_static(frames, M, H, bg, ok):
    """오려 낸 조각 중 배경과 똑같은 부분(뒤에 있던 산호, 바위)을 뺀다. 우연히 색만 같은 손목이나 손바닥은 남긴다"""
    h, w = frames[0].shape[:2]; out = []; K3, K7 = np.ones((3, 3), np.uint8), np.ones((7, 7), np.uint8)
    band = lambda x, wide=7: (lambda g: cv2.GaussianBlur(g, (0, 0), 1.2) - cv2.GaussianBlur(g, (0, 0), wide))(cv2.cvtColor(x, cv2.COLOR_BGR2GRAY).astype(np.float32))      # 무늬만
    cnt = np.zeros((4, h, w), np.int16)                      # 자리마다: 주인공으로 오려진 프레임, 그중 배경과 같아 보인 것, 안 오려진 프레임, 그중 같아 보인 것
    for f, m, hh in zip(frames, M, H):
        if not m.any(): continue
        D, V = [cv2.warpPerspective(x.astype(np.uint8), hh, (w, h), flags=cv2.INTER_NEAREST) > 0 for x in (m, np.ones((h, w)))]; q = cv2.GaussianBlur(cv2.absdiff(cv2.warpPerspective(f, hh, (w, h)), bg), (5, 5), 0).max(2) < 14
        cnt += np.stack([D, D & q, V & ~D, V & ~D & q])
    fixed = ok & (cnt[1] >= .7 * cnt[0]) & (cnt[3] >= .9 * cnt[2]) & (cnt[2] >= .35 * (cnt[0] + cnt[2])); sure = cv2.erode(ok.astype(np.uint8), K7)      # 영상 내내 그대로인 곳, 모르는 자리에서 떨어진 곳
    count = lambda m, least: sum(a > least for a in cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)[2][1:, 4])
    for f, m, hh in zip(frames, M, H):
        I = np.linalg.inv(hh); b = cv2.warpPerspective(bg, I, (w, h)); k = cv2.warpPerspective(ok.astype(np.uint8), I, (w, h), flags=cv2.INTER_NEAREST).astype(bool); area = m.sum(); drop = np.zeros_like(m)
        far = cv2.GaussianBlur(cv2.absdiff(f, b), (5, 5), 0).max(2); same = k & m & (far < 12); _, lab, st, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(same.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)))
        near = k & m & (cv2.absdiff(f, b).max(2) < 26); tf, tb = band(f), band(b); pieces = count(m, .004 * area)
        at = lambda x: cv2.warpPerspective(x.astype(np.uint8), I, (w, h), flags=cv2.INTER_NEAREST).astype(bool); clear = at(sure); _, thin, s2, _ = cv2.connectedComponentsWithStats((same & at(fixed)).astype(np.uint8))
        for i in [i for i in range(1, len(s2)) if max(30, .002 * area) < s2[i, 4] <= .03 * area]:      # 붙어 온 나뭇가지처럼 가는 것: 늘 그 자리에 있고 무늬까지 뚜렷하게 같을 때만
            c = (thin == i) & clear; u, v = band(f, 3)[c], band(b, 3)[c]
            if len(v) > .6 * s2[i, 4] and v.std() > 2.5 and float((u * v).sum() / (np.sqrt((u * u).sum() * (v * v).sum()) + 1e-6)) > .9: drop |= cv2.dilate((thin == i).astype(np.uint8), K7).astype(bool) & near
        for i in [i for i in range(1, len(st)) if st[i, 4] > .015 * area]:
            c = lab == i; u, v = tf[c], tb[c]; c = cv2.dilate(c.astype(np.uint8), K7).astype(bool) & near
            if v.std() > .7: real = float((u * v).sum() / (np.sqrt((u * u).sum() * (v * v).sum()) + 1e-6)) > .55      # 무늬까지 같아야 진짜 배경이다
            else: real = np.median(far[lab == i]) < 4 and count(m & ~c, .004 * area) <= pieces and (cv2.dilate(c.astype(np.uint8), K3).astype(bool) & ~m).any()      # 무늬 없는 물이나 하늘: 떼어도 몸이 갈라지거나 구멍 나지 않을 때만
            if real: drop |= c
        n = tidy(m & ~drop, .22); out.append(n if n.sum() > .5 * area else m)
    return out


def soft(a, hole):
    """구멍을 둘레 색으로 부드럽게 잇는다 (하늘, 물, 벽에 알맞다)"""
    a = a.astype(np.float32); a = a[..., None] if a.ndim == 2 else a; k = (~hole).astype(np.float32); P = [(a, k)]
    while k.min() == 0 and min(k.shape) > 3: w = cv2.pyrDown(k); a = np.atleast_3d(cv2.pyrDown(a * k[..., None])) / np.maximum(w, 1e-6)[..., None]; k = (w > 1e-3).astype(np.float32); P.append((a, k))
    o = P[-1][0]
    for a, k in P[-2::-1]: o = np.where(k[..., None] > 0, a, np.atleast_3d(cv2.pyrUp(o, dstsize=k.shape[::-1])))
    for r in (15, 7, 5, 3, 3, 3): b = np.atleast_3d(cv2.blur(o, (r, r))); o = np.where(hole[..., None], b, o)
    return o[..., 0] if o.shape[2] == 1 else o


def texture(im, hole):
    """구멍 둘레의 무늬가 얼마나 거친지, 구멍 안까지 이어 본 그림 (매끈한 하늘 0~1, 풀밭 4 이상)"""
    h, w = hole.shape; z = (640, round(640 * h / w)); g = cv2.resize(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), z, interpolation=cv2.INTER_AREA).astype(np.float32); out = cv2.resize(cv2.dilate(hole.astype(np.uint8), np.ones((9, 9), np.uint8)), z, interpolation=cv2.INTER_NEAREST) == 0
    e = np.abs(g - cv2.GaussianBlur(g, (0, 0), 2.5)); v = out.astype(np.float32); return cv2.resize(soft(cv2.GaussianBlur(e * v, (0, 0), 6) / np.maximum(cv2.GaussianBlur(v, (0, 0), 6), 1e-3), ~out), (w, h))


def specks(im, hole):
    """매끈한 배경에 남은 작은 티(깃털 끝, 발톱, 그림자 조각). 구멍 바깥에서 이어지는 큰 물체(나뭇가지)는 건드리지 않는다"""
    h, w = hole.shape; r = max(7, w // 40) | 1; ring = cv2.dilate(hole.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))) > 0
    odd = ring & ~hole & (np.abs(im - soft(im, ring)).max(2) > 14) & (texture(im, ring) < 1.4); _, lab, st, _ = cv2.connectedComponentsWithStats(odd.astype(np.uint8), connectivity=8); rim = set(np.unique(lab[ring & (cv2.erode(ring.astype(np.uint8), np.ones((5, 5), np.uint8)) == 0)]))
    return cv2.dilate(np.isin(lab, [i for i in range(1, len(st)) if i not in rim and st[i, 4] < .001 * h * w]).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0


def quilt(im, hole, seed=0):
    """무늬가 있는 배경의 구멍을 둘레에 있는 진짜 조각들로 메운다 (PatchMatch 방식). 없던 물건이 생기지 않는다.
    im: 구멍 안은 부드럽게 이어 둔 그림, hole: 메울 곳"""
    H, W = hole.shape; ys, xs = np.where(hole); m = int(max(48, .8 * max(np.ptp(ys), np.ptp(xs)))); y0, y1, x0, x1 = max(0, ys.min() - m), min(H, ys.max() + m), max(0, xs.min() - m), min(W, xs.max() + m)
    A, B = im[y0:y1, x0:x1].astype(np.float32), hole[y0:y1, x0:x1]; rng = np.random.default_rng(seed); r = 3; o = np.stack(np.mgrid[-r:r + 1, -r:r + 1], -1).reshape(-1, 2); near = np.exp(-(o ** 2).sum(1) / 8.).astype(np.float32)
    top = min(1., 520 / max(B.shape), (25000 / B.sum()) ** .5); depth = max(0, int(np.ceil(np.log2(max(1., cv2.distanceTransform(B.astype(np.uint8), cv2.DIST_L2, 5).max() * top / 5))))); depth = min(depth, max(0, int(np.log2(max(1., min(B.shape) * top / 44))))); N = None; out = None
    for lv in range(depth, -1, -1):
        k = top / 2 ** lv; h, w = max(16, round(B.shape[0] * k)), max(16, round(B.shape[1] * k)); a = cv2.resize(A, (w, h), interpolation=cv2.INTER_AREA); b = cv2.resize(B.astype(np.float32), (w, h), interpolation=cv2.INTER_AREA) > .02
        if out is not None: up = cv2.resize(out, (w, h), interpolation=cv2.INTER_CUBIC); a[b] = up[b]
        near_b = cv2.dilate(b.astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)) > 0; ok = ~near_b; ok[:r] = ok[-r:] = False; ok[:, :r] = ok[:, -r:] = False; src = np.argwhere(ok)
        if len(src) < 60: return im
        T = np.argwhere(near_b); at = np.full((h, w), -1, np.int64); at[T[:, 0], T[:, 1]] = np.arange(len(T)); P = T[:, None] + o[None]; inside = (P[..., 0] >= 0) & (P[..., 0] < h) & (P[..., 1] >= 0) & (P[..., 1] < w); py, px = P[..., 0].clip(0, h - 1), P[..., 1].clip(0, w - 1); hid = b[py, px]
        if N is None: S = src[rng.integers(len(src), size=len(T))]
        else:                                                # 거친 단계에서 찾은 짝을 이어받는다
            q = np.round(N[(T[:, 0] * N.shape[0] // h).clip(0, N.shape[0] - 1), (T[:, 1] * N.shape[1] // w).clip(0, N.shape[1] - 1)] * [h, w]).astype(int) + T; q = q.clip([r, r], [h - r - 1, w - r - 1]); bad = ~ok[q[:, 0], q[:, 1]]; q[bad] = src[rng.integers(len(src), size=int(bad.sum()))]; S = q
        wt = near[None] * inside * np.where(hid, .5, 1.)      # 진짜로 아는 화소를 더 믿는다
        wt /= wt.sum(1, keepdims=True)
        for it in range(10 if lv == depth else 5 if lv else 3):
            cur = a[py, px]; cost = lambda s: (((a[s[:, 0, None] + o[:, 0], s[:, 1, None] + o[:, 1]] - cur) ** 2).sum(2) * wt).sum(1); C = cost(S)
            for step in (8, 1, 2, 1) if it < 2 else (1, 1):
                for dy, dx in ((0, step), (0, -step), (step, 0), (-step, 0)):   # 이웃의 짝 옆자리를 써 본다
                    n = at[(T[:, 0] + dy).clip(0, h - 1), (T[:, 1] + dx).clip(0, w - 1)]; q = np.where(n[:, None] >= 0, S[n] - [dy, dx], S).clip([r, r], [h - r - 1, w - r - 1]); q = np.where(ok[q[:, 0], q[:, 1]][:, None], q, S); c = cost(q); g = c < C; S[g] = q[g]; C[g] = c[g]
            R = max(h, w)
            while R > 1: q = (S + rng.integers(-R, R + 1, size=S.shape)).clip([r, r], [h - r - 1, w - r - 1]); q = np.where(ok[q[:, 0], q[:, 1]][:, None], q, S); c = cost(q); g = c < C; S[g] = q[g]; C[g] = c[g]; R //= 3
            sig = np.percentile(C, 75) + 1; v = (np.exp(-C / (2 * sig)) + 1e-4)[:, None] * wt; col = a[S[:, 0, None] + o[:, 0], S[:, 1, None] + o[:, 1]]; num = np.stack([np.bincount((py * w + px)[inside], (col[..., i] * v)[inside], h * w) for i in range(3)], -1); den = np.bincount((py * w + px)[inside], v[inside], h * w); new = (num / np.maximum(den, 1e-9)[:, None]).reshape(h, w, 3).astype(np.float32); a[b] = new[b]
        N = np.zeros((h, w, 2)); N[T[:, 0], T[:, 1]] = (S - T) / [h, w]; out = a.copy()
    # 원래 크기에서는 찾은 짝을 그대로 따라 또렷한 화소를 가져온다
    h, w = B.shape; Y, X = np.where(B); q = np.round(N[(Y * N.shape[0] // h).clip(0, N.shape[0] - 1), (X * N.shape[1] // w).clip(0, N.shape[1] - 1)] * [h, w]).astype(int); sy, sx = (Y + q[:, 0]).clip(0, h - 1), (X + q[:, 1]).clip(0, w - 1); res = cv2.resize(out, (w, h), interpolation=cv2.INTER_CUBIC)
    if top < 1: sharp = A[sy, sx] - cv2.GaussianBlur(A, (0, 0), .7 / top)[sy, sx]; g = ~B[sy, sx]; res[Y[g], X[g]] += sharp[g]
    f = im.copy(); z = A.copy(); z[B] = res[B]; f[y0:y1, x0:x1] = z.clip(0, 255).astype(np.uint8); return f


def settle(im, hole):
    """메운 곳의 색을 경계에서 둘레와 맞추고, 그 차이를 안쪽까지 부드럽게 나눠 준다 (이음매가 안 보이게). 색이 크게 다른 경계는 다른 물건이니 그대로 둔다"""
    h, w = hole.shape; m = hole.astype(np.float32)[..., None]; a = im.astype(np.float32); s = max(3., w / 200); G = lambda v: np.atleast_3d(cv2.GaussianBlur(v, (0, 0), s)); d = G(a * (1 - m)) / np.maximum(G(1 - m), 1e-3) - G(a * m) / np.maximum(G(m), 1e-3)
    ring = hole & (cv2.erode(hole.astype(np.uint8), np.ones((5, 5), np.uint8), borderValue=1) == 0) & (np.abs(d).max(2) < 34); return im if ring.sum() < 50 else np.where(hole[..., None], a + soft(d, ~ring), a).clip(0, 255).astype(np.uint8)


def mend(im, hole):
    """매끈한 곳은 부드럽게, 무늬가 있는 곳은 둘레의 조각으로 메운 그림"""
    u = np.clip((texture(im, hole) - .9) / .8, 0, 1); u = (u * u * (3 - 2 * u) * hole)[..., None]; out = soft(im, hole).clip(0, 255).astype(np.uint8)
    print(f"메울 곳 {100 * hole.mean():.1f}%, 그중 무늬가 있는 곳 {100 * (u > .5).sum() / hole.sum():.0f}%", flush=True)
    try: return settle((out * (1 - u) + quilt(out, hole) * u).clip(0, 255).astype(np.uint8), hole) if (u > .1).any() else out
    except Exception as e: print("무늬 메우기는 건너뜁니다:", type(e).__name__, e, flush=True); return out                # 없어도 되는 단계라 전체를 멈추지 않는다


def smooth(v, s=2.0):
    v = np.asarray(v, float); r = int(3 * s); k = np.exp(-.5 * (np.arange(-r, r + 1) / s) ** 2); k /= k.sum()
    p = np.concatenate([2 * v[0] - v[1:r + 1][::-1], v, 2 * v[-1] - v[-r - 1:-1][::-1]]) if len(v) > r else np.pad(v, r, mode="edge"); return np.convolve(p, k, "valid")


def follow(video, sam, t, clicks, auto, lines=None):
    """t초 근처에서 컷이 안 바뀌는 구간을 읽고, 주인공을 골라 따라간다 -> 그림들, 시각들, 마스크들, 고른 프레임 번호, 잘 나온 구간"""
    L = MAX_FRAMES / FPS; lo, hi, ca, cb = segment(video, t, L); lo += .02 if ca else 0
    a = max(lo, min(t - (.5 if auto else .15) * L, hi - L)); T, F = read(video, a, min(hi - .01, a + L + .02))
    if len(F) < 8 or T[-1] - T[0] < .6: raise Bad("고른 장면이 너무 짧아요. 컷이 바뀌지 않고 2초 이상 이어지는 부분을 골라 주세요.")
    H0, W0 = F[0].shape[:2]; F, (ox, oy) = letterbox(F); h, w = F[0].shape[:2]; k = int(np.argmin(np.abs(T - t)))
    say("주인공을 찾고 있어요"); rgb = [cv2.cvtColor(f, cv2.COLOR_BGR2RGB) for f in F]
    if clicks:
        p = [[(x * W0 - ox) / w, (y * H0 - oy) / h] for x, y in clicks]; p = [q for q in p if 0 <= q[0] <= 1 and 0 <= q[1] <= 1]      # 검은 띠를 뺀 자리로 옮긴다
        if not p: raise Bad("검은 띠를 눌렀어요. 주인공을 눌러 주세요.")
        want = np.zeros((H0, W0), np.uint8); cv2.fillPoly(want, [np.round(np.array(l) * [W0, H0]).astype(np.int32) for l in lines or []], 1); m, _ = sam.at(rgb[k], p, want[oy:oy + h, ox:ox + w] > 0)
    else: m, _ = pick(sam, F, k)
    if m is None or not m.any(): raise Bad("움직이는 주인공을 찾지 못했어요. 화면에서 직접 눌러 골라 주세요.")
    say("주인공을 따라가며 오려 내고 있어요"); M = [tidy(m) if m is not None else np.zeros((h, w), bool) for m in sam.track(rgb, k, m)]
    A = np.array([m.sum() for m in M], float); med = np.median(A[A > 0]) if (A > 0).any() else 0
    if med < .0025 * h * w: raise Bad("고른 주인공이 너무 작아요. 더 크게 나온 장면을 골라 주세요.")
    if med > .8 * h * w: raise Bad("화면 전체가 골라졌어요. 주인공만 눌러 주세요.")
    edge = np.array([max(m[:, :2].any(1).mean(), m[:, -2:].any(1).mean(), m[:2].any(0).mean(), m[-2:].any(0).mean()) for m in M])
    good = (A > .3 * med) & (A < 3 * med) & (edge < .10)
    if good.sum() < 8: good = (A > .3 * med) & (A < 3 * med)       # 화면을 벗어난 주인공: 있는 만큼만 쓴다
    runs, s = [], None
    for i, g in enumerate(list(good) + [False]):
        if g and s is None: s = i
        if not g and s is not None: runs.append((s, i)); s = None
    s, e = max(runs, key=lambda r: (r[1] - r[0]) * (2 if clicks and r[0] <= k < r[1] else 1))      # 누른 순간이 들어 있는 쪽을 먼저
    if e - s < 6: raise Bad("주인공이 화면에 온전히 나오는 시간이 너무 짧아요. 다른 장면을 골라 주세요.")
    return F, T, M, s, e, (ox, oy), hi


def limbs(f):
    """팔다리가 얼마나 벌어져 있는지: 둘레(넓이의 제곱근의 몇 배), 땅 가까이에서 따로 떨어진 발의 수"""
    m = (cv2.resize(cv2.imread(str(f), -1)[..., 3], (512, 512), interpolation=cv2.INTER_AREA) > 127).astype(np.uint8); c = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]
    if not c: return 0., 0.
    c = max(c, key=cv2.contourArea); y = np.where(m.any(1))[0]; rows = [m[int(y.max() - q * np.ptp(y))] for q in (.03, .05, .07, .09, .12)]
    return cv2.arcLength(cv2.approxPolyDP(c, 2, True), True) / max(1., cv2.contourArea(c)) ** .5, float(np.median([((r[1:] == 1) & (r[:-1] == 0)).sum() for r in rows]))


def frozen(folder):
    """주인공이 스스로 전혀 움직이지 않는지 (사진을 늘여 만든 영상, 동상). 자리와 크기를 맞춘 그림들이 서로 거의 같으면 그렇다"""
    F = sorted(folder.glob("*.png")); F = [cv2.resize(cv2.imread(str(f), -1), (320, 320), interpolation=cv2.INTER_AREA) for f in F[:: max(1, len(F) // 8)]]; a = F[0]; far = []
    for b in F[1:]: x, y = a[..., 3] > 127, b[..., 3] > 127; both = cv2.erode((x & y).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0; far.append((np.abs(cv2.GaussianBlur(a[..., :3], (0, 0), 1.5).astype(np.float32) - cv2.GaussianBlur(b[..., :3], (0, 0), 1.5))[both].mean() if both.any() else 99., (x & y).sum() / max(1, (x | y).sum())))
    e, same = np.median([f[0] for f in far]) if far else 99., np.median([f[1] for f in far]) if far else 0.; print(f"장면끼리의 차이 {e:.1f}, 윤곽이 겹치는 정도 {same:.3f}", flush=True); return e < 2.4 and same > .965


def backwards(folder):
    """움직임은 첫 장면의 몸에서 출발해 계산한다. 첫 장면에서 다리가 겹쳐 있으면 붙은 몸이 되므로, 마지막 장면이 뚜렷이 더 벌어져 있으면 그림들을 거꾸로 놓는다.
    step4_dress.py와 step5_compose.py가 움직임과 길을 원래 순서로 되돌린다"""
    F = sorted(folder.glob("*.png")); a, b = limbs(F[0]), limbs(F[-1])
    if not (b[0] > 1.06 * a[0] and b[1] > a[1]): return False
    for p in F: p.rename(p.with_suffix(".tmp"))
    for p, q in zip(F, F[::-1]): p.with_suffix(".tmp").rename(q)
    print("마지막 장면의 팔다리가 더 벌어져 있어 거꾸로 계산합니다", np.round([*a, *b], 2)); return True


# ---------------------------------------------------------------- 사진, 한 순간만 쓸 수 있는 영상, 배경만
def picture(J, src):
    """사진이면 그 그림. 이름이 아니라 내용을 본다 (preview.jpg는 서버가 미리 바꿔 둔 것: HEIC, 투명한 PNG, 옆으로 누운 사진)"""
    if (J / "preview.jpg").exists(): return cv2.imread(str(J / "preview.jpg"))
    if (J / "preview.mp4").exists() or src.suffix.lower() == ".gif": return None
    im = cv2.imread(str(src), cv2.IMREAD_COLOR); return im


def sharpest(video, t=None, n=9):
    """t초의 한 장면. t가 없으면 여기저기서 가장 또렷하고 어둡지 않은 장면"""
    c = cv2.VideoCapture(str(video)); fps = c.get(cv2.CAP_PROP_FPS) or 24.; total = c.get(cv2.CAP_PROP_FRAME_COUNT) / fps; c.release(); best = None
    for q in [t] if t is not None else [total * (k + .5) / n for k in range(n)] if total > .2 else [0.]:
        for at, get in play(video, max(0., q - .02), q + 1.):
            f = get()
            if f is None: continue
            g = cv2.cvtColor(small(f), cv2.COLOR_BGR2GRAY); v = float(cv2.Laplacian(g, cv2.CV_32F).std()) * min(1, g.mean() / 40)
            if best is None or v > best[0]: best = (v, f, at)
            break
    if best is None:                                              # 찾아가기가 안 되는 파일: 처음 나오는 장면
        c = cv2.VideoCapture(str(video)); ok, f = c.read(); c.release()
        if not ok: fail("영상을 열 수 없어요. 다른 프로그램에서 재생되는지 확인해 주세요.")
        best = (0, f, 0.)
    return best[1], best[2]


ALIVE = ["an animal", "a dog", "a cat", "a bird", "a fish", "a horse", "an insect", "a person", "a child", "a cartoon character", "a doll or a toy figure", "a robot", "a dinosaur", "a stuffed animal", "a statue of a person", "a car", "an airplane", "a boat"]
STUFF = ["a tree", "leaves", "a rock", "a mountain", "the sky with clouds", "grass", "a flower bed", "water", "the ground", "a wall", "a building", "a fence", "a road", "a window", "a table or a chair", "a piece of fabric", "a shadow", "food on a plate", "a sign with text", "a blurred background"]


def subject(sam, im, clip):
    """움직임 없이 한 장에서 주인공 고르기: 또렷하고 둘레와 색이 다르고 통째로 보이는 것들 가운데, 낱말로 물어 살아 있는 것에 가장 가까운 것 -> 마스크 또는 None"""
    h, w = im.shape[:2]; yy, xx = np.mgrid[:h, :w]; lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32); seen = []
    for m, iou in sam.grid(cv2.cvtColor(im, cv2.COLOR_BGR2RGB)):
        a = m.mean()
        if not .008 < a < .86 or iou < .7: continue
        edge = max(m[:, :2].any(1).mean(), m[:, -2:].any(1).mean(), m[:2].any(0).mean()); ring = cv2.dilate(m.astype(np.uint8), np.ones((25, 25), np.uint8)).astype(bool) & ~m
        if not ring.any(): continue
        apart = float(np.linalg.norm(lab[m].mean(0) - lab[ring].mean(0))); thick = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5).max() / m.sum() ** .5; c = np.hypot(xx[m].mean() / w - .5, yy[m].mean() / h - .5)
        seen.append((iou ** 3 * a ** .4 * min(1, apart / 30 + .3) * min(1, thick / .2) * np.exp(-1.3 * c) * (1 - .45 * edge) * (.6 if a > .6 else 1), m))      # 화면에 꽉 차서 가장자리에서 잘린 얼굴도 주인공일 수 있다
    seen.sort(key=lambda x: -x[0]); top = []
    for v, m in seen:                                             # 거의 같은 것은 하나만
        if all((m & k).sum() / (m | k).sum() < .8 for _, k in top): top.append((v, m))
        if len(top) == 18: break
    if not top: return None
    try:
        import torch
        from PIL import Image
        from transformers import CLIPModel, CLIPProcessor
        M, P = CLIPModel.from_pretrained(clip, local_files_only=True).eval(), CLIPProcessor.from_pretrained(clip, local_files_only=True); cut = []
        for _, m in top:
            ys, xs = np.where(m); r = int(.56 * max(np.ptp(ys), np.ptp(xs))) + 4; cy, cx = (ys.min() + ys.max()) // 2, (xs.min() + xs.max()) // 2; q = np.where(m[..., None], im, (im * .25 + 170).astype(np.uint8)); q = cv2.copyMakeBorder(q, r, r, r, r, cv2.BORDER_CONSTANT, value=(200, 200, 200)); cut.append(Image.fromarray(q[cy:cy + 2 * r, cx:cx + 2 * r, ::-1]))
        with torch.no_grad(): p = M(**P(text=["a picture of " + x for x in ALIVE + STUFF], images=cut, return_tensors="pt", padding=True)).logits_per_image.softmax(1).numpy()
        live = p[:, :len(ALIVE)].sum(1); out = sorted(((float(v * live[i] ** 1.5), float(live[i]), i) for i, (v, _) in enumerate(top)), reverse=True); print("한 장에서 고르기:", [(round(v, 3), round(l, 2), (ALIVE + STUFF)[int(p[i].argmax())]) for v, l, i in out[:4]], flush=True)
        good = [i for v, l, i in out if l > .5 and v > .06]      # 진짜 주인공은 0.16 이상, 비행기처럼 생긴 구름은 0.03이었다
        if not good: return None
        m0, l0 = top[good[0]][1], live[good[0]]
        for i in sorted(good, key=lambda i: top[i][1].sum()):      # 눈이나 얼굴보다 몸 전체: 고른 것을 품은 더 큰 것도 살아 있는 것이면 그쪽으로
            m = top[i][1]
            if m.sum() > 1.05 * m0.sum() and (m & m0).sum() > .9 * m0.sum() and live[i] > .6 * l0: m0, l0 = m, max(l0, live[i])
        return m0
    except Exception as e: print("낱말로 고르기를 건너뜁니다:", type(e).__name__, e, flush=True); return top[0][1] if top[0][0] > .12 else None


def shrink(im): k = SIDE / max(im.shape[:2]); return (cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), 1 / k) if k < 1 else (im, 1.)


def land(J, im, t, why=None):
    """주인공 없이 배경만"""
    f, _ = shrink(im); F, _ = letterbox([f]); f = F[0]; h, w = f.shape[:2]; f = f[: h // 8 * 8, : w // 8 * 8]; h, w = f.shape[:2]
    for n in ("ref.png", "plate.png", "picked.jpg"): cv2.imwrite(str(J / n), f)
    cv2.imwrite(str(J / "mask.png"), np.zeros((h, w), np.uint8)); cv2.imwrite(str(J / "hole.png"), np.zeros((h, w), np.uint8)); (J / "track.json").write_text(json.dumps(dict(kind="land", why=why, width=w, height=h, fps=FPS, frames=1, center=[[w / 2, h / 2]], size=[1.], standing=False, moving_camera=False, hole=0., source=dict(start=round(float(t), 2), seconds=0.)))); say("배경을 준비했어요")


def photo(J, sam, im, opt, t, clip, why=None):
    """한 장으로: 주인공을 오려 내고 그 뒤를 둘레의 무늬로 메운다"""
    f, g = shrink(im); H0, W0 = f.shape[:2]; F, (ox, oy) = letterbox([f]); f = F[0]; h, w = f.shape[:2]; h, w = h // 8 * 8, w // 8 * 8; f = f[:h, :w]; rgb = cv2.cvtColor(f, cv2.COLOR_BGR2RGB); clicks = opt.get("clicks"); m = None; say("주인공을 찾고 있어요")
    if clicks:
        p = [[(x * W0 - ox) / w, (y * H0 - oy) / h] for x, y in clicks]; p = [q for q in p if 0 <= q[0] <= 1 and 0 <= q[1] <= 1]; want = np.zeros((H0, W0), np.uint8); cv2.fillPoly(want, [np.round(np.array(l) * [W0, H0]).astype(np.int32) for l in opt.get("lines") or []], 1)
        if p: m = sam.at(rgb, p, want[oy:oy + h, ox:ox + w] > 0)[0]
    else: m = subject(sam, f, clip)
    m = tidy(m) if m is not None and m.any() else None; big = 0 if m is None else m.mean()
    if m is None or big < .0008 or big > .86: return land(J, im, t, ("주인공을 찾지 못해 배경만 만들었어요." if m is None else "고른 주인공이 너무 작아 배경만 만들었어요." if big < .5 else "화면이 주인공으로 꽉 차 있어 배경만 만들었어요."))
    say("주인공을 오려 내고 있어요"); ys, xs = np.where(m); q = np.array([xs.mean(), ys.mean()]); size = m.sum() ** .5; ext = max(np.abs(xs - q[0]).max(), np.abs(ys - q[1]).max()) / size * 1.06; r = ext * size; C = int(np.clip(2 * r * g, CROP, FINE)) // 8 * 8; (J / "crops").mkdir(exist_ok=True); [x.unlink() for x in (J / "crops").glob("*.png")]
    at_ = lambda k, o: np.float32([[C / (2 * r * k), 0, C / 2 - (q[0] + o[0]) * C / (2 * r)], [0, C / (2 * r * k), C / 2 - (q[1] + o[1]) * C / (2 * r)]]); how = lambda k: cv2.INTER_AREA if r * k > C / 2 else cv2.INTER_LINEAR; a = cv2.warpAffine(cv2.GaussianBlur(cv2.erode(m.astype(np.uint8), np.ones((3, 3), np.uint8)) * 255, (0, 0), .8), at_(1, (0, 0)), (C, C), flags=how(1)); cv2.imwrite(str(J / "crops/0000.png"), np.dstack([cv2.warpAffine(im, at_(g, (ox, oy)), (C, C), flags=how(g)), a]))      # 색은 원본 크기에서
    say("주인공 뒤의 배경을 되살리고 있어요"); body = embrace([sam.every(rgb, m)])[0]; wide = max(13, w // 70) | 1; hole = cv2.dilate(body.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (wide, wide))); hole |= specks(f, hole > 0).astype(np.uint8); plate = mend(f, hole > 0)
    for n, v in (("ref.png", f), ("plate.png", plate), ("hole.png", hole * 255), ("mask.png", m.astype(np.uint8) * 255)): cv2.imwrite(str(J / n), v)
    prev = f.copy(); cv2.drawContours(prev, cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0], -1, (90, 230, 255), max(2, w // 320)); cv2.imwrite(str(J / "picked.jpg"), prev)
    (J / "track.json").write_text(json.dumps(dict(kind="still", why=why, width=w, height=h, fps=FPS, frames=1, crop=C, ref_center=q.tolist(), ref_half=float(r), center=[q.round(2).tolist()], size=[1.], reverse=False, standing=True, wobble=0., moving_camera=False, hole=float((hole > 0).mean()), source=dict(start=round(float(t), 2), seconds=0.)))); say("주인공을 오려 냈어요")


def views(J, frames, masks, s, H=None):
    try:
        from multiview import collect
        if H is None:
            H = homographies(frames, masks)
            origin = np.linalg.inv(H[s])
            H = [origin @ t for t in H]
        collect(J, frames, masks, s, H)
    except Exception as e:
        print("다른 시점을 쓰지 못했습니다:", e)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("job", type=Path); ap.add_argument("--sam", required=True); o = ap.parse_args(); J = o.job
    for old in ("views.npz", "refined.png", "observed.png", "multiview.json", "triangulated.npz"): (J / old).unlink(missing_ok=True)
    opt = json.loads((J / "options.json").read_text()) if (J / "options.json").exists() else {}; clip = Path(os.path.abspath(o.sam)).parent.parent / "NUI-Spatial-Studio/checkpoints/eval-clip"
    video = next((p for p in sorted(J.glob("video.*"))), None) or fail("영상 파일이 없어요."); t = opt.get("time"); clicks = opt.get("clicks") or ([opt["click"]] if opt.get("click") else None)
    import check_gpu  # noqa: F401
    im = picture(J, video)
    if im is not None:
        say("사진을 읽고 있어요"); return land(J, im, 0.) if opt.get("land") else photo(J, Sam(o.sam), im, opt, 0., clip)
    say("영상을 훑어보고 있어요"); video, off = readable(video, J, t)
    if opt.get("land"):
        im, q = sharpest(video, None if t is None else max(0., t - off))
        land(J, im, q + off)
        try:
            lo, hi, _, _ = segment(video, q, 2.)
            ts, frames = read(video, max(lo, q - 1.9), min(hi, q + 1.9))
            ref = cv2.imread(str(J / 'ref.png'))
            frames = [cv2.resize(letterbox([f])[0][0], ref.shape[1::-1]) for f in frames]
            i = int(np.argmin(abs(ts - q)))
            frames[i] = ref
            views(J, frames, [np.zeros(ref.shape[:2], bool)] * len(frames), i)
        except Exception as e:
            print("고정 시점으로 만듭니다:", e)
        return
    sam = Sam(o.sam)
    try: return film(J, opt, video, off, sam, t, clicks)
    except Bad as e: why = str(e)
    except Exception as e:
        if "out of memory" in str(e).lower(): raise
        traceback.print_exc(); why = f"{type(e).__name__}"
    # The still may be a different frame from the rejected video reference.
    (J / "views.npz").unlink(missing_ok=True)
    print("영상으로는 안 되어 한 장면으로 만듭니다:", why, flush=True); sam.free(); im, q = sharpest(video, None if t is None else max(0., t - off)); opt = dict(opt) if clicks else {k: v for k, v in opt.items() if k != "clicks"}; short = "길이가 짧아" if re.search("짧", why) else "움직임을 따라가지 못해"; photo(J, sam, im, opt, q + off, clip, why if "지어냈어요" in why else None if not clicks and "찾지 못했어요" in why else f"{short} 한 장면으로 만들었어요.")


def film(J, opt, video, off, sam, t, clicks):
    """영상: 주인공을 따라가며 오려 낸다"""
    auto = t is None; found = None; tries = scout(video, sam) if auto else [max(0., t - off)]
    for q in tries:                                               # 자동일 때는 첫 장면이 안 되면 다음 장면도 해 본다
        try: found = follow(video, sam, q, clicks, auto, opt.get("lines")); break
        except Bad as e: why = str(e); print("장면", round(q, 1), "초:", why, flush=True); sam.free()
    if not found: raise Bad(why)
    frames, T, M, s, e, at, shot_end = found; h, w = frames[0].shape[:2]; A = np.array([m.sum() for m in M], float); rf = float(np.clip((len(T) - 1) / (T[-1] - T[0]), 4, FPS))
    sharp = [cv2.Laplacian(cv2.cvtColor(frames[i], cv2.COLOR_BGR2GRAY), cv2.CV_32F)[M[i]].std() for i in range(s, e)]
    lim = max(1, min(e - s - MIN_FRAMES, (e - s) // 3)); s += int(np.argmax([A[s + i] ** .5 * sharp[i] ** .5 for i in range(lim)]))   # 가장 잘 나온 첫 프레임
    say("카메라 움직임을 계산하고 있어요"); H = homographies(frames, M); I = np.linalg.inv(H[s]); H = [I @ x for x in H]      # 고른 프레임 기준으로
    bg, ok = background(frames, M, H, s); M = [m if x.any() else x for m, x in zip(drop_static(frames, M, H, bg, ok), M)]; bg, ok = background(frames, embrace(M), H, s)
    views(J, frames, M, s, H)
    frames, M, H = frames[s:e], M[s:e], H[s:e]; A = np.array([m.sum() for m in M], float); n = len(frames)
    c = np.array([[np.where(m)[1].mean(), np.where(m)[0].mean()] for m in M]); size = smooth(np.sqrt(A)); cs = np.stack([smooth(c[:, 0]), smooth(c[:, 1])], 1)
    ext = max(max(np.abs(np.where(m)[1] - q[0]).max(), np.abs(np.where(m)[0] - q[1]).max()) / z for m, q, z in zip(M, cs, size)) * 1.06
    (J / "crops").mkdir(exist_ok=True); [p.unlink() for p in (J / "crops").glob("*.png")]; big, k = full(video, T[s:e]); C = int(np.clip(2 * ext * np.median(size) * k, CROP, FINE)) // 8 * 8
    for i, (f, m, q, z) in enumerate(zip(frames, M, cs, size)):   # 주인공을 가운데 두고 같은 크기로: 제자리 동작만 남긴다
        r = ext * z; at_ = lambda g, o: np.float32([[C / (2 * r * g), 0, C / 2 - (q[0] + o[0]) * C / (2 * r)], [0, C / (2 * r * g), C / 2 - (q[1] + o[1]) * C / (2 * r)]]); how = lambda g: cv2.INTER_AREA if r * g > C / 2 else cv2.INTER_LINEAR
        a = cv2.warpAffine(cv2.GaussianBlur(cv2.erode(m.astype(np.uint8), np.ones((3, 3), np.uint8)) * 255, (0, 0), .8), at_(1, (0, 0)), (C, C), flags=how(1)); c = cv2.warpAffine(big[i], at_(k, at), (C, C), flags=how(k)) if big else cv2.warpAffine(f, at_(1, (0, 0)), (C, C), flags=how(1))      # 색은 원본 크기의 영상에서
        cv2.imwrite(str(J / "crops" / f"{i:04d}.png"), np.dstack([c, a]))
    if frozen(J / "crops"): raise Bad("영상에 움직임이 없어 움직임을 지어냈어요.")
    if n < MIN_FRAMES:                                            # 짧은 영상은 앞뒤로 되풀이
        seq = (list(range(n)) + list(range(n - 2, 0, -1))) * 4
        for i in range(n, MIN_FRAMES): cv2.imwrite(str(J / "crops" / f"{i:04d}.png"), cv2.imread(str(J / "crops" / f"{seq[i]:04d}.png"), -1))
    q = [(hh @ [x, y, 1]) for hh, (x, y) in zip(H, cs)]; q = np.array([[v[0] / v[2], v[1] / v[2]] for v in q]); sc = np.array([z * np.hypot(hh[0, 0], hh[1, 0]) for z, hh in zip(size, H)])

    low = np.array([(hh @ [x, np.where(m.sum(1) > .02 * np.ptp(np.where(m)[1]))[0].max(), 1])[1] for hh, m, (x, _) in zip(H, M, cs)]); tall = float(np.median([np.ptp(np.where(m)[0]) for m in M])); A = np.c_[np.ones(n), np.linspace(-1, 1, n), sc / sc[0] - 1][:, :3 if np.ptp(sc / sc[0]) > .05 else 2]
    wobble = float(1.48 * np.median(np.abs(low - A @ np.linalg.lstsq(A, low, rcond=None)[0])) / tall)      # 발 높이가 얼마나 흔들리는지(키의 몇 배). 땅에 선 주인공은 거의 0, 헤엄치거나 날면 크다
    say("주인공 뒤의 배경을 되살리고 있어요"); body = sam.every(cv2.cvtColor(frames[0], cv2.COLOR_BGR2RGB), M[0])
    hole = cv2.dilate(body.astype(np.uint8), np.ones((13, 13), np.uint8)).astype(bool); plate = frames[0].copy(); fill = hole & ok
    r = max(9, w // 24) | 1; near = cv2.dilate(M[0].astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))).astype(bool)      # 덜 오려진 털이나 꼬리, 그림자 같은 잔상도 지운다
    odd = cv2.morphologyEx((near & ok & (cv2.GaussianBlur(cv2.absdiff(plate, bg), (5, 5), 0).max(2) > 16)).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)); fill |= cv2.dilate(odd, np.ones((7, 7), np.uint8)).astype(bool) & ok
    plate[fill] = bg[fill]; hole &= ~fill
    hole = cv2.dilate(cv2.morphologyEx(hole.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)), np.ones((5, 5), np.uint8)) if hole.any() else hole.astype(np.uint8)
    if hole.any():                                                # 끝까지 가려져 있던 곳: 매끈한 하늘이나 물은 부드럽게 잇고, 풀이나 바위 같은 무늬는 둘레의 조각으로 메운다
        hole |= specks(plate, hole > 0).astype(np.uint8); plate = mend(plate, hole > 0)
    cv2.imwrite(str(J / "ref.png"), frames[0]); cv2.imwrite(str(J / "plate.png"), plate); cv2.imwrite(str(J / "hole.png"), hole * 255); cv2.imwrite(str(J / "mask.png"), M[0].astype(np.uint8) * 255)
    prev = frames[0].copy(); con, _ = cv2.findContours(M[0].astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE); cv2.drawContours(prev, con, -1, (90, 230, 255), max(2, w // 320)); cv2.imwrite(str(J / "picked.jpg"), prev)
    back = n >= MIN_FRAMES and backwards(J / "crops"); step = -1 if back else 1
    (J / "track.json").write_text(json.dumps(dict(kind="film", width=w, height=h, fps=rf, frames=n, crop=C, ref_center=cs[0].tolist(), ref_half=float(ext * size[0]), center=q.round(2).tolist()[::step], size=(sc / sc[0]).round(4).tolist()[::step], reverse=bool(back),
                                                  standing=wobble < .015, wobble=round(wobble, 4), moving_camera=bool(np.abs(H[-1] - np.eye(3)).max() > 2), hole=float(hole.mean()), source=source_window(T, s, e, shot_end, off, rf))))
    say(f"주인공을 오려 냈어요 ({n}프레임)")


if __name__ == "__main__": main()
