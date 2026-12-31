"""Locate the two suspension lines of each seat in a fitted swing.

The two lines share a beam, a bottom height and a tilt across the beam.
Treat the disappearance of a line behind a mask as missing evidence.
"""
import cv2
import numpy as np


def _rope_peaks(scores):
    """One local maximum per rope, on a fixed 234-bin angular scan."""
    # Avoid importing the full signal toolkit during the first walk.
    # Collapse plateaus to their lower midpoint before suppressing nearby
    # candidates. The two endpoints have no evidence on their far side.
    edges = np.r_[0, np.flatnonzero(np.diff(scores))+1, len(scores)]
    peaks = []
    for left, right in zip(edges[1:-2], edges[2:-1]):
        if scores[left] >= .265 and scores[left] > max(scores[left-1], scores[right]):
            peaks.append((left+right-1)//2)
    selected = []
    for i in sorted(peaks, key=lambda k: (scores[k], k), reverse=True):
        if all(abs(i-j) >= 16 for j in selected):
            selected.append(i)
    return sorted(selected)


def _camera(shape, fx, fy, w, h):
    yaw, pitch = shape['yaw'], shape['pitch']
    c, s = np.cos(yaw), np.sin(yaw)
    cp, sp = np.cos(pitch), np.sin(pitch)
    def project(a, level, tilt=0):
        along = shape['inset'] + a*(shape['length']-2*shape['inset'])
        across = shape['side']*.5*shape['width'] + shape.get('cross',0) + tilt*(1-level)*shape['height']
        x = shape['near'] + along*s + across*c
        down = shape['eye'] - level*shape['height']
        depth = 1 + along*c - across*s
        z = depth*cp + down*sp
        return w/2+fx*x/z, h/2+fy*(down*cp-depth*sp)/z, z
    return project


def _pair_geometry(lines, project):
    # Point-to-line incidence in homogeneous pixel coordinates is linear
    # in the two hinge fractions and a common sideways displacement.
    a, b = [], []
    for i, line in enumerate(lines):
        x, y, u, v = line['pixel']
        slope = (u-x)/(v-y)
        def error(t, level, tilt):
            px, py, depth = project(t, level, tilt)
            return (px-x-(py-y)*slope)*depth
        for level in (1, .2):
            ref = error(0, level, 0)
            row = [0., 0., error(0, level, 1)-ref]
            row[i] = error(1, level, 0)-ref
            a.append(row)
            b.append(-ref)
    values, _, rank, _ = np.linalg.lstsq(a, b, rcond=None)
    start, end, tilt = values
    if (rank < 3 or max(abs(a@values-b)) > 3 or not .02 < start < end < .98
            or not .105 < end-start < .345 or abs(tilt) > .16):
        return
    return start, end, tilt


def _foot(lines, geometry, project, signals, masks, gap):
    # Locate where the long bright shaft ends, then the thinner horizontal
    # seat highlight under both attachment points. Check each frame alone.
    start, end, tilt = geometry
    h, w = masks.shape[1:]
    tracks = [np.array([[0., 0.], *line['shifts']]) for line in lines]
    levels = np.arange(.30, .045, -.0025)
    bases = []
    for a, offsets in zip((start, end), tracks):
        x, y, _ = project(a, levels, tilt)
        for (dx, dy), (_, response), mask in zip(offsets, signals, masks):
            u, v = np.rint(x+dx).astype(int), np.rint(y+dy).astype(int)
            if u.min() < gap or u.max() >= w-gap or v.min() < 0 or v.max() >= h:
                return
            if (mask[v, u] != 0).mean() > .24:
                return
            strength = np.clip((response[v, u]-3)/13, 0, 1)
            window = np.convolve(strength, np.ones(14)/14, 'valid')
            support = window[:-14]-window[14:]
            k = int(np.argmax(support))+14
            if support[k-14] < .47 or not .115 < levels[k] < .26:
                return
            bases.append(levels[k])
    if np.ptp(bases) > .029:
        return
    base = float(np.median(bases))
    # The visible ropes fork into short end fittings above the seat.
    # Search across their separation for a horizontal ridge, excluding
    # both ropes. A dark floor or foreground silhouette is not a seat.
    offsets = np.mean(tracks, axis=0)
    steps = base - np.arange(.008, .075, .0025)
    extent = np.linspace(start, end, 17)[2:-2]
    x, y, _ = project(extent[None], steps[:, None], tilt)
    hits = []
    for (dx, dy), (gray, _), mask in zip(offsets, signals, masks):
        u, v = np.rint(x+dx).astype(int), np.rint(y+dy).astype(int)
        if u.min()<0 or u.max()>=w or v.min()<gap or v.max()>=h-gap:
            return
        good = (mask[v,u] | mask[v-gap,u] | mask[v+gap,u]) == 0
        ridge = gray[v,u] - np.maximum(gray[v-gap,u], gray[v+gap,u])
        signal = np.median(np.where(good, ridge, -255), axis=1)
        k = int(np.argmax(signal))
        if signal[k] < 5 or k in (0, len(signal)-1):
            return
        hits.append(float(steps[k]))
    if np.ptp(hits) > .018 or np.median(hits) < .095:
        return
    return dict(level=round(float(np.median(hits)), 5), fork=round(base, 5),
                levels=np.round(hits, 5).tolist())


def measure(shape, gray, masks, valid, fx, fy, check, rgb):
    h, w = valid.shape
    project = _camera(shape, fx, fy, w, h)
    gap = max(3, round(.013*h))
    signals = []
    for g, mask in zip(gray, masks):
        light = cv2.GaussianBlur(g, (5, 5), max(.7, h/536)).astype('float32')
        response = light-np.maximum(np.roll(light, gap, 1), np.roll(light, -gap, 1))
        clear = cv2.erode((mask == 0).astype('uint8'), np.ones((1, 2*gap+1), 'uint8'))
        signals.append((light, response*clear))
    # Vote along near-vertical paths inside the two measured end frames.
    fractions = np.arange(.035, .97, .004)
    x, lower, _ = project(fractions, .2)
    _, upper, _ = project(fractions, .96)
    if np.ptp(x) < 12*gap or min(lower) < .22*h or max(lower) >= h:
        return
    rows = np.rint(np.linspace(np.maximum(upper+1, 1), lower, 160)).astype(int)
    response = signals[0][1]*valid
    best = np.zeros_like(fractions)
    angles = np.zeros_like(fractions)
    for slope in np.arange(-.08, .081, .004):
        cols = np.rint(x + slope*(rows-lower)).astype(int)
        good = (cols>=gap) & (cols<w-gap) & (rows<h)
        strength = response[rows.clip(0,h-1), cols.clip(0,w-1)]*good
        score = np.clip((strength-4)/14, 0, 1).mean(0)
        angles[score>best] = slope
        best = np.maximum(best, score)
    peaks = _rope_peaks(best)
    candidates = []
    for i in peaks:
        y, v = rows[0,i], rows[-1,i]
        if v-y < .26*h:
            continue
        line = [x[i]+angles[i]*(y-lower[i]), y, x[i]+angles[i]*(v-lower[i]), v]
        sample = check(line, gray, masks)
        if sample:
            candidates.append((i, sample))
    seats = [None, None]
    ranks = [0., 0.]
    for j, (i, a) in enumerate(candidates):
        for k, b in candidates[j+1:]:
            if abs(angles[i]-angles[k]) > .034:
                continue
            if not .11 < fractions[k]-fractions[i] < .34:
                continue
            which = int(fractions[i] > .5)
            if which != int(fractions[k] > .5):
                continue
            geom = _pair_geometry([a, b], project)
            if not geom:
                continue
            start, end, tilt = geom
            if not .09 < (start+end)/2-.5*which < .41:
                continue
            foot = _foot([a, b], geom, project, signals, masks, gap)
            rank = min(best[i], best[k])
            if foot and rank > ranks[which]:
                # Sample only the ridge between the two lines in the
                # reference frame. Do not borrow colour from a foreground mask.
                u, v, _ = project(np.linspace(start, end, 21)[3:-3], foot['level'], tilt)
                u, v = np.rint(u).astype(int), np.rint(v).astype(int)
                good = valid[v, u] > 0
                if good.sum() < 10:
                    continue
                foot['rgb'] = np.median(rgb[v[good], u[good]], axis=0).astype(int).tolist()
                ranks[which] = rank
                seats[which] = dict(foot, hinges=np.round([start, end], 5).tolist(),
                                    tilt=round(float(tilt), 5), lines=[a, b])
    if all(seats) and seats[1]['hinges'][0]-seats[0]['hinges'][1] < .115:
        return
    if any(seats):
        return seats
