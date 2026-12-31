"""Fit tree silhouettes across a short clip, in the common walking frame.

The three images constrain the edges, not the absolute range. A tree close
to the horizon cannot be intersected with a flat floor reliably. Use the
relative depth of the reconstructed surface, compressed into the far bank.
"""
import cv2
import numpy as np


def _roots(gray, valid, horizon):
    """Find a narrow dark column with light on both sides and grass below."""
    h, w = gray.shape
    margin = round(.14*h)
    start = max(0, int(horizon.min())-margin)
    stop = min(h, int(horizon.max())+margin)
    if stop-start < .1*h:
        return []
    y = np.arange(start, stop)[:, None]
    g = gray[start:stop].astype('float32')
    best = np.zeros_like(g)
    widths = np.zeros_like(g, dtype='int16')
    spans = np.zeros_like(widths)
    candidates = []
    for r in sorted(set(max(2,round(k*h)) for k in (.0075,.0112,.015,.0187))):
        pix = cv2.blur(g,(r+1,3))
        grad = np.roll(pix,-2,0)-np.roll(pix,2,0)
        below = np.roll(cv2.blur(g,(2*r-1,max(3,round(.015*h)))),-max(2,round(.011*h)),0)
        for fraction in (.021,.034,.05):
            length = max(5,round(fraction*h))
            stem = np.roll(cv2.blur(g,(2*r-1,length)),length//2+2,0)
            shift = 2*r+max(1,round(.006*h))
            contrast = np.minimum(np.roll(stem,shift,1),np.roll(stem,-shift,1))-stem
            score = (.36*np.minimum(below-stem,32) + np.minimum(contrast,28)
                     + .48*np.minimum(grad,27) + 80*fraction)
            ok = ((score>best)&(contrast>=12)&(below-stem>=11)&(stem<115)&(grad>1)
                  &(np.abs(y-horizon)<.041*h)&(valid[start:stop]>0))
            best[ok]=score[ok]
            spans[ok]=length
            widths[ok]=r
    window = max(3,round(h*.018)*2+1)
    peaks = cv2.dilate(best,np.ones((window,window),'uint8'))
    for v,u in zip(*np.where((best==peaks)&(best>=30))):
        r = int(widths[v,u])
        x,bottom = int(u),int(v+start)
        if x<4*r or x>=w-4*r or bottom<.28*h or bottom>.9*h:
            continue
        length = int(spans[v,u])
        if not valid[bottom-length:bottom+3,x-r:x+r+1].all():
            continue
        candidates.append((float(best[v,u]),x,bottom,r,length))
    roots = []
    for item in sorted(candidates,reverse=True):
        if all(abs(q[1]-item[1])>.041*h for q in roots):
            roots.append(item)
    return roots


def _profile(gray, x, base, r, length):
    """Trace both edges upwards. Stop at the first broad foliage mass."""
    h,w = gray.shape
    points=[]
    u=x
    for y in range(base-max(3,r//2),max(3,base-round(.12*h)),-max(2,round(h*.006))):
        if (points and points[-1][1]-y>max(5,.013*h)) or (not points and base-y>length):
            break
        row=gray[y-1:y+2].mean(0)
        reach=max(3,round(r*.7))
        if u<4*r or u>=w-4*r:
            break
        middle=u-reach+int(row[u-reach:u+reach+1].argmin())
        bg=min(row[u-4*r:u-r].max(),row[u+r:u+4*r].max())
        if bg-row[middle]<9:
            if len(points)>1:
                break
            continue
        level=row[middle]+min(16,(bg-row[middle])*.5)
        left=right=middle
        while left>u-3*r and row[left-1]<level:
            left-=1
        while right<u+3*r and row[right+1]<level:
            right+=1
        width=right-left+1
        offset=(left+right)/2
        if not .6*r<=width<=3.9*r or abs(offset-u)>max(3,r*(.8 if points else 1.42)):
            if len(points)>1:
                break
            continue
        u=round(offset)
        points.append([round(offset,1),y,width])
    if len(points)<2 or points[-1][1]>base-length*.52:
        return []
    return points


def _crown(rgb,leaves,x,base):
    """Upper edge and colour quartiles of five adjacent angular strips."""
    h,w=leaves.shape
    step=max(4,round(.047*h))
    columns=[]
    for i in range(-2,3):
        cx=x+step*i
        a,b=max(0,cx-step//2),min(w,cx+step//2+1)
        if b-a<step*.5:
            continue
        mask=leaves[:base,a:b]
        covered=np.flatnonzero(mask.mean(1)>.47)
        if len(covered)<.125*h:
            continue
        top=int(np.percentile(covered,2))
        patch=rgb[top:base,a:b][mask[top:]]
        if not len(patch):
            continue
        hue=np.percentile(patch,[28,70,95],axis=0).round().astype(int).tolist()
        columns.append([cx,top,*hue])
    return columns


def fit(rgb,valid,gray,masked,traces,indices,fx,fy,frame,far):
    """Reject a candidate if either of the other views misses its foot."""
    if (len(indices)!=3 or len(set(indices))!=3 or len(gray)!=3 or
            len(traces)!=2 or len(traces[1])!=2 or not frame):
        return []
    h,w=valid.shape
    if min(h,w)<125 or any(np.array_equal(gray[i],gray[j]) for i,j in ((0,1),(0,2),(1,2))):
        return []
    basis=np.array(frame['basis'])
    a,b,c=basis[1]
    if abs(b)<.5:
        return []
    horizon=h/2-fy*(c+a*(np.arange(w)-w/2)/fx)/b
    origin,views=traces
    if len(origin)<12:
        return []
    planes=[cv2.resize(g,(w,h)) for g in gray]
    masks=[cv2.resize((m==0).astype('uint8'),(w,h),interpolation=cv2.INTER_NEAREST) for m in masked]
    masks[0]&=(valid>0).astype('uint8')
    matches=[]
    for i,(g,mask) in enumerate(zip(planes,masks)):
        shift=np.median(views[i-1]-origin,axis=0) if i else np.zeros(2)
        matches.append(_roots(g,mask,horizon+shift[1]+shift[0]*fy*a/(fx*b)))
    if not all(matches):
        return []
    hue,sat,val=cv2.split(cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV))
    r,g,_=rgb.astype('int16').transpose(2,0,1)
    leaves=(hue>=29)&(hue<=103)&(sat>56)&(val<194)&(g>r+9)&(valid>0)
    grass=(hue>=20)&(hue<=85)&(sat>46)&(val>=66)&(valid>0)
    trees=[]
    for score,x,base,width,length in matches[0]:
        if score<41 or grass[base+3:base+round(.04*h),x-2*width:x+2*width].mean()<.45:
            continue
        profile=_profile(planes[0],x,base,width,length)
        if not profile:
            continue
        crown=_crown(rgb,leaves,x,base)
        if len(crown)<3 or not any(abs(q[0]-x)<=1 for q in crown):
            continue
        # Check the foot independently in both images, constrained by
        # the local forward/backward flow, not a frame-wide camera shift.
        local=(abs(origin[:,0]-x)<.069*h)&(abs(origin[:,1]-base)<.085*h)
        if local.sum()<5:
            continue
        checks=[]
        for i,other in enumerate(views,1):
            offset=other[local]-origin[local]
            delta=np.median(offset,axis=0)
            agreeing=np.linalg.norm(offset-delta,axis=1)<max(1.6,h*.005)
            if agreeing.sum()<5:
                break
            px,py=delta+[x,base]
            error,root=min((np.hypot(q[1]-px,q[2]-py),q) for q in matches[i])
            if error>max(3,h*.009) or root[0]<32 or not .48<=root[3]/width<=2.2:
                break
            checks.append(dict(index=int(indices[i]),foot=list(root[1:3]),points=int(agreeing.sum()),
                               errorPx=round(float(error),2)))
        if len(checks)!=2:
            continue
        u=round(profile[0][0])
        # The bottom of a shaded stem may be a few pixels above the
        # darkest part of its cast shadow. Follow chroma to the grass.
        strip=rgb[max(0,base-length):base+3,u-2:u+3].astype(float).mean(1)
        bark=(strip[:,2]>strip[:,0]+22)&(strip[:,0]<.37*strip[:,1])&(strip[:,2]>=strip[:,1]-2)
        if bark.any():
            base=min(base,base-length+int(np.flatnonzero(bark)[-1])+1)
        top=next(q[1] for q in crown if q[0]==x)
        if base-top<h*.15:
            continue
        foot=basis@[(u-w/2)/fx,(base-h/2)/fy,1]
        tip=basis@[(x-w/2)/fx,(top-h/2)/fy,1]
        bearing=foot[0]/foot[2]
        if abs(bearing)<.065 or abs(bearing)>.75:
            continue
        samples=[]
        for px,py,pw in profile:
            m=round(px)
            sample=far[py-1:py+2,max(0,m-pw//4):m+pw//4+1]
            samples.extend(sample[(sample>.3)&(sample<160)].tolist())
        if len(samples)<9:
            continue
        tint=next(q[3] for q in crown if q[0]==x)
        stem=np.median(rgb[base-length:base,u-2:u+3],axis=(0,1)).astype(int).tolist()
        trees.append(dict(u=u,base=base,top=top,bearing=round(float(bearing),6),
                          tint=tint,bark=stem,checks=checks,profile=profile,crown=crown,
                          raw=float(np.median(samples)*foot[2]),slope=float(foot[1]/foot[2]),
                          span=float(foot[1]/foot[2]-tip[1]/tip[2])))
    if len(trees)<2:
        return []
    # Preserve the observed bearings and the relative ordering of range.
    # The walking scale is chosen deliberately, it is not a survey in metres.
    median=float(np.median([q['raw'] for q in trees]))
    output=[]
    for tree in sorted(trees,key=lambda q:abs(q['bearing'])):
        ratio=tree.pop('raw')/median
        d=float(np.clip(10.12*ratio,8.5,11.28))
        x=tree['bearing']*d
        if any(np.hypot(x-t['x'],2-d-t['z'])<.53 for t in output):
            continue
        radius=np.median([p[2] for p in tree['profile']])*d/(2*fx)
        height=float(np.clip(tree.pop('span')*d,1.4,5.75))
        tree.update(x=round(x,4),z=round(2-d,4),radius=round(float(np.clip(radius,.065,.213)),4),
                    height=round(height,4),px=round(d/fx,6),relativeDepth=round(ratio,5),
                    rise=round(float(frame['eye']-tree.pop('slope')*d),4))
        output.append(tree)
    output=output[:10] if len(output)>=2 else []
    if output:
        from crown import measure
        contours=measure(output,planes,masks,indices,frame,fx,fy)
        for tree in output:
            if tree['u'] in contours:
                tree['envelope']=contours[tree['u']]
    return output
