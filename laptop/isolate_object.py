#!/usr/bin/env python3
"""Cut one object out of a Gaussian PLY and turn it upright for ActionMeshV2 (single object, Y-up).

NUI-Spatial-Studio writes runs/.../scene.ply for the whole photo in OpenCV axes (+Y down, +Z away).
ActionMeshV2 wants one object, +Y up. This keeps only the chosen part, drops floating specks,
rotates OpenCV -> Y-up (positions AND each Gaussian's own rotation), and centres it.

  python isolate_object.py scene.ply --info
  python isolate_object.py scene.ply out.ply --box -0.4 0.4  -0.2 0.6  1.2 2.0      (x, y, z ranges in the input axes)
  python isolate_object.py scene.ply out.ply --at 0.1 0.3 1.6 --radius 0.5
  python isolate_object.py scene.ply out.ply --pixel 820 460 --radius 0.35 --camera camera.json

Needs numpy only (scipy for --keep-largest, on by default when installed).
"""
import argparse
import json
import sys

import numpy as np

T = {"float": "<f4", "float32": "<f4", "double": "<f8", "float64": "<f8", "uchar": "u1", "uint8": "u1", "char": "i1", "int8": "i1",
     "short": "<i2", "int16": "<i2", "ushort": "<u2", "uint16": "<u2", "int": "<i4", "int32": "<i4", "uint": "<u4", "uint32": "<u4"}
