# Frame to World: 이어서 일하는 Claude에게

이 노트북에서 Claude Code를 이 폴더로 켰다면 이 파일부터 읽으세요. 한국어로, 결론부터 짧게 답하고, 할 수 있는 일은 직접 끝까지 하세요.

## 이 프로그램이 하는 일

영상이나 사진 하나를 넣으면 배경은 걸어 들어갈 수 있는 3D 공간(Apple SHARP, Gaussian)이 되고, 화면 밖의 옆과 뒤와 하늘은 그림 모델(Stable Diffusion 1.5 inpainting)이 이어 그려 사방 360도로 이어집니다. 주인공은 그 안에서 영상대로 움직이는 3D(앞뒤가 모두 있는 색 점 TripoSplat, 움직임 ActionMeshV2, 예비 모양 모델 TripoSG)가 됩니다. 사진이면 숨 쉬고 둘러보고 뛰는 움직임을 지어냅니다. 서버 `studio/server.py`(파이썬 표준 라이브러리만)와 웹 화면 `web/`(three.js)으로 되어 있습니다.

## 가장 먼저 할 일: 자동 시험

```bash
bash ~/valley-ai/tools/bin/weavers-valley.sh --check
```

브라우저가 `http://localhost:8080/?check` 를 열고 예시 영상 한 편과 사진 한 장을 처음부터 끝까지 만듭니다. 단계별 시간, 최대 VRAM, 오류, 세계를 여는 시간, 화면 속도가 표로 나옵니다.
세계를 만드는 동안에는 그래픽 메모리를 모델이 다 쓰도록 3D 화면을 띄우지 않고 표만 보여 줍니다. 같은 내용이 `~/Downloads/직조공-시험결과.txt`에 적힙니다. 이미 켜져 있으면 `curl -s localhost:8080/api/check` 로도 볼 수 있습니다(`text`가 결과표).

오류가 있으면 원인을 고친 뒤 그 단계만 다시 돌려 확인하고, 마지막에 자동 시험을 한 번 더 돌려 표를 사용자에게 보여 주세요.

## 기록이 있는 곳

| 무엇 | 어디 |
|---|---|
| 세계 하나의 모든 것 | `~/valley-ai/worlds/<id>/` (`log.txt`에 단계별 출력, 시간, 최대 VRAM. `job.json`에 상태) |
| 설치 기록 | `~/valley-ai/setup.log`, 단계별 시간 `~/valley-ai/setup_times.txt` |
| 누른 곳 미리보기 도우미 | `~/valley-ai/look.log` |
| AI 프로그램 | `~/valley-ai/NUI-Spatial-Studio`, `~/valley-ai/ActionMeshV2` (각자 `.venv`), `~/valley-ai/models` |

## 단계 하나만 다시 돌리기

`W`는 세계 폴더, `P`는 이 프로젝트 폴더입니다.

```bash
A=~/valley-ai/ActionMeshV2/.venv/bin/python; N=~/valley-ai/NUI-Spatial-Studio
$A $P/studio/step1_cut.py $W --sam ~/valley-ai/models/sam2.1-hiera-small          # 주인공 오려 내기, 배경 복원
$N/.venv/bin/python $P/studio/step2_paint.py $W $N ~/valley-ai/models/paint --behind   # 주인공이 끝까지 가린 곳을 그려 넣기 -> plate.png
$N/.venv/bin/python $P/studio/step2_scene.py $W $N                                # 배경을 3D 공간으로
$N/.venv/bin/python $P/studio/step2_paint.py $W $N ~/valley-ai/models/paint      # 화면 밖 풍경 그리기 -> around/pano.png
$N/.venv/bin/python $P/studio/step2_around.py $W $N                               # 그 그림을 사방의 3D로 -> around/pano.jpg around.json ring.spz
$A $P/studio/step3_splat.py $W $P/studio/triposplat ~/valley-ai/models/triposplat  # 앞뒤 옆이 모두 있는 색 점 주인공
$A $P/studio/step4_dress.py $W --body                                             # 색 점들을 영상에 맞춰 놓고, 그 몸의 표면을 움직임 계산용 asset.glb로
$A $P/studio/step3_character.py $W ~/valley-ai/ActionMeshV2                       # 위의 둘이 안 됐을 때만: 예비 모양 모델을 asset.glb로
$A $P/studio/step3_relief.py $W                                                   # 그것도 안 됐을 때만: 화면에 보인 앞모습
$A $P/studio/step4_move.py ~/valley-ai/ActionMeshV2 --input $W/crops --asset $W/asset.glb --output $W/anim --low_vram --fps 12
$A $P/studio/step4_dress.py $W                                                    # 색 점에 움직임을 붙이고 모든 프레임에서 색 모으기
$A $P/studio/step5_compose.py $W                                                  # world.json
```

