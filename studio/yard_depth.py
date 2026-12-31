"""Match the deck, swing and back boards in one level camera frame.

Only use a laterally translated, nearly rectified triplet. In that case,
disparity * optical depth is constant per image pair. Calibrate it on
both known shafts, independently for each baseline. All distances remain
in units of the nearer foot's forward distance, never metres.
"""
import json
import cv2
import numpy as np

from multiview import matches


def _sample(gray, mask, pts, signs):
    h, w = gray.shape[1:]
    samples = np.array(pts, dtype='float32')
    u, v = samples.round().astype(int).T
    good = (u >= 6) & (u < w-6) & (v >= 6) & (v < h-6)
    good &= mask[0, v.clip(0,h-1), u.clip(0,w-1)] == 0
    if good.sum() < 9:
        return
    p, views = matches(gray, mask, samples[good])
    if len(p) < 9:
        return
    flow = p[None] - np.array(views)
    delta = flow[:, :, 0] * signs[:, None]
    keep = ((delta > max(.74, w*.00091)) & (abs(flow[:,:,1]) < max(.7, .002*h))).all(0)
    if keep.sum() >= 9:
        return p[keep], delta[:,keep], flow[:,keep,1]


def _baseline(truss, supports, track, w):
    # Use the *projected* height of each end for perspective interpolation.
    # Halfway down a slanted line in the image isn't halfway along the tube.
    cp, sp = np.cos(truss['pitch']), np.sin(truss['pitch'])
    c, s = np.cos(truss['yaw']), np.sin(truss['yaw'])
    estimates, counts = [], []
    for i, support in enumerate(supports):
        a, b, x, y = support['pixel']
        samples = track(np.linspace([a,b], [x,y], 56))
        if not samples:
            return
        p, delta, _ = samples
        if len(p) < 16 or np.ptp(p[:,1]) < .58*(y-b):
            return
        far = i*truss['length']
        along = far+(1-2*i)*truss['inset']
        foot = (1+c*far)*cp + truss['eye']*sp
        cap = (1+c*along-s*truss['side']*.5*truss['width'])*cp + (truss['eye']-truss['height'])*sp
        v = truss['projected'][i][1]
        t = (p[:,1]-v)/(truss['projected'][4+i][1]-v)
        const = delta/((1-t)/foot+t/cap)
        typical = np.median(const, axis=1)
        if (np.median(abs(const-typical[:,None]), axis=1) > .13*typical).any():
            return
        estimates.append(typical)
        counts.append(len(p))
    scale = np.mean(estimates, axis=0)
    if (np.ptp(estimates,axis=0) > .155*scale).any() or min(scale)<max(2.,w*.0024):
        return
    return scale, counts


