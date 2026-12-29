"""4단계: 주인공에 영상의 움직임 입히기 (ActionMeshV2의 inference/video_to_4d.py를 그대로 실행)
   python step4_move.py <ActionMeshV2폴더> [--half] <video_to_4d.py 옵션들>
움직임 모델은 6.5GB라 8GB 그래픽카드에 겨우 들어간다. --half 이거나 빈 VRAM이 모자라면 가중치를 절반 크기(bfloat16)로 올리고,
계산할 때만 원래 정밀도로 바꾼다. 결과 차이는 거의 없고 조금 느리다."""
import runpy, sys
from pathlib import Path

import check_gpu  # noqa: F401
import torch
import torch.nn.functional as F

root = Path(sys.argv[1]); args = sys.argv[2:]; half = "--half" in args; args = [a for a in args if a != "--half"]
if not half and torch.cuda.is_available():
    free = torch.cuda.mem_get_info()[0] >> 20; half = free < 7600; print(f"비어 있는 VRAM {free} MiB", flush=True)


if not torch.cuda.is_available(): args += ["--device", "cpu"]


def compact(model):
    def forward(self, x): return F.linear(x, self.weight.to(x.dtype), None if self.bias is None else self.bias.to(x.dtype))
    for m in model.modules():
        if type(m) is torch.nn.Linear and m.weight.numel() > 65536:
            m.weight = torch.nn.Parameter(m.weight.detach().to(torch.bfloat16), requires_grad=False); m.forward = forward.__get__(m)
    return model


if half:
    import actionmeshv2.pipeline as P
    load = P.MotionDiffusionModel.load
    P.MotionDiffusionModel.load = lambda folder, device, *a, **k: compact(load(folder, "cpu", *a, **k))
    print("메모리를 아끼는 방식으로 움직임을 만듭니다", flush=True)
sys.argv = ["video_to_4d.py", *args]; runpy.run_path(str(root / "inference/video_to_4d.py"), run_name="__main__")
