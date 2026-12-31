"""화면 밖 풍경 그리기의 시험 (그림 모델은 대역): 밑그림이 경계에서 끊기지 않는지, 갈라진 그림과 없던 동물이 낀 그림을 버리는지, 하늘에 적힌 가짜 글자를 지우는지, 안전 검사나 고장이 있어도 끝까지 가는지
   python tests/test_paint.py <임시 폴더>        (NUI venv의 python. cv2, numpy)"""
import json, math, os, shutil, sys
from pathlib import Path

os.environ["VALLEY_CPU"] = "1"; ROOT = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(ROOT / "studio")); sys.dont_write_bytecode = True
import cv2, numpy as np  # noqa: E401, E402
import panorama as Q, step2_paint as P  # noqa: E401, E402
J = Path(sys.argv[1]); shutil.rmtree(J, ignore_errors=True); (J / "scene").mkdir(parents=True); w, h = 1280, 720; f = 30 / (36 ** 2 + 24 ** 2) ** .5 * math.hypot(w, h)
y, x = np.mgrid[0:h, 0:w]; pic = np.where((y < h * .52)[..., None], np.stack([210 - y / 9, 170 + y / 12, 120 + y / 5], -1), np.stack([60 + x / 30, 120 + x / 40, 150 + y / 20], -1)).astype(np.uint8)      # 하늘과 땅
for i in range(6): cv2.rectangle(pic, (150 + 190 * i, 300), (180 + 190 * i, 430), (40, 60 + 25 * i, 150), -1)
cv2.imwrite(str(J / "plate_full.png"), pic); cv2.imwrite(str(J / "ref.png"), pic); m = np.zeros((h, w), np.uint8); cv2.circle(m, (640, 360), 90, 255, -1); cv2.imwrite(str(J / "mask.png"), m); (J / "scene/camera.json").write_text(json.dumps(dict(width=w, height=h, focal_px=f, fov_y=math.degrees(2 * math.atan(h / 2 / f)))))

# 밑그림: 아는 곳은 그대로, 경계를 넘을 때의 색 차이는 다른 곳보다 크지 않다
A, _, half = P.start(J); less = lambda a: cv2.resize(a, (2048, 1024), interpolation=cv2.INTER_AREA); v = Q.square(1024, 95); a = A.see(v); t = np.minimum(np.arange(1024), np.arange(1024)[::-1]) / 1024; A.put(v, a, np.ones((1024, 1024), np.float32), (np.minimum(*np.meshgrid(t, t)) > .045).astype(np.float32)); r, k = less(A.rgb), less(A.know); o = Q.extend(r, k, r); on = k > .5
assert (o[on] == r[on]).all(); row = slice(400, 640); c = o[row].astype(np.float32); d = np.abs(np.diff(c, axis=1)).max(-1); edge = on[row][:, 1:] != on[row][:, :-1]; print("경계의 색 차이", round(float(d[edge].mean()), 2), "다른 곳", round(float(d[~edge].mean()), 2)); assert edge.any() and d[edge].mean() < 3 and np.quantile(d[edge], .95) < 14

# 갈라진 그림만 골라내는지
g = P.start(J)[0].see(v); none = np.zeros((1024, 1024), np.float32); half_ = g.copy(); half_[:, 590:] = np.clip(half_[:, 590:].astype(int)[::-1] * .7 + 20, 0, 255).astype(np.uint8); post = g.copy(); cv2.rectangle(post, (560, 0), (600, 600), (90, 90, 100), -1)
c = [round(P.cut(i, none), 2) for i in (g, post, half_)]; print("갈라진 정도: 그냥", c[0], "기둥", c[1], "갈라짐", c[2]); assert c[0] < .5 and c[1] < .8 and c[2] > .8, c; assert P.cut(half_, np.ones((1024, 1024), np.float32)) == 0      # 진짜 영상에 있는 선은 탓하지 않는다

