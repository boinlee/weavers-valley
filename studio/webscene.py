"""Shared SPZ export for local worlds and the static example packer."""
import base64
import json

import numpy as np

from splats import join, layers, pairs, read, reduce, spz


def seen(m, J):
    """사방의 껍질(around.json) 뒤에 완전히 가려지는 먼 하늘과 산의 점은 담지 않는다. 그 자리에는 껍질의 그림이 보인다"""
    f = J / "around/around.json"
    if not f.exists(): return np.ones(len(m), bool)
    import gzip
    d = json.loads(f.read_text()); w, h = d["w"], d["h"]; T = np.frombuffer(gzip.decompress(base64.b64decode(d["depth"])), "<u2").reshape(h, w) / 65535 * (d["hi"] - d["lo"]) + d["lo"]; r = np.linalg.norm(m, axis=1); x = ((np.arctan2(m[:, 0], m[:, 2]) + np.pi) / (2 * np.pi) * w).astype(int) % w; y = ((np.pi / 2 - np.arctan2(-m[:, 1], np.hypot(m[:, 0], m[:, 2]))) / np.pi * h).astype(int).clip(0, h - 1)
    far = np.max([np.roll(T, i, 1)[(y + j).clip(0, h - 1), x] for i in (-1, 0, 1) for j in (-1, 0, 1)], axis=0); return (np.log(r) < far + .06) | (r < 4 * d["walk"])


def pack_scene(job, grow):
    cam = json.loads((job / "scene/camera.json").read_text())
    source = read(job / "scene/scene.ply")
    edge = cam["width"] / 2 / cam["focal_px"]
    top = cam["height"] / 2 / cam["focal_px"] * .995
    front, back = layers(source, grow)
    for layer in (front, back):
        x, y, z = layer.m.transpose(2, 0, 1)
        layer.a[(abs(x/z) > edge) | (abs(y/z) > top)] = 0
    back = pairs(back, edge)
    front, _ = reduce(front, grow)
    front = front[front.a > .04]
    scene = join([front, back])
    keep = seen(scene.m, job)
    n = int(keep[:len(front.a)].sum())
    scene = scene[keep]
    scene = scene[np.lexsort((scene.m[:, 0], scene.m[:, 1], scene.m[:, 2] // .5))]
    # Preserve the walking bounds of the full resolution PLY.
    z = np.sort(source.m[..., 2].ravel()[::58])
    def at(q):
        return round(float(z[int((len(z) - 1) * q)] * grow), 4)
    return spz(scene), at(.5), at(.15), source.a.size, n, len(scene.a) - n


def cache(job, grow):
    """Reuse the early pass unless the final subject changes world scale."""
    source = job / 'scene/scene.ply'
    target = source.with_suffix('.spz')
    meta = source.with_name('web.json')
    shell = job / 'around/around.json'
    stamp = [source.stat().st_mtime_ns, grow, shell.stat().st_mtime_ns if shell.exists() else 0]
    if meta.exists() and target.exists():
        entry = json.loads(meta.read_text())
        if entry['stamp'] == stamp:
            return entry['bounds']
    data, depth, near, *_ = pack_scene(job, grow)
    tmp = target.with_suffix('.tmp')
    tmp.write_bytes(data)
    tmp.replace(target)
    bounds = dict(depth=depth, near=near, packed=True)
    meta.write_text(json.dumps(dict(stamp=stamp, bounds=bounds)))
    return bounds
