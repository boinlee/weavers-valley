"""기둥 펴기(studio/clean.py의 straight)의 시험: 땅, 먼 산, 줄이 걸린 기둥 셋(똑바른 것, 비스듬한 것, 가운데가 풀에 가려 끊긴 것)을 만들고 거리를 흔든 뒤 곧아지는지, 나머지는 그대로인지 본다.
그다음 (stand) 언덕에 그림처럼 붙어 버린 말뚝은 두 층 모두 밑동 위에 똑바로 서고, 마루의 널빤지 줄처럼 바닥에 그어진 것은 움직이지 않는지,
(rods) 화면 밖으로 길게 뻗은 가지가 경계에서 토막 나지 않고 같은 거리로 이어지는지 본다
   python tests/test_clean.py        (cv2, numpy, scipy)"""
import sys, tempfile
from pathlib import Path

sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "studio"))
import numpy as np  # noqa: E402
import clean  # noqa: E402
W = clean.W; f = 700.; y, x = np.mgrid[:W, :W]; X, Y = (x - W / 2 + .5) / f, (y - W / 2 + .5) / f; z = np.where(Y > .02, np.minimum(1.6 / np.maximum(Y, .02), 60), 60.); true = z.copy(); who = np.zeros((W, W), int); r = np.random.default_rng(3)
def pole(k, x0, x1, z0, z1, top, low, wide):      # 공간에서 곧은 기둥: 화면에서도 곧고 1/거리가 곧은 식
    for i in range(top, low): t = (i - top) / (low - top); c = x0 + (x1 - x0) * t; m = np.abs(x[i] - c) < wide / 2; true[i, m] = 1 / ((1 - t) / z0 + t / z1); who[i, m] = k
pole(1, 180, 180, 5, 5, 200, 600, 14); pole(2, 420, 360, 6, 4.4, 180, 640, 16); pole(3, 600, 603, 7, 7, 250, 540, 12)
for i in (300, 390, 470): m = who[i:i + 4] == 0; m &= (x[i:i + 4] > 120) & (x[i:i + 4] < 660); true[i:i + 4][m] = 5.6      # 기둥 사이에 걸린 줄
hide = (who == 3) & (y > 380) & (y < 420); true[hide] = 5.; who[hide] = 0; wob = .05 * np.sin(y / 23.) + .02 * np.sin(y / 9. + 1); bent = true * np.exp(np.where(who > 0, wob, 0)) * np.exp(r.normal(0, .002, (W, W)))
a = np.zeros((2, W, W, 14), np.float32); a[..., :3] = np.stack([X, Y, np.ones_like(X)], -1) * bent[..., None]; a[..., 6] = 3; a[..., 7:10] = np.log(bent / f)[..., None]; a[..., 10] = 1; old = a.copy(); n = clean.straight(a); z1 = a[0, ..., 2]
def bend(z, k):      # 곧은 식에서 벗어난 정도
    rows = [i for i in range(W) if (who[i] == k).any()]; v = np.array([np.median(1 / z[i][who[i] == k]) for i in rows]); p = np.polyfit(rows, v, 1); e = np.abs(v / np.polyval(p, rows) - 1); return float(np.quantile(e, .9)), float(e.max())
for k in (1, 2, 3): b, c = bend(old[0, ..., 2], k), bend(z1, k); print("기둥", k, "휘어진 정도 (90%, 가장 큰 곳)", np.round(b, 3), "->", np.round(c, 3)); assert b[0] > .03 and c[0] < .02 and c[1] < .06      # 땅에 닿는 밑동은 땅과 거리가 같아 덜 고쳐진다
rest = (who == 0) & (np.abs(z1 / old[0, ..., 2] - 1) > .02); print("기둥이 아닌데 움직인 점", f"{rest.mean():.2%}", "옮긴 점", n); assert rest.mean() < .004; assert np.allclose(a[..., 0] / a[..., 2], X, atol=1e-4) and np.allclose(a[..., 1] / a[..., 2], Y, atol=1e-4) and np.allclose(a[..., 7] - np.log(a[..., 2]), old[..., 7] - np.log(old[..., 2]), atol=1e-4)      # 정면에서 본 모습은 그대로
# 위쪽이 앞으로 기운 것으로 잘못 재진 말뚝은 밑동의 거리로 세운다. 바닥에 솟은 줄은 그대로
g = np.where(Y > .02, np.minimum(1.6 / np.maximum(Y, .02), 60), 60.); lean = g.copy(); post = (np.abs(x - 300) < 6) & (Y > -.05) & (Y < .16); lean[post] = 1 / (1 / 8.2 + (y[post] - y[post].min()) / np.ptp(y[post]) * (1 / 9.9 - 1 / 8.2)); ridge = (np.abs(x - 480) < 5) & (Y > .2) & (Y < .5); lean[ridge] *= .88
def table(z, c=None):
    a = np.zeros((2, W, W, 14), np.float32); a[..., :3] = np.stack([X, Y, np.ones_like(X)], -1) * z[..., None]; a[..., 6] = 3; a[..., 7:10] = np.log(z / f)[..., None]; a[..., 10] = 1
    if c is not None: a[..., 3:6] = (c - .5) / .28209479
    return a
