"""Evaluate mesh_crowns.cjs output against unused frames of the fixed-camera grove.

The fit uses three grayscale images. This test segments coloured foliage in
the other frames, including columns between knots and the walkable opening.
"""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'studio'))
from step1_cut import letterbox, read


def silhouette(bgr, trees):
    h, w = bgr.shape[:2]
    hue, sat, val = cv2.split(cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV))
    # Pale sky and mountains above, lower saturation gaps and grass below.
    tint = (hue >= 30) & (hue <= 100)
    green = tint & (sat > 62) & (val < 191)
    dark = tint & (sat > 181) & (val < 126)
    start = max(0, min(t['top'] for t in trees) - round(.09*h))
    stop = min(h, max(t['base'] for t in trees))
    columns = np.arange(min(t['crown'][0][0] for t in trees), max(t['crown'][-1][0] for t in trees)+1)
    assert columns[-1] < w
    result = {}
    for name, mask in [('upper', green), ('lower', dark)]:
        region = cv2.medianBlur(mask.astype('uint8'), 7)[start:stop, columns]
        region = cv2.morphologyEx(region, cv2.MORPH_CLOSE, np.ones((5, 1), 'uint8'))
        keep = region.sum(0) > .06*h
        if name == 'upper':
            edge = start + region.argmax(0)
        else:
            # The dark stem can continue all the way to the soil.
            for tree in trees:
                keep &= abs(columns-tree['u']) > tree['radius']/tree['px'] + 4
            edge = stop-1-region[::-1].argmax(0)
        result[name] = columns[keep], edge[keep]
    return result


def run(job, projection):
    info = json.loads((job/'world.json').read_text())
    trees = info['landscape']['grove']
    data = json.loads(projection.read_text())
    with np.load(job/'views.npz') as views:
        ids, gray = views['indices'].tolist(), views['gray']
    assert data['seed'] == info['landscape']['seed'] and data['frames'] == ids
    start, duration = info['film']
    _, frames = read(job/'video.mp4', max(0, start-.005), start+duration)
    frames, _ = letterbox(frames)
    stats = {name: [] for name in ('upper', 'lower')}
    for i, bgr in enumerate(frames):
        if i in ids:
            assert np.array_equal(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY), gray[ids.index(i)])
            continue
        for name, (cols, rows) in silhouette(bgr, trees).items():
            pair = []
            for version in ('before', 'after'):
                mesh = data[version]
                visible = np.array(mesh['upper'])[cols] <= np.array(mesh['lower'])[cols]
                err = np.abs(np.array(mesh[name])[cols] - rows)
                # Count holes equally, even where we deliberately clear the lane.
                pair.append(np.where(visible, err, bgr.shape[0]/4))
            stats[name].append(pair)
    for name, pairs in stats.items():
        errors = np.concatenate(pairs, axis=1)
        print(name, len(pairs), 'frames', errors.shape[1], 'columns, mean pixel error',
              *np.round(errors.mean(1), 3), 'median', *np.round(np.median(errors, axis=1), 3))
        assert len(pairs) >= 10 and errors.shape[1] > 2500
        assert errors[1].mean() < .8*errors[0].mean()


if __name__ == '__main__':
    run(Path(sys.argv[1]), Path(sys.argv[2]))
