"""Compare the merged lake meshes against six frames absent from the fit.

The three windows belong to the local lake test clip only. Camera motion
is estimated outside these regions. Every column of the observed component
is counted, including missed columns at the ends of the projected mesh.
"""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

from mesh_ice_holdout import fit_camera, project


def top_edge(xy, width):
    # Intersect projected triangle edges with pixel columns, keeping the
    # highest hit. Ignore the continuation beyond the original film edge.
    lines = xy.reshape(-1, 3, 2)
    a = lines.reshape(-1, 2)
    b = np.roll(lines, 1, axis=1).reshape(-1, 2)
    lo, hi = max(0, int(np.ceil(a[:, 0].min()-.001))), min(width, int(np.floor(a[:, 0].max()+.001))+1)
    pixels = {}
    for x in range(lo, hi):
        good = ((a[:, 0]-x)*(b[:, 0]-x) <= .001) & (abs(a[:, 0]-b[:, 0]) > .001)
        u, v = a[good].T
        s, t = b[good].T
        if len(u):
            pixels[x] = min(v+(t-v)*np.clip((x-u)/(s-u), 0, 1))
    return pixels


def observed(img, window):
    left, top, right, bottom = window
    roi = img[top:bottom, left:right]
    _, labels, stats, _ = cv2.connectedComponentsWithStats((roi < 115).astype('uint8'))
    main = labels == 1+stats[1:, 4].argmax()
    rows = {}
    for x in np.flatnonzero(main.any(axis=0)):
        y = main[:, x].argmax()
        assert y
        a, b = float(roi[y-1, x]), float(roi[y, x])
        rows[left+x] = top+y-(115-b)/(a-b)
    return rows


def run(job, report):
    held = [2, 4, 6, 10, 12, 15]
    windows = [(0, 466, 44, 535), (789, 378, 811, 407), (737, 366, 758, 394)]
    cam = json.loads((job/'world.json').read_text())['landscape']['vertical']['camera']
    with np.load(job/'views.npz') as views:
        assert set(views['indices']).isdisjoint(held)
        ref, mask = views['gray'][0], views['masked'].max(axis=0)
    for x, y, a, b in windows:
        mask[max(0, y-11):b+11, max(0, x-11):a+11] = 1
    items = report['items']
    assert len(items) == len(windows)
    cap = cv2.VideoCapture(str(job/'video.mp4'))
    errors, static, missing, extra = [], [], 0, 0
    try:
        assert cap.get(cv2.CAP_PROP_FPS) == 24
        for i in range(held[-1]*2+1):
            ok, frame = cap.read()
            assert ok
            if i % 2 or i//2 not in held:
                continue
            gray = cv2.cvtColor(frame[:cam['height'], :cam['width']], cv2.COLOR_BGR2GRAY)
            model = fit_camera(ref, gray, mask, cam)
            offsets = []
            for stone, box in zip(items, windows):
                xyz = np.asarray(stone['xyz']).reshape(-1, 3)
                pred = top_edge(project(xyz, cam, *model), cam['width'])
                orig = top_edge(project(xyz, cam, 0, 0), cam['width'])
                actual = observed(gray, box)
                missing += len(actual.keys()-pred.keys())
                extra += len(pred.keys()-actual.keys())
                keys = actual.keys() & pred.keys()
                offsets.append(np.mean([abs(pred[x]-actual[x]) for x in keys]))
                errors.extend(abs(pred[x]-actual[x]) for x in keys)
                static.extend(abs(orig[x]-actual[x]) for x in keys)
            print('frame', i//2, 'MAE', np.round(offsets, 3))
    finally:
        cap.release()
    print('columns', len(errors), 'miss', missing, 'extra', extra, 'fixed image', round(np.mean(static), 4),
          'mesh', np.round([np.mean(errors), np.percentile(errors, 90), max(errors)], 4))
    assert len(errors) > 300 and missing < 14 and extra < 14
    assert np.mean(errors) < 1 and np.percentile(errors, 90) < 2


if __name__ == '__main__':
    run(Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()))
