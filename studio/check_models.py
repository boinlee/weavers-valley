"""ActionMeshV2 쪽 모델 검사 (ActionMeshV2 venv에서 실행): 내려받은 큰 파일의 이름이 곧 지문(sha256)이라, 내용과 대조해 깨진 것만 지우고 다시 받는다.
   python check_models.py <모델폴더>      # 모델폴더/sam2.1-hiera-small 에 주인공 찾기 모델도 받는다"""
import hashlib, os, re, sys, time, urllib.request
from pathlib import Path

from huggingface_hub import constants, snapshot_download

SAM = [("config.json", 5698, "97ff9f65b76d107acda4247885f0a5555d0048850ae3c5f97183df289aaecde9"), ("model.safetensors", 184305280, "0a4067b11ce1e23d5229203f11c718a823060d15a4b23fa2372a7d4b77cbbc60"),
       ("preprocessor_config.json", 683, "6ebf229ee259368ce4a8d4f2fe893a72b053023710853e257253939e601f583d"), ("processor_config.json", 95, "f8a68e865cfad115c1c2763f3d93eca7b1c622da06da2a9273eb437fb2389b6d"),
       ("video_preprocessor_config.json", 705, "9fccfe5f464ec38c2f236d0e6a68e95511c80c22132fc2fa4b9f7b65f24fad95")]
SPLAT = [("clip_vision/dino_v3_vit_h.safetensors", 1681247696, "a29ef35101a16966972a0d50732a6f3a608ff7cfffb2afa9bbe9007cb842cc53"), ("diffusion_models/triposplat_fp16.safetensors", 741106994, "c870b97ac1d6bc9177608a5ec625e19ef9f3c5019aa68f64b0fb7803abcd6d20"),
         ("vae/flux2-vae.safetensors", 336213556, "d64f3a68e1cc4f9f4e29b6e0da38a0204fe9a49f2d4053f0ec1fa1ca02f9c4b5"), ("vae/triposplat_vae_decoder_fp16.safetensors", 576148442, "ed0d0c3d43b599e326845d0ec70f3cf77be9a55e2d97627ac3b34d2830763cc8")]      # TripoSplat (VAST AI, MIT). 마지막 파일이 있으면 모두 받은 것이다
REPOS = [("facebook/ActionMeshV2", ["*.json", "motion_diffusion_model/*", "mesh/decoupler/*", "mesh/coupler/*"]), ("VAST-AI/TripoSG", None), ("facebook/dinov2-large", ["*.json", "*.safetensors"])]


seen = dict(n=0, all=1, at=time.time(), word="확인 중")


def tick(n):
    """4초마다 얼마나 했는지 알린다"""
    seen["n"] += n
    if time.time() - seen["at"] > 4: seen["at"] = time.time(); print(f"    {seen['word']} {min(1, seen['n'] / seen['all']):4.0%}  ({seen['n'] >> 20} / {seen['all'] >> 20} MB)", flush=True)


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        while b := f.read(8 << 20): h.update(b); tick(len(b))
    return h.hexdigest()


def fetch(url, p, size, want, word):
    """파일 하나를 받아 지문을 확인한다. 끊기면 이어서 받는다"""
    seen.update(n=0, all=size, word=f"{word} 확인 중"); part = p.with_name(p.name + ".part"); p.parent.mkdir(parents=True, exist_ok=True); why = ""
    if p.is_file() and p.stat().st_size == size and sha(p) == want: return True
    for n in range(8):
        have = part.stat().st_size if part.exists() else 0
        if have >= size: part.unlink(); have = 0
        try:
            q = urllib.request.Request(url, headers={"User-Agent": "valley-studio", **({"Range": f"bytes={have}-"} if have else {})})
            with urllib.request.urlopen(q, timeout=60) as r:
                go = have and r.status == 206; seen.update(n=have if go else 0, all=size, word=f"{word} 받는 중")
                with open(part, "ab" if go else "wb") as f:
                    while b := r.read(1 << 20): f.write(b); tick(len(b))
                    f.flush(); os.fsync(f.fileno())
            seen.update(n=0, all=size, word=f"{word} 확인 중")
            if part.stat().st_size == size and sha(part) == want: os.replace(part, p); return True
            why = "받은 내용이 다릅니다" if part.stat().st_size >= size else "중간에 끊겼습니다"
        except OSError as e: why = str(e)
        print(f"  {p.name}: {why}. 다시 시도합니다", flush=True); time.sleep(min(60, 5 * (n + 1)))
    return False


models = Path(sys.argv[1])
for name, size, want in SAM:
    if not fetch(f"https://huggingface.co/facebook/sam2.1-hiera-small/resolve/ee5bba1d82bb8749febdf90f45e84b687142ba03/{name}", models / "sam2.1-hiera-small" / name, size, want, "주인공 찾기 모델"): sys.exit(f"주인공 찾기 모델({name})을 받지 못했습니다")
print("주인공 찾기 모델: 정상", flush=True)
bad = 0; blobs = [p for repo, _ in REPOS for p in (Path(constants.HF_HUB_CACHE) / ("models--" + repo.replace("/", "--")) / "blobs").glob("*") if re.fullmatch(r"[0-9a-f]{64}", p.name)]; seen.update(n=0, all=max(1, sum(p.stat().st_size for p in blobs)), word="확인 중")
print(f"받아 둔 모델 파일 {len(blobs)}개를 확인합니다 ({seen['all'] / 1e9:.1f}GB)", flush=True)
for repo, _ in REPOS:
    b = Path(constants.HF_HUB_CACHE) / ("models--" + repo.replace("/", "--")) / "blobs"
    for p in b.glob("*") if b.is_dir() else []:
        if (re.fullmatch(r"[0-9a-f]{64}", p.name) and sha(p) != p.name) or p.stat().st_size == 0: print("  깨진 파일을 지웁니다:", repo, f"{p.stat().st_size / 1e6:.0f} MB", flush=True); p.unlink(); bad += 1
print(f"ActionMeshV2 모델 검사: 깨진 파일 {bad}개", flush=True)
for repo, files in REPOS:
    for n in range(5):
        try: snapshot_download(repo, allow_patterns=files); break
        except Exception as e:
            print(f"  {repo}: {str(e).splitlines()[0][:120]}", flush=True)
            if n == 4:
                try: snapshot_download(repo, allow_patterns=files, local_files_only=True)
                except Exception: sys.exit(f"{repo} 모델을 받지 못했습니다")
            time.sleep(8 * (n + 1))
print("ActionMeshV2 모델: 정상", flush=True)
if all(fetch(f"https://huggingface.co/VAST-AI/TripoSplat/resolve/56a96e603204ec410c4da60c13ea4fa09a2169a9/{name}", models / "triposplat" / name, size, want, f"앞뒤 모습 모델 {i}/{len(SPLAT)}") for i, (name, size, want) in enumerate(SPLAT, 1)): print("앞뒤 모습 모델: 정상", flush=True)
else: print("앞뒤 모습 모델을 다 받지 못했습니다. 예전 방식으로도 세계를 만들 수 있고, 이 설치 파일을 다시 실행하면 이어서 받습니다.", flush=True)
