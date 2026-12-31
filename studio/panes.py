"""Refine the two real openings in a partially observed side wall.

Disparity supplies the plane. Each image constrains the visible aperture
through both faces of the frame. The thickness is a modelling assumption.
"""
import numpy as np


def _span(line, left, right):
    # Start at the dark centre. Cross the half-contrast point towards
    # each bright jamb, interpolating between adjacent pixel centres.
    middle = round((left+right)/2)
    pad = max(2, round((right-left)*.19))
    dark = np.median(line[middle-1:middle+2])
    edges = []
    for x, sign in ((round(left), -1), (round(right), 1)):
        tone = np.max(line[x-pad:x+pad+1])
        if tone-dark < 13:
            return
        threshold = dark+.5*(tone-dark)
        for j in range(middle+sign, x+sign*(1+pad), sign):
            if line[j] >= threshold > line[j-sign]:
                edges.append(j-sign*(line[j]-threshold)/(line[j]-line[j-sign]))
                break
    if len(edges) == 2 and .33 < (edges[1]-edges[0])/(right-left) < .91:
        return edges


def _pane(gray, mask, left, right, cap, sill):
    span = sill-cap
    pad = max(2, round((right-left)*.19))
    a, b = round(left)-pad, round(right)+pad+1
    if (a < 1 or b >= gray.shape[1] or cap-pad < 0 or sill+pad >= gray.shape[0]
            or mask[cap-pad:sill+pad+1, a:b].any()):
        return
    sides = []
    for v in np.linspace(cap+.25*span, cap+.72*span, 7).round().astype(int):
        line = np.median(gray[v-2:v+3], axis=0)
        pair = _span(line, left, right)
        if pair is not None:
            sides.append([*pair, v])
    if len(sides) < 5:
        return
    l, r, v = np.median(sides, axis=0)
    if np.max(np.ptp(np.asarray(sides)[:, :2], axis=0)) > .22*(right-left):
        return
    m = round((l+r)/2)
    k = max(1, round((r-l)*.17))
    line = np.median(gray[:, m-k:m+k+1], axis=1)
    # The sill may merge into the lower boards. Find the interior edges
    # by their signed gradients rather than the colour below the sill.
    radius = max(2, round(.027*span))
    smooth = np.convolve(line, np.ones(radius)/radius, mode='same')
    rows = []
    for y, sign in ((cap, -1), (sill, 1)):
        lo, hi = sorted((y, round(y-sign*.28*span)))
        indices = np.arange(lo, hi+1)
        contrast = sign*(smooth[indices+radius]-smooth[indices-radius])
        if contrast.max() < 14:
            return
        rows.append(int(indices[contrast.argmax()]))
    if not .55*span < rows[1]-rows[0] < span:
        return
    return [float(l), float(r), float(v), m, *rows], np.asarray(sides)


