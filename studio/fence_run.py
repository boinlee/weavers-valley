"""Support for the visible boards on an already registered fence plane.

Observe short strips independently. Never fill holes in the observations
behind the foreground actor. A way through the wall is a game decision.
"""
import cv2
import numpy as np


def measure(gray, masks, rgb, camera, fence, panels, shifts):
    h, w = camera['height'], camera['width']
    depth = fence['depth']
    checks = panels.get('checks', [])
    if (rgb is None or rgb.shape != (h,w,3) or gray.shape != (3,h,w)
            or masks.shape != gray.shape or len(checks) != 3 or len(shifts) != 2
            or not 1.58 < depth < 3.25 or camera['fy'] <= 0 or camera['fx'] <= 0
            or not np.all(np.isfinite(shifts)) or min(abs(s) for s in shifts) < .74*depth
            or abs(shifts[0]-shifts[1]) < .12*max(abs(s) for s in shifts)
            or any(np.array_equal(gray[i],gray[j]) for i,j in ((0,1),(0,2),(1,2)))):
        return
    rows = np.asarray(panels['rows'],int)
    top, upper, lower, foot = rows
    span = foot-top
    seams = [s['u'] for s in fence['seams'] if s['shared'] >= 18]
    if (span < 54 or np.min(np.diff(rows)) < .12*span or upper < .12*span or foot >= h
            or np.max(abs(np.asarray([a['rows'] for a in checks])-rows)) > .04*span
            or len(seams) < 6 or np.ptp(seams) < .32*w):
        return
    pitch = camera['pitch']
    def slope(y):
        return np.cos(pitch)-np.sin(pitch)*(y-h/2)/camera['fy']

    # Recheck the flow at known static seams, especially for a cached
    # survey whose old camera or neighbouring images may have changed.
    from yard_depth import _sample
    pts = [(x,y) for x in seams for y in np.linspace(top+4,foot-4,20)]
    match = _sample(gray,masks,pts,np.sign(shifts))
    if not match:
        return
    p, flow, _ = match
    estimate = np.median(flow*depth/slope(p[:,1]), axis=1)
    if len(p)<40 or np.ptp(p[:,0])<.28*w or np.max(abs(estimate/np.abs(shifts)-1))>.15:
        return

    return _strips(gray,masks,rgb,panels,shifts,depth,slope)


def fixed_run(gray,masks,rgb,panels):
    """Only called after fitting the static camera, deck and swing.
    A mask explains missing evidence. It cannot supply a board colour.
    """
    if (len(gray)!=3 or gray.shape!=masks.shape or gray.shape[1:]!=rgb.shape[:2] or
            any(np.array_equal(gray[i],gray[j]) for i,j in ((0,1),(0,2),(1,2)))):
        return
    result = _strips(gray,masks,rgb,panels,(0,0),1,lambda v:1)
    if result:
        step = result['step']
        _,upper,lower,_ = panels['rows']
        # Mark strips hidden throughout the clip by the foreground subject.
        covered = (masks[:,upper:lower+1]!=0).all(axis=0)
        result['covered'] = [u for u in range(step,gray.shape[2]-step,step)
                             if covered[:,u-step//2:u+(step+1)//2].mean()>.82]
    return result


def _strips(gray,masks,rgb,panels,shifts,depth,slope):
    top,upper,lower,foot = panels['rows']
    span = foot-top
    _,h,w = gray.shape
    if not 0<=top<upper<lower<foot<h or span<54:
        return
    # Reproject the other two views onto the reference plane. Work on
    # just the fence band. Sample a dark rail and both shoulders of it.
    step = max(5, round(span*.075))
    margin = step+int(np.ceil(max(abs(s) for s in shifts)/depth*1.2))
    cols = np.arange(margin,w-margin,step)
    delta = np.arange(-(step//2), (step+1)//2)
    cols_map = (cols[:,None]+delta).reshape(-1)
    y,x = np.mgrid[top:foot+1, :len(cols_map)]
    v = y.astype('float32')
    u = cols_map[x].astype('float32')
    maps = [(u-(a/depth)*slope(v)).astype("float32") for a in [0,*shifts]]
    def strips(data,nearest=False):
        a = np.stack([cv2.remap(image,grid,v,cv2.INTER_NEAREST if nearest else cv2.INTER_LINEAR)
                      for image,grid in zip(data,maps)])
        return a.reshape(3,span+1,len(cols),step)
    tones = np.median(strips(gray), axis=-1)
    blocked = (strips(masks,True)!=0).any(axis=(0,3))
    ref = rgb[top:foot+1,cols_map].reshape(span+1,len(cols),step,3)
    swatch = np.asarray(panels['swatch'])
    code = np.zeros(len(cols),np.uint8)
    paint = np.zeros((len(cols),3))
    radius = max(2,round(span*.031))
    for bit, row in ((2,lower),(1,upper)):
        j = row-top
        section = slice(j-3*radius,j+3*radius+1)
        if section.start<0 or section.stop>span+1:
            return
        patch = tones[:,section]
        base = .5*(patch[:,:radius].mean(1)+patch[:,-radius:].mean(1))
        dip = base - patch[:,2*radius:4*radius+1].mean(1)
        color = np.median(ref[section],axis=(0,2))
        keep = (~blocked[section].any(0) & (dip.min(0)>.65) & (dip.max(0)<20)
                & (np.ptp(patch,axis=0).mean(0)<4.5) & (abs(color-swatch).max(1)<32))
        code[keep] |= bit
        paint[keep] = color[keep]
    # Suppress an isolated match on dark foreground trim.
    valid = code>0
    code[~(np.r_[False,valid[:-1]] | np.r_[valid[1:],False])] = 0
    if np.count_nonzero(code)<8 or np.ptp(cols[code>0])<.28*w:
        return
    return dict(step=step, strips=[[int(x),int(bits),*rgb.astype(int).tolist()]
                                  for x,bits,rgb in zip(cols,code,paint) if bits])
