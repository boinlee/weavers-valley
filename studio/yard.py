"""Look for a boarded fence and a partial window frame at the image edge.

These are appearance measurements. A fixed camera gives temporal confirmation
but no parallax. Never export the made-up depth of a hidden wall as a range.
"""
import cv2
import numpy as np


def _peaks(profile, lo, hi, threshold, gap):
    result = []
    for x in np.argsort(-profile[lo:hi]) + lo:
        if profile[x] < threshold:
            break
        if all(abs(x-q) >= gap for q in result):
            result.append(int(x))
    return result


def _registered(gray, mask, traces, shape):
    """Align the distant background. Ignore masked areas and uncovered edges."""
    h, w = shape
    if len(gray)<3 or len(traces)!=2 or len(traces[1])!=len(gray)-1:
        return []
    pts, views = traces
    if len(pts)<12:
        return []
    out = []
    for k,(g,m) in enumerate(zip(gray,mask)):
        g = cv2.resize(g,(w,h),interpolation=cv2.INTER_LINEAR)
        m = cv2.resize(m,(w,h),interpolation=cv2.INTER_NEAREST)
        if k:
            # A moving foreground can dominate flow. Prefer background
            # correspondences outside the lower part of the view.
            bg = pts[:,1] < h*.65
            if bg.sum()<12:
                return []
            mat, ok = cv2.estimateAffinePartial2D(views[k-1][bg],pts[bg],ransacReprojThreshold=max(1.5,w*.002))
            if mat is None or ok.sum()<10 or not .79<np.linalg.norm(mat[:,0])<1.24:
                return []
            g = cv2.warpAffine(g,mat,(w,h))
            m = cv2.warpAffine(m,mat,(w,h),flags=cv2.INTER_NEAREST,borderValue=255)
        out.append((cv2.GaussianBlur(g.astype('float32'),(0,0),max(.7,h/480)),m==0))
    return out


