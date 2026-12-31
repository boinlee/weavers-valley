"""Compact, neutral, dark silhouettes on a calibrated frozen lake.

The vertical camera baseline constrains one depth per silhouette. It does
not resolve a rear surface or a separate depth for each outline pixel.
"""
import math


def candidate(data):
    # Also called by the standard-library Studio server.
    v = data.get('vertical')
    return (isinstance(v, dict) and data.get('biome') == 'snow' and
            'frostStones' not in data and bool(v.get('snow')) and
            not data.get('objects') and not data.get('outcrops') and
            isinstance(v.get('camera'), dict) and len(v.get('models') or []) == 2)


def measure(gray, masks, rgb, valid, vertical):
    import cv2
    import numpy as np
    camera = vertical['camera']
    h, w = gray.shape[1:]
    if (gray.shape != (3, h, w) or masks.shape != gray.shape or
            rgb.shape != (h, w, 3) or valid.shape != (h, w) or
            (w, h) != (camera['width'], camera['height']) or
            any(np.array_equal(gray[a], gray[b]) for a, b in ((0, 1), (0, 2), (1, 2)))):
        return []
    fx, fy, eye = (camera[k] for k in ('fx', 'fy', 'eye'))
    models = np.asarray(vertical['models'], dtype=float)
    if (models.shape != (2, 2) or not np.isfinite(models).all() or
            not (.25 < eye < 4 and .25*w < fx < 4*w and .25*w < fy < 4*w) or
            (abs(models[:, 0]) < .02*fy*eye).any()):
        return []
    top = round(h*.68)
    unit = max(.7, h/536)
    pad = max(3, round(3*unit))
    reach = math.ceil(4*unit)
    # Label before masking to reject whole objects touching the subject.
    _, labels, stats, _ = cv2.connectedComponentsWithStats((gray[0, top:] < 115).astype('uint8'))
    stones = []
    for index in np.argsort(-stats[:, 4]):
        if not index:
            continue
        x, y, width, height, area = map(int, stats[index])
        if area < 32*unit**2 or len(stones) >= 12:
            break
        if (y < pad or not .011*h <= height <= .12*h or not .006*w <= width <= .15*w or
                not .58 <= width/height <= 2.6 or area < .48*width*height):
            continue
        mask = labels[y:y+height, x:x+width] == index
        y += top
        a, b = y-pad, y+height+pad
        lo, hi = max(0, x-pad), min(w, x+width+pad)
        if b > h or masks[0, a:b, lo:hi].any() or not valid[a:b, lo:hi].all():
            continue
        pigment = rgb[y:y+height, x:x+width][mask]
        if np.percentile(np.ptp(pigment, axis=1), 75) > 32:
            continue
        patch = gray[0, a:b, lo:hi]
        if np.median(patch[:pad]) < 142 or np.percentile(patch[-pad:], 70) < 135:
            continue
        depths, shifts = [], []
        # A cropped column remains usable. Never pad it with reflected data.
        foot = y+height-.5
        for i, (scale, offset) in enumerate(models, 1):
            predicted = scale*(foot-h*.5)/(fy*(eye+.044))+offset
            step = round(predicted)
            if a-step-reach < 0 or b-step+reach > h:
                break
            strip = gray[i, a-step-reach:b-step+reach, lo:hi]
            score = cv2.matchTemplate(strip, patch, cv2.TM_CCOEFF_NORMED).ravel()
            k = int(score.argmax())
            if k == 0 or k == len(score)-1 or score[k] < .94:
                break
            centre = step+reach-k
            if masks[i, a-centre:b-centre, lo:hi].any():
                break
            curvature = 2*score[k]-score[k-1]-score[k+1]
            if curvature < .012:
                break
            shift = centre+.5*float((score[k-1]-score[k+1])/curvature)
            if abs(shift-offset) < 4 or abs(shift-predicted) > 2.2*unit:
                break
            depths.append(scale/(shift-offset))
            shifts.append(round(shift, 4))
        if len(depths) != 2 or abs(shifts[0]-shifts[1]) < .24*unit:
            continue
        d = float(np.mean(depths))
        root = eye-(foot-h*.5)*d/fy
        if (not 2 < d < 10 or np.ptp(depths) > .027*d or abs(root+.044) > .135
                or not .065 < height*d/fy < .56 or width*d/fx > .72):
            continue
        # Keep the measured upper contour, including shoulders. The low
        # boundary is often a shadow on snow, so only store one foot row.
        count = min(width, 21)
        contour = []
        for col in np.linspace(0, width-1, count).round().astype(int):
            rows = np.flatnonzero(mask[:, col])
            if not len(rows):
                break
            contour.append([int(col)+x, int(rows[0])+y-.5])
        if len(contour) != count:
            continue
        stones.append(dict(profile=contour, foot=foot, depth=round(d, 5),
                           shifts=shifts, color=np.median(pigment, axis=0).astype(int).tolist(),
                           clipped=-1 if not x else 1 if x+width == w else 0))
    return stones


def survey(job, vertical, frames, valid=None):
    """Use the same unpainted three frames in fresh uploads and old saves."""
    import cv2
    import numpy as np
    with np.load(job/'views.npz') as views:
        if (views['indices'].tolist() != frames or len(set(frames)) != 3 or
                bool(views.get('separated', False))):
            return []
        gray, masks = views['gray'], views['masked']
    ref = cv2.imread(str(job/'ref.png'))
    if ref is None or not np.array_equal(gray[0], cv2.cvtColor(ref, cv2.COLOR_BGR2GRAY)):
        return []
    if valid is None:
        valid = masks[0] == 0
        if (job/'hole.png').is_file():
            hole = cv2.imread(str(job/'hole.png'), 0)
            if hole is None:
                return []
            valid &= cv2.resize(hole, valid.shape[::-1], interpolation=cv2.INTER_NEAREST) == 0
    return measure(gray, masks, ref[:, :, ::-1], valid, vertical)
