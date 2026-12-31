"""Recover small, repeatable surface details from registered image strips.

The result is local contrast, not an image of the scene. Keep only interiors
that agree in three frames. A patch may be reused on an invented surface
without transferring the camera pose or suggesting a measured back face.
"""
from base64 import b64encode

import cv2
import numpy as np


def _project(gray, clear, grids):
    patches = []
    for frame, free, (x, y) in zip(gray, clear, grids):
        x, y = np.broadcast_arrays(x, y)
        x, y = x.astype('float32'), y.astype('float32')
        mask = cv2.remap(free, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        if mask.min() < 255:
            return
        patches.append(cv2.remap(frame.astype('float32'), x, y, cv2.INTER_LINEAR))
    return np.stack(patches)


def _detail(lum):
    # Remove large lighting gradients and cast shadows. Leave the fine
    # longitudinal structure, knots and cracks for the material.
    h, w = lum.shape
    return lum - cv2.GaussianBlur(lum, (0, 0), w*.18, sigmaY=h*.18)


def _patch(gray, clear, ref, grids, key, bark=False):
    samples = _project(gray, clear, grids)
    if samples is None:
        return
    diff = np.ptp(samples, axis=0)
    if np.median(diff) > 9 or np.percentile(diff, 90) > 22:
        return
    signals = np.stack([_detail(s) for s in samples])
    if np.min(signals.std((1, 2))) < .65:
        return
    agreement = float(np.min(np.corrcoef(signals.reshape(3, -1))))
    if agreement < .26:
        return
    # Do not promote a moving pixel into a permanent mark. Uncertain
    # samples fade to neutral, including either side of a moving shadow.
    stable = np.median(signals, axis=0)*np.clip((22-diff)/13, 0, 1)
    strength = np.percentile(np.abs(stable), 92)
    if strength < 1.2:
        return
    x, y = np.broadcast_arrays(*grids[0])
    color = cv2.remap(ref, x.astype('float32'), y.astype('float32'), cv2.INTER_LINEAR)
    rgb = np.median(color.reshape(-1, 3), axis=0).round().astype(int)
    # Exclude anomalous regions such as paint on a toy, the sky or grass.
    if not bark and (rgb[0] < rgb[1]+22 or rgb[0] < rgb[2]+14):
        return
    if (np.linalg.norm(color-rgb, axis=2) > 56).mean() > .07:
        return
    field = np.clip(np.round(128+stable*85/max(4, strength)), 0, 255).astype('uint8')
    return dict(key=int(key), rgb=rgb.tolist(), agreement=round(agreement, 4),
                energy=round(float(strength), 3), values=b64encode(field.tobytes()).decode('ascii'))


def _boards(gray, clear, ref, deck, sx, sy, size):
    from board_plane import _fit
    _, height, _ = gray.shape
    edge = int(round(sy*deck['edge']))
    pitch = gray.shape[2]*.5*deck['pitch']/deck['halfWidth']
    if not .52*height < edge < height-44 or not 12 < pitch < gray.shape[2]*.18:
        return
    # The fan may shift in a panning shot. A texture can be recovered
    # from each rectified interior even when there is no fixed plane.
    fits = [_fit(g, m == 0, edge, pitch) for g, m in zip(gray, clear)]
    if not all(fits):
        return
    fan = np.stack([f[0] for f in fits])
    shifts = np.rint((fan[0, 0]-fan[:, 0])/fan[:, 1]).astype(int)
    fan[:, 0] += shifts*fan[:, 1]
    fan[:, 2] += shifts*fan[:, 3]
    if np.ptp(fan[:, 1]) > pitch*.08 or np.ptp(fan[:, 3])*(height-edge) > pitch*.11:
        return
    common = set.intersection(*[{k-s for k in fit[1]} for fit, s in zip(fits, shifts)])
    for i in sorted(common):
        if i+1 not in common:
            continue
        bands = [fit[1][k+s] for fit, s in zip(fits, shifts) for k in [i, i+1]]
        start, end = max(b[0] for b in bands)+1, min(b[1] for b in bands)-1
        if end-start < 25:
            continue
        for lo, hi in [(start, end), (start, start+.63*(end-start)), (end-.63*(end-start), end)]:
            if hi-lo < 24:
                continue
            t = np.linspace(lo, hi, size[1])[:, None]
            u = i+np.linspace(.125, .875, size[0])[None, :]
            grids = [(a+b*u+(c+d*u)*t, edge+t) for a, b, c, d in fan]
            found = _patch(gray, clear, ref, grids, i)
            if found:
                found['rows'] = [round(edge+lo, 2), round(edge+hi, 2)]
                yield found
                break


def _stems(gray, clear, ref, trees, bearings, sx, sy, size):
    for t in trees:
        if t['u'] not in bearings or len(t['profile']) < 4 or len(t['checks']) != 2:
            continue
        points = np.array(t['profile'])
        y = np.linspace(points[0, 1]-1, points[-1, 1]+1, size[1])[:, None]
        x = np.interp(y, points[::-1, 1], points[::-1, 0])
        width = np.interp(y, points[::-1, 1], points[::-1, 2])
        x = (x+width*np.linspace(-.31, .31, size[0])[None, :])*sx
        y = y*sy
        # Track the interior rather than the top of the grass. The fitted
        # foot and the image motion must refer to the same tree.
        src = np.array([[x.mean(), y.mean()]], dtype='float32')
        grids = [(x, y)]
        for image, check in zip(gray[1:], t['checks']):
            dst, ok, _ = cv2.calcOpticalFlowPyrLK(gray[0], image, src, None)
            if not ok.all():
                break
            rev, back, _ = cv2.calcOpticalFlowPyrLK(image, gray[0], dst, None)
            if not back.all() or np.linalg.norm(rev-src) > .85:
                break
            dx, dy = (dst-src)[0]
            motion = (np.array(check['foot'])-[t['u'], t['base']])*[sx, sy]
            if np.linalg.norm(motion-[dx, dy]) > max(5, .009*gray.shape[1]):
                break
            grids.append((x+dx, y+dy))
        if len(grids) == 3:
            found = _patch(gray, clear, ref, grids, t['u'], bark=True)
            if found:
                yield found


def measure(job, habitat, shape, deck, trees):
    if not habitat or not (job/'ref.png').is_file():
        return
    ids = habitat['frames']
    with np.load(job/'views.npz') as views:
        if len(ids) != 3 or len(set(ids)) != 3 or views['indices'].tolist() != ids:
            return
        gray, masks = views['gray'], views['masked']
    if gray.ndim != 3 or len(gray) != 3 or gray.shape != masks.shape:
        return
    if any(np.array_equal(gray[a], gray[b]) for a, b in ((0, 1), (0, 2), (1, 2))):
        return
    ref = cv2.imread(str(job/'ref.png'))
    if ref is None or not np.array_equal(gray[0], cv2.cvtColor(ref, cv2.COLOR_BGR2GRAY)):
        return
    ref = cv2.cvtColor(ref, cv2.COLOR_BGR2RGB)
    clear = np.stack([cv2.erode((m == 0).astype('uint8')*255, np.ones((5, 5), 'uint8')) for m in masks])
    sy, sx = np.array(gray.shape[1:])/shape
    if habitat['style'] == 'timber' and deck:
        size = (32, 48)
        source = _boards(gray, clear, ref, deck, sx, sy, size)
    elif habitat['style'] == 'grove':
        size = (12, 24)
        source = _stems(gray, clear, ref, trees, habitat['bearings'], sx, sy, size)
    else:
        return
    patches = sorted(source, key=lambda a: -a['agreement'])[:4]
    if len(patches) >= 2:
        return dict(frames=ids, style=habitat['style'], size=list(size), patches=patches)
