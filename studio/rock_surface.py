"""Recover the curved, visible face of a small ledge in the walking frame.

The silhouette step supplies a bounded depth interval, not a flat surface
constraint. Compare real image patches independently in the other views.
No pixels on an invented reverse face are used as observations.
"""
import json

import cv2
import numpy as np


def _depths(gray, masks, poses, K, scale, box, distance):
    h,w = gray[0].shape
    x,y,dx,dy = box
    pad = max(3,round(w/240))
    if (min(x,y,w-x-dx,h-y-dy)<pad or dx*dy>48000 or
            len(poses)!=2 or len(gray)!=3 or gray.shape!=masks.shape):
        return
    centres = np.array([pose['centre'] for pose in poses])*scale
    baseline = centres[:,0]*K[0,0]/distance
    if (np.min(abs(baseline))<16 or abs(np.diff(baseline)[0])<10 or
            np.any(np.linalg.norm(centres[:,1:],axis=1)>.6*abs(centres[:,0]))):
        return
    v,u = np.mgrid[y-pad:y+dy+pad,x-pad:x+dx+pad]
    rays = np.stack([u,v,np.ones_like(u)],axis=2)@np.linalg.inv(K).T
    ref = gray[0,v,u].astype('float32')
    excluded = masks[0,v,u]!=0
    # Uniform in inverse depth keeps the image-space shifts nearly uniform.
    n = int(np.clip(np.ceil(max(abs(baseline))*.45),41,81))
    inverse = np.linspace(.91,1.08,n)/distance
    results = []
    for image,mask,pose,centre in zip(gray[1:],masks[1:],poses,centres):
        cam = K@np.asarray(pose['rotation'])
        base = (rays@cam.T).astype('float32')
        offset = (-cam@centre).astype('float32')
        costs = []
        for disparity in inverse:
            projected = base+offset*np.float32(disparity)
            uv = projected[:,:,:2]/np.maximum(projected[:,:,2:],.01)
            test = cv2.remap(image,uv,None,cv2.INTER_LINEAR)
            blocked = cv2.remap(mask,uv,None,cv2.INTER_NEAREST,borderValue=1)!=0
            diff = np.minimum(abs(ref-test),26)
            diff[blocked|excluded] = 20*(2*pad+1)**2
            score = cv2.blur(diff,(2*pad+1,)*2)
            costs.append(score[pad:-pad,pad:-pad].copy())
        costs = np.array(costs)
        idx = costs.argmin(0)
        low = costs.min(0)
        # Flat patches, repeated patterns and interval endpoints are ambiguous.
        gap = np.abs(np.arange(n)[:,None,None]-idx)
        second = np.where(gap>n*.12,costs,1000).min(0)
        good = (idx>1)&(idx<n-2)&(low<10)&(second-low>.48)
        results.append(np.where(good,1/inverse[idx],np.nan))
    a,b = results
    return np.where(abs(a-b)<.021*distance,(a+b)*.5,np.nan)


def _smooth(values, weight, strength):
    """Regularise the second difference, keeping a genuine slanted face."""
    diff = np.diff(np.eye(len(values)),2,axis=0)
    return np.linalg.solve(np.diag(weight)+strength*diff.T@diff,weight*values)


def _cap(rgb, gray, dense, item, bands, distance, eye, K, basis, profile):
    """Recover a sunlit rim missed by the dark front segmentation.

    Search only back from the visible face. Bright sand, sky and grass
    cannot extend the mesh without matches in both additional views.
    """
    x,y,w,h = item['box']
    n = len(bands)
    v,u = np.mgrid[y:y+h,x:x+w]
    image = rgb[y:y+h,x:x+w].astype('float32')
    light = gray[y:y+h,x:x+w]
    foreground = light[np.isfinite(dense)]
    if len(foreground)<48:
        return
    threshold = np.clip(np.percentile(foreground,22)+38,125,182)
    # The top receives skylight. Warm yellow tufts can be closer or
    # farther and frequently obscure the join between sand and stone.
    lit = (light>threshold)&(image[:,:,2]>image[:,:,1]-14)
    rows,offsets,weight = np.zeros((3,n))
    tones = np.zeros((n,3))
    for i,(_,a,b,top,_) in enumerate(bands):
        inside = (u>=a)&(u<=b)&(v<top+1)&(v>=top-.5*h)
        farther = dense-distance[i]
        keep = inside & lit & (farther>.025) & (farther<min(.56,distance[i]*.057))
        if keep.sum()<5 or np.ptp(u[keep])<2 or np.ptp(v[keep])<1:
            continue
        row = np.percentile(v[keep],15)
        outer = keep & (v<=row+2)
        rows[i] = row
        offsets[i] = np.median(farther[outer])
        tones[i] = np.median(image[keep],axis=0)
        weight[i] = keep.sum()
    ok = np.flatnonzero(weight)
    if len(ok)<max(4,.4*n) or np.ptp(ok)<.55*n:
        return
    confidence = np.minimum(1,weight/15)
    rows = _smooth(rows,confidence,3)
    offsets = _smooth(offsets,confidence,5)
    width = profile[-1][0]-profile[0][0]
    depth = np.clip(.24*width+.55*max(p[2] for p in profile),.24,1.25)
    px,_,_,top,_ = np.array(bands).T
    dz = np.clip(offsets,.12*depth,.53*depth)
    d = distance+dz
    fx,fy,cx,cy = K[0,0],K[1,1],K[0,2],K[1,2]
    row = np.maximum(top-.52*h,np.minimum(rows,top))
    X,Y,Z = basis@np.stack([(px-cx)*d/fx,(row-cy)*d/fy,d])
    if np.min(np.diff(X))<.02:
        return
    colours = np.array([np.interp(px,px[ok],channel[ok]) for channel in tones.T]).T
    return [[round(float(a),4),round(float(eye-b),4),round(float(2-c),4),
             *col.round().astype(int).tolist(),int(count)]
            for a,b,c,col,count in zip(X,Y,Z,colours,weight)]


