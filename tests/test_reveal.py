"""Render a known inclined floor in three pinhole cameras, including occlusion."""
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from landform import _survey
from multiview import side_chroma
from reveal import recover

cv2.setNumThreads(4)
w, h = 720, 404
f = 540.
K = np.array([[f, 0., w/2], [0., f, h/2], [0., 0., 1.]])
eye = 1.3
random = np.random.default_rng(84)
texture = cv2.GaussianBlur(random.integers(20, 170, (1280, 1920), 'uint8'), (7, 7), 1.4)
v, u = np.mgrid[:h, :w]
rays = np.stack(((u-w/2)/f, (v-h/2)/f, u*0+1), axis=2)


def render(centre, rotation):
    dx, dy, dz = (rays@rotation).transpose(2, 0, 1)
    x0, y0, z0 = centre
    depth = (eye-y0-.032*x0+.017*(2-z0))/np.maximum(.001, dy+.032*dx+.017*dz)
    x, z = x0+dx*depth, z0+dz*depth
    tone = cv2.remap(texture, np.float32(960+72*x), np.float32(z*72),
                     cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    tone[depth > 14] = 127
    return np.stack((tone, tone+23, tone+66), axis=2), depth


def check(sign, turned):
    angles = [0, .033, -.018] if turned else [0]*3
    poses = [dict(centre=np.array([sign*b, .022*b, -.079*b]),
                  rotation=cv2.Rodrigues(np.array([-.5*angle, angle, .31*angle]))[0])
             for b, angle in zip((0, 1.18, .59), angles)]
    frames, depth = zip(*(render(**pose) for pose in poses))
    gray = np.stack([cv2.cvtColor(c, cv2.COLOR_BGR2GRAY) for c in frames])
    masks = np.zeros_like(gray)
    masks[0, 268:350, 291:402] = 1
    cells = _survey(frames[0][:, :, ::-1], depth[0], f, f, eye, 1-masks[0], masks[0])
    tail = poses[1:]
    uv = side_chroma(frames[1:])
    def run(pair=tail, images=gray, blocks=masks, ref=cells, colour=uv):
        return recover(images, blocks, pair, K, 1., eye, None, ref, colour)
    extra, details = run()
    assert details and details['outside'] > 10 and details['covered'] > 4, details
    assert all(c[-1] in (2, 3) for c in extra)
    assert not set(tuple(c[:2]) for c in cells).intersection(tuple(c[:2]) for c in extra)
    assert len({tuple(c[:2]) for c in extra}) == len(extra)
    error = [abs(mm/1000-(.032*i-.017*j)/3) for i, j, mm, *_ in extra]
    print('floor', sign, turned, details, 'median/p95 mm', np.round(1000*np.percentile(error, [50, 95]), 1))
    assert np.median(error) < .04 and np.percentile(error, 95) < .12
    assert all(abs(r-b-66) <= 3 and abs(g-b-23) <= 3 for i, j, mm, r, g, b, _ in extra)
    assert any(i*sign > 10 and tag == 2 for i, j, mm, r, g, b, tag in extra)
    # Introduce a known vertical error. Only agreement with another pair
    # including the reference may update the elevations already present.
    updates = {}
    biased = [[i, j, mm+70, *rest] for i, j, mm, *rest in cells]
    _, stats = recover(gray, masks, tail, K, 1., eye, None, biased, uv, updates)
    truth = lambda i, j: (32*i-17*j)/3
    before = np.median([abs(mm-truth(i,j)) for i,j,mm,*_ in biased if (i,j) in updates])
    after = np.median([abs(mm-truth(i,j)) for (i,j),mm in updates.items()])
    print('two-pair check', stats['checked'], 'cells, error mm', round(before, 1), round(after, 1))
    assert len(updates) == stats['checked'] > 65 and after < before*.4
    if turned:
        return
    assert run(pair=tail[::-1], images=gray[[0, 2, 1]], colour=uv[::-1]) == (extra, details)
    assert run(colour=None)[1]['chroma'] is False
    assert run(pair=[tail[0]]*2) == ([], None)
    assert run(images=gray[[0, 1, 1]]) == ([], None)
    cropped = masks.copy()
    cropped[2] = 1
    assert run(blocks=cropped) == ([], None)
    assert run(ref=[[i, j, mm+400, *rest] for i, j, mm, *rest in cells]) == ([], None)
    assert run(images=np.full_like(gray, 52)) == ([], None)


if __name__ == '__main__':
    check(1, False)
    check(-1, True)
    check(1, True)
