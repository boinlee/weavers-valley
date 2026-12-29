# Frame to World

사진 한 장이나 짧은 영상을 직접 걸어 다닐 수 있는 3D 공간으로 바꾸는 프로젝트입니다. 카메라가 있던 자리에서 몇 걸음 옆으로 움직여 보세요. 같은 장면 속 주인공과 배경을 새로운 각도에서 볼 수 있습니다.

[**Frame to World 체험하기**](https://weavers-valley.vercel.app)

- **웹에서 탐험하기** — 첫 화면에서 아홉 가지 예제 중 하나를 골라 장면 속으로 들어가 보세요. 영상 예제에서는 원본과 3D 공간 속 움직임을 나란히 비교할 수 있습니다.
- **내 장면으로 만들기** — GPU가 있는 컴퓨터에 스튜디오를 설치하면 내 사진이나 영상에서 주인공을 고르고 새로운 3D 공간을 만들 수 있습니다.

**마을로 들어가기**를 선택하면 다리와 숲을 지나 다섯 가지 실을 모으는 짧은 탐험도 즐길 수 있습니다.

## 내 컴퓨터에서 바로 보기

프로젝트 폴더에서 아래 명령을 실행하면 웹 체험판을 로컬에서 열 수 있습니다.

```bash
python3 serve.py
```

브라우저에서 http://localhost:8080 을 엽니다. 새 영상으로 세계를 만드는 기능은 아래 설치를 마친 컴퓨터에서만 켜집니다.

## 노트북에 설치하기

Ubuntu와 RTX 그래픽카드(8GB 이상)가 있는 컴퓨터에서 합니다. 설치 파일은 저장소에 넣지 않고 필요할 때 만듭니다(Node와 Python 필요).

```bash
bash tools/make_setup.sh setup_studio9.sh
```

```bash
bash setup_studio9.sh
```

설치, 수리, 모델 검사, 실행을 한 번에 하고, 끝나면 예시 영상 한 편과 사진 한 장으로 자동 시험을 합니다. 다음부터는 앱 메뉴에서 **Frame to World**를 실행하거나 아래처럼 켭니다.

```bash
python3 studio/server.py
```

브라우저에서 http://localhost:8080 을 여세요. 이 컴퓨터에서만 접속됩니다.

첫 화면의 **바로 들어가 볼 수 있는 세계**에서 완성된 예시(산책하는 라마, 사진 속 아기 펭귄, 강아지)에 기다리지 않고 들어갈 수 있습니다. 어느 쪽을 돌아봐도 풍경이 이어지고, 원본 영상은 구석에서 주인공과 같은 박자로 함께 재생됩니다. 주인공이 화면 밖에 있으면 가장자리에 어느 쪽인지 표시됩니다.

| 조작 | PC | 휴대폰 | VR |
|---|---|---|---|
| 이동 | W A S D, 달리기 Shift | 왼쪽 화면을 끌기 | 왼쪽 스틱, 또는 오른쪽 스틱을 앞으로 밀어 텔레포트 |
| 시선 | 마우스 | 오른쪽 화면을 끌기 | 고개, 오른쪽 스틱 좌우로 30°씩 회전 |
| 문, 베틀, 말 걸기 | E 또는 클릭 | 가운데 버튼 | 트리거 |
| 영상 세계에서 위아래 | Space, C | | |

## 자동 시험

```bash
bash ~/valley-ai/tools/bin/weavers-valley.sh --check
```

앱 메뉴의 **Frame to World 자동 시험**과 같습니다. 예시 영상 한 편(라마)과 사진 한 장(아기 펭귄)을 이 컴퓨터에서 처음부터 끝까지 만들면서 단계별 시간, 최대 VRAM, 오류를 재고, 완성된 세계마다 직접 들어가 여는 시간과 화면 속도를 잽니다. 결과는 한 화면에 나오고 다운로드 폴더의 `직조공-시험결과.txt`에도 적힙니다.

## 영상이나 사진으로 세계 만들기

1. **세계 만들기** → 영상이나 사진을 고릅니다. 형식은 가리지 않습니다: MP4, MOV(아이폰 HEVC 포함), WEBM, MKV, AVI, WMV, 움직이는 GIF, JPG, PNG, HEIC, WEBP, AVIF, TIFF 등. 브라우저가 못 보여 주는 형식은 볼 수 있게 바꿔서 보여 줍니다.
2. 주인공이 크고 또렷한 장면에서 멈추고 주인공을 누릅니다. 노란 선이 잘라 낼 부분입니다. 빠진 곳(부리, 다리, 옷)이 있으면 그곳도 누르고, 엉뚱한 곳이 잡히면 **다시 고르기**를 누릅니다. **알아서 골라 만들기**는 장면 몇 개를 비교해서 스스로 고릅니다. **배경만 세계로**는 주인공 없이 풍경만 만듭니다.
3. 배경 세계는 먼저 완성되어 바로 들어갈 수 있고, 주인공은 완성되는 순간 그 안에 나타납니다.
4. 만든 세계는 마을 강변 집 벽에 천으로 걸립니다. 다가가서 들어갈 수 있습니다.
5. 세계 안에서는 영상을 찍은 자리에서 최대 6 m까지 걸을 수 있습니다. 언덕이나 벽이 가까운 쪽은 그 앞에서 멈춥니다(안쪽은 비어 있어서 들어가면 뒤집힌 면이 보입니다).

| 단계 | 하는 일 | 쓰는 것 |
|---|---|---|
| 1 `step1_cut.py` | 장면 고르기, 주인공 오려 내기, 카메라 움직임 계산, 주인공 뒤 배경 복원 (끝까지 가려진 곳은 둘레의 무늬로 메움) | SAM 2.1 (Meta, Apache 2.0) |
| 1 `step2_paint.py --behind` | 주인공이 끝까지 가리고 있던 곳을 둘레와 이어지게 그려 넣기 (사진은 언제나 그렇다) | Stable Diffusion 1.5 inpainting |
| 2 `step2_scene.py` | 배경을 3D 공간으로, 허공에 떠다니는 점 정리와 휘거나 누운 말뚝과 기둥 세우기, 화면 밖으로 이어지는 가지와 난간 잇기(`clean.py`), 주인공까지의 거리 | NUI-Spatial-Studio (SHARP) |
| 2 `step2_paint.py` | 영상에 안 나온 옆과 뒤, 하늘을 앞 화면에서 이어 그려 360도 그림으로. 발밑은 둘레의 땅으로 메움 | Stable Diffusion 1.5 inpainting (CreativeML OpenRAIL-M), LCM LoRA (OpenRAIL++), Real-ESRGAN (BSD-3) |
| 2 `step2_around.py` | 360도 그림을 다섯 방향으로 나눠 3D로 펴고 거리를 맞춰 사방이 이어진 공간으로 | SHARP |
| 3 `step3_splat.py` | 앞뒤 옆이 모두 있는 색 점(Gaussian) 주인공 만들기 | TripoSplat (VAST AI, MIT) |
| (예비) `step3_character.py` | 위 단계가 안 됐을 때만: 3D 모양 만들기. 윤곽이 영상과 덜 맞으면 다시 빚어 가장 닮은 것을 고름 | TripoSG |
| (예비) `step3_relief.py` | 그것도 안 됐을 때만: 화면에 보인 앞모습을 세움 | |
| 4 `step4_move.py` | 눈에 보일 바로 그 몸(색 점들의 표면)에 영상의 움직임을 입히기 | ActionMeshV2 |
| 4 `step4_dress.py` | 색 점 주인공에 움직임을 붙이고, **모든 프레임**에서 보이는 색을 모아 다듬기. 끝까지 안 보인 쪽은 좌우 대칭으로 채우기. 새로 만든 몸의 앞면에 구멍이 있으면 첫 장면의 색으로 막기. **사진**이면 숨 쉬고, 둘러보고, 폴짝 뛰는 움직임을 지어냄 | |
| 5 `step5_compose.py` | 영상 속 위치와 길을 3D로 옮겨 `world.json`으로 | |

카메라에 담기지 않은 방향과 피사체 뒤에 가려진 영역은 주변 풍경을 바탕으로 생성합니다. 후보 이미지에서 눈에 띄는 오류를 걸러 내고, 생성에 실패하면 배경을 좌우로 반사해 360도 장면을 구성합니다.

**언제나 세계가 나오게:** 한 단계가 안 되면 다음 방법으로 넘어갑니다. 장면이 너무 짧거나 주인공을 따라가지 못하면 그 장면 한 장을 사진처럼 쓰고, 주인공이 없으면 풍경만 만들고, 그래픽 메모리가 모자라면 배경 단계는 그래픽카드 없이 다시 합니다. 다른 방법으로 대신한 것이 있으면 목록에 그대로 적히고, **더 좋게 만들기**로 그 단계만 다시 해 볼 수 있습니다. 열리지 않는 파일(깨진 영상, 소리만 있는 파일)만 처음에 알려 줍니다.

결과와 기록은 `~/valley-ai/worlds/`에 있습니다. 단계별 시간과 최대 VRAM은 각 폴더의 `log.txt`에 남습니다.

**잘 되는 영상:** 주인공 하나가 크게, 온몸이 다 나오고, 컷이 2초 이상 이어지는 영상. 한 번에 약 4초까지 씁니다.
**어려운 영상:** 주인공이 화면 밖으로 잘리거나, 다른 것에 계속 가려지거나, 여러 명이 겹치는 장면. 영상에 안 나온 주인공의 뒷모습은 모델의 추측입니다. 주인공이 몸을 돌리는 영상일수록 진짜 색이 많이 들어갑니다. 사람 얼굴은 어색할 수 있습니다.

### 모델 및 예제 라이선스

공개할 때는 직접 촬영했거나 공개 허가를 받은 자료를 사용하세요. 배경을 3D로 만드는 SHARP 모델(Apple Machine Learning Research Model License)은 비상업 연구에만 쓸 수 있고, ActionMeshV2(FAIR Noncommercial Research License)는 결과물도 상업적으로 쓸 수 없습니다. 그래서 `web/examples/`의 예시 세계도 비상업으로만 씁니다. [NUI-Spatial-Studio](https://github.com/dino0322/NUI-Spatial-Studio)의 코드를 재배포하기 전에는 원저작자의 허가 범위를 확인하세요. 이 프로젝트는 NUI의 코드를 담지 않고 설치할 때 그 저장소에서 받습니다(`laptop/patch_nui.py`에 고칠 자리를 찾는 몇 줄만 인용).

사진 한 장으로 만든 NUI의 `scene.ply`나 움직이는 GLB는 **내 3D 파일 놓기**로 바로 넣을 수 있습니다.

## Unreal

빈 레벨에서 Tools > Execute Python Script... → `unreal/import_valley.py`

축과 단위를 스크립트가 직접 재서 `review/axis-test-unreal.md`에 적고, 틀리면 멈춥니다. 통과하면 월드, 충돌, 문, PlayerStart, 조명을 놓습니다.
문 여닫기 블루프린트는 만들지 않습니다. `Tower_DoorLeaf`의 피벗이 힌지에 있으니 스크립트가 알려 주는 Yaw로 돌리면 됩니다.

## 다시 만들기

치수를 바꾸려면 `review/dimensions.csv`를 고치고 아래를 차례로 실행하세요. `door_height`만 바꾸면 전체가 비례합니다.

```bash
blender -b -P tools/build_greybox.py -- --no-render
```

```bash
blender -b -P tools/build_dressed.py
```

```bash
cd tools && npm install && node pack_web.mjs
```

| 폴더 | 내용 |
|---|---|
| `web/examples/` | 설치 없이 들어가 보는 완성된 예시 세계. `tools/pack_example.py`와 `tools/pack_hero.mjs`로 줄여 만든다. 원본 영상: 라마는 Caminandes 2, 3 (© Blender Foundation, CC BY 4.0), 강아지와 닭은 The Daily Dweebs (© Blender Animation Studio, CC BY 4.0), 토끼와 새는 Big Buck Bunny (© Blender Foundation, CC BY 3.0). 설치 파일에는 앞의 세 편만 들어간다 |
| `web/` | 걸어 다니는 월드 (three.js). `js/physics.js` 이동과 충돌, `js/xr.js` VR, `js/story.js` 실과 베틀, `js/actors.js` 움직이는 객체 |
| `blender/` | `World.blend` 뼈대와 충돌, `WorldDressed.blend` 완성 월드, `AxisTest.blend` |
| `exports/` | `*_COL.glb` 충돌, `dressed/` 완성 월드, `actors/` 양 |
| `tools/` | 만드는 스크립트 |
| `studio/` | 영상으로 세계 만들기 서버와 단계별 코드 |
| `laptop/`, `unreal/` | 노트북 설치와 수리, Unreal용 |
| `review/` | 치수표, 자동 검사 결과, 화면 |
| `tests/` | 자동 테스트 |

**세계 만들기** 창에는 바로 써 볼 수 있는 예제 영상 8편과 사진 1장이 있습니다. 사진(아기 펭귄)은 Caminandes 3의 한 장면을 잘라 옆에 있던 라마를 지운 것입니다. 라마 두 편은 Caminandes 2, 3 (© Blender Foundation, CC BY 4.0), 강아지와 닭은 The Daily Dweebs (© Blender Animation Studio, CC BY 4.0), 토끼와 새는 Big Buck Bunny (© Blender Foundation, CC BY 3.0)에서 한 장면씩 잘랐고, 물고기는 직접 만들었습니다. `studio/triposplat/`은 TripoSplat의 코드(MIT, 같은 폴더의 LICENSE)를 그대로 담은 것입니다.

## 이어서 작업하기

| 고치고 싶은 것 | 볼 곳 |
|---|---|
| 화면 모양과 버튼 | `web/index.html`, `web/style.css`, `web/js/ui.js` |
| 걷기, 벽, 조작 | `web/js/physics.js`, `web/js/main.js`, 둘레까지의 거리 `web/js/around.js` |
| 화면 밖 풍경 그리기 | `studio/step2_paint.py` (장소와 분위기를 고르는 `describe`, 그림을 고르는 `main`) |
| 사방을 3D로 잇기 | `studio/step2_around.py`, 기둥과 가지 다듬기 `studio/clean.py` |
| 주인공 | `studio/step3_splat.py`, `studio/step4_move.py`, `studio/step4_dress.py` |
| 만드는 순서와 실패했을 때의 대안 | `studio/server.py`의 `build` |

한 단계만 다시 돌리는 방법은 `studio/HANDOFF.md`에 있습니다.

모델 없이 도는 시험입니다(numpy, scipy, opencv-python 필요).

```bash
python3 tests/test_clean.py
```

서버 시험은 모델 대신 쓸 대역 폴더를 먼저 만듭니다. 이어서 돌릴 명령은 그 파일 맨 위에 적혀 있습니다.

```bash
python3 tests/make_fake.py ~/valley-fake
```

**아직 약한 곳:** 눈밭의 흐린 말뚝처럼 배경과 색이 비슷한 가는 것은 옆으로 걸어가면 기울어 보입니다. 그려 넣은 마루의 줄은 멀리 걸어가면 조금 휩니다. 예시 세계는 큰 중간 파일(세계마다 수백 MB) 없이 완성본만 담겨 있어, 예시를 바꾸려면 노트북에서 `예제영상/`으로 다시 만든 뒤 `tools/pack_example.py`로 줄여야 합니다.

## 확인한 것과 안 한 것

| 확인함 | 확인 안 함 |
|---|---|
| 영상 → 세계 전 과정: 직접 만든 물고기 영상과 실제 애니메이션(Big Buck Bunny, Blender 재단, CC BY 3.0)의 새, 토끼 장면을 진짜 모델로 CPU에서 끝까지 계산해 앱에서 들어가 봄 | 노트북 GPU에서 이 과정의 시간과 VRAM |
| 노트북과 같은 숫자 형식(float16, bfloat16)으로 SAM 2.1, TripoSG가 도는지 | 영화마다 달라지는 품질 |
| 주인공 고르기: 실제 영상 세 장면에서 부리, 발, 팔, 셔츠, 머리 등 9곳을 한 번씩 눌러 모두 전체가 잡힘. 자동 고르기는 영상 11편의 장면 20개로 비교(새, 토끼, 물고기, 강아지, 사람이 맞게 잡힘). 비슷한 색끼리 이어진 컷, 검은 띠와 자막, 휴대폰의 들쭉날쭉한 프레임 | 여러 명이 겹치는 장면 |
| 앞을 보는 주인공의 얼굴이 앞에, 등은 등에 칠해지는지 (면 방향 시험 `tests/test_shape.py`) | |
| 색 점 주인공: 토끼를 진짜 TripoSplat으로 CPU에서 끝까지 계산해 옆과 뒤까지 확인. 색을 아는 가짜 물고기로 보인 쪽 색, 반대쪽 무늬, 움직임이 맞는지 (`tests/test_dress.py`) | 노트북 GPU에서 TripoSplat의 시간과 VRAM |
| 화면 밖 풍경: 진짜 모델로 CPU에서 그려 앞뒤 옆을 돌아봄. 그림이 갈라지거나, 없던 동물이 끼어들거나, 영상 속 장소와 동떨어지면 버리는지, 하늘에 적힌 가짜 글자를 지우는지, 모델이 없거나 실패해도 끝까지 가는지 (`tests/test_paint.py`), 방향마다 다른 거리를 맞추는지, 발밑이 가까운 눈둑이거나 얼음에 하늘이 비쳐도 절벽이나 구덩이가 안 생기는지 (`tests/test_around.py`), 휘거나 누운 말뚝을 세우고 바닥의 줄무늬는 그대로 두는지 (`tests/test_clean.py`), 몸의 구멍을 막는지 (`tests/test_front.py`) | 노트북 GPU에서 이 단계들의 시간과 VRAM |
| 사진: 아기 펭귄 사진과, 얼굴만 크게 찍힌 진짜 고양이 사진을 진짜 모델로 처음부터 끝까지 만들어 들어가 봄(고양이는 찍힌 얼굴만 3D가 됨). 휴대폰 세로 영상은 배경과 사방 풍경까지. 진짜 사진, 3D 애니메이션, 그림을 가르는 시험은 24장을 모두 맞힘 | 사람 사진의 품질 |
| 파일 형식 35가지(HEVC 4K, 돌려 찍은 아이폰 영상, AVI, WMV, FLV, 움직이는 GIF, HEIC, AVIF, TIFF, 투명한 PNG 등)를 열어 봄. 깨진 파일, 빈 파일, 소리만 있는 파일은 이유를 알려 줌. 그중 19가지는 진짜 모델로 주인공을 찾는 데까지 돌려 봄 | |
| 노트북(RTX 5070 8GB): ActionMeshV2 예제 성공(7,389 MiB), NUI의 SHARP 단계 통과 | 실제 VR 헤드셋, 화면 속도 |
| 세계 안에서 걷기: 예시 세 곳에서 12방향으로 끝까지 걸어, 언덕이나 벽이나 땅을 뚫지 않고 그 앞에서 멈추는지 (`tests/walls.cjs`) | |
| 월드 자동 플레이(입구 → 실 5개 → 탑 → 베틀 → 복귀), 무작위로 약 400 km 뛰기, VR 에뮬레이터 | Unreal 에디터에서의 실제 실행 |
| 서버: 메모리 부족 뒤 자동 재시도, 멈춤, 이어서 하기, 만드는 중에 창 닫기나 강제 종료, 외부 사이트 차단, 새 단계가 실패했을 때 예전 방식으로 완성, 예전 세계의 주인공만 새로 만들기 | |
| 자동 시험: 대역 모델로 성공, 메모리 부족, 중간에 멈춤, 다시 시작까지 화면 전체를 돌려 봄 | 노트북에서 진짜 모델로 돌린 자동 시험 |