NEED = ["x", "y", "z", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3", "f_dc_0", "f_dc_1", "f_dc_2"]


def read_ply(path):
    with open(path, "rb") as f:
        if f.readline().strip() != b"ply":
            sys.exit(f"{path}: PLY 파일이 아닙니다")
        fields, n, cur, fmt = [], 0, None, None
        while True:
            line = f.readline()
            if not line:
                sys.exit(f"{path}: 헤더가 끝나지 않습니다")
            w = line.decode("ascii", "replace").split()
            if not w:
                continue
            if w[0] == "format":
                fmt = w[1]
            elif w[0] == "element":
                if cur is None and w[1] != "vertex":
                    sys.exit(f"{path}: 첫 element가 vertex가 아닙니다 ({w[1]})")
                cur = w[1]
                if cur == "vertex":
                    n = int(w[2])
            elif w[0] == "property" and cur == "vertex":
                if w[1] == "list":
                    sys.exit(f"{path}: vertex에 list 속성이 있어 읽을 수 없습니다")
                fields.append((w[2], T[w[1]]))
            elif w[0] == "end_header":
                break
        if fmt != "binary_little_endian":
            sys.exit(f"{path}: binary_little_endian PLY만 지원합니다 (현재 {fmt})")
        a = np.fromfile(f, dtype=np.dtype(fields), count=n)
    if len(a) != n:
        sys.exit(f"{path}: 파일이 잘렸습니다 ({len(a)}/{n})")
    miss = [k for k in NEED if k not in a.dtype.names]
    if miss:
        sys.exit(f"{path}: 3D Gaussian PLY가 아닙니다 (없는 속성: {', '.join(miss)})")
    return a


def write_ply(path, a):
    inv = {"<f4": "float", "<f8": "double", "|u1": "uchar", "|i1": "char", "<i2": "short", "<u2": "ushort", "<i4": "int", "<u4": "uint"}
    with open(path, "wb") as f:
        h = ["ply", "format binary_little_endian 1.0", f"element vertex {len(a)}"]
        h += [f"property {inv[a.dtype[k].str]} {k}" for k in a.dtype.names] + ["end_header"]
        f.write(("\n".join(h) + "\n").encode())
        a.tofile(f)


def largest_cluster(p, cell):
    from scipy import ndimage
    q = np.floor((p - p.min(0)) / cell).astype(np.int64) + 1
    grid = np.zeros(q.max(0) + 2, bool)
    grid[tuple(q.T)] = True
    lab, n = ndimage.label(grid, structure=np.ones((3, 3, 3)))
    ids = lab[tuple(q.T)]
    return ids == np.bincount(ids).argmax(), n


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input"); ap.add_argument("output", nargs="?")
    ap.add_argument("--info", action="store_true")
    ap.add_argument("--box", nargs=6, type=float, metavar=("X0", "X1", "Y0", "Y1", "Z0", "Z1"))
    ap.add_argument("--at", nargs=3, type=float); ap.add_argument("--pixel", nargs=2, type=float, help="사진 속 물체의 픽셀 좌표")
    ap.add_argument("--camera", help="NUI가 scene.ply 옆에 쓰는 camera.json"); ap.add_argument("--radius", type=float, default=.5)
    ap.add_argument("--min-opacity", type=float, default=.05); ap.add_argument("--axes", choices=["opencv", "yup"], default="opencv", help="입력 축 (NUI/SHARP = opencv)")
    ap.add_argument("--no-largest", action="store_true", help="가장 큰 덩어리만 남기는 정리를 끔")
    o = ap.parse_args()
    a = read_ply(o.input)
    p = np.stack([a["x"], a["y"], a["z"]], 1).astype(np.float64)
    if o.info or not o.output:
        lo, hi = np.percentile(p, [1, 99], axis=0)
        print(f"Gaussian {len(a):,}개, 축별 1~99% 범위  x {lo[0]:.2f}..{hi[0]:.2f}  y {lo[1]:.2f}..{hi[1]:.2f}  z {lo[2]:.2f}..{hi[2]:.2f}")
        return
    keep = np.isfinite(p).all(1) & (1 / (1 + np.exp(-a["opacity"].astype(np.float64))) >= o.min_opacity)
    center = o.at
    if o.pixel:
        if not o.camera:
            ap.error("--pixel에는 --camera camera.json이 필요합니다")
        c = json.load(open(o.camera))
        u, v = c["focal_px"] * p[:, 0] / p[:, 2] + c["width"] / 2, c["focal_px"] * p[:, 1] / p[:, 2] + c["height"] / 2
        near = keep & (p[:, 2] > 0) & (np.hypot(u - o.pixel[0], v - o.pixel[1]) < .012 * c["width"])
        if not near.any():
            sys.exit("그 픽셀 근처에 Gaussian이 없습니다")
        z = np.percentile(p[near, 2], 20)  # the front surface, not what is behind it
        center = np.median(p[near & (np.abs(p[:, 2] - z) < .1 * z + .02)], 0)
        print("물체 중심 추정:", np.round(center, 3).tolist())
    if o.box:
        b = np.array(o.box).reshape(3, 2)
        keep &= ((p >= b[:, 0]) & (p <= b[:, 1])).all(1)
    elif center is not None:
        keep &= np.linalg.norm(p - np.asarray(center), axis=1) <= o.radius
    a, p = a[keep].copy(), p[keep]
    if len(a) < 100:
        sys.exit(f"남은 Gaussian이 {len(a)}개뿐입니다. 범위를 다시 확인하세요")
    if not o.no_largest:
        try:
            ext = np.ptp(p, axis=0).max()
            m, n = largest_cluster(p, ext / 40)
            print(f"덩어리 {n}개 중 가장 큰 것만 남김: {m.sum():,}/{len(m):,}")
            a, p = a[m], p[m]
        except ImportError:
            print("scipy가 없어 덩어리 정리를 건너뜁니다")
    if o.axes == "opencv":  # half turn about X: (x, y, z) -> (x, -y, -z)
        p = p * [1, -1, -1]
        w, x, y, z = (a[f"rot_{i}"].copy() for i in range(4))
        a["rot_0"], a["rot_1"], a["rot_2"], a["rot_3"] = -x, w, -z, y  # (0,1,0,0) * q
        for k in ("ny", "nz"):
            if k in a.dtype.names:
                a[k] = -a[k]
        rest = [k for k in a.dtype.names if k.startswith("f_rest_")]
        if rest:  # view-dependent colour is direction-bound: flip the bands that change sign under this half turn
            m = len(rest) // 3
            sign = [-1, -1, 1,  -1, 1, 1, -1, 1,  -1, 1, -1, -1, 1, -1, 1]
            for c in range(3):
                for i in range(m):
                    a[f"f_rest_{c * m + i}"] *= sign[i]
    lo, hi = np.percentile(p, [.5, 99.5], axis=0)
    p -= [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]
    a["x"], a["y"], a["z"] = p.T
    write_ply(o.output, a)
    s = hi - lo
    print(f"저장: {o.output}  Gaussian {len(a):,}개, 크기 {s[0]:.2f} x {s[1]:.2f} x {s[2]:.2f}, +Y가 위")


if __name__ == "__main__":
    main()