**한 단계가 실패해도 세계는 완성됩니다.** 서버(`server.py`의 `build`)가 `soft`에 든 단계는 건너뛰고 다음 방법으로 갑니다: 그리기가 안 되면 배경을 뒤집어 잇고, 사방 3D가 안 되면 거리도 뒤집어 잇고, 몸은 TripoSplat → TripoSG → 앞모습(relief) → 배경만, 움직임은 ActionMeshV2 → 예비 모양으로 다시 → 지어낸 움직임(`step4_dress.py`의 `lively`) 순서입니다. 무엇을 대신했는지는 `job.json`의 `skip`과 화면의 목록에 남고, **더 좋게 만들기**가 그 단계만 다시 합니다.
`track.json`의 `kind`: `film` 영상, `still` 사진이거나 한 순간만 쓴 영상, `land` 배경만. `around/around.json`의 거리는 로그 값을 `lo`~`hi`로 눌러 담은 720x360 표입니다. 화면은 `web/js/around.js`가 그 거리만큼 휘어 놓은 껍질로 그립니다.

그래픽 메모리가 모자라면 4단계는 `--half`를 붙입니다(서버는 스스로 한 번 더 해 봅니다). 3단계의 모양 계산 횟수는 환경 변수 `CHARACTER_STEPS`(기본 50)입니다.
움직임은 눈에 보일 바로 그 몸(`laid.npz`의 점들에서 뜬 `asset.glb`)으로 계산합니다. 그것이 안 되면 서버가 예비 모양 모델(TripoSG)을 만들어 다시 계산합니다.
`step3_splat.py`가 실패하거나 결과가 영상과 덜 겹치면 `step4_dress.py`가 모양 모델의 표면을 점으로 덮어 대신합니다. `step4_dress.py`까지 실패하면 첫 장면을 색칠한 모델로 완성합니다. 어느 쪽이든 세계는 완성되니, `log.txt`에서 이유를 보고 고친 뒤 두 단계와 `step5_compose.py`만 다시 돌리면 됩니다. 모양은 윤곽이 영상과 84% 넘게 맞을 때까지 최대 `CHARACTER_TRIES`(기본 3)번 빚습니다. 점 개수는 `SPLAT_COUNT`(기본 131072, 최대 262144), 계산 횟수는 `SPLAT_STEPS`(기본 20)입니다.
대역 모델로 화면과 서버만 시험하려면 `tests/`를 보세요(설치 파일에는 들어 있지 않을 수 있습니다).

## 확인된 것과 안 된 것

- 확인됨: 그래픽카드가 없는 리눅스에서 진짜 모델로 예시 영상을 끝까지 만들었고 그 세계에 들어가 보았습니다. 라마, 강아지, 닭 예시의 배경은 주인공이 없는 다른 순간의 장면으로 손봐서, 이 프로그램이 스스로 만든 것보다 주인공 뒤가 깨끗합니다.
- 확인됨: 화면 밖 풍경 그리기, 주인공 뒤 채우기, 사방 3D, 사진 한 장으로 만들기(아기 펭귄)도 같은 방법(그래픽카드 없이, 진짜 모델)으로 끝까지 돌려 보았습니다.
- 확인됨(이 노트북, RTX 5070 Laptop 8GB): ActionMeshV2 공식 예제 484초, 최대 7389 MiB.
- 확인 안 됨: 이 노트북에서의 나머지 단계 시간과 메모리, 진짜 VR 헤드셋, Unreal 가져오기. 재지 않은 숫자를 지어내지 마세요.

## 지킬 것

- NUI-Spatial-Studio는 친구 작품이고 LICENSE가 없습니다. 포크하거나 공개하기 전에 친구에게 확인해야 합니다.
- ActionMeshV2는 FAIR 비상업 라이선스이고 결과물도 비상업입니다.
- 영화나 애니메이션 원본으로 만든 세계는 이 컴퓨터에서 개인 학습용으로만 씁니다. 공개하는 곳에 올리지 마세요.
- 예시의 원본 영상은 Caminandes (라마, © Blender Foundation, CC BY 4.0), The Daily Dweebs (강아지와 닭, © Blender Animation Studio, CC BY 4.0), Big Buck Bunny (토끼와 새, © Blender Foundation, CC BY 3.0)입니다. 출처 표기를 지우지 마세요. `web/films/`의 예제 영상도 CC BY라서 `films.json`의 출처를 함께 둡니다.
- 사용자의 이름, 이메일, 파일을 바깥 서비스로 보내지 마세요. 이메일은 초안만 쓰고 보내지 않습니다.
- `~/valley-ai/worlds`에 있는 세계는 사용자가 만든 것입니다. 묻지 않고 지우지 마세요.
