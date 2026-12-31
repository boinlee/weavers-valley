"""Analytic skyline, translated cameras and inconsistent observations."""
import json
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from ridgeline import trace


def run():
    w, h, f = 640, 360, 508
    y, x = np.mgrid[:h, :w]
    profile = lambda x: 100 + 15*np.sin(x/36) + 6*np.cos(x/21)
    image = np.where(y < profile(x), 211, 134).astype('uint8')
    offsets = np.array([(0, 0), (-13, 4), (8, -3)])
    images = np.stack([np.roll(image, (v, u), (0, 1)) for u, v in offsets])
    mask = np.zeros_like(images)
    mask[2, :, 180:246] = 255
    rgb = np.full((h, w, 3), [107, 171, 224], 'uint8')
    p = np.arange(10, w-12, 12)
    points = np.column_stack([p, profile(p)]).astype('float32')
    tracks = [points, [points+d for d in offsets[1:]]]

    def fit(gray=images, blocked=mask, traces=tracks, frame=None):
        return trace(gray, blocked, rgb, traces, f, f, frame)

    measured = fit()
    assert measured['views'] == 3 and measured['alignmentPx'] == [0, 0]
    assert measured['color'] == [107, 171, 224] and json.loads(json.dumps(measured)) == measured
    yaw, slope = np.array(measured['angles']).T
    pixels = np.tan(yaw)*f + w/2
    rows = h/2 - f*slope/np.cos(yaw)
    error = np.abs(rows-profile(pixels))
    assert len(pixels) > 55 and np.max(error) < 2
    assert not np.any((pixels+8 > 180) & (pixels+8 < 246))
    assert fit(frame={'basis':np.eye(3).tolist()}) == measured
    assert fit(traces=[]) is None
    assert fit(blocked=np.ones_like(images)) is None
    # Keep the first two identical to the successful case. Neither a
    # shifted edge nor a missing third view can confirm a common skyline.
    wrong = images.copy()
    wrong[2] = np.roll(wrong[2], 23, axis=0)
    assert fit(wrong) is None
    wrong[2] = images[1]
    assert fit(wrong) is None
    wrong[2] = 0
    assert fit(wrong) is None
    assert fit(gray=np.stack([np.where(y<102+v, 190, 80) for _,v in offsets]).astype('uint8')) is None
    assert fit(traces=[points, [points, points*1.25]]) is None
    print('silhouette',len(pixels),'median/max row error',np.round([np.median(error),np.max(error)],3))


if __name__ == '__main__':
    run()
