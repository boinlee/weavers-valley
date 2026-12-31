"""5단계: 3D 공간 + 움직이는 주인공 -> world.json (영상 속 위치와 길을 3D로 옮긴다)
좌표는 three.js/glTF 기준: 사진을 찍은 눈이 원점, 앞이 -Z, 위가 +Y, 단위 m."""
import json, math, re, sys
from pathlib import Path

J = Path(sys.argv[1]); rd = lambda p: json.loads((J / p).read_text())
T, C, P = rd("track.json"), rd("scene/camera.json"), rd("place.json"); fit = rd("fit.json") if (J / "fit.json").exists() else None
k = C["width"] / T["width"]; f, W, H, Z0 = C["focal_px"], C["width"], C["height"], max(.3, P["depth"])
near = T.get("standing", False) and .78 < P.get("below", 0) / Z0 < 1.36        # 발 높이가 흔들리지 않고 바로 밑에 땅이 보이면 그 땅에 발을 디딘 것으로 본다. 거리 추정은 주인공을 땅보다 앞에 띄워 놓기도 한다
if near: Z0 = P["below"] * 1.01
half = T.get("ref_half", 1.)                                  # 오려 낸 정사각형의 절반 크기 (원본 픽셀)
off = (fit["cx"], fit["cy"]) if fit else (0, 0)       # 정사각형 가운데에서 모델 원점까지
fix = rd("dress.json")["nudge"] if (J / "dress.json").exists() and (J / "anim/hero.json").exists() else []       # 프레임마다 영상 윤곽에 맞춘 크기와 위치 (step4_dress.py)


def ground(x, y, z, near_by):
    """발밑의 땅: 배경 점들 가운데 그 둘레(반지름 near_by)의 평평한 면. (그 자리의 높이, 좌우 기울기, 앞뒤 기울기). 못 찾으면 None"""
    import numpy as np
    b = (J / "scene/scene.ply").read_bytes(); n = b.index(b"end_header\n") + 11; part = b[:n].decode().split("element ")[1]; names = re.findall(r"property float (\S+)", part); V = np.frombuffer(b, "<f4", int(part.split()[1]) * len(names), n).reshape(-1, len(names)); X = V[:, [names.index(c) for c in "xyz"]] * [1., -1., -1.]
    Q = X[(np.hypot(X[:, 0] - x, X[:, 2] - z) < near_by) & (np.abs(X[:, 1] - y) < .11 * abs(z)) & (V[:, names.index("opacity")] > 0)]
    if len(Q) < 300: return None
    A = np.c_[np.ones(len(Q)), Q[:, 0] - x, Q[:, 2] - z]; w = np.ones(len(Q))
    for _ in range(15): m = np.linalg.lstsq(A * w[:, None], Q[:, 1] * w, rcond=None)[0]; e = Q[:, 1] - A @ m; w = 1 / (1 + (e / (.006 * abs(z))) ** 2)      # 풀이나 돌은 빼고 가장 넓은 면에 맞춘다
    return m if (w > .5).mean() > .35 and np.hypot(m[1], m[2]) < .5 else None


shade = rd("dress.json").get("shade") if fix and near else None
if shade and fit:                                     # 발이 그 땅에 꼭 닿는 거리를 구한다. 눈을 중심으로 밀거나 당기므로 영상에서 본 모습은 그대로다
    try:
        (u, v), s0 = T["center"][0], T["size"][0]; a, x, y = fix[0][:3]; z = 1 / min(2.2, max(.45, s0 * a)); u, v = (u + (off[0] + x) * half * s0) * k, (v + (off[1] + y) * half * s0) * k; p = [(u - W / 2) * z / f, -(v - H / 2) * z / f, -z]; one = fit["half_height"] * half * k / f / fit["model_half_height"]
        yaw = math.radians(fit["yaw"]) + math.atan2(-p[0], -p[2]); at, c, n = shade["at"], math.cos(yaw), math.sin(yaw); F = [p[0] + one * (c * at[0] + n * at[2]), p[1] + one * at[1], p[2] + one * (c * at[2] - n * at[0])]; Z = Z0      # 거리가 1일 때 발의 자리
        for _ in range(5):
            m = ground(*[q * Z for q in F], max(1.6 * one * max(shade["r"]), .1) * Z)
            if m is None: break
            flat = m[0] - m[1] * F[0] * Z - m[2] * F[2] * Z; t = flat / (F[1] - m[1] * F[0] - m[2] * F[2]) / Z; Z *= t
            if abs(t - 1) < .002: break
        if .88 < Z / Z0 < 1.15: print(f"발이 땅에 닿게 거리를 {Z / Z0:.3f}배로"); Z0 = Z
    except Exception as e: print("발밑의 땅을 재지 못했습니다:", e)
