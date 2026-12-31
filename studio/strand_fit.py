"""Follow individual wires in registered frames, with one knot per support.

For each physical row, adjacent spans must agree on their shared knot.
The discrete search varies the two knot heights and downward bend together.
A weak or masked section can connect the endpoints, but supplies no evidence.
"""
import cv2
import numpy as np


def _section(post, height):
    """Shaft centre and inset at a knot, matching the tapered walking mesh."""
    k = height/post['height']
    if 'contact' not in post:
        return np.array([post['x']+post['lean']*k, post['z']]), post['radius']*(.67+.36*k)
    shape = np.array(post['contact']['shape'])
    t = np.clip(k*len(shape)-.5, 0, len(shape)-1)
    i = int(t)
    x, z, r, _ = shape[i]+(shape[min(i+1,len(shape)-1)]-shape[i])*(t-i)
    return np.array([x,z]), .85*r


def _base(post, K, basis, eye):
    if 'contact' in post:
        return post['contact']['y']
    # This is a prior only. A lost foot must never become a terrain constraint.
    v = (post['pixel'][2]-K[1,2])/K[1,1]
    a, b, c = basis @ np.array([0., 1., -v])
    if abs(b)<.4:
        return None
    return eye + (a*post['x']+c*(2-post['z']))/b


