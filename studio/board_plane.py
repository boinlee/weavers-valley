"""A local perspective frame from parallel plank gaps in fixed-camera shots.

The camera does not have a usable baseline. Repeated lines determine a
vanishing point, not absolute range. Use one foreground contact to set scale
and independent image measurements to check the ground and the vehicle.
"""
import cv2
import numpy as np


def _lines(gray, masked, edge):
    """Candidate ridges of dark contrast. Require a long vertical extent."""
    h,w=gray.shape
    margin=max(3,round(h*.008))
    first=edge+margin
    z=gray[first:].astype('float32')
    bg=cv2.GaussianBlur(z,(3,3),.6)
    k=max(2,round(w/240))
    contrast=.5*(np.roll(bg,k,axis=1)+np.roll(bg,-k,axis=1))-bg
    contrast[masked[first:]>0]=0
    contrast[:,:k]=contrast[:,-k:]=0
    hot=(contrast==cv2.dilate(contrast,np.ones((1,2*k-1),'uint8')))&(contrast>11)
    n=h-first
    lines=cv2.HoughLinesP(hot.astype('uint8'),1,np.pi/720,threshold=max(14,round(n*.25)),
                          minLineLength=.28*n,maxLineGap=.1*n)
    hits=[]
    if lines is None:
        return
    for x,y,u,v in lines.reshape(-1,4):
        if abs(v-y)<.22*n:
            continue
        slope=float(u-x)/(v-y)
        if abs(slope)>2.55:
            continue
        intercept=x-slope*(y+margin)
        hits.append((intercept,slope,abs(y-v)))
    if len(hits)>=7:
        return np.array(hits),hot,contrast,margin


def _fit(gray,mask,edge,step):
    """Fit lattice phase, pitch, centre slope and pitch growth together."""
    h,w=gray.shape
    found=_lines(gray,mask,edge)
    if found is None:
        return
    lines,hot,contrast,margin=found
    # Estimate the phase modulo one plank, then assign a signed line index.
    x,s,run=lines.T
    phase=np.angle(np.sum(run*np.exp((x-w/2)*2j*np.pi/step)))*step/(2*np.pi)
    n=np.rint((x-w/2-phase)/step)
    keep=abs(x-w/2-phase-step*n)<.21*step
    if len(np.unique(n[keep]))<7 or np.ptp(n[keep])<7:
        return
    A=np.column_stack([np.ones(len(x)),n])
    base=np.linalg.lstsq(A[keep],np.column_stack([x,s])[keep],rcond=None)[0]
    coeff=base.T.ravel()
    rows,cols=np.nonzero(hot)
    t=rows+margin
    weights=np.sqrt(np.clip(contrast[rows,cols]/24,.45,1.6))
    for ratio in (.14,.095,.068,.054):
        a,b,c,d=coeff
        if not .78*step<b<1.22*step or not .08<b**-1*d*(h-edge)<1.25:
            return
        ix=np.rint((cols-a-t*c)/(b+t*d))
        A=np.column_stack([np.ones(len(ix)),ix,t,t*ix])
        ok=np.abs(A@coeff-cols)<max(1.8,ratio*step)
        if ok.sum()<1.9*(h-edge):
            return
        coeff=np.linalg.lstsq(A[ok]*weights[ok,None],cols[ok]*weights[ok],rcond=None)[0]
    # A short diagonal on a toy or a shadow crossing one plank is not a seam.
    err=np.abs(A@coeff-cols)
    spans={}
    for i in np.unique(ix[ok]):
        hit=(ix==i)&ok
        if hit.sum()>=.23*(h-edge) and np.ptp(t[hit])>=.31*(h-edge) and np.median(err[hit])<.03*step:
            spans[int(i)]=[int(t[hit].min()),int(t[hit].max()),int(hit.sum())]
    if len(spans)<7:
        return
    return coeff,spans


def measure(gray,masked,edge,step):
    if len(gray)!=3 or gray.shape!=masked.shape or min(gray.shape[1:])<180:
        return
    _,h,w=gray.shape
    if not .54*h<edge<.895*h or not .018*w<step<.145*w:
        return
    fits=[_fit(g,m,edge,step) for g,m in zip(gray,masked)]
    if not all(fits):
        return
    coeff=np.stack([fit[0] for fit in fits])
    # The nearest seam to the centre can change index between frames.
    shifts=np.rint((coeff[0,0]-coeff[:,0])/coeff[:,1]).astype(int)
    coeff[:,0]+=shifts*coeff[:,1]
    coeff[:,2]+=shifts*coeff[:,3]
    a,b,c,d=np.median(coeff,axis=0)
    if not .16<d*(h-edge)/b<1.1 or abs(a-c*b/d-w/2)>.135*w:
        return
    common=set.intersection(*[{k-off for k in fit[1]} for fit,off in zip(fits,shifts)])
    seams=[]
    for i in sorted(common):
        observations=[fit[1][i+off] for fit,off in zip(fits,shifts)]
        low=max(q[0] for q in observations)
        high=min(q[1] for q in observations)
        if high-low<.23*(h-edge):
            continue
        if any(np.ptp(coeff@[1,i,t,i*t])>max(1.75,w*.003) for t in (low,high)):
            continue
        seams.append([int(i),edge+low,edge+high,min(q[2] for q in observations)])
    if len(seams)<6 or seams[0][0]>-2 or seams[-1][0]<2 or seams[-1][0]-seams[0][0]<7:
        return
    return [float(a),float(b),float(c),float(d)],seams


