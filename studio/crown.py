"""Measure the visible margins of a row of trees, never the hidden depth."""
import cv2
import numpy as np


def _edge(image, x, lo, hi, radius, sign):
    """Strongest sustained transition. Return the first row of the new tone."""
    h, w = image.shape
    if lo < radius or hi + radius > h or x < radius or x + radius >= w or lo > hi:
        return
    strip = image[lo-radius:hi+radius, x-radius:x+radius+1]
    tone = np.median(strip, axis=1)
    means = np.convolve(tone, np.full(radius, 1/radius), 'valid')
    scores = sign * (means[radius:] - means[:-radius])
    k = int(scores.argmax())
    if scores[k] >= (17 if sign < 0 else 12):
        return lo + k


def _trace(planes, masks, shifts, x, lo, hi, radius, sign):
    ref = planes[0]
    y = _edge(ref, x, lo, hi, radius, sign)
    if y is None:
        return
    r = radius + 2
    h, w = ref.shape
    if min(x, y, w-x-1, h-y-1) < r or not masks[0][y-r:y+r+1, x-r:x+r+1].all():
        return
    patch = ref[y-r:y+r+1, x-r:x+r+1]
    rows, offsets = [y], []
    for other, valid, (dx, dy) in zip(planes[1:], masks[1:], shifts):
        # The stem foot can be in shadow. Refine its shift locally, then
        # independently require the same polarity and edge in this view.
        search = 2*r
        a, b = max(0, x+dx-search), max(0, y+dy-search)
        window = other[b:y+dy+search+1, a:x+dx+search+1]
        if min(window.shape) < 2*r+1:
            return
        response = cv2.matchTemplate(window, patch, cv2.TM_CCOEFF_NORMED)
        _, score, _, (u, v) = cv2.minMaxLoc(response)
        u, v = u+a+r, v+b+r
        if score < .72 or not valid[v-r:v+r+1, u-r:u+r+1].all():
            return
        edge = _edge(other, u, v-2, v+2, radius, sign)
        if edge is None:
            return
        offsets.extend((u-x, v-y))
        rows.append(edge-v+y)
    return int(np.median(rows)), offsets


def measure(trees, planes, masks, indices, frame, fx, fy):
    """Return pixel evidence and heights above each root at its chosen range."""
    if (not frame or len(indices) != 3 or len(set(indices)) != 3 or
            len(planes) != 3 or len(masks) != 3 or min(fx, fy) <= 0 or
            any(a.shape != planes[0].shape for a in [*planes, *masks]) or
            any(np.array_equal(planes[i], planes[j]) for i, j in ((0, 1), (0, 2), (1, 2)))):
        return {}
    h, w = planes[0].shape
    basis = np.asarray(frame['basis'])
    radius = max(4, round(.012*h))
    window = round(.023*h)
    result = {}
    for tree in trees:
        checks = tree.get('checks') or []
        if ([c['index'] for c in checks] != list(indices[1:]) or not tree.get('crown')
                or tree.get('generated') or tree.get('envelope')):
            continue
        u, base = tree['u'], tree['base']
        shifts = [(c['foot'][0]-u, c['foot'][1]-base) for c in checks]
        distance = 2-tree['z']
        # A saved terrain may have a different pose from its raw frames.
        # Reject a stale stem plane even if the image seed still matches.
        a, b, c = basis @ [(u-w/2)/fx, (base-h/2)/fy, 1]
        eye = frame['eye']-tree['rise']
        if (c <= .1 or distance <= 2 or abs(distance/fx-tree['px']) > 1e-5 or
                abs(distance*a/c-tree['x']) > .001 or abs(distance*b/c-eye) > .001):
            continue
        upper, lower = [], []
        clearance = max(radius+1, round(.66*(base-tree['profile'][-1][1])))
        for x, top, *_ in tree['crown']:
            for sign, lo, hi, out in (
                    (-1, top-window, top+window, upper),
                    (1, base-round(.42*(base-top)), base-clearance, lower)):
                if sign > 0 and abs(x-u) < tree['radius']/tree['px'] + radius:
                    continue
                match = _trace(planes, masks, shifts, x, lo, hi, radius, sign)
                if not match:
                    continue
                y, shifts_at_edge = match
                _, b, c = basis @ [(x-w/2)/fx, (y-h/2)/fy, 1]
                if c <= .1:
                    continue
                height = eye - distance*b/c
                if .04 < height < 6.5:
                    # Reference column, row, root-relative height, then
                    # the two matched (du, dv) pairs in frame order.
                    out.append([x, y, round(float(height), 4), *shifts_at_edge])
        if (len(upper) >= 3 and len(lower) >= 2 and lower[0][0] < u < lower[-1][0]
                and min(q[2] for q in upper) > max(q[2] for q in lower) + .38):
            result[u] = dict(upper=upper, lower=lower, eye=round(eye, 5))
    return result
