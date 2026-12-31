"""Refine SHARP depth along its original rays using two independent video views.

We keep the two-layer grid intact for clean, step2_around and pack_example.
Absolute scale comes from the reference scene. Never infer depth from a pan.
"""
import json
import os

import cv2
import numpy as np


def collect(job, frames, masks, ref, transforms):
    """Choose separated views. Keep compact side-view colour for terrain stereo."""
    if len(frames) < 3 or os.getenv("VALLEY_MULTIVIEW") == "0":
        return
    h, w = frames[ref].shape[:2]
    shifts = np.array([(t @ [w / 2, h / 2, 1])[0] - w / 2 for t in transforms])
    valid = np.flatnonzero((abs(shifts) > 2) & (abs(shifts) < .28 * w))
    first = valid[abs(shifts[valid]).argmax()] if len(valid) else ref
    rest = valid[abs(shifts[valid] - shifts[first]) > 2]
    separated = len(rest) > 0
    if separated:
        opposite = rest[shifts[rest] * shifts[first] < 0]
        second = (opposite[abs(shifts[opposite]).argmax()] if len(opposite)
                  else rest[abs(shifts[rest] - .6 * shifts[first]).argmin()])
    else:
        # A stationary camera still gives temporal evidence for edges and
        # ground. Never feed those tracks to a depth triangulator.
        timeline = np.arange(len(frames))
        first = abs(timeline - ref).argmax()
        second = np.minimum(abs(timeline - ref), abs(timeline - first)).argmax()
    ids = [ref, first, second]
    gray = [cv2.cvtColor(frames[i], cv2.COLOR_BGR2GRAY) for i in ids]
    excluded = [cv2.dilate(masks[i].astype('uint8'), np.ones((17, 17), 'uint8')) for i in ids]
    # Stationary shots also use colour for light and surface estimates.
    chroma = side_chroma([frames[first], frames[second]])
    # A wide baseline loses foreground objects through the frame edges.
    # Keep a short pair with actual exclusion masks for these shots only.
    # Neither image enters the world download or the wide-camera solve.
    nearby = {}
    if separated and abs(shifts[first]) > .06*w:
        from post_views import pair
        early = pair(ids)
        if early:
            nearby = dict(nearIndices=early,
                          nearGray=[cv2.cvtColor(frames[i], cv2.COLOR_BGR2GRAY) for i in early],
                          nearMasked=[cv2.dilate(masks[i].astype('uint8'), np.ones((17, 17), 'uint8'))
                                      for i in early])
    np.savez_compressed(job / 'views.npz', gray=gray, masked=excluded, indices=ids,
                        separated=separated, chroma=chroma, **nearby)


