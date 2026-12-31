"""Disparity-backed outcrop, cast shadow, occlusion and stale evidence."""
import json
from pathlib import Path
import sys
import tempfile

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from outcrop import detect
from landform import _triangulated

h, w = 360, 640
rgb = np.full((h, w, 3), [215, 182, 161], dtype='uint8')
shape = np.array([[481, 238], [509, 244], [554, 248], [580, 252],
                  [578, 264], [524, 259], [485, 261]])
cv2.fillPoly(rgb, [shape], [111, 84, 78])
valid = np.ones((h, w), 'uint8')
depth = np.full((h, w), 8., 'float32')
mask = rgb[:, :, 0] < 130
depth[mask] = 7.
points = np.column_stack((np.arange(490, 580, 10), np.full(9, 254)))
distances = np.full(len(points), 7.)


def run(image=rgb, keep=valid, z=depth, p=points, d=distances):
    return detect(image, keep, z, 500., 500., None, p, d)


items, exclude = run()
assert len(items) == 1 and (exclude & mask).sum() >= mask.sum()*.94
info = items[0]
assert info['tracks'] == 9 and info['edgeColumns'] > 65
line = np.asarray(info['profile'])
assert abs(line[0, 0]-(481-w/2)*7/500) < .04 and np.allclose(line[:, 1], -5)
assert np.all(np.diff(line[:, 0]) > 0)
reflected = points.copy()
reflected[:, 0] = w-1-points[:, 0]
mirrored, _ = run(rgb[:, ::-1], valid, depth[:, ::-1], reflected)
assert len(mirrored) == 1 and mirrored[0]['profile'][-1][0] < -2
assert not run(keep=(~mask).astype('uint8'))[0]
assert not run(z=np.full_like(depth, 7.))[0]
assert not run(z=np.tile(7.+.02*(254-np.arange(h))[:, None], (1, w)))[0]
assert not run(p=points[:4], d=distances[:4])[0]
assert not run(d=distances*1.3)[0]
with tempfile.TemporaryDirectory() as root:
    d = Path(root)
    ids = [0, 9, 5]
    np.savez_compressed(d/'triangulated.npz', indices=ids, shape=(h, w), points=points,
                        wide=np.stack([points]*3), depth=distances)
    assert _triangulated(d, (h, w), ids) is None
    for applied in (False, True):
        (d/'multiview.json').write_text(json.dumps(dict(indices=ids, applied=applied)))
        result = _triangulated(d, (h, w), ids)
        assert (result is not None) == applied
    assert _triangulated(d, (h, w), [0, 5, 9]) is None
    assert _triangulated(d, (h//2, w//2), ids) is None
print('Outcrop front, reflection, shadows, masks, incorrect depths and stale traces passed')
