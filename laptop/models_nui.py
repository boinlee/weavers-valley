"""NUI가 쓰는 모델 파일을 하나씩 지문(sha256)으로 대조하고, 없거나 깨진 것만 다시 받는다.
   python models_nui.py <NUI폴더> [sharp | paint | rest]     sharp: Frame to World에 꼭 필요한 것만, paint: 화면 밖 풍경을 그리는 모델(NUI의 Stable Diffusion 부품과, NUI 옆 models/paint에 받는 것), rest: NUI를 따로 켤 때만 쓰는 나머지
huggingface_hub를 쓰지 않는다: 그 프로그램은 받은 기록이 깨지면 멈추고, 서버에 연결이 안 되면 깨진 파일도 그대로 통과시킨다."""
import hashlib, os, shutil, sys, time, urllib.error, urllib.request
from pathlib import Path
R = Path(sys.argv[1]); C = R / "checkpoints"; HF = os.environ.get("NUI_HF_BASE", "https://huggingface.co")
SHARP = os.environ.get("NUI_SHARP_URL", "https://ml-site.cdn-apple.com/models/sharp/sharp_2572gikvuh.pt")
REPO = {
    "paint": ("stable-diffusion-v1-5/stable-diffusion-inpainting", "8a4288a76071f7280aedbdb3253bdb9e9d5d84bb"),
    "sd15": ("stable-diffusion-v1-5/stable-diffusion-v1-5", "451f4fe16113bff5a5d2269ed5ad43b0592e9a14"),
    "eval-clip": ("openai/clip-vit-base-patch32", "3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268"),
    "eval-dino": ("facebook/dinov2-small", "ed25f3a31f01632728cabb09d1542f84ab7b0056"),
    "eval-depth": ("Intel/dpt-hybrid-midas", "11eaf7a1cf4bd70740697dbc216f98980c0aeb03"),
}
FILES = [  # (폴더, 파일, 크기, sha256, 다른 곳에서 받으면 그 주소)
    ("paint", "unet/config.json", 748, "669f6581087fac5b16c44e42c58b359a35eadf2af5691d7945480bd7ceac8e6d"),
    ("paint", "unet/diffusion_pytorch_model.fp16.safetensors", 1719154104, "24b788b4a777748377cc20364eea4ae113c8c42f4468c16bc8c02fdae5492af9"),
    ("paint", "lcm.safetensors", 134621556, "8f90d840e075ff588a58e22c6586e2ae9a6f7922996ee6649a7f01072333afe4", HF + "/latent-consistency/lcm-lora-sdv1-5/resolve/cf2fced511dbe7e26c8d1d397e728fbab875db4b/pytorch_lora_weights.safetensors"),
    ("paint", "realesr-general-x4v3.pth", 4885111, "8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292", os.environ.get("NUI_ESR_URL", "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth")),
    ("", "sharp_2572gikvuh.pt", 2809738232, "94211a75198c47f61fca7d739ba08a215418d8d398d48fddf023baccc24f073d"),
    ("sd15", "feature_extractor/preprocessor_config.json", 342, "2a1da83b5e1032aaeef397552ddb408dca0d8cd1dc58f61bf6abf38d6f33a0a2"),
    ("sd15", "model_index.json", 541, "e2f6f22e274374010aec30c79eb2d6e53fff4a36ac0225523a92cb2d41a83347"),
    ("sd15", "safety_checker/config.json", 4723, "5dd77a06cbd9b155060bd58deb81ffd1aafc1c6d7970acac674c1128bd4edfe2"),
    ("sd15", "safety_checker/model.safetensors", 1215981830, "9d6a233ff6fd5ccb9f76fd99618d73369c52dd3d8222376384d0e601911089e8"),
    ("sd15", "scheduler/scheduler_config.json", 308, "699cce92eb7c122e2eb7dfdea78e6187fda76a5ed4a8e42319b85610e620e091"),
    ("sd15", "text_encoder/config.json", 617, "845df614cb9327ae7bbea027316246fae917827407da6df13572e41b5f93b4cc"),
    ("sd15", "text_encoder/model.safetensors", 492265874, "d008943c017f0092921106440254dbbe00b6a285f7883ec8ba160c3faad88334"),
    ("sd15", "tokenizer/merges.txt", 524619, "9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a"),
    ("sd15", "tokenizer/special_tokens_map.json", 472, "c4864a9376a8401918425bed71fc14fc0e81f9b59ec45c1cf96cccb2df508eac"),
    ("sd15", "tokenizer/tokenizer_config.json", 806, "00439066fcba73de57644cf41e4e3b9f2dbb09d7f3fc2005898ba52399045882"),
    ("sd15", "tokenizer/vocab.json", 1059962, "e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349"),
    ("sd15", "unet/config.json", 743, "78f474de6bab3d893868f37be97b636ae65c0df3073ed3256ca458ff599b5f96"),
    ("sd15", "unet/diffusion_pytorch_model.safetensors", 3438167540, "19da7aaa4b880e59d56843f1fcb4dd9b599c28a1d9d9af7c1143057c8ffae9f1"),
    ("sd15", "vae/config.json", 547, "786a7d21647ddea6a04b9675c03d3cb45e90a2f3c6da5fbda2c54ade040036de"),
    ("sd15", "vae/diffusion_pytorch_model.safetensors", 334643276, "a2b5134f4dbc140d9c11f11cba3233099e00af40f262f136c691fb7d38d2194c"),
    ("eval-clip", "config.json", 4186, "b575ef3c36f2a057fa19e221650105052d61cc9c1a972ec15019c6261ec98770"),
    ("eval-clip", "merges.txt", 524657, "f526393189112391ce6f9795d4695f704121ce452c3aad1f5335cc41337eba85"),
    ("eval-clip", "preprocessor_config.json", 316, "910e70b3956ac9879ebc90b22fb3bc8a75b6a0677814500101a4c072bd7857bd"),
    ("eval-clip", "pytorch_model.bin", 605247071, "a63082132ba4f97a80bea76823f544493bffa8082296d62d71581a4feff1576f"),
    ("eval-clip", "special_tokens_map.json", 389, "f8c0d6c39aee3f8431078ef6646567b0aba7f2246e9c54b8b99d55c22b707cbf"),
    ("eval-clip", "tokenizer.json", 2224041, "b556ac8c99757ffb677208af34bc8c6721572114111a6e0aaf5fa69ff0b8d842"),
    ("eval-clip", "tokenizer_config.json", 592, "34b7336e4bee12e0a9730eaf5189f582ef3c3eea5027f65730e5717256755aad"),
    ("eval-clip", "vocab.json", 862328, "5047b556ce86ccaf6aa22b3ffccfc52d391ea4accdab9c2f2407da5b742d4363"),
    ("eval-dino", "config.json", 547, "1809f83e3bdb1609a501a610ad4a742f4fd8ae44d72ca4aa0df52d1f2ac8628d"),
    ("eval-dino", "model.safetensors", 88249960, "ae1e99fcefd534ed978cdeb8326f08030c96e28b7a81ffcbc98a857c84d14be1"),
    ("eval-dino", "preprocessor_config.json", 436, "14e780d86fa1861f8751f868d7f45425b5feb55c38ca26f152ca5097ab30f828"),
    ("eval-depth", "config.json", 9876, "d469783f4a0bbfdbdafb9af7b193480ce9d87c5687984056ccc3738e5367ca66"),
    ("eval-depth", "preprocessor_config.json", 382, "4da22e615634b6316e2564136943b8550ebaa77d4e300004e8a7e99c92b68c6a"),
    ("eval-depth", "pytorch_model.bin", 489648389, "b6c4d44f9d96ca3fa76dd3bbb153989a60b4ad5526559f3c598562a368d687ec"),
]


