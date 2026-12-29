"""Read exported GLBs (no Blender needed) and check axis/unit conversion.

    python tools/check_glb.py            -> prints a report, writes review/glb-check.md

glTF is +Y up, metres, right-handed, "front" = +Z. The Blender exporter (export_yup)
maps Blender (x, y, z) -> glTF (x, z, -y). So:
    Blender +Z (up)            -> glTF +Y
    Blender +Y (toward tower)  -> glTF -Z
    rotation about Blender +Z  -> rotation about glTF +Y (same sign; the mapping is a proper rotation)
"""
import json
import math
import os
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPORTS = os.path.join(ROOT, "exports")
CT = {5126: ("f", 4), 5123: ("H", 2), 5125: ("I", 4), 5121: ("B", 1)}
NC = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}


def load(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, ver, _ = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and ver == 2, path
    off = 12
    js, binc = None, b""
    while off < len(data):
        ln, typ = struct.unpack_from("<I4s", data, off)
        chunk = data[off + 8: off + 8 + ln]
        if typ == b"JSON":
            js = json.loads(chunk)
        elif typ == b"BIN\x00":
            binc = chunk
        off += 8 + ln
    return js, binc


def accessor(js, binc, i):
    a = js["accessors"][i]
    bv = js["bufferViews"][a["bufferView"]]
    fmt, size = CT[a["componentType"]]
    n = NC[a["type"]]
    stride = bv.get("byteStride", size * n)
    base = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    return [struct.unpack_from("<" + fmt * n, binc, base + k * stride) for k in range(a["count"])]


def node_world_bounds(js, node):
    """Bounds of a node's mesh in glTF world space (nodes here are roots, no scale)."""
    mesh = js["meshes"][node["mesh"]]
    mn, mx = [1e9] * 3, [-1e9] * 3
    for prim in mesh["primitives"]:
        a = js["accessors"][prim["attributes"]["POSITION"]]
        for k in range(3):
            mn[k] = min(mn[k], a["min"][k])
            mx[k] = max(mx[k], a["max"][k])
    t = node.get("translation", [0, 0, 0])
    q = node.get("rotation", [0, 0, 0, 1])
    if any(abs(v) > 1e-6 for v in q[:3]):
        return None  # rotated root: skip (not used for static test geometry)
    return [mn[k] + t[k] for k in range(3)], [mx[k] + t[k] for k in range(3)]


def b2g(v):
    x, y, z = v
    return (x, z, -y)


def check_axis_test(lines):
    js, binc = load(os.path.join(EXPORTS, "AxisTest.glb"))
    nodes = {n["name"]: n for n in js["nodes"]}
    ok_all = True

    def row(item, expect, got, ok):
        nonlocal ok_all
        ok_all &= ok
        lines.append(f"| {item} | {expect} | {got} | {'OK' if ok else 'X'} |")

    lines.append("| 항목 | 기대값 (glTF) | GLB에서 읽은 값 | 판정 |\n|---|---|---|---|")
    bar = nodes["AxisTest_RefBar_DoorHeight"]
    mn, mx = node_world_bounds(js, bar)
    h = mx[1] - mn[1]
    row("기준 막대 높이 (glTF +Y)", "2.100 m", f"{h:.3f} m", abs(h - 2.1) < 1e-3)
    row("기준 막대 바닥", "Y = 0", f"Y = {mn[1]:.3f}", abs(mn[1]) < 1e-3)
    extras = bar.get("extras", {})
    row("extras.expected_unreal_cm", "210.0", str(extras.get("expected_unreal_cm")), extras.get("expected_unreal_cm") == 210.0)
    for axis, b_dir in (("X", (1, 0, 0)), ("Y", (0, 1, 0)), ("Z", (0, 0, 1))):
        n = nodes[f"AxisTest_Arrow_Blender_Pos{axis}"]
        mesh = js["meshes"][n["mesh"]]
        pts = accessor(js, binc, mesh["primitives"][0]["attributes"]["POSITION"])
        tip = max(pts, key=lambda p: p[0] * p[0] + p[1] * p[1] + p[2] * p[2])
        exp = b2g(b_dir)
        got = tuple(round(c, 3) for c in tip)
        good = all(abs(got[k] - exp[k]) < 1e-3 for k in range(3))
        name = {"X": "Blender +X", "Y": "Blender +Y (탑 쪽)", "Z": "Blender +Z (위)"}[axis]
        row(f"화살표 끝: {name}", str(exp), str(got), good)
    leaf = nodes["AxisTest_DoorLeaf"]
    t = [round(v, 4) for v in leaf.get("translation", [0, 0, 0])]
    row("문짝 노드 위치 = 힌지 (Blender (-0.52, 0, 0))", "[-0.52, 0.0, -0.0]", str(t), abs(t[0] + 0.52) < 1e-3 and abs(t[1]) < 1e-6 and abs(t[2]) < 1e-6)
    mn_l, mx_l = node_world_bounds(js, leaf)
    row("문짝 높이 (문틀 겹침 포함)", "2.110 m", f"{mx_l[1] - mn_l[1]:.3f} m", abs(mx_l[1] - mn_l[1] - 2.1) < 0.011)
    anim = js.get("animations", [])
    rot_ch = [(a, c) for a in anim for c in a["channels"]
              if js["nodes"][c["target"]["node"]]["name"] == "AxisTest_DoorLeaf" and c["target"]["path"] == "rotation"]
    if rot_ch:
        a, c = rot_ch[0]
        smp = a["samplers"][c["sampler"]]
        times = accessor(js, binc, smp["input"])
        qs = accessor(js, binc, smp["output"])
        qe = qs[-1]
        axis_len = math.sqrt(sum(v * v for v in qe[:3]))
        ang = math.degrees(2 * math.atan2(axis_len, qe[3]))
        ax = tuple(round(v / axis_len, 3) for v in qe[:3]) if axis_len > 1e-9 else (0, 0, 0)
        row("문 열림 애니메이션 회전축", "(0, 1, 0) = glTF +Y (= Blender +Z)", str(ax), ax == (0.0, 1.0, 0.0))
        row("문 열림 각도 (마지막 키)", "+90°", f"{ang:+.1f}° ({times[-1][0]:.2f} s)", abs(ang - 90) < 0.1)
        # where does the free edge of the leaf go? Blender +Y (inward) == glTF -Z
        w = 1.04
        half = math.radians(ang) / 2
        # rotate (w, 0, 0) about +Y by ang: x' = w cos, z' = -w sin
        tip = (w * math.cos(2 * half), 0, -w * math.sin(2 * half))
        row("열린 문 끝 방향", "glTF -Z (= Blender +Y, 탑 안쪽)", f"({tip[0]:.2f}, 0, {tip[2]:.2f})", tip[2] < -1.0)
    else:
        row("문 열림 애니메이션", "있음", "없음", False)
    unit = js["asset"].get("generator", "")
    lines.append(f"\n생성기: {unit}")
    return ok_all


def check_world(lines):
    lines.append("| 파일 | 노드 | UCX_ 이름 | extras(zone/role) | 판정 |\n|---|---|---|---|---|")
    ok_all = True
    pairs = {}
    for fn in sorted(os.listdir(EXPORTS)):
        if not fn.endswith(".glb") or fn == "AxisTest.glb":
            continue
        js, _ = load(os.path.join(EXPORTS, fn))
        names = [n["name"] for n in js["nodes"]]
        is_col = fn.endswith("_COL.glb")
        ucx = sum(n.startswith("UCX_") for n in names)
        roles = {n.get("extras", {}).get("role") for n in js["nodes"]}
        good = (ucx == len(names) and roles == {"collision"}) if is_col else (ucx == 0 and roles <= {"visual"})
        ok_all &= good
        lines.append(f"| {fn} | {len(names)} | {ucx} | {sorted(r for r in roles if r)} | {'OK' if good else 'X'} |")
        pairs[fn] = {n["name"]: n for n in js["nodes"]}
    # door leaf and its collision must share the hinge pivot
    leaf = pairs["Tower.glb"]["Tower_DoorLeaf"].get("translation")
    col = pairs["Tower_COL.glb"]["UCX_Tower_DoorLeaf_00"].get("translation")
    same = leaf == col
    ok_all &= same
    lines.append(f"\n문짝과 문짝 충돌체의 피벗(glTF translation): {leaf} / {col} → {'일치' if same else '불일치'}")
    return ok_all


def main():
    lines = ["# GLB 내보내기 검사 (Blender → glTF)\n",
             "`tools/check_glb.py`가 내보낸 GLB를 직접 읽어 확인한 결과입니다. "
             "Unreal로 가져온 뒤의 결과는 `axis-test.md`에 기록합니다.\n",
             "## AxisTest.glb (0단계 변환 테스트 자산)\n"]
    ok1 = check_axis_test(lines)
    lines.append("\n## 구역 GLB (보이는 메시 / 충돌 분리)\n")
    ok2 = check_world(lines)
    lines.append(f"\n## 결과: {'통과' if ok1 and ok2 else '문제 있음'}")
    text = "\n".join(lines) + "\n"
    with open(os.path.join(ROOT, "review", "glb-check.md"), "w", encoding="utf-8") as f:
        f.write(text)
    print(text)


main()
