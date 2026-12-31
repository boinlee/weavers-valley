"""Check the browser's timber triangles against unused desert video frames.

Use native 24 fps images, including the intermediate frames absent from the
12 fps survey. The point cloud supplies scale for validation cameras. Width
edges are read from pixels, independently of the post shape fitter.
"""
from pathlib import Path
import sys
import json

import cv2
import numpy as np


def silhouettes(triangles, y):
    """Intersect each projected side triangle with a horizontal scan line."""
    a = np.asarray(triangles).reshape(-1, 3, 2)
    b = np.roll(a, 1, axis=1)
    cross = (a[:, :, 1] >= y) != (b[:, :, 1] >= y)
    a, b = a[cross], b[cross]
    at = a[:, 0]+(b[:, 0]-a[:, 0])*(y-a[:, 1])/(b[:, 1]-a[:, 1])
    return np.array([at.min(), at.max()])


def held(job, mesh):
    cam = mesh['camera']
    h, w, fx, fy = (cam[k] for k in ('height', 'width', 'fx', 'fy'))
    K = np.array([[fx, 0, w/2], [0, fy, h/2], [0, 0, 1.]])
    with np.load(job/'triangulated.npz') as data:
        points = data['points']
        depth = data['depth']
        assert data['indices'].tolist() == [0, 16, 7]
    info = json.loads((job/'world.json').read_text())
    xyz = (np.c_[points, np.ones(len(points))] @ np.linalg.inv(K).T)
    xyz *= (depth*info['landscape']['scale']*info['grow'])[:, None]
    capture = cv2.VideoCapture(str(job/'video.mp4'))
    assert capture.get(cv2.CAP_PROP_FPS) == 24
    frames = (1, 3, 5, 6, 7, 8)
    assert set(frames).isdisjoint([0, 2, 4, 14, 32])
    errors = []
    try:
        for i in range(max(frames)+1):
            ok, frame = capture.read()
            assert ok
            image = cv2.cvtColor(frame[:h,:w], cv2.COLOR_BGR2GRAY)
            if not i:
                ref = image
                with np.load(job/'views.npz') as data:
                    assert np.array_equal(ref, data['gray'][0])
            if i not in frames:
                continue
            # Independent tracking from the reference, without the wide
            # trajectory as an initial guess. Never use this post to align.
            q, found, _ = cv2.calcOpticalFlowPyrLK(ref, image, points, None, winSize=(25,25))
            keep = found.ravel().astype(bool) & (points[:,0] > 150)
            ok, rot, trans, hits = cv2.solvePnPRansac(xyz[keep], q[keep], K, None,
                reprojectionError=1.5, iterationsCount=160)
            assert ok and len(hits) > 45
            def project(name):
                t = np.array(mesh[name]['tri']).reshape(-1, 3)
                t[:, 1] = cam['eye']-t[:, 1]
                t[:, 2] = 2-t[:, 2]
                return cv2.projectPoints(t, rot, trans, K, None)[0][:, 0]
            meshes = [project(k) for k in ('old', 'now')]
            delta = []
            for y in range(245, 442):
                pred = np.stack([silhouettes(m, y) for m in meshes])
                # Search the same window for both models. Reject background
                # clutter and cable crossings without an isolated dark core.
                u = round(float(pred.mean()))
                if u < 14 or u > w-15:
                    continue
                strip = image[y, u-13:u+14].astype(float)
                grad = (strip[2:]-strip[:-2])/2
                a, b = grad[:12].argmin(), 13+grad[13:].argmax()
                if grad[a] > -16 or grad[b] < 16 or not 3 <= b-a <= 21:
                    continue
                if min(strip[:3].mean(),strip[-3:].mean())-strip[12:15].mean() < 38:
                    continue
                def edge(k):
                    j = np.arange(max(0,k-1),min(len(grad),k+2))
                    return u-12+np.average(j,weights=abs(grad[j]))
                delta.append(abs(pred-[edge(a),edge(b)]))
            values = np.stack(delta)
            print('native',i,'rows',len(delta),'edge MAE',values.mean((0,2)).round(4))
            errors.append(values)
    finally:
        capture.release()
    err = np.concatenate(errors)
    print('edge samples',2*len(err),'MAE',err.mean((0,2)).round(4),
          'P90',np.percentile(err,90,axis=(0,2)).round(4))
    return errors


if __name__ == '__main__':
    cv2.setNumThreads(3)
    errors = held(Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()))
    assert sum(map(len,errors)) > 400
    assert all(a[:,1].mean() < a[:,0].mean() for a in errors)