def _cycle(cycle,cam,deck_depth,base):
    """Constrain the hub bearing, wheel radius, saddle and steering stem.

    A fixed view cannot give the step from timber to grass. Regularize the
    level with the original depth prior, capping the drop for the walkable
    bank. Fit the frame in wheel radii without moving the visible rear hub.
    """
    from scipy.optimize import least_squares
    if not cycle or len(cycle['checks'])!=2 or any(
            np.linalg.norm(q['shift'])>1.8 or q['error']>1.3 for q in cycle['checks']):
        return
    w,h,fx,fy=(cam[k] for k in ('width','height','fx','fy'))
    cp,sp=np.cos(cam['pitch']),np.sin(cam['pitch'])
    u,v,width,diam=cycle['wheel']
    def down(row):
        t=(row-h/2)/fy
        return (sp+cp*t)/(cp-sp*t)
    foot=down(v+.5*diam)
    if foot<.09:
        return
    prior=(2-cycle['z'])*(sp+cp*(v+diam*.5-h/2)/fy)-base
    if not -.18<prior<1.25:
        return
    drop=np.clip(.5*prior+.065,.065,.28)
    depth=(base+drop)/foot
    if not .68<depth-deck_depth<3.6 or not .65<depth/(2-cycle['z'])<1.23:
        return
    r=base+drop-depth*down(v)
    x=(u-w/2)*depth/(fx*(cp-sp*(v-h/2)/fy))
    sign=np.sign(cycle['yaw'])
    if not .11<r<.39 or x*sign>=0:
        return
    sx,sy,sw,sh=cycle['seat']
    bx,by,bw,bh=cycle['bar']
    seat=[sx+sw*.5,sy+sh*.5]
    bar=[bx+bw*(.5-.18*sign),by+bh*.78]
    def residual(q):
        yaw,axle,length,t,level,height=q
        s,c=np.sin(yaw),np.cos(yaw)
        out=[]
        for f,up,point in [(t,level*height,seat),(.98,.938*height,bar)]:
            X=x+sign*r*(c*axle*.5+s*length*f)
            D=depth+r*(s*axle*.5-c*length*f)
            Y=base+drop-up*r
            Z=cp*D+sp*Y
            out.extend((np.array([w/2+fx*X/Z,h/2+fy*(cp*Y-sp*D)/Z])-point)/(.042*diam))
        out.extend([(s+sign*x/depth*c-width/diam)/.08,(axle-4.)/.9,(length-4.)/.83,
                    (yaw-abs(cycle['yaw']))/.19,(t-.46)/.13,(level-.65)/.09,(height-4.4)/.57])
        return out
    fit=least_squares(residual,[.86,4.,4.,.46,.65,4.4],
                      bounds=([.2,2.7,2.8,.23,.47,3.8],[1.4,5.3,5.3,.64,.77,5.16]))
    yaw,axle,length,t,level,height=fit.x
    if not fit.success or max(abs(fit.fun[:4]))>1.45 or np.linalg.norm(fit.fun)>4.2:
        return
    params=dict(x=x,depth=depth,drop=drop,radius=r,yaw=yaw*sign,axle=axle*r,
                length=length*r,height=height*r,saddle=t-.5,level=level)
    return dict(**{k:round(float(v),6) for k,v in params.items()},pixels=dict(seat=seat,bar=bar))


def _timber(rgb,ok,deck,fan):
    """Sample the interiors, avoiding ground shadows, paint and moving props."""
    a,b,c,d=fan
    h,w=ok.shape
    edge=deck['edge']
    rows,cols=np.nonzero(ok[edge+6:])
    rows+=edge+6
    u=(cols-a-(rows-edge)*c)/(b+(rows-edge)*d)
    color=rgb[rows,cols].astype(float)
    ref=np.array(deck['rgb'])
    keep=((np.linalg.norm(color-ref,axis=1)<54)&(abs(u-np.floor(u)-.5)<.37))
    result=[]
    for i in np.unique(np.floor(u[keep]).astype(int)):
        k=keep & (u>=i)&(u<i+1)
        if k.sum()<.001*w*h or np.ptp(rows[k])<.31*(h-edge):
            continue
        result.append([int(i),*np.median(color[k],axis=0).round().astype(int).tolist()])
    return result


