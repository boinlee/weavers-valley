#!/usr/bin/env bash
# Frame to World 스튜디오 설치와 수리, 실행까지 한 번에:   bash setup_studio9.sh
# 여러 번 실행해도 괜찮다. 만든 세계와 넣어 둔 캐릭터는 지우지 않는다. 끝나면 예시 영상들로 자동 시험을 한다 (화면에서 그만둘 수 있다).
set -uo pipefail
AI="${VALLEY_AI:-$HOME/valley-ai}"; T="$AI/tools"; LOG="$AI/setup.log"; mkdir -p "$AI/models" "$T/bin"; ME="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/$(basename -- "${BASH_SOURCE[0]}")"
exec > >(tee "$LOG") 2>&1
TIMES="$AI/setup_times.txt"; : > "$TIMES"; STEP=""; AT=$SECONDS
beat() {      # 12초 넘게 조용하면 살아 있다고 알린다 (조용해서 멈춘 줄 알고 끄는 일이 없게)
  { [ -n "${BEAT:-}" ] && kill "$BEAT"; } 2>/dev/null; BEAT=""; [ "${1:-}" = off ] && return 0
  ( while sleep 3 && kill -0 $$ 2>/dev/null; do [ $(($(date +%s) - $(stat -c %Y "$LOG"))) -ge 12 ] && echo "   ... 잘 되고 있습니다 ($((SECONDS - AT))초째). 끄지 말고 기다려 주세요"; done ) & BEAT=$!; disown "$BEAT" 2>/dev/null
}
trap 'beat off' EXIT
say() { printf '\n\033[1;36m== %s\033[0m\n' "$1"; [ -n "$STEP" ] && printf '%s\t%s\n' "$STEP" "$((SECONDS - AT))" >> "$TIMES"; STEP="${2:-}"; AT=$SECONDS; beat; }      # 두 번째 말은 결과표에 적을 이름
stop() { printf '\n\033[1;31m멈춤: %s\033[0m\n이 화면을 캡처하거나 %s 파일을 보내 주세요.\n' "$*" "$LOG"; sleep 1; exit 1; }
export PATH="$T/bin:$T/node/bin:$PATH" PYTHONWARNINGS=ignore
echo "설치부터 시험까지 스스로 합니다. 글자가 한동안 안 나와도 정상이니 그대로 두세요. (Ctrl+C를 누르면 꺼집니다)"

say "1/6 프로그램 파일 풀기" "파일 풀기"
P=""; for d in "$HOME/Downloads/weavers-greybox" "$HOME/다운로드/weavers-greybox"; do [ -f "$d/web/index.html" ] && { P="$d"; break; }; done; [ -n "$P" ] || P="$AI/weavers-valley"
mkdir -p "$P"; KEEP="$(mktemp)"; [ -f "$P/web/assets/actors/actors.json" ] && cp "$P/web/assets/actors/actors.json" "$KEEP"
sed '1,/^__PAYLOAD__$/d' "$ME" | base64 -d | tar -xz -C "$P" --no-same-owner || stop "파일을 풀지 못했습니다. 다시 내려받아 주세요"
[ -s "$KEEP" ] && cp "$KEEP" "$P/web/assets/actors/actors.json"; rm -f "$KEEP"; echo "$P"
if [ ! -e "$P/CLAUDE.md" ] || head -1 "$P/CLAUDE.md" | grep -Eq "^# (Frame to World|직조공의 계곡): 이어서 일하는 Claude에게"; then cp "$P/studio/HANDOFF.md" "$P/CLAUDE.md"; fi      # 노트북에서 Claude Code를 켜면 읽는 안내. 직접 쓴 파일이 있으면 건드리지 않는다

say "2/6 켜져 있는 것 끄기 (그래픽 메모리 비우기)" "끄기"
U="$(id -u)"; OLD=('uvicorn backend\.main:app' 'studio/server\.py' 'weavers-greybox/serve\.py' 'python.* [^ ]*studio/(step[1-5]_[a-z]+|look)\.py')      # 마지막 것: 예전 버전이 꺼진 뒤에도 남아 있던 계산
for q in "${OLD[@]}"; do pkill -INT -u "$U" -f "$q" && echo "껐습니다: $q"; done; sleep 2; for q in "${OLD[@]}"; do pkill -KILL -u "$U" -f "$q"; done
FREE="$(df -BG --output=avail "$AI" | tail -1 | tr -dc 0-9)"; echo "여유 공간 ${FREE}GB"; N="$AI/NUI-Spatial-Studio"; A="$AI/ActionMeshV2"
NEED=37; [ -x "$N/.venv/bin/python" ] && [ -x "$A/.venv/bin/python" ] && { NEED=5; [ -f "$AI/models/triposplat/vae/triposplat_vae_decoder_fp16.safetensors" ] || NEED=9; [ -f "$AI/models/paint/unet/diffusion_pytorch_model.fp16.safetensors" ] || NEED=$((NEED + 5)); }      # 처음 설치할 때만 크게 필요하다. 앞뒤 모습 모델은 3.4GB, 풍경을 그리는 모델은 2~5GB
[ "$FREE" -ge "$NEED" ] || stop "저장 공간이 부족합니다. ${NEED}GB 이상 비워 주세요"