def fit(item, bands, island, gray, masks, poses, K, scale, eye, frame, rgb=None):
    x,y,w,h = item['box']
    centre = item['distance']
    depths = _depths(gray,masks,poses,K,scale,item['box'],centre)
    if depths is None:
        return
    dense = depths.copy()
    depths[~island[y:y+h,x:x+w]] = np.nan
    px,left,right,top,bottom = np.array(bands).T
    n = len(bands)
    d,weights = np.zeros(n),np.zeros(n)
    for i,(a,b) in enumerate(zip(left,right)):
        band = depths[:,int(a)-x:int(b)+1-x]
        v,u = np.where(np.isfinite(band))
        if len(v)<8 or np.ptp(v)<3 or np.ptp(u)<2:
            continue
        samples = band[v,u]
        mid = np.median(samples)
        keep = abs(samples-mid)<.015*centre
        if keep.sum()<8 or keep.mean()<.54:
            continue
        d[i] = np.median(samples[keep])
        weights[i] = keep.sum()
    # Reject a nearer tuft or another occluder interrupting a continuous
    # face. A large gap along X cannot be filled from a single end.
    active = np.flatnonzero(weights)
    if len(active)<5:
        return
    for i in active[1:-1]:
        adjacent = active[(abs(active-i)<=3)&(active!=i)]
        if len(adjacent)>=3 and abs(d[i]-np.median(d[adjacent]))>.031*centre:
            weights[i]=0
    active = np.flatnonzero(weights)
    if (len(active)<max(5,.54*n) or np.ptp(px[active])<.68*w or
            np.diff(active).max()>max(4,.3*n)):
        return
    confidence = np.minimum(1,weights/30)
    distance = _smooth(d,confidence,1.65)
    if np.max(abs(distance/centre-1))>.088:
        return
    fx,fy,cx,cy = K[0,0],K[1,1],K[0,2],K[1,2]
    basis = np.array(frame['basis']) if frame else np.eye(3)
    eye = frame['eye'] if frame else eye
    def world(row):
        right,down,forward = basis@np.stack([(px-cx)*distance/fx,(row-cy)*distance/fy,distance])
        return right,eye-down,2-forward
    side,foot,z = world(bottom+.5)
    _,crest,_ = world(top-.5)
    span = bottom-top+1
    # A short visible fragment often ends on grass in front of the
    # rock. Only the taller exposed faces constrain its ground contact.
    support = (span>=.43*np.max(span)) & (weights>0)
    if support.sum()<4 or np.ptp(px[support])<.53*w:
        return
    base = _smooth(foot,confidence*support,4.)
    height = crest-base
    step = np.diff(side)
    if (np.min(step)<.025 or np.max(abs(np.diff(z))/step)>3.25 or
            np.max(abs(base))>.65 or np.max(abs(np.diff(base))/step)>.44 or
            np.min(height)<.035 or not .18<np.max(height)<1.1 or
            np.max(abs(side))>7.5 or min(z)<-10.1 or max(z)>-1.3):
        return
    profile = [[round(float(a),4),round(float(b),4),round(float(c),4),*p[3:]]
               for a,b,c,p in zip(side,z,height,item['profile'])]
    camera = dict(width=int(cx*2),height=int(cy*2),fx=round(float(fx),5),
                  fy=round(float(fy),5),eye=round(float(eye),5))
    if frame:
        camera['basis']=frame['basis']
    relief = dict(base=base.round(4).tolist(),hits=weights.astype(int).tolist(),
                  feet=support.astype(int).tolist(),camera=camera)
    if rgb is not None:
        cap = _cap(rgb,gray[0],dense,item,bands,distance,eye,K,basis,profile)
        if cap:
            relief['cap']=cap
    return dict(profile=profile,relief=relief)


def refine(job, patches, shape, indices, fx, fy, scale, eye, frame, rgb=None, *, flank_scale=None):
    if not patches or len(set(indices))!=3:
        return
    report = json.loads((job/'multiview.json').read_text())
    if not report.get('applied') or report.get('indices')!=indices:
        return
    with np.load(job/'views.npz') as views:
        if views['indices'].tolist()!=indices:
            return
        gray,masks = views['gray'],views['masked']
    h,w = shape
    if gray.shape!=(3,h,w):
        return
    K = np.array([[fx,0,w/2],[0,fy,h/2],[0,0,1.]])
    for item,bands,island in patches:
        result = fit(item,bands,island,gray,masks,report['poses'],K,scale,eye,frame,rgb)
        if result:
            result['relief']['frames'] = list(map(int, indices))
            item.update(result)
            relief = item['relief']
            if relief.get('cap'):
                from rock_flank import measure
                relief['flankVersion'] = 1
                # Use the serialized walk scale for reproducible legacy fits.
                ends = measure(item, gray, masks, report['poses'], flank_scale or scale)
                if ends:
                    relief['flanks'] = ends
                    from rock_flank import raised_bed
                    relief['bedVersion'] = 1
                    bed = raised_bed(job, item, gray, masks, report['poses'], flank_scale or scale)
                    if bed:
                        relief['bed'] = bed
