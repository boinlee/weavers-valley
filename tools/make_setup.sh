#!/usr/bin/env bash
# 배포용 한 파일(setup_studio9.sh)을 만든다:  bash tools/make_setup.sh 출력파일
set -euo pipefail; cd "$(dirname "$0")/.."; OUT="$1"; T="$(mktemp)"
# 문법이 틀린 파일은 담지 않는다 (.js 그대로는 node가 모듈로 검사하지 않아 놓친다)
C="$(mktemp -d)"; for f in web/js/*.js; do cp "$f" "$C/x.mjs"; node --check "$C/x.mjs" || { echo "문법 오류: $f"; exit 1; }; done; rm -r "$C"
python3 -c "import ast, glob; [ast.parse(open(f, encoding='utf-8').read(), f) for f in glob.glob('studio/**/*.py', recursive=True) + glob.glob('laptop/*.py')]"; for f in laptop/*.sh tools/setup_head.sh; do bash -n "$f"; done
# 완성된 예시는 세 편만 담는다. 여덟 편을 다 담으면 파일이 너무 커지고, 나머지는 링크에서 볼 수 있다
EX="${EX:-llama penguin dog}"; D="$(mktemp -d)"; mkdir -p "$D/web/examples"; cp -r studio laptop README.md "$D/"; for x in web/*; do [ "$x" = web/examples ] || cp -r "$x" "$D/web/"; done; for e in $EX; do cp -r "web/examples/$e" "$D/web/examples/"; done
python3 - "$D/web/examples/index.json" $EX <<'PY'
import json, sys; L = {x["id"]: x for x in json.load(open("web/examples/index.json"))}; json.dump([L[e] for e in sys.argv[2:]], open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
import os; W = os.path.dirname(os.path.dirname(sys.argv[1])); miss = [x["file"] for x in json.load(open(W + "/films/films.json")) if not os.path.exists(W + "/" + x["file"])] + [f"examples/{e}/{f}" for e in sys.argv[2:] for f in ("info.json", "scene.json", "hero.json", "film.mp4", "poster.jpg", "dome.jpg", "around.json", "pano.jpg") if not (f == "film.mp4" and L[e]["still"]) and not os.path.exists(f"{W}/examples/{e}/{f}")]
if miss: sys.exit("담기지 않은 파일: " + ", ".join(miss))
PY
tar -C "$D" --exclude=__pycache__ --exclude=node_modules --exclude=laptop/fix_nui.sh -czf "$T" web studio laptop README.md; rm -r "$D"
{ sed '/^__PAYLOAD__$/,$d' tools/setup_head.sh; echo __PAYLOAD__; base64 -w 100 "$T"; } > "$OUT"; rm "$T"; ls -la "$OUT"
