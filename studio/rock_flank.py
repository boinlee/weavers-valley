"""Fit the visible ends of a ledge and the supporting planes of its silhouette.

The plane through a camera and an image line bounds the *invented* back.
It does not measure the thickness of the rock. Keep the original depth and
the triangulated top. Each camera must see both ends of a supported line.
"""
import json


def candidate(data):
    return any(isinstance(o, dict) and isinstance(r := o.get('relief'), dict) and r.get('cap') and
               (not r.get('flankVersion') or (r.get('flanks') and not r.get('bedVersion') and not r.get('bed'))) and
               not r.get('camera', {}).get('basis') and
               r.get('frames') == data.get('frames') for o in data.get('outcrops') or [])


def _trace(image, mask, camera, end, side):
    import numpy as np

    x, z, height, base = end
    # Fit each view separately. A narrow change in brightness across a
    # whole row is often sand or grass, not a break in the stone wall.
    p = camera @ np.array([[x, x], [base, base+height], [z, z], [1., 1.]])
    if min(p[2]) < 2:
        return
    (u0, u1), (v0, v1) = p[:2]/p[2]
    if not 10 < v0-v1 < 180:
        return
    rows = np.arange(int(np.ceil(v1+1)), int(v0))
    t = (v0-rows)/(v0-v1)
    centre = u0+(u1-u0)*t
    radius = int(np.clip(round((v0-v1)*.32), 5, 13))
    cols = np.rint(centre).astype(int)[:, None]+np.arange(-radius, radius+1)
    if (cols.min()<3 or cols.max()+3>=image.shape[1] or
            rows[0]<3 or rows[-1]+3>=len(image)):
        return
    y = rows[:, None]
    # Keep the sign. A second (light) edge of the same dark stripe
    # belongs to the other face, not this flank.
    patch = np.stack([image[y+j, cols+i] for j in (-1,0,1)
                      for i in (-2,-1,1,2)]).reshape(3,4,*cols.shape).astype(float)
    a, b, c, d = patch.mean(0)
    gx = (a+b-c-d)*(.5-side)
    gy = abs(patch[0].mean(0)-patch[2].mean(0))
    peak = gx.argmax(1)
    i = np.arange(len(rows))
    valid = (peak>0) & (peak<2*radius)
    peak = peak.clip(1,2*radius-1)
    score = gx[i,peak]
    xpix = cols[i,peak]
    clean = ~np.any(mask[rows[:,None,None]+np.arange(-2,3)[:,None],
                         xpix[:,None,None]+np.arange(-2,3)],axis=(1,2))
    valid &= clean & (score>=max(18,.40*np.percentile(score,80))) & (score>=1.12*gy[i,peak])
    left, right = gx[i,peak-1], gx[i,peak+1]
    loc = xpix+.5*(right-left)/np.maximum(.01,2*score-left-right)
    a,b = np.triu_indices(len(rows),1)
    use = valid[a]&valid[b] & (abs(t[a]-t[b])>.34)
    if use.sum()<5:
        return
    slopes = (loc[a]-loc[b])/(t[a]-t[b])
    slope = np.median(slopes[use])
    start = np.median((loc-slope*t)[valid])
    # Robust fit from separated rows, then refine only along this contour.
    keep = valid & (abs(loc-start-slope*t)<1.05)
    if (keep.sum()<max(6,.46*len(rows)) or t[keep].min()>.29 or t[keep].max()<.71):
        return
    line = np.column_stack((np.ones(len(t)),t))
    start,slope = np.linalg.lstsq(line[keep],loc[keep],rcond=None)[0]
    if abs(slope)>.42*(v0-v1) or abs(start+.5*slope-.5*(u0+u1))>radius*.80:
        return
    error = np.sqrt(np.mean((loc[keep]-start-t[keep]*slope)**2))
    if error>.66:
        return
    # u = start + slope * (v0 - v)/(v0 - v1). Backproject it to a
    # world plane, represented as an X offset from the measured foot.
    k = slope/(v0-v1)
    plane = camera[0]+k*camera[1]-(start+k*v0)*camera[2]
    if abs(plane[0])<.5*abs(camera[0,0]):
        return
    plane /= plane[0]
    shift = -plane @ np.array([x,base,z,1.])
    return (shift,-plane[1],plane[2],int(keep.sum()),error,
            np.stack([loc[keep],rows[keep]],axis=1))


