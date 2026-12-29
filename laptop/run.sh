#!/usr/bin/env bash
# 노트북(RTX 50 시리즈, 8GB 이상, Ubuntu 24.04)에서 NUI-Spatial-Studio와 ActionMeshV2를 설치하고 돌리는 스크립트.
#   ./run.sh check                          하드웨어, 여유 공간, 필요한 프로그램 확인 (아무것도 바꾸지 않음)
#   ./run.sh nui-install                    NUI 설치 + 실행용 모델만 다운로드
#   ./run.sh nui                            NUI 앱 실행 (http://127.0.0.1:8000)
#   ./run.sh am-install                     ActionMeshV2 설치 (내 GLB를 움직이는 데 필요한 것만)
#   ./run.sh am-build-gpu                   (선택) diso, gsplat 빌드: 3D 생성, Gaussian 애니메이션용
#   ./run.sh am-example                     캥거루 예제로 설치 검증 + VRAM, 시간 기록
#   ./run.sh animate 영상 물체.glb 이름       물체를 영상처럼 움직여서 월드에 넣기 (물체.ply도 가능: am-build-gpu 필요)
#   ./run.sh cut scene.ply out.ply ...       NUI 공간 PLY에서 물체 하나 잘라내기 (isolate_object.py)
# 설치 위치는 ~/valley-ai (바꾸려면 VALLEY_AI=/다른/경로 ./run.sh ...)
set -euo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
AI="${VALLEY_AI:-$HOME/valley-ai}"
LOG="$AI/measurements.csv"
# 2.8.0 = PyPI 기본 빌드가 CUDA 12.8인 버전. RTX 50 시리즈(sm_120)는 CUDA 12.8 이상 빌드가 필요하다.
TORCH="torch==2.8.0 torchvision==0.23.0"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
free_gb() { local d="$1"; while [ ! -d "$d" ]; do d="$(dirname "$d")"; done; df -BG --output=avail "$d" | tail -1 | tr -dc 0-9; }
need_gb() { local f; f="$(free_gb "$AI")"; [ "$f" -ge "$1" ] || die "여유 공간 ${f}GB: 이 단계에는 최소 $1GB가 필요합니다. 정리하거나 VALLEY_AI로 외장 SSD를 지정하세요."; }

py() { # 3.10/3.11 찾기
  local p; for p in python3.11 python3.10; do command -v "$p" >/dev/null && { echo "$p"; return; }; done
  die "Python 3.11이 없습니다. 설치:
  sudo add-apt-repository ppa:deadsnakes/ppa && sudo apt update && sudo apt install python3.11 python3.11-venv"
}

gpu_test() { # venv의 torch가 실제로 이 GPU에서 계산되는지
  "$1" - <<'PY' || die "PyTorch가 이 GPU에서 계산하지 못했습니다. 위 메시지와 nvidia-smi 출력을 확인하세요."
import torch
assert torch.cuda.is_available(), "CUDA를 찾지 못했습니다 (드라이버 확인)"
x = torch.randn(2000, 2000, device="cuda", dtype=torch.float16); y = (x @ x).float().sum().item()
print(f"GPU 계산 확인: {torch.cuda.get_device_name(0)}, torch {torch.__version__}, CUDA {torch.version.cuda}")
PY
}

measure() { # measure 이름 명령...   -> 최대 VRAM과 걸린 시간을 measurements.csv에 기록
  local name="$1"; shift
  local tmp rc=0 t0 peak=0 mon base
  tmp="$(mktemp)"; mkdir -p "$AI"
  base="$(nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits | head -1)"
  ( while :; do nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits | head -1; sleep 0.5; done ) > "$tmp" 2>/dev/null & mon=$!
  t0=$SECONDS; "$@" || rc=$?
  kill "$mon" 2>/dev/null || true; wait "$mon" 2>/dev/null || true
  peak="$(sort -n "$tmp" | tail -1)"; rm -f "$tmp"
  [ -f "$LOG" ] || echo "date,step,exit_code,seconds,peak_vram_mib,vram_before_mib" > "$LOG"
  echo "$(date -Iseconds),$name,$rc,$((SECONDS - t0)),${peak:-0},${base:-0}" >> "$LOG"
  say "$name: 종료코드 $rc, $((SECONDS - t0))초, 최대 VRAM ${peak:-?} MiB (시작 전 ${base:-?} MiB)  → $LOG"
  return "$rc"
}

