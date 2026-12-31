"""Recover posts that leave the two wide-angle views of an oblique fence.

The existing three cameras establish the rigid point cloud. Two closer views
supply the silhouette of the lost post, never an independent metric scale.
Keep the server-side eligibility check free of image library imports.
"""
import json


def pair(indices):
    """Two distinct frames early in a sweep, before the edge leaves the shot."""
    ref, *sides = indices
    for end in sorted(sides, key=lambda n: abs(n-ref)):
        gap = end-ref
        if abs(gap) < 3:
            continue
        step = (1 if gap > 0 else -1)*max(1, round(abs(gap)/6))
        a, b = ref+step, ref+2*step
        if a not in indices and b not in indices:
            return [a, b]


def candidate(rail):
    if not rail or rail.get('method') != 'oblique' or rail.get('postVersion'):
        return False
    camera = rail.get('camera')
    return bool(camera and not camera.get('basis') and
                any(not a.get('contact') and len(a.get('checks', [])) < 2
                    for a in rail.get('anchors', [])))


def _older(job, ids, extra, gray, masks):
    """Use an old clip only when all three saved luminance frames match."""
    import cv2
    import numpy as np
    from step1_cut import read, letterbox
    source = json.loads((job/'track.json').read_text())['source']
    start, length = source['start'], source['seconds']
    video = next(iter(sorted(job.glob('video.*'))), None)
    if video is None or not 0 < length <= 12 or min(ids) < ids[0]:
        return
    # The saved cut starts at the reference frame, not necessarily index 0.
    starts = [start]
    if start > 0 and not source.get('timed'):
        starts.append(max(0., start-.005))
    for first in starts:
        _, frames = read(video, first, start+length)
        if len(frames) <= max(ids)-ids[0]:
            continue
        frames, _ = letterbox(frames)
        def image(i):
            return cv2.cvtColor(frames[i-ids[0]], cv2.COLOR_BGR2GRAY)
        if not all(np.array_equal(image(i), g) for i, g in zip(ids, gray)):
            continue
        # Old jobs have masks only for the three original cameras. Exclude
        # the neighbouring silhouettes and their edges in the new pair.
        end = min((j for j in (1, 2) if ids[j] > extra[-1]), key=lambda j: ids[j])
        block = cv2.dilate(masks[0] | masks[end], np.ones((5, 5), 'uint8'))
        return [image(i) for i in extra], [block, block]


def _pose(reference, image, mask, points, xyz, K, predicted):
    """Resect the intermediate camera using only vetted background tracks."""
    import cv2
    import numpy as np
    h, w = reference.shape
    args = dict(winSize=(19, 19), maxLevel=2, flags=cv2.OPTFLOW_USE_INITIAL_FLOW)
    q, ok, _ = cv2.calcOpticalFlowPyrLK(reference, image, points, predicted.copy(), **args)
    if q is None:
        return
    back, rev, _ = cv2.calcOpticalFlowPyrLK(image, reference, q, points.copy(), **args)
    if back is None:
        return
    x, y = np.rint(q).astype(int).T
    valid = (ok & rev).ravel().astype(bool) & (np.linalg.norm(back-points, axis=1) < .65)
    valid &= (x >= 0) & (x < w) & (y >= 0) & (y < h)
    valid &= mask[y.clip(0, h-1), x.clip(0, w-1)] == 0
    if valid.sum() < 22:
        return
    success, rot, trans, ids = cv2.solvePnPRansac(
        xyz[valid], q[valid], K, None, iterationsCount=120,
        reprojectionError=1.5, flags=cv2.SOLVEPNP_EPNP)
    if not success or len(ids) < max(20, .65*valid.sum()):
        return
    keep = np.flatnonzero(valid)[ids.ravel()]
    xspan, yspan = np.ptp(points[keep], axis=0)
    if xspan < .36*w or yspan < .135*h or np.ptp(xyz[keep, 2]) < .8:
        return
    rot, trans = cv2.solvePnPRefineLM(xyz[keep], q[keep], K, None, rot, trans)
    uv = cv2.projectPoints(xyz[keep], rot, trans, K, None)[0][:, 0]
    err = np.linalg.norm(uv-q[keep], axis=1)
    R = cv2.Rodrigues(rot)[0]
    if not np.isfinite(err).all() or np.percentile(err, 90) > .95 or (xyz[keep]@R[2]+trans[2,0]).min() <= .1:
        return
    return np.column_stack((K@R@np.linalg.inv(K), K@trans)), [len(keep), round(float(np.median(err)), 3)]


