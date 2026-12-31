"""Low, elongated outcrops on light ground, with two-baseline evidence.

Preserve the measured front bearing and silhouette in walking coordinates.
Thickness, the buried foot and the reverse face are completed by the renderer.
"""
import cv2
import numpy as np


def detect(rgb, valid, depth, fx, fy, frame, points, distances, patches=None):
    from landform import _ground_xz
    h, w = valid.shape
    occupied = np.zeros((h, w), bool)
    good = (valid > 0) & (depth > 2.6) & (depth < 12) & (np.arange(h)[:, None] > .58*h)
    if good.sum() < .03*h*w or len(points) < 5:
        return [], occupied
    _, sat, value = cv2.split(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV))
    threshold = min(164, .77*np.median(value[good]))
    core = good & (value < threshold) & (sat < 139)
    k = max(3, round(h/110) | 1)
    closed = cv2.morphologyEx(core.astype('uint8'), cv2.MORPH_CLOSE, np.ones((k, 2*k+3), 'uint8'))
    _, labels, stats, _ = cv2.connectedComponentsWithStats(closed)
    u, v = np.rint(points).astype(int).T
    u, v = u.clip(0, w-1), v.clip(0, h-1)
    items = []
    for idx in np.argsort(-stats[1:, 4])+1:
        x, y, dx, dy, area = map(int, stats[idx])
        if area < .00125*w*h:
            break
        if x < k or x+dx > w-k or y < .59*h or y+dy > .96*h:
            continue
        if not (1.65 < dx/dy < 6.5 and .24 < area/(dx*dy) < .94):
            continue
        island = (labels == idx) & good
        if island.sum() < .92*area:
            continue
        # Dark cast shadows have almost the same depth gradient as the
        # ground. Demand a well-distributed set of triangulated surface hits.
        near = cv2.dilate(island.astype('uint8'), np.ones((2*k-1, 2*k-1), 'uint8'))
        hits = (near[v, u] > 0) & good[v, u] & (abs(distances-depth[v, u]) < .08*distances)
        if hits.sum() < 5:
            continue
        d = float(np.median(distances[hits]))
        hits &= abs(distances-d) < .065*d
        if hits.sum() < 5 or np.ptp(u[hits]) < .43*dx:
            continue
        if np.median(abs(distances[hits]-d)) > .04*d:
            continue
        # Crop neighbouring fragments at depth discontinuities, then take
        # the longest contiguous run. Preserve gaps where the actor masked it.
        # Segment in the reference depth field's local scale. A camera
        # fit can shift a whole patch together by several percent. Applying
        # that global offset as an edge test splits one rock into pieces.
        reference = float(np.median(depth[v[hits], u[hits]]))
        island &= abs(depth-reference) < .047*reference
        cols = np.where(island.sum(axis=0) >= max(2, int(.085*dy)))[0]
        if not len(cols):
            continue
        spans = np.split(cols, np.flatnonzero(np.diff(cols) > k+2)+1)
        # An intervening tuft can split the face into two runs. Join only
        # nearby runs backed by independent depth samples on both sides.
        groups = []
        def supported(run):
            return ((u >= run[0]) & (u <= run[-1]) & hits).sum() >= 2
        for span in spans:
            if (groups and span[0]-groups[-1][-1] < .115*dx and
                    supported(span) and supported(groups[-1])):
                groups[-1] = np.r_[groups[-1], span]
            else:
                groups.append(span)
        cols = max(groups, key=len)
        lo, hi = int(cols[0]), int(cols[-1])
        hits &= (u >= lo-k) & (u <= hi+k)
        if hits.sum() < 5 or hi-lo < .06*w or np.ptp(u[hits]) < .48*(hi-lo):
            continue
        island[:, :lo] = False
        island[:, hi+1:] = False
        middle = np.median(depth[island])
        if np.percentile(abs(depth[island]-middle), 85) > .041*middle:
            continue
        # Screen out painted stripes and cast shadows, even with reliable
        # matches. Require a depth break behind a flatter visible face.
        cols = np.flatnonzero(island.sum(0) > k+1)
        if len(cols) < .3*(hi-lo):
            continue
        high = island.argmax(0)[cols]
        low = h-1-island[::-1].argmax(0)[cols]
        offset = 2*k
        behind = depth[high-offset, cols]
        top = depth[high+1, cols]
        base = depth[low-1, cols]
        rise = (behind-top)/(offset+1)
        slope = abs(top-base)/np.maximum(1, low-high-2)
        exposed = ((behind-top > .042*top) & (rise > 1.8*slope) &
                   (behind < 18) & (valid[high-offset, cols] > 0))
        if exposed.mean() < .22:
            continue
        width = (hi-lo+1)*d/fx
        if not .6 < width < 3.9:
            continue
        # A robust line through independent depth samples carries the actual
        # near/far tilt. Do not let a noisy pair flip the order of the slices.
        us, ds = points[hits, 0], distances[hits]
        if len(us) > 128:
            take = np.argsort(us)[np.linspace(0, len(us)-1, 128).astype(int)]
            us, ds = us[take], ds[take]
        a, b = np.triu_indices(len(us), 1)
        ok = abs(us[a]-us[b]) > .27*(hi-lo)
        if not ok.any():
            continue
        slope = float(np.median((ds[a[ok]]-ds[b[ok]])/(us[a[ok]]-us[b[ok]])))
        slope = float(np.clip(slope, -.52*d/fx, .52*d/fx))
        center = float(np.median(ds-slope*(us-(lo+hi)/2)))
        profile, bands = [], []
        bins = np.array_split(np.arange(lo, hi+1), int(np.clip(round(width/.115)+1, 7, 22)))
        for j, band in enumerate(bins):
            rows, ii = np.where(island[:, band])
            if len(rows) < 3:
                continue
            pixel = lo if not j else hi if j == len(bins)-1 else float(band.mean())
            front = center+slope*(pixel-(lo+hi)/2)
            side, forward = _ground_xz((pixel-w/2)*front/fx, front, frame)
            low, high = np.percentile(rows, [3, 97])
            bands.append((pixel,band[0],band[-1],low,high))
            height = (high-low+1)*front/fy
            col = rgb[rows, band[ii]]
            base = np.median(col[rows >= np.median(rows)], axis=0).astype(int)
            top = np.median(col[rows <= np.median(rows)], axis=0).astype(int)
            profile.append([round(side, 4), round(2-forward, 4), round(float(height), 4),
                            *base.tolist(), *top.tolist()])
        if len(profile) < 6:
            continue
        line = np.asarray(profile)
        if (np.diff(line[:, 0]) <= 0).any() or not .18 < line[:, 2].max() < 1.1:
            continue
        if not (np.min(abs(line[:, 0])) > 1.65 and np.max(abs(line[:, 0])) < 7.45
                and line[:, 1].min() > -10.1 and line[:, 1].max() < -1.3):
            continue
        items.append(dict(profile=profile, tracks=int(hits.sum()), distance=round(center, 4),
                          box=[lo, y, hi-lo+1, dy], pixels=int(island.sum()),
                          edgeColumns=int(exposed.sum())))
        if patches is not None:
            patches.append((items[-1],bands,island))
        occupied |= island
        if len(items) == 3:
            break
    return items, occupied
