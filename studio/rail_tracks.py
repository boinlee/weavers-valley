"""Measure a front-facing fence when the video has too little parallax.

The similarity transforms register image evidence only. Depth remains a
ground-ray estimate bounded by the walking tile, not a stereo measurement.
"""
import cv2
import numpy as np
from scipy.signal import find_peaks

from post_ground import registered_contact


def _register(anchors, frames, masks):
    """Track six locations per post and reject unsupported row transforms."""
    points = np.float32([[u, y] for post in anchors for u, t, b in [post['pixel']]
                         for y in np.linspace(t, b, 6)]).reshape(-1, 1, 2)
    h, w = frames[0].shape
    window = (max(15, round(w*.026) | 1),)*2

    def visible(mask, pt):
        x, y = np.rint(pt[:, 0]).astype(int).T
        return ((x >= 0) & (x < w) & (y >= 0) & (y < h) &
                (mask[y.clip(0, h-1), x.clip(0, w-1)] == 0))

    transforms, checks = [], []
    for i in (1, 2):
        ref, frame = frames[0], frames[i]
        if any(np.array_equal(frame, prior) for prior in frames[:i]):
            return
        p, ok, _ = cv2.calcOpticalFlowPyrLK(ref, frame, points, None, winSize=window, maxLevel=2)
        if p is None:
            return
        back, rev, _ = cv2.calcOpticalFlowPyrLK(frame, ref, p, None, winSize=window, maxLevel=2)
        if back is None:
            return
        error = np.linalg.norm((back-points)[:, 0], axis=1)
        valid = (ok & rev).ravel().astype(bool) & (error < 1)
        valid &= visible(masks[0], points) & visible(masks[i], p)
        if valid.sum() < 15:
            return
        transform, inliers = cv2.estimateAffinePartial2D(points[valid], p[valid], ransacReprojThreshold=1.2)
        if transform is None or not .93 < np.linalg.det(transform[:, :2]) < 1.07:
            return
        valid[valid] = inliers.ravel() != 0
        travel = np.linalg.norm((p-points)[valid, 0], axis=1)
        if (valid.sum() < 15 or not .45 < np.median(travel) < .065*w or
                np.ptp(points[valid, 0, 0]) < .4*w):
            return
        projection = np.eye(3, 4)
        projection[:2, :3] = transform
        transforms.append(projection)
        checks.append([[int(good.sum()), round(float(np.median(err[good])), 3)] if good.any() else [0, 0.]
                       for good, err in zip(valid.reshape(-1, 6), error.reshape(-1, 6))])
    return transforms, list(zip(*checks))


def _timber(rgb, prior, depth, fx, checks):
    # The initial line may follow an edge. Refine its centre, width and
    # inclination from the coloured core before checking both side edges.
    h, w = rgb.shape[:2]
    u, top, foot = prior['pixel']
    side = round(.026*w)
    x0, x1 = max(0, u-side), min(w, u+side+1)
    lo, hi = max(0, top-round(.065*h)), min(h, foot+round(.028*h))
    r, g, b = rgb[lo:hi, x0:x1].astype('float32').transpose(2, 0, 1)
    colour = np.minimum(r-b, (r-g)*1.6)
    peak = colour.max(1)
    good = np.flatnonzero(peak > max(15, .17*peak.max()))
    if len(good) < .55*(foot-top):
        return
    inside = colour[good] > np.maximum(15, .54*peak[good, None])
    width = inside.sum(1)
    centre = (inside*np.arange(x0, x1)).sum(1)/width
    slope, zero = np.polyfit(good+lo, centre, 1)
    if abs(slope) > .23 or np.median(np.abs(slope*(good+lo)+zero-centre)) > 2.5:
        return
    y0, y1 = int(good[0]+lo), round((good[-1]+lo+foot)*.5)
    if not .07*h < y1-y0 < .5*h:
        return
    mid = round(float(zero+slope*(y0+y1)*.5))
    tone = np.percentile(rgb[lo+good, np.rint(centre).astype(int)], 60, axis=0)
    return dict(pixel=[mid, y0, y1], lean=round(float(-slope*(y1-y0)*depth/fx), 4),
                radius=round(float(np.clip(.5*np.median(width), .003*w, .02*w)*depth/fx), 4),
                checks=checks, tracked=True, rgb=tone.astype(int).tolist())