def register(job,indices,deck,props,bowl,cycle,actor,depth,fx,fy):
    from yard_depth import deck_subject
    if not deck or len(props)!=1 or not bowl or not (job/'views.npz').exists():
        return
    obj=props[0]
    if not obj['tracking'].get('profile') or not obj['mesh'].get('soleDrops'):
        return
    with np.load(job/'views.npz') as data:
        if bool(data['separated']) or data['indices'].tolist()!=indices:
            return
        gray,masked=data['gray'],data['masked']
    h,w=depth.shape
    if gray.shape[1:]!=(h,w):
        return
    edge=deck['edge']
    result=measure(gray,masked,edge,deck['pitch']*fx/(2-deck['far']))
    if not result:
        return
    (a,b,c,d),seams=result
    pitch=np.arctan((h*.5-edge+b/d)/fy)
    cp,sp=np.cos(pitch),np.sin(pitch)
    def slope(row):
        return cp-sp*(row-h*.5)/fy
    def down(row):
        return (sp+cp*(row-h*.5)/fy)/slope(row)
    if abs(pitch)>.24 or down(edge)<.1:
        return
    # Anchor the scale at the observed sole. The depth prior and inferred
    # vanishing point must independently agree over the far and near boards.
    x,y,dx,dy=obj['box']
    row=y+dy-1
    distance=2-obj['z']
    forward=distance*slope(row)
    base=forward*down(row)
    far=base/down(edge)
    if (row<edge+.04*h or not 1.<base<2.25 or not 3<far<7.8 or
            not .84<far/(2-deck['far'])<1.16 or not .83<base/down(h-1)/(2-deck['near'])<1.17):
        return
    pixel=far/(fx*slope(edge))
    offset=(a-w*.5)*pixel
    lean=(a-c*b/d-w*.5)*cp/fx
    unit=b*pixel
    if not .19<unit<.6 or abs(lean)>.12:
        return
    # Reject a flat photograph of a converging pattern and discontinuous
    # depth fields. Prefer rows with background visible on both sides.
    coverage=[]
    for v in np.linspace(edge+7,h-6,9).astype(int):
        values=depth[v][masked[0,v]==0]
        if len(values)>w*.4:
            coverage.append(float(np.median(values)*slope(v)*down(v)/base))
    if len(coverage)<6 or np.max(abs(np.array(coverage)-1))>.135:
        return
    obs=dict(x=round(float((x+dx*.5-w*.5)*distance/fx),5),depth=round(float(forward),5),row=int(row))
    bx,by,bw,bh=bowl['box']
    # The nearest base of the dish, not its centre, touches the bottom row.
    k=.53*bw/(fx*slope(by+.5*bh))
    if not .02<k<.21 or by+bh<=edge:
        return
    distance=base/down(by+bh)/(1-k)
    radius=k*distance
    height=base-distance*down(by+.16*bh)
    side=(bx+bw*.5-w*.5)*distance/(fx*slope(by+.5*bh))
    if (not .15<radius<.6 or not .22<height/radius<.85 or distance+radius>far or
            not .84<distance/(2-bowl['z'])<1.18):
        return
    if abs(side-obs['x'])-radius-obj['mesh']['size'][0]*.5<.68:
        return
    dish=dict(x=round(float(side),5),depth=round(float(distance),5),
              radius=round(float(radius),5),height=round(float(height),5))
    cam=dict(width=w,height=h,fx=float(fx),fy=float(fy),pitch=round(float(pitch),7))
    subject=deck_subject(masked,actor,dict(rise=0,span=w*pixel/far,depth=1),base/far,pitch,fy,allow_side_crop=True)
    if subject:
        subject=dict(scale=round(float(subject['scale']*far),6),rows=subject['rows'])
    rgb=cv2.cvtColor(cv2.imread(str(job/'scene/image.png')),cv2.COLOR_BGR2RGB)
    ok=(masked==0).all(0)
    for l,t,r,q in (obj['box'],bowl['box']):
        ok[t:t+q,l:l+r]=False
    colors=_timber(rgb,ok,deck,(a,b,c,d)) if rgb.shape[:2]==ok.shape else []
    return dict(camera=cam,eye=round(float(base),6),depth=round(float(far),6),colors=colors,
                offset=round(float(offset),6),lean=round(float(lean),7),
                pitch=round(float(unit),6),span=round(float(w*pixel),6),
                fan=[round(q,6) for q in (a,b,c,d)],seams=seams,
                object=obs,bowl=dish,subject=subject,cycle=_cycle(cycle,cam,far,base))
