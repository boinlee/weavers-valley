# GLB 내보내기 검사 (Blender → glTF)

`tools/check_glb.py`가 내보낸 GLB를 직접 읽어 확인한 결과입니다. Unreal로 가져온 뒤의 결과는 `axis-test.md`에 기록합니다.

## AxisTest.glb (0단계 변환 테스트 자산)

| 항목 | 기대값 (glTF) | GLB에서 읽은 값 | 판정 |
|---|---|---|---|
| 기준 막대 높이 (glTF +Y) | 2.100 m | 2.100 m | OK |
| 기준 막대 바닥 | Y = 0 | Y = 0.000 | OK |
| extras.expected_unreal_cm | 210.0 | 210.0 | OK |
| 화살표 끝: Blender +X | (1, 0, 0) | (1.0, 0.0, -0.0) | OK |
| 화살표 끝: Blender +Y (탑 쪽) | (0, 0, -1) | (0.0, 0.0, -1.0) | OK |
| 화살표 끝: Blender +Z (위) | (0, 1, 0) | (0.0, 1.0, -0.0) | OK |
| 문짝 노드 위치 = 힌지 (Blender (-0.52, 0, 0)) | [-0.52, 0.0, -0.0] | [-0.52, 0, 0] | OK |
| 문짝 높이 (문틀 겹침 포함) | 2.110 m | 2.110 m | OK |
| 문 열림 애니메이션 회전축 | (0, 1, 0) = glTF +Y (= Blender +Z) | (0.0, 1.0, -0.0) | OK |
| 문 열림 각도 (마지막 키) | +90° | +90.0° (1.25 s) | OK |
| 열린 문 끝 방향 | glTF -Z (= Blender +Y, 탑 안쪽) | (-0.00, 0, -1.04) | OK |

생성기: Khronos glTF Blender I/O v5.3.43

## 구역 GLB (보이는 메시 / 충돌 분리)

| 파일 | 노드 | UCX_ 이름 | extras(zone/role) | 판정 |
|---|---|---|---|---|
| Forest.glb | 30 | 0 | ['visual'] | OK |
| Forest_COL.glb | 34 | 34 | ['collision'] | OK |
| Tower.glb | 64 | 0 | ['visual'] | OK |
| Tower_COL.glb | 121 | 121 | ['collision'] | OK |
| Village.glb | 41 | 0 | ['visual'] | OK |
| Village_COL.glb | 24 | 24 | ['collision'] | OK |
| Vista.glb | 1 | 0 | ['visual'] | OK |

문짝과 문짝 충돌체의 피벗(glTF translation): [6.480000019073486, 5.199999809265137, -60.54777526855469] / [6.480000019073486, 5.199999809265137, -60.54777526855469] → 일치

## 결과: 통과
