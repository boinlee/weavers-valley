"""Survey ground absent from the reference, using the two other camera views.

The pair's poses are in the reference reconstruction. Rectify only for stereo,
then undo rectification *and* the first camera's extrinsics before levelling.
No matching into inpainted pixels or guessing depth by extending the floor.
"""
import json
import cv2
import numpy as np


def _rectified(gray, masks, poses, K, scale, chroma, slots=(1, 2)):
    h, w = gray[0].shape
    order = np.argsort([p['centre'][0] for p in poses])
    ca, cb = (np.array(poses[i]['centre'], float) * scale for i in order)
    ra, rb = (np.array(poses[i]['rotation'], float) for i in order)
    t = rb @ (ca-cb)
    # A pan or very short baseline cannot resolve heights at the far end.
    if not .145 < -t[0] < 3.5 or np.linalg.norm(t[1:]) > -.48*t[0]:
        return
    R = rb @ ra.T
    a, b, p1, p2, q, _, _ = cv2.stereoRectify(
        K, None, K, None, (w, h), R, t.reshape(3, 1), alpha=1.)
    if not .48*K[0, 0] < p1[0, 0] < 1.6*K[0, 0] or p2[0, 3] >= 0:
        return
    # Restrict work to plausible walking depths, including the image edge.
    n = min(round(w/48)*16, int(np.ceil(-p2[0, 3]/2.65/16))*16)
    if n < 16:
        return
    rect, blocked, colours = [], [], []
    for i, rotation, projection in zip(order, (a, b), (p1, p2)):
        maps = cv2.initUndistortRectifyMap(K, None, rotation, projection, (w, h), cv2.CV_32FC1)
        mask = cv2.remap(masks[slots[i]], *maps, cv2.INTER_NEAREST, borderValue=1)
        blocked.append(cv2.dilate(mask, np.ones((7, 7), 'uint8')) > 0)
        rect.append(cv2.remap(gray[slots[i]], *maps, cv2.INTER_LINEAR))
        if chroma is not None:
            colour = cv2.resize(chroma[i], (w, h))
            colours.append(cv2.remap(colour, *maps, cv2.INTER_LINEAR))

    # OpenCV leaves a full disparity-search width empty along the edge.
    # Pad for the search, then check both footprints against the real images.
    def disparity(left, right, low):
        matcher = cv2.StereoSGBM_create(low, n, 5, 8*25, 32*25, 1, 31, 10, 70, 2,
                                        cv2.STEREO_SGBM_MODE_SGBM_3WAY)
        return matcher.compute(left, right)[:, n:-n].astype('float32')/16
    A, B = [np.pad(g, ((0, 0), (n, n)), mode='edge') for g in rect]
    left, right = disparity(A, B, 0), disparity(B, A, -n)
    dest = np.rint(np.arange(w, dtype='float32')-left).astype('int32')
    keep = (left > 5) & (left < n-1) & (dest >= 3) & (dest < w-3) & ~blocked[0]
    keep[:, :3] = keep[:, -3:] = keep[:3] = keep[-3:] = False
    v, u = np.where(keep)
    k = dest[v, u]
    good = ~blocked[1][v, k] & (abs(left[v, u]+right[v, k]) < .8)
    g0, g1 = rect
    good &= abs(g0[v, u].astype(int)-g1[v, k]) < 17
    # Refuse disparities supported only by the smoothness prior.
    edges = cv2.morphologyEx(g0, cv2.MORPH_GRADIENT, np.ones((5, 5), 'uint8'))
    good &= edges[v, u] >= 8
    v, u, k = v[good], u[good], k[good]
    if len(v) < 1000:
        return
    xyz = cv2.reprojectImageTo3D(left, q)[v, u] @ a @ ra + ca
    luma = (g0[v, u].astype(int)+g1[v, k])//2
    if colours:
        tint = (colours[0][v, u].astype(int)+colours[1][v, k])//2
        pixels = np.column_stack((luma, tint)).astype('uint8')
        colour = cv2.cvtColor(pixels[:, None], cv2.COLOR_YCrCb2RGB)[:, 0]
    else:
        colour = None
    return xyz, luma, colour


def _floor(points, mask, K, eye, frame):
    """Aggregate a robust floor height on the same 1/3 metre walking grid."""
    h, w = mask.shape
    pix = points @ K.T
    u, v = (pix[:, :2]/pix[:, 2:].clip(.01)).T
    if frame:
        points = points @ np.array(frame['basis']).T
        eye = frame['eye']
    x, down, forward = points.T
    y, z = eye-down, 2-forward
    eligible = ((forward > 1.2) & (forward < 11.5) & (abs(x) < 10) & (abs(y) < .66)
                & (v > .55*h) & (pix[:, 2] > 0))
    idx = np.flatnonzero(eligible)
    if len(idx) < 600:
        return
    outside = (u < 0) | (u >= w) | (v >= h)
    hidden = ~outside & (mask[np.clip(v, 0, h-1).astype(int), np.clip(u, 0, w-1).astype(int)] > 0)
    ix, iz = np.rint(3*x).astype(int), np.rint(3*z).astype(int)
    key = ix+128*iz
    idx = idx[np.argsort(key[idx])]
    for ids in np.split(idx, np.flatnonzero(np.diff(key[idx]))+1):
        if len(ids) < 14:
            continue
        foot = np.percentile(y[ids], 35)
        if np.median(abs(y[ids]-foot)) > .105:
            continue
        pos = int(ix[ids[0]]), int(iz[ids[0]])
        yield pos, float(foot), ids, outside[ids], hidden[ids], y[ids]