case "${1:-help}" in
check)
  ok=1; line() { printf '  %-10s %s\n' "$1" "$2"; }
  say "환경 확인"
  if command -v nvidia-smi >/dev/null; then line GPU "$(nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader | head -1)"; else line GPU "nvidia-smi 없음: NVIDIA 드라이버(570 이상)를 설치하세요"; ok=0; fi
  f="$(free_gb "$AI")"; line SSD "여유 ${f}GB ($AI)"; [ "$f" -ge 60 ] || { line "" "NUI + ActionMeshV2에는 60GB 이상을 권합니다"; ok=0; }
  if command -v python3.11 >/dev/null || command -v python3.10 >/dev/null; then line Python "$(py)"; else line Python "3.10/3.11 없음 (nui-install이 설치 명령을 알려줍니다)"; ok=0; fi
  if command -v node >/dev/null; then v="$(node -v)"; line Node "$v"; [ "$(printf '%s\n22.12.0\n' "${v#v}" | sort -V | head -1)" = 22.12.0 ] || { line "" "22.12 이상이 필요합니다"; ok=0; }; else line Node "없음: 22.12 이상이 필요합니다"; ok=0; fi
  command -v git >/dev/null || { line git "없음: sudo apt install git"; ok=0; }
  if command -v nvcc >/dev/null; then line nvcc "$(nvcc --version | grep -o 'release [0-9.]*')"; else line nvcc "없음 (am-build-gpu를 쓸 때만 필요)"; fi
  [ "$ok" = 1 ] && say "준비 완료" || { say "위 항목을 먼저 해결하세요"; exit 1; }
  ;;
nui-install)
  P="$(py)"; need_gb 40; mkdir -p "$AI"; cd "$AI"
  [ -d NUI-Spatial-Studio/.git ] || git clone https://github.com/dino0322/NUI-Spatial-Studio.git
  cd NUI-Spatial-Studio
  [ -d .venv ] || "$P" -m venv .venv
  .venv/bin/pip install --upgrade pip
  say "저장소가 고정한 torch 2.2.2는 RTX 50 시리즈를 지원하지 않아 $TORCH 로 바꿔 설치합니다"
  grep -vE '^(torch|torchvision)==' requirements.txt > "$AI/nui-requirements.txt"
  # shellcheck disable=SC2086
  .venv/bin/pip install $TORCH -r "$AI/nui-requirements.txt"
  gpu_test .venv/bin/python
  .venv/bin/python "$HERE/patch_nui.py" "$PWD"
  npm ci --prefix frontend; npm ci --prefix desktop
  .venv/bin/python scripts/setup_runtime.py
  npm run build --prefix frontend
  .venv/bin/python -m pytest -q || say "일부 테스트가 실패했습니다. 위 내용을 확인하세요 (앱 실행은 시도해 볼 수 있습니다)"
  du -sh .venv checkpoints 2>/dev/null || true
  ;;
nui)
  cd "$AI/NUI-Spatial-Studio" 2>/dev/null || die "먼저 ./run.sh nui-install"
  if [ ! -f checkpoints/.valley-checked ]; then      # 처음 한 번만: 깨지거나 없는 모델을 찾아 다시 받는다 (Frame to World 설치는 SHARP만 확인한다)
    say "모델 파일을 확인합니다 (처음 한 번만)"; .venv/bin/python -u "$HERE/models_nui.py" "$PWD" && touch checkpoints/.valley-checked || die "모델을 준비하지 못했습니다. 바로 위 줄이 이유입니다"
  fi
  say "http://127.0.0.1:8000 을 여세요. 끝내려면 Ctrl+C. 결과는 $PWD/runs 에 저장됩니다."
  trap ':' INT
  NUI_PYTHON="$PWD/.venv/bin/python" measure nui-session bash scripts/run.sh || true
  ;;
