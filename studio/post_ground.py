"""A wire post can taper, bend, or end above a similarly coloured shadow.

Resample the original footage along the projected timber axis. Require an
independent vertical edge in all three frames before changing the sand.
Coordinates and radii use the same similarity as the rest of the terrain.
"""
import cv2
import numpy as np


def _strip(gray, masked, projector, post, d, fx, contrast=26):
    u, top, bottom = post['pixel']
    radius = post['radius']*fx/d
    lean = post['lean']*fx/d
    pad = round(1.9*radius)+4
    reach = int(np.clip((bottom-top)*.12, 11, 21))
    x = np.arange(-pad, pad+1)
    y = np.arange(top, bottom+reach+9)
    centre = u+lean*((bottom-y)/(bottom-top)-.5)
    dx,v = np.meshgrid(x,y)
    source = np.stack([dx+centre[:,None],v,np.ones_like(v),np.full_like(v,1/d,dtype=float)],axis=2)
    q = source@projector.T
    if q[:,:,2].min()<=0:
        return
    uv = (q[:,:,:2]/q[:,:,2:]).astype('float32')
    blocked = cv2.remap(masked,uv,None,cv2.INTER_NEAREST,borderValue=1)!=0
    g = cv2.remap(gray,uv,None,cv2.INTER_LINEAR).astype('float32')
    # Follow a sustained dark shaft into a brighter patch, allowing
    # horizontal drift near a bent or partially buried lower end.
    win = max(1,round(.32*radius))
    blur = cv2.blur(g,(win*2+1,1))[:,win:-win]
    offset = x[win:-win]
    best = None
    for row in range(max(top+10,bottom-reach),bottom+reach+1):
        k = row-top
        stem,tip,sand = blur[k-10:k-1],blur[k-3:k],blur[k+1:k+6]
        score = sand.mean(0)-.45*stem.mean(0)-.55*tip.mean(0)
        score -= 1.5*abs(offset)+.8*abs(row-bottom)+.16*stem.std(0)
        score -= np.maximum(0,95-sand.mean(0))*.45
        i = int(np.argmax(score))
        if score[i]<contrast or blocked[k-10:k+6,i:i+2*win+1].any():
            continue
        if best is None or score[i]>best[0]:
            best = float(score[i]),row
    if best is None:
        return
    return best[1],g,blocked,x,centre,radius


def _shape(strip, height):
    """Find a connected run at each row. Wires and bright sky fail the
    two-sided contrast check and are interpolated between valid bands."""
    _,g,blocked,x,centre,radius = strip
    pad = x[-1]
    left,right = x < -radius*1.15,x > radius*1.15
    bg = np.minimum(np.percentile(g[:,left],80,axis=1),np.percentile(g[:,right],80,axis=1))
    fg = np.percentile(g[:,abs(x)<radius+1],20,axis=1)
    dark = (g<(bg*.48+fg*.52)[:,None])&~blocked
    dark = cv2.morphologyEx(dark.astype('uint8'),cv2.MORPH_CLOSE,np.ones((1,3),'uint8'))>0
    j = np.where(dark,abs(x),1000).argmin(1)
    lo = np.max(np.where((np.arange(len(x))<j[:,None])&~dark,x,-pad-1),axis=1)+1
    hi = np.min(np.where((np.arange(len(x))>j[:,None])&~dark,x,pad+1),axis=1)-1
    width = hi-lo+1
    ok = (~blocked.any(1))&(bg-fg>24)&(lo>-pad)&(hi<pad)&(width>.45*radius)
    ok &= (width<3.1*radius)&(abs((hi+lo)*.5)<radius+2)
    axis = (hi+lo)*.5+centre
    result = []
    for band in np.array_split(np.arange(height),10):
        ids = band[ok[band]]
        value = [np.median(axis[ids]),np.median(width[ids])*.5] if len(ids)>=max(3,.3*len(band)) else [np.nan]*2
        result.append(value)
    return np.array(result)


