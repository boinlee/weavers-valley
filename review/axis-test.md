# 축·단위 변환 테스트 기록 (설계 v2 §3, 개발 순서 0)

테스트 자산: `blender/AxisTest.blend` → `exports/AxisTest.glb`
통과 전에는 본 자산(정밀 탑 등)을 만들지 않는다.

## 테스트 자산 구성

| 오브젝트 | 내용 |
|---|---|
| `AxisTest_DoorLeaf` | 문짝 1개. 오브젝트 원점 = 경첩선(문턱 높이). +Z축 회전 +90° = 문 열림. 0→90° 애니메이션 포함(1~30프레임) |
| `AxisTest_RefBar_DoorHeight` | 정확히 문 높이(2.1 m) 막대. extras에 `expected_unreal_cm = 210` |
| `AxisTest_Arrow_Blender_PosX/PosY/PosZ` | 1 m 화살표. 빨강 = Blender +X, 초록 = Blender +Y(다리→탑 방향), 파랑 = Blender +Z(위) |
| `AxisTest_Floor_1m_Grid` | 4 x 4 m 바닥판 |

## 1. Blender → GLB (확인 완료, `tools/check_glb.py`)

| 항목 | 결과 |
|---|---|
| 단위 | 1 Blender unit = 1 m 그대로 (기준 막대 2.100 m) |
| 축 | Blender (x, y, z) → glTF (x, z, −y). Blender +Y(탑 쪽) = glTF −Z, Blender +Z(위) = glTF +Y |
| 경첩 | 문짝 노드 translation = 경첩 위치. 메시 정점은 경첩 기준 로컬 좌표 → 피벗 보존 |
| 열림 | 회전축 glTF +Y(= Blender +Z), +90°, 문 끝이 glTF −Z(= 탑 안쪽)로 이동 |

자세한 수치: `review/glb-check.md`

## 2. GLB → Unreal (아직 미실행: Unreal에서 직접 확인 후 기입)

> `unreal/import_valley.py`를 실행하면 ①~④를 자동으로 재서 `axis-test-unreal.md`에 적습니다. 아래 표는 손으로 확인할 때만 쓰세요.

가져오기: 콘텐츠 브라우저에 `AxisTest.glb` 드래그(또는 Import). 레벨에 원점(0,0,0)으로 배치.
사용한 Unreal 버전 / 가져오기 방식: ______________________

| # | 확인 항목 | 기대값 | Unreal 실제값 | 통과 |
|---|---|---|---|---|
| ① | cm 환산: `RefBar_DoorHeight` 바운드 높이 | 210 cm | | ☐ |
| ① | 문짝 바운드 높이 (문틀 겹침 포함) | 211 cm | | ☐ |
| ② | 초록 화살표(Blender +Y = 탑 쪽)가 가리키는 Unreal 축 | 기록 | | ☐ |
| ② | 빨강 화살표(Blender +X)가 가리키는 Unreal 축 | 기록 | | ☐ |
| ② | 파랑 화살표(Blender +Z)가 Unreal +Z(위)인가 | +Z | | ☐ |
| ③ | 문짝 메시의 피벗이 경첩선(문 한쪽 세로 모서리, 문턱 높이)에 있는가 | 예 | | ☐ |
| ③ | 문짝을 Yaw로 돌렸을 때 경첩 모서리가 제자리에 있는가 | 예 | | ☐ |
| ④ | 문이 초록 화살표 쪽(탑 안쪽)으로 열리는 Yaw 부호 | 기록 (+90 또는 −90) | | ☐ |

④ 참고: Unreal은 왼손 좌표계라 Blender의 +90°(Z축)가 Unreal Yaw +90°와 같은 방향이라는 보장이 없다.
부호를 여기서 확정하고, 이후 문 블루프린트는 이 값을 쓴다.

## 3. 확정된 축 매핑 (위 ② 결과로 채움)

| Blender | Unreal |
|---|---|
| +X | |
| +Y (다리 → 탑) | |
| +Z (위) | +Z (예상) |
| 1 m | 100 cm |

이 표가 채워지면 `review/bookmarks.csv`의 Unreal 위치/회전 열을 이 매핑으로 변환해 기입한다.
