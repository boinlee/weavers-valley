"""A slanting wire fence projected from three cameras, no private clips."""
from pathlib import Path
import sys
import tempfile
import json

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from fencerow import detect, _projectors
from post_ground import fit


def scene(job, slope=1.1, strands=6, hide=False, sparse=False, shift=0, eye=None):
    h, w, f = 480, 800, 640.
    K = np.array([[f, 0., w/2], [0., f, h/2], [0., 0., 1.]])
    normal = np.array([-slope/6.25, 0., 1/6.25])
    rgb = np.full((h, w, 3), [218, 192, 154], 'uint8')
    depth = np.full((h, w), 14., 'float32')
    points, distances, prev = [], [], None
    # These are pixel centres only. Widths, heights and image-space wire
    # gradients all change with depth. No prior for the post count is passed.
    for x in (110, 192, 264, 539, 608, 695):
        d = 1/(normal@np.array([(x-w/2)/f, 0, 1]))
        top = round(h/2-.22*f/d)
        foot = round(h/2+1.1*f/d)
        rad = int(np.ceil(.048*f/d))
        cv2.rectangle(rgb, (x-rad, top), (x+rad, foot), (161, 72, 39), -1)
        depth[top:foot+1, x-rad:x+rad+1] = d
        if prev and (prev[0]-w/2)*(x-w/2) > 0:
            for y in np.linspace(.11, .84, strands):
                v0 = round(prev[1]*(1-y)+prev[2]*y)
                v1 = round(top*(1-y)+foot*y)
                cv2.line(rgb, (prev[0], v0), (x, v1), (38, 27, 25), 1, cv2.LINE_AA)
        prev = x, top, foot
        for v in np.linspace(top+5, foot-8, 4):
            points.append([x, v])
            distances.append(d)
    ref = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    poses, views = [], [ref]
    for dx in (-.29, .43):
        C = np.array([dx, 0., 0.])
        P = K@(np.eye(3)-np.outer(C, normal))@np.linalg.inv(K)
        P[0, 2] += shift
        views.append(cv2.warpPerspective(ref, P, (w, h)))
        poses.append(dict(centre=C.tolist(), rotation=np.eye(3).tolist()))
    indices = [6, 0, 13]
    masked = np.zeros_like(views)
    if hide:
        masked[1:] = 1
    np.savez_compressed(job/'views.npz', gray=views, masked=masked, indices=indices)
    (job/'multiview.json').write_text(json.dumps(dict(applied=True, indices=indices, poses=poses)))
    samples = [np.asarray(points), np.asarray(distances)]
    if sparse:
        samples = [part[:9] for part in samples]
    return detect(job, rgb, np.ones((h, w), 'uint8'), depth, f, f, None, samples, indices, 1., eye)


with tempfile.TemporaryDirectory() as folder:
    job = Path(folder)
    for slope in (1.1, -1.1):
        row = scene(job, slope)
        assert row and len(row['anchors']) == 6 and len(row['levels']) == 6, row
        assert all(len(a['checks']) == 2 for a in row['anchors'])
        assert abs(row['slope']-slope) < .01 and abs(row['sourceDepth']-6.25) < .01
        for anchor in row['anchors']:
            assert abs((2-anchor['z'])-(6.25+slope*anchor['x'])) < .003
        assert all('contact' not in a for a in row['anchors'])
        measured = scene(job, slope, eye=1.1)
        assert measured['camera']['eye'] == 1.1
        for a in measured['anchors']:
            c = a['contact']
            assert abs(c['y']) < .032, c
            assert abs(c['u']-a['pixel'][0]) < 1
            assert all(abs(y-a['pixel'][2]) <= 1 for y in c['rows'])
            assert len(c['shape']) == 10 and all(r[3] >= 2 for r in c['shape'])
        with np.load(job/'views.npz') as data:
            g, m = data['gray'], data['masked']
        K = np.array([[640., 0., 400.], [0., 640., 240.], [0., 0., 1.]])
        poses = json.loads((job/'multiview.json').read_text())['poses']
        P = list(_projectors(K, poses, 1.))
        a = row['anchors'][0]
        def check(views=g, masks=m, projections=P):
            return fit(a, 2-a['z'], views, masks, projections, K, None, 1.1)
        assert check()
        assert not check(projections=[P[0], P[0]])
        assert not check(projections=[np.eye(3, 4), P[1]])
        blocked = m.copy()
        blocked[1, a['pixel'][2]-5:a['pixel'][2]+5] = 1
        assert not check(masks=blocked)
        shifted = g.copy()
        shifted[2] = np.roll(g[2], 8, axis=0)
        assert not check(views=shifted)
    assert len(scene(job, strands=4)['levels']) == 4
    assert scene(job, slope=0.) is None
    assert scene(job, strands=0) is None
    assert scene(job, sparse=True) is None
    assert scene(job, hide=True) is None
    assert scene(job, shift=28) is None
print('Both fence directions, 4/6 wires, masks, sparse depths, missing strands and mismatched views passed')
