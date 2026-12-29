"""Weaver's Valley -> Unreal Engine 5 (Editor Python).

준비: Plugins에서 "Python Editor Script Plugin"과 "Interchange" 켜기 -> 새 빈 레벨(Empty Level) 열기
실행: Tools > Execute Python Script... > 이 파일

하는 일
 1. AxisTest.glb를 가져와 설계 v2의 축, 단위 테스트를 자동 측정한다 (높이 210cm, 축 방향, 문 피벗).
    결과는 review/axis-test-unreal.md. 단위나 피벗이 틀리면 여기서 멈춘다.
 2. 완성 월드(exports/dressed)와 충돌(exports/*_COL)을 가져와 원점에 놓는다.
    보이는 메시 = NoCollision, 충돌 메시 = 숨김 + BlockAll + Use Complex As Simple.
 3. 문짝은 힌지 위치에 Movable로, PlayerStart는 마을 입구에 놓는다. 조명과 안개를 추가한다.

주의: 이 스크립트는 Unreal이 없는 환경에서 작성했다. 계산 부분만 모의 테스트했고 실제 에디터 실행은 아직이다.
"""
import json
import os

import unreal

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEST = "/Game/WeaversValley"


# ---------- pure logic (tested in tests/test_unreal_logic.py)

def axis_from_bounds(lo, hi):
    """Arrow mesh starts at its own origin and is 1 m long: which Unreal axis does it point along?"""
    best = max(((abs(v), i, 1 if v > 0 else -1) for b in (lo, hi) for i, v in enumerate(b)))
    v = [0, 0, 0]
    v[best[1]] = best[2]
    return tuple(v), best[0]


def judge(bounds):
    """bounds: {name: (lo, hi)} in cm. Returns (mapping, report rows, ok)."""
    rows, ok = [], True

    def row(what, expect, got, good):
        nonlocal ok
        ok &= good
        rows.append((what, expect, got, good))

    lo, hi = bounds["AxisTest_RefBar_DoorHeight"]
    h = max(b - a for a, b in zip(lo, hi))
    row("기준 막대 높이", "210 cm", f"{h:.1f} cm", abs(h - 210) < 1)
    m = {}
    for a in "XYZ":
        m[a], length = axis_from_bounds(*bounds[f"AxisTest_Arrow_Blender_Pos{a}"])
        row(f"Blender +{a} 방향", "+Z" if a == "Z" else "기록", "%s%s (%.0f cm)" % ("+" if sum(m[a]) > 0 else "-", "XYZ"[[abs(v) for v in m[a]].index(1)], length),
            abs(length - 100) < 2 and (a != "Z" or m[a] == (0, 0, 1)))
    used = sorted([abs(v) for v in m[a]].index(1) for a in "XYZ")
    row("세 축이 서로 다름", "예", "예" if used == [0, 1, 2] else "아니오", used == [0, 1, 2])
    lo, hi = bounds["AxisTest_DoorLeaf"]
    x = [abs(v) for v in m["X"]].index(1)
    near, far = sorted((abs(lo[x]), abs(hi[x])))
    row("문짝 피벗이 힌지 모서리에 있음", "0 / 104 cm", f"{near:.1f} / {far:.1f} cm", near < 1 and abs(far - 104) < 2)
    return m, rows, ok


def to_unreal(m, p):
    """Blender metres -> Unreal centimetres with the measured axis mapping."""
    return tuple(100 * sum(p[k] * m[a][i] for k, a in enumerate("XYZ")) for i in range(3))


def yaw_toward(m, d):
    import math
    v = to_unreal(m, d)
    return math.degrees(math.atan2(v[1], v[0]))


def open_yaw_sign(m):
    """Blender +90 deg about +Z turns +X into +Y (door opens inward). Same turn as Unreal yaw (+X into +Y)?"""
    (ax, ay, _), (bx, by, _) = m["X"], m["Y"]
    return 1 if ax * by - ay * bx > 0 else -1


# ---------- editor side

def import_glb(path, folder):
    if not os.path.exists(path):
        raise RuntimeError("파일이 없습니다: " + path)
    t = unreal.AssetImportTask()
    t.filename, t.destination_path = path, folder
    t.automated, t.replace_existing, t.save = True, True, True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([t])
    out = {}
    for a in unreal.EditorAssetLibrary.list_assets(folder, recursive=True):
        o = unreal.EditorAssetLibrary.load_asset(a)
        if isinstance(o, unreal.StaticMesh):
            out[o.get_name()] = o
    if not out:
        raise RuntimeError("스태틱 메시를 가져오지 못했습니다. Interchange 플러그인을 켰는지 확인하세요: " + path)
    return out


def bounds_cm(mesh):
    b = mesh.get_bounding_box()
    return (b.min.x, b.min.y, b.min.z), (b.max.x, b.max.y, b.max.z)


