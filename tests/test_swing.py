"""Metric-free geometry, masking, reflection and optional recorded yard fixtures."""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from swing import _fit, _check, reconstruct


def projected():
    c, s = np.cos(-.3), np.sin(-.3)
    def point(u, v, y=0):
        return [.41+s*u+c*v, .2-y, 1+c*u-s*v]
    p = np.array([point(0, 0), point(.39, 0), point(.39, .47), point(0, .47),
                  point(.058, .235, .57), point(.332, .235, .57)])
    p = np.vstack([p, .64*p[:4]+.36*p[[4, 5, 5, 4]]])
    c, s = np.cos(.065), np.sin(.065)
    x, y, z = p.T
    depth = s*y+c*z
    pix = np.stack([480+762*x/depth, 268+762*(c*y-s*z)/depth], axis=1)
    for sign in [-1, 1]:
        a = pix.copy()
        if sign < 0:
            a[:, 0] = 960-a[:, 0]
        def line(i, j):
            return dict(pixel=[*a[i], *a[j]], bearing=sign*.41, occluded=False)
        info = dict(supports=[line(4, 0), line(5, 1)], relative=dict(ratio=depth[1]/depth[0]))
        for near in (None, line(4, 3)):
            shape = _fit(info, [near, line(5, 2)], dict(line(6, 7), ends=[0, 1]), 960, 536, 762, 762)
            assert shape and shape['side'] == sign
            assert np.max(np.abs(np.array(shape['projected'])[:3]-a[:3])) < 7
            assert abs(shape['level']-.36) < .035
            json.dumps(shape, allow_nan=False)


def verify():
    ref = np.full((536, 960), 184, np.uint8)
    line = [840, 85, 894, 297]
    cv2.line(ref, line[:2], line[2:], 57, 7)
    for y in range(94, 290, 16):
        cv2.circle(ref, (int(840+(y-85)*54/212), y), 3, 125, -1)
    gray = np.stack([cv2.warpAffine(ref, np.float32([[1, 0, dx], [0, 1, dy]]), (960, 536))
                     for dx, dy in [(0, 0), (-5, -2), (4, 1)]])
    masks = np.zeros_like(gray)
    got = _check(line, gray, masks)
    assert got and got['shared'] > 44
    assert np.allclose(got['shifts'], [[-5, -2], [4, 1]], atol=.25)
    masks[2, :, 800:] = 1
    assert _check(line, gray, masks) is None
    masks[:] = 0
    gray[1] = 184
    assert _check(line, gray, masks) is None


def recorded(folder):
    from landform import _frame_support
    rgb = cv2.cvtColor(cv2.imread(str(folder/'ref.png')), cv2.COLOR_BGR2RGB)
    valid = _frame_support(folder, rgb)[0]
    valid[cv2.imread(str(folder/'hole.png'), 0) > 0] = 0
    info = json.loads((folder/'world.json').read_text())['landscape']['swing']
    fx = json.loads((folder/'scene/camera.json').read_text())['focal_px']
    with np.load(folder/'views.npz') as f:
        gray, mask = f['gray'], f['masked']
    shape = reconstruct(rgb, valid, info, gray, mask, fx, fx)
    assert shape and shape == info['truss']
    for p in info['supports']:
        p['bearing'] *= -1
        p['slope'] *= -1
        p['pixel'][::2] = [rgb.shape[1]-1-x for x in p['pixel'][::2]]
    args = rgb[:, ::-1], valid[:, ::-1], info, gray[:, :, ::-1], mask[:, :, ::-1]
    other = reconstruct(*args, fx, fx)
    assert other and other['side'] == -1
    assert abs(shape['yaw']+other['yaw']) < .01
    if shape.get('suspension'):
        assert len(other['suspension']) == 2
        for observed, reflected in zip(shape['suspension'], other['suspension']):
            if not observed:
                assert not reflected
                continue
            assert np.allclose(observed['hinges'], reflected['hinges'], atol=.01)
            assert abs(observed['tilt']+reflected['tilt']) < .01
            assert abs(observed['level']-reflected['level']) < .01
            assert len(observed['levels']) == 3 and np.ptp(observed['levels']) < .018
            assert all(line['shared'] >= 14 for line in observed['lines'])
    mask[2] = 1
    assert not reconstruct(*args, fx, fx)
    print(folder.name, 'reflection and complete occlusion passed')


if __name__ == '__main__':
    projected()
    verify()
    for path in sys.argv[1:]:
        recorded(Path(path))
    print('Swing geometry and three-view checks passed')
