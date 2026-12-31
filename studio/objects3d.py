"""Recover compact, free-standing objects outside the selected subject.

The front uses reference depth and colour. The unseen half is a rounded
completion of the observed cross-section. No parallax is inferred from an
independently moving object. Distances below are game-world metres.
"""
import base64

import cv2
import numpy as np


def motion(patch, traces, indices, fx, distance, fy=None):
    """Compare robust outside-camera motion to tracks inside a silhouette."""
    if not traces or len(indices) < 3:
        return None
    p, views = traces
    if len(p) < 44 or len(views) != len(indices)-1:
        return None
    h,w = patch.shape
    x,y = np.rint(p).astype(int).T
    x,y = x.clip(0,w-1), y.clip(0,h-1)
    region = cv2.dilate(patch.astype('uint8'), np.ones((7,7),'uint8'))
    inside = region[y,x]>0
    outside = cv2.dilate(region, np.ones((25,25),'uint8'))[y,x]==0
    if inside.sum()<5 or outside.sum()<35 or np.ptp(p[outside,0])<.37*w:
        return None
    frames = [[int(indices[0]),0.]]
    bends = [[int(indices[0]),0.,0.]]
    rows = np.flatnonzero(patch.any(axis=1))
    extent = int(rows[-1]-rows[0]+1)
    high = y[inside] < rows[0]+.31*extent
    low = y[inside] > rows[-1]-.14*extent
    reports = []
    dynamic = False
    stable = True
    for i,q in enumerate(views,1):
        H,used = cv2.findHomography(p[outside],q[outside],cv2.RANSAC,1.85)
        if H is None or used.mean()<.56:
            return None
        predicted = cv2.perspectiveTransform(p[:,None].astype('float32'),H)[:,0]
        residual = q[inside]-predicted[inside]
        camera = np.linalg.norm((predicted-p)[outside],axis=1)
        bg = np.linalg.norm((q-predicted)[outside],axis=1)
        # Only a broad, nearly stationary background can separate independent
        # motion from depth-dependent parallax using image tracks alone.
        locked = np.percentile(camera,80)<1.8 and np.percentile(bg,80)<1.2
        err = np.linalg.norm(residual,axis=1)
        moving = err>max(2.7, .003*w)
        stationary = (err<2).mean()>=.74
        delta = np.zeros(2)
        bend = np.zeros(2)
        if locked and moving.sum()>=max(4,.27*len(err)):
            vectors = residual[moving]
            direction = np.median(vectors/err[moving,None],axis=0)
            agree = (vectors@direction)/err[moving]>.68
            if agree.mean()>.67:
                delta = np.median(vectors[agree],axis=0)
                dynamic = True
                # If the extremities move differently, preserve the grounded
                # end. Fit only a coherent upper displacement, never a noisy
                # extrapolation of the object's whole trajectory.
                if (low & (err<2)).sum()>=2 and (high & moving).sum()>=3:
                    upper = residual[high & moving]
                    centre = np.median(upper,axis=0)
                    if np.median(np.linalg.norm(upper-centre,axis=1))<2.5:
                        bend = np.clip(centre,-.16*extent,.16*extent)
        stable &= stationary
        frames.append([int(indices[i]),round(float(np.clip(delta[0]*distance/fx,-.35,.35)),4)])
        bends.append([int(indices[i]),round(float(bend[0]*distance/fx),4),
                      round(float(-bend[1]*distance/(fy or fx)),4)])
        reports.append(dict(frame=int(indices[i]),background=int(used.sum()),
                            median=round(float(np.median(err)),2),outliers=int(moving.sum()),
                            locked=bool(locked)))
    kind = 'moving' if dynamic else 'steady' if stable else 'uncertain'
    result = dict(kind=kind,tracks=int(inside.sum()),frames=sorted(frames),checks=reports)
    if any(x or y for _,x,y in bends):
        result['bend'] = sorted(bends)
    return result


