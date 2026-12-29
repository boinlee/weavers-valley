#!/usr/bin/env python3
"""내 NUI clone에만 적용하는 수정 (되돌리기: git checkout backend scripts/setup_runtime.py)
 1. 앱이 실행 중에 쓰지만 setup_runtime.py 목록에서 빠진 모델 두 개(eval-dino, eval-depth)를 받게 한다.
 2. 공간 보완(SD inpaint)을 CUDA에서 float16으로 올려 VRAM을 줄인다.
 3. 채우기 한 장면이 안전 필터에 걸리면 작업 전체를 실패시키지 않고 그 장면만 건너뛴다.
 4. 빈 곳 채우기가 실패해도 이미 완성된 3D 공간은 보여 준다. 이유는 작업 폴더의 completion-error.txt에 남긴다."""
import pathlib, sys
root = pathlib.Path(sys.argv[1])
EDITS = [
    ("scripts/setup_runtime.py", "'checkpoints/eval-clip'}", "'checkpoints/eval-clip', 'checkpoints/eval-dino', 'checkpoints/eval-depth'}"),
    ("backend/completion.py", "torch_dtype=torch.float32).to(device())", "torch_dtype=torch.float16 if device() == 'cuda' else torch.float32).to(device())"),
    ("backend/completion.py",
     """            if result.nsfw_content_detected and any(result.nsfw_content_detected):raise ValueError('Generated view rejected by image safety check')
            generated=np.asarray(result.images[0]).copy()
        finally:
            del pipe;release()
""",
     """            rejected=bool(result.nsfw_content_detected and any(result.nsfw_content_detected))
            generated=np.asarray(result.images[0]).copy()
        finally:
            del pipe;release()
        if rejected:
            entry['skipped']='Generated view rejected by image safety check';entry['missing_after']=entry['missing_before'];failed.add(parent or name)
            (out/'report.json').write_text(json.dumps(report,indent=2));continue
"""),
    ("backend/pipeline.py",
     "    complete_scene(directory,seed=settings.get('seed',42),progress=progress)\n",
     """    try:
        complete_scene(directory,seed=settings.get('seed',42),progress=progress)
    except Exception as error:
        if type(error).__name__ == 'Cancelled':
            raise
        import traceback
        (directory/'completion-error.txt').write_text(traceback.format_exc())
        print(f'[빈 곳 채우기를 건너뜀] {type(error).__name__}: {error}', file=sys.stderr, flush=True)
    release()
"""),
]
plan = {}
for f, old, new in EDITS:
    s = plan.get(f) or (root / f).read_text(encoding="utf-8")
    if new in s: print("이미 적용됨:", f)
    elif s.count(old) == 1: s = s.replace(old, new); print("적용:", f)
    else: sys.exit(f"{f}가 예상과 다릅니다 (저장소가 바뀐 듯). 아무것도 바꾸지 않았습니다.")
    plan[f] = s
for f, s in plan.items(): (root / f).write_text(s, encoding="utf-8")
