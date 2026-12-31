"""2단계: 배경 사진 -> 걸어 다닐 수 있는 3D 공간, 주인공까지의 거리 (NUI venv에서 실행)
   python step2_scene.py <작업폴더> <NUI폴더>
출력: plate_full.png scene/scene.ply scene/camera.json place.json"""
import argparse, json, os, shutil, sys, traceback, warnings
from pathlib import Path

import check_gpu  # noqa: F401
import numpy as np
from PIL import Image

warnings.filterwarnings("ignore")
ap = argparse.ArgumentParser(); ap.add_argument("job", type=Path); ap.add_argument("nui", type=Path)
o = ap.parse_args(); J = o.job.resolve(); sys.path.insert(0, str(o.nui.resolve()))
from backend import completion, pipeline  # noqa: E402


def say(s): print("::" + s, flush=True)


def sharp(src, out):
    out.mkdir(exist_ok=True); im = Image.open(src).convert("RGB"); r = min(1, 1536 / max(im.size)); im = im.resize(tuple(max(8, round(v * r / 8) * 8) for v in im.size), Image.LANCZOS); im.save(out / "image.png"); pipeline.reconstruct(out / "image.png", out)


def depth(d):
    from plyfile import PlyData
    v = PlyData.read(d / "scene.ply")["vertex"].data; return completion.render(v, completion.view_camera(json.loads((d / "camera.json").read_text()), side=512))[1]


Image.open(J / "plate.png").save(J / "plate_full.png")
say("배경을 3D 공간으로 펼치고 있어요"); sharp(J / "plate_full.png", J / "scene")
try:
    import clean; clean.main(J / "scene/scene.ply")
except Exception: traceback.print_exc()          # 다듬기는 덤이라, 실패해도 세계는 그대로 만든다
import multiview
if (J / "views.npz").exists(): say("다른 시점과 맞는 배경의 깊이를 보정하고 있어요")
multiview.run(J)
T = json.loads((J / "track.json").read_text()) if (J / "track.json").exists() else {}
if T.get("kind") == "land": (J / "place.json").write_text(json.dumps(dict(depth=json.loads((J / "scene/camera.json").read_text())["median_depth"] * .6))); say("공간이 준비됐어요"); sys.exit()      # 주인공이 없는 배경
say("주인공까지의 거리를 재고 있어요"); place = {}
def feet(b, m): ys, xs = np.where(m); low = xs[ys >= ys.max() - max(2, .05 * np.ptp(ys))]; u = b[ys.max() + 2:ys.max() + 9, low.min():low.max() + 1]; u = u[u > 0]; return float(np.median(u)) if u.size > 5 else 0.      # 발 바로 아래에 보이는 땅까지의 거리


try:
    b = depth(J / "scene"); m = np.array(Image.open(J / "mask.png").convert("L").resize(b.shape[::-1])) > 127; below = feet(b, m)
    if os.environ.get("VALLEY_NEAR") == "ground" and below and json.loads((J / "track.json").read_text()).get("standing"): (J / "place.json").write_text(json.dumps(dict(depth=below * 1.01, ratio=1., below=below))); say("공간이 준비됐어요"); sys.exit()      # GPU 없이 만들 때: 땅에 선 주인공은 발밑의 땅으로 거리를 정하고 두 번째 계산을 건너뛴다
    sharp(J / "ref.png", J / "refscene"); a = depth(J / "refscene"); shutil.move(J / "refscene/scene.ply", J / "ref.ply")      # step3_relief.py가 마지막 수단으로 쓴다
    from scipy.ndimage import binary_dilation, binary_erosion
    core = binary_erosion(m, iterations=3) & (a > 0); core = core if core.sum() > 30 else m & (a > 0); bg = ~binary_dilation(m, iterations=8) & (a > 0) & (b > 0)
    ratio = float(np.median(b[bg] / a[bg])) if bg.sum() > 200 else 1.; z = float(np.percentile(a[core], 40)) * ratio; back = b[m & (b > 0)]
    if back.size > 30: z = min(z, float(np.percentile(back, 25)) * .97)          # 배경보다 앞에 둔다
    place = dict(depth=z, ratio=ratio, below=below)
except Exception as e: traceback.print_exc(); place = dict(depth=json.loads((J / "scene/camera.json").read_text())["median_depth"] * .6, guessed=str(e))
(J / "place.json").write_text(json.dumps(place))
shutil.rmtree(J / "refscene", ignore_errors=True)
say("공간이 준비됐어요")