def measure(item, gray, masks, poses, scale, *, traces=None):
    import numpy as np

    r = item['relief']
    frames = r['frames']
    cam = r['camera']
    if (cam.get('basis') or not r.get('cap') or len(frames)!=3 or len(set(frames))!=3 or
            len(item['profile'])<6 or min(cam['fx'],cam['fy'])<=0 or
            len(poses)!=2 or gray.shape!=(3,cam['height'],cam['width']) or
            masks.shape!=gray.shape or len(item['profile'])!=len(r['base'])):
        return []
    if any(np.array_equal(gray[i],gray[j]) for i,j in ((0,1),(0,2),(1,2))):
        return []
    K = np.array([[cam['fx'],0,cam['width']/2],[0,cam['fy'],cam['height']/2],[0,0,1.]])
    centres = np.vstack(([0,0,0],[p['centre'] for p in poses]))*scale
    angles = [np.eye(3)]+[np.array(p['rotation']) for p in poses]
    if (centres.shape!=(3,3) or scale<=0 or not np.isfinite(centres).all() or
            any(R.shape!=(3,3) or not np.allclose(R.T@R,np.eye(3),atol=.003) or
                np.linalg.det(R)<.99 for R in angles) or
            (np.linalg.norm(centres[1:,1:],axis=1)>.6*abs(centres[1:,0])).any()):
        return []
    projections = [K@rot@np.column_stack((np.diag([1,-1,-1]),[0,cam['eye'],2]-c))
                   for c,rot in zip(centres,angles)]
    result = []
    for side,i in enumerate((0,-1)):
        x,z,h = item['profile'][i][:3]
        anchor = [x,z,h,r['base'][i]]
        if not .09<h<1.1 or not -10.1<z<-1.3:
            continue
        pixel = (2-z)/cam['fx']
        if np.diff(np.sort(centres[:,0])).min()/pixel<9:
            continue
        lines = [_trace(image,mask,P,anchor,side) for image,mask,P in zip(gray,masks,projections)]
        if not all(lines):
            continue
        shift,tilt,depth = np.array([a[:3] for a in lines]).T
        # Keep a separate intercept per view so small pose errors do not
        # masquerade as a leaning edge. Require the same direction in 3D.
        if (np.ptp(tilt)*h>1.85*pixel or np.ptp(shift+.5*h*tilt)>2.6*pixel or
                np.max(abs(depth))>1.4 or np.max(abs(tilt))>.42):
            continue
        mid = shift[0]+.5*h*tilt[0]
        delta = h*np.median(tilt)
        lower, upper = mid-delta*.5,mid+delta*.5
        room = abs(x-item['profile'][1 if not side else -2][0])
        if max(abs(lower),abs(upper))>min(.085,.45*room):
            continue
        checks = [[frame,count,round(float(err),3),*np.round([offset,dy,dz],6).tolist()]
                  for frame,(offset,dy,dz,count,err,_) in zip(frames,lines)]
        if traces is not None:
            for frame,line in zip(frames,lines):
                traces.setdefault(frame,[]).append(dict(side=side, points=line[-1].round(2).tolist()))
        result.append(dict(side=side, anchor=anchor, offsets=np.round([lower,upper],6).tolist(),
                           views=checks, trace=lines[0][-1].round(2).tolist()))
    return result


def raised_bed(job, item, gray, masks, poses, scale):
    import cv2
    from stone_bed import measure as fit_bed

    ref = cv2.imread(str(job/'ref.png'))
    if ref is None or ref.shape[:2] != gray[0].shape:
        return
    return fit_bed(item, cv2.cvtColor(ref, cv2.COLOR_BGR2RGB), gray, masks, poses, scale)


def recover(job, data, gray, masks, scale):
    report = json.loads((job/'multiview.json').read_text())
    if not report.get('applied') or report.get('indices')!=data['frames']:
        return
    items = []
    for i,item in enumerate(data.get('outcrops') or []):
        if not candidate(dict(frames=data['frames'],outcrops=[item])):
            continue
        sides = measure(item, gray, masks, report['poses'], scale)
        if sides:
            r = item['relief']
            if r.get('flankVersion') and sides != r.get('flanks'):
                continue
            entry = dict(index=i, sides=sides)
            measured = dict(item, relief=dict(r, flanks=sides))
            bed = raised_bed(job, measured, gray, masks, report['poses'], scale)
            if bed:
                entry['bed'] = bed
            if bed or not r.get('flankVersion'):
                items.append(entry)
    return items


