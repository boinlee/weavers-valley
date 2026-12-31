"""Oblique wire fence from separated video views.

A straight row is linear in inverse depth versus image bearing. Estimate
that line from triangulated post centres, reproject the other uprights, then
look for persistent thin strands between them. All distances in walk units.
"""
import json

import cv2
import numpy as np


def _uprights(rgb, valid, depth, points, distances):
    h, w = valid.shape
    red, green, blue = rgb.astype('float32').transpose(2, 0, 1)
    # Warm timber, including shaded faces. A weaker mask below the shaft
    # recovers narrow tips, but cannot start a new post.
    core = (red > 1.45*green+4) & (red > blue*.95) & (red > 39) & (green < 147) & valid
    dark = ((red > green*1.26+3) & (blue < red*1.25) & (green < 127))
    tip = (dark | (cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY) < 72)) & valid
    k = max(3, round(h/180) | 1)
    filled = cv2.morphologyEx(core.astype('uint8'), cv2.MORPH_CLOSE,
                              np.ones((round(h*.019) | 1, k), 'uint8'))
    strip = cv2.morphologyEx(filled, cv2.MORPH_OPEN, np.ones((round(h*.046) | 1, k), 'uint8'))
    _, lab, stats, _ = cv2.connectedComponentsWithStats(strip)
    rows = []
    for idx in np.argsort(stats[:, 0]):
        x, y, dx, dy, pixels = map(int, stats[idx])
        if idx == 0 or not .28*h < y < .53*h or y+dy < .5*h or not .073*h < dy < .54*h:
            continue
        if dx > dy*.26 or pixels < .42*dx*dy or x < k or x+dx >= w-k:
            continue
        yy, xx = np.where(lab[y:y+dy, x:x+dx] == idx)
        yy, xx = yy+y, xx+x
        mid = int(np.rint(np.median(xx)))
        prior = float(np.median(depth[yy, xx]))
        slope = float(np.polyfit(yy, xx, 1)[0])
        if not 2.4 < prior < 17.8 or abs(slope) > .14:
            continue
        width = float(np.percentile(np.bincount(yy-y), 60))
        base = round(mid+slope*dy/2)
        bottom = y+dy
        foot = tip[bottom-2:min(h, bottom+round(.065*h)), max(0, base-k):min(w, base+k+1)]
        if foot.size:
            below = cv2.blur(foot.astype('float32'), (3, 3)).max(1)[2:]
            bottom += int(np.logical_and.accumulate(below > .63).sum())
        near = (abs(points[:, 0]-mid) < max(5, .62*width))
        near &= (points[:, 1] >= y-3) & (points[:, 1] <= bottom+3) & (abs(distances-prior) < .23*prior)
        if near.any():
            near &= abs(distances-np.median(distances[near])) < .04*prior
        samples = distances[near]
        tone = np.percentile(rgb[yy, xx], 62, axis=0).astype(int)
        rows.append(dict(u=mid, top=y, bottom=bottom, width=width, prior=prior, slope=slope,
                         depth=float(np.median(samples)) if len(samples) else None,
                         tracks=len(samples), rgb=tone.tolist()))
    return rows


def _fit_line(rows, w, fx):
    # Give each post one vote. Dozens of corners on one large post must
    # not be able to turn an accidental edge into a row of obstacles.
    tied = [r for r in rows if r['tracks'] >= 2]
    if len(tied) < 4:
        return None
    k = np.array([(r['u']-w/2)/fx for r in tied])
    inv = 1/np.array([r['depth'] for r in tied])
    best = None
    for i, j in zip(*np.triu_indices(len(k), 1)):
        if abs(k[i]-k[j]) < .09:
            continue
        a = (inv[j]-inv[i])/(k[j]-k[i])
        b = inv[j]-a*k[j]
        ok = abs(a*k+b-inv) < .048*inv
        if ok.sum() < 4 or np.ptp(k[ok])*fx < .37*w:
            continue
        score = (ok.sum(), np.ptp(k[ok]), -np.median(abs((a*k[ok]+b)/inv[ok]-1)))
        if best is None or score > best[0]:
            best = score, ok
    if best is None:
        return None
    ok = best[1]
    a, b = np.polyfit(k[ok], inv[ok], 1)
    if not 1/14 < b < 1/3 or not .32 < abs(a/b) < 2.8:
        return None
    return float(a), float(b)


def _projectors(K, poses, scale):
    # A 3x4 projector applied to [u, v, 1, inverse depth].
    for pose in poses:
        camera = K @ np.asarray(pose['rotation'])
        yield np.column_stack((camera @ np.linalg.inv(K), -camera @ np.asarray(pose['centre'])*scale))