# 거리 추정은 축척이 없어 장난감처럼 작거나 산처럼 크게 나오기도 한다. 눈을 중심으로 키우거나 줄이면 보이는 모습은 그대로고 걷기 좋은 크기가 된다
grow = 1.0
if T.get("kind") == "land":                           # 주인공이 없으면 눈높이로 크기를 정한다: 발밑의 땅까지가 1.6m
    import base64, gzip
    import numpy as np
    try: A = rd("around/around.json"); low = np.frombuffer(gzip.decompress(base64.b64decode(A["depth"])), "<u2").reshape(A["h"], A["w"])[-12:]; tall = float(np.exp(A["lo"] + np.median(low) / 65535 * (A["hi"] - A["lo"])))
    except (OSError, KeyError, ValueError): tall = C["median_depth"] * .3
    grow = min(max(1.6 / max(tall, 1e-3), 1.2 / C["median_depth"]), 40 / C["median_depth"])
elif Z0 < 1.8: grow = 2.4 / Z0
elif Z0 > 9: grow = 9 / Z0
track = []
for i, ((u, v), s) in enumerate(zip(T["center"], T["size"])):
    a, x, y = fix[i][:3] if i < len(fix) else (1, 0, 0); z = Z0 / min(2.2, max(.45, s * a)); u, v = (u + (off[0] + x) * half * s) * k, (v + (off[1] + y) * half * s) * k
    track.append([(u - W / 2) * z / f, -(v - H / 2) * z / f, -z])
lim = 2.5 * Z0; track = [[round(max(-lim, min(lim, c)) * grow, 4) for c in p] for p in track]
options = rd("options.json")
out = dict(version=1, title=options.get("title", "새 세계"), eye=1.6, median_depth=C["median_depth"] * grow, grow=grow, fov=C["fov_y"], fps=T["fps"], moving_camera=T["moving_camera"], film=[T["source"]["start"], T["source"]["seconds"]], actor=None)
if options.get("credit"): out["credit"] = options["credit"]
out["land"] = T.get("kind") == "land"; out["still"] = T.get("kind") == "still"
if fit and ((J / "anim/animated.glb").exists() or fix):
    x, _, z = track[0]
    out["actor"] = dict(file="anim/animated.glb" if (J / "anim/animated.glb").exists() else None, scale=fit["half_height"] * half * k * Z0 * grow / f / fit["model_half_height"], yaw=math.radians(fit["yaw"]) + math.atan2(-x, -z), track=track)
    if fix: out["actor"]["splats"] = "anim/hero.json"
    if shade: out["actor"]["shade"] = shade
    elif fix and T.get("standing"):
        # Feet measured on the skinned body remain useful for a generated
        # floor even when the camera depth below the animal is unreliable.
        foot = rd("dress.json").get("shade")
        if foot: out["actor"]["meshFoot"] = foot
    if T.get("reverse") and fix:
        # The splat animation was restored in step4_dress. The source
        # GLB still follows the reversed crop order.
        track.reverse()
        if out["actor"]["file"]:
            out["actor"]["meshReverse"] = True
    if shade and T.get("kind", "film") == "film":
        try:
            import footlock
            footlock.apply(out["actor"], J / "anim/hero.json")
        except Exception as e:
            print("발 접지 보정 생략:", e)
if out['actor'] and out['actor'].get('splats') and out['actor'].get('file'):
    try:
        from mesh_color import bake
        out['actor']['mesh'] = bake(J, ground=bool(shade or out['actor'].get('meshFoot')))
    except Exception as e:
        print("영상 색 입히기를 건너뛰고 원래 메시 색을 사용합니다:", e)
if fix and out["actor"] and out["actor"].get("mesh"):
    eyes = rd("dress.json").get("filmEyes")
    if eyes and eyes.get("frames") == len(track):
        out["actor"]["filmEyes"] = eyes
if T["source"].get("timed"):
    out["filmTimed"] = True
if (J / "multiview.json").exists():
    report = rd("multiview.json")
    out["multiview"] = {k: report[k] for k in ("applied", "reason", "consistent", "indices", "method", "disagreement") if k in report}
if (J / "scene/image.png").exists():
    try:
        from landform import build
        verified = {}
        out['landscape'] = build(J, out, C, verified_window=verified)
        from fixed_yard import candidate
        if candidate(out['landscape']):
            out['landscape']['fixedVersion'] = 1
        if verified.get('timed'):
            out['film'] = [verified['start'], verified['seconds']]
            out['filmTimed'] = True
        print("::지형을 재고 사방으로 이어지는 길을 만들고 있어요", flush=True)
    except Exception as e:
        print("지형 추정을 건너뛰고 기존 공간을 사용합니다:", e)
    try:
        from webscene import cache
        print("::웹에서 빠르게 열 수 있게 공간을 압축하고 있어요", flush=True)
        out.update(cache(J, grow))
    except Exception as e:
        print("웹용 압축을 생략하고 원래 공간을 씁니다:", e)
tmp = J / "world.tmp"
tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
tmp.replace(J / "world.json")
print("::세계가 완성됐어요", flush=True)