def _field(xz, heights, step, views, K, basis, eye):
    # Rectify a vertical strip in world coordinates. A pixel shift has a
    # different physical size at the near and far ends of a receding fence.
    offsets = np.arange(-36, 37)[:, None]*step
    xyz = np.empty((len(offsets),len(heights),3))
    xyz[:,:,0],xyz[:,:,2] = xz[:,0],2-xz[:,1]
    xyz[:,:,1] = eye-heights-offsets
    rays = xyz @ basis @ K.T
    rays = np.dstack([rays,np.ones(rays.shape[:2])])
    scores, shifts = [], []
    for gray, masked, P in views:
        image = rays @ P.T
        if image[:,:,2].min() <= .1:
            return
        uv = (image[:,:,:2]/image[:,:,2:]).astype('float32')
        # Exclude cameras related by rotation alone.
        mid = image[36,len(heights)//2]
        far = mid-P[:,3]
        if far[2] <= .1:
            return
        shifts.append(mid[0]/mid[2]-far[0]/far[2])
        blocked = cv2.remap(masked,uv,None,cv2.INTER_NEAREST,borderValue=1)
        gray = cv2.remap(gray,uv,None,cv2.INTER_LINEAR).astype('float32')
        # Both flanks must be brighter. Ignore occluding subjects, image
        # borders and the vertical edge of a post even if it is very dark.
        flank = 8
        intensity = gray[flank:-flank]
        score = np.minimum(gray[:-2*flank],gray[2*flank:])-intensity
        valid = cv2.dilate(blocked,np.ones((2*flank+1,1),'uint8'))[flank:-flank]==0
        smooth = cv2.GaussianBlur(score.clip(0,48)*valid,(1,5),1.)
        scores.append(smooth*valid)
    # Joint support must come from the same place along the wire in two
    # genuinely separated views. One view may be completely occluded.
    paired = np.zeros_like(scores[0])
    for i in range(len(scores)):
        for j in range(i):
            if abs(shifts[i]-shifts[j])>=5:
                paired = np.maximum(paired,np.minimum(scores[i],scores[j]))
    return paired, np.array(scores)


def _span(left, right, level, gap, views, K, basis, eye, table):
    p, q = left['post'], right['post']
    ha, hb = left['height']*level, right['height']*level
    a, r = _section(p,ha)
    b, s = _section(q,hb)
    length = np.linalg.norm(a-b)
    if length < r+s+.16 or length>2.25 or abs(p['pixel'][0]-q['pixel'][0])<14:
        return
    direction = (b-a)/length
    t, idx, curvature = table
    xz = (a+r*direction)*(1-t[:,None])+(b-s*direction)*t[:,None]
    heights = (left['base']+ha)*(1-t)+(right['base']+hb)*t
    field = _field(xz,heights,gap/40,views,K,basis,eye)
    if field is None:
        return
    paired, scores = field
    if np.count_nonzero(paired.max(0)>7) < len(t)*.45:
        return
    # Index the rectified strip for all possible parabolas at once.
    strength = paired[idx,np.arange(len(t))]
    coverage = (strength>7).mean(-1)
    cost = strength.mean(-1)*np.sqrt(coverage)
    # Sparse flecks of grass can make a strong short edge but do not follow
    # the cable. Prefer the prior where no sustained line has been observed.
    cost = np.where((coverage>=.45)&(cost>=5.5), cost-4., 0.)
    cost -= .026*curvature**2
    cost[...,curvature*gap/40 > length*.055] = -np.inf
    if cost.max()<=0:
        return
    return cost, scores, paired


def _trace(row, level, gap, views, K, basis, eye, table, choices):
    # Max-sum over a chain, with a free fallback for every missing span.
    # The shared knot is one state, even when two wires meet at a sharp crest.
    prior = .017*choices**2
    limits = [((p['height']*level+choices*gap/40)/p['post']['height']) for p in row]
    value = np.where((limits[0]>.055)&(limits[0]<.968),-prior,-np.inf)
    records = []
    for i,(left,right) in enumerate(zip(row,row[1:])):
        result = _span(left,right,level,gap,views,K,basis,eye,table)
        reward = np.maximum(result[0].max(-1),0.) if result else 0.
        pairs = value[:,None]+reward-prior[None,:]
        records.append((result,pairs.argmax(0)))
        value = np.where((limits[i+1]>.055)&(limits[i+1]<.968),pairs.max(0),-np.inf)
    if not np.isfinite(value).any():
        return
    end = int(np.argmax(value))
    t, idx, curvature = table
    for i in reversed(range(len(records))):
        result, back = records[i]
        start = back[end]
        record = None
        if result is not None:
            cost, scores, paired = result
            k = cost[start,end].argmax()
            if cost[start,end,k]>0:
                sample = scores[:,idx[start,end,k],np.arange(len(t))]
                strength = (sample>7).mean(1)
                mask = sum(1<<v for v,h in enumerate(strength) if h>=.35)
                if mask.bit_count()>=2:
                    # Nine small intervals for the optional comparison
                    # overlay. Never paint a whole curve for a sparse match.
                    accepted = paired[idx[start,end,k],np.arange(len(t))]>7
                    bands = accepted.reshape(9,4).sum(1)
                    marked = sum(1<<v for v,hits in enumerate(bands) if hits>=3)
                    record = [round(float(curvature[k]*gap/40),4),mask,
                              int(round(100*accepted.mean())),marked]
        row[i]['ties'].append(round(float(limits[i][start]),5))
        row[i]['observed'].append(record)
        if i==len(records)-1:
            row[-1]['ties'].append(round(float(limits[i+1][end]),5))
        end = start


def fit(anchors, rail, gray, masked, projectors, K, frame, eye):
    """Attach relative knot heights and per-wire evidence, ordered gate outward."""
    if len(projectors)!=2 or len(gray)!=3 or not any('contact' in p for p in anchors):
        return
    basis = np.asarray(frame['basis']) if frame else np.eye(3)
    eye = frame['eye'] if frame else eye
    views = list(zip(gray,masked,[np.eye(3,4),*projectors]))
    levels = np.asarray(rail['levels'])
    gap = np.min(np.diff(levels))
    choices = np.arange(-14,15,2)
    curvature = np.arange(0,10,1.5)
    t = np.linspace(.09,.91,36)
    dy = choices[:,None,None,None]*(1-t)+choices[None,:,None,None]*t
    dy = dy-curvature[:,None]*(4*t*(1-t))
    table = t, np.rint(28+dy).astype('int16'), curvature
    spans = []
    for sign in (-1,1):
        posts = sorted((p for p in anchors if sign*p['x']>0), key=lambda p:abs(p['x']))
        row = [dict(post=p,base=_base(p,K,basis,eye),
                    height=min(rail['referenceHeight'],.946*p['height']/levels[-1]),
                    ties=[],observed=[]) for p in posts]
        if len(row)<2 or any(p['base'] is None for p in row):
            continue
        spacing = gap*min(p['height'] for p in row)
        for level in levels:
            _trace(row,level,spacing,views,K,basis,eye,table,choices)
        if any(len(p['ties'])!=len(levels) for p in row):
            continue
        for a,b in zip(row,row[1:]):
            if not any(a['observed']):
                continue
            for p in (a,b):
                p['post']['ties'] = p['ties']
                # Preserve the image heights even if the generated ground
                # at an occluded foot moves. Do not alter the ground itself.
                if 'contact' not in p['post']:
                    p['post']['tieOrigin'] = round(float(p['base']),5)
            spans.append(dict(ends=[a['post']['pixel'][0],b['post']['pixel'][0]],
                              lines=a['observed']))
    if spans:
        rail['cables']=spans