def fit(post, d, gray, masked, projectors, K, frame, eye):
    if len(post['checks'])!=2 or len(projectors)!=2 or len(gray)!=3:
        return
    fx,fy,cx,cy = K[0,0],K[1,1],K[0,2],K[1,2]
    u,top,bottom = post['pixel']
    # Reject nearly stationary cameras and duplicate baselines. Rotation
    # by itself can align appearances without resolving distance.
    shifts = []
    for P in projectors:
        a = P@np.array([u,bottom,1,0.])
        b = a+P[:,3]/d
        if min(a[2],b[2])<.08:
            return
        shifts.append(b[0]/b[2]-a[0]/a[2])
    if min(abs(shifts[0]),abs(shifts[1]),abs(shifts[1]-shifts[0]))<5:
        return
    return registered_contact(post, d, gray, masked, projectors, K, frame, eye)


def registered_contact(post, d, gray, masked, projectors, K, frame, eye, *, contrast=26):
    """Fit the visible silhouette at a supplied depth, after registration."""
    fx,fy,cx,cy = K[0,0],K[1,1],K[0,2],K[1,2]
    _,top,_ = post['pixel']
    strips = [_strip(g,m,p,post,d,fx,contrast) for g,m,p in zip(gray,masked,[np.eye(3,4),*projectors])]
    if any(s is None for s in strips):
        return
    rows = [s[0] for s in strips]
    if np.ptp(rows)>max(2,round(.005*cy*2)):
        return
    foot = int(np.median(rows))
    if foot-top<35:
        return
    measured = np.stack([_shape(strip,foot-top) for strip in strips],axis=1)
    # Require two cameras to agree. Either side view can see a section
    # lost against the sky in the reference. Filled bands carry zero votes.
    centres,radii,counts = np.zeros((3,len(measured)))
    for i,values in enumerate(measured):
        delta = abs(values[:,None,:]-values[None,:,:])
        agree = delta[:,:,0]<max(2.4,.42*strips[0][-1])
        agree &= delta[:,:,1]<np.maximum(1.6,.42*np.minimum.outer(values[:,1],values[:,1]))
        keep = agree[agree.sum(1).argmax()]
        if keep.sum()>=2:
            centres[i],radii[i] = np.median(values[keep],axis=0)
            counts[i] = keep.sum()
    ids = np.flatnonzero(counts)
    if len(ids)<5 or ids[0]>3 or ids[-1]<7:
        return
    def curve(values):
        seq = np.interp(np.arange(len(values)),ids,values[ids])
        return np.convolve(np.pad(seq,1,mode='edge'),[.18,.64,.18],'valid')
    centres,radii = curve(centres),curve(radii)
    basis = np.array(frame['basis']) if frame else np.eye(3)
    eye = frame['eye'] if frame else eye
    def xyz(x,v):
        right,down,forward = basis@np.array([(x-cx)*d/fx,(v-cy)*d/fy,d])
        return right,eye-down,2-forward
    x,y,z = xyz(centres[-1],foot)
    tx,ty,tz = xyz(centres[0],top)
    if not (.68<ty-y<2.1 and abs(y)<.95 and 1<abs(x)<7.2 and -11.2<z<-.9):
        return
    shape = []
    for i,(axis,radius,count) in enumerate(zip(centres,radii,counts)):
        a,_,c = xyz(axis,top+(i+.5)*(foot-top)/len(centres))
        shape.append([round(float(a),4),round(float(c),4),round(float(np.clip(radius*d/fx,.015,.2)),4),int(count)])
    return dict(x=round(float(x),4),z=round(float(z),4),height=round(float(ty-y),4),
                lean=round(float(tx-x),4),contact=dict(y=round(float(y),4),rows=rows,
                u=round(float(centres[-1]),2),shape=shape[::-1]))
