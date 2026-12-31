"""Prepare independent colour masks and camera offsets for mesh_panes.cjs.

The fixture has a small lateral translation. Estimate it on the distant
fence only. No saved window match or frame used in fitting scores the mesh.
"""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from step1_cut import letterbox, read


def prepare(job, target):
    info = json.loads((job/'world.json').read_text())
    data = info['landscape']
    court = data['courtyard']
    camera = court['camera']
    start, length = info['film']
    _, images = read(job/'video.mp4', max(0,start-.005), start+length)
    images, _ = letterbox(images)
    with np.load(job/'views.npz') as views:
        gray, ids = views['gray'], views['indices'].tolist()
    ref = gray[0]
    h, w = ref.shape
    assert (h, w) == (536, 960) and ids == [0, 4, 2]
    top, _, _, base = data['panels']['rows']
    # The bright moving eyes dominate unconstrained corner selection.
    # Match only fixed patches on the left of the fence.
    patches = [(x,y) for x in (165,230,288) for y in (top+12,base-55)]
    result = []
    for index, image in enumerate(images):
        g = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        if index in ids:
            assert np.array_equal(g, gray[ids.index(index)])
            continue
        offsets = []
        for x,y in patches:
            patch = ref[y:y+34,x:x+52]
            score = cv2.matchTemplate(g[y-2:y+36,x-9:x+61],patch,cv2.TM_CCOEFF_NORMED)
            _, peak, _, (i,j) = cv2.minMaxLoc(score)
            if peak < .88 or j != 2 or i in (0,18):
                continue
            a,b,c = score[j,i-1:i+2]
            dx = 9-i-.5*(a-c)/(a-2*b+c)
            angle = camera['pitch']
            depth = court['fence']['depth']/(np.cos(angle)-np.sin(angle)*(y+17-h/2)/camera['fy'])
            offsets.append(depth*dx)
        assert len(offsets)>=3, (index, offsets)
        shift = float(np.median(offsets))
        # Identify the two shadowed panes by colour in this clip. Do
        # not use the fitted grey-level edge detector or its coordinates.
        b,g,r = np.moveaxis(image[68:191, 44:109], 2, 0)
        inside = ((r < 149) & (r > 102) & (g < 95) & (b < 62)).astype('uint8')
        _, labels, stats, centres = cv2.connectedComponentsWithStats(inside, connectivity=4)
        spans = []
        for j, (left, row, width, height, area) in enumerate(stats[1:], 1):
            if 600 < area < 1600 and 66 < height < 100 and 7 < width < 23:
                spans.append((centres[j,0], j))
        assert len(spans) == 2, (index,stats[:6])
        panes = np.zeros_like(inside)
        for value, (_,j) in enumerate(sorted(spans), 1):
            panes[labels==j] = value
        result.append(dict(index=index, shift=round(shift,5), mask=panes.flatten().tolist()))
    assert len(result) >= 10
    print('holdout', len(result), 'fence shifts', [round(p['shift'],2) for p in result])
    target.write_text(json.dumps(dict(seed=data['seed'], frames=result, rect=[44,68,65,123])))


if __name__ == '__main__':
    prepare(Path(sys.argv[1]),Path(sys.argv[2]))
