"""Deterministic near-frontal fence and optional real clip regression."""
import json
from pathlib import Path
import sys
import tempfile

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from rail_tracks import detect
from landform import _frame_support, _rail


def fixture(count, *, mirrored=False, missing=False, blocked=False, stationary=False,
            duplicate=False, separate=False, irregular=False, large=False):
    height, width = 536, 960
    u = [75, 196, 273, 464, 674, 784, 894]
    prior = {'anchors': [dict(pixel=[x, 245, 369], x=(x-480)*9/760, z=-7.) for x in u]}
    images = []
    for v, (dx, dy) in enumerate([(0, 0), (3, -5), (-1, -3)]):
        if stationary:
            dx, dy = 0, 0
        rgb = np.full((height, width, 3), 218, 'uint8')
        rows = np.rint(np.linspace(258, 353, count)).astype(int)
        if irregular:
            rows[1] = rows[0]+8
        if not missing or v == 0:
            for y in rows:
                for a, b in zip(u, u[1:]):
                    cv2.line(rgb, (a+dx, y+dy), (b+dx, y+dy), (103, 98, 92), 1, cv2.LINE_AA)
        for i, x in enumerate(u):
            # Six pixels of observable lean, high-contrast knots for flow.
            sign = -1 if mirrored else 1
            cv2.line(rgb, (x+dx+3*sign, 245+dy), (x+dx-3*sign, 369+dy), (149, 77, 47), 7)
            for y in range(252, 368, 19):
                cv2.circle(rgb, (x+dx, y+dy), 2, (88, 51, 33), -1)
        if v == 0:
            source = rgb
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        gray[12, 12] = 220+v
        images.append(gray)
    if duplicate:
        images[2] = images[1].copy()
    masks = np.zeros_like(images)
    if blocked:
        masks[1:, :, :480] = 1
    with tempfile.TemporaryDirectory() as name:
        job = Path(name)
        if large:
            images = np.repeat(np.repeat(images, 2, axis=1), 2, axis=2)
            masks = np.repeat(np.repeat(masks, 2, axis=1), 2, axis=2)
        np.savez(job/'views.npz', gray=images, masked=masks, indices=[0, 8, 4], separated=separate)
        before = json.dumps(prior)
        result = detect(job, prior, source, 760., 760., 1.3, None)
        assert before == json.dumps(prior)
        if missing or stationary or duplicate or separate or blocked or irregular:
            assert result is None
            return
        assert result and len(result['anchors']) == 6 and len(result['cables']) == 4
        assert len(result['levels']) == count
        for post in result['anchors']:
            assert (post['lean'] < 0) == mirrored
            assert len(post['contact']['shape']) == 10 and abs(post['x']) >= 1.75
            y = np.median(post['contact']['rows'])-np.array(post['ties'])*post['height']*760/9
            assert np.max(abs(y-rows[::-1])) < 1.
        for entry in result['cables']:
            assert all(line[1] == 7 and line[2] >= 90 for line in entry['lines'])
        print(count, 'wires, mirrored', mirrored, 'passed')


def clip(job):
    image = cv2.cvtColor(cv2.imread(str(job/'scene/image.png')), cv2.COLOR_BGR2RGB)
    fx = json.loads((job/'scene/camera.json').read_text())['focal_px']
    valid, support, *_ = _frame_support(job, image)
    hole = cv2.imread(str(job/'hole.png'), 0)
    valid[cv2.resize(hole, image.shape[1::-1], interpolation=cv2.INTER_NEAREST) > 0] = 0
    prior = _rail(image, valid, support, fx, fx, 1.3)
    rail = detect(job, prior, image, fx, fx, 1.3, None)
    assert rail['method'] == 'tracked' and len(rail['anchors']) == 5
    assert len(rail['levels']) == 6 and len(rail['cables']) == 3
    assert all(q[1] == 7 for c in rail['cables'] for q in c['lines'])
    assert not detect(job, prior, image, fx, fx, 1.3, {'eye': 1.3})
    print('lake film passed')


if __name__ == '__main__':
    fixture(4)
    fixture(5, mirrored=True)
    fixture(6, large=True)
    for flag in ['missing', 'blocked', 'stationary', 'duplicate', 'separate', 'irregular']:
        fixture(5, **{flag: True})
        print('rejected', flag)
    if len(sys.argv) > 1:
        clip(Path(sys.argv[1]))
