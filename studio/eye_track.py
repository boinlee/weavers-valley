"""Small, high-contrast markings lost when transferring colour to vertices.

A pale island enclosed by a dark outline is only a proposal. Require a
repeated, off-centre dark sector in the same direction, then let the mesh
test independently for a matching pair of surfaces. Never save image crops.
"""
import cv2
import numpy as np


def _markings(rgba):
    if rgba.ndim != 3 or rgba.shape[2] != 4 or rgba.dtype != np.uint8:
        return
    h, w = rgba.shape[:2]
    if h != w or not 96 <= h <= 2048:
        return
    # Restrict the search to the upper part of the foreground mask.
    rgb = rgba[:round(.55*h), :, :3]
    valid = rgba[:len(rgb), :, 3] > 230
    lo = rgb.min(2)
    bright = (lo > 160) & (rgb.max(2)-lo < 42) & valid
    return rgb, valid, bright


def _proposal(rgba):
    masks = _markings(rgba)
    if masks is None:
        return
    rgb, valid, bright = masks
    h, w = rgba.shape[:2]
    _, labels, boxes, _ = cv2.connectedComponentsWithStats(bright.astype('uint8'))
    pad = max(2, round(h*.009))
    kernel = np.ones((2*pad+1, 2*pad+1), 'u1')
    candidates = []
    for i in np.argsort(-boxes[:, 4])[:16]:
        x, y, a, b, count = map(int, boxes[i])
        if i == 0 or not .0005*h*h < count < .008*h*h or min(a,b) < h*.022:
            continue
        if not .62 < a/b < 2.7 or count < a*b*.42 or x < pad or y < pad or y+b+pad >= len(rgb):
            continue
        roi = np.s_[y-pad:y+b+pad, x-pad:x+a+pad]
        mask = labels[roi] == i
        edge = (cv2.dilate(mask.astype('uint8'), kernel) != 0) & ~mask
        dark = rgb[roi].mean(2) < 100
        if (dark & valid[roi])[edge].mean() < .42 or valid[roi][edge].mean() < .94:
            continue
        yy, xx = np.indices(mask.shape)
        u = (xx-pad+.5)*2/a-1
        v = (yy-pad+.5)*2/b-1
        # Restrict the measurement to the inside of the fitted contour.
        # The outer ring is usually even darker than the pupil.
        core = (u*u+v*v < .925**2) & dark & valid[roi]
        gaze = None
        if core.sum() >= .008*a*b:
            xy = np.array([u[core].mean(), v[core].mean()])
            if np.linalg.norm(xy) > .38:
                gaze = (xy, np.median(rgb[roi][core], axis=0), np.sqrt(core.sum()/(a*b)))
        candidates.append((count, a, b, (x+a/2)/w, (y+b/2)/h, gaze))
    return max(candidates, key=lambda p:p[0], default=None)


def _lid_pairs(rgba, size, area, closed):
    """Shortlist left/right patches at the scale of the supported eye."""
    masks = _markings(rgba)
    if masks is None:
        return []
    rgb, valid, bright = masks
    w = rgba.shape[1]
    mask = ((rgb.mean(2) < 100) & valid) if closed else bright
    _, _, boxes, centers = cv2.connectedComponentsWithStats(mask.astype('uint8'))
    patches = []
    for k in np.argsort(-boxes[:, 4])[:24]:
        x, y, a, b, count = map(int, boxes[k])
        if not k or min(x,y) <= 0 or x+a >= w or y+b >= len(rgb):
            continue
        ratio = count/area
        if closed:
            if not (.62 < ratio < 1.95 and .53*size < min(a,b) <= max(a,b) < 1.45*size):
                continue
            # A dark rim with a bright centre is an open eye.
            if count < a*b*.53 or bright[y:y+b, x:x+a].mean() > .035:
                continue
        elif not (.1 < ratio < .72 and min(a,b) > .24*size and max(a,b) < 1.1*size):
            continue
        if valid[y:y+b, x:x+a].mean() > .90:
            patches.append((centers[k], ratio))
    return [(np.array([a,b]), (r+s)/2) for a,r in patches for b,s in patches
            if b[0]-a[0] > .7*size and 1.15*size < np.linalg.norm(b-a) < 2.3*size]


