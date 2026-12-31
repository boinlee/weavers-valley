"""Measure recurring features for the land beyond an observed scene.

An aggregate describes a stand or a run of fence boards. It is never a
measurement of the location or shape of a new building or tree.
"""
import cv2
import numpy as np


def _median(a):
    return round(float(np.median(a)), 4)


def _stand(gray, clear, ids, trees, sx, sy):
    h, w = gray.shape[1:]
    accepted = []
    for tree in trees:
        if not tree.get('crown') or not tree.get('profile'):
            continue
        views = {p['index']: p for p in tree.get('checks', []) if p['points'] >= 5}
        if set(views) != set(ids[1:]):
            continue
        feet = [[tree['u'], tree['base']]] + [views[i]['foot'] for i in ids[1:]]
        radius = max(3, round(tree['radius'] / tree['px'] * sx))
        # Require a dark stem and an unmasked crown in every frame.
        darkness, crown = [], []
        for j, (u, v) in enumerate(feet):
            x, y = round(u*sx), round(v*sy)
            top = round((v-tree['base']+tree['top'])*sy)
            if x < 3*radius or x+3*radius >= w or top < 0 or y >= h or y-top < 8*radius:
                break
            rows = slice(y-3*radius, y-radius)
            if not clear[j, top:y, x-radius:x+radius].all():
                break
            local = gray[j, rows, x-3*radius:x+3*radius]
            valid = clear[j, rows, x-3*radius:x+3*radius].copy()
            valid[:, 2*radius:4*radius] = False
            if valid.sum() < 2*radius*radius:
                break
            strength = float(np.median(local[valid])) - float(np.median(local[:, 2*radius:4*radius]))
            if strength < 6:
                break
            darkness.append(strength)
            crown.append(float(np.median(gray[j, top:top+(y-top)//3, x-radius:x+radius])))
        if len(darkness) == 3 and np.ptp(crown) < 36:
            accepted.append((tree, feet, _median(crown), _median(darkness)))
    if len(accepted) < 3:
        return
    accepted.sort(key=lambda item: item[0]['u'])
    gaps = []
    for (a, left, *_), (b, right, *_) in zip(accepted, accepted[1:]):
        # A pair swapping order or repeatedly disappearing behind an actor
        # cannot supply a reliable spacing for a new stand.
        pixels = [v[0]-u[0] for u, v in zip(left, right)]
        if min(pixels) > 0 and np.ptp(pixels) <= .23*np.median(pixels):
            gaps.append(float(np.hypot(a['x']-b['x'], a['z']-b['z'])))
    if len(gaps) < 2:
        return
    return dict(style='grove', count=len(accepted), gaps=len(gaps),
                spacing=_median(gaps), crown=_median([a[2] for a in accepted]),
                contrast=_median([a[3] for a in accepted]),
                bearings=[a[0]['u'] for a in accepted],
                side=int(np.sign(np.median([a[0]['x'] for a in accepted]))))


def _timber(gray, clear, ids, panels, window, sx, sy):
    if not panels or not window:
        return
    rows = {p['frame']: p['rows'] for p in panels['checks']}
    rim = {p['frame']: p['contrast'] for p in window['checks']}
    if set(rows) != set(ids) or set(rim) != set(ids) or min(rim.values()) < 8:
        return
    h, w = gray.shape[1:]
    gradients = [np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3))*.25 for g in gray]
    edges, contrasts = [], []
    for edge in sorted(set(panels['edges'])):
        x = round(edge*sx)
        if x < 4 or x+4 >= w:
            continue
        strength = []
        for j, index in enumerate(ids):
            a, b, c, d = [round(y*sy) for y in rows[index]]
            if not 0 <= a < b < c < d < h or c-b < 16:
                break
            # Seek a persistent vertical joint only between horizontal rails.
            sub = np.s_[b+5:c-5, x-3:x+4]
            mask = clear[j][sub].all(axis=1)
            if mask.mean() < .8:
                break
            v = np.median(gradients[j][sub][mask].max(axis=1))
            if v < 2.5:
                break
            strength.append(v)
        if len(strength) == 3:
            edges.append(edge)
            contrasts.append(_median(strength))
    if len(edges) < 5:
        return
    height = _median([r[-1]-r[0] for r in rows.values()])
    # Large gaps usually span an occluder or a missed board.
    pitch = np.diff(edges)/height
    pitch = pitch[(pitch > .035) & (pitch < .19)]
    if len(pitch) < 3:
        return
    return dict(style='timber', count=len(edges), gaps=len(pitch),
                pitch=_median(pitch), contrast=_median(contrasts),
                side=int(window['side']), opening=round(window['lintel']-window['sill'], 4),
                rails=[_median([(r[-1]-r[k])/(r[-1]-r[0]) for r in rows.values()]) for k in (2, 1)])


def measure(job, ids, shape, trees, panels, window):
    if len(ids) != 3 or len(set(ids)) != 3 or not (trees or panels):
        return
    with np.load(job/'views.npz') as view:
        if view['indices'].tolist() != list(ids):
            return
        gray, masks = view['gray'], view['masked']
    if gray.ndim != 3 or len(gray) != 3 or gray.shape != masks.shape:
        return
    if any(np.array_equal(gray[a], gray[b]) for a, b in ((0, 1), (0, 2), (1, 2))):
        return
    clear = np.array([cv2.dilate(m.astype('uint8'), np.ones((5, 5), 'uint8')) == 0 for m in masks])
    sy, sx = np.array(gray.shape[1:])/shape
    result = (_stand(gray, clear, ids, trees, sx, sy) if trees else
              _timber(gray, clear, ids, panels, window, sx, sy))
    if result:
        return dict(frames=list(ids), **result)
