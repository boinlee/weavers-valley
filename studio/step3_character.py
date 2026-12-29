"""3단계: 오려 낸 첫 프레임 -> 색을 입힌 3D 주인공 (ActionMeshV2 venv에서 실행)
   python step3_character.py <작업폴더> <ActionMeshV2폴더 또는 TripoSG폴더>
TripoSG는 모양만 만든다(색이 없다). 영상 프레임을 그대로 비춰 색을 입힌다.
출력: asset.glb (Y가 위, 첫 프레임 자세), fit.json (사진과 모델이 겹치는 방향과 크기)"""
import json, os, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent; sys.path.insert(0, str(HERE / "shims"))
import check_gpu  # noqa: F401
import cv2
import numpy as np
import torch
import trimesh
from PIL import Image

J, SRC = Path(sys.argv[1]), Path(sys.argv[2]); STEPS = int(os.environ.get("CHARACTER_STEPS", "50")); DEPTH = int(os.environ.get("CHARACTER_DETAIL", "9")); TRIES, GOOD = int(os.environ.get("CHARACTER_TRIES", "3")), .84
dev = "cuda" if torch.cuda.is_available() else "cpu"; dt = torch.float16 if dev == "cuda" else torch.float32


def say(s): print("::" + s, flush=True)
def oom(e): return "out of memory" in str(e).lower()


def shape(rgba):
    """사진 한 장 -> 모양. 모델을 하나씩만 GPU에 올려 8GB에서도 돌게 한다."""
    import gc
    from huggingface_hub import snapshot_download
    from actionmeshv2.representations.mesh.representation import _reuse_decoder_kv_cache, clean_mesh
    from actionmeshv2.video import on_white, preprocess_frames
    from triposg.inference_utils import flash_extract_geometry
    from triposg.models.autoencoders import TripoSGVAEModel
    from triposg.pipelines.pipeline_triposg import TripoSGPipeline, retrieve_timesteps
    if (SRC / "transformer").is_dir(): w = str(SRC)
    else:
        try: w = snapshot_download("VAST-AI/TripoSG", local_files_only=True)
        except Exception: w = snapshot_download("VAST-AI/TripoSG")
    # torch_dtype은 가중치만 바꾸고 좌표 표 같은 버퍼는 float32로 남겨 계산이 멈춘다. 그래서 통째로 맞추고, 표면을 뽑는 VAE는 ActionMeshV2처럼 float32로 쓴다
    p = TripoSGPipeline.from_pretrained(w, torch_dtype=dt, vae=TripoSGVAEModel.from_pretrained(w, subfolder="vae", torch_dtype=torch.float32)); p.image_encoder_dinov2.to(dt); p.transformer.to(dt); free = lambda: (gc.collect(), dev == "cuda" and torch.cuda.empty_cache())
    im = on_white(preprocess_frames([rgba], lambda f: f)[0]); done = (J / "shape.pt").exists(); mask = np.asarray(rgba)[..., 3] > 127
    with torch.inference_mode():
        def noise(seed): return torch.randn((1, 2048, p.transformer.config.in_channels), generator=torch.Generator().manual_seed(seed)).to(dev, dt)
        def surface(d, c, r):                                     # 중심 c, 반지름 r인 정육면체 안의 표면
            p.vae.decoder.blocks[-1].attn2.processor = proc; p.vae.set_flash_decoder(); lo = [float(q - r) for q in c]
            with _reuse_decoder_kv_cache(p.vae): v, f = flash_extract_geometry(x.float(), p.vae, bounds=(*lo, *[float(q + r) for q in c]), octree_depth=d)[0]
            return (None, None) if v is None else ((v - lo) * (2 ** d / (63 * 2 ** (d - 6))) + lo, f)
        proc = p.vae.decoder.blocks[-1].attn2.processor
        if done: x = torch.load(J / "shape.pt").to(dev); p.transformer = None; free(); p.vae.to(dev); rough, _ = surface(7, (0, 0, 0), 1.005)      # 모양 계산은 끝나 있으면 다시 하지 않는다
        else:
            p.image_encoder_dinov2.to(dev); c, u = p.encode_image(im, dev, 1); c = torch.cat([u, c]); p.image_encoder_dinov2.to("cpu"); free(); best = None
            for n in range(TRIES):                                 # 빚을 때마다 조금씩 다르게 나온다. 영상 속 윤곽과 덜 맞으면 다시 빚어 가장 잘 맞는 것을 쓴다
                ts, _ = retrieve_timesteps(p.scheduler, STEPS, dev); x = noise(42 + n); p.transformer.to(dev)
                for i, t in enumerate(ts):
                    v = p.transformer(torch.cat([x] * 2), t.expand(2), encoder_hidden_states=c, return_dict=False)[0]; a, b = v.chunk(2); x = p.scheduler.step(a + 7. * (b - a), t, x, return_dict=False)[0].to(dt); print(f"{round(100 * (i + 1) / len(ts))}%|", flush=True)
                p.transformer.to("cpu"); free(); p.vae.to(dev); v, f = surface(7, (0, 0, 0), 1.005); fits = match(trimesh.Trimesh(v.astype(np.float32), f, process=False), mask, near=range(-30, 31, 10))[0][0] if v is not None else 0.; print("빚기", n + 1, "윤곽 일치", round(float(fits), 3), flush=True)      # 먼저 어디에 있는지 보고, 그 둘레만 촘촘하게
                if best is None or fits > best[0]: best = (fits, x.cpu(), v)
                if fits > GOOD or n == TRIES - 1: break
                p.vae.to("cpu"); free(); say("영상과 더 닮게 다시 빚고 있어요")
            rough = best[2]; torch.save(best[1], J / "shape.pt"); x = best[1].to(dev); p.transformer = None; free()
        v = None
        for d in range(DEPTH, 6, -1) if rough is not None else []:
            try:
                a, b = rough.min(0), rough.max(0); v, f = surface(d, (a + b) / 2, min(1.05, (b - a).max() / 2 * 1.06 + .03))
                if v is not None: break
            except RuntimeError as e:                              # 메모리가 모자라면 조금 덜 촘촘하게
                if not oom(e): raise
            print("detail", d, "failed, lowering"); free(); v = None
    if v is None: print("!!이 주인공은 3D로 만들지 못했어요. 더 또렷하게 나온 장면을 골라 주세요.", flush=True); sys.exit(2)
    del p; free(); return clean_mesh(trimesh.Trimesh(v.astype(np.float32), f), face_decimation=60000, floaters_threshold=.02, bound=.95)