def _verify(post, distance, gray, masked, projectors):
    """Photometric checks near a predicted upright in both other views."""
    h, w = gray[0].shape
    u, top, bottom = post['u'], post['top'], post['bottom']
    pad = max(5, round(.7*post['width']))
    if u-pad < 0 or u+pad >= w:
        return []
    ref = gray[0][top:bottom, u-pad:u+pad+1]
    checks = []
    for g, mask, P in zip(gray[1:], masked[1:], projectors):
        source = P @ np.array([[u, u], [top, bottom], [1., 1.], [1/distance, 1/distance]])
        if source[2].min() <= 0:
            continue
        px, py = source[:2]/source[2]
        x = px.mean()
        size = round(py[1]-py[0])
        if x < pad+1 or x > w-pad-2 or size < 12:
            continue
        x0, x1 = max(0, round(x)-pad-9), min(w, round(x)+pad+10)
        y0, y1 = max(0, round(py[0])-5), min(h, round(py[0])+size+5)
        region = g[y0:y1, x0:x1]
        template = cv2.resize(ref, (ref.shape[1], size))
        if region.shape[0] < size or region.shape[1] < template.shape[1] or template.std() < 8:
            continue
        score = cv2.matchTemplate(region, template, cv2.TM_CCOEFF_NORMED)
        _, peak, _, (i, j) = cv2.minMaxLoc(score)
        x0 += i
        y0 += j
        coverage = (mask[y0:y0+size, x0:x0+template.shape[1]] == 0).mean()
        err = np.hypot(x0+pad-x, y0-py[0])
        if coverage > .68 and peak > .65 and err < max(3.4, .005*w):
            checks.append([round(peak, 3), round(float(err), 2)])
    return checks


def _strand_scores(gray, masked, x, y):
    # Flatten the span before filtering. Evaluate only the visible portion
    # in each frame, so wires crossing a moving actor cannot count as hits.
    h, w = gray.shape
    mx, my = x.astype('float32'), y.astype('float32')
    g = cv2.remap(gray, mx, my, cv2.INTER_LINEAR).astype('float32')
    ok = (x > 1) & (x < w-2) & (y > 1) & (y < h-2)
    ok &= cv2.remap(masked, mx, my, cv2.INTER_NEAREST) == 0
    ok = cv2.erode(ok.astype('uint8'), np.ones((9, 1), 'uint8')) > 0
    contrast = np.minimum(np.roll(g, 4, axis=0)-g, np.roll(g, -4, axis=0)-g).clip(0, 55)
    contrast[:5] = contrast[-5:] = 0
    spread = cv2.dilate(contrast*ok, np.ones((5, 1), 'uint8'))
    n = np.maximum(ok.sum(1), 1)
    strength = spread.sum(1)/n * ((spread > 17).sum(1)/n)
    strength[n < max(10, .24*x.shape[1])] = 0
    return cv2.GaussianBlur(strength[:, None], (1, 7), 1.6).ravel(), contrast*ok


def _wires(rows, line, gray, masked, projectors, fx, fy):
    w = gray.shape[2]
    best = None
    for left, right in zip(rows, rows[1:]):
        gap = right['u']-left['u']
        if gap < .052*w or gap > .3*w or (left['u']-w/2)*(right['u']-w/2) < 0:
            continue
        grid = np.linspace(.15, .85, min(192, round(.7*gap)))
        fraction = np.arange(200)[:, None]/200
        def ordinate(post):
            return post['top']+(post['bottom']-post['top'])*fraction
        y = ordinate(left)*(1-grid)+ordinate(right)*grid
        x = np.broadcast_to(left['u']+gap*grid, y.shape)
        score, field = _strand_scores(gray[0], masked[0], x, y)
        a, b = line
        inverse = a*(x-w/2)/fx+b
        rays = np.stack((x, y, np.ones_like(x), inverse)).reshape(4, -1)
        others = []
        for g, m, P in zip(gray[1:], masked[1:], projectors):
            projected = P @ rays
            u, v = (projected[:2]/projected[2]).reshape(2, *x.shape)
            others.append(_strand_scores(g, m, u, v)[0])
        peaks = []
        for j in np.argsort(-score):
            if score[j] < 8:
                break
            if not 8 <= j <= 188 or any(abs(j-i) < 19 for i in peaks):
                continue
            if not any(s[j-5:j+6].max() >= 5 for s in others):
                continue
            peaks.append(int(j))
        peaks.sort()
        if not 3 <= len(peaks) <= 8:
            continue
        spacing = np.diff(peaks)
        if spacing.max() > 1.8*spacing.min():
            continue
        # Fit residual curvature independently of the vertical offset
        # and perspective tilt. Report positive sag only when supported.
        offsets = []
        for j in peaks:
            band = field[j-7:j+8]
            hit = band.max(0) > 16
            if hit.sum() < .6*len(grid):
                continue
            bend = np.polyfit(grid[hit], band[:, hit].argmax(0)-7, 2)[0]
            offsets.append(-.25*bend/200)
        height = np.mean([(r['bottom']-r['top'])*r['fit']/fy for r in (left, right)])
        sag = np.median(offsets)*height if offsets else 0.
        rank = len(peaks)*np.median(score[peaks])*gap
        if best is None or rank > best[0]:
            best = rank, dict(levels=[round(1-j/200, 3) for j in reversed(peaks)],
                              sag=round(float(np.clip(sag, 0, .085)), 4),
                              span=[left['u'], right['u']], referenceHeight=round(float(height), 4))
    return best[1] if best else None