def good(p, size, sha, tick=lambda n: None):
    if not p.is_file() or p.stat().st_size != size: return False
    try:
        h = hashlib.sha256()
        with open(p, "rb") as f:
            while b := f.read(8 << 20): h.update(b); tick(len(b))
        return h.hexdigest() == sha
    except OSError as e: print(f"  읽기 오류 {p.name}: {e}"); return False


def fetch(url, p, size, sha):
    part = p.with_name(p.name + ".part"); p.parent.mkdir(parents=True, exist_ok=True); why = ""
    for n in range(8):
        have = part.stat().st_size if part.exists() else 0
        if have >= size: part.unlink(); have = 0
        try:
            q = urllib.request.Request(url, headers={"User-Agent": "nui-model-fetch", **({"Range": f"bytes={have}-"} if have else {})})
            with urllib.request.urlopen(q, timeout=60) as r, open(part, "ab" if have and r.status == 206 else "wb") as f:
                have = f.tell(); shown = time.time()
                while b := r.read(1 << 20):
                    f.write(b); have += len(b)
                    if time.time() - shown > 5: shown = time.time(); print(f"    {have / size:4.0%}  ({have >> 20} / {size >> 20} MB)", flush=True)
                f.flush(); os.fsync(f.fileno())
            if good(part, size, sha): os.replace(part, p); return
            why = "받은 내용이 정답과 다릅니다" if part.stat().st_size >= size else "중간에 끊겼습니다"
            if part.stat().st_size >= size: part.unlink()
        except urllib.error.HTTPError as e:
            why = f"서버 응답 {e.code}"
            if e.code == 416: part.unlink(missing_ok=True)
            elif e.code not in (408, 429, 500, 502, 503, 504): break
        except OSError as e: why = f"연결 문제: {e}"
        w = min(60, 5 * 2 ** n) * float(os.environ.get("NUI_WAIT", "1")); print(f"    {why}. {w:.0f}초 뒤 이어서 받습니다 ({n + 1}/8)", flush=True); time.sleep(w)
    sys.exit(f"{p.name}을 받지 못했습니다: {why}")


