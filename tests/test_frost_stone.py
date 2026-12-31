"""Local calibrated lake clip. Test exclusion masks and alternate views."""
from pathlib import Path
import json
import sys
from time import perf_counter

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from frost_stone import candidate, measure, survey
from mesh_ice_holdout import fit_camera
from walk_detail import recover


def check(job):
    data = json.loads((job/'world.json').read_text())['landscape']
    v = data['vertical']
    with np.load(job/'views.npz') as views:
        g, m, ids = views['gray'], views['masked'], views['indices'].tolist()
    rgb = cv2.imread(str(job/'ref.png'))[:, :, ::-1]
    valid = m[0] == 0
    assert ids == [0, 17, 8]
    assert candidate(data) and not candidate(dict(data, frostStones=[]))
    assert not candidate(dict(data, biome='meadow'))
    assert not candidate(dict(data, objects=[{}]))
    assert not candidate(dict(data, vertical=None))
    assert not survey(job, v, ids[::-1])
    stones = survey(job, v, ids)
    assert stones == recover(job)['frostStones'] and len(stones) == 3
    assert [s['clipped'] for s in stones] == [-1, 0, 0]
    assert all(len(s['shifts']) == 2 for s in stones)
    for a, b in [(1, 0), (2, 0), (1, 2)]:
        copy = g.copy()
        copy[a] = g[b]
        assert not measure(copy, m, rgb, valid, v)
    for i in range(3):
        mask = m.copy()
        mask[i] = 1
        assert not measure(g, mask, rgb, valid, v)
        mask[i] = m[i]
        mask[i, 478:, :40] = 1
        assert measure(g, mask, rgb, valid, v) == stones[1:]
    for i in [1, 2]:
        shifted = g.copy()
        shifted[i] = np.roll(g[i], 5, axis=1)
        assert not measure(shifted, m, rgb, valid, v)
    tinted = rgb.copy()
    tinted[:, :, 0] = 255
    assert not measure(g, m, tinted, valid, v)
    assert not measure(g, m, rgb, ~valid, v)
    assert not measure(g, m, rgb, valid, dict(v, models=[[0, 0], [0, 0]]))
    assert not measure(g, m, rgb, valid, dict(v, models=[[84, 0], [61, 1]]))
    assert not measure(g, m, rgb, valid, dict(v, camera=dict(v['camera'], width=640)))
    ms = []
    for _ in range(20):
        t = perf_counter()
        assert measure(g, m, rgb, valid, v) == stones
        ms.append(1000*(perf_counter()-t))
    print('reject duplicate, masked, sideways, saturated, wrong indices and calibration. Median ms',
          round(np.median(ms), 3))

    # No overlap with the six independent frames in mesh_frost_holdout.
    # Exclude all three regions while estimating each new camera motion.
    cut = m.max(0)
    cut[468:, :52] = 1
    cut[362:405, 728:816] = 1
    cap = cv2.VideoCapture(str(job/'video.mp4'))
    frames = {}
    try:
        for i in range(35):
            ok, frame = cap.read()
            assert ok
            if i % 2 or i//2 not in [3, 5, 7, 9, 11, 13, 14, 16, 17]:
                continue
            h, w = valid.shape
            im = cv2.cvtColor(frame[:h, :w], cv2.COLOR_BGR2GRAY)
            frames[i//2] = im, fit_camera(g[0], im, cut, v['camera'])
    finally:
        cap.release()
    depth = np.array([s['depth'] for s in stones])
    for a, b, count in [(3, 5, 3), (3, 9, 3), (3, 11, 3), (5, 13, 3), (7, 14, 3),
                         (7, 16, 3), (9, 16, 2), (9, 17, 2), (11, 17, 0), (13, 17, 0)]:
        images, models = zip(frames[a], frames[b])
        found = measure(np.stack([g[0], *images]), np.repeat(m.max(0)[None], 3, axis=0),
                        rgb, valid, dict(v, models=models))
        assert len(found) == count
        assert all(s['profile'] == p['profile'] for s, p in zip(found, stones))
        diff = abs(np.asarray([s['depth'] for s in found])/depth[:count]-1)
        print(a, b, count, 'relative depth change', diff.round(4))
        assert (diff < .025).all()


if __name__ == '__main__':
    check(Path(sys.argv[1]))