b = table(lean); clean.straight(b); up = b[..., 2][:, post]; print("기운 말뚝의 거리", round(float(lean[post].min()), 2), "~", round(float(lean[post].max()), 2), "->", np.round(np.quantile(up, [.05, .95]), 2), "바닥에 솟은 줄이 움직인 정도", round(float(np.abs(b[0, ..., 2][ridge] / lean[ridge] - 1).max()), 3)); assert np.ptp(np.quantile(up, [.05, .95])) < .25 and abs(np.median(up) - 9.9) < .4 and np.abs(b[0, ..., 2][ridge] / lean[ridge] - 1).max() < .06
# 눈 언덕에 붙은 말뚝 세 개와 연한 것 하나, 마루의 줄 셋
hill = np.where(Y > .1, 1.6 / np.maximum(Y, .1), 16 * (1 + 5 * np.clip(.1 - Y, 0, .3))); snow = np.full((W, W, 3), .8) * (1 - .1 * np.clip(Y, 0, 1)[..., None]); poles = np.zeros((W, W), bool)
for q, d in ((150, .5), (260, .5), (520, .5), (640, .1)): m = (np.abs(x - q - .02 * y) < 3) & (Y > -.04) & (Y < .11); snow[m] -= np.array([.3, .6, 1.]) * d; poles |= m
floor = np.zeros((W, W), bool)
for q in (-.35, 0., .3): m = (np.abs(X / np.maximum(Y, 1e-3) - q) < .012) & (Y > .12); snow[m] = .15; floor |= m
b = table(hill, snow); n = clean.stand(b); up = b[..., 2][:, poles]; print("붙은 말뚝의 거리", round(float(hill[poles].min()), 1), "~", round(float(hill[poles].max()), 1), "->", np.round(np.quantile(up, [.05, .95]), 1), "옮긴 점", n, "바닥 줄이 움직인 정도", round(float(np.abs(b[0, ..., 2][floor] / hill[floor] - 1).max()), 3)); rest = np.abs(b[0, ..., 2] / hill - 1) > .01
assert np.ptp(np.quantile(up, [.05, .95])) < 1.5 and np.abs(b[0, ..., 2][floor] / hill[floor] - 1).max() < .01 and (rest & ~poles).mean() < .006
# 말뚝과 같은 칸에 있지만 40칸 아래로 밀려나 땅 뒤에 숨어 있던 배경 색의 점: 말뚝을 세울 때 두고 가야 앞에 얼룩으로 뜨지 않는다. 밀려났어도 말뚝 색인 점은 함께 간다
b = table(hill, snow); i, j = np.nonzero(poles & (x < 560) & (Y < .03)); half = np.arange(len(i)) % 2 == 0; down = np.minimum(i + 40, W - 1); b[1, i, j, :3] = np.stack([X[down, j], Y[down, j], np.ones(len(i))], 1) * hill[i, j][:, None]; b[1, i[half], j[half], 3:6] = (snow[0, 0] - .5) / .28209479; clean.stand(b); k = np.abs(b[1, i, j, 2] / hill[i, j] - 1); print("숨어 있던 배경의 점이 움직인 정도", round(float(k[half].max()), 3), "말뚝 색인 점", round(float(np.median(k[~half])), 3)); assert k[half].max() < .01 and np.median(k[~half]) > .05
b = table(hill, snow); b[1, i, j, :3] = np.stack([X[i, j + 30], Y[i, j], np.ones(len(i))], 1) * hill[i, j][:, None]; clean.stand(b); k = np.abs(b[1, i, j, 2] / hill[i, j] - 1); print("말뚝 색이라도 말뚝 밖에 놓이는 점이 움직인 정도", round(float(k.max()), 3)); assert k.max() < .01
# 얽힌 산호 가지: 실제 배경(직접 만든 물고기 영상)에서 떠 온 거리. 여러 가지를 한 기둥으로 묶어 펴면 조각난다. 원래 이어져 있던 이웃이 어긋난 곳이 거의 없어야 한다
c = np.load(Path(__file__).resolve().parent / "coral.npz"); i, j = c["at"]; P = c["z"].astype(np.float32); near = float(np.quantile(P, .02)); b = table(np.full((W, W), float(np.quantile(P, .9)))); h, w = P.shape[1:]; b[:, i:i + h, j:j + w, :3] *= (P / b[:, i:i + h, j:j + w, 2])[..., None]; old_ = np.log(b[0, ..., 2]); clean.straight(b); k = np.log(b[0, ..., 2]) - old_
torn = [float(((np.abs(np.diff(k, axis=d)) > .03) & (np.abs(np.diff(old_, axis=d)) < .015)).sum()) for d in (0, 1)]; print("산호에서 조각난 곳", int(sum(torn)), "칸, 가장 많이 움직인 정도", f"{np.abs(k).max():.1%}"); assert sum(torn) < 60, torn
# 옆으로 길게 휘어 뻗은 가지: 먼저 놓인 방향(왼쪽 끝 200칸)에서는 앞에 나와 있었는데, 이 방향에서는 뒤의 하늘과 언덕에 그린 무늬로 재졌다 -> 같은 거리로 끝까지 이어진다. 언덕에 그려진 길은 그대로
mid = 300 + 46 * np.sin(x / 210. + .4); limb = np.abs(y - mid) < 10; far = np.where(y > 480, 6., 30.); sky = np.full((W, W, 3), .75); sky[y > 480] = (.35, .6, .3); sky[limb] = (.3, .25, .27); road = np.abs(y - 600 - .05 * x) < 8; sky[road] = .8; real = np.where(limb, 1 / (1 - .0002 * x), far); wrong = far * np.exp(np.where(limb, -.6 + .25 * np.sin(x / 40.), 0)); seen = np.where(x < 200, np.log(real), np.nan)
b = table(wrong, sky); n = clean.rods(b, seen); e = np.abs(np.log(b[..., 2][:, limb] / real[limb])); rest = np.abs(b[0, ..., 2] / wrong - 1) > .02; print("가지의 거리 오차 (90%)", round(float(np.quantile(np.abs(np.log(wrong[limb] / real[limb])), .9)), 2), "->", round(float(np.quantile(e, .9)), 3), "가지가 아닌데 움직인 점", f"{(rest & ~limb).mean():.2%}", "길이 움직인 정도", round(float(np.abs(b[0, ..., 2][road] / wrong[road] - 1).max()), 3)); assert np.quantile(e, .9) < .12 and (rest & ~limb).mean() < .01 and np.abs(b[0, ..., 2][road] / wrong[road] - 1).max() < .02
b = table(wrong, sky); clean.rods(b); print("먼저 본 방향이 없으면 가지는", f"{(np.abs(b[0, ..., 2] / wrong - 1) > .5).mean():.2%} 만 크게 움직인다"); assert (np.abs(b[0, ..., 2] / wrong - 1) > .5).mean() < .005
# 가로대에 끊긴 비스듬한 그네 다리: 위 토막은 거리가 한결같이, 아래 토막은 비스듬히 재져서 꺾여 있다 -> 한 줄로 잇고 곧게. 테두리를 맞출 때(still) 다리와 가로대는 배경을 따라 밀리지 않는다
at_ = 700 - 60 * (y - 150) / 370; leg = (np.abs(x - at_) < 7) & (y >= 150) & (y <= 520); bar = (np.abs(y - 315) < 15) & (x > 380) & (x < 762); fence = np.where(y > 420, 2.8 / np.maximum(Y, .05), 7.); fence = np.minimum(fence, 7.); real = 1 / (1 / 5.2 + (y - 150) / 370 * (1 / 3.3 - 1 / 5.2)); kink = np.where(leg, np.where(y < 300, real[300], real), fence); kink[bar] = 4.2; wall = np.full((W, W, 3), .72); wall[leg] = (.3, .42, .7); wall[bar] = (.5, .55, .6)
b = table(kink, wall); clean.rods(b); leg &= ~bar; bent = lambda z: float(np.quantile(np.abs(np.polyval(np.polyfit(y[leg], 1 / z[leg], 1), y[leg]) * z[leg] - 1), .98)); print("끊긴 다리가 꺾인 정도", round(bent(kink), 3), "->", round(bent(b[0, ..., 2]), 3), "토막", len([1 for t, _ in clean.lines(b) if leg[t[:, 0], t[:, 1]].mean() > .8]), "이은 뒤", len([1 for t, _ in clean.chain(clean.lines(b), b) if leg[t[:, 0], t[:, 1]].mean() > .8]), "가로대가 움직인 정도", round(float(np.abs(b[0, ..., 2][bar & (np.abs(x - at_) > 14)] / 4.2 - 1).max()), 3)); assert bent(kink) > .04 and bent(b[0, ..., 2]) < .015 and np.abs(b[0, ..., 2][bar & (np.abs(x - at_) > 14)] / 4.2 - 1).max() < .02
push = (.3 * np.sin(y / 60.)).astype(np.float32); K = clean.still(b, push); print("테두리를 맞출 때 다리와 가로대가 밀린 정도", float(np.abs(K[0][leg | bar]).max()), "배경은", round(float(np.median(np.abs(K[0][~leg & ~bar] - push[~leg & ~bar]))), 3)); assert np.quantile(np.abs(K[0][leg | bar]), .98) == 0 and np.quantile(np.abs(K[0][~leg & ~bar] - push[~leg & ~bar]), .9) < 1e-6
# 이상한 입력에도 멈추지 않는다
clean.stand(old.copy()); clean.stand(np.nan_to_num(old * 0))
p = Path(tempfile.mkdtemp()) / "s.ply"; bad = old.copy(); bad[0, :50] = np.nan; p.write_bytes(b"ply\nend_header\n" + bad.astype("<f4").tobytes()); clean.main(p); assert p.stat().st_size == 15 + bad.nbytes; print("clean: all checks passed")