def comparison(job):
    """Fetch only two small registered crops, and only on opening Compare."""
    import base64
    import cv2
    import numpy as np
    from daylight import _colours

    info = json.loads((job/'world.json').read_text())
    data = info.get('landscape') or {}
    frames = data.get('frames')
    item = next((o for o in data.get('outcrops') or [] if o.get('relief',{}).get('camera')),None)
    if not item or not frames or item['relief'].get('frames')!=frames:
        return
    report = json.loads((job/'multiview.json').read_text())
    if not report.get('applied') or report.get('indices')!=frames:
        return
    cam = item['relief']['camera']
    w,h = cam['width'],cam['height']
    scale = data['scale']*info['grow']
    ref = cv2.imread(str(job/'ref.png'))
    if ref is None or ref.shape[:2]!=(h,w):
        return
    with np.load(job/'views.npz') as views:
        gray,masks = views['gray'],views['masked']
        if views['indices'].tolist()!=frames or not np.array_equal(
                cv2.cvtColor(ref,cv2.COLOR_BGR2GRAY),gray[0]):
            return
        traces = {}
        sides = measure(item,gray,masks,report['poses'],scale,traces=traces)
        if not sides:
            return
        bed = item['relief'].get('bed')
        if not bed and not item['relief'].get('bedVersion'):
            measured = dict(item, relief=dict(item['relief'], flanks=sides))
            bed = raised_bed(job, measured, gray, masks, report['poses'], scale)
        colour = _colours(job,info.get('film'),ref[:,:,::-1],views)
    out = []
    points = np.array([[x,cam['eye']-base-height*f,2-z]
                       for (x,z,height,*_),base in zip(item['profile'],item['relief']['base'])
                       for f in [0,1]])
    for i,pose in enumerate(report['poses'],1):
        centre = np.array(pose['centre'])*scale
        rotation = np.array(pose['rotation'])
        q = (points-centre)@rotation.T
        if q[:,2].min()<=1:
            return
        uv = q[:,:2]/q[:,2:]*[cam['fx'],cam['fy']]+[w/2,h/2]
        span = np.ptp(uv,axis=0)
        if bed:
            pts = np.array([[(x-w/2)*d/cam['fx'], (y-h/2)*d/cam['fy'], d]
                            for x,y,a,b,*_ in bed['rows'] for d in [(a+b)*.5]])
            q = (pts-centre)@rotation.T
            if q[:,2].min()<=1:
                return
            xs = q[:,0]/q[:,2]*cam['fx']+w/2
            uv = np.vstack([uv, np.column_stack([xs, np.full_like(xs, uv[:,1].mean())])])
        size = min(1.,max(np.ptp(uv[:,0])*(1.36 if bed else 1.7)/w,span[1]*2.8/h,.18))
        if size>.72:
            return
        width,height = round(w*size),round(h*size)
        x,y = np.clip(np.rint((uv.min(0)+uv.max(0)-[width,height])/2),0,
                      [w-width,h-height]).astype(int).tolist()
        img = colour[i][:,:,::-1] if colour else gray[i]
        ok,buf = cv2.imencode('.jpg',img[y:y+height,x:x+width],[cv2.IMWRITE_JPEG_QUALITY,94])
        if not ok:
            return
        out.append(dict(frame=frames[i],centre=centre.tolist(),rotation=rotation.tolist(),
                        crop=dict(x=x,y=y,w=width,h=height),traces=traces[frames[i]],
                        jpeg=base64.b64encode(buf).decode('ascii')))
    return dict(seed=data['seed'],frames=frames,box=item['box'],sides=sides,
                colour=bool(colour),views=out)


if __name__ == '__main__':
    import sys
    from pathlib import Path
    import cv2
    cv2.setNumThreads(2)
    print(json.dumps(comparison(Path(sys.argv[1])) or {},allow_nan=False,separators=(',',':')))
