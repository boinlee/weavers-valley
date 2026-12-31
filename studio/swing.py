"""Fit a splayed swing frame from visible shafts and lateral braces.

A single diagonal does not specify an A-frame. Require a second leg with
opposite slope, a brace crossing the assembly and independent image checks.
Lengths are measured in units of the nearer support's depth, never real metres.
"""
import cv2
import numpy as np
from scipy.optimize import least_squares


def _check(line, gray, masks):
    """Compare cross sections at many positions. Exclude masked foreground
    independently in every view. A stationary texture needs no optical flow."""
    from multiview import matches
    h, w = gray[0].shape
    points = np.linspace(line[:2], line[2:], 56, dtype='float32')
    normal = np.array([0, 1]) if abs(line[2]-line[0]) > abs(line[3]-line[1]) else np.array([1, 0])
    ivec = np.rint(np.linspace(-.015*h, .015*h, 13)).astype(int)[:, None]*normal
    def read(i, centres):
        u, v = np.rint(centres[:, None]+ivec).astype(int).transpose(2, 0, 1)
        valid = (u >= 1) & (u < w-1) & (v >= 1) & (v < h-1)
        u, v = u.clip(0, w-1), v.clip(0, h-1)
        valid &= masks[i][v, u] == 0
        return gray[i][v, u].astype(float), valid

    def contrast(values, mask):
        return np.where(mask, values, 0).max(1)-np.where(mask, values, 255).min(1)
    source, visible = read(0, points)
    clear = visible[:,6] & (visible.sum(1) >= 6) & (contrast(source, visible) >= 6)
    if clear.sum() < 16:
        return
    pts, views = matches(gray, masks, points[clear])
    samples, offsets, errors = [], [], []
    simultaneous = clear.copy()
    for i in (1, 2):
        options = [np.zeros(2)]
        if len(pts) >= 6:
            options.append(np.median(views[i-1]-pts, axis=0))
        best = None
        for delta in options:
            other, valid = read(i, points+delta)
            common = visible & valid
            diff = (abs(other-source)*common).sum(1)/common.sum(1).clip(1)
            strength = contrast(source, common)
            good = clear & (common.sum(1) >= 6) & (strength >= 6)
            good &= (diff < 2.8+.135*strength) & (contrast(other, common) > .48*strength)
            if good.sum() < 15:
                continue
            error = float(np.median(diff[good]))
            rank = good.sum()-error
            if best is None or rank > best[0]:
                best = rank, good, delta, error
        if best is None:
            return
        _, good, delta, error = best
        simultaneous &= good
        samples.append(int(good.sum()))
        offsets.append([round(float(v), 2) for v in delta])
        errors.append(round(error, 2))
    if simultaneous.sum() < 14 or np.ptp(np.flatnonzero(simultaneous)) < 23:
        return
    return dict(pixel=[round(float(v), 1) for v in line], checks=samples,
                shared=int(simultaneous.sum()), shifts=offsets, error=errors)


