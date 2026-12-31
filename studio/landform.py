"""Extract a small metric ground survey and fence supports for a walkable mesh.

Camera coordinates are OpenCV. The common Y-up walking frame has its camera
above (0, 0, 2). Positions outside the survey are supplied by the world builder.
"""
import json
import zlib

import cv2
import numpy as np


def _triangulated(job, shape, indices):
    """Load only complete, accepted baseline pairs belonging to this survey."""
    evidence, report = job / 'triangulated.npz', job / 'multiview.json'
    if not evidence.exists() or not report.exists():
        return None
    measured = json.loads(report.read_text())
    if not measured.get('applied') or measured.get('indices') != indices:
        return None
    with np.load(evidence) as data:
        if data['indices'].tolist() != indices or tuple(data['shape']) != tuple(shape):
            return None
        wide = data['wide']
        return data['points'], data['depth'], (wide if wide.size else None)


def _frame_support(job, image, traces=None, samples=None):
    """Confidence at corners tracked forward and back in all selected frames."""
    h, w = image.shape[:2]
    valid = np.ones((h, w), 'uint8')
    count, indices = 0, []
    if not (job / 'views.npz').exists():
        return valid, valid * 0, count, indices
    from multiview import matches
    with np.load(job / 'views.npz') as data:
        gray, mask, indices = data['gray'], data['masked'], data['indices'].tolist()
    features = cv2.goodFeaturesToTrack(gray[0], 4500, .003, 5, mask=(mask[0] == 0).astype('uint8'))
    valid = cv2.resize((mask[0] == 0).astype('uint8'), (w, h), interpolation=cv2.INTER_NEAREST)
    support = np.zeros_like(valid)
    if features is not None:
        pts, views = matches(gray, mask, features[:, 0])
        measured = _triangulated(job, gray[0].shape, indices)
        if measured is not None:
            origin, distances, wide = measured
            if samples is not None:
                samples.extend([origin*[w/gray.shape[2], h/gray.shape[1]], distances])
            if wide is not None:
                # Avoid double-counting where both tracking methods worked.
                taken = np.zeros(gray[0].shape, 'uint8')
                for xy in np.rint(wide[0]).astype(int):
                    cv2.circle(taken, tuple(xy), 3, 1, -1)
                x, y = pts.astype(int).T
                novel = taken[y, x] == 0
                pts = np.vstack((pts[novel], wide[0])).astype('float32')
                views = [np.vstack((q[novel], r)).astype('float32') for q, r in zip(views, wide[1:])]
        if traces is not None:
            ratio = np.array([w/gray.shape[2],h/gray.shape[1]],dtype='float32')
            traces.extend([pts*ratio,[q*ratio for q in views]])
        count = len(pts)
        for p in pts * [w / gray.shape[2], h / gray.shape[1]]:
            cv2.circle(support, tuple(np.rint(p).astype(int)), max(4, w // 50), 1, -1)
    return valid, support, count, indices


def cloud_view(job, *, private=False):
    """Open read-only. In private mode touched pages are copied into RAM."""
    with (job / 'scene/scene.ply').open('rb') as f:
        header = f.read(8192)
        offset = header.index(b'end_header\n') + len(b'end_header\n')
        n = int(header.split(b'element vertex ')[1].split()[0])
    return np.memmap(job / 'scene/scene.ply', '<f4', 'c' if private else 'r', offset=offset, shape=(n, 14))


def _project(job, camera, shape, scale, reach=18, *, cloud=None):
    if cloud is None:
        cloud = cloud_view(job)
    h, w = shape
    x, y, z = cloud[::2, :3].T
    good = (cloud[::2, 6] > -.3) & (z > .08) & (z * scale < reach)
    fx, fy = [camera['focal_px'] * a / camera[b] for a, b in [(w, 'width'), (h, 'height')]]
    u = np.rint(x[good] * fx / z[good] + w / 2).astype(int)
    v = np.rint(y[good] * fy / z[good] + h / 2).astype(int)
    hit = (u >= 0) & (v >= 0) & (u < w) & (v < h)
    depth = np.full(shape, max(50, reach+1), 'float32')
    np.minimum.at(depth, (v[hit], u[hit]), z[good][hit] * scale)
    depth = cv2.medianBlur(cv2.erode(depth, np.ones((3, 3), 'uint8')), 3)
    return depth, fx, fy


def _posts(rgb, good, support, depth, fx):
    h, w = good.shape
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    lines = cv2.HoughLinesP(cv2.Canny(gray, 30, 90) * good, 1, np.pi / 180,
                            max(12, h // 24), minLineLength=h * .074, maxLineGap=h * .027)
    hits = []
    for u, t, v, b in ([] if lines is None else lines.reshape(-1, 4)):
        if abs(v - u) > .16 * abs(b - t) or max(t, b) < .43*h:
            continue
        l, r = max(0, min(u, v) - 6), min(w, max(u, v) + 7)
        span = slice(min(b, t), max(b, t)+1), slice(l, r)
        z = depth[span][good[span] > 0]
        z = z[(z > 1) & (z < 12)]
        if not len(z):
            continue
        d = float(np.percentile(z, 40))
        x = float(((u + v) * .5 - w / 2) * d / fx)
        score = abs(t - b) * (1 + 2 * float(support[span].mean()))
        if 1.75 < abs(x) < 8 and d > 2.8:
            hits.append((score, round(x, 2), round(2 - d, 2)))
    selected = []
    for _, x, z in sorted(hits, reverse=True):
        if all(np.hypot(a - x, b - z) > .65 for a, b in selected):
            selected.append([x, z])
    return selected[:12]


def _rail(rgb, valid, support, fx, fy, eye, frame=None):
    """Find a row of upright segments with a common base in the film.

    Thin rails often return background depth. Use a ground-ray estimate only
    when enough independent posts agree along a wide span. Keep the pixel
    observations distinct from the bounded walkable layout.
    """
    h, w = valid.shape
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    lines = cv2.HoughLinesP(cv2.Canny(gray, 30, 90) * valid, 1, np.pi / 180,
                            max(12, h // 24), minLineLength=h * .074, maxLineGap=h * .027)
    if lines is None:
        return None
    hits = []
    for a, b, c, d in lines.reshape(-1, 4):
        top, bottom = sorted([int(b), int(d)])
        height = bottom-top
        if not (.55*h < bottom < .88*h and .096*h < height < .48*h and abs(a-c) < height*.16):
            continue
        x = int((a+c)/2)
        observed = support[top:bottom,max(0,x-7):x+8].mean()
        hits.append((height*(1+observed), x, top, bottom, bool(observed)))
    # The mask can split an edge into multiple Hough segments. Merge
    # overlapping evidence before selecting one representative per post.
    distinct = []
    for score, x, top, bottom, tracked in sorted(hits, reverse=True):
        if any(abs(x-r[1]) <= w*.031 for r in distinct):
            continue
        for _, u, a, b, stable in hits:
            if abs(x-u) < w*.014 and a < bottom+.018*h and b > top-.018*h:
                top, bottom = min(top,a), max(bottom,b)
                tracked |= stable
        if bottom-top < .48*h:
            distinct.append((score,x,top,bottom,tracked))
    if len(distinct) < 4:
        return None
    def group(r):
        return [q for q in distinct if abs(q[3]-r[3]) < .045*h and abs(q[2]-r[2]) < .085*h]
    row = max((group(r) for r in distinct), key=lambda q:(len(q),sum(i[0] for i in q)))
    if len(row) < 4 or np.ptp([r[1] for r in row]) < .44*w:
        return None
    base = np.median([r[3] for r in row])
    nx,ny,nz = frame['basis'][1] if frame else (0,1,0)
    down = ny*(base-h/2)/fy+nz
    if down<=.04:
        return None
    distance = (frame['eye'] if frame else eye)/down
    if not 2.9 < distance < 22:
        return None
    # Leave a walkable strip past the back of the fence at the edge of the tile.
    z = min(9.45, distance)
    posts = []
    for _, u, top, bottom, tracked in sorted(row,key=lambda q:q[1]):
        ray = nx*(u-w/2)/fx+ny*(bottom-h/2)/fy+nz
        if ray<=.04:
            continue
        d = z*np.clip(down/ray, .95, 1.05)
        x,forward = _ground_xz((u-w/2)*d/fx,d,frame)
        posts.append(dict(x=round(float(x),3), z=round(float(2-forward),3),
                          height=round(float((bottom-top)*d/fy),3),
                          pixel=[u,top,bottom], tracked=tracked))
    if len(posts)<4:
        return None
    return dict(anchors=posts, sourceDepth=round(float(distance),3), fittedDepth=round(float(z),3))


def _swing(job, rgb, valid, support, depth, fx, fy, eye):
    """Find paired, painted diagonal tubes of an obliquely viewed swing.

    A masked subject may split both tubes. Keep the measured segments and
    view support separate from the estimates for occluded feet and caps.
    """
    h, w = valid.shape
    if min(h,w)<80:
        return None
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    pairs = []
    for lo, hi in [(87,129), (35,84), (0,32), (147,179)]:
        mask = cv2.inRange(hsv, (lo,52,59), (hi,232,242)) * valid
        lines = cv2.HoughLinesP(mask, 1, np.pi/360, max(18,h//15),
                                minLineLength=.155*h, maxLineGap=.035*h)
        if lines is None:
            continue
        candidates = []
        for a,b,c,e in sorted(lines.reshape(-1,4), key=lambda p: -abs(p[3]-p[1])):
            if b>e:
                a,b,c,e = c,e,a,b
            if e-b < .15*h:
                continue
            slope = float((c-a)/(e-b))
            u = a+slope*(h*.5-b)
            if not .16 < abs(slope) < .72 or any(abs(u-r['u']) < w*.035 for r in candidates):
                continue
            points = np.linspace([a,b],[c,e],44).round().astype('float32')
            x,y = points.astype(int).T
            if mask[y,x].astype(bool).mean()<.64:
                continue
            color = np.median(rgb[y,x],axis=0).astype(int)
            candidates.append(dict(u=u, slope=slope, points=points, color=color,
                                   evidence=float(support[y,x].mean())))
            if len(candidates)>=18:
                break
        for i,p in enumerate(candidates):
            for q in candidates[i+1:]:
                # The nearer leg must be visible down to the lawn. The other
                # may disappear behind an actor, but its top must be visible.
                near,far = sorted([p,q], key=lambda r: -r['points'][-1,1])
                gap = abs(near['u']-far['u'])/w
                if not .085<gap<.44 or near['slope']*far['slope']<=0:
                    continue
                if abs(near['slope']-far['slope'])>.245 or np.linalg.norm(p['color']-q['color'])>74:
                    continue
                if not .54*h<near['points'][-1,1]<.9*h or far['points'][0,1]>.32*h:
                    continue
                if min(abs(r['u']-w*.5) for r in [p,q]) < .045*w:
                    continue
                length = sum(r['points'][-1,1]-r['points'][0,1] for r in [p,q])
                quality = length*(1+.3*(p['evidence']+q['evidence']))
                pairs.append((quality,near,far))
    if not pairs:
        return None
    _,near,far = max(pairs,key=lambda p:p[0])
    # Check the actual shaft samples across frames as well as the sparse
    # corners near each. A smooth tube may have no trackable texture.
    views = job/'views.npz'
    ratio = None
    if views.exists():
        from multiview import matches, relative_depth
        with np.load(views) as data:
            frames, masks, ids = data['gray'], data['masked'], data['indices'].tolist()
        traces = []
        for r in [near,far]:
            xy = (r['points'] * [frames.shape[2]/w,frames.shape[1]/h]).astype('float32')
            pts,qs = matches(frames,masks,xy)
            traces.append((pts,qs))
            r['tracked'] = len(pts)
        if max(near['tracked'],far['tracked'])<6:
            return None
        report = job/'multiview.json'
        if report.exists():
            pose = json.loads(report.read_text())
            if pose.get('applied') and ids==pose.get('indices'):
                vh,vw = frames.shape[1:]
                K = np.array([[fx*vw/w,0,vw/2],[0,fy*vh/h,vh/2],[0,0,1.]])
                ratio = relative_depth(traces,pose.get('poses',[]),K)
    legs = []
    for r in (near,far):
        (u0,v0),(u1,v1) = r['points'][[0,-1]].astype(int)
        # Sample the lower fifth of the observed support. Unseen legs are
        # extrapolated from their bearing and the depth of the nearer one.
        xs,ys = r['points'][-10:].astype(int).T
        z = depth[ys,xs]
        z = z[(z>.6)&(z<18)]
        measured = len(z)>=4
        if measured:
            d = float(np.median(z))
        elif legs and ratio:
            d = legs[0]['depth']*ratio['ratio']
        elif v1 > .55*h:
            d = float(eye*fy/(v1-h/2))
            if legs:
                d = min(legs[0]['depth']*1.75,d)
        elif legs:
            d = legs[0]['depth']*1.4
        else:
            return None
        if not 2.5<d<26:
            return None
        hidden = v1 < .54*h
        u = float(u0+r['slope']*(h/2+eye*fy/d-v0)) if hidden else float(u1)
        legs.append(dict(pixel=[int(u0),int(v0),int(u1),int(v1)], tracked=r.get('tracked',0),
                         slope=round(r['slope'],4), bearing=round(float((u-w*.5)/fx),5),
                         depth=round(d,3), sampled=bool(measured), occluded=bool(hidden)))
    # Reject degenerate fits and leave a central walking lane for the route.
    if legs[0]['bearing']*legs[1]['bearing']<=0:
        return None
    return dict(supports=legs, relative=ratio, rgb=((near['color']+far['color'])//2).tolist(), samples=44)


def _deck(rgb, valid, support, depth, fx):
    """Locate a horizontal apron of wood, then measure its receding seams.

    Use only in scenes classified as timber decking. Fit the perspective fan
    to dark lines across many rows so isolated shadows do not become boards.
    """
    h,w = valid.shape
    # Look for a broad change in surface colour across independent columns.
    top, bottom = int(.57*h), int(.91*h)
    span = max(3, round(.012*h))
    a = rgb.astype('float32')
    diff = np.linalg.norm(a[span*2:] - a[:-span*2], axis=2)
    ok = (valid[span*2:] & valid[:-span*2]) > 0
    score = ((diff > 42) & ok).mean(axis=1)
    edge = int(score[top-span:bottom-span].argmax()+top)
    if score[edge-span] < .4:
        return None
    # Centre the transition within the run of high-contrast scanlines.
    band = np.arange(edge-span,edge+2*span)
    edge = int(np.median(band[score[band-span] > .38]))
    first = edge+span
    measured = (valid > 0) & (.65 < depth) & (depth < 15)
    def distance(j):
        patch = slice(j,j+span*2)
        vals = depth[patch][measured[patch]]
        return float(np.median(vals)) if len(vals) > w*span*.4 else 0
    far, near = distance(first),distance(h-span*2)
    if not 2.3 < far < 10 or not .4 < near/far < .98:
        return None
    gray = cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
    u,v = np.meshgrid(np.arange(w,dtype='float32'),np.arange(first,h,dtype='float32'))
    best = None
    for ratio in np.linspace(1.14,1.88,12):
        x = ((u-w/2)*(1+(ratio-1)*(v-edge)/(h-edge))+w/2).astype('float32')
        mono = cv2.remap(gray,x,v,cv2.INTER_LINEAR).astype('float32')
        mask = cv2.remap(valid,x,v,cv2.INTER_NEAREST)
        stable = cv2.remap(support,x,v,cv2.INTER_NEAREST)
        radius = max(2,round(w/240))
        contrast = (np.roll(mono,radius,axis=1)+np.roll(mono,-radius,axis=1))*.5-mono
        strength = (np.maximum(contrast,0)*mask*(1+stable*.18)).mean(axis=0)
        strength[:radius] = strength[-radius:] = 0
        maxima = cv2.dilate(strength[None,:],np.ones((1,max(5,w//32)),'uint8'))[0]
        pts = np.where((strength == maxima) & (strength > 9))[0]
        delta = np.diff(pts)
        delta = delta[(delta > w*.022) & (delta < w*.15)]
        if len(delta) < 4:
            continue
        pitch = np.median(delta)
        matches = np.abs(delta-pitch) < .15*pitch
        if matches.sum() < 4 or matches.mean() < .55:
            continue
        quality = int(matches.sum()) * np.median(np.minimum(30,strength[pts]))
        if best is None or quality > best[0]:
            best = (quality,float(np.median(delta[matches])),int(matches.sum()))
    if best is None:
        return None
    color = np.median(rgb[first:][valid[first:] > 0],axis=0).astype(int).tolist()
    return dict(edge=edge, far=round(2-far,3), near=round(2-near,3),
                halfWidth=round(w*.5*far/fx,3), pitch=round(best[1]*far/fx,3),
                spans=best[2], rgb=color)


def _ground_frame(depth, fx, fy, eye, valid, tracks):
    """Estimate camera roll/pitch from a broad lower plane, when needed.

    Seed hypotheses with visible depth only. Score a separate set of pixels
    and require support across the image. A vertical wall, a tiny foreground
    object or a distant horizon must not set the walking coordinate system.
    """
    h,w = depth.shape
    yy,xx = np.where((valid>0) & (depth>.65) & (depth<17.9) &
                     (np.arange(h)[:,None]>.59*h))
    if len(yy)<max(500,.022*h*w):
        return None
    rng = np.random.default_rng(31)
    ids = rng.choice(len(xx),min(5600,len(xx)),replace=False)
    u,v = xx[ids],yy[ids]
    d = depth[v,u]
    points = np.column_stack(((u-w/2)*d/fx,(v-h/2)*d/fy,d))
    weight = 1.+.45*tracks[v,u].astype(bool)
    # Fully level, well registered scenes keep their original transform.
    if np.average(abs(points[:,1]-eye)<.28,weights=weight)>.62:
        return None
    train = points[::2]
    test = points[1::2]
    tri = rng.integers(0,len(train),(820,3))
    a,b,c = train[tri].transpose(1,0,2)
    normal = np.cross(b-a,c-a)
    normal /= np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-9)
    normal *= np.sign(normal[:,1:2])
    offset = (normal*a).sum(axis=1)
    plausible = ((normal[:,1]>.89) & (abs(normal[:,0])<.23) &
                 (offset>.5*eye) & (offset<1.7*eye))
    if not plausible.any():
        return None
    normal,offset = normal[plausible],offset[plausible]
    error = abs(np.einsum('ij,kj->ik',train,normal)-offset)
    # Prefer the plane consistent with the estimated camera height when
    # several similar slopes are supported by the foreground.
    tolerance = .085+train[:,2:]*.004
    quality = (np.maximum(0,1-(error/tolerance)**2)*weight[::2,None]).sum(axis=0)
    best = np.argmax(quality/(1+.45*abs(offset/eye-1)))
    n,e = normal[best],offset[best]
    for _ in range(4):
        gap = abs(train@n-e)
        fit = weight[::2]*np.maximum(0,1-(gap/.18)**2)**2
        if np.count_nonzero(fit)<40:
            return None
        mean = np.average(train,axis=0,weights=fit)
        q = train-mean
        _,vectors = np.linalg.eigh((q*fit[:,None]).T@q)
        n = vectors[:,0]*np.sign(vectors[1,0])
        e = n@mean
    if not (.5*eye<e<1.7*eye and n[1]>.89 and abs(n[0])<.23):
        return None
    if np.hypot(n[0],n[2])<.035:
        return None
    dist = abs(test@n-e)
    inliers = dist<.16
    score = np.average(inliers,weights=weight[1::2])
    original = np.average(abs(test[:,1]-eye)<.16,weights=weight[1::2])
    if score<.38 or score-original<.22:
        return None
    sx,sy = u[1::2][inliers],v[1::2][inliers]
    if np.ptp(sx)<w*.45 or np.ptp(sy)<h*.105 or len(np.unique(sx*8//w))<5:
        return None
    right = np.array([n[1],-n[0],0.])
    right /= np.linalg.norm(right)
    basis = np.stack((right,n,np.cross(right,n)))
    return dict(basis=basis.round(7).tolist(),eye=round(float(e),5),
                horizon=round(float(h/2-fy*n[2]/n[1]),1),imageHeight=h,
                tested=len(test),inliers=int(inliers.sum()),
                before=round(float(original),4),after=round(float(score),4))


def _level(x, y, z, frame):
    if not frame:
        return x,y,z
    return tuple(a*x+b*y+c*z for a,b,c in frame['basis'])


def _ground_xz(x,d,frame):
    """Level the foot of a camera-aligned prop using the fitted plane."""
    if not frame:
        return x,d
    a,b,c = frame['basis'][1]
    down = (frame['eye']-a*x-c*d)/b
    right,_,forward = _level(x,down,d,frame)
    return right,forward


def _level_props(frame,posts,deck,swing,accents):
    if not frame:
        return
    for point in posts:
        x,d = _ground_xz(point[0],2-point[1],frame)
        point[:] = [round(x,3),round(2-d,3)]
    if deck:
        for key in ('near','far'):
            _,d = _ground_xz(0,2-deck[key],frame)
            deck[key] = round(2-d,3)
    if swing:
        for leg in swing['supports']:
            x,d = _ground_xz(leg['bearing']*leg['depth'],leg['depth'],frame)
            leg.update(bearing=round(x/d,5),depth=round(d,3))
    for group in accents:
        x,d = _ground_xz(group['x'],2-group['z'],frame)
        group.update(x=round(x,3),z=round(2-d,3))


def _survey(rgb, depth, fx, fy, eye, valid, tracks, frame=None):
    """Robust local height and albedo. Empty cells stay absent, not flat."""
    h, w = valid.shape
    v, u = np.mgrid[:h, :w]
    x = (u - w / 2) / fx * depth
    down = (v - h / 2) / fy * depth
    x,down,forward = _level(x,down,depth,frame)
    y = (frame['eye'] if frame else eye)-down
    z = 2-forward
    keep = ((valid>0) & (v>h*.55) & (abs(y)<.66) & (abs(x)<9) &
            (forward>.4) & (z>-9.5) & (depth<18))
    u, v = u[keep], v[keep]
    key = np.rint(x[keep] * 3).astype(int) + 128 * np.rint(z[keep] * 3).astype(int)
    order = np.argsort(key)
    cells = []
    for ids in np.split(order, np.where(np.diff(key[order]))[0]+1):
        if len(ids) < 14:
            continue
        at = v[ids], u[ids]
        floor = np.percentile(y[at], 35)
        if np.median(abs(y[at] - floor)) > .13:
            continue
        i = ids[0]
        colour = np.median(rgb[at], axis=0).astype(int).tolist()
        cells.append([round(x[v[i], u[i]] * 3), round(z[v[i], u[i]] * 3),
                      round(floor * 1000), *colour, int(tracks[at].any())])
    return cells


def _grove(rgb, valid, tracks, fx, fy, frame):
    """Find thin, persistent dark stems where foliage meets lighter grass.

    A horizon silhouette has no reliable range. Keep its angular order, and
    set the row back into the playable tile rather than inventing disparity.
    """
    h,w = valid.shape
    if h < 80 or not tracks.any():
        return []
    hue,sat,val = cv2.split(cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV))
    r,g,b = rgb.astype('int16').transpose(2,0,1)
    leaves = (hue>=31)&(hue<=103)&(sat>66)&(val<164)&(g>r+10)&(valid>0)
    grass = (hue>=23)&(hue<=83)&(sat>52)&(val>=67)&(valid>0)
    shade = (val<98)&(r<50)&((b>r+6)|(r>g+7))&(valid>0)
    # Use the rolled horizon at each column, with a small allowance for
    # uneven ground at the roots. No depth is inferred from this strip.
    if frame:
        a,c,e = frame['basis'][1]
        row = h/2-fy*(e+a*(np.arange(w)-w/2)/fx)/c
    else:
        # Without a plane, locate the strongest broad foliage/grass boundary.
        choices = range(int(.47*h),int(.8*h),max(1,h//100))
        row = np.full(w,max(choices,key=lambda i:float(np.mean(
            leaves[i-h//7:i].mean(0)*grass[i:i+h//12].mean(0)))))
    col = np.arange(w)
    roots = np.rint(row).astype(int)
    def band(mask, lo, hi):
        y = roots + np.arange(round(lo*h),round(hi*h))[:,None]
        return mask[np.clip(y,0,h-1),col].mean(0)
    stem = (band(shade,-.056,0)>.68)&(band(grass,.035,.09)>.44)
    stem &= (band(leaves,-.25,-.08)>.54)&(band(tracks,-.12,.01)>.48)
    stem &= (row>.33*h)&(row<.86*h)
    candidates = []
    for u in np.flatnonzero(np.diff(np.r_[False,stem,False])).reshape(-1,2):
        left,right = map(int,u)
        if not .007*w <= right-left <= .049*w:
            continue
        x = (left+right-1)//2
        y = int(roots[x])
        window = slice(max(0,x-w//24),min(w,x+w//24+1))
        rows = np.flatnonzero(leaves[:y,window].mean(1)>.5)
        if len(rows)<.15*h:
            continue
        top = int(np.percentile(rows,4))
        patch = rgb[top:y,window][leaves[top:y,window]]
        a,_,c = _level((x-w/2)/fx,(y-h/2)/fy,1,frame)
        bearing = a/c
        if abs(bearing)<.064 or abs(bearing)>.75:
            continue
        candidates.append((x,y,top,right-left,bearing,np.median(patch,axis=0).astype(int).tolist()))
    trees = []
    for x,y,top,width,bearing,color in sorted(candidates,key=lambda p:abs(p[4])):
        side = 1 if bearing>0 else -1
        # Leave room for a continuous walking lane, and stagger close stems.
        d = 10.35 if len(trees)%2==0 else 9.52
        px = side*max(1.48,abs(bearing)*d)
        if any(np.hypot(px-p['x'],2-d-p['z'])<.97 for p in trees):
            continue
        trees.append(dict(x=round(px,3),z=round(2-d,3),u=x,base=y,top=top,
                          bearing=round(bearing,5),tint=color,
                          radius=round(float(np.clip(width*d/(2*fx),.092,.20)),3),
                          height=round(float(np.clip((y-top)*d/fy,1.3,5.6)),3)))
    return trees[:10] if len(trees)>=2 else []


def _round_prop(rgb, valid, tracks, depth, fx, fy, frame):
    """Keep one round red foreground object only with colour, depth and tracks."""
    h,w = valid.shape
    hue,sat,val = cv2.split(cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV))
    red = ((hue<9)|(hue>171))&(sat>112)&(val>98)&(valid>0)
    _,labels,stats,_ = cv2.connectedComponentsWithStats(red.astype('uint8'))
    for i in np.argsort(-stats[1:,4])+1:
        u,v,dx,dy,area = map(int,stats[i])
        if area<.001*h*w:
            break
        if area>.018*h*w or v<.56*h or not .77<dx/dy<1.31 or not .52<area/(dx*dy)<.91:
            continue
        if u==0 or v+dy>=h or u+dx>=w:
            continue
        mask = labels==i
        if (tracks[mask]>0).mean()<.32:
            continue
        sample = depth[mask]
        d = float(np.median(sample))
        if not 2.7<d<10 or np.median(abs(sample-d))>.14:
            continue
        radius = float((dx/fx+dy/fy)*d/4)
        if not .098<radius<.36:
            continue
        x,forward = _ground_xz((u+dx/2-w/2)*d/fx,d,frame)
        return dict(x=round(x,3),z=round(2-forward,3),radius=round(radius,3),
                    tint=np.median(rgb[mask],axis=0).astype(int).tolist(),area=area)
    return None


def _accents(rgb, valid, depth, fx, fy, clusters=None):
    """Candidate groups of small, vivid red tips against cool ground.

    Store the measured offsets and tint. Stems joining the tips to a common
    base are generated geometry, not inferred species labels.
    """
    h, w = valid.shape
    hue, sat, light = cv2.split(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV))
    red = (((hue < 7) | (hue > 167)) & (sat > 114) & (light > 47) & (valid > 0)).astype('uint8')
    n, labels, stats, centers = cv2.connectedComponentsWithStats(red)
    tips = []
    for j in range(1, n):
        x, y, dx, dy, area = stats[j]
        if not (y > .47*h and 2 <= dx <= .034*w and 2 <= dy <= .06*h and
                .44 < dx/dy < 2.15 and .46*dx*dy < area):
            continue
        pixels = rgb[y:y+dy, x:x+dx][labels[y:y+dy, x:x+dx] == j]
        tips.append((*centers[j], np.sqrt(area / np.pi), np.median(pixels, axis=0).astype(int).tolist()))
    result = []
    if len(tips) > 400:
        return result
    while tips and len(result) < 8:
        tip = tips.pop()
        group = [tip]
        for q in tips[:]:
            if np.hypot(q[0]-tip[0], q[1]-tip[1]) < .115*w:
                group.append(q)
                tips.remove(q)
        if not 3 <= len(group) <= 22:
            continue
        xy = np.array([q[:2] for q in group])
        u, v = xy.mean(axis=0)
        bottom = min(h-1, round(xy[:, 1].max() + max(.035*h, np.ptp(xy[:, 1])*.53)))
        patch = depth[bottom-5:bottom+4, max(0, round(u)-5):round(u)+6]
        samples = patch[(patch > .4) & (patch < 11)]
        if not len(samples):
            continue
        d = float(np.median(samples))
        x = (u-w/2)*d/fx
        if abs(x) < .24:
            continue
        if clusters is not None:
            clusters.append(group)
        result.append(dict(x=round(float(x),3), z=round(2-d,3),
            tips=[[round(float((a-u)*d/fx),3), round(float((bottom-b)*d/fy),3),
                   round(float(r*d/fx),3), col] for a,b,r,col in group]))
    return result


def build(job, info, camera, *, cloud=None, verified_window=None):
    rgb = cv2.cvtColor(cv2.imread(str(job / 'scene/image.png')), cv2.COLOR_BGR2RGB)
    h, w = rgb.shape[:2]
    if w > 1200:
        rgb = cv2.resize(rgb, (1200, round(h * 1200 / w)), interpolation=cv2.INTER_AREA)
        h, w = rgb.shape[:2]
    report = job / 'around/paint.json'
    paint = json.loads(report.read_text()) if report.exists() else {}
    words = paint.get('words') or {}
    desc = (words.get('place', '') + ' ' + words.get('ground', '')).lower()
    actor = info.get('actor') or {}
    contact = actor.get('shade') or actor.get('meshFoot')
    height = (-actor['track'][0][1] - contact['at'][1] * actor['scale'] if contact else 1.6)
    scale = float(np.clip(1.3 / max(height, .25), .45, 2.4))
    eye = scale * height
    traces, samples = [], []
    valid, support, count, indices = _frame_support(job, rgb, traces, samples)
    if (job / 'hole.png').exists():
        valid[cv2.resize(cv2.imread(str(job / 'hole.png'), 0), (w, h), interpolation=cv2.INTER_NEAREST) > 0] = 0
    depth, fx, fy = _project(job, camera, valid.shape, scale * info['grow'], cloud=cloud)
    frame = _ground_frame(depth, fx, fy, eye, valid, support)
    from objects3d import bowl, objects
    try:
        props, occupied = objects(rgb,valid,depth,fx,fy,eye,frame,traces,indices,job,verified_window=verified_window)
        valid[occupied>0] = 0
    except Exception as exc:
        print('foreground mesh skipped',type(exc).__name__,str(exc)[:100])
        props = []
    ledges = []
    if samples and any(word in desc for word in ('rock', 'desert', 'sand', 'snow', 'mountain', 'glacier')):
        from outcrop import detect
        from rock_surface import refine
        patches = []
        ledges, occupied = detect(rgb, valid, depth, fx, fy, frame, samples[0],
                                  samples[1]*scale*info['grow'], patches)
        try:
            refine(job, patches, valid.shape, indices, fx, fy, scale*info['grow'], eye, frame, rgb,
                   flank_scale=round(scale, 5)*info['grow'])
        except (cv2.error, OSError, KeyError, ValueError, np.linalg.LinAlgError) as exc:
            print('rock surface skipped', type(exc).__name__, str(exc)[:100])
        valid[occupied] = 0
    cells = _survey(rgb, depth, fx, fy, eye, valid, support, frame)
    reveal = None
    if samples:
        from reveal import extend
        try:
            reveal = extend(job, camera, scale*info['grow'], eye, frame, indices, cells)
        except (cv2.error, ValueError, KeyError, OSError) as exc:
            print('side-view stereo skipped', type(exc).__name__, str(exc)[:100])
    posts = _posts(rgb, valid, support, depth, fx)
    rail = None
    if samples:
        from fencerow import detect as wire_fence
        rail = wire_fence(job, rgb, valid, depth, fx, fy, frame, samples, indices, scale*info['grow'], eye)
        if rail:
            from post_views import recover
            extra = recover(job, rail, indices, scale*info['grow'])
            if extra:
                patches = {q['pixel'][0]: q['fields'] for q in extra['posts']}
                for post in rail['anchors']:
                    if post['pixel'][0] in patches:
                        post.update(patches[post['pixel'][0]])
                        post.pop('tieOrigin', None)
            rail['postVersion'] = 1
    if rail is None:
        rail = _rail(rgb, valid, support, fx, fy, eye, frame)
        if rail and not samples and frame is None:
            from rail_tracks import detect as track_rail
            try:
                rail = track_rail(job, rail, rgb, fx, fy, eye, frame) or rail
            except (cv2.error, OSError, KeyError, ValueError, np.linalg.LinAlgError) as exc:
                print('fence tracking skipped', type(exc).__name__, str(exc)[:100])
    deck = (_deck(rgb, valid, support, depth, fx) if
            any(word in desc for word in ('deck', 'plank', 'boardwalk')) else None)
    def tint(start, end):
        a = slice(int(h*start), int(h*end))
        col = rgb[a][valid[a] > 0]
        return np.median(col if len(col) else rgb[a].reshape(-1, 3), axis=0).astype(int).tolist()
    ground = tint(.77, .99)
    biome = ('snow' if any(x in desc for x in ('snow', 'ice', 'glacier')) else
             'dune' if any(x in desc for x in ('sand', 'desert', 'canyon')) or
             (not desc.strip() and ground[0] > 1.2 * ground[2]) else
             'garden' if any(x in desc for x in ('playground', 'yard', 'garden', 'planks')) else 'meadow')
    swing = None
    cycle = None
    panels = window = None
    if biome=='garden' or 'swing' in desc:
        original = cv2.imread(str(job/'ref.png')) if (job/'ref.png').exists() else None
        ref = cv2.resize(original,(w,h))[:,:,::-1].copy() if original is not None else rgb
        swing = _swing(job, ref, valid, support, depth, fx, fy, eye)
        from tricycle import detect
        cycle = detect(rgb,valid,depth,fx,fy,deck,frame,traces,indices)
        if swing and len(indices)==3 and len(set(indices))==3:
            from swing import reconstruct
            with np.load(job/'views.npz') as views:
                truss = reconstruct(ref, valid, swing, views['gray'], views['masked'], fx, fy)
            if truss:
                swing['truss'] = truss
        if len(indices)>=3:
            from yard import detect as yard_features
            with np.load(job/'views.npz') as views:
                panels,window=yard_features(ref,valid,views['gray'],views['masked'],traces,indices,fx,fy)
    clusters, vertical = [], None
    accents = _accents(rgb, valid, depth, fx, fy, clusters) if biome in ('snow', 'meadow') else []
    if not samples and not frame and ('smooth ice' in desc or 'frozen lake' in desc):
        from vertical_motion import fit as fit_ice
        try:
            fitted = fit_ice(job, rgb, valid, depth, traces, indices, fx, fy, eye, clusters)
            if fitted:
                vertical, patches, plants = fitted
                by_cell = {tuple(c[:2]): c for c in cells}
                by_cell.update((tuple(c[:2]), c) for c in patches)
                cells = list(by_cell.values())
                accents = [plant or old for plant, old in zip(plants, accents)]
        except (cv2.error, OSError, KeyError, ValueError, np.linalg.LinAlgError) as exc:
            print('vertical ground skipped', type(exc).__name__, str(exc)[:100])
    frost = {}
    if vertical and vertical.get('snow') and biome == 'snow' and not props and not ledges:
        from frost_stone import survey as frost_survey
        try:
            frost['frostStones'] = frost_survey(job, vertical, indices, valid)
        except (cv2.error, OSError, KeyError, ValueError, IndexError) as exc:
            print('ice stones skipped', type(exc).__name__, str(exc)[:100])
    _level_props(frame,posts,deck,swing,accents)
    vessel = bowl(rgb,valid,depth,fx,fy,deck,frame,traces,indices)
    courtyard = None
    if deck and panels and swing and swing.get('truss') and not rail and not frame:
        from yard_depth import detect as align_yard
        courtyard = align_yard(job, indices, valid, fx, fy, deck, swing, panels, cycle, vessel, actor, window)
    if deck and not (courtyard or rail or frame) and props and vessel:
        from board_plane import register
        try:
            plane=register(job,indices,deck,props,vessel,cycle,actor,depth,fx,fy)
            if plane:
                deck['plane']=plane
        except (cv2.error, ValueError, KeyError, OSError, np.linalg.LinAlgError) as exc:
            print('fixed deck skipped',type(exc).__name__,str(exc)[:100])
    daylight = None
    if biome == 'garden' and deck and panels and len(indices) == 3:
        from daylight import measure
        try:
            daylight = measure(job,info.get('film'),ref,panels,deck)
        except (cv2.error, KeyError, IndexError, OSError, TypeError, ValueError) as exc:
            print('yard daylight skipped',type(exc).__name__,str(exc)[:100])
    playground = None
    if deck and deck.get('plane') and swing and panels:
        from playground import register as align_playground
        try:
            with np.load(job/'views.npz') as views:
                playground=align_playground(deck['plane'],swing,panels,ref,views['gray'],views['masked'],indices)
        except (cv2.error, ValueError, KeyError, OSError, np.linalg.LinAlgError) as exc:
            print('fixed playground skipped',type(exc).__name__,str(exc)[:100])
    grove = []
    if biome=='meadow' and not rail:
        if frame and traces and len(indices)==3:
            from grove import fit
            # Preserve the original near-ground depth gate. Only distant
            # silhouettes need a second projection beyond the walking tile.
            far,_,_ = _project(job,camera,valid.shape,scale*info['grow'],reach=160,cloud=cloud)
            with np.load(job/'views.npz') as views:
                grove = fit(rgb,valid,views['gray'],views['masked'],traces,indices,fx,fy,frame,far)
        else:
            grove = _grove(rgb,valid,support,fx,fy,frame)
    prop = _round_prop(rgb,valid,support,depth,fx,fy,frame) if biome=='meadow' else None
    ridge = winter = None
    if traces and len(indices)==3 and (biome=='dune' or 'mountain' in desc):
        from ridgeline import trace
        registration = {}
        with np.load(job/'views.npz') as views:
            ridge = trace(views['gray'], views['masked'], rgb, traces, fx, fy, frame, registration)
        if ridge and vertical and not frame and biome=='snow':
            from winter import measure
            try:
                winter = measure(job,info.get('film'),registration,vertical)
            except (cv2.error, KeyError, IndexError, OSError, TypeError, ValueError) as exc:
                print('winter colours skipped',type(exc).__name__,str(exc)[:100])
    habitat = grain = None
    if (grove or panels) and len(indices) == 3:
        from habitat import measure
        try:
            habitat = measure(job, indices, valid.shape, grove, panels, window)
        except (cv2.error, KeyError, OSError, IndexError, TypeError, ValueError, ZeroDivisionError) as exc:
            print('landscape spacing skipped', type(exc).__name__, str(exc)[:100])
    if habitat:
        from surface_grain import measure
        try:
            grain = measure(job, habitat, valid.shape, deck, grove)
        except (cv2.error, KeyError, OSError, IndexError, TypeError, ValueError, ZeroDivisionError, np.linalg.LinAlgError) as exc:
            print('surface detail skipped', type(exc).__name__, str(exc)[:100])
    return dict(version=1, surfaceVersion=1, **frost, **(dict(crownVersion=1) if grove else {}), **(dict(grain=grain) if grain else {}), **(dict(habitat=habitat) if habitat else {}), **(dict(winter=winter) if winter else {}), **(dict(daylight=daylight) if daylight else {}), **(dict(playground=playground) if playground else {}), **(dict(vertical=vertical) if vertical else {}), ridge=ridge, outcrops=ledges, panels=panels, window=window, objects=props, bowl=vessel, tricycle=cycle, floorFrame=frame, grove=grove, roundProp=prop, accents=accents, surface=words.get('ground', ''), seed=zlib.crc32(cv2.resize(rgb, (32, 18)).tobytes()), scale=round(scale, 5),
                sky=tint(.02, .18), ground=ground, biome=biome, survey=cells, reveal=reveal,
                fence=bool(rail or panels) or 'fence' in desc or len(posts) >= 3 or biome == 'garden', posts=posts, rail=rail, deck=deck, swing=swing, courtyard=courtyard,
                frames=indices, tracks=count, painted=bool(paint.get('painted')),
                views=len(paint.get('views', [])), place=words.get('place', ''))
