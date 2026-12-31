"""Distant angular relief. A silhouette constrains direction, not range."""
import cv2
import numpy as np


def trace(gray, masked, rgb, traces, fx, fy, frame, registration=None):
    """Retain only skyline breaks shared by three unmasked video views."""
    if len(gray) != 3 or len(traces) != 2 or len(traces[1]) != 2:
        return None
    if any(np.array_equal(gray[i], gray[i-1]) for i in range(3)):
        return None
    h, w = rgb.shape[:2]
    if min(h, w) < 96:
        return None
    origin, views = traces
    upper = origin[:, 1] < .39*h
    if upper.sum() < 12 or np.ptp(origin[upper, 0]) < w*.28:
        return None
    transforms = [np.eye(2, 3)]
    errors = []
    for q in views:
        # A distant background has little parallax. Ignore foreground
        # tracks and do not extrapolate an unconstrained projective warp.
        matrix, inliers = cv2.estimateAffinePartial2D(
            origin[upper], q[upper], ransacReprojThreshold=max(1.5, w*.003))
        if matrix is None or not .80 < np.linalg.det(matrix[:, :2]) < 1.25:
            return None
        ok = inliers.ravel().astype(bool)
        points = origin[upper][ok]
        if len(points) < 10 or np.ptp(points[:, 0]) < .25*w:
            return None
        delta = points @ matrix[:, :2].T + matrix[:, 2] - q[upper][ok]
        errors.append(round(float(np.median(np.linalg.norm(delta, axis=1))), 2))
        transforms.append(matrix)

    offset = max(3, round(h*.011))
    low, high = round(.05*h), round(.41*h)
    xs = np.linspace(.012*w, .988*w, 80).astype(int)
    x, y = np.meshgrid(xs, np.arange(low, high))
    evidence = []
    for image, mask, matrix in zip(gray, masked, transforms):
        image = cv2.resize(image, (w, h)).astype('float32')
        mask = cv2.resize(mask.astype('uint8'), (w, h), interpolation=cv2.INTER_NEAREST)
        image = cv2.GaussianBlur(image, (0, 0), offset*.45)
        mask = cv2.dilate(mask, np.ones((offset*4+1,)*2, 'uint8'))
        u, v = (np.rint(a*x+b*y+c).astype(int) for a, b, c in matrix)
        valid = (u >= 0) & (u < w) & (v >= offset) & (v < h-offset)
        u, v = u.clip(0, w-1), v.clip(offset, h-offset-1)
        darkening = image[v-offset, u] - image[v+offset, u]
        evidence.append(np.where(valid & (mask[v, u] == 0), darkening, 0))

    # Pick the first supported edge below open sky, never a second
    # darker ridge, a wire below it or the rim of the moving subject.
    score = np.minimum.reduce(evidence)
    peak = (score >= 11) & (score == cv2.dilate(score, np.ones((offset*2+1, 1), 'uint8')))
    rows = np.where(peak.any(axis=0), low+peak.argmax(axis=0), np.nan)
    candidates = []
    for i, row in enumerate(rows):
        neighbours = rows[max(0, i-3):i+4]
        if (np.sum(np.abs(neighbours-row) < h*.045) < 3
                or abs(np.nanmedian(neighbours)-row) > h*.046):
            continue
        candidates.append((int(xs[i]), int(row)))
    if len(candidates) < 18:
        return None
    u, v = np.array(candidates).T
    if np.ptp(u) < w*.52 or np.ptp(np.percentile(v, [10, 90])) < h*.032:
        return None
    rays = np.stack([(u-w/2)/fx, (v-h/2)/fy, np.ones_like(u)])
    if frame:
        rays = np.asarray(frame['basis']) @ rays
    yaw = np.arctan2(rays[0], rays[2])
    slope = -rays[1]/np.hypot(rays[0], rays[2])
    if np.any(np.diff(yaw) <= 0) or np.min(slope) < .015 or np.max(slope) > .55:
        return None
    if registration is not None:
        registration.update(transforms=transforms, breaks=candidates)
    tint = np.median(rgb[v+offset*2, u], axis=0).astype(int).tolist()
    return dict(angles=np.column_stack([yaw, slope]).round(5).tolist(),
                color=tint, alignmentPx=errors, views=3)