def _members(rgb, valid, info, gray, masks):
    h, w = valid.shape
    near, far = info['supports']
    side = np.sign(near['bearing'])
    if near['slope']*side >= 0:
        return
    # Paint contrast along the dominant chromatic axis also finds the
    # shaded opposite side. A blurred, solid-colour wall is not a tube.
    colour = np.array(info['rgb'])
    if np.ptp(colour) < 26:
        return
    paint = rgb[:, :, colour.argmax()].astype('float32')-rgb[:, :, colour.argmin()]
    paint = cv2.blur(paint, (3, 3))
    guides = [np.array(p['pixel'], float) for p in (near, far)]
    def xat(line, y):
        return line[0]+(y-line[1])*(line[2]-line[0])/(line[3]-line[1])
    def segments(vertical):
        axis = 1 if vertical else 0
        band = max(4, round(.017*h))
        edge = paint-(np.roll(paint, band, axis)+np.roll(paint, -band, axis))*.5
        keep = (edge > 5) & (paint > 7) & (valid > 0)
        bound = min(side*(q[2]-w*.5) for q in guides)-.075*w
        keep[:, side*(np.arange(w)-w*.5) < max(.024*w,bound)] = False
        keep[:band] = keep[-band:] = False
        keep[:, :band] = keep[:, -band:] = False
        lines = cv2.HoughLinesP(keep.astype('uint8'), 1, np.pi/360, max(12, round(.04*h)),
                                minLineLength=.073*h, maxLineGap=.052*h)
        if lines is not None:
            for line in lines.reshape(-1, 4).astype(float):
                if line[1] > line[3]:
                    line = line[[2, 3, 0, 1]]
                yield line
    legs = [None, None]
    candidates = [[], []]
    for line in segments(True):
        x, y, X, Y = line
        if Y-y < .117*h or not .105 < (X-x)*side/(Y-y) < .73:
            continue
        for i, guide in enumerate(guides):
            m = (X-x)/(Y-y)
            joint = (xat(guide, 0)-xat(line, 0))/(m-(guide[2]-guide[0])/(guide[3]-guide[1]))
            if not -.26*h < joint < .21*h or y < joint-.025*h:
                continue
            if abs(xat(guide, 0)-xat(line, 0)) > .076*w:
                continue
            if not i and Y > near['pixel'][3]+h*.04:
                continue
            if i and (Y > near['pixel'][3]+.02*h or Y < .32*h):
                continue
            candidates[i].append((Y-y-.34*abs(joint), line))
    for idx, group in enumerate(candidates):
        for _, line in sorted(group, key=lambda r:-r[0])[:5]:
            legs[idx] = _check(line, gray, masks)
            if legs[idx]:
                break
    if not legs[1]:
        return
    braces = []
    for line in segments(False):
        x, y, X, Y = line
        if abs(X-x) < .085*w or abs(Y-y) > .05*abs(X-x) or not .25*h < y < .58*h:
            continue
        ys = (y+Y)/2
        hits = [i for i, guide in enumerate(guides)
                if min(x, X)-.026*w <= xat(guide, ys) <= max(x, X)+.026*w]
        if not hits:
            continue
        braces.append((abs(X-x), line, hits))
    for _, line, hits in sorted(braces, key=lambda q:-q[0])[:6]:
        tie = _check(line, gray, masks)
        if tie:
            tie['ends'] = hits
            return legs, tie