def _seat_pair(verts):
    """Seat two broad, almost-level supports without dragging a lifted limb."""
    x,y,z = verts.T
    width,h = np.ptp(x),y.max()
    low = np.sort(x[y<h*.046])
    if len(low)<12:
        return
    gaps = np.flatnonzero(np.diff(low)>max(.09*width, .055))
    if len(gaps)!=1:
        return
    a,b = low[gaps[0]:gaps[0]+2]
    contacts = []
    for side in (x<=a,x>=b):
        foot = side & (y<h*.046)
        if foot.sum()<6 or np.ptp(x[foot])<.1*width or np.ptp(z[foot])<.035:
            return
        gap = y[foot].min()
        if gap>min(.032,h*.023):
            return
        contacts.append(gap)
    # The two lobes join above the gap. Fade the correction out before the
    # first moving band. A positive slope keeps the underside volumetric.
    u = np.clip((x-a)/(b-a),0,1)
    correction = contacts[0]+(contacts[1]-contacts[0])*u*u*(3-2*u)
    v = np.clip((y-correction)/(.115*h-correction),0,1)
    y -= correction*(1-v*v*(3-2*v))
    t = np.clip(y/min(.04,.028*h),0,1)
    y *= .21+.79*t*t*(3-2*t)
    return [round(float(v),4) for v in contacts]


def _surface(rgb,depth,silhouette,fx,fy,d,grounded=False):
    """A signed volume from the silhouette, measured front and estimated back."""
    from scipy.ndimage import distance_transform_edt, gaussian_filter, maximum_filter
    from skimage.measure import marching_cubes
    import fast_simplification
    import trimesh

    yy,xx = np.where(silhouette)
    x0,y0 = int(xx.min()),int(yy.min())
    x1,y1 = int(xx.max())+1,int(yy.max())+1
    crop = np.s_[y0:y1,x0:x1]
    w,h = x1-x0,y1-y0
    scale = min(1.,112/max(w,h))
    size = (max(8,round(w*scale)),max(8,round(h*scale)))
    mask = cv2.resize(silhouette[crop].astype('uint8'),size,interpolation=cv2.INTER_NEAREST)
    mask = np.pad(mask,3)>0
    inside = distance_transform_edt(mask)
    outer,nearest = distance_transform_edt(~mask,return_indices=True)
    # Approximate an elliptical section through each lobe. Keep a thin
    # silhouette edge and exclude any abrupt depth jump on the background.
    radius = gaussian_filter(maximum_filter(inside,size=17),2.5)
    thick = np.sqrt(np.maximum(inside*(2*radius-inside),0))*1.04
    sampled = cv2.resize(depth[crop].astype('float32'),size,interpolation=cv2.INTER_NEAREST)
    sampled = np.pad(sampled,3,mode='edge')
    unit = d/fx/scale
    good = mask & (abs(sampled-d)<min(.18*d,.87))
    weights = gaussian_filter(good.astype(float),1.6)
    measured = gaussian_filter(np.where(good,(d-sampled)/unit,0.),1.6)/np.maximum(weights,.05)
    measured -= np.median(measured[good]) if good.any() else 0.
    front = .58*thick+.42*(measured+np.median(thick[mask]))
    front = np.clip(front,.43*thick,1.47*thick)
    back = .88*thick
    layers = int(np.ceil(max(front.max(),back.max())))+4
    z = np.arange(-layers,layers+1,dtype='float32')[:,None,None]
    sdf = np.minimum(front-z,back+z)-outer
    field = gaussian_filter(sdf.astype('float32'),.86)
    if field.max()<=.05:
        return None
    verts,faces,_,_ = marching_cubes(field,level=.05)
    # [depth, image-down, image-right] -> right, up, toward camera.
    verts = verts[:,[2,1,0]].copy()
    verts[:,2] -= layers
    verts[:,1] *= -1
    if len(faces)>2900:
        verts,faces = fast_simplification.simplify(verts,faces.astype('int32'),target_count=2900)
    m = trimesh.Trimesh(verts,faces,process=True)
    parts = m.split(only_watertight=False)
    if not len(parts):
        return None
    m = max(parts,key=lambda item:len(item.faces))
    if not m.is_watertight or len(m.faces)<48 or len(m.vertices)>4096:
        return None
    if m.volume<0:
        m.invert()
    trimesh.smoothing.filter_taubin(m,iterations=4)
    v = np.asarray(m.vertices)
    # Project every visible vertex back to the nearest unmasked source
    # sample. Dull the hidden side with a median tint, never a second face.
    iy = np.rint(-v[:,1]).astype(int).clip(0,mask.shape[0]-1)
    ix = np.rint(v[:,0]).astype(int).clip(0,mask.shape[1]-1)
    yy,xx = nearest[:,iy,ix]
    u = (x0+np.rint((xx-3)/scale).astype(int)).clip(x0,x1-1)
    r = (y0+np.rint((yy-3)/scale).astype(int)).clip(y0,y1-1)
    colors = rgb[r,u].astype(float)
    # Preserve broad colour changes on the hidden side without mirroring
    # details like eyes or a logo. Fill the texture bleed from inside only.
    keep = silhouette[crop]
    pixels = rgb[crop]
    fallback = np.median(pixels[keep],axis=0)
    stripe = np.array([np.median(row[ok],axis=0) if ok.any() else fallback
                       for row,ok in zip(pixels,keep)])
    base = gaussian_filter(stripe,(max(1,h/52),0))[r-y0]*.79+fallback*.21
    bleed = distance_transform_edt(~keep,return_distances=False,return_indices=True)
    texture = pixels[tuple(bleed)]
    if max(h,w)>320:
        texture = cv2.resize(texture,(round(w*320/max(w,h)),round(h*320/max(w,h))),interpolation=cv2.INTER_AREA)
    ok,webp = cv2.imencode('.webp',texture[:,:,::-1],[cv2.IMWRITE_WEBP_QUALITY,91])
    mix = np.clip((v[:,2]+3)/6,0,1)[:,None]
    colors = colors*mix+base*(1-mix)*(.97+.055*np.cos(v[:,1:2]*.26))
    verts = v.copy()
    verts[:,0] -= (size[0]-1)*.5+3
    verts[:,1] -= verts[:,1].min()
    verts *= np.array([unit,d/fy/scale,unit])
    if np.abs(verts).max()>4 or np.ptp(verts[:,2])<.095:
        return None
    pads = _seat_pair(verts) if grounded else None
    # Store a compact little-endian mesh with millimetre positions. Colours
    # follow the indices so odd vertex counts never cause unaligned reads.
    xyz = np.rint(verts*1000).astype('<i2')
    tri = np.asarray(m.faces,dtype='<u2')
    raw = xyz.tobytes()+tri.tobytes()+np.clip(colors,0,255).astype('uint8').tobytes()
    return dict(vertices=len(xyz),faces=len(tri),data=base64.b64encode(raw).decode('ascii'),
                texture=base64.b64encode(webp).decode('ascii') if ok else None,
                uv=[unit*size[0],d/fy/scale*size[1],1+(float(v[:,1].min())+2.5)/size[1]],
                size=(np.ptp(xyz.astype(float),axis=0)/1000).round(3).tolist(),
                frontSamples=int(good.sum()),**(dict(soleDrops=pads) if pads else {}))


