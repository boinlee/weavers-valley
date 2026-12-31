"""Estimate relative relief on a nearly level frozen surface.

A vertical camera move produces a displacement proportional to inverse
depth, up to a common offset. Fit that relationship independently in both
views using the visible floor and the game's eye height. It is a local
calibration, unsuitable for the skyline, steep terrain or arbitrary pans.
"""
import base64

import cv2
import numpy as np


def _calibrate(points, views, reference, shape, fy, eye, floor):
    h, w = shape
    u, v = points.T
    near, far = v > h*.69, v < h*.4
    near &= floor & np.isfinite(reference) & (reference > 1.) & (reference < 18.)
    if (near.sum() < 60 or np.ptp(u[near]) < .55*w or np.ptp(v[near]) < .19*h
            or far.sum() < 16 or np.ptp(u[far]) < .32*w):
        return
    # Fit on foreground features only. The background is a separate
    # check for rotation, uniform scrolling or a projective resampling.
    design = np.column_stack((v[near]-h*.5, np.ones(near.sum())))
    params, depths = [], []
    tol = max(.7, h/536)
    for other in views:
        dx, dy = (points-other).T
        if np.percentile(abs(dx), 90) > .75*tol:
            return
        H, mask = cv2.findHomography(points, other, cv2.RANSAC, .95*tol)
        if H is None or mask.mean() > .81:
            return
        flow = dy[near]
        if (abs(np.median(flow)-np.median(dy[far])) < 4*tol
                or np.ptp(np.percentile(flow, [10, 90])) < 4*tol):
            return
        # A reflection or a moving patch may have strong optical flow.
        # Require the ordering to agree with the independent depth prior.
        inv = 1./reference[near]
        if np.std(inv) < .01 or abs(np.corrcoef(inv, flow)[0, 1]) < .78:
            return
        weight = np.ones_like(flow)
        for _ in range(10):
            fit = np.linalg.lstsq(design*weight[:, None], flow*weight, rcond=None)[0]
            residual = design@fit-flow
            weight = 1/np.sqrt(1+(residual/(.65*tol))**2)
        a, b = fit
        good = abs(residual) < tol
        if (not .023 < abs(a) < .18 or abs(b) > 8*tol or good.mean() < .64
                or a*np.median(flow) <= 0 or len(np.unique((u[near][good]*8/w).astype(int))) < 5):
            return
        # The terrain builder places calm ice 44 mm below the path datum.
        scale = fy*(eye+.044)*a
        distance = np.divide(scale, dy-b, out=np.zeros_like(dy), where=abs(dy-b) > tol)
        params.append((float(scale), float(b)))
        depths.append(distance)
    # Sufficiently different temporal samples and mutually compatible
    # results are both required. A repeated view contributes no evidence.
    if np.median(abs((views[0]-views[1])[near, 1])) < .35*tol:
        return
    d = np.mean(depths, axis=0)
    agree = abs(depths[0]-depths[1]) < .035*d
    if agree[near].mean() < .74:
        return
    return params, d, near & agree


def _plant(rgb, gray, masks, features, params, fx, fy, eye):
    """Find the stem base and triangulate coloured tips from local tracks."""
    h, w = rgb.shape[:2]
    uv = np.float32([p[:2] for p in features])
    lo, top = np.floor(uv.min(0)).astype(int)
    hi, last = np.ceil(uv.max(0)).astype(int)
    if not (4 <= len(uv) <= 20 and .02*w < hi-lo < .19*w and top > h*.63 and last < .96*h):
        return
    # Follow yellow-green stalks until they merge and disappear in snow.
    bottom = min(h, last+round(.13*h))
    r, g, b = rgb[last:bottom, lo:hi].astype(float).transpose(2, 0, 1)
    stalk = np.minimum(r, g)-b > 32
    empty = np.flatnonzero(np.convolve((stalk.sum(1)<3).astype(int), np.ones(3), 'valid') == 3)
    if not len(empty) or empty[0] < .016*h:
        return
    end = empty[0]
    y, x = np.where(stalk[end-5:end])
    if len(x) < 10 or np.ptp(x) > .47*(hi-lo):
        return
    base = [float(lo+np.median(x)), float(last+end-1)]
    p = np.vstack((base, uv)).astype('float32')
    estimates = []
    for view, (scale, offset) in enumerate(params, 1):
        q, ok, _ = cv2.calcOpticalFlowPyrLK(gray[0], gray[view], p, None, winSize=(15, 15))
        back, rev, _ = cv2.calcOpticalFlowPyrLK(gray[view], gray[0], q, None, winSize=(15, 15))
        if (not (ok & rev).all() or np.max(np.linalg.norm(p-back, axis=1)) > .7
                or abs(q[:, 0]-p[:, 0]).max() > .9):
            return
        for pts, mask in [(p, masks[0]), (q, masks[view])]:
            x, y = np.rint(pts).astype(int).T
            if x.min()<5 or y.min()<5 or x.max()>=w-5 or y.max()>=h-5 or mask[y,x].any():
                return
        shift = p[:, 1]-q[:, 1]-offset
        if abs(shift).min() < 3:
            return
        estimates.append(scale/shift)
    d = np.mean(estimates, axis=0)
    if not 2 < d[0] < 8 or np.ptp(d) > .13*d[0] or np.max(abs(estimates[0]-estimates[1])/d) > .032:
        return
    # Sub-pixel differences among tiny tips can be tracker bias. Keep
    # the group's distance and shrink the uncertain depth spread towards
    # it. The stem foot is tracked independently on the walking surface.
    spread = min(np.std(scale/d[1:]) for scale, _ in params)
    weight = spread**2/(spread**2+max(.4,h*.0009)**2)
    d[1:] = np.mean(d[1:]) + weight*(d[1:]-np.mean(d[1:]))
    x, y = (p-[w/2, h/2]).T*d/np.array([[fx], [fy]])
    y = eye-y
    if abs(y[0]+.044) > .13 or (y[1:] < y[0]+.045).any() or (y[1:] > y[0]+1).any():
        return
    tips = []
    for i, (_, _, radius, col) in enumerate(features, 1):
        tips.append([round(float(x[i]-x[0]), 5), round(float(y[i]-y[0]), 5),
                     round(float(radius*d[i]/fx), 5), col,
                     round(float(d[0]-d[i]), 5)])
    return dict(x=round(float(x[0]), 5), z=round(float(2-d[0]), 5), tips=tips,
                root=round(float(y[0]), 5), depthWeight=round(float(weight), 4), pixels=p.astype(float).round(2).tolist())