def turn(v, yaw, pitch=0.):
    y, p = np.radians(yaw), np.radians(pitch); v = v @ np.array([[np.cos(y), 0, -np.sin(y)], [0, 1, 0], [np.sin(y), 0, np.cos(y)]]); return v @ np.array([[1, 0, 0], [0, np.cos(p), np.sin(p)], [0, -np.sin(p), np.cos(p)]])


def stretch(r):
    """모양 모델은 옆모습을 실제보다 길쭉하게 만들기도 한다. 가로와 세로의 배율(r)을 따로 쓰되, 비율이 1.6배를 넘게 달라지지는 않게"""
    m, a = (r[0] * r[1]) ** .5, float(np.clip((r[0] / r[1]) ** .5, .79, 1.265)); return np.array([m * a, m / a])


def match(mesh, mask, near=None):
    """모델을 돌려 가며 사진 속 윤곽과 가장 잘 겹치는 방향을 찾는다 (앞에서 본 직교 투영)"""
    pts = mesh.sample(60000); N = 128; ys, xs = np.where(mask); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1; s = max(y1 - y0, x1 - x0); T = np.zeros((N, N), bool); k = (N - 8) / s
    t = cv2.resize(mask[y0:y1, x0:x1].astype(np.uint8), (max(1, round((x1 - x0) * k)), max(1, round((y1 - y0) * k))), interpolation=cv2.INTER_AREA) > 0; oy, ox = (N - t.shape[0]) // 2, (N - t.shape[1]) // 2; T[oy:oy + t.shape[0], ox:ox + t.shape[1]] = t

    def iou(yaw, pitch):
        q = turn(pts, yaw, pitch)[:, :2]; lo, hi = q.min(0), q.max(0); q = (q - (lo + hi) / 2) * stretch(np.array(t.shape[::-1]) / (hi - lo)); g = np.zeros((N, N), np.uint8); g[np.clip((N / 2 - q[:, 1]).astype(int), 0, N - 1), np.clip((N / 2 + q[:, 0]).astype(int), 0, N - 1)] = 1
        g = cv2.morphologyEx(g, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0; return (g & T).sum() / (g | T).sum()
    cand = [(iou(y, 0), y, 0.) for y in (near if near is not None else range(0, 360, 10))]
    top = sorted(cand, reverse=True)[:4]; best = max(((iou(y + a, b) - .0015 * abs(b) - .004 * abs((y + a + 180) % 360 - 180), y + a, float(b)) for _, y, _ in top for a in range(-9, 10, 3) for b in (-12, -6, 0, 6, 12)))
    return best, cand


def paint(mesh, rgba, yaw, pitch):
    """영상 프레임을 모델에 비춰 색을 입힌다. 보이는 쪽은 그대로, 뒤쪽은 좌우 대칭이면 같은 무늬, 아니면 윤곽 색을 번지게."""
    A = np.asarray(rgba); H, W = A.shape[:2]; solid = A[..., 3] > 200; solid = cv2.erode(solid.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool); ys, xs = np.where(A[..., 3] > 127)
    q = turn(np.asarray(mesh.vertices), yaw, pitch); lo, hi = q.min(0), q.max(0); px = np.array([xs.min(), xs.max() + 1, ys.min(), ys.max() + 1], float); sx, sy = (px[1] - px[0]) / (hi[0] - lo[0]), (px[3] - px[2]) / (hi[1] - lo[1])
    sx, sy = stretch(np.array([sx, sy]))
    u = (px[0] + px[1]) / 2 + (q[:, 0] - (lo[0] + hi[0]) / 2) * sx; v = (px[2] + px[3]) / 2 - (q[:, 1] - (lo[1] + hi[1]) / 2) * sy
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    idx = distance_transform_edt(~solid, return_distances=False, return_indices=True); front = A[..., :3][idx[0], idx[1]].astype(np.float32)          # 윤곽 밖까지 색을 늘린다
    from scipy.spatial import cKDTree
    c = q - (lo + hi) / 2; r = np.random.default_rng(0).choice(len(c), min(4000, len(c)), replace=False); tree = cKDTree(c); sym = lambda m: float(tree.query(c[r] * m)[0].mean()); sz, sx_ = sym([1, 1, -1]), sym([-1, 1, 1]); side = sz < sx_ * 1.15
    if side: back = front
    else:                                                                              # 정면 얼굴이 뒤통수에 찍히지 않게
        d = distance_transform_edt(solid); rim = solid & (d < max(3, .06 * d.max() * 2)); w = rim.astype(np.float32); num = np.zeros_like(front); den = np.zeros((H, W), np.float32)
        for s in (4, 12, 36, 90): g = gaussian_filter(w, s); num += np.stack([gaussian_filter(front[..., k] * w, s) for k in range(3)], -1) * (1 / s); den += g / s
        back = num / np.maximum(den, 1e-6)[..., None]
    tex = np.concatenate([front, back], 1).clip(0, 255).astype(np.uint8); F = np.asarray(mesh.faces); n = np.cross(q[F[:, 1]] - q[F[:, 0]], q[F[:, 2]] - q[F[:, 0]]); n = n[:, 2] / np.maximum(np.linalg.norm(n, axis=1), 1e-12); isb = n < -.05
    # 앞면 조각과 뒷면 조각이 만나는 점은 둘로 나눈다 (텍스처 좌표가 다르다)
    uv = np.stack([u, H - v], 1); key = F + isb[:, None] * len(q); used, inv = np.unique(key, return_inverse=True); vi = used % len(q); b = used >= len(q); UV = np.stack([(uv[vi, 0] + b * W) / (2 * W), uv[vi, 1] / H], 1); UV[:, 0] = np.where(b, UV[:, 0].clip(.5 + 1 / W, 1 - .5 / W), UV[:, 0].clip(.5 / W, .5 - 1 / W))
    vn = np.asarray(mesh.vertex_normals)[vi]; m = trimesh.Trimesh(np.asarray(mesh.vertices)[vi], inv.reshape(-1, 3), vertex_normals=vn, process=False)
    m.visual = trimesh.visual.TextureVisuals(uv=UV, material=trimesh.visual.material.PBRMaterial(baseColorTexture=Image.fromarray(tex), metallicFactor=0., roughnessFactor=.75, doubleSided=True))
    k = W / 2; mid = turn(np.zeros((1, 3)), yaw, pitch)[0]; cu, cv_ = (px[0] + px[1]) / 2 + (mid[0] - (lo[0] + hi[0]) / 2) * sx, (px[2] + px[3]) / 2 - (mid[1] - (lo[1] + hi[1]) / 2) * sy
    return m, dict(yaw=float(yaw), pitch=float(pitch), cx=float((cu - k) / k), cy=float((cv_ - k) / k), half_height=float((px[3] - px[2]) / 2 / k), model_half_height=float((hi[1] - lo[1]) / 2), side_view=bool(side), symmetry=[sz, sx_])


def main():
    rgba = Image.open(sorted((J / "crops").glob("*.png"))[0]).convert("RGBA"); raw = J / "shape.glb"
    if not raw.exists(): shape(rgba).export(raw)
    mesh = trimesh.load(raw, force="mesh", process=False); mesh.volume < 0 and mesh.invert(); say("주인공에 색을 입히고 있어요"); (score, yaw, pitch), _ = match(mesh, np.asarray(rgba)[..., 3] > 127, near=range(-30, 31, 10))   # TripoSG는 사진과 같은 방향으로 만든다
    R = turn(np.eye(3), yaw, pitch); q = np.asarray(mesh.vertices) @ R; A = np.asarray(rgba)[..., 3] > 127; ys, xs = np.where(A); r = stretch(np.array([np.ptp(xs) + 1, np.ptp(ys) + 1]) / np.ptp(q[:, :2], axis=0)); r = r / (r[0] * r[1]) ** .5
    if abs(r[0] - 1) > .015: mid = (q.min(0) + q.max(0)) / 2; mesh.vertices = ((q - mid) * [r[0], r[1], 1] + mid) @ R.T; print("모양을 영상 비율로", r.round(3), flush=True)      # 움직임 모델도 영상과 같은 비율의 몸을 받는다
    m, fit = paint(mesh, rgba, yaw, pitch); fit["iou"] = float(score); m.export(J / "asset.glb"); (J / "fit.json").write_text(json.dumps(fit)); print("fit", fit, flush=True); say("주인공을 3D로 만들었어요")


main()