def objects(rgb,valid,depth,fx,fy,eye,frame,traces,indices,job=None,*,verified_window=None):
    """Find bounded depth islands above a local floor, excluding the main mask."""
    from landform import _level, _ground_xz
    h,w = valid.shape
    exclude = np.zeros((h,w),'uint8')
    if not traces or min(h,w)<100:
        return [],exclude
    xx = (np.arange(w)-w/2)/fx
    yy = (np.arange(h)[:,None]-h/2)/fy
    _,down,_ = _level(xx,yy,1.,frame)
    elevation = (frame['eye'] if frame else eye)-depth*down
    good = (valid>0)&(depth>1.65)&(depth<7.8)&(elevation>.18)&(elevation<3.2)
    k = max(3,int(h/107)|1)
    kernel = np.ones((k,k),'uint8')
    mask = cv2.morphologyEx(good.astype('uint8'),cv2.MORPH_OPEN,kernel)
    n,lab,stats,_ = cv2.connectedComponentsWithStats(mask)
    items=[]
    timeline = None
    decoded = False
    for idx in np.argsort(-stats[1:,4])+1:
        x,y,dx,dy,area = map(int,stats[idx])
        if area<.0055*h*w:
            break
        if x<.018*w or x+dx>.982*w or y<.03*h or y+dy<.58*h or y+dy>.974*h:
            continue
        if not .17*h<dy<.76*h or not .22<dx/dy<1.68 or area/(dx*dy)<.28:
            continue
        island = lab==idx
        d = float(np.median(depth[island]))
        if np.percentile(abs(depth[island]-d),85)>.24*d:
            continue
        # Finish the last 18 cm down to the floor using only pixels whose
        # colour and range continue the object at the cut.
        foot = min(h-1,int(round(y+dy+.18*fy/d)))
        for u in range(x,x+dx):
            rows = np.flatnonzero(island[:,u])
            if not len(rows) or rows[-1]<y+dy-.064*h:
                continue
            v = int(rows[-1])
            c = np.median(rgb[v-4:v+1,u],axis=0)
            strip = np.arange(v+1,foot+1)
            ok = ((valid[strip,u]>0)&(abs(depth[strip,u]-d)<.18*d)&
                  (np.linalg.norm(rgb[strip,u]-c,axis=1)<61))
            island[strip[np.logical_and.accumulate(ok)],u]=True
        silhouette = cv2.morphologyEx(island.astype('uint8'),cv2.MORPH_CLOSE,kernel).astype(bool)&(valid>0)
        track = motion(silhouette,traces,indices,fx,d,fy)
        if not track or track['kind']=='uncertain' or track['tracks']<7:
            continue
        side,forward = _ground_xz((x+dx/2-w/2)*d/fx,d,frame)
        if not .95<abs(side)<7.3 or not 2.3<forward<9:
            continue
        anchored = 'bend' in track and all(check['locked'] for check in track['checks'])
        if anchored:
            # Close narrow cuts caused by highlights at the bottom of a
            # foot, leaving the gap between separate supports open.
            strip = np.ones((1, max(3,round(.04*dy)|1)), 'uint8')
            soles = cv2.morphologyEx(silhouette.astype('uint8'),cv2.MORPH_CLOSE,strip)
            soles = cv2.morphologyEx(soles,cv2.MORPH_OPEN,strip)
            silhouette[y+dy:] = (soles[y+dy:]>0) & (valid[y+dy:]>0)
            if job is not None:
                from prop_motion import profile, source_frames
                try:
                    if not decoded:
                        decoded = True
                        timeline = source_frames(job,indices,verified_window=verified_window)
                    if timeline is not None:
                        gray, times, (left,top,sw,sh) = timeline
                        bands = profile(gray,silhouette,valid,fx,fy,d)
                        if bands:
                            # Normalized video rectangle includes the letterbox
                            # offset and any resize between the cut and scene.
                            px,py,pw,ph = cv2.boundingRect(silhouette.astype('uint8'))
                            sx,sy = gray.shape[2]/w,gray.shape[1]/h
                            bands['rect'] = [float(round(v,7)) for v in (
                                (left+sx*px)/sw,(top+sy*py)/sh,sx*pw/sw,sy*ph/sh)]
                            bands['time'] = [float(times[row[0]]) for row in bands['poses']]
                            track['profile'] = bands
                except (ValueError, OSError, KeyError, TypeError, cv2.error) as exc:
                    print('foreground motion skipped', type(exc).__name__)
        mesh = _surface(rgb,depth,silhouette,fx,fy,d,anchored)
        if not mesh:
            continue
        exclude[silhouette]=1
        items.append(dict(x=round(side,4),z=round(2-forward,4),box=list(cv2.boundingRect(silhouette.astype('uint8'))),
                          tracking=track,mesh=mesh))
        if len(items)>=3:
            break
    return items,exclude