def find(meshes, name):
    hit = [m for n, m in meshes.items() if n == name or n.endswith(name) or n.startswith(name)]
    if not hit:
        raise RuntimeError(f"'{name}' 메시가 없습니다. 가져오기 설정에서 Combine Static Meshes를 끄고 다시 실행하세요. 가져온 이름: {sorted(meshes)[:8]}")
    return hit[0]


def spawn(cls, loc=(0, 0, 0), yaw=0.0, label=None):
    s = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    a = s.spawn_actor_from_class(cls, unreal.Vector(*loc), unreal.Rotator(roll=0, pitch=0, yaw=yaw))
    if label:
        a.set_actor_label(label)
    return a


def place(mesh, loc=(0, 0, 0), label=None):
    a = spawn(unreal.StaticMeshActor, loc, 0, label or mesh.get_name())
    a.static_mesh_component.set_static_mesh(mesh)
    return a


def main():
    names = ["AxisTest_RefBar_DoorHeight", "AxisTest_DoorLeaf"] + [f"AxisTest_Arrow_Blender_Pos{a}" for a in "XYZ"]
    test = import_glb(os.path.join(ROOT, "exports", "AxisTest.glb"), DEST + "/AxisTest")
    m, rows, ok = judge({n: bounds_cm(find(test, n)) for n in names})
    sign = open_yaw_sign(m)
    with open(os.path.join(ROOT, "review", "axis-test-unreal.md"), "w", encoding="utf-8") as f:
        f.write(f"# 축, 단위 테스트: Unreal 측정값\n\nUnreal {unreal.SystemLibrary.get_engine_version()}에서 자동 측정\n\n| 항목 | 기대 | 측정 | 판정 |\n|---|---|---|---|\n")
        f.writelines(f"| {a} | {b} | {c} | {'OK' if g else 'X'} |\n" for a, b, c, g in rows)
        f.write(f"\n문이 탑 안쪽으로 열리는 Yaw: {sign * 90:+d}° (측정한 축에서 계산, 레벨에서 눈으로 한 번 확인)\n")
    for r in rows:
        unreal.log(("OK  " if r[3] else "X   ") + " | ".join(r[:3]))
    if not ok:
        raise RuntimeError("축, 단위 테스트가 통과하지 않아 멈췄습니다. review/axis-test-unreal.md를 보세요.")

    L = json.load(open(os.path.join(ROOT, "web", "data", "layout.json"), encoding="utf-8"))
    hinge = to_unreal(m, L["hinge"])
    as_simple = unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE
    # separate-pivot objects: everything else is modelled around the shared world origin
    pivots = {"Tower_DoorLeaf": hinge}
    pivots.update({k: to_unreal(m, v) for k, v in L.get("pivots", {}).items()})
    for zone in ("Village", "Forest", "Tower", "Vista"):
        for n, mesh in import_glb(os.path.join(ROOT, "exports", "dressed", zone + ".glb"), f"{DEST}/{zone}").items():
            loc = next((v for k, v in pivots.items() if k in n), (0, 0, 0))
            a = place(mesh, loc)
            c = a.static_mesh_component
            c.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
            if "Tower_DoorLeaf" in n:
                c.set_mobility(unreal.ComponentMobility.MOVABLE)
                a.set_actor_label("Tower_DoorLeaf")
                mesh.get_editor_property("body_setup").set_editor_property("collision_trace_flag", as_simple)
                c.set_collision_profile_name("BlockAllDynamic")
    for zone in ("Village", "Forest", "Tower"):
        for n, mesh in import_glb(os.path.join(ROOT, "exports", zone + "_COL.glb"), f"{DEST}/{zone}_COL").items():
            if "DoorLeaf" in n:
                continue  # the visible leaf carries its own collision so it moves with the door
            mesh.get_editor_property("body_setup").set_editor_property("collision_trace_flag", as_simple)
            a = place(mesh)
            a.set_folder_path("Collision")
            a.set_actor_hidden_in_game(True)
            a.static_mesh_component.set_collision_profile_name("BlockAll")
    s = to_unreal(m, L["start"])
    spawn(unreal.PlayerStart, (s[0], s[1], s[2] + 100), yaw_toward(m, (0, 1, 0)), "PlayerStart_VillageGate")
    sun = spawn(unreal.DirectionalLight, (0, 0, 3000), 0, "Sun")
    sun.set_actor_rotation(unreal.Rotator(roll=0, pitch=-35, yaw=yaw_toward(m, (.62, .35, 0))), False)
    sun.light_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    spawn(unreal.SkyAtmosphere, label="SkyAtmosphere")
    sky = spawn(unreal.SkyLight, (0, 0, 2000), 0, "SkyLight")
    sky.light_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    sky.light_component.set_editor_property("real_time_capture", True)
    spawn(unreal.ExponentialHeightFog, label="Fog")
    unreal.log(f"완료. Play를 누르면 마을 입구에서 시작합니다. 문은 Yaw {sign * 90:+d}°로 돌리면 안쪽으로 열립니다.")


if __name__ == "__main__":
    main()