# 처음부터 끝까지: 2번째 방향은 갈라진 그림, 3번째는 동물, 4번째는 안전 검사, 5번째는 장소와 동떨어진 그림, 마지막은 계속 실패
class Painter:
    log = []
    def __init__(s, *a): pass
    def draw(s, rgb, know, text, strength, seed, big):
        i, n = (seed - 7) // 100, (seed - 7) % 100; Painter.log.append((i, n)); o = cv2.resize(rgb, (big, big), interpolation=cv2.INTER_CUBIC)
        if i == 1 and n == 0: o[:, big * 3 // 4:] = 255 - o[:, big * 3 // 4:]
        if i == 2 and n < 2: o[:40, :40] = (1, 2, 3)
        if i == 4 and n == 0: o[4:14, 4:14] = (9, 9, 9)      # 장소와 동떨어진 그림
        return None if i == 3 and n == 0 or i == 5 else o


class Eye:
    sea = 0.
    def __init__(s, *a): pass
    def see(s, ims): return np.array([[.5, .5, .5, -.5 if (im[9, 9] == (9, 9, 9)).all() else .5] for im in ims], np.float32)
    def read(s, words): return np.ones((len(words), 4), np.float32) / 2
    def pick(s, f, words, form="{}"): return list(words), np.zeros(len(words))
    def alive(s, im, know): return float((im[5, 5] == (1, 2, 3)).all())
    def written(s, im, box): return np.array([1. if Eye.sure else .7] * len(box))


# 가짜 글자: 하늘에 적힌 두 줄은 찾아 지우고, 영상에 진짜로 있는 글자(know가 1)나 글자가 아니라고 본 것(울타리)은 그대로 둔다
sky = np.stack(np.broadcast_arrays(np.linspace(250, 200, 1024)[:, None], np.linspace(190, 170, 1024)[:, None], np.linspace(120, 150, 1024)[:, None] * np.ones((1, 1024))), -1).astype(np.uint8); word = sky.copy()
for q, (tx, ty) in (("BIG MOVIE TITLE", (380, 200)), ("a film by nobody", (400, 240))): cv2.putText(word, q, (tx, ty), cv2.FONT_HERSHEY_SIMPLEX, .8, (40, 30, 30), 2, cv2.LINE_AA)
none = np.zeros((1024, 1024), np.float32); Eye.sure = True; a, b = P.wipe(Eye(), word, none), P.wipe(Eye(), word, none + 1); Eye.sure = False; c = P.wipe(Eye(), word, none); print("글자 줄", len(P.letters(word)), "지운 뒤 남은 차이", int(np.abs(a.astype(int) - sky).max()), "빈 하늘에서 찾은 것", len(P.letters(sky))); assert len(P.letters(word)) == 2 and np.abs(a.astype(int) - sky).max() < 12 and (b == word).all() and (c == word).all() and not P.letters(sky)


os.environ["CUDA_VISIBLE_DEVICES"] = ""
os.environ["PAINT_TRIES"] = "1"
(J / "unet").mkdir()
(J / "unet/diffusion_pytorch_model.fp16.safetensors").touch()
P.Painter, P.Eye = Painter, Eye; sys.argv = ["x", str(J), str(J), str(J)]; P.main(); tries = {i: [n for j, n in Painter.log if j == i] for i in range(6)}; print("방향마다 그린 횟수", {i: len(n) for i, n in tries.items()})
R = json.loads((J / "around/paint.json").read_text()); assert R["painted"] and len(tries[0]) == 1 and len(tries[1]) == 2 and len(tries[2]) == 3 and len(tries[3]) == 2 and len(tries[4]) == 2 and R["views"][5].get("skipped"), (R, tries); p = cv2.imread(str(J / "around/pano.png")); assert p.shape == (2048, 4096, 3) and (J / "around/know.png").exists()
c = p[800:1200].astype(np.float32); d = np.abs(np.diff(np.concatenate([c, c[:, :1]], 1), axis=1)).max(-1).mean(0); print("한 바퀴에서 가장 큰 세로 이음매", round(float(d.max()), 1)); assert d.max() < 40, (int(d.argmax()), d.max())

# 주인공 뒤에 가려진 곳: 그린 그림이 구멍 안에만 들어가고, 동물이 낀 그림은 버리고, 끝내 없으면 그대로 둔다
class Hidden(Painter):
    seen = []; bad = 0
    def draw(s, rgb, know, text, strength, seed, big):
        Hidden.seen.append((rgb.shape, big)); o = cv2.resize(rgb, big, interpolation=cv2.INTER_CUBIC); k = cv2.resize(know, big) < .5; o[k] = (30, 160, 60)
        if len(Hidden.seen) <= Hidden.bad: o[:40, :40] = (1, 2, 3)
        return o


P.Painter = Hidden; old = pic.copy(); cv2.circle(old, (640, 360), 100, (240, 240, 240), -1); m = np.zeros((h, w), np.uint8); cv2.circle(m, (640, 360), 100, 255, -1); cv2.imwrite(str(J / "hole.png"), m); sys.argv.append("--behind"); ring = cv2.dilate(m, np.ones((41, 41), np.uint8)) > 0; core = cv2.erode(m, np.ones((31, 31), np.uint8)) > 0
for bad, good in ((2, True), (99, False)): Hidden.seen, Hidden.bad = [], bad; cv2.imwrite(str(J / "plate.png"), old); P.main(); n = cv2.imread(str(J / "plate.png")); assert (n[~ring] == old[~ring]).all(); d = np.abs(n[core].astype(int) - (30, 160, 60)).mean(); print("가려진 곳", "그림" if good else "그대로", "색 차이", round(float(d), 1), "그린 횟수", len(Hidden.seen), "크기", Hidden.seen[0]); assert (d < 25) == good and all(v % 64 == 0 for v in Hidden.seen[0][0][:2]); assert good or (n == old).all()
cv2.imwrite(str(J / "hole.png"), m * 0); Hidden.seen = []; P.main(); assert not Hidden.seen; sys.argv.pop()

# 모델이 아예 없을 때: 뒤집어 이은 그림을 남기고, 못 그렸다고 알린다
def gone(*a): raise RuntimeError("no model")


P.Painter = gone; shutil.rmtree(J / "around")
try: P.main(); raise AssertionError("실패를 알리지 않음")
except SystemExit as e: assert "no model" in str(e)
assert cv2.imread(str(J / "around/pano.png")).mean() > 40 and not json.loads((J / "around/paint.json").read_text())["painted"]; print("paint: all checks passed")