def side_chroma(frames):
    """Quarter-resolution colour differences, never sent to the web client."""
    return np.stack([cv2.resize(cv2.cvtColor(f, cv2.COLOR_BGR2YCrCb)[:, :, 1:],
                                (max(1, f.shape[1]//4), max(1, f.shape[0]//4)),
                                interpolation=cv2.INTER_AREA) for f in frames])


def matches(gray, mask, points):
    """Keep the same physical corners in ALL views, with a reverse-flow check."""
    valid = np.ones(len(points), bool)
    views = []
    h, w = gray[0].shape
    for g, m in zip(gray[1:], mask[1:]):
        dst, ok, err = cv2.calcOpticalFlowPyrLK(gray[0], g, points, None)
        back, rev, _ = cv2.calcOpticalFlowPyrLK(g, gray[0], dst, None)
        x, y = np.rint(dst).astype(int).T
        valid &= (ok[:, 0] > 0) & (rev[:, 0] > 0) & (err[:, 0] < 16)
        valid &= (np.linalg.norm(back - points, axis=1) < .8)
        valid &= (x >= 6) & (x < w - 6) & (y >= 6) & (y < h - 6)
        valid &= m[y.clip(0, h-1), x.clip(0, w-1)] == 0
        views.append(dst)
    return points[valid], [p[valid] for p in views]


def pair_depth(p, q, K, rotation, translation, parallax, min_parallax=3.):
    """Triangulate one pair, rejecting rays behind either camera and bad fits."""
    base = K @ np.eye(3, 4)
    P = K @ np.column_stack((rotation,translation))
    X = cv2.triangulatePoints(base, P, p.T.astype(float), q.T.astype(float))
    with np.errstate(divide='ignore', invalid='ignore'):
        X /= X[3]
        v = P @ X
        err = np.linalg.norm(v[:2]/v[2] - q.T, axis=0)
        err0 = np.linalg.norm((base @ X)[:2]/X[2] - p.T, axis=0)
        good = (X[2]>.05) & (v[2]>0) & (parallax>=min_parallax) & (err<.9) & (err0<.9)
    return np.where(good, X[2], np.nan)


def relative_depth(traces, poses, K):
    """Depth ratio of two long supports, independent of baseline scale.

    Only use poses already accepted for the scene. A distant tube can lack
    enough disparity for individual metric depths. Retain a relative estimate
    only when two independent ratios agree across well distributed samples.
    """
    if len(poses)!=2 or len(traces)!=2:
        return None
    # Apply the same support mask to each baseline. A disparity cutoff
    # otherwise biases one view toward the nearer end of a slanted tube.
    groups,counts = [],[]
    for p,views in traces:
        if len(p)<10 or len(views)!=2:
            return None
        rays = np.c_[p, np.ones(len(p))] @ np.linalg.inv(K).T
        depths = []
        for pose,q in zip(poses,views):
            R = np.array(pose['rotation'])
            translation = -R @ np.array(pose['centre'])
            proj = rays @ R.T @ K.T
            residual = np.linalg.norm(proj[:,:2]/proj[:,2:] - q,axis=1)
            depths.append(pair_depth(p,q,K,R,translation,residual,min_parallax=2.))
        depths = np.stack(depths)
        valid = np.isfinite(depths).all(axis=0)
        if valid.sum()<10 or np.ptp(p[valid,1]) < .55*np.ptp(p[:,1]):
            return None
        depths = depths[:,valid]
        d = np.median(depths,axis=1)
        if (np.median(abs(depths-d[:,None]),axis=1) > .16*d).any():
            return None
        groups.append(d)
        counts.append(int(valid.sum()))
    ratios = (groups[1]/groups[0]).tolist()
    mean = sum(ratios)*.5
    if not 1.08<mean<2.35 or abs(ratios[1]-ratios[0])>.08*mean:
        return None
    return dict(ratio=round(mean,4), estimates=[round(v,4) for v in ratios], counts=counts)


def wide_matches(gray, mask):
    """Reacquire corners that travelled farther than the optical flow pyramid."""
    sift = cv2.SIFT_create(nfeatures=4500, contrastThreshold=.012, edgeThreshold=12)
    matcher = cv2.BFMatcher()
    h, w = gray[0].shape
    def describe(g, m):
        keys, d = sift.detectAndCompute(g, (m == 0).astype('uint8'))
        if d is None or len(keys) < 50:
            return None, None
        # RootSIFT handles contrast changes on small foreground surfaces.
        return np.float32([k.pt for k in keys]), np.sqrt(d / np.maximum(d.sum(1, keepdims=True), 1))

    p, ref = describe(gray[0], mask[0])
    if ref is None:
        return None
    keep = np.ones(len(p), bool)
    views = []
    for g, m in zip(gray[1:], mask[1:]):
        q, d = describe(g, m)
        if d is None:
            return None
        pairs = matcher.knnMatch(ref, d, k=2)
        idx = np.array([a.trainIdx for a, _ in pairs])
        rev = np.array([a.trainIdx for a in matcher.match(d, ref)])
        keep &= np.array([a.distance < .81*b.distance for a, b in pairs])
        keep &= (rev[idx] == np.arange(len(p)))
        views.append(q[idx])
    if keep.sum() < 50:
        return None

    # SIFT may return several orientations of the same physical point.
    p, ii = np.unique(p[keep], axis=0, return_index=True)
    good = np.ones(len(p), bool)
    tracked = []
    cfg = dict(flags=cv2.OPTFLOW_USE_INITIAL_FLOW, winSize=(13, 13), maxLevel=1)
    for q, g, m in zip(views, gray[1:], mask[1:]):
        seed = q[keep][ii]
        dst, ok, err = cv2.calcOpticalFlowPyrLK(gray[0], g, p, seed.copy(), **cfg)
        back, rev, _ = cv2.calcOpticalFlowPyrLK(g, gray[0], dst, p.copy(), **cfg)
        good &= (ok[:, 0] > 0) & (rev[:, 0] > 0) & (err[:, 0] < 20)
        good &= (np.linalg.norm(back-p, axis=1) < .8) & (np.linalg.norm(seed-dst, axis=1) < 2.5)
        x, y = np.rint(dst).astype(int).T
        good &= (x >= 6) & (x < w-6) & (y >= 6) & (y < h-6)
        good &= m[y.clip(0, h-1), x.clip(0, w-1)] == 0
        tracked.append(dst)
    if good.sum() < 50:
        return None
    return p[good], [q[good] for q in tracked]


def _wide_estimate(gray, mask, depth, K):
    """Recover large baselines without fitting camera rotation to far scenery alone."""
    tracks = wide_matches(gray, mask)
    if tracks is None:
        return None
    p, views = tracks
    x, y = p.astype(int).T
    z = depth[y, x]
    rays = np.c_[p, np.ones(len(p))] @ np.linalg.inv(K).T
    valid = np.isfinite(z) & (z > .05) & (mask[0][y, x] == 0)
    poses, estimates = [], []
    for q in views:
        # A pure turn, a flat wall or a single moving layer gives no depths.
        _, flat = cv2.findHomography(p, q, cv2.RANSAC, 1.4)
        if flat is None or flat.mean() > .90:
            return None
        E, inliers = cv2.findEssentialMat(p, q, K, method=cv2.USAC_MAGSAC, prob=.999, threshold=.9)
        if E is None or E.shape != (3, 3) or inliers.mean() < .65:
            return None
        _, R, t, front = cv2.recoverPose(E, p, q, K, mask=inliers)
        proj = rays @ R.T @ K.T
        parallax = np.linalg.norm(proj[:, :2]/proj[:, 2:] - q, axis=1)
        unit = pair_depth(p, q, K, R, t, parallax, min_parallax=8.)
        fit = (front[:, 0] > 0) & np.isfinite(unit) & valid
        if fit.sum() < max(35, len(p)*.22):
            return None
        # Only the robust scale comes from the reference depth. Estimate it
        # independently for each camera, then require agreement on each ray.
        gains = z[fit] / unit[fit]
        scale = np.median(gains)
        centre = (-R.T @ t).ravel() * scale
        if (np.median(abs(gains-scale)) > .14*scale or
                not .008 < abs(centre[0])/np.median(z[fit]) < .45):
            return None
        poses.append(dict(centre=centre.tolist(), rotation=R.tolist(), inliers=int(fit.sum()),
                          parallax_px=round(float(np.median(parallax[fit])), 3)))
        estimates.append(np.where(fit, unit*scale, np.nan))
    a, b = estimates
    measured = .5*(a+b)
    keep = valid & (abs(a-b) < .07*z) & (abs(measured-z) < .2*z)
    if keep.sum() < max(30, len(p)*.16) or np.ptp(p[keep], axis=0).min() < min(depth.shape)*.35:
        return None
    if np.median(np.linalg.norm((views[0]-views[1])[keep], axis=1)) < 3:
        return None
    for q in views:
        _, flat = cv2.findHomography(p[keep], q[keep], cv2.RANSAC, 1.1)
        if flat is None or flat.mean() > .96:
            return None
    report = dict(applied=False, method='wide', poses=poses, tracks=len(p), consistent=int(keep.sum()),
                  disagreement=round(float(np.median(abs(a[keep]-b[keep])/measured[keep])), 5),
                  wideTracks=np.stack([p[keep]]+[q[keep] for q in views]).astype(float).round(3).tolist())
    return (p[keep], z[keep], measured[keep]), report


def estimate(gray, mask, depth, K):
    support, report = _flow_estimate(gray, mask, depth, K)
    if support is not None or report['reason'] == 'no_features':
        return support, report
    # Static views never need descriptor matching. Leave the common short
    # baseline path and its subpixel precision unchanged.
    if any(np.array_equal(gray[0], q) for q in gray[1:]):
        return support, report
    recovered = _wide_estimate(gray, mask, depth, K)
    return recovered if recovered is not None else (support, report)


def _flow_estimate(gray, mask, depth, K):
    """PnP, parallax tests, then triangulation in metric reference coordinates."""
    features = cv2.goodFeaturesToTrack(gray[0], 4500, .003, 5, mask=(mask[0] == 0).astype('uint8'))
    report = dict(applied=False, poses=[])
    def skip(reason):
        report['reason'] = reason
        return None, report

    if features is None:
        return skip('no_features')
    p, views = matches(gray, mask, features[:, 0])
    report['tracks'] = len(p)
    if len(p) < 50:
        return skip('few_tracks')
    x, y = p.astype(int).T
    z = depth[y, x]
    rays = np.c_[p, np.ones(len(p))] @ np.linalg.inv(K).T
    good = (z > .05) & np.isfinite(z)
    if good.sum() < 50:
        return skip('few_depths')
    xyz = rays * z[:, None]
    estimates = []
    for q in views:
        ok, rv, tv, ids = cv2.solvePnPRansac(xyz[good], q[good], K, None,
            iterationsCount=200, reprojectionError=2.4, confidence=.999, flags=cv2.SOLVEPNP_EPNP)
        if not ok or len(ids) < max(35, good.sum() * .45):
            return skip('unstable_pose')
        ix = np.where(good)[0][ids[:, 0]]
        R = cv2.Rodrigues(rv)[0]
        centre = (-R.T @ tv).ravel()
        med = float(np.median(z[ix]))
        proj = rays @ R.T @ K.T
        parallax = np.linalg.norm(proj[:, :2] / proj[:, 2:] - q, axis=1)
        report['poses'].append(dict(centre=centre.tolist(), rotation=R.tolist(),
            inliers=len(ids), parallax_px=round(float(np.median(parallax[ix])), 3)))
        if not .003 < abs(centre[0]) / med < .35 or np.median(parallax[ix]) < 3:
            return skip('low_or_excessive_parallax')
        if np.ptp(p[ix], axis=0).min() < min(depth.shape) * .35:
            return skip('narrow_support')
        # A single homography explaining everything is not evidence of depth.
        _, flat = cv2.findHomography(p[ix], q[ix], cv2.RANSAC, 1.1)
        if flat is None or flat.mean() > .96:
            return skip('planar_or_rotation')
        estimates.append(pair_depth(p,q,K,R,tv,parallax))
    a, b = estimates
    keep = good & (np.abs(a - b) < .07 * z) & (np.abs((a + b) / 2 - z) < .2 * z)
    report['consistent'] = int(keep.sum())
    if keep.sum() < max(24, len(p) * .12):
        return skip('inconsistent_depths')
    return (p[keep], z[keep], ((a + b) * .5)[keep]), report


def refine(job, *, private_cloud=None):
    """Optionally refine a private, copy-on-write cloud for in-memory use."""
    import clean
    target = job / 'scene/scene.ply'
    camera = json.loads((job / 'scene/camera.json').read_text())
    hole = cv2.imread(str(job / 'hole.png'), 0)
    if hole is not None:
        cv2.imwrite(str(job / 'observed.png'), (hole == 0).astype('uint8') * 255)
    if not (job / 'views.npz').exists() or os.getenv('VALLEY_MULTIVIEW') == '0':
        return dict(applied=False, reason='no_separated_views')
    with np.load(job / 'views.npz') as data:
        gray, mask, indices = data['gray'], data['masked'], data['indices']
        if 'separated' in data and not data['separated'].item():
            return dict(applied=False, reason='no_separated_views', indices=indices.tolist())
    h, w = gray[0].shape
    if hole is not None:
        mask[0] |= cv2.resize(hole, (w, h), interpolation=cv2.INTER_NEAREST)
    K = np.array([[camera['focal_px'] * w / camera['width'], 0, w / 2],
                  [0, camera['focal_px'] * h / camera['height'], h / 2], [0., 0., 1.]])
    if private_cloud is None:
        header, grid, rest = clean.load(target)
        cloud = grid.reshape(-1, 14)
    else:
        if private_cloud.shape != (clean.N, 14) or getattr(private_cloud, 'mode', None) != 'c':
            raise ValueError('Expected a private SHARP cloud')
        cloud = private_cloud
    # Project actual centres rather than assuming a square SHARP cell is a pixel.
    uv = cloud[:, :3] @ K.T
    x, y = np.rint(uv[:, :2] / np.maximum(uv[:, 2:], 1e-6)).astype(np.int32).T
    inside = (x >= 0) & (x < w) & (y >= 0) & (y < h) & (cloud[:, 2] > .05)
    visible = inside & (cloud[:, 6] > -.4)
    z = np.full((h, w), np.inf, 'float32')
    np.minimum.at(z, (y[visible], x[visible]), cloud[visible, 2])
    z = cv2.medianBlur(cv2.erode(z, np.ones((3, 3), 'uint8')), 3)
    support, report = estimate(gray, mask, z, K)
    report['indices'] = indices.tolist()
    if support is None:
        return report
    p, old, measured = support
    wide = report.pop('wideTracks', [])
    # Spread corrections locally on the same surface only, with bounded influence.
    sx, sy = p.astype(int).T
    stamps = np.zeros((h, w, 3), 'float32')
    stamps[sy, sx] = np.column_stack((np.ones(len(p)), np.log(old), np.log(measured / old)))
    weight, base, delta = cv2.GaussianBlur(stamps, (31, 31), 5).transpose(2, 0, 1)
    base /= weight.clip(1e-8)
    delta = .65 * (delta / weight.clip(.002)).clip(-.12, .12)
    use = (weight > .0008) & (mask[0] == 0)
    ids = np.flatnonzero(inside)
    at = y[ids], x[ids]
    ids = ids[use[at] & (abs(np.log(cloud[ids, 2]) - base[at]) < .07)]
    if not len(ids):
        return dict(report, reason='no_matching_surface')
    offset = delta[y[ids], x[ids]]
    cloud[ids, :3] *= np.exp(offset[:, None])
    cloud[ids, 7:10] += offset[:, None]
    evidence = np.zeros((h, w), 'uint8')
    evidence[y[ids], x[ids]] = 255
    cv2.imwrite(str(job / 'refined.png'), evidence)
    # Compact evidence for the next stage, kept out of world.json. Never
    # make the browser download the per-view correspondences or images.
    np.savez_compressed(job / 'triangulated.npz', indices=indices, shape=(h, w),
                        points=p, depth=measured.astype('float32'), wide=np.float32(wide))
    if private_cloud is None:
        tmp = target.with_suffix('.tmp')
        tmp.write_bytes(header + grid.tobytes() + rest)
        tmp.replace(target)
    return dict(report, applied=True, splats=len(ids))


def run(job):
    try:
        result = refine(job)
    except Exception as e:
        result = dict(applied=False, reason=f'{type(e).__name__}: {e}')
    (job / 'multiview.json').write_text(json.dumps(result, indent=2))
    print('multi-view:', result, flush=True)
