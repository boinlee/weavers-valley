#!/bin/bash
# Stands in for both model environments when testing the studio without a GPU.
# usage: copy to <VALLEY_AI>/{NUI-Spatial-Studio,ActionMeshV2}/.venv/bin/python, put sample outputs in <VALLEY_AI>/assets
A=${VALLEY_AI}/assets; s="$(basename "$1")"; J="$2"; echo "$s $*" >> ${VALLEY_AI}/calls.txt
[ -f "${VALLEY_AI}/slow" ] && [ "$s" = step3_character.py ] && { echo $$ > ${VALLEY_AI}/slow.pid; sleep 60; }
[ -f "${VALLEY_AI}/net" ] && [ "$s" = step3_character.py ] && [ "$HF_HUB_OFFLINE" = 1 ] && { echo "huggingface_hub.errors.LocalEntryNotFoundError: Cannot find an appropriate cached snapshot folder"; exit 1; }
case "$s" in
look.py) exec python3 -u -c '
import json, sys
print(json.dumps({"ready": 1}))
for l in sys.stdin:
    q = json.loads(l); n = len(q["points"]); x, y = q["points"][0]; r = .06 + .05 * n
    print(json.dumps({"error": "boom"} if q["image"] == "bad" else {"lines": [[[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]], "note": "", "score": .9, "area": 4 * r * r}))
';;
step1_cut.py) echo "::주인공을 찾고 있어요"; sleep 1; [ -f "${VALLEY_AI}/nocut" ] && { rm "${VALLEY_AI}/nocut"; echo "torch.OutOfMemoryError: CUDA out of memory"; exit 1; }; grep -q '"time": 9' "$J/options.json" && { echo "!!고른 주인공이 너무 작아요. 더 크게 나온 장면을 골라 주세요."; exit 2; }; mkdir -p "$J/crops"; cp $A/picked.jpg $A/track.json "$J/"; { [ -f "$J/preview.jpg" ] || [ -f "$J/video.jpg" ] || [ -f "$J/video.png" ]; } && sed -i 's/^{/{"kind": "still", /; s/"frames": *[0-9]*/"frames": 1/' "$J/track.json"; grep -q '"land"' "$J/options.json" && sed -i 's/^{/{"kind": "land", /' "$J/track.json"; true;;
preview.py) [ "$(head -c 7 "$2")" = "garbage" ] && exit 2; case "$2" in *.heic|*.tif|*.bin) cp $A/picked.jpg "$3/preview.jpg";; *) cp $A/clip.mp4 "$3/preview.mp4" 2>/dev/null || cp "$2" "$3/preview.mp4";; esac;;
step2_paint.py) case "$*" in *--behind*) [ -f "${VALLEY_AI}/nomend" ] && { echo "ValueError: boom"; exit 1; }; echo "::주인공 뒤에 가려진 곳을 채우고 있어요"; exit 0;; esac; [ -f "${VALLEY_AI}/nopaint" ] && { echo "torch.OutOfMemoryError: CUDA out of memory"; exit 1; }; mkdir -p "$J/around"; echo "::화면 밖 풍경을 그리고 있어요: 앞 (1/7)"; sleep .3; touch "$J/around/pano.png";;
step2_around.py) [ -f "${VALLEY_AI}/noaround" ] && { echo "ValueError: boom"; exit 1; }; [ -f "${VALLEY_AI}/aroundoom" ] && [ -z "$VALLEY_CPU" ] && { echo "torch.OutOfMemoryError: CUDA out of memory"; exit 1; }; mkdir -p "$J/around"; sleep .3; cp $A/around.json $A/pano.jpg "$J/around/";;
step3_relief.py) [ -f "${VALLEY_AI}/norelief" ] && { echo "주인공이 있는 화면의 점이 없습니다"; exit 1; }; touch "$J/laid.npz" "$J/asset.glb"; echo '{"yaw":0,"pitch":0,"cx":0,"cy":0,"half_height":0.5,"model_half_height":0.5}' > "$J/fit.json";;
step2_scene.py) echo "::배경을 3D 공간으로 펼치고 있어요"; sleep 1; mkdir -p "$J/scene"; cp $A/scene.ply $A/camera.json "$J/scene/"; cp $A/picked.jpg "$J/plate_full.png"; echo '{"depth": 9}' > "$J/place.json";;
step3_character.py) [ -f "${VALLEY_AI}/noshape" ] && { echo "ValueError: boom"; exit 1; }; for i in 20 60 100; do printf "$i%%|\r"; sleep .3; done; touch "$J/asset.glb"; echo '{"yaw":0,"pitch":0,"cx":0,"cy":0,"half_height":0.5,"model_half_height":0.5}' > "$J/fit.json";;
step4_move.py) [ -f "${VALLEY_AI}/badbody" ] && { rm "${VALLEY_AI}/badbody"; echo "ValueError: degenerate mesh"; exit 1; }; case "$*" in *--half*) h=oom2;; *) h=oom;; esac; [ -f "${VALLEY_AI}/$h" ] && { rm "${VALLEY_AI}/$h"; echo "torch.OutOfMemoryError: CUDA out of memory"; exit 1; }; sleep 1; o=""; while [ $# -gt 0 ]; do [ "$1" = --output ] && o="$2"; shift; done; mkdir -p "$o"; cp $A/animated.glb "$o/";;
step3_splat.py) [ -f "${VALLEY_AI}/nosplat" ] && { echo "torch.OutOfMemoryError: CUDA out of memory"; exit 1; }; for i in 30 60 100; do printf "$i%%|\r"; sleep .2; done; touch "$J/splat.npz";;
step4_dress.py) case "$*" in *--body*) [ -f "${VALLEY_AI}/nobody" ] && { echo "새 몸의 표면을 뜨지 못해서"; exit 1; }; touch "$J/laid.npz"; [ -f "$J/asset.glb" ] && cp "$J/asset.glb" "$J/asset_shape.glb"; touch "$J/asset.glb"; echo '{"yaw":0,"pitch":0,"cx":0,"cy":0,"half_height":0.5,"model_half_height":0.5}' > "$J/fit.json"; exit 0;; esac; sleep .3; [ -f "${VALLEY_AI}/nodress" ] && { echo "ValueError: boom"; exit 1; }; mkdir -p "$J/anim"; cp $A/hero.json "$J/anim/"; echo '{"nudge": [[1.05, 0.01, -0.01, 0.9]]}' > "$J/dress.json";;
step5_compose.py) exec python3 "$@";;
esac