def _deck_plane(track, gray, mask, edge, scale, slope):
    h, w = gray.shape[1:]
    valid = (mask[0] == 0).astype('uint8')
    valid[:edge+max(5,round(h*.014))] = 0
    corners = cv2.goodFeaturesToTrack(gray[0], 1400, .006, max(3,w//220), mask=valid)
    if corners is None:
        return
    result = track(corners[:,0])
    if not result:
        return
    p, delta, vertical = result
    # Disparity increases linearly down a planar horizontal deck. Fit it
    # robustly without letting a bowl or a toy on the boards set the range.
    t = (p[:,1]-edge)/(h-edge)
    mat = np.column_stack([np.ones(len(t)), t])
    keep = np.ones(len(t), bool)
    for _ in range(4):
        if keep.sum()<35 or np.ptp(p[keep,0])<w*.42 or np.ptp(t[keep])<.62:
            return
        fit = np.linalg.lstsq(mat[keep], delta[:,keep].T, rcond=None)[0]
        residual = abs(mat@fit-delta.T)
        keep = (residual < np.maximum(.28, .045*fit[0])).all(1)
    if keep.mean()<.48 or np.median(abs(vertical[:,keep])) > .00053*h:
        return
    gain = fit[1]/fit[0]
    if not (.14 < min(gain) and max(gain)<1.9 and np.ptp(gain)<.12):
        return
    depths = scale*slope(edge)/fit[0]
    if np.ptp(depths)>.09*np.mean(depths) or not .27<np.mean(depths)<.79:
        return
    return depths, p[keep], float(np.mean(gain))


def _panel_plane(track, panels, scale, slope, w):
    top, _, _, foot = panels['rows']
    rays = []
    for u in panels['edges']:
        sample = track(np.column_stack([np.full(40,u), np.linspace(top+4,foot-4,40)]))
        if not sample:
            continue
        p, delta, vertical = sample
        if len(p)<18 or np.ptp(p[:,1])<.6*(foot-top) or np.median(abs(vertical))>.00042*w:
            continue
        z = scale[:,None]*slope(p[:,1])/delta
        centre = np.median(z,axis=1)
        # Reject seams on the nearer swing as well as mixed-depth strips.
        if min(centre)<1.45 or np.ptp(centre)>.18*np.mean(centre):
            continue
        if (np.median(abs(z-centre[:,None]),axis=1)>.15*centre).any():
            continue
        rays.append((u,centre,len(p)))
    if len(rays)<6:
        return
    typical = np.median([r[1] for r in rays],axis=0)
    rays = [row for row in rays if (abs(row[1]/typical-1)<.145).all()]
    if len(rays)<6 or np.ptp([r[0] for r in rays])<.32*w:
        return
    depth = np.median([r[1] for r in rays],axis=0)
    if np.ptp(depth)>.10*np.mean(depth) or not 1.58<np.mean(depth)<3.25:
        return
    return depth, rays


def _part(gray, mask, track, scale, slope, box):
    """Require distributed corners tracked separately on each part."""
    x,y,w,h=box
    left,top=round(x),round(y)
    right,bottom=round(x+w),round(y+h)
    if left<0 or top<0 or right>gray.shape[2] or bottom>gray.shape[1] or min(w,h)<5:
        return
    area=np.s_[top:bottom,left:right]
    allowed=np.zeros(gray.shape[1:],'uint8')
    allowed[area]=(mask[0][area]==0)
    points=cv2.goodFeaturesToTrack(gray[0],100,.004,max(2.,gray.shape[2]/320),mask=allowed)
    if points is None:
        return
    data=track(points[:,0])
    if data is None:
        return
    p,delta,vertical=data
    distances=scale[:,None]*slope(p[:,1])/delta
    mid=np.median(distances,axis=1)
    keep=(abs(distances/mid[:,None]-1)<.078).all(0)
    if (keep.sum()<9 or keep.mean()<.6 or np.median(abs(vertical[:,keep]))>.36
            or (np.ptp(p[keep],axis=0)<[.43*w,.42*h]).any()):
        return
    pair=np.median(distances[:,keep],axis=1)
    if np.ptp(pair)>.056*pair.mean():
        return
    return dict(ratios=pair.round(5).tolist(),tracks=int(keep.sum()))


def deck_subject(mattes, actor, deck, eye, pitch, fy, *, allow_side_crop=False):
    """Intersect visible contacts with the recovered plane, not the sky box.

    The mattes are the dilated exclusion masks saved by multiview.collect.
    Require an unclipped, stable contact in all three. An airborne subject
    or a clipped foot must never change the scale of the existing animation.
    """
    if not actor or not actor.get('shade') or not actor.get('track'):
        return
    h,w=mattes.shape[1:]
    cp,sp=np.cos(pitch),np.sin(pitch)
    rows,depths=[],[]
    for matte in mattes:
        y,x=np.where(cv2.erode(matte,np.ones((17,17),'uint8')))
        if len(y)<w*h*.003 or y[-1]>=h-10 or y[0]<8:
            return
        row=float(np.percentile(y,99.9))
        # A tail can leave a fixed-camera crop while the entire lower
        # support remains visible. Never accept cropping near the feet.
        border=x[y>=row-h*.06] if allow_side_crop else x
        if border.min()<8 or border.max()>=w-8:
            return
        if np.ptp(x[y>=row-h*.016])<w*.022:
            return
        t=(row-h*.5)/fy
        if sp+cp*t<=.03:
            return
        depth=(eye-deck['rise'])*(cp-sp*t)/(sp+cp*t)
        if not .45*deck['depth']<depth<.97*deck['depth']:
            return
        rows.append(round(row,2))
        depths.append(float(depth))
    x,y,z=actor['track'][0]
    forward=-cp*z+sp*y
    if forward<=.01 or np.ptp(depths)>.05*np.mean(depths):
        return
    ratio=depths[0]/forward
    if abs(x*ratio)>deck['span']*.48 or not .036<actor['scale']*ratio<.4:
        return
    return dict(rows=rows,depths=np.round(depths,5).tolist(),scale=round(float(ratio),7))


def deck_bowl(bowl, colored, gray, mask, track, scale, slope, down, deck, eye, fx):
    """Check the coloured front separately from the boards seen behind it."""
    x,y,w,h=bowl['box']
    interior=cv2.erode(colored,np.ones((5,5),'uint8'))
    selected=mask.copy()
    selected[0]|=(interior==0)
    surface=_part(gray,selected,track,scale,slope,bowl['box'])
    if not surface or surface['tracks']<18 or down(y+h)<.02:
        return
    # At the front contact, the distance is centre minus radius. Solve
    # these together using the angular width and a small unpainted lip.
    width=.54*w/(fx*slope(y+.5*h))
    if not .025<width<.24:
        return
    base=eye-deck['rise']
    depth=base/down(y+h)/(1-width)
    radius=depth*width
    side=(x+w/2-gray.shape[2]*.5)*depth/(fx*slope(y+.5*h))
    height=base-depth*down(y+.16*h)
    if (not .13*radius<height<.82*radius or depth+radius>deck['depth']
            or abs(side)+radius>deck['span']*.55
            or max(abs(np.array(surface['ratios'])-depth+.5*radius))>.45*radius):
        return
    return dict(**surface,x=round(float(side),6),depth=round(float(depth),6),
                radius=round(float(radius),6),height=round(float(height),6))


def _window_wall(window, track, scale, slope, down, w, fx, eye, fence):
    """Test a side wall using three uprights and the two crosspieces.

    The roof line can be behind the frame. The lowest row estimates the
    level of the wall, but neither row is used to estimate the side plane.
    """
    side = window['side']
    columns = np.asarray(window['columns'], float)
    _, lintel, sill, base = window['rows']
    offsets = (columns-w/2)*side
    if (side not in (-1,1) or min(offsets)<.2*w or max(np.diff(offsets))>=-4
            or not lintel<sill<base):
        return
    estimates, counts = [], []
    for i, u in enumerate([*columns, lintel, sill]):
        if i<3:
            line = np.linspace([u,lintel],[u,sill],56)
            axis = 1
        else:
            line = np.linspace([columns[0],u],[columns[2],u],32)
            axis = 0
        sample = track(line)
        if not sample:
            return
        p, delta, vertical = sample
        if (len(p)<.4*len(line) or np.ptp(p[:,axis])<.65*np.ptp(line[:,axis])
                or np.median(abs(vertical))>.00045*w):
            return
        # Optical depth is baseline/disparity. The sideways coordinate
        # stays unchanged when levelling the camera about its pitch axis.
        x = side*(p[:,0]-w/2)*scale[:,None]/(fx*delta)
        pair = np.median(x,axis=1)
        if (np.median(abs(x/pair[:,None]-1),axis=1)>.105).any():
            return
        estimates.append(pair)
        counts.append(len(p))
    # Give each edge equal weight. A well-textured bar must not drown
    # out a disagreement on either of the more distant uprights.
    pair = np.median(estimates,axis=0)
    x = pair.mean()
    if (np.ptp(pair)>.065*x or np.max(abs(np.array(estimates)/x-1))>.105
            or np.ptp(np.array(estimates)[:3],axis=0).max()>.105*x):
        return
    # The detector centres each upright over its visible height. With a
    # pitched camera it cannot project to one column at every row. Balance
    # the bearing errors between the lintel and the foot of the wall.
    along = fx*(slope(lintel)+slope(base))*.5/offsets
    depths = x*along
    raw = np.array(estimates)[:3]*along[:,None]
    if (np.min(raw[2]-raw[0])<.02*x or not 1.25<depths[0]<depths[2]<fence
            or not .11<depths[2]-depths[0]<.52):
        return
    rise = eye-depths[1]*down(base)
    low, high = (depths[1]*(down(base)-down(row)) for row in (sill,lintel))
    if abs(rise)>.16 or not .12<low<.34 or not .18<high-low<.48:
        return
    return dict(side=side,x=round(float(side*x),6),depths=depths.round(6).tolist(),
                rise=round(float(rise),6),sill=round(float(low),6),lintel=round(float(high),6),
                ratios=pair.round(5).tolist(),tracks=counts,edges=np.round(estimates,5).tolist())


def register(gray, mask, poses, fx, fy, deck, swing, panels, cycle=None, vessel=None, colored=None, window=None, rgb=None):
    truss = swing.get('truss')
    if not truss or not swing.get('relative') or len(poses)!=2 or len(gray)!=3:
        return
    h,w = gray.shape[1:]
    if (mask.shape!=gray.shape or min(w,h)<180 or len(swing['supports'])!=2
            or not 0<deck['edge']<h-10 or not 0<fx or not 0<fy):
        return
    for pose in poses:
        # The general multiview pipeline still handles large rotations.
        # No pure pan, vertical baseline or stationary camera here.
        if np.linalg.norm(cv2.Rodrigues(np.array(pose['rotation'],float))[0])>.0013:
            return
        x,y,z = pose['centre']
        if abs(x)<1e-5 or abs(y)>.24*abs(x) or abs(z)>.48*abs(x):
            return
    signs=np.sign([pose['centre'][0] for pose in poses])
    def track(points):
        return _sample(gray,mask,points,signs)
    cp,sp = np.cos(truss['pitch']),np.sin(truss['pitch'])
    def slope(v):
        return cp-sp*((v-h*.5)/fy)
    def down(v):
        return (sp+cp*((v-h*.5)/fy))/slope(v)
    base = _baseline(truss,swing['supports'],track,w)
    if not base:
        return
    scale, counts = base
    # Different frame numbers can still be duplicates (a paused shot,
    # or a camera that returns to the same pose). They prove only one pair.
    if abs(np.diff(scale*signs)[0]) < .12*max(scale):
        return
    near = _deck_plane(track,gray,mask,deck['edge'],scale,slope)
    far = _panel_plane(track,panels,scale,slope,w)
    if not near or not far:
        return
    ds, boards, gain = near
    fs, rays = far
    d, f = float(ds.mean()), float(fs.mean())
    top, _, _, foot = panels['rows']
    # The deck, frame, and fence have to occupy three ordered layers.
    far_leg = 1+truss['length']*np.cos(truss['yaw'])+abs(np.sin(truss['yaw']))*truss['width']
    if f < far_leg+.22 or f/d<2.25:
        return
    eye = truss['eye']
    floor_y = eye-d*down(deck['edge'])
    base_y = eye-f*down(foot)
    height = f*(down(foot)-down(top))
    if not -.045<floor_y<.15 or abs(base_y)>.16 or not .18<height<.64:
        return
    seams = []
    for u,depth,n in rays:
        seams.append(dict(u=int(u), x=round(float((u-w/2)/fx*f/slope(foot)),5),
                          ratios=depth.round(4).tolist(),shared=n))
    result=dict(frameCounts=counts, baseline=scale.round(4).tolist(),
                camera=dict(width=w,height=h,fx=round(fx,5),fy=round(fy,5),
                            eye=truss['eye'],pitch=truss['pitch']),
                deck=dict(ratios=ds.round(5).tolist(),depth=round(d,5),rise=round(float(floor_y),5),
                          tracks=len(boards),gain=round(gain,5),span=round(float(w*d/(fx*slope(deck['edge']))),5)),
                fence=dict(ratios=fs.round(5).tolist(),depth=round(f,5),rise=round(float(base_y),5),
                           height=round(float(height),5),seams=seams))
    if cycle:
        from tricycle import register_cycle
        def measure(box):
            return _part(gray,mask,track,scale,slope,box)
        fitted=register_cycle(cycle,measure,w,h,fx,fy,truss,d)
        if fitted:
            result['cycle']=fitted
    if vessel and colored is not None:
        measured=deck_bowl(vessel,colored,gray,mask,track,scale,slope,down,result['deck'],eye,fx)
        if measured:
            result['bowl']=measured
    if window:
        wall=_window_wall(window,track,scale,slope,down,w,fx,eye,f)
        if wall:
            from panes import measure
            # Preserve the registered wall if only a pane is occluded.
            wall['paneVersion']=1
            shifts=np.asarray(result['baseline'])*signs
            panes=measure(gray,mask,result['camera'],wall,window,shifts)
            if panes:
                wall['panes']=panes
            result['window']=wall
    if rgb is not None:
        from fence_run import measure
        result['fence']['runVersion']=1
        run=measure(gray,mask,rgb,result['camera'],result['fence'],panels,np.asarray(result['baseline'])*signs)
        if run:
            result['fence']['run']=run
        from yard_ground import measure
        ground=measure(rgb,mask[0],track,scale,slope,down,fx,eye,result,deck,panels,
                       swing,cycle,window,boards)
        if ground:
            result['ground']=ground
    return result


def detect(job, indices, valid, fx, fy, deck, swing, panels, cycle=None, vessel=None, actor=None, window=None):
    report_file = job/'multiview.json'
    if (not deck or not swing or not panels or not report_file.is_file()
            or len(indices)!=3 or len(set(indices))!=3 or not (job/'views.npz').is_file()):
        return
    report = json.loads(report_file.read_text())
    if not report.get('applied') or report.get('indices')!=indices:
        return
    with np.load(job/'views.npz') as data:
        if data['indices'].tolist()!=indices or ('separated' in data and not bool(data['separated'].item())):
            return
        gray, mask = data['gray'], data['masked']
    h,w = valid.shape
    if gray.shape[1:]!=(h,w):
        gray = np.stack([cv2.resize(g,(w,h),interpolation=cv2.INTER_LINEAR) for g in gray])
        mask = np.stack([cv2.resize(m,(w,h),interpolation=cv2.INTER_NEAREST) for m in mask])
    colored=rgb=None
    ref=cv2.imread(str(job/'ref.png')) if (job/'ref.png').is_file() else None
    if ref is not None:
        rgb=cv2.cvtColor(cv2.resize(ref,(w,h)),cv2.COLOR_BGR2RGB)
        if vessel:
            hsv=cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV)
            colored=cv2.inRange(hsv,(70,41,49),(108,255,255))
    excluded=mask.copy()
    excluded[0,valid==0] = 1
    court=register(gray,excluded,report.get('poses',[]),fx,fy,deck,swing,panels,cycle,vessel,colored,window,rgb)
    if court and actor and (job/'track.json').exists():
        clip=json.loads((job/'track.json').read_text())
        if clip.get('standing') and not clip.get('reverse') and indices[0]==0:
            shape=swing['truss']
            subject=deck_subject(mask,actor,court['deck'],shape['eye'],shape['pitch'],fy)
            if subject:
                court['subject']=subject
    return court
