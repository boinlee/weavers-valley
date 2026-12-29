#!/usr/bin/env bash
# 전부 자동 설치:  bash install_all.sh
# Python 3.11과 Node 22를 ~/valley-ai/tools 안에만 내려받아 쓴다 (sudo 없음, 시스템의 Python/Node는 건드리지 않음).
# 끊기거나 실패하면 같은 명령을 다시 실행하면 된다. 끝난 단계는 건너뛴다.
set -uo pipefail
AI="${VALLEY_AI:-$HOME/valley-ai}"; export VALLEY_AI="$AI"
T="$AI/tools"; LOG="$AI/install.log"; DONE="$AI/.done"
mkdir -p "$T/bin" "$DONE"
exec > >(tee -a "$LOG") 2>&1
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
stop() { printf '\n\033[1;31m멈춤: %s\033[0m\n이 화면을 캡처하거나 %s 파일을 보내 주세요. 다시 하려면 같은 명령을 실행하세요.\n' "$*" "$LOG"; exit 1; }

# 프로젝트 폴더 찾기
P=""
for d in "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/.." "$HOME/Downloads/weavers-greybox" "$HOME/다운로드/weavers-greybox" "$PWD"; do
  [ -f "$d/laptop/run.sh" ] && { P="$(cd "$d" && pwd)"; break; }
done
[ -n "$P" ] || stop "weavers-greybox 폴더를 찾지 못했습니다. ~/Downloads 에 압축을 풀어 주세요"
say "시작 $(date '+%F %T')   프로젝트: $P   설치 위치: $AI"
command -v git >/dev/null || stop "git이 없습니다. sudo apt install -y git 을 실행한 뒤 다시 시도하세요"

get() { # get URL 파일   (curl이 없어도 되도록 python3로 받는다)
  python3 - "$1" "$2" <<'PY'
import os, sys, urllib.request
u, p = sys.argv[1:]
with urllib.request.urlopen(u, timeout=60) as r, open(p + ".part", "wb") as f:
    while b := r.read(1 << 20): f.write(b)
os.replace(p + ".part", p)
PY
}
export PATH="$T/bin:$T/node/bin:$PATH" UV_PYTHON_INSTALL_DIR="$T/python" UV_PYTHON_BIN_DIR="$T/bin"

if ! "$T/bin/python3.11" -c "import venv, ssl" 2>/dev/null; then
  say "Python 3.11 준비"
  get https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-unknown-linux-gnu.tar.gz "$T/uv.tgz" && tar -xzf "$T/uv.tgz" -C "$T/bin" --strip-components=1 || stop "Python 설치 도구를 받지 못했습니다 (인터넷 확인)"
  "$T/bin/uv" python install 3.11 || stop "Python 3.11을 받지 못했습니다"
  [ -x "$T/bin/python3.11" ] || ln -sf "$("$T/bin/uv" python find 3.11)" "$T/bin/python3.11"
fi
if ! "$T/node/bin/node" -v >/dev/null 2>&1; then
  say "Node 22 준비"
  get https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt "$T/node.sums" || stop "Node 목록을 받지 못했습니다"
  F="$(grep -o 'node-v22[0-9.]*-linux-x64.tar.xz' "$T/node.sums" | head -1)"
  get "https://nodejs.org/dist/latest-v22.x/$F" "$T/$F" || stop "Node를 받지 못했습니다"
  (cd "$T" && grep " $F\$" node.sums | sha256sum -c -) || stop "Node 파일이 손상됐습니다"
  mkdir -p "$T/node" && tar -xJf "$T/$F" -C "$T/node" --strip-components=1 && rm "$T/$F"
fi
echo "Python $("$T/bin/python3.11" -V | cut -d' ' -f2), Node $(node -v)"
bash "$P/laptop/run.sh" check || stop "환경 확인을 통과하지 못했습니다"

step() { # step 이름 설명: 끝났으면 건너뛴다
  [ -f "$DONE/$1" ] && { say "$2: 이미 끝남"; return 0; }
  say "$2"; bash "$P/laptop/run.sh" "$1" && touch "$DONE/$1"
}
# 두 모델은 서로 독립이라, 하나가 실패해도 다른 하나는 계속한다
R_NUI=실패; R_AM=실패; R_EX="건너뜀"
step nui-install "1/3 NUI-Spatial-Studio 설치 (모델 여러 GB, 오래 걸립니다)" && R_NUI=완료
if step am-install "2/3 ActionMeshV2 설치"; then
  R_AM=완료
  used="$(nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits | head -1)"
  [ "${used:-0}" -gt 1200 ] && echo "참고: 다른 프로그램이 이미 VRAM ${used} MiB를 쓰고 있습니다. 브라우저를 닫으면 성공 확률이 올라갑니다."
  if step am-example "3/3 움직이는 예제 만들기 (캥거루)"; then R_EX=완료; else R_EX=실패; grep -q "OutOfMemoryError\|CUDA out of memory" <(tail -n 80 "$LOG") && R_EX="실패: VRAM 부족"; fi
fi

# 앱 메뉴에서 이름으로 실행
A="$HOME/.local/share/applications"; mkdir -p "$A"
launcher() { printf '[Desktop Entry]\nType=Application\nName=%s\nExec=bash "%s"\nTerminal=true\nCategories=Graphics;\n' "$2" "$T/bin/$1.sh" > "$A/$1.desktop"; }
printf '#!/usr/bin/env bash\n(sleep 1; xdg-open http://localhost:8080) &\nexec python3 %q\n' "$P/studio/server.py" > "$T/bin/weavers-valley.sh"; launcher weavers-valley "Frame to World"
if [ "$R_NUI" = 완료 ]; then printf '#!/usr/bin/env bash\nexport PATH=%q:"$PATH" VALLEY_AI=%q\n(sleep 12; xdg-open http://127.0.0.1:8000) &\nexec bash %q nui\n' "$T/node/bin" "$AI" "$P/laptop/run.sh" > "$T/bin/nui-studio.sh"; launcher nui-studio "NUI 스튜디오"; fi

say "결과"
echo "  NUI 설치:          $R_NUI"; echo "  ActionMeshV2 설치: $R_AM"; echo "  움직이는 예제:     $R_EX"
[ -f "$AI/measurements.csv" ] && { echo; cat "$AI/measurements.csv"; }
echo; echo "앱 메뉴에서 'Frame to World'$([ "$R_NUI" = 완료 ] && echo " 또는 'NUI 스튜디오'")를 검색해 실행하세요."
[ "$R_NUI$R_AM$R_EX" = 완료완료완료 ] || stop "완료되지 않은 항목이 있습니다"