def bowl(rgb,valid,depth,fx,fy,deck,frame,traces,indices):
    """Fit a low, turquoise vessel on a timber floor. Require a stable rim."""
    from landform import _ground_xz
    if not deck or not traces:
        return None
    h,w = valid.shape
    hsv = cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV)
    mask = cv2.inRange(hsv,(70,41,49),(108,255,255))*(valid>0)
    mask[:max(int(.68*h),int(deck['edge']-.015*h))] = 0
    k = max(3,int(h/108)|1)
    closed = cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((k,2*k-1),'uint8'))
    _,lab,stats,_ = cv2.connectedComponentsWithStats(closed)
    for idx in np.argsort(-stats[1:,4])+1:
        x,y,dx,dy,area = map(int,stats[idx])
        if area<.0018*h*w:
            break
        if not (2.05<dx/dy<4.1 and area>.47*dx*dy and x>0 and x+dx<w and y+dy<h):
            continue
        patch = (lab==idx)&(mask>0)
        d = float(np.median(depth[patch]))
        if not 1.8<d<8.5 or np.percentile(abs(depth[patch]-d),85)>.1*d:
            continue
        track = motion(patch,traces,indices,fx,d)
        if not track or track['kind']!='steady':
            continue
        # A sloping wall broadens below the lip. Allow a partly hidden
        # edge but do not infer an entire object from a narrow fragment.
        r = dx*d/fx*.55
        high = dy*d/fy*.78
        side,forward = _ground_xz((x+dx/2-w/2)*d/fx,d,frame)
        if not (.18<r<.62 and .075<high<.36 and abs(side)+r<deck['halfWidth']
                and deck['far']-r<2-forward<deck['near']+r):
            continue
        return dict(x=round(side,4),z=round(2-forward,4),radius=round(r,3),
                    height=round(high,3),tracks=track['tracks'],box=[x,y,dx,dy],
                    rgb=np.median(rgb[patch],axis=0).astype(int).tolist())
    return None