def measure(gray, mask, camera, wall, window, shifts):
    """Shifts are signed focal length times the two lateral baselines."""
    w, h = camera['width'], camera['height']
    if (len(wall.get('depths', [])) != 3 or min(wall['depths']) <= 0 or
            min(camera['fx'], camera['fy']) <= 0 or
            gray.shape != (3, h, w) or mask.shape != gray.shape or len(shifts) != 2 or
            min(abs(s) for s in shifts) < 2 or abs(shifts[0]-shifts[1]) < .12*max(map(abs,shifts)) or
            any(np.array_equal(gray[i], gray[j]) for i,j in ((0,1),(0,2),(1,2)))):
        return
    side = wall['side']
    if side != window['side'] or side not in (-1, 1) or wall['x']*side <= 0:
        return
    # Work from the border towards the centre on either side.
    flip = side > 0
    cols = np.array(window['columns'], float)
    if flip:
        cols = w-1-cols
    _, cap, sill, _ = window['rows']
    if (len(cols) != 3 or np.min(np.diff(cols)) < 9 or sill-cap < 34 or
            cols[0] < 5 or cols[2] > .35*w):
        return
    fx, fy = camera['fx'], camera['fy']
    cp, sp = np.cos(camera['pitch']), np.sin(camera['pitch'])
    centre = w*.5-int(flip)
    depth = np.asarray(wall['depths'])
    x = abs(wall['x'])
    rays, faces, limits, sections = [], [], [], []
    for i, shift in enumerate([0, *shifts]):
        # Optical disparity changes along the plane. Refine each edge
        # independently in its native frame, without warping the masks.
        view = gray[i, :, ::-1] if flip else gray[i]
        excluded = mask[i, :, ::-1] if flip else mask[i]
        predicted = cols + side*shift/depth
        pairs = [_pane(view, excluded, a, b, cap, sill) for a,b in zip(predicted, predicted[1:])]
        if not all(pairs):
            return
        sections.append([s for _,s in pairs])
        pairs = [r for r,_ in pairs]
        rays.append(pairs)
        distance = x-side*shift/fx
        frame, heights = [], []
        for left, right, v, m, top, bottom in pairs:
            frame.extend([(distance, fx*(cp-sp*(v-h*.5)/fy)/(centre-u)) for u in (left,right)])
            heights.append([(distance, fx*(sp+cp*(row-h*.5)/fy)/(centre-m)) for row in (top,bottom)])
        faces.append(frame)
        limits.append(heights)
    # At grazing incidence the front of one bar and back of the next
    # limit the same line of sight. Solve for a square central mullion.
    d, k = np.asarray(faces).transpose(2,0,1)
    zero = d*k
    t = np.median((zero[:,2]-zero[:,1])/(1+.5*(k[:,2]+k[:,1])))
    if not .004 < t < .03:
        return
    samples = (d + np.array([-.5,.5,-.5,.5])*t)*k
    edges = np.median(samples, axis=0)
    a, b = np.asarray(limits).transpose(3,0,1,2)
    heights = camera['eye']-wall['rise']-(a+np.array([.5,-.5])*t)*b
    top, bottom = np.median(heights, axis=(0,1))
    if (np.ptp(samples, axis=0).max() > .009 or
            np.ptp(heights, axis=(0,1)).max() > .021 or
            min(np.diff(edges)) < .003 or np.min(np.diff(edges)[::2]) < .038 or
            max(abs(edges[[0,3]]-depth[[0,2]])) > .055 or
            abs(np.mean(edges[1:3])-depth[1]) > .035 or
            abs(bottom-wall['sill']) > .075 or abs(top-wall['lintel']) > .06 or top-bottom < .13):
        return
    # A shared change in depth with elevation survives a change of
    # camera origin. A single fuzzy or occluded upright cannot set it.
    slopes, sections3d = [], []
    for distance, rows in zip(d[:,0], sections):
        profile, points = [], []
        for strip in rows:
            for side_index, face in enumerate((-.5, .5)):
                z = (distance + face*t)*fx/(centre-strip[:,side_index])
                r = (strip[:,2]-h/2)/fy
                along = z*(cp-sp*r)
                above = camera['eye']-wall['rise']-z*(sp+cp*r)
                if np.ptp(above) < .36*(top-bottom):
                    return
                points.append((above, along))
                dy = above-np.mean(above)
                profile.append(float(np.dot(dy,along-along.mean())/np.dot(dy,dy)))
        slopes.append(profile)
        sections3d.append(points)
    tilt = float(np.median(slopes))
    if abs(tilt) > .18 or np.max(np.abs(np.asarray(slopes)-tilt)) > .068:
        return
    # The pixel rows of the two dark centres do not have the same
    # elevation. Express all four edges at the common half-height.
    pivot = (top+bottom)*.5
    corrected = np.array([[np.median(z-tilt*(y-pivot)) for y,z in view] for view in sections3d])
    edges = np.median(corrected, axis=0)
    if np.ptp(corrected, axis=0).max() > .009 or np.min(np.diff(edges)) < .003:
        return
    evidence = np.asarray(rays)
    if flip:
        evidence[:,:,[0,1,3]] = w-1-evidence[:,:,[0,1,3]]
    return dict(edges=edges.round(6).tolist(), bottom=round(float(bottom),6),
                tilt=round(tilt,5), slopes=np.round(slopes,4).tolist(),
                top=round(float(top),6), thickness=round(float(t),6),
                rays=evidence.round(2).tolist(), shifts=np.round(shifts,4).tolist())
