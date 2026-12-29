#!/usr/bin/env python3
"""움직이는 GLB를 월드에 등록한다:  add_actor.py animated.glb 이름 [--at X Y] [--height 1.2] [--yaw 도]
--at은 Blender 좌표(m, +Y = 탑 쪽). 기본값은 마을 광장. 다시 등록하면 같은 이름을 덮어쓴다."""
import argparse, json, math, pathlib, shutil
ap = argparse.ArgumentParser(); ap.add_argument("glb"); ap.add_argument("name"); ap.add_argument("--at", nargs=2, type=float, default=[0.0, -31.0])
ap.add_argument("--height", type=float, default=1.2); ap.add_argument("--yaw", type=float, default=0)
o = ap.parse_args()
if open(o.glb, "rb").read(4) != b"glTF": raise SystemExit(f"{o.glb}: GLB 파일이 아닙니다")
d = pathlib.Path(__file__).resolve().parent.parent / "web" / "assets" / "actors"; lst = d / "actors.json"
f = o.name + ".glb"; shutil.copyfile(o.glb, d / f)
a = [x for x in (json.loads(lst.read_text()) if lst.exists() else []) if x["file"] != f]
a.append(dict(file=f, position=[*o.at, 0], height=o.height, yaw=math.radians(o.yaw)))
lst.write_text(json.dumps(a, indent=1)); print(f"월드에 넣었습니다: {f} (높이 {o.height} m). 앱을 켜고 새로고침하세요.")
