# Frame to World · 영상에서 걸을 수 있는 3D 월드까지

2026년 12월 31일 개발판 · [실행과 조작](../README.md) · [세 장소를 왕복하는 플레이 영상 39초](renders/mesh-three-stops.mp4) · [초기 로딩 측정](frame-walk.md)

영상 속 바위를 왼쪽으로 돌아 뒤에서 바라보고, 울타리와 바위 사이로 난 비탈을 걸어 올라갈 수 있다. 길을 따라 계속 걸으면 다음 장소가 이어진다. 이 기능을 직접 만들고 시험하려면 **로컬 스튜디오**를 사용한다.

![숲 옆 들판에서 비탈을 올라 원래 촬영 방향을 돌아본 플레이 화면](screens/mesh-woodland-overlook.jpg)

## 먼저 걸어 보기

1. [설치 안내](../README.md#노트북에-설치하기)에 따라 모델을 준비하고 저장소 루트에서 `python3 studio/server.py`를 실행한다. [로컬 스튜디오](http://localhost:8080)에서 **세계 만들기 → 영상이나 사진 고르기 → 장면별로 자동 연결**을 선택한다. 영상에 따라 서로 다른 구간을 시간순으로 최대 네 곳 고른다.
2. 완성된 세계를 열고 `W A S D`로 이동한다. `Shift`를 누르면 달리고 `V`로 1인칭과 3인칭을 바꾼다. 휴대폰은 왼쪽을 끌어 걷고 오른쪽을 끌어 주위를 본다. `M`으로 지도를 열어 옆길을 확인한다.
3. 라마의 울타리처럼 바위를 찾은 장소에서는 바위 앞에서 왼쪽으로 비켜 뒤로 돌아간다. `I` → **원본과 3D 겹쳐 보기**에서 촬영 위치별로 비교한다. 걷던 자리로 돌아와 길을 따라 경계를 건넌 뒤 뒤돌아 같은 길로 돌아온다.

| 앞에서 본 바위 | 옆을 지나며 | 돌아본 뒷면 |
| --- | --- | --- |
| ![바위 앞면](screens/mesh-flank-front.jpg) | ![옆면과 높이](screens/mesh-flank-side.jpg) | ![뒤쪽 형상](screens/mesh-flank-rear.jpg) |

## 영상에서 읽는 부분과 새로 만드는 부분

- **관측과 추정** · 기준 프레임과 다른 두 프레임에서 같은 점을 추적한다. 움직이는 동물과 가려진 부분을 빼고 두 시점 쌍에서 깊이가 일치하는 곳을 사용한다. 시차가 부족하면 단일 화면의 깊이와 지면 투영에 의존한다.
- **메시와 충돌** · 지형, 바위, 울타리, 나무와 마당 구조물을 같은 좌표계에 놓는다. 바위의 앞면·옆선·윗면은 관측 근거에 맞추고 가려진 뒷면과 두께는 추정한다. 지면 삼각형을 따라 여행자의 발과 카메라 높이를 맞춘다.
- **화면 밖** · 다른 프레임에만 보이는 지면을 우선 반영한다. 끝까지 보이지 않는 풍경은 주변 색과 실루엣을 참고해 확장한다. 새로 만든 능선, 뒷길, 이웃 장소 사이의 길은 실제 촬영지의 거리와 배치를 보장하지 않는다.
- **이동과 로딩** · 이웃 지형을 미리 준비하고, 먼저 걸을 수 있도록 무거운 배경과 캐릭터 자료를 나눠 불러온다. 가방을 멘 여행자가 플레이어다. 영상에서 분리한 동물은 가까이에서 `E`를 눌러 동행할 수 있다.

![같은 촬영 위치의 영상과 메시를 겹쳐 비교하는 화면](screens/mesh-bed-middle.jpg)

분홍 마름모는 바위 옆 낮은 지형의 추정 높이와 실제 보행면이다. 하늘색은 바위 옆선, 금색은 윗면, 민트색은 밑동을 표시한다.

## 브라우저에서 확인한 결과

| 확인한 항목 | 결과와 해석 |
| --- | --- |
| 영상 한 편에서 만든 세 장소 | 얼음 호수 → 마당 → 들판을 양방향으로 순회했다. 경계를 6번 지나는 6,642프레임에서 로딩 대기, 여행자 숨김, 주인공 누락이 없었다. |
| 다섯 장소 연결 | 순서를 따로 지정한 시험 경로에서 약 240m를 걷고 경계를 10번 통과했다. 한 번에 네 곳까지 고르는 자동 분할과 별도로 확인했다. |
| 바위 옆선 | 추정에 사용하지 않은 여섯 화면의 101개 가로선에서 경계 오차 평균이 0.91px에서 0.56px로 줄었다. 일부 행에는 최대 약 6px 차이가 남았다. |
| 낮은 지형과 발바닥 | 맞춤에 쓴 8곳에서 추정 높이와 보행면 차이가 평균 112.1mm에서 11.6mm로 줄었다. 15·30fps 터치 주행에서 접지한 발과 메시를 808번 대조했고 1mm 넘는 미끄러짐은 없었다. 이 수치는 게임 내부 정합성을 나타낸다. |
| 첫 이동 가능 시간 | 초기 라마 예제에서 5.14초에서 2.21초로 줄었다. 캐시를 비운 정적 웹 서버 시험의 중앙값이다. [네트워크 조건과 측정 범위](frame-walk.md#장면을-여는-시간)를 참고한다. |

| 낮은 지형 밟기 | 뒤돌기 | 이웃 마당 도착 | 숲길로 복귀 |
| --- | --- | --- | --- |
| ![바위와 울타리 사이](screens/mesh-bed-top.jpg) | ![몸을 돌려 본 바위](screens/mesh-bed-back.jpg) | ![이웃 마당](screens/mesh-bed-next.jpg) | ![다시 오르막으로](screens/mesh-bed-climb.jpg) |

**게시 전 재검증** · Python 검사 8개와 Chromium 검사 5개가 통과했다. 바위 둘레를 돌고 마당에서 돌아온 1,237프레임과 숲 옆길에서 마당을 왕복한 1,385프레임에서 로딩 대기나 여행자 숨김이 없었다. 이때 사용한 저장 월드는 로컬에 보관한다.

**남은 한계** · 시차가 작거나 풀이 경계를 가리면 구조물의 깊이를 정확히 분리하기 어렵다. 카메라에 보이지 않은 뒷면의 모양과 재질은 추정치다. 낮은 프레임률에서 전력으로 달리면 공중에 든 발이 한 번에 크게 이동할 수 있다. 결과는 저장소의 예제와 로컬에서 합성한 시험 월드 기준이다.

## 코드와 재현

| 작업 | 주요 파일 |
| --- | --- |
| 장면 선택과 순서 저장 | [chapters.py](../studio/chapters.py) · [server.py](../studio/server.py) |
| 여러 프레임의 깊이와 지형 | [multiview.py](../studio/multiview.py) · [landform.py](../studio/landform.py) · [reveal.py](../studio/reveal.py) |
| 바위 단면과 낮은 지형 | [rock_surface.py](../studio/rock_surface.py) · [rock_flank.py](../studio/rock_flank.py) · [stone_bed.py](../studio/stone_bed.py) |
| 연속 보행과 카메라 | [landscape.js](../web/js/landscape.js) · [terrain.js](../web/js/terrain.js) · [physics.js](../web/js/physics.js) |
| 여행자와 동물 접지 | [traveler.js](../web/js/traveler.js) · [footing.js](../web/js/footing.js) · [footlock.py](../studio/footlock.py) |
| 지도와 원본 비교 | [walkmap.js](../web/js/walkmap.js) · [compare.js](../web/js/compare.js) |

스튜디오의 Python 환경에서 다음 검사는 생성 모델을 실행하지 않고 합성 입력과 임시 폴더를 사용한다.

```bash
for name in multiview landform journey outcrop rock_surface rock_flank stone_bed mesh_cache
do
  python3 "tests/test_$name.py" || exit 1
done
```

브라우저 검사는 Node.js, Playwright, Chromium과 해당 장면을 합성한 로컬 스튜디오가 필요하다. [바위 한 바퀴](../tests/mesh_outcrop.cjs), [낮은 지형 걷기](../tests/mesh_stone_bed.cjs), [옆길과 이웃 장소 왕복](../tests/mesh_descent.cjs)에 쓰는 `WORLD` 값은 로컬 주소의 `#local-` 뒤에 있는 ID다. 예제 파일을 단순히 여는 정적 서버에서는 이 검사를 실행할 수 없다.

## 시연 영상과 출처

[라마와 강아지의 길 37초](renders/mesh-walk.mp4) · [세 장소 왕복 39초](renders/mesh-three-stops.mp4) · [마당 물체 뒤로 돌아보기 22초](renders/mesh-yard-object.mp4)

세 영상은 개발 중 Chromium에서 직접 조작해 녹화한 무음 기록이다. 화면과 영상에는 저장소 예제의 일부를 3D로 변환한 결과가 포함된다. *Caminandes 2: Gran Dillama*, *Caminandes 3: Llamigos* © Blender Foundation, *The Daily Dweebs* © Blender Animation Studio는 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), *Big Buck Bunny* © Blender Foundation은 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)이다.
