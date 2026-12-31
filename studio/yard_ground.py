"""Sparse ground measurements in the recovered courtyard camera frame.

All positions use the same relative unit as the swing. The walkable scene
chooses its uniform scale later, so keep centroids rather than tile indices.
"""
import cv2
import numpy as np


def _lawn(rgb, excluded, deck, panels, swing, cycle, window):
    """Reject tracks that straddle foreground objects or the board edge."""
    h, w = excluded.shape
    # The finest LK patch is 21 pixels across. Flow just above the deck
    # otherwise follows its much nearer, more strongly textured planks.
    pad = max(12, round(.012*w))
    top = panels['rows'][-1]+pad
    end = deck['edge']-pad
    if end-top < .06*h:
        return
    mask = cv2.inRange(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV), (13,12,16), (84,255,255))
    mask[excluded!=0] = 0
    mask = cv2.erode(mask, np.ones((7,7), 'uint8'))
    mask[:top] = mask[end:] = 0
    if cycle:
        a,b,dx,dy = cycle['wheel']
        corners = [[a-dx/2,b-dy/2],[a+dx/2,b+dy/2]]
        for key in ('seat','bar','tube'):
            u,v,s,t = cycle[key]
            corners.extend([[u,v],[u+s,v+t]])
        lo,hi = np.min(corners,axis=0), np.max(corners,axis=0)
        # Include the inferred second wheel and the dark, occluded gaps.
        cv2.rectangle(mask,tuple(np.floor(lo-2*pad).astype(int)),
                      (int(hi[0]+2*pad),int(hi[1]+2*pad)),0,-1)
    if window:
        u = window['columns'][-1]
        cv2.rectangle(mask, (0 if window['side']<0 else w-1,0),
                      (int(u-window['side']*pad),window['rows'][-1]+pad),0,-1)
    for leg in swing['supports']:
        u,v,a,b = map(round,leg['pixel'])
        cv2.line(mask,(u,v),(a,b),0,2*pad+4)
    step = max(3,round(w/280))
    v,u = np.mgrid[top:end:step,pad:w-pad:step]
    ok = mask[v,u]!=0
    if ok.sum()>=48:
        return np.column_stack((u[ok],v[ok])).astype('float32')


def _groups(x, d):
    key = np.rint(x*12).astype(int)+256*np.rint(d*12).astype(int)
    order = np.argsort(key)
    return np.split(order,np.flatnonzero(np.diff(key[order]))+1)


def _ray(p, x, d, ids):
    # Pick a real tracked pixel nearest the patch centre. The median
    # bearing alone can land on a masked foreground object.
    dx=x[ids]-np.median(x[ids])
    dz=d[ids]-np.median(d[ids])
    k=ids[np.argmin(dx*dx+dz*dz)]
    return [round(float(p[k,0])),round(float(p[k,1])),round(d[k]*10000)]


def measure(rgb, excluded, track, scale, slope, down, fx, eye, court, deck, panels,
            swing, cycle, window, boards):
    """Both baselines must agree before a small measured patch is emitted."""
    h,w = excluded.shape
    points = _lawn(rgb,excluded,deck,panels,swing,cycle,window)
    if points is None:
        return
    sample = track(points)
    if not sample:
        return
    p,delta,vertical = sample
    u,v = p.T
    pairs = scale[:,None]*slope(v)/delta
    d = pairs.mean(0)
    x = (u-w*.5)*d/(fx*slope(v))
    rises = eye-pairs*down(v)
    y = rises.mean(0)
    near,far = court['deck'],court['fence']
    # A gently sloping yard can rise towards the back fence. Do not turn
    # the tops of bushes, handles or isolated dark patches into steps.
    trend = far['rise']*np.clip((d-1)/(far['depth']-1),0,1)
    keep = ((d>near['depth']+.055) & (d<far['depth']-.065) &
            (np.ptp(pairs,axis=0)<.075*d) & (np.max(abs(vertical),axis=0)<.32) &
            (np.ptp(rises,axis=0)<.014) & (abs(y-trend)<.036))
    if keep.sum()<48:
        return
    indices = np.flatnonzero(keep)
    cells,errors,rays = [],[],[]
    for group in _groups(x[keep],d[keep]):
        if len(group)<3:
            continue
        ids = indices[group]
        if np.ptp(p[ids],axis=0).max()<max(6,.006*w):
            continue
        mid = np.median(y[ids])
        pair = np.median(rises[:,ids],axis=1)
        if np.ptp(pair)>.009 or np.median(abs(y[ids]-mid))>.008:
            continue
        u,v = np.rint(p[ids]).astype(int).T
        colour = np.median(rgb[v,u],axis=0).astype(int).tolist()
        cells.append([round(np.median(x[ids])*10000),round(np.median(d[ids])*10000),
                      round(mid*10000),*colour,len(ids)])
        errors.append(np.ptp(pair))
        rays.append(_ray(p,x,d,ids))
    if (len(cells)<15 or np.ptp([a[0] for a in cells])<4200
            or np.ptp([a[1] for a in cells])<7500):
        return
    # Only mark deck contacts where the plane fit has actual inliers.
    # The extensions below the camera are still generated.
    u,v = boards.T
    d = (eye-near['rise'])/down(v)
    x = (u-w*.5)*d/(fx*slope(v))
    covered = []
    for ids in _groups(x,d):
        if len(ids)<3:
            continue
        covered.append([round(np.median(x[ids])*10000),round(np.median(d[ids])*10000),len(ids)])
        rays.append(_ray(boards,x,d,ids))
    return dict(lawn=cells,boards=covered,rays=rays,tracks=sum(a[-1] for a in cells),
                pairError=round(float(max(errors)),6))
