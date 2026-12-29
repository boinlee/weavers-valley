"""3단계 (뒷부분): 오려 낸 그림 -> 앞뒤 옆이 모두 있는 색 점들(Gaussian) 주인공 (ActionMeshV2 venv에서 실행)
   python step3_splat.py <작업폴더> <TripoSplat 코드 폴더> <모델 폴더>
TripoSplat(VAST AI, MIT)은 그림 한 장에서 안 보이는 뒤쪽까지 모양과 색을 함께 만든다. 그림을 보는 방향 그대로 나와서 step3_character.py의 모델과 겹친다.
모델을 하나씩만 그래픽카드에 올려 8GB에서도 돈다.
출력: splat.npz  xyz(Y가 위, 보는 쪽이 +Z) rot(wxyz) scale rgb alpha"""
import gc, os, sys, time
from pathlib import Path

import check_gpu  # noqa: F401
import numpy as np
import torch
from PIL import Image

J, SRC, W = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]); sys.path.insert(0, str(SRC)); import triposplat as T  # noqa: E402
STEPS, COUNT, SIZE = int(os.environ.get("SPLAT_STEPS", "20")), int(os.environ.get("SPLAT_COUNT", "131072")), int(os.environ.get("SPLAT_SIZE", "1024"))
dev = "cuda" if torch.cuda.is_available() else "cpu"; half, brain = (torch.float16, torch.bfloat16) if dev == "cuda" else (torch.float32, torch.float32); T0 = time.time()


def say(s): print("::" + s, flush=True)
def free(): gc.collect(); dev == "cuda" and torch.cuda.empty_cache()
def lap(s): print(f"{s} {time.time() - T0:.0f}초", flush=True)


def exact(m, cond, steps, gen):
    """그래픽카드가 없을 때(시험용): 결과는 T.sample_latent와 같다. 그림 없이 보는 절반은 똑같은 빈 칸 4101개를 다루는데,
    똑같은 칸은 하나만 두고 그 무게를 ln(4101)만큼 올려도 attention의 값이 같다"""
    import math, model as Q
    plain, bias = Q.scaled_dot_product_attention, [None]; n = cond["feature1"].shape[1]; none = {k: torch.zeros_like(v[:, :1]) for k, v in cond.items()}

    def attend(qkv=None, q=None, k=None, v=None, kv=None):
        if bias[0] is None or q is None or k.shape[1] != bias[0].shape[-1]: return plain(qkv, q, k, v, kv)
        return torch.nn.functional.scaled_dot_product_attention(*[t.permute(0, 2, 1, 3) for t in (q, k, v)], attn_mask=bias[0]).permute(0, 2, 1, 3)
    Q.scaled_dot_product_attention = attend; one = torch.zeros(1, 1, 1, m.q_token_length + 2); one[..., m.q_token_length] = math.log(n); x = {"latent": torch.randn(1, m.q_token_length, m.in_channels, generator=gen), "camera": torch.randn(1, 1, m.cam_channels, generator=gen)}; t = np.linspace(1, 0, steps + 1); t = 3 * t / (1 + 2 * t)
    for i in range(steps):
        T_ = torch.tensor([1000 * t[i]], dtype=torch.float32); bias[0] = None; v = m(x, T_, cond); bias[0] = one; u = m(x, T_, none); x = {k: x[k] - (t[i] - t[i + 1]) * (3 * v[k] - 2 * u[k]) for k in x}; print(f"{round(100 * (i + 1) / steps)}%|", flush=True)
    Q.scaled_dot_product_attention = plain; return x


def main():
    out = J / "splat.npz"
    say("주인공의 앞뒤 모습을 모두 만들고 있어요"); T._CANVAS_SIZE = SIZE; rgba = Image.open(sorted((J / "crops").glob("*.png"))[0]).convert("RGBA"); im = T.preprocess_image(rgba, None); gen = torch.Generator(device=dev).manual_seed(int(os.environ.get("SPLAT_SEED", "42")))
    with torch.inference_mode():
        a, b = T.load_dinov3(str(W / "clip_vision/dino_v3_vit_h.safetensors"), dev, brain), T.load_vae_encoder(str(W / "vae/flux2-vae.safetensors"), dev, brain); cond = T.encode_image(im, a, b, gen); del a, b; free(); lap("그림 읽기")
        m = T.load_flow_model(str(W / "diffusion_models/triposplat_fp16.safetensors"), dev, half); x = exact(m, cond, STEPS, gen) if dev == "cpu" else T.sample_latent(m, cond, steps=STEPS, guidance_scale=3., shift=3., generator=gen, callback=lambda i, n: print(f"{round(100 * i / n)}%|", flush=True)); del m; free(); lap("모양")
        torch.save({k: v.float().cpu() for k, v in x.items()}, J / "splat.pt")
        d = T.load_decoder(str(W / "vae/triposplat_vae_decoder_fp16.safetensors"), dev, torch.float32); g = d.decode(x["latent"].float(), num_gaussians=COUNT); del d; free(); lap("점")
    # TripoSplat은 +X에서 본 모습(Z가 위)으로 만든다 -> 보는 쪽이 +Z, 위가 +Y
    M = np.array([[0, 1, 0], [0, 0, 1], [1, 0, 0]], np.float32); xyz, rot = g._transformed_xyz_rot(M); c = g._features_dc.detach().float().cpu().numpy().reshape(-1, 3) * .28209479177387814 + .5
    np.savez_compressed(out, xyz=xyz.astype(np.float32), rot=rot.astype(np.float32), scale=g.get_scaling.detach().float().cpu().numpy(), rgb=c.astype(np.float32), alpha=g.get_opacity.detach().float().cpu().numpy().reshape(-1), camera=x["camera"].float().cpu().numpy() if "camera" in x else np.zeros(0)); lap(f"점 {len(xyz):,}개"); say("주인공의 앞뒤 모습이 준비됐어요")


main()
