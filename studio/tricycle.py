"""Fit a parked tricycle from a rim, two frame features and a handlebar.

The hidden wheels are a geometric completion. Require several disjoint groups
of corners to agree on the image motion in every view. A single coloured
blob, an inpainted object or a lone ellipse cannot create a collision mesh.
"""
import cv2
import numpy as np


def _parts(mask,k):
    closed = cv2.morphologyEx(mask.astype('uint8'),cv2.MORPH_CLOSE,np.ones((k,k),'uint8'))
    _,lab,stats,_ = cv2.connectedComponentsWithStats(closed)
    return lab,[(int(i),*map(int,stats[i])) for i in np.argsort(-stats[1:,4])+1
                if stats[i,4]>=k*k*2][:120]


def _coherent(regions,traces,indices,diam):
    p,views = traces
    if len(views)<2 or len(views)+1!=len(indices):
        return None
    groups = []
    for x,y,w,h in regions:
        pad = diam*.07
        groups.append((abs(p[:,0]-x-.5*w)<w*.5+pad)&(abs(p[:,1]-y-.5*h)<h*.5+pad))
    if any(m.sum()<n for m,n in zip(groups,(4,3,2))) or np.logical_or.reduce(groups).sum()<11:
        return None
    check = []
    for idx,q in zip(indices[1:],views):
        # Compare nearby parts to one another, not to a distant wall. A
        # lateral camera move produces a different parallax at the wall.
        shifts = [np.median((q-p)[m],axis=0) for m in groups]
        shift = np.median(shifts,axis=0)
        err = np.linalg.norm(q-p-shift,axis=1)
        limit = max(1.65,diam*.045)+.16*np.linalg.norm(shift)
        if any(np.median(err[m])>limit or np.mean(err[m]<=limit)<.67 for m in groups):
            return None
        check.append(dict(frame=int(idx),shift=shift.astype(float).round(2).tolist(),
                          error=round(float(np.median(err[np.logical_or.reduce(groups)])),3)))
    return dict(tracks=int(np.logical_or.reduce(groups).sum()),counts=[int(m.sum()) for m in groups],
                checks=check)


def _placement(u,d,diam,ratio,sign,seat,bar,fx,cx):
    """Choose course and wheel spacing by reprojecting a symmetric chassis."""
    # Search dimensionless parameters so a change in resolution or physical
    # scale cannot favour a larger vehicle. The axle and wheelbase are priors.
    angle,base,half = np.meshgrid(np.linspace(.15,1.42,65),np.linspace(1.52,2.42,13),
                                  np.linspace(.74,1.18,12),indexing='ij')
    c,s = np.cos(angle),np.sin(angle)
    X = (u-cx)*d/fx
    def project(f):
        return cx+fx*(X+sign*diam*(c*half+s*f*base))/(d+diam*(s*half-c*f*base))
    e = ((project(.49)-seat)*d/fx/diam)**2+((project(1.)-bar)*d/fx/diam)**2
    e += .63*(s+sign*X/d*c-ratio)**2+.092*(base-1.97)**2+.18*(half-.94)**2
    i = np.unravel_index(e.argmin(),e.shape)
    if e[i]>.21:
        return None
    return dict(yaw=round(float(sign*angle[i]),4),axle=round(float(2*half[i]*diam),4),
                length=round(float(base[i]*diam),4),
                reprojection=round(float(max(abs(project(.49)[i]-seat),abs(project(1.)[i]-bar))),2))


