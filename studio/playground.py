"""Fit a fixed-view playground to the local deck camera.

Shaft bearings constrain the shape. The shared lawn under the four feet,
the lawn behind the swing and the distance to the boards remain assumptions.
No inpainted pixels or inferred contacts are used to verify a painted line.
"""
import numpy as np
from scipy.optimize import least_squares

from swing import _check
from hangers import measure as seats


def _stripe(paint,invalid,guide,across=False,beam=False):
    """Centre a tube on paired paint transitions near its initial axis."""
    if across:
        paint,invalid=paint.T,invalid.T
        guide=guide[1],guide[0],guide[3],guide[2]
    h,w=invalid.shape
    unit=min(h,w)/536
    x,y,u,v=guide
    if abs(v-y)<.06*min(h,w):
        return
    m=(u-x)/(v-y)
    step=round((46 if beam else 20)*unit)
    rows=np.arange(max(0,int(min(y,v)-12*unit)),min(h,int(max(y,v)+12*unit)))
    result=[]
    for i,centre in zip(rows,x+m*(rows-y)):
        left,right=max(0,round(centre)-step),min(w,round(centre)+step)
        if right-left<6:
            continue
        tube=(paint[i,left:right]>17)&~invalid[i,left:right]
        on=np.flatnonzero(np.diff(np.r_[0,tube,0]))
        for j,k in on.reshape(-1,2):
            mid=(k+j-1)*.5+left
            if j==0 or k==len(tube) or not 4*unit<=k-j<=14*unit:
                continue
            if np.max(paint[i,left+j:left+k])<35 or abs(mid-centre)>step*.91:
                continue
            result.append([i,mid,k-j])
    if len(result)<.068*min(w,h):
        return
    t,pos,diam=np.array(result).T
    ok=np.ones(len(t),bool)
    for threshold in (5,2.4,1.75,1.5,1.5):
        if ok.sum()<.068*min(w,h) or np.ptp(t[ok])<.082*min(w,h):
            return
        slope,b=np.polyfit(t[ok],pos[ok],1)
        ok=abs(pos-slope*t-b)<threshold*unit
    if ok.sum()<.068*min(w,h) or np.ptp(t[ok])<.082*min(w,h):
        return
    a,c=np.min(t[ok]),np.max(t[ok])
    line=np.array([slope*a+b,a,slope*c+b,c])
    if across:
        line=line[[1,0,3,2]]
    return np.round(line,2).tolist(),int(ok.sum()),float(np.median(diam[ok]))


def _sample(guide,i,paint,gray,masks,rgb):
    found=_stripe(paint,masks[0]>0,guide,i>=4,i==5)
    if found:
        line,count,diameter=found
    elif i==2:
        # The far outside tube can be in deep shade. Recheck the shorter
        # previously detected segment, with lower weight and no paint claim.
        line,count,diameter=guide,0,None
    else:
        return
    a,b=np.array(line).reshape(2,2)
    for t in (1.,.7,.48):
        checked=_check(np.r_[a,a+t*(b-a)],gray,masks)
        if checked and max(np.linalg.norm(checked['shifts'],axis=1))<1.8:
            u,v=np.rint(np.linspace(a,b,64)).astype(int).T
            ok=(masks[0,v,u]==0)&(paint[v,u]>17)
            color=np.median(rgb[v[ok],u[ok]],axis=0).astype(int).tolist() if count and ok.sum()>=26 else None
            return dict(line=line,rows=count,diameter=diameter,rgb=color,check=checked)


def _truss(shape,samples,cam,foot):
    """Optimise in near-leg depth units, keeping the plank pitch fixed.

    The cap can be off-centre across the A, but is common to both sides.
    The visible beam and brace must meet the same two pairs of uprights.
    """
    sign=shape['side']
    h,w,fx,fy,pitch=[cam[k] for k in ('height','width','fx','fy','pitch')]
    cp,sp=np.cos(pitch),np.sin(pitch)
    keys=['near','length','width','yaw','height','eye','level','inset','cross']
    guess=np.array([shape[k] for k in keys[:-1]]+[0.])
    guess[[0,3]]*=sign
    def project(params):
        x,length,width,yaw,height,eye,level,inset,cross=params
        c,s=np.cos(yaw),np.sin(yaw)
        def point(u,v,b=0):
            return x+u*s+v*c,eye-b,1+u*c-v*s
        rail=width*.5+cross
        p=np.array([point(0,0),point(length,0),point(length,width),point(0,width),
                    point(inset,rail,height),point(length-inset,rail,height)])
        p=np.vstack((p,p[[4,5,5,4]]*level+p[:4]*(1-level)))
        x,y,z=p.T
        depth=cp*z+sp*y
        pix=np.stack([w/2+sign*fx*x/depth,h/2+fy*(cp*y-sp*z)/depth],axis=1)
        return pix,depth

    def residual(params):
        pix,_=project(params)
        out=[]
        for i,sample in enumerate(samples[:4]):
            a,b,c,d=sample['line']
            top=pix[4+int(i in (1,2))]
            slope=(pix[i,0]-top[0])/(pix[i,1]-top[1])
            weight=1 if sample['rows'] else .26
            for x,y in ((a,b),(c,d)):
                out.append(weight*(x-top[0]-slope*(y-top[1])))
        out.append((pix[0,1]-foot)/1.6)
        for sample,ends,noise in [(samples[4],(6,9),2.5),(samples[5],(4,5),1.4)]:
            x,y,u,v=sample['line']
            for j in ends:
                out.append((pix[j,1]-y-(pix[j,0]-x)*(v-y)/(u-x))/noise)
        prior=(params-guess)/[.04,.12,.1,.1,.08,.08,.06,.05,.036]
        return np.r_[np.array(out)*536/h,prior]

    bounds=([.015,.14,.14,-.83,.22,.05,.18,-.035,-.09],
            [1.4,.89,.75,.46,.92,.65,.79,.19,.09])
    fit=least_squares(residual,guess,bounds=bounds,max_nfev=85)
    if not fit.success or max(abs(fit.fun[:13]))>3.2 or np.linalg.norm(fit.fun)>6.1:
        return
    params=fit.x.copy()
    pix,depth=project(params)
    x,length,width,yaw,height,eye,level,inset,cross=params
    if (min(depth)<.55 or not .45<width/height<1.3 or abs(cross)>.12*width
            or not .38<(length-2*inset)/height<1.7):
        return
    params[[0,3,8]]*=sign
    return dict(zip(keys,params.round(7).tolist()),side=sign,pitch=pitch,
                projected=pix.round(2).tolist())