def detect(job, rgb, valid, depth, fx, fy, frame, samples, indices, scale, eye=None):
    from landform import _ground_xz
    if not samples or len(indices) != 3 or not (job/'multiview.json').exists():
        return None
    report = json.loads((job/'multiview.json').read_text())
    poses = report.get('poses', [])
    if not report.get('applied') or report.get('indices') != indices or len(poses) != 2:
        return None
    h, w = valid.shape
    rows = _uprights(rgb, valid > 0, depth, samples[0], samples[1]*scale)
    line = _fit_line(rows, w, fx)
    if line is None:
        return None
    with np.load(job/'views.npz') as data:
        gray, masked = data['gray'], data['masked']
    if gray.shape!=masked.shape or len(gray)!=3:
        return None
    if gray.shape[1:] != (h, w):
        gray = np.stack([cv2.resize(g, (w, h), interpolation=cv2.INTER_AREA) for g in gray])
        masked = np.stack([cv2.resize(m, (w, h), interpolation=cv2.INTER_NEAREST) for m in masked])
    K = np.array([[fx, 0, w/2], [0, fy, h/2], [0, 0, 1.]])
    projectors = list(_projectors(K, poses, scale))
    a, b = line
    accepted = []
    for r in rows:
        inv = a*(r['u']-w/2)/fx+b
        if not 1/18 < inv < 1/2.5:
            continue
        measured = r['depth'] if r['depth'] and abs(r['depth']*inv-1) < .06 else None
        if measured is None and abs(r['prior']*inv-1) > .14:
            continue
        d = measured or 1/inv
        r['fit'] = d
        r['checks'] = _verify(r, d, gray, masked, projectors)
        if not measured and not r['checks'] and abs(r['prior']*inv-1) > .04:
            continue
        r['triangulated'] = measured is not None
        accepted.append(r)
    if sum(len(r['checks']) == 2 for r in accepted) < 4:
        return None
    strands = _wires(accepted, line, gray, masked, projectors, fx, fy)
    if strands is None:
        return None
    anchors = []
    for r in accepted:
        d = r['fit']
        u, top, bottom = r['u'], r['top'], r['bottom']
        x, forward = _ground_xz((u-w/2)*d/fx, d, frame)
        if not (1.0 < abs(x) < 7.15 and 2.9 < forward < 13.01):
            continue
        height = (bottom-top)*d/fy
        if not .72 < height < 2.1:
            continue
        anchors.append(dict(x=round(float(x), 4), z=round(float(2-forward), 4),
                            height=round(float(height), 4), pixel=[u, top, bottom], rgb=r['rgb'],
                            radius=round(float(np.clip(.5*r['width']*d/fx, .036, .16)), 4),
                            lean=round(float(-r['slope']*height*fy/fx), 4),
                            tracks=r['tracks'] if r['triangulated'] else 0,
                            tracked=bool(r['checks']), checks=r['checks']))
        if eye is not None:
            from post_ground import fit
            contact = fit(anchors[-1],d,gray,masked,projectors,K,frame,eye)
            if contact:
                anchors[-1].update(contact)
    if min(sum(a['x']*sign > 0 for a in anchors) for sign in (-1, 1)) < 2:
        return None
    if any('contact' in a for a in anchors):
        camera = dict(width=w,height=h,fx=round(float(fx),5),fy=round(float(fy),5),
                      eye=round(float(frame['eye'] if frame else eye),5))
        if frame:
            camera['basis']=frame['basis']
        strands['camera']=camera
        from strand_fit import fit as trace_wires
        trace_wires(anchors, strands, gray, masked, projectors, K, frame, eye)
    return dict(anchors=anchors, method='oblique', slope=round(-a/b, 4),
                sourceDepth=round(1/b, 4), fittedDepth=round(1/b, 4), **strands)