if [ ! -x "$N/.venv/bin/python" ] || [ ! -x "$A/.venv/bin/python" ]; then say "NUI와 ActionMeshV2를 먼저 설치합니다 (오래 걸립니다)" "처음 설치"; bash "$P/laptop/install_all.sh"; fi
[ -x "$N/.venv/bin/python" ] || stop "NUI-Spatial-Studio가 설치되지 않았습니다"; [ -x "$A/.venv/bin/python" ] || stop "ActionMeshV2가 설치되지 않았습니다"

say "3/6 NUI 고치기와 모델 검사" "NUI 검사"
"$N/.venv/bin/python" -u "$P/laptop/models_nui.py" "$N" sharp || stop "배경을 3D로 만드는 모델을 준비하지 못했습니다 (바로 위 줄이 이유입니다)"
"$N/.venv/bin/python" -u "$P/laptop/models_nui.py" "$N" paint || echo "화면 밖 풍경을 그리는 모델을 다 받지 못했습니다. 그동안은 배경을 이어 붙여 사방을 채우고, 이 설치 파일을 다시 실행하면 이어서 받습니다."
"$N/.venv/bin/python" "$P/laptop/patch_nui.py" "$N" || echo "위 내용은 NUI를 따로 켤 때만 필요합니다. 이 앱에는 영향이 없어 계속합니다."

say "4/6 ActionMeshV2 준비와 모델 검사 (파일이 커서 몇 분 걸립니다)" "ActionMesh 검사"
"$A/.venv/bin/python" -c "from transformers import Sam2VideoModel, Sam2Model; import skimage, trimesh, cv2" 2>/dev/null || "$A/.venv/bin/pip" install -q "transformers>=4.56,<5" scikit-image trimesh opencv-python-headless || stop "필요한 패키지를 설치하지 못했습니다"
"$A/.venv/bin/python" -u "$P/studio/check_models.py" "$AI/models" || stop "ActionMeshV2 모델을 준비하지 못했습니다"

say "5/6 그래픽카드 확인" "그래픽카드 확인"
for v in "$N" "$A"; do "$v/.venv/bin/python" - <<'PY' || stop "PyTorch가 그래픽카드를 쓰지 못합니다. 노트북을 다시 시작한 뒤 한 번 더 실행해 주세요"
import torch
assert torch.cuda.is_available(), "CUDA 없음"
x = torch.randn(1500, 1500, device="cuda"); (x @ x).sum().item(); f, t = torch.cuda.mem_get_info(); print(f"정상: {torch.cuda.get_device_name(0)}, 비어 있는 VRAM {f >> 20} / {t >> 20} MiB")
PY
done

say "6/6 앱 메뉴에 넣기"
D="$HOME/.local/share/applications"; mkdir -p "$D"
printf '#!/usr/bin/env bash\n# 그냥 켜기, 또는 --check 를 붙여 자동 시험\nexport VALLEY_AI=%q\n(sleep 2; xdg-open "http://localhost:8080/$([ "${1:-}" = --check ] && echo "?check")") >/dev/null 2>&1 &\nexec python3 %q "$@"\n' "$AI" "$P/studio/server.py" > "$T/bin/weavers-valley.sh"
printf '[Desktop Entry]\nType=Application\nName=Frame to World\nExec=bash "%s"\nTerminal=true\nCategories=Graphics;\n' "$T/bin/weavers-valley.sh" > "$D/weavers-valley.desktop"
printf '[Desktop Entry]\nType=Application\nName=Frame to World 자동 시험\nExec=bash "%s" --check\nTerminal=true\nCategories=Graphics;\n' "$T/bin/weavers-valley.sh" > "$D/weavers-valley-check.desktop"
beat off; [ -n "${NO_LAUNCH:-}" ] && { echo "준비 완료"; exit 0; }

say "준비 완료. 이제 예시 영상을 처음부터 끝까지 만들어 보면서 오류와 시간을 잽니다"; beat off
echo "브라우저가 열리고 결과표가 채워집니다. 이 창을 닫으면 프로그램도 꺼지니 켜 두세요. 시험을 원하지 않으면 화면에서 '그만하기'를 누르세요."
(sleep 4; python3 - <<'PY'
import json, time, urllib.request
u = "http://127.0.0.1:8080/api/"; get = lambda p: json.load(urllib.request.urlopen(u + p, timeout=20))
try:
    old = [(w, "resume") for w in get("worlds") if w["status"] == "failed" and "same dtype" in (w["error"] or "")] + [(w, "better") for w in get("worlds") if w.get("old") and not w["title"].startswith("시험 ")]      # 예전 버전의 오류로 주인공을 못 만든 세계, 예전 방식으로 완성한 세계
    for w, how in old: print("시험이 끝나면 이어서 만듭니다:" if how == "resume" else "시험이 끝나면 새 방식으로 바꿉니다 (사방 풍경과 주인공):", w["title"], flush=True)
    while old and get("check").get("on"): time.sleep(5)              # 시험이 재는 시간과 화면 속도에 영향을 주지 않게 기다린다
    for w, how in old: urllib.request.urlopen(urllib.request.Request(f"{u}worlds/{w['id']}/{how}", b"{}", method="POST"), timeout=20).read()
except OSError: pass
PY
) &
exec bash "$T/bin/weavers-valley.sh" --check
__PAYLOAD__