def _fence(panels,cam,indices):
    """Direction slopes for all four edges, independent of chosen distance."""
    checks=panels['checks']
    if [q['frame'] for q in checks]!=indices or len(panels['edges'])<5:
        return
    h,w,fx,fy,pitch=[cam[k] for k in ('height','width','fx','fy','pitch')]
    if np.max(np.ptp([q['rows'] for q in checks],axis=0))>.009*h:
        return
    cp,sp=np.cos(pitch),np.sin(pitch)
    rows=np.array(panels['rows'])
    directions=(rows-h/2)/fy
    slopes=(sp+cp*directions)/(cp-sp*directions)
    if not (.05<slopes[-1]<.29 and .095<np.ptp(slopes)<.31 and np.all(np.diff(slopes)>.012)):
        return
    middle=(np.mean(rows[[0,-1]])-h/2)/fy
    seams=[dict(u=u,x=round(float((u-w/2)/(fx*(cp-sp*middle))),7)) for u in panels['edges']]
    return dict(down=slopes.round(7).tolist(),seams=seams)


def _paint_boards(rgb,gray,masks,panels):
    """Read stable visible patches only. Never mirror a hidden observation."""
    w=rgb.shape[1]
    top,a,b,base=panels['rows']
    gap=max(3,int(.045*(base-top)))
    target=np.array(panels['swatch'])
    period=max(5,round(panels['spacing']*(base-top)))
    strips=[]
    for u in range(period//2,w-period//2,period):
        at=np.s_[top+gap:base-gap,u-period//3:u+period//3]
        color=rgb[at]
        ok=(masks[:,at[0],at[1]]==0).all(0)
        ok&=(np.ptp(gray[:,at[0],at[1]],axis=0)<9)
        ok&=np.linalg.norm(color-target,axis=2)<28
        for row in (a,b):
            k=row-top-gap
            ok[k-gap:k+gap+1]=False
        # Reject narrow rods or a small streak of background between masks.
        if ok.sum()<.49*ok.size or np.ptp(np.nonzero(ok)[0])<.66*(base-top):
            continue
        swatch=np.median(color[ok],axis=0).round().astype(int).tolist()
        strips.append([u,*swatch])
    return strips if len(strips)>=6 else []


def register(plane,info,panels,rgb,gray,masks,indices):
    shape=info.get('truss')
    if (not shape or not all(shape['legs']) or 0 not in shape['brace']['ends']
            or len(indices)!=3 or len(set(indices))!=3 or gray.shape!=masks.shape
            or gray.shape!=(3,*rgb.shape[:2]) or info.get('relative')):
        return
    cam=plane['camera']
    if (cam['height'],cam['width'])!=rgb.shape[:2]:
        return
    fence=_fence(panels,cam,indices)
    if not fence:
        return
    guides=[s['pixel'] for s in [*info['supports'],*shape['legs'][::-1],shape['brace']]]
    guides.append(np.ravel(shape['projected'][4:6]))
    color=np.array(info['rgb'])
    paint=rgb[:,:,color.argmax()].astype(float)-rgb[:,:,color.argmin()]
    samples=[_sample(q,i,paint,gray,masks,rgb) for i,q in enumerate(guides)]
    if not all(samples):
        return
    # Do not mistake a shaft disappearing under a foreground mask for a foot.
    end=samples[0]['line'][3]
    if abs(end-guides[0][3])>.018*cam['height'] or end>=cam['height']-3:
        return
    fit=_truss(shape,samples,cam,guides[0][3])
    if not fit:
        return
    valid=(masks[0]==0).astype('uint8')
    suspension=seats(fit,gray,masks,valid,cam['fx'],cam['fy'],_check,rgb)
    if shape.get('suspension') and any(old and not new for old,new in
                                       zip(shape['suspension'],suspension or [None,None])):
        return
    if suspension:
        fit['suspension']=suspension
    from fence_run import fixed_run
    fence['colors']=_paint_boards(rgb,gray,masks,panels)
    fence['runVersion']=1
    run=fixed_run(gray,masks,rgb,panels)
    if run:
        fence['run']=run
    return dict(truss=fit,members=samples,fence=fence,method='fixedPerspective')