def _snow(rgb, gray, masks, valid, params, fy, eye):
    """A small coverage mask, never a second copy of the source image.

    Exclude the subject, coloured stalks and reflections. Recheck the
    brightness in both views using the estimated motion of the floor.
    """
    h, w = valid.shape
    top = round(h*.71)
    v, u = np.mgrid[top:h, :w].astype('float32')
    light = gray[0,top:].astype('float32')
    r, g, b = rgb[top:].astype('float32').transpose(2,0,1)
    reject = (np.minimum(r,g)-b>28) | (r-g>28) | (light<105)
    reject = cv2.dilate(reject.astype('uint8'), np.ones((5,5),'uint8')) > 0
    keep = (valid[top:] > 0) & (masks[0,top:] == 0) & ~reject
    for (scale, offset), image, mask in zip(params, gray[1:], masks[1:]):
        row = v - scale*(v-h*.5)/(fy*(eye+.044)) - offset
        other = cv2.remap(image, u, row, cv2.INTER_LINEAR)
        blocked = cv2.remap(mask, u, row, cv2.INTER_NEAREST, borderValue=1)
        keep &= (abs(other-light)<16) & (blocked==0)
    # Quantise fractional coverage separately from the confidence.
    # Zero is always unknown, including uncovered subject pixels.
    snow = np.clip((36-(b-r))/31,0,1)*np.clip((light-138)/52,0,1)
    def reduce(a):
        return cv2.resize(a.astype('float32'), (144,36), interpolation=cv2.INTER_AREA)
    confidence = reduce(keep)
    cover = reduce(snow*keep)/np.maximum(.001,confidence)
    if np.mean(confidence>.72)<.2 or np.mean(cover>.65)<.04 or np.mean(cover<.25)<.04:
        return
    # Two 4-bit samples per byte. 1 is bare ice and 15 is full snow.
    code = np.where(confidence>.72, 1+np.rint(14*cover), 0).astype('uint8')
    packed = code[:,::2] | (code[:,1::2]<<4)
    return dict(width=144, height=36, top=top, samples=int(np.count_nonzero(code)),
                bits=base64.b64encode(packed.tobytes()).decode('ascii'))


def fit(job, rgb, valid, depth, traces, indices, fx, fy, eye, clusters):
    if len(indices)!=3 or len(set(indices))!=3 or len(traces)!=2 or len(traces[1])!=2:
        return
    with np.load(job/'views.npz') as data:
        if bool(data.get('separated', False)) or data['indices'].tolist()!=indices:
            return
        gray, masks = data['gray'], data['masked']
    h, w = valid.shape
    if gray.shape != (3,h,w) or masks.shape != gray.shape:
        return
    p, views = traces
    x, y = np.rint(p).astype(int).T
    keep = valid[y,x]>0
    p = p[keep]
    x, y = x[keep], y[keep]
    # Never use a tip to fit the floor that supports it.
    floor = np.ones(len(p), bool)
    for group in clusters:
        box = np.array([q[:2] for q in group])
        floor &= ~((p >= box.min(0)-[.017*w,.025*h]) &
                   (p <= box.max(0)+[.017*w,.074*h])).all(axis=1)
    found = _calibrate(p, [q[keep] for q in views], depth[y,x], (h,w), fy, eye, floor)
    if not found:
        return
    params, d, good = found
    u, v = p.T
    right = (u-w*.5)*d/fx
    level = eye-(v-h*.5)*d/fy
    bins = {}
    for i in np.flatnonzero(good & (abs(level+.044)<.20) & (d>2) & (d<8.25) & (abs(right)<5)):
        cell = round(float(right[i]*3)), round(float((2-d[i])*3))
        bins.setdefault(cell, []).append(i)
    cells = []
    for (i,j), ids in bins.items():
        if len(ids)<2 or np.ptp(level[ids])>.095:
            continue
        tint = np.median(rgb[y[ids],x[ids]],axis=0).astype(int).tolist()
        cells.append([i, j, round(float(np.median(level[ids])*1000)), *tint, 4])
    if len(cells)<12 or np.ptp([c[0] for c in cells])<7:
        return
    plants = [_plant(rgb,gray,masks,group,params,fx,fy,eye) for group in clusters]
    camera = dict(width=w,height=h,fx=round(float(fx),5),fy=round(float(fy),5),eye=round(float(eye),5))
    return dict(checked=len(cells), tracks=int(good.sum()), camera=camera,
                models=np.round(params, 5).tolist(),
                snow=_snow(rgb, gray, masks, valid, params, fy, eye)), cells, plants
