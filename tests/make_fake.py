"""그래픽카드와 모델 없이 서버와 화면을 시험할 대역 폴더를 만든다 (numpy 필요, 약 70 MB)
   python3 tests/make_fake.py <새 폴더>
두 모델의 python 자리에 tests/fake_ai.sh를 놓고, 그것이 내놓을 결과를 이 프로젝트의 예시와 간단히 지어낸 배경으로 채운다. 그다음:
   VALLEY_AI=<폴더> VALLEY_WORLDS=<폴더>/worlds python3 studio/server.py 8080        서버를 켜 두고 다른 창에서
   python3 tests/test_server.py studio/sample.mp4 <폴더>
   python3 tests/test_check.py <폴더>                                                스스로 서버를 켜고 끄는 시험 둘
   python3 tests/test_crash.py studio/sample.mp4 <폴더>"""
import json, shutil, sys
from pathlib import Path

import numpy as np

if len(sys.argv) != 2: sys.exit(__doc__)
R, A = Path(__file__).resolve().parent.parent, Path(sys.argv[1]).resolve()
if A.exists() and any(A.iterdir()): sys.exit(f"{A} 폴더가 비어 있지 않습니다. 새 폴더를 적어 주세요")
O = A / "assets"; O.mkdir(parents=True); (A / "worlds").mkdir()
for d in ("NUI-Spatial-Studio", "ActionMeshV2"): p = A / d / ".venv/bin/python"; p.parent.mkdir(parents=True); shutil.copyfile(R / "tests/fake_ai.sh", p); p.chmod(0o755)
for f in ("ActionMeshV2/inference/video_to_4d.py", "models/sam2.1-hiera-small/model.safetensors"): (A / f).parent.mkdir(parents=True, exist_ok=True); (A / f).touch()

E = R / "web/examples/llama"
for a, b in ((E / "hero.json", "hero.json"), (E / "around.json", "around.json"), (E / "pano.jpg", "pano.jpg"), (E / "poster.jpg", "picked.jpg"), (R / "exports/actors/sheep.glb", "animated.glb")): shutil.copyfile(a, O / b)

# 배경: 모래밭과 하늘. 진짜 scene.ply와 같은 모양 (두 겹 x 768 x 768개의 점, 카메라 좌표)
w, h, f, n = 640, 424, 532.31, 768; c = (np.arange(n) + .5) / n - .5; x, y = np.meshgrid(c * w / f, c * h / f); z = np.where(y > .04, 1.6 / np.maximum(y, .04), 40.); land = (y > .04)[..., None]
a = np.zeros((2, n, n, 14), "<f4"); a[..., :3] = np.stack([x * z, y * z, z], -1); a[..., 3:6] = (np.where(land, (.76, .68, .5), (.55, .75, .95)) - .5) / .28209479; a[0, ..., 6], a[1, ..., 6] = 4, -4; a[..., 7:10] = np.log(z * w / f / n)[..., None]; a[..., 10] = 1
names = "x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3".split(); head = f"ply\nformat binary_little_endian 1.0\nelement vertex {2 * n * n}\n" + "".join(f"property float {k}\n" for k in names) + "end_header\n"
(O / "scene.ply").write_bytes(head.encode() + a.tobytes()); (O / "camera.json").write_text(json.dumps(dict(width=w, height=h, focal_px=f, fov_y=43.43, median_depth=float(np.median(z)), gaussians=2 * n * n, coordinate_system="OpenCV", color_space="sRGB")))

# 주인공이 지나간 길 (화면의 픽셀)과 크기
t = np.linspace(0, 1, 27); path = [[round(250 + 250 * k, 2), round(234 - 40 * np.sin(np.pi * k) + 25 * k, 2)] for k in t]
(O / "track.json").write_text(json.dumps(dict(width=960, height=536, fps=12, frames=27, crop=640, ref_center=path[0], ref_half=200., center=path, size=[round(1 - .06 * float(np.sin(6 * k)) ** 2, 4) for k in t], moving_camera=False, hole=.01, source=dict(start=.25, seconds=2.25, shots=1))))
print("대역 폴더:", A)
