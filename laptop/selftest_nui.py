"""NUI 자가 점검: 모델을 하나씩 실제로 불러오고, 최근 사진으로 '빈 곳 채우기'를 한 장면만 돌려 본다. 기존 작업은 건드리지 않는다."""
import os, shutil, sys, tempfile, time, traceback, warnings
from pathlib import Path
warnings.filterwarnings("ignore"); os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error"); os.environ.setdefault("DIFFUSERS_VERBOSITY", "error")
R = Path(sys.argv[1]); sys.path.insert(0, str(R)); bad = []
import torch
from backend import completion, pipeline
from backend.config import device
def check(name, fn):
    t = time.time()
    if torch.cuda.is_available(): torch.cuda.reset_peak_memory_stats()
    try: note = fn() or ""
    except Exception as e: bad.append(name); print(f"  [실패] {name}: {type(e).__name__}: {e}", flush=True); traceback.print_exc(); note = None
    if note is not None: print(f"  [정상] {name} {note}  ({time.time() - t:.0f}초" + (f", 최대 VRAM {torch.cuda.max_memory_allocated() >> 20} MiB" if torch.cuda.is_available() else "") + ")", flush=True)
    pipeline.release()
print(f"  장치: {device()}" + (f" ({torch.cuda.get_device_name(0)})" if torch.cuda.is_available() else ""))
from PIL import Image
pic = Image.effect_noise((512, 384), 60).convert("RGB"); tmp = Path(tempfile.mkdtemp(prefix="nui-test-")); pic.save(tmp / "p.png")
def gate():
    from backend.source_guidance import SourceContentGate
    SourceContentGate(tmp / "p.png")
def depth():
    from evaluation.evaluate_style import independent_depth
    independent_depth(pic)
check("사진 내용 이해 (eval-clip)", lambda: completion.scene_context(tmp / "p.png") and "")
check("내용 비교 (eval-dino)", gate); check("깊이 추정 (eval-depth)", depth)
runs = sorted((R / "runs").glob("*/scene.ply"), key=lambda p: p.stat().st_mtime, reverse=True)
photos = sorted((R / "runs").glob("*/input.png"), key=lambda p: p.stat().st_mtime, reverse=True)
job = tmp / "job"; job.mkdir()
if runs:
    for f in ("scene.ply", "camera.json", "image.png"): shutil.copy(runs[0].parent / f, job / f)
elif photos:
    Image.open(photos[0]).convert("RGB").resize((1024, 680)).save(job / "image.png")
    check("사진을 3D로 (SHARP)", lambda: pipeline.reconstruct(job / "image.png", job))
if (job / "scene.ply").exists():
    def fill():
        v = completion.complete_scene(job, max_views=1, steps=int(os.environ.get("STEPS", "28")))["views"][0]
        return f"- 새로 채운 점 {v['added']:,}개" + (f" ({v['skipped']})" if v.get("skipped") else "")
    check("빈 곳 채우기 한 장면 (SD1.5)", fill)
else: print("  최근 사진이 없어 '빈 곳 채우기' 시험은 건너뜁니다")
shutil.rmtree(tmp, ignore_errors=True)
sys.exit(1 if bad else 0)