def _contrast(frames, masks, transforms, x, y):
    """Positive response requires two lighter flanks in the same frame."""
    yy, xx = np.meshgrid(y, x, indexing='ij')
    flank = max(3, round(.0093*frames.shape[1]))
    results = []
    for g, mask, tr in zip(frames, masks, [np.eye(3, 4), *transforms]):
        u = tr[0, 0]*xx+tr[0, 1]*yy+tr[0, 2]
        v = tr[1, 0]*xx+tr[1, 1]*yy+tr[1, 2]
        uv = np.stack([u, v], -1).astype('float32')
        blocked = cv2.remap(mask, uv, None, cv2.INTER_NEAREST, borderValue=1)
        image = cv2.remap(g, uv, None, cv2.INTER_LINEAR).astype('float32')
        below = np.roll(image, flank, axis=0)-image
        above = np.roll(image, -flank, axis=0)-image
        response = np.minimum(below, above)
        response[cv2.dilate(blocked, np.ones((2*flank+1, 1), 'uint8')) != 0] = 0
        response[:flank] = response[-flank:] = 0
        results.append(response.clip(0, 48))
    return np.asarray(results)


def _lines(left, right, frames, masks, transforms, fx):
    u, top, _ = left['pixel']
    v, head, _ = right['pixel']
    d = np.mean([2-p['z'] for p in (left, right)])
    margin = max(.13, 1.55*max(left['radius'], right['radius'])*fx/d/abs(v-u))
    if margin > .34 or abs(v-u) < 34:
        return
    base = np.mean([np.median(p['contact']['rows']) for p in (left, right)])
    length = base-.5*(top+head)
    grid = np.linspace(margin, 1-margin, 48)
    x = u + (v-u)*grid
    y = np.arange(int(min(top, head)-.16*length), int(base+.14*length))
    scores = _contrast(frames, masks, transforms, x, y)
    field = np.median(scores, axis=0)
    profile = np.median(field, axis=1)
    peaks, _ = find_peaks(profile, height=2.6, distance=max(5, .08*length), prominence=1.9)
    peaks = [i for i in peaks if .5*(top+head) < y[i] < base-1]
    if not 3 <= len(peaks) <= 8:
        return
    spacing = np.diff(y[peaks])
    if spacing.max() > 1.7*spacing.min() or np.ptp(y[peaks]) < .44*length:
        return
    wires = []
    for i in reversed(peaks):
        radius = max(3, round(np.median(spacing)*.33))
        band = field[i-radius:i+radius+1]
        if len(band) < 2*radius+1:
            return
        rows = y[i-radius]+band.argmax(0)
        strong = band.max(0) >= 3
        if strong.mean() < .5:
            return
        # Fit the two tie heights and a downward bow. Clamp the latter
        # so tiny texture variations cannot produce a kink in the cable.
        t = (x-left['contact']['u'])/(right['contact']['u']-left['contact']['u'])
        a = np.column_stack([1-t, t, 4*t*(1-t)])
        keep = strong
        for _ in range(3):
            fit = np.linalg.lstsq(a[keep], rows[keep], rcond=None)[0]
            fit[2] = np.clip(fit[2], 0, .21*spacing.min())
            fit[:2] = np.linalg.lstsq(a[keep, :2], rows[keep]-fit[2]*a[keep, 2], rcond=None)[0]
            keep = strong & (np.abs(rows-a@fit) < 2.25)
            if keep.mean() < .45:
                return
        wires.append(fit.tolist())
    return wires


