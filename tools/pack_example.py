"""완성된 세계 하나를 웹에서 빨리 열리는 예시로 줄인다 (설치 없이 바로 들어가 보는 세계).
   python tools/pack_example.py <세계 폴더> <이름> <제목> [출처 표기]      -> web/examples/<이름>/
공간(Gaussian 118만 개, 66MB)은 거의 겹친 두 겹을 하나로, 매끈한 곳은 2x2~8x8칸을 하나로 합쳐 SPZ로 적는다. 화면 밖의 사방 풍경(around/)은 그대로 담는다."""
import base64, json, shutil, subprocess, sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(ROOT / "studio"))
from webscene import pack_scene  # noqa: E402


def main():
    J, name, title, credit = Path(sys.argv[1]), sys.argv[2], sys.argv[3], (sys.argv[4:] or [""])[0]; out = ROOT / "web/examples" / name; out.mkdir(parents=True, exist_ok=True); info = json.loads((J / "world.json").read_text())
    b, depth, close, total, front, rear = pack_scene(J, info.get("grow", 1))
    info.update(id=name, credit=credit or info.get("credit", ""), title=title, depth=depth, near=close)
    import cv2
    m = cv2.distanceTransform((cv2.imread(str(J / "mask.png"), 0) > 127).astype(np.uint8), cv2.DIST_L2, 5); y, x = np.unravel_index(m.argmax(), m.shape); info["at"] = [round(x / m.shape[1], 3), round(y / m.shape[0], 3)]      # 주인공을 누를 자리
    # gzip 머리말 10바이트는 빼고 담는다 (web/js/examples.js가 다시 붙인다)
    pack = lambda b: json.dumps({"spz": base64.b64encode(b[10:]).decode()}); (out / "scene.json").write_text(pack(b)); shutil.copy(J / "anim/hero.json", out / "hero.json"); (out / "info.json").write_text(json.dumps(info, ensure_ascii=False)); [(out / f).unlink(missing_ok=True) for f in ("ring.json", "around.json", "pano.jpg", "dome.jpg")]
    if (J / "around/around.json").exists():
        d = json.loads((J / "around/around.json").read_text()); (out / "around.json").write_text(json.dumps({k: d[k] for k in ("version", "w", "h", "lo", "hi", "depth", "half", "top")})); shutil.copy(J / "around/pano.jpg", out / "pano.jpg")
        if d.get("ring"): (out / "ring.json").write_text(pack((J / "around/ring.spz").read_bytes()))
    film = next(p for p in J.glob("video.*")); run = lambda *a: subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, a)], check=True)
    if info.get("still"): (out / "film.mp4").unlink(missing_ok=True)
    elif film.suffix == ".mp4" and film.stat().st_size < 6e5: shutil.copy(film, out / "film.mp4")
    else: run("-i", film, "-an", "-c:v", "libx264", "-crf", 19, "-preset", "slow", "-vf", "scale='min(960,iw)':-2", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out / "film.mp4")
    run("-i", J / "ref.png", "-vf", "scale=640:-2", "-q:v", 4, out / "poster.jpg"); run("-i", J / "plate_full.png", "-vf", "scale='min(1280,iw)':-2", "-q:v", 4, out / "dome.jpg"); size = lambda f: (out / f).stat().st_size / 1e6 if (out / f).exists() else 0
    print(f"{name}: 점 {total:,} -> {front + rear:,} (앞 {front} + 뒤 {rear:,}), 공간 {size('scene.json'):.1f} MB, 사방 {size('ring.json') + size('around.json') + size('pano.jpg'):.1f} MB, 주인공 {size('hero.json'):.1f} MB")


if __name__ == "__main__": main()