def _paired_blinks(crops, proposals, stable, lids):
    # A tilt can split both eye outlines. Only bridge short gaps bounded by
    # tracked eyes, with a full pair narrowing, closing and reopening.
    tilts = []
    size = np.median([p[1] for p in stable])
    area = np.median([p[0] for p in stable])
    for i in range(2, len(crops)-2):
        if any(proposals[i-1:i+2]) or min(lids[i-1:i+2]) < 1:
            continue
        tracking = [p for p in proposals[max(i-3,0):i-1] if p]
        resuming = [p for p in proposals[i+2:i+4] if p]
        if not tracking or not resuming:
            continue
        closed = _lid_pairs(crops[i], size, area, True)
        if not closed:
            continue
        prev = _lid_pairs(crops[i-1], size, area, False)
        nxt = _lid_pairs(crops[i+1], size, area, False)
        def supported(patches, proposal):
            center = np.array(proposal[3:5])*len(crops[i])
            return [(pts, ratio) for pts, ratio in patches
                    if np.linalg.norm(pts-center, axis=1).min() < 2.4*size]

        prev = supported(prev, tracking[-1])
        nxt = supported(nxt, resuming[0])
        for pair, _ in closed:
            def nearby(patches):
                for pts, openness in patches:
                    delta = pts-pair
                    if (np.linalg.norm(delta[0]-delta[1]) < .32*size and
                            np.linalg.norm(delta, axis=1).max() < 1.5*size):
                        yield delta, openness, pts[1]-pts[0]
            before, after = list(nearby(prev)), list(nearby(nxt))
            neighbors = [(np.linalg.norm(a+b, axis=1).max(), left, right, v, w)
                         for a,left,v in before for b,right,w in after]
            if neighbors:
                error, left, right, v, w = min(neighbors, key=lambda match: match[0])
                if error < size:
                    lids[i-1:i+2] = [round(float(left), 3), 0., round(float(right), 3)]
                    # A projected angle is a guide, not a 3D rotation.
                    for dx, dy in (v, pair[1]-pair[0], w):
                        tilts.append(abs(np.arctan2(dy, dx)))
                    break
    if tilts:
        return round(float(np.median(tilts)), 4)


def measure(crops):
    """Return a compact estimate in eye-local coordinates, or abstain."""
    if not 5 <= len(crops) <= 64:
        return
    proposals = [_proposal(rgba) for rgba in crops]
    good = [p for p in proposals if p and p[5]]
    if len(good) < max(4, .32*len(crops)):
        return
    # Determine the forward direction in the source view. Reflect only
    # this local coordinate for the opposite eye, never the whole image.
    facing = np.median([p[3] for p in good])-.5
    if abs(facing) < .04:
        return
    mid = np.median([p[5][0] for p in good], axis=0)
    stable = [p for p in good if np.linalg.norm(p[5][0]-mid) < .22]
    if len(stable) < max(4, .32*len(crops)) or np.linalg.norm(mid) < .38:
        return
    pos = np.median([p[5][0] for p in stable], axis=0)
    pos[0] *= np.sign(facing)
    color = np.median([p[5][1] for p in stable], axis=0)
    radius = np.median([p[5][2] for p in stable])
    # A missing detection alone can also mean occlusion. Only retain a
    # closure after a narrowing of the same bright patch on adjacent frames.
    height = np.percentile([p[2] for p in stable], 75)
    lids = [1.] * len(crops)
    for i, p in enumerate(proposals):
        if p is not None:
            continue
        for direction in (-1, 1):
            a, b = i+direction, i+2*direction
            if not (0 <= b < len(crops) and proposals[a] and proposals[b]):
                continue
            prev, earlier = proposals[a], proposals[b]
            if prev[2] < .68*height and prev[2] < earlier[2]*.83 and abs(prev[3]-earlier[3]) < .1:
                lids[i] = 0.
                lids[a] = round(float(prev[2]/height), 3)
                lids[b] = min(1., round(float(earlier[2]/height), 3))
    tilt = _paired_blinks(crops, proposals, stable, lids)
    result = dict(v=1, frames=len(crops), support=len(stable), gaze=pos.round(4).tolist(),
                  ink=color.astype(int).tolist(), radius=round(float(radius), 4), open=lids)
    if tilt is not None:
        result['tilt'] = tilt
    return result