def _boards(views, valid, rgb, traces, ids):
    h,w = valid.shape
    step = max(3,round(h*.013))
    grad = max(1,round(h*.0056))
    def profile(g,mask):
        m = mask & (valid>0)
        m = cv2.erode(m.astype('uint8'),np.ones((2*step+1,3),'uint8'))
        dark = np.minimum(np.roll(g,step,0)-g,np.roll(g,-step,0)-g)
        edge = abs(np.roll(g,grad,0)-np.roll(g,-grad,0))
        return (m*np.clip((dark-1.6)/3,0,1)).mean(1),(m*np.clip((edge-4)/10,0,1)).mean(1)
    signals = [profile(g,m) for g,m in views]
    dark,edge = np.median(np.array(signals),axis=0)
    # Find two long shadow lines between a common top and foot. A narrow
    # dark contact band often gives two edges at the base of the wall.
    tops = _peaks(edge,int(.09*h),int(.55*h),.135,grad*2)
    bases = _peaks(dark,int(.37*h),int(.72*h),.18,step*2)
    candidates=[]
    for foot in bases:
        base = int(np.argmax(edge[foot-step:foot]))+foot-step
        for top in tops:
            dy=base-top
            if not .18*h<dy<.385*h:
                continue
            def rail(frac):
                a,b=round(top+(frac-.072)*dy),round(top+(frac+.072)*dy)
                return int(np.argmax(dark[a:b]))+a
            first,last=rail(.285),rail(.80)
            if min(dark[first],dark[last])<.068 or (last-first)/dy<.39:
                continue
            score = edge[top]+edge[base]+2*(dark[first]+dark[last])
            score -= 2*(abs((first-top)/dy-.285)+abs((last-top)/dy-.80))
            candidates.append((score,top,base,first,last))
    for _,top,base,first,last in sorted(candidates,reverse=True):
        dy=base-top
        checks=[]
        for idx,(d,e) in zip(ids,signals):
            points=[]
            for y,a,threshold in [(top,e,.105),(first,d,.052),(last,d,.052),(base,e,.155)]:
                u = y-grad+int(np.argmax(a[y-grad:y+grad+1]))
                if a[u]<threshold:
                    break
                points.append(u)
            if len(points)!=4:
                break
            checks.append(dict(frame=int(idx),rows=points))
        if len(checks)!=len(views):
            continue
        # A smooth wall or sky may have horizontal stripes. Require many
        # independent upright edges spanning most of the same vertical band.
        crops=[]
        for g,m in views:
            a=slice(top+grad,base-grad)
            diff=np.roll(g,-grad,1)-np.roll(g,grad,1)
            col=np.median(np.where(m[a] & (valid[a]>0),diff[a],0),axis=0)
            crops.append(col)
        dx=np.median(crops,axis=0)
        peaks=sorted(_peaks(abs(dx),int(.12*w),int(.88*w),3.3,max(4,round(dy*.074))))
        if len(peaks)<8:
            continue
        # A horizon and a few isolated posts can mimic a pair of rails.
        # Count a board boundary only if the same signed edge persists over
        # most of its height, independently in each registered view.
        cols=np.asarray(peaks,dtype=int)
        continuity=[]
        for g,m in views:
            rows=slice(top+grad,base-grad)
            diff=g[rows,cols+grad]-g[rows,cols-grad]
            support=m[rows,cols] & (valid[rows,cols]>0)
            continuity.append(((diff*np.sign(dx[cols])>1.5) & support).mean(0))
        peaks=cols[np.min(continuity,axis=0)>.71].tolist()
        if len(peaks)<8 or np.ptp(peaks)<w*.21:
            continue
        pts=traces[0]
        select=(pts[:,0]>.12*w)&(pts[:,0]<.88*w)&(pts[:,1]>=top-step)&(pts[:,1]<=base+step)
        if select.sum()<5:
            continue
        colors=rgb[top:base,w//8:7*w//8]
        good=valid[top:base,w//8:7*w//8]>0
        if not good.any():
            continue
        pitch=np.diff(peaks)
        pitch=pitch[(pitch>.082*dy)&(pitch<.235*dy)]
        if len(pitch)<3:
            continue
        return dict(rows=[top,first,last,base],checks=checks,tracks=int(select.sum()),
                    edges=peaks, spacing=round(float(np.median(pitch)/dy),4),
                    rails=[round(1-(p-top)/dy,4) for p in (last,first)],
                    swatch=np.median(colors[good],axis=0).astype(int).tolist())
    return None


def _window(views,valid,rgb,traces,ids,fx,fy):
    h,w=valid.shape
    # Look inward from either border for three narrow, warm uprights
    # separated by two darker panes. Require a lintel and a sill as well.
    for side in (-1,1):
        def inward(a):
            return a[:,:w//4] if side<0 else a[:,::-1][:,:w//4]
        raw=inward(rgb)
        r,g,b=raw.astype(float).transpose(2,0,1)
        trim=(r>135)&(g>74)&(r>b*1.58)&(g>b*1.27)&(r>g*1.13)&(r<g*2.05)&(inward(valid)>0)
        trim[round(.69*h):]=False
        # Center the peaks of thick trim. A flat maximum otherwise puts a
        # mullion at either edge of the stripe depending on the sort order.
        profile=cv2.GaussianBlur(trim.sum(0).astype('float32')[None,:],(0,0),max(1.2,w*.0023))[0]
        cols=_peaks(profile,2,trim.shape[1]-2,.143*h,max(5,round(.012*w)))
        for u in cols:
            ys=np.where(trim[:,u])[0]
            groups=np.split(ys,np.where(np.diff(ys)>max(3,h//72))[0]+1)
            run=max(groups,key=len)
            if len(run)<.27*h:
                continue
            y0,y1=int(run[0]),int(run[-1])
            high=y1-y0
            for v in cols:
                if not .065*high<v-u<.19*high:
                    continue
                far=min(cols,key=lambda q:abs(q-(2*v-u)))
                if abs(far-(2*v-u))>.32*(v-u):
                    continue
                x1,x2=(u+v)//2,(v+far)//2
                # Select bright horizontal bars shared by the two windows.
                bright=trim[:,x1]&trim[:,x2]
                rows=np.where(bright)[0]
                bars=np.split(rows,np.where(np.diff(rows)>max(2,h//140))[0]+1)
                bars=[int(np.median(a)) for a in bars if len(a)>=max(3,h//90)]
                top=next((y for y in bars if y0<=y<y0+high*.22),None)
                if top is None:
                    continue
                bottom=next((y for y in bars if top+.29*high<y<top+.65*high),None)
                if bottom is None:
                    continue
                pad=max(1,(v-u)//5)
                if u<pad or far+pad>=raw.shape[1]:
                    continue
                evidence=[]
                for idx,(gray,mask) in zip(ids,views):
                    G,M=inward(gray),inward(mask)
                    a=slice(top+(bottom-top)//4,bottom-(bottom-top)//4)
                    def tone(x):
                        q=G[a,x-pad:x+pad+1]
                        ok=M[a,x-pad:x+pad+1]
                        return float(np.median(q[ok])) if ok.mean()>.67 else None
                    tones=[tone(x) for x in (u,v,far,x1,x2)]
                    if None in tones:
                        break
                    contrast=min(tones[:3])-np.mean(tones[3:])
                    if contrast<6:
                        break
                    evidence.append(dict(frame=int(idx),contrast=round(float(contrast),1)))
                if len(evidence)!=len(views):
                    continue
                columns=[x if side<0 else w-1-x for x in (u,v,far)]
                px,py=traces[0].T
                select=(px>=min(columns)-2*pad)&(px<=max(columns)+2*pad)&(py>=y0-pad)&(py<=y1+pad)
                if select.sum()<3:
                    continue
                sample=raw[y0:y1,u:far+1][trim[y0:y1,u:far+1]]
                return dict(side=side,columns=columns,rows=[y0,top,bottom,y1],checks=evidence,
                            tracks=int(select.sum()),trim=np.median(sample,axis=0).astype(int).tolist(),
                            bearing=round(float((columns[0]-w/2)/fx),5),
                            span=round(high/fy,5),sill=round((y1-bottom)/high,4),lintel=round((y1-top)/high,4))
    return None


def detect(rgb,valid,gray,mask,traces,ids,fx,fy):
    if min(valid.shape)<128 or len(ids)!=len(gray):
        return None,None
    views=_registered(gray,mask,traces,valid.shape)
    if not views:
        return None,None
    return _boards(views,valid,rgb,traces,ids),_window(views,valid,rgb,traces,ids,fx,fy)
