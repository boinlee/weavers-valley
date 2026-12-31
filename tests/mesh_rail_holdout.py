"""Reproject two browser meshes into other frames of the 24 fps lake clip.

Uses background feature tracks, independent of the six samples per post
used by the generator. No held-out frame is fed back into the world.
"""
import json
from pathlib import Path
import sys

import cv2
import numpy as np


def align(ref, image, blocked):
    valid = (blocked == 0).astype('uint8')
    # The ice in front and distant mountains have different vertical
    # motion. Estimate a local transform at fence depth. Only use strong
    # corners, independently of both candidate curves.
    h, w = valid.shape
    valid[:int(.39*h)] = 0
    valid[int(.71*h):] = 0
    a = cv2.goodFeaturesToTrack(ref, 2400, .005, 5, mask=valid)
    b, ok, _ = cv2.calcOpticalFlowPyrLK(ref, image, a, None)
    c, back, _ = cv2.calcOpticalFlowPyrLK(image, ref, b, None)
    good = (ok & back).ravel().astype(bool) & (np.linalg.norm(a-c, axis=2).ravel() < .7)
    tr, keep = cv2.estimateAffinePartial2D(a[good], b[good], ransacReprojThreshold=1.)
    assert keep.sum() > 35 and np.ptp(a[good][keep.ravel()>0, 0, 0]) > .45*w
    return tr


def compare(gray, mask, paths):
    a, b = paths
    x = np.arange(np.ceil(max(a[:, 0].min(), b[:, 0].min())), min(a[:, 0].max(), b[:, 0].max()))
    def row(q):
        if q[0, 0] > q[-1, 0]:
            q = q[::-1]
        return np.interp(x, q[:, 0], q[:, 1])
    pred = np.stack([row(a), row(b)])
    # Symmetric window. Select a dark centre with two brighter flanks.
    mid = pred.mean(0)
    y = mid[None, :] + np.arange(-12, 13)[:, None]
    uv = np.stack([np.broadcast_to(x, y.shape), y], axis=2).astype('float32')
    luma = cv2.remap(gray, uv, None, cv2.INTER_LINEAR).astype(float)
    strength = np.minimum(luma[:-10], luma[10:])-luma[5:-5]
    blocked = cv2.remap(mask, uv, None, cv2.INTER_NEAREST, borderValue=1)
    keep = (strength.max(0) >= 4) & ~blocked.any(0)
    assert keep.sum() >= 5
    measured = mid + strength.argmax(0)-7
    return abs(pred-measured)[:, keep]


def endpoints(frame, tr, rail):
    # Brightness alone finds both wire shadows and their reflections
    # in the ice. Measure the transition from warm timber to neutral
    # snow, independently of the luma detector used by the generator.
    result = {}
    for post in rail['anchors']:
        u = post['contact']['u']
        v = post['pixel'][2]
        x, y = np.meshgrid(np.arange(-2, 3)+u, np.arange(-19, 24)+v)
        points = np.stack([x, y, np.ones_like(x)], axis=-1)@tr.T
        strip = cv2.remap(frame, points.astype('float32'), None, cv2.INTER_LINEAR)
        b, _, r = np.median(strip, axis=1).T
        chroma = np.convolve(r-b, [.25, .5, .25], mode='same')
        wood = np.median(chroma[4:14])
        snow = max(0., np.median(chroma[-12:-2]))
        assert wood-snow > 8.
        threshold = (wood+snow)*.5
        # First sustained loss of warm colour below the wood sample.
        below = np.convolve((chroma < threshold).astype(int), np.ones(4), mode='valid')
        k = int(np.flatnonzero(below[14:] == 4)[0])+14
        # Interpolate between neighbouring pixel centres where possible.
        d = chroma[k-1]-chroma[k]
        f = (chroma[k-1]-threshold)/d if d > 0 else .5
        result[post['pixel'][0]] = float(y[k-1, 0]+np.clip(f, 0, 1))
    return result


def run(job, samples, output=None):
    with np.load(job/'views.npz') as data:
        ids, ref = data['indices'].tolist(), data['gray'][0]
        blocked = np.max(data['masked'], axis=0)
    rail = json.loads((job/'world.json').read_text())['landscape']['rail']
    assert rail['method'] == 'tracked'
    camera = rail['camera']
    w, h = camera['width'], camera['height']
    assert len(samples) == 18 and all(s['views'] == 7 for s in samples)
    frames = [2, 4, 6, 10, 12, 15]
    assert not set(frames).intersection(ids)
    capture = cv2.VideoCapture(str(job/'video.mp4'))
    assert capture.get(cv2.CAP_PROP_FPS) == 24
    pairs, held = [], []
    try:
        for i in range(max(frames)*2+1):
            ok, frame = capture.read()
            assert ok
            gray = cv2.cvtColor(frame[:h, :w], cv2.COLOR_BGR2GRAY)
            if not i:
                assert np.array_equal(gray, ref)
            if i % 2 or i//2 not in frames:
                continue
            tr = align(ref, gray, blocked)
            held.append((i//2, endpoints(frame, tr, rail)))
            mask = cv2.warpAffine(blocked, tr, (w, h), flags=cv2.INTER_NEAREST, borderValue=1)
            def project(line):
                x, y, z = np.asarray(line).T
                uv = np.column_stack((w/2+camera['fx']*x/(2-z),
                                      h/2+camera['fy']*(camera['eye']-y)/(2-z), np.ones_like(x)))
                return uv@tr.T
            errors = np.concatenate([compare(gray, mask, [project(s[k]) for k in ('old', 'now')])
                                     for s in samples], axis=1)
            print('frame', i//2, errors.shape[1], 'MAE', errors.mean(1).round(3))
            pairs.append(errors)
    finally:
        capture.release()
    if output:
        pairs_by_frame = [dict(views=[ids[0], a, b], posts={x: [None, p[x], q[x]] for x in p})
                          for (a, p), (b, q) in zip(held[::2], held[1::2])]
        Path(output).write_text(json.dumps(pairs_by_frame))
    all_errors = np.concatenate(pairs, axis=1)
    print('samples', all_errors.shape[1], 'MAE', all_errors.mean(1).round(4),
          'median', np.median(all_errors, axis=1).round(4),
          'p90', np.percentile(all_errors, 90, axis=1).round(4))
    assert all(a[1].mean() < a[0].mean() for a in pairs)
    assert all_errors.shape[1] > 3000 and all_errors[1].mean() < .85*all_errors[0].mean()


if __name__ == '__main__':
    run(Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()), *sys.argv[3:])