def _fit(info, legs, brace, w, h, fx, fy):
    near, far = info['supports']
    sign = np.sign(near['bearing'])
    lines = [near['pixel'], far['pixel'], legs[1]['pixel'], legs[0] and legs[0]['pixel']]
    # Use one coordinate convention even for a mirrored yard.
    lines = [None if line is None else [(v-w/2)*sign if j%2==0 else v-h/2
                                          for j,v in enumerate(line)] for line in lines]
    brace_y = np.mean(brace['pixel'][1::2])-h/2
    def project(params):
        x, length, width, yaw, height, eye, pitch, level, inset = params
        c, s = np.cos(yaw), np.sin(yaw)
        def pt(u, v, y=0):
            return x+u*s+v*c, eye-y, 1+u*c-v*s
        # Ground rectangle, then beam ends inset along the long axis.
        p = np.array([pt(0, 0), pt(length, 0), pt(length, width), pt(0, width),
                      pt(inset, width*.5, height), pt(length-inset, width*.5, height)])
        x, y, z = p.T
        cp, sp = np.cos(pitch), np.sin(pitch)
        view = np.stack((x, y*cp-z*sp, z*cp+y*sp), axis=1)
        starts = view[[4, 5, 5, 4]]
        view = np.vstack((view, starts*level+view[:4]*(1-level)))
        pixels = view[:, :2]/view[:, 2:]*[fx, fy]
        return pixels, view

    def residual(params, report=False):
        pix, view = project(params)
        errors = []
        for i, line in enumerate(lines):
            if not line:
                continue
            a, b, c, d = line
            top = pix[4+int(i in (1, 2))]
            for point in (top, pix[i]):
                errors.append((point[0]-a-(c-a)*(point[1]-b)/(d-b))/(.0075*h))
            # A tube clipped at the border or lost behind the subject
            # yields a ray but no end point on the ground.
            if i == 0 or (i == 1 and not far['occluded']) or (i == 2 and
                    d > .028*h and abs(c) < .47*w and d > .55*lines[0][3]):
                errors.append((pix[i, 1]-d)/((.017 if i == 2 else .012)*h))
        if report:
            return errors
        if info.get('relative'):
            errors.append((view[1, 2]/view[0, 2]-info['relative']['ratio'])/.055)
        for idx in brace['ends']:
            errors.append((pix[6+idx, 1]-brace_y)/(.012*h))
        x, length, width, yaw, height, eye, pitch, level, inset = params
        return errors+[(eye-.15)/.09, pitch/.14, (height-.45)/.19, (width-.32)/.15,
                       (length-.34)/.15, (level-.45)/.15, inset/.065]

    lo = [.01,.15,.15,-.82,.22,.05,-.34,.18,-.035]
    hi = [1.4,.87,.72,.43,.87,.63,.42,.78,.19]
    guess = np.clip([abs(near['bearing']),.36,.36,-.31,.46,.15,.04,.41,.05], lo, hi)
    fit = least_squares(residual, guess, bounds=(lo, hi), max_nfev=85)
    x, length, width, yaw, height, eye, pitch, level, inset = fit.x
    pix, view = project(fit.x)
    error = np.abs(residual(fit.x, True))
    if (not fit.success or np.median(error)>2.15 or max(error)>4.4 or min(view[:, 2])<.5
            or not .45<width/height<1.3 or not .38<(length-2*inset)/height<1.8):
        return
    return dict(legs=legs, brace=brace, length=round(float(length),5), width=round(float(width),5),
                height=round(float(height),5), yaw=round(float(yaw*sign),5), inset=round(float(inset),5),
                level=round(float(level),5), near=round(float(x*sign),5), eye=round(float(eye),5),
                pitch=round(float(pitch),5), side=int(sign),
                projected=(pix*[sign,1]+[w/2,h/2]).round(2).tolist())


def reconstruct(rgb, valid, info, gray, masks, fx, fy):
    h, w = valid.shape
    if gray.ndim != 3 or len(gray) != 3 or masks.shape != gray.shape or min(h, w) < 140:
        return
    if gray.shape[1:] != (h, w):
        gray = np.stack([cv2.resize(g,(w,h),interpolation=cv2.INTER_AREA) for g in gray])
        masks = np.stack([cv2.resize(m,(w,h),interpolation=cv2.INTER_NEAREST) for m in masks])
    # Normalise the scan direction before Hough voting. Its random
    # segment ordering otherwise changes when an input video is mirrored.
    mirror = info['supports'][0]['bearing'] < 0
    def reflect(line):
        x, y, u, v = line
        return [w-1-x, y, w-1-u, v]
    if mirror:
        supports = [dict(p, pixel=reflect(p['pixel']), slope=-p['slope'], bearing=-p['bearing'])
                    for p in info['supports']]
        members = _members(rgb[:, ::-1], valid[:, ::-1], dict(info, supports=supports),
                           gray[:, :, ::-1].copy(), masks[:, :, ::-1])
        if members:
            for item in [*members[0], members[1]]:
                if item:
                    item['pixel'] = reflect(item['pixel'])
                    item['shifts'] = [[-dx, dy] for dx, dy in item['shifts']]
    else:
        members = _members(rgb, valid, info, gray, masks)
    if members:
        shape = _fit(info, *members, w, h, fx, fy)
        if shape:
            from hangers import measure
            seats = measure(shape, gray, masks, valid, fx, fy, _check, rgb)
            if seats:
                shape['suspension'] = seats
        return shape