def detect(rgb,valid,depth,fx,fy,deck,frame,traces,indices):
    from landform import _ground_xz
    if not deck or not traces or len(indices)<3:
        return None
    h,w = valid.shape
    hue,sat,val = cv2.split(cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV))
    k = max(3,round(h/184)|1)
    allowed = valid>0
    allowed[deck['edge']:] = False
    # Look for a cool wheel rim enclosing a warm hub. Group the matching
    # paint on the upper cross tube and saddle independently of the rim.
    blue,rims = _parts(allowed & (hue>85)&(hue<130)&(sat>24)&(val>35),k)
    rose,paint = _parts(allowed & (hue>=136)&(hue<179)&(sat>46)&(val>103),k)
    _,bright = _parts(allowed & (val>163)&(sat<100),k)
    for idx,x,y,dx,dy,area in rims:
        if not (.045*h<dy<.185*h and .19<dx/dy<.69 and .17<area/(dx*dy)<.81
                and y>.45*h and 0<=deck['edge']-y-dy<1.7*dy and x>0 and x+dx<w):
            continue
        mask = blue==idx
        contours,_ = cv2.findContours(mask.astype('uint8'),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
        edge = max(contours,key=len)
        if len(edge)<12:
            continue
        (u,v),(minor,major),tilt = cv2.fitEllipse(edge)
        if not .75*dy<major<1.23*dy or min(tilt,180-tilt)>22 or not .16<minor/major<.64:
            continue
        hub = np.s_[y+dy//4:y+3*dy//4,x+dx//4:x+3*dx//4]
        if np.mean(((hue[hub]<23)|(hue[hub]>151))&(val[hub]>83)&allowed[hub])<.16:
            continue
        d = float(np.median(depth[mask]))
        diameter = dy*d/fy
        if not (3.6<d<12.8 and .28<diameter<.86 and np.percentile(abs(depth[mask]-d),75)<.12*d):
            continue
        for sign in (1,-1):
            def nearby(items,side,up,span,aspect):
                for j,a,b,ww,hh,n in items:
                    if (side[0]<sign*(a+.5*ww-u)/dy<side[1] and up[0]<(v-b-.5*hh)/dy<up[1]
                        and span[0]<ww/dy<span[1] and aspect[0]<ww/hh<aspect[1] and n>.18*ww*hh):
                        yield j,a,b,ww,hh
            seats = list(nearby(paint,(1.,2.46),(.88,1.84),(.34,.98),(1.3,3.9)))
            tubes = list(nearby(paint,(.58,1.9),(.34,.88),(.56,1.58),(3.4,12.)))
            bars = list(nearby(bright,(1.6,3.2),(1.4,2.57),(.65,2.4),(1.92,10.)))
            if not seats or not tubes or not bars:
                continue
            saddle,tube,bar = seats[0],tubes[0],bars[0]
            if any(abs(np.median(depth[rose==a[0]])-d)>.15*d for a in (saddle,tube)):
                continue
            evidence = _coherent([(x,y,dx,dy),saddle[1:],tube[1:]],traces,indices,dy)
            if not evidence:
                continue
            seatU = saddle[1]+saddle[3]*.5
            # The bright part of the curved bar stops short of the dark grip.
            barU = bar[1]+bar[3]*(.5-.18*sign)
            fit = _placement(u,d,diameter,minor/major,sign,seatU,barU,fx,w*.5)
            if not fit:
                continue
            left,forward = _ground_xz((u-w*.5)*d/fx,d,frame)
            if not 2.15<abs(left)<7.5 or not deck['far']-4.7<2-forward<deck['far']-1.05:
                continue
            def color(region):
                return np.median(rgb[region],axis=0).astype(int).tolist()
            return dict(**fit,**evidence,wheel=[round(u,2),round(v,2),dx,dy],seat=list(saddle[1:]),
                        tube=list(tube[1:]),bar=list(bar[1:]),x=round(left,4),z=round(2-forward,4),
                        radius=round(diameter*.5,4),height=round((v+dy*.5-bar[2]-bar[4]*.5)*d/fy,4),
                        rim=color(mask),paint=color(rose==tube[0]),saddle=color(rose==saddle[0]))
    return None


def register_cycle(cycle, measure, w, h, fx, fy, truss, deck_depth):
    """Place the observed rear hub, saddle and steering stem in yard units.

    The horizontal frame tube need not be centred on the chassis. Its
    independent depth is a check, not a fourth point on the centreline.
    Fit the unseen axle and fork using weak shape priors in wheel radii.
    """
    from scipy.optimize import least_squares

    u,v,width,diam=cycle['wheel']
    boxes={key:cycle[key] for key in ('seat','tube','bar')}
    boxes['wheel']=[u-width/2,v-diam/2,width,diam]
    samples={k:measure(box) for k,box in boxes.items()}
    if not all(samples.values()):
        return
    depths={k:float(np.mean(s['ratios'])) for k,s in samples.items()}
    z=depths['wheel']
    if not deck_depth+.09<z<1.6 or np.ptp(list(depths.values()))>.14*z:
        return
    cp,sp=np.cos(truss['pitch']),np.sin(truss['pitch'])
    eye=truss['eye']
    sign=np.sign(cycle['yaw'])
    def vertical(row):
        t=(row-h*.5)/fy
        return eye-z*(sp+cp*t)/(cp-sp*t)
    ground=vertical(v+diam*.5)
    r=(vertical(v-diam*.5)-ground)*.5
    x=(u-w*.5)*z/(fx*(cp-sp*(v-h*.5)/fy))
    if not .014<r<.105 or abs(ground)>.105 or sign*x>=0:
        return
    a,b,c,d=boxes['seat']
    saddle=[a+.5*c,b+.5*d]
    a,b,c,d=boxes['bar']
    # The bright curve runs up one side of the bell. The stem meets
    # its lower part. Neither the centre nor the tips are grip centres.
    stem=[a+c*(.5-.18*sign),b+.78*d]
    def anchor(yaw,base,axle,t,level):
        s,c=np.sin(yaw),np.cos(yaw)
        X=x+sign*r*(c*axle*.5+s*base*t)
        D=z+r*(s*axle*.5-c*base*t)
        Y=eye-(ground+level*r)
        depth=cp*D+sp*Y
        return np.array([w/2+fx*X/depth,h/2+fy*(cp*Y-sp*D)/depth]),D
    def residual(q):
        yaw,base,axle,seat,level,height=q
        out=[]
        for name,t,up,pixel in [('seat',seat,level,saddle),('bar',.98,.938*height,stem)]:
            uv,depth=anchor(yaw,base,axle,t,up)
            out.extend((uv-pixel)/(.065*diam))
            out.extend((depth-np.array(samples[name]['ratios']))/(.024*z))
        # A tilted wheel projects to an ellipse. Its aspect also depends
        # on the viewing ray, so do not use the image ratio as sin(yaw).
        ratio=np.sin(yaw)+sign*x/z*np.cos(yaw)
        out.extend([(ratio-width/diam)/.085,(base-4.)/.7,(axle-4.)/.83,
                    (seat-.54)/.16,(height-4.62)/.47,(level-.72*height)/.4])
        return np.array(out)
    fit=least_squares(residual,[abs(cycle['yaw']),4.,4.,.53,3.18,4.5],
                      bounds=([.1,2.85,2.6,.32,2.2,3.8],[1.46,5.55,5.4,.82,4.2,5.16]),
                      max_nfev=70)
    yaw,base,axle,seat,level,height=fit.x
    err=residual(fit.x)
    if (not fit.success or level>height*.86 or np.max(abs(err))>2.85
            or np.mean(err**2)>1.55 or abs(depths['tube']-z)>.082*z):
        return
    uv_error=float(max(np.linalg.norm(err[:2]),np.linalg.norm(err[4:6]))*.065*diam)
    def rounded(a):
        return round(float(a),6)
    return dict(x=rounded(x),depth=rounded(z),rise=rounded(ground),radius=rounded(r),
                yaw=rounded(sign*yaw),length=rounded(base*r),axle=rounded(axle*r),
                height=rounded(height*r),saddle=rounded(seat-.5),level=rounded(level/height),
                parts=samples,pixels=dict(seat=saddle,bar=stem),error=round(uv_error,3))