part = sys.argv[2] if len(sys.argv) > 2 else ""; kind = lambda x: "sharp" if not x[0] else "paint" if x[0] in ("paint", "eval-clip") or x[0] == "sd15" and not x[1].startswith("unet/") else "rest"; FILES = [x for x in FILES if not part or kind(x) == part or part == "rest" and kind(x) != "sharp" and x[0] != "paint"]; home = lambda d: R.parent / "models" / "paint" if d == "paint" else C / d
C.mkdir(exist_ok=True)
other = [p for p in C.rglob("*") if not p.is_symlink() and p.stat().st_uid != os.getuid()]
if other: sys.exit(f"다른 계정 소유의 파일이 있습니다 (예: {other[0]}). 아래를 실행한 뒤 다시 시도하세요:\n  sudo chown -R $USER {C}")
home("paint").mkdir(parents=True, exist_ok=True)
for d in C.glob("*/.cache"): shutil.rmtree(d)   # 받은 기록, 잠금, 받다 만 조각만 있는 폴더
print(f"모델 파일 검사 중 (약 {sum(x[2] for x in FILES) / 1e9:.0f}GB, 1분 안팎)", flush=True)
seen = [0, time.time()]; total = sum(x[2] for x in FILES)


def tick(n):
    seen[0] += n
    if time.time() - seen[1] > 4: seen[1] = time.time(); print(f"    확인 중 {seen[0] / total:4.0%}  ({seen[0] >> 20} / {total >> 20} MB)", flush=True)


todo = [x for x in FILES if not good(home(x[0]) / x[1], x[2], x[3], tick)]
print(f"정상 {len(FILES) - len(todo)}개, 없거나 깨짐 {len(todo)}개", flush=True)
need = sum(x[2] for x in todo); free = shutil.disk_usage(C).free
if need + (2 << 30) > free: sys.exit(f"저장 공간이 부족합니다: {need / 1e9 + 2:.0f}GB 필요, {free / 1e9:.0f}GB 남음. 휴지통과 Downloads를 비워 주세요")
for i, (d, f, size, sha, *url) in enumerate(todo, 1):
    p = home(d) / f; state = "깨짐" if p.exists() else "없음"
    print(f"  [{i}/{len(todo)}] {d + '/' if d else ''}{f} ({state}, {size / 1e6:.1f} MB)", flush=True)
    fetch(url[0] if url else f"{HF}/{REPO[d][0]}/resolve/{REPO[d][1]}/{f}" if d else SHARP, p, size, sha)
print(f"모델 {len(FILES)}개 모두 정상입니다")
