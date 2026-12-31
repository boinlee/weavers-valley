"""Recheck predicted trunks and board joints on withheld video frames."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from habitat import measure
from step1_cut import letterbox, read


def check(job):
    info = json.loads((job/'world.json').read_text())
    data = info['landscape']
    ids, fit = data['frames'], data['habitat']
    with np.load(job/'views.npz') as record:
        masks = record['masked']
        gray = record['gray']
    shape = gray.shape[1:]
    args = (shape, data['grove'], data['panels'], data['window'])
    assert measure(job, ids, *args) == fit
    assert measure(job, ids[::-1], *args) is None
    assert measure(job, [ids[0]]*3, *args) is None
    with TemporaryDirectory() as tmp:
        def evaluate(g, m):
            np.savez(Path(tmp)/'views.npz', indices=ids, gray=g, masked=m)
            return measure(Path(tmp), ids, *args)

        # Each independent view is necessary, even with an otherwise
        # valid fit for the scene. Never overwrite the saved clip.
        for j in range(3):
            g = gray.copy()
            g[j] = gray[(j+1) % 3]
            assert evaluate(g, masks) is None
            g[j] = 128
            assert evaluate(g, masks) is None
            m = masks.copy()
            m[j] = True
            assert evaluate(gray, m) is None

        start, length = info['film']
        # The recorded start has centisecond precision. Include the
        # half-centisecond before it so a rounded-up first frame survives.
        _, frames = read(job/'video.mp4', start-.005, start+length)
        frames, _ = letterbox(frames)
        samples = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames]
        for j, i in enumerate(ids):
            assert np.array_equal(samples[i], gray[j])
        # Reuse the nearest registered locations and exclusion region,
        # replacing only the image. This measures whether the predicted
        # features persist, not the absolute scale of the new meshes.
        found, total = [], 0
        key = 'spacing' if fit['style'] == 'grove' else 'pitch'
        for i, frame in enumerate(samples):
            if i in ids:
                continue
            j = int(np.argmin(np.abs(np.array(ids)-i)))
            g = gray.copy()
            g[j] = frame
            total += 1
            result = evaluate(g, masks)
            if result:
                found.append(result[key])
        delta = np.abs(np.array(found)-fit[key])/fit[key]
        print(job.name, fit['style'], 'held out', len(found), '/', total,
              'relative median', round(float(np.median(delta)), 4), 'negative checks', 11)
        assert total and len(found) >= .7*total and np.median(delta) < .2


if __name__ == '__main__':
    for directory in sys.argv[1:]:
        check(Path(directory))