def detect(job, rail, rgb, fx, fy, eye, frame):
    if frame is not None or not rail or not (job/'views.npz').exists():
        return
    h, w = rgb.shape[:2]
    with np.load(job/'views.npz') as views:
        if len(set(views['indices'].tolist())) != 3 or bool(views.get('separated', False)):
            return
        gray, masks = views['gray'], views['masked']
    if gray.shape != masks.shape or gray.ndim != 3 or len(gray) != 3:
        return
    if gray.shape[1:] != (h, w):
        # Landform caps the survey at 1200 px. Preserve the same pixel
        # domain for wider videos, including a conservative exclusion mask.
        vh, vw = gray.shape[1:]
        if vw <= w or abs(vh*w/vw-h) > 1:
            return
        gray = np.stack([cv2.resize(g, (w, h), interpolation=cv2.INTER_AREA) for g in gray])
        masks = np.stack([cv2.resize(m.astype('float32'), (w, h), interpolation=cv2.INTER_AREA) > 0
                          for m in masks]).astype('uint8')
    registration = _register(rail['anchors'], gray, masks)
    if not registration:
        return
    transforms, checks = registration
    camera = dict(width=w,height=h,fx=round(float(fx),5),fy=round(float(fy),5),eye=round(float(eye),5))
    K = np.array([[fx, 0, w/2], [0, fy, h/2], [0, 0, 1.]])
    posts = []
    for prior, votes in zip(rail['anchors'], checks):
        d = 2-prior['z']
        if min(v[0] for v in votes)<4 or abs(prior['x'])<1.75:
            continue
        post = _timber(rgb, prior, d, fx, votes)
        if not post:
            continue
        contact = registered_contact(post, d, gray, masks, transforms, K, None, eye, contrast=8)
        if not contact or abs(contact['x']) < 1.75:
            continue
        post.update(contact)
        posts.append(post)
    rows = []
    for sign in (-1, 1):
        row = sorted((p for p in posts if p['x']*sign>0), key=lambda p: sign*p['x'])
        if len(row)<2:
            return
        for p, q in zip(row, row[1:]):
            if np.hypot(p['x']-q['x'], p['z']-q['z'])>2.55:
                return
            lines = _lines(p, q, gray, masks, transforms, fx)
            if not lines:
                return
            rows.append((p, q, lines))
    if len(set(len(lines) for _, _, lines in rows))!=1:
        return
    # A single attachment belongs to both adjacent spans. Estimate the
    # height at the post, not a fixed fraction of a taller brace.
    for p in posts:
        observations = [np.asarray(lines)[:, int(b is p)] for a, b, lines in rows if a is p or b is p]
        base = np.median(p['contact']['rows'])
        ties = (base-np.mean(observations, axis=0))*(2-p['z'])/fy
        # A thin wire close to the snow can disappear below the walking
        # surface. Limit this extrapolation to the lowest tie.
        if ties[0] < -.024 or ties[-1] > p['height']+.018:
            return
        ties[0] = max(.066, ties[0])
        ties[-1] = min(p['height']-.022, ties[-1])
        if np.min(np.diff(ties)) < .084:
            return
        p['ties'] = np.round(ties/p['height'], 5).tolist()
    cables = []
    for a, b, lines in rows:
        records = []
        for j, (_, _, bend) in enumerate(lines):
            # Mark only bands that agree in two or more registered frames.
            t = np.linspace(.09, .91, 36)
            x = a['contact']['u']*(1-t)+b['contact']['u']*t
            def row(p):
                return np.median(p['contact']['rows'])-p['ties'][j]*p['height']*fy/(2-p['z'])
            y = row(a)*(1-t)+row(b)*t+4*bend*t*(1-t)
            lo, hi = int(y.min())-12, int(y.max())+13
            field = _contrast(gray, masks, transforms, x, np.arange(lo, hi))
            k = np.rint(y-lo).astype(int)
            hits = field[:, k[None, :]+np.arange(-2, 3)[:, None], np.arange(len(t))].max(1) >= 3
            agreement = hits.sum(0)>=2
            bands = sum(1<<i for i, n in enumerate(agreement.reshape(9, 4).sum(1)) if n>=3)
            views = sum(1<<i for i, n in enumerate(hits.mean(1)) if n>=.35)
            sag = bend*(2-(a['z']+b['z'])*.5)/fy
            record = [round(float(sag), 4), views, round(100*float(agreement.mean())), bands]
            records.append(record if agreement.mean()>=.45 and views.bit_count()>=2 else None)
        if sum(bool(q) for q in records) < len(lines)*.6:
            return
        cables.append(dict(ends=[a['pixel'][0], b['pixel'][0]], lines=records))
    levels = np.median([p['ties'] for p in posts], axis=0)
    return dict(rail, method='tracked', anchors=posts, levels=np.round(levels, 5).tolist(),
                camera=camera, sag=0., cables=cables)