def _check_heights(gray, masks, poses, K, scale, eye, frame, shared, original):
    """Measure again using the reference and the more distant side camera."""
    far = max(range(2), key=lambda i: abs(poses[i]['centre'][0]))
    baseline = [dict(centre=np.zeros(3), rotation=np.eye(3)), poses[far]]
    pair = _rectified(gray, masks, baseline, K, scale, None, (0, far+1))
    if pair is None:
        return {}
    checked = {}
    for pos, height, *_ in _floor(pair[0], masks[0], K, eye, frame):
        if pos not in shared or abs(shared[pos]-height) > .055:
            continue
        target = .5*(height+shared[pos])
        if abs(target-original[pos]) < .23:
            checked[pos] = round(1000*(.78*target+.22*original[pos]))
    return checked if len(checked) >= 20 else {}


def recover(gray, masks, poses, K, scale, eye, frame, cells, chroma=None, updates=None):
    """Return additional cells and provenance. Change an existing height only with two agreeing stereo pairs."""
    if len(cells) < 24 or len(poses) != 2 or len(gray) != 3:
        return [], None
    pair = _rectified(gray, masks, poses, K, scale, chroma)
    if pair is None:
        return [], None
    points, luma, colour = pair
    original = {(i, j): mm/1000 for i, j, mm, *_ in cells}
    if colour is None:
        # Old jobs stored grayscale. Keep measured brightness, borrow only
        # the hue from the existing field, and mark it as inferred.
        tone = np.median(np.array(cells)[:, 3:6], axis=0)
        colour = np.clip(luma[:, None] + tone - tone @ [.299, .587, .114], 0, 255)
    candidates, overlap = {}, {}
    for pos, foot, ids, outside, hidden, y in _floor(points, masks[0], K, eye, frame):
        if pos in original:
            overlap[pos] = foot
            continue
        # Only claim support where the actual matched pixels were missing.
        code = 2 if outside.mean() >= .6 else 3 if hidden.mean() >= .6 else 0
        if not code:
            continue
        support = (outside if code == 2 else hidden) & (abs(y-foot) < .13)
        picked = ids[support]
        if len(picked) < 12:
            continue
        candidates[pos] = (float(np.percentile(y[support], 35)),
                           np.median(colour[picked], axis=0).astype(int).tolist(), code, len(picked))
    if len(overlap) < 24:
        return [], None
    err = np.median([abs(h-original[p]) for p, h in overlap.items()])
    if err > .13 or np.ptp(list(overlap), axis=0).min() < 6:
        return [], None
    # Grow out from the measured field. Floating islands and sharp jumps
    # on branches, wires and rocks must not become walkable ramps.
    surface = original.copy()
    extra, count = [], 0
    for _ in range(12):
        layer = []
        for (i, j), (height, rgb, tag, n) in candidates.items():
            near = [surface[x, z] for x in range(i-1, i+2) for z in range(j-1, j+2) if (x, z) in surface]
            if near and abs(np.median(near)-height) < .205:
                layer.append((i, j))
        if not layer:
            break
        for pos in layer:
            height, rgb, tag, n = candidates.pop(pos)
            surface[pos] = height
            extra.append([*pos, round(height*1000), *rgb, tag])
            count += n
    checked = {}
    if updates is not None:
        checked = _check_heights(gray, masks, poses, K, scale, eye, frame, overlap, original)
        updates.update(checked)
    if not extra and not checked:
        return [], None
    edge = sum(c[-1] == 2 for c in extra)
    return extra, dict(checked=len(checked), outside=edge, covered=len(extra)-edge, pixels=count, shared=len(overlap),
                       medianDeltaMM=round(float(err)*1000), chroma=chroma is not None)


def extend(job, camera, scale, eye, frame, indices, cells):
    if len(indices) != 3 or len(set(indices)) != 3 or not (job/'multiview.json').exists():
        return None
    report = json.loads((job/'multiview.json').read_text())
    if not report.get('applied') or report.get('indices') != indices:
        return None
    with np.load(job/'views.npz') as data:
        if data['indices'].tolist() != indices or ('separated' in data and not data['separated']):
            return None
        gray, masks = data['gray'], data['masked']
        chroma = data['chroma'] if 'chroma' in data else None
    h, w = gray[0].shape
    fx, fy = (camera['focal_px'] * dim / camera[key] for dim, key in ((w, 'width'), (h, 'height')))
    K = np.array([[fx, 0, w/2], [0, fy, h/2], [0, 0, 1.]])
    if (job/'hole.png').exists():
        hole = cv2.imread(str(job/'hole.png'), cv2.IMREAD_GRAYSCALE)
        if hole is not None:
            masks[0] |= cv2.resize(hole, (w, h), interpolation=cv2.INTER_NEAREST)
    updates = {}
    extra, info = recover(gray, masks, report['poses'], K, scale, eye, frame, cells, chroma, updates)
    for cell in cells:
        pos = tuple(cell[:2])
        if pos in updates:
            cell[2], cell[6] = updates[pos], 4
    cells.extend(extra)
    return info