am-install)
  P="$(py)"; need_gb 30; mkdir -p "$AI"; cd "$AI"
  say "ActionMeshV2는 FAIR 비상업 연구 라이선스입니다. 결과물도 상업적으로 쓸 수 없습니다."
  [ -d ActionMeshV2/.git ] || git clone https://github.com/facebookresearch/ActionMeshV2.git
  cd ActionMeshV2; git submodule update --init --recursive
  [ -d .venv ] || "$P" -m venv .venv
  .venv/bin/pip install --upgrade pip setuptools wheel
  # shellcheck disable=SC2086
  .venv/bin/pip install $TORCH
  .venv/bin/pip install -r requirements.txt; .venv/bin/pip install -e .
  gpu_test .venv/bin/python
  ;;
am-build-gpu)
  cd "$AI/ActionMeshV2" 2>/dev/null || die "먼저 ./run.sh am-install"
  command -v nvcc >/dev/null || die "CUDA Toolkit 12.8이 필요합니다 (RTX 50 시리즈용 코드를 만들 수 있는 첫 버전). https://developer.nvidia.com/cuda-12-8-0-download-archive 에서 설치하고 PATH에 넣은 뒤 다시 실행하세요. Ubuntu 기본 nvidia-cuda-toolkit 패키지는 너무 오래됐습니다."
  v="$(nvcc --version | grep -oP 'release \K[0-9.]+')"; [ "$(printf '%s\n12.8\n' "$v" | sort -V | head -1)" = 12.8 ] || die "nvcc $v: 12.8 이상이 필요합니다"
  export TORCH_CUDA_ARCH_LIST="12.0"
  .venv/bin/pip install diso --no-build-isolation; .venv/bin/pip install gsplat --no-binary gsplat --no-build-isolation
  ;;
am-example)
  cd "$AI/ActionMeshV2" 2>/dev/null || die "먼저 ./run.sh am-install"
  measure am-kangaroo .venv/bin/python inference/video_to_4d.py --input assets/kangaroo --asset assets/kangaroo.glb --output output/kangaroo --low_vram
  "$HERE/add_actor.py" output/kangaroo/animated.glb kangaroo --height 1.5
  ;;
animate)
  [ $# -ge 4 ] || die "사용법: ./run.sh animate 영상.mp4 물체.glb 이름 [--height 1.2]"
  VID="$(realpath "$2")"; OBJ="$(realpath "$3")"; NAME="$4"; shift 4
  [[ "$NAME" =~ ^[A-Za-z0-9_-]+$ ]] || die "이름은 영문, 숫자, -, _ 만 쓸 수 있습니다"
  cd "$AI/ActionMeshV2" 2>/dev/null || die "먼저 ./run.sh am-install"
  if [[ "$OBJ" == *.ply ]]; then
    .venv/bin/python -c "import gsplat" 2>/dev/null || die "Gaussian PLY를 움직이려면 먼저 ./run.sh am-build-gpu"
    measure "am-$NAME" .venv/bin/python inference/video_to_4d.py --input "$VID" --asset "$OBJ" --representation gaussians --output "output/$NAME" --low_vram
    say "프레임별 PLY: $PWD/output/$NAME/gaussians  → 월드에서 '내 3D 파일 놓기'로 모두 선택하면 이어서 재생됩니다"
    exit 0
  fi
  measure "am-$NAME" .venv/bin/python inference/video_to_4d.py --input "$VID" --asset "$OBJ" --output "output/$NAME" --low_vram
  "$HERE/add_actor.py" "output/$NAME/animated.glb" "$NAME" "$@"
  ;;
cut)
  shift; PYBIN="$AI/NUI-Spatial-Studio/.venv/bin/python"; [ -x "$PYBIN" ] || PYBIN=python3
  "$PYBIN" "$HERE/isolate_object.py" "$@"
  ;;
*) sed -n '2,11p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' ;;
esac