def measure(job, rail, ids, scale):
    """Return small per-post patches. Never write to the original survey."""
    import cv2
    import numpy as np
    from landform import _triangulated
    from fencerow import _verify
    from post_ground import fit
    extra = pair(ids)
    if not extra or len(set(ids)) != 3 or min(ids) < 0 or not scale > 0:
        return
    cam = rail['camera']
    fx, fy, w, h = (cam[k] for k in ('fx', 'fy', 'width', 'height'))
    K = np.array([[fx, 0, w/2], [0, fy, h/2], [0., 0., 1.]])
    with np.load(job/'views.npz') as v:
        if v['indices'].tolist() != ids or not bool(v.get('separated', True)):
            return
        gray, masks = v['gray'], v['masked']
        if gray.ndim != 3 or gray.shape != masks.shape or len(gray) != 3:
            return
        survey = _triangulated(job, gray.shape[1:], ids)
        if survey is None or len(survey[0]) < 22:
            return
        if 'nearIndices' in v:
            if v['nearIndices'].tolist() != extra:
                return
            near, excluded = v['nearGray'], v['nearMasked']
        else:
            decoded = _older(job, ids, extra, gray, masks)
            if decoded is None:
                return
            near, excluded = decoded
    if np.shape(near) != (2, *gray.shape[1:]) or np.shape(excluded) != np.shape(near):
        return
    views, blocked = [gray[0], *near], [masks[0], *excluded]
    if any(np.array_equal(a, b) for a in near for b in gray) or np.array_equal(*near):
        return
    points, depths, wide = survey
    ratio = np.float32([w/gray.shape[2], h/gray.shape[1]])
    if abs(ratio[0]-ratio[1]) > .005:
        return
    if (h, w) != gray.shape[1:]:
        views = [cv2.resize(g, (w, h), interpolation=cv2.INTER_AREA) for g in views]
        blocked = [(cv2.resize(m.astype('float32'), (w, h), interpolation=cv2.INTER_AREA)>0).astype('uint8')
                   for m in blocked]
    points = np.float32(points*ratio)
    xyz = (np.c_[points, np.ones(len(points))] @ np.linalg.inv(K).T)*(depths*scale)[:, None]
    projectors, stats = [], []
    for i, g, mask in zip(extra, views[1:], blocked[1:]):
        # Interpolation only seeds optical flow. Fit each camera independently.
        j = min((k for k in (1, 2) if (ids[k]-i)*(i-ids[0])>0), key=lambda k: abs(ids[k]-i))
        guess = points
        if wide is not None and wide.shape == (3, *points.shape):
            guess = np.float32(points+(wide[j]-wide[0])*ratio*((i-ids[0])/(ids[j]-ids[0])))
        pose = _pose(views[0], g, mask, points, xyz, K, guess)
        if pose is None:
            return
        projectors.append(pose[0])
        stats.append(pose[1])
    result = []
    for p in rail['anchors']:
        if p.get('contact') or len(p.get('checks', [])) >= 2:
            continue
        u, top, bottom = p['pixel']
        d = 2-p['z']
        prior = dict(u=u, top=top, bottom=bottom, width=2*p['radius']*fx/d)
        checks = _verify(prior, d, views, blocked, projectors)
        if len(checks) != 2 or min(c[0] for c in checks) < .78:
            continue
        shape = fit(dict(p, checks=checks), d, views, blocked, projectors, K, None, cam['eye'])
        if not shape or abs(shape['x']-p['x']) > max(.055, p['radius']):
            continue
        if sum(s[3] >= 2 for s in shape['contact']['shape']) < 7:
            continue
        if p.get('ties') and 'tieOrigin' in p:
            # Preserve tie heights in world coordinates when the foot moves.
            ties = (np.asarray(p['ties'])*p['height']+p['tieOrigin']-shape['contact']['y'])/shape['height']
            if ties.min() < .055 or ties.max() > .968:
                continue
            shape['ties'] = np.round(ties, 5).tolist()
        result.append(dict(pixel=p['pixel'], prior=[p['x'], p['z'], p['height']],
                           fields=dict(**shape, checks=checks, tracked=True, postFrames=[ids[0], *extra])))
    if result:
        return dict(posts=result, cameras=stats, frames=extra)


def recover(job, rail, ids, scale):
    """Optional evidence must never prevent a walk from opening."""
    import cv2
    import numpy as np
    try:
        if candidate(rail):
            return measure(job, rail, ids, scale)
    except (cv2.error, OSError, ValueError, IndexError, TypeError, KeyError, AttributeError,
            ArithmeticError, np.linalg.LinAlgError):
        return
