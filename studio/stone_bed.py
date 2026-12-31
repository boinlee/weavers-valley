"""Recover a low ridge behind a near rock, using both stereo baselines.

A second, farther surface may cross the silhouette without touching it.
Its upper samples constrain a walkable rock bed. Its continuation under
sand, and the slope away from the camera, have to be inferred.
"""


def _ranges(gray, masks, poses, scale, camera, box, distance):
    import cv2
    import numpy as np

    fx,fy=camera['fx'],camera['fy']
    x,y,w,h=box
    height,width=gray[0].shape
    pad=int(np.clip(round(width/240),3,6))
    if x<pad or x+w>width-pad or y<pad or y+h>height-pad or w*h>31000:
        return
    cy,cx=height/2,width/2
    v,u=np.mgrid[y-pad:y+h+pad,x-pad:x+w+pad]
    K=np.array([[fx,0,cx],[0,fy,cy],[0,0,1]],np.float32)
    rays=np.stack([(u-cx)/fx,(v-cy)/fy,np.ones_like(u)],axis=2).astype(np.float32)
    source=gray[0,v,u].astype(np.float32)
    hidden=masks[0,v,u]!=0
    results=[]
    n=75
    inv=np.linspace(.69,1.087,n,dtype=np.float32)/distance
    size=(2*pad+1,)*2
    for plane,mask,pose in zip(gray[1:],masks[1:],poses):
        P=K@np.array(pose['rotation'],np.float32)
        c=scale*np.array(pose['centre'],np.float32)
        projected=rays@P.T
        off=P@c
        scores=[]
        for d in inv:
            q=projected-d*off
            if q[:,:,2].min()<.15:
                return
            uv=q[:,:,:2]/q[:,:,2,None]
            diff=np.minimum(abs(source-cv2.remap(plane,uv,None,cv2.INTER_LINEAR)),40)
            blocked=cv2.remap(mask,uv,None,cv2.INTER_NEAREST,borderValue=1)
            diff[hidden | (blocked!=0)]=50*size[0]**2
            scores.append(cv2.blur(diff,size)[pad:-pad,pad:-pad].copy())
        costs=np.array(scores)
        ids=costs.argmin(0)
        best=costs.min(0)
        second=np.where(abs(np.arange(n)[:,None,None]-ids)>5,costs,np.inf).min(0)
        good=(ids>1)&(ids<n-2)&(best<16)&(second-best>1.05)
        results.append(np.where(good,1/inv[ids],np.nan))
    a,b=results
    keep=abs(a-b)<.03*distance
    return np.where(keep,(a+b)*.5,np.nan),a,b


def _measure_end(item, side, ref, gray, masks, poses, scale):
    import cv2
    import numpy as np

    r=item['relief']
    camera=r['camera']
    fx,fy=camera['fx'],camera['fy']
    h,w=gray[0].shape
    u,v,dx,dy=item['box']
    d=2-item['profile'][-1 if side else 0][1]
    extent=min(round(.94*dx),round(.20*w))
    x=u+dx if side else u-extent
    y=v-round(.62*dy)
    box=x,y,extent,round(1.62*dy)
    result=_ranges(gray,masks,poses,scale,camera,box,d)
    if result is None:
        return
    depth,a,b=result
    height,width=depth.shape
    image=gray[0,y:y+height,x:x+width]
    rgb=ref[y:y+height,x:x+width]
    # Require a farther, connected patch with a darker face than sand.
    # Slender poles and blades do not provide the necessary cross-section.
    limit=min(168,np.percentile(image,87)-13)
    good=(depth>d*1.038)&(depth<d*1.184)
    core=good & (image<limit)
    k=max(3,round(w/210)|1)
    closed=cv2.morphologyEx(core.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((3,k),np.uint8))
    _,labels,stats,_=cv2.connectedComponentsWithStats(closed)
    for i in np.argsort(-stats[1:,4])+1:
        left,top,span,rise,count=map(int,stats[i])
        if count<.055*dx*dy:
            break
        if (span<.25*dx or span>1.08*dx or rise<.29*dy or rise>1.36*dy or
                span<1.45*rise or top<k or (left if side else width-left-span)>.22*dx):
            continue
        support=(labels==i)&core
        if support.sum()<.22*span*rise:
            continue
        # Behind the top of the rock there must be a separate layer.
        # A painted stripe on an unbroken ground plane is insufficient.
        cols=np.flatnonzero(support.sum(0)>=3)
        upper=support.argmax(0)[cols]
        behind=depth[(upper[:,None]-np.arange(k+1,3*k+1)).clip(0),cols[:,None]]
        breaks=(behind>depth[upper,cols,None]+.085*d).sum(1)>=2
        if breaks.sum()<max(9,.24*span) or np.ptp(cols[breaks])<.34*span:
            continue
        rows=[]
        for band in np.array_split(np.arange(left,left+span),int(np.clip(round(span/8),6,16))):
            yy,ii=np.where(support[:,band])
            xx=band[ii]
            if len(yy)<9 or np.ptp(yy)<3 or np.ptp(xx)<2:
                continue
            rim=yy<=np.percentile(yy,36)
            near=np.median(depth[yy[rim],xx[rim]])
            if np.median(abs(depth[yy,xx]-near))>.04*d:
                continue
            ys,xs=yy[rim],xx[rim]
            py=float(np.percentile(ys,18)+y)
            px=float(np.median(xs)+x)
            low=yy>=np.percentile(yy,69)
            colours=[np.median(rgb[yy[sel],xx[sel]],axis=0).round().astype(int).tolist() for sel in (rim,low)]
            dist=[round(float(np.median(q[ys,xs])),4) for q in (a,b)]
            rows.append([round(px,1),round(py,2),*dist,int(len(ys)),*colours[0],*colours[1]])
        # A partly covered end can acquire the depth of a tuft in
        # front. Do not extend a crest across an isolated depth jump.
        for j in (0,-1):
            if len(rows)>5:
                first,other=rows[j],rows[1 if not j else -2]
                if abs(sum(first[2:4])-sum(other[2:4]))>.066*d:
                    rows.pop(j)
        if (len(rows)<5 or len(rows)<.62*round(span/8) or
                rows[-1][0]-rows[0][0]<max(.55*span,.30*dx)):
            continue
        line=np.array(rows)
        z=np.mean(line[:,2:4],axis=1)
        high=camera['eye']-(line[:,1]-h/2)*z/fy
        if (np.ptp(z)>.105*d or np.ptp(high)>.34 or np.min(high)<-.4 or
                np.max(high)>1 or np.max(high)<np.median(r['base'])+.115):
            continue
        return dict(side=side,rows=rows,support=int(support.sum()),breaks=int(breaks.sum()),
                    box=[left+x,top+y,span,rise],frames=r['frames'])


def measure(item, ref, gray, masks, poses, scale):
    import numpy as np
    r=item['relief']
    cam=r['camera']
    if (not r.get('flanks') or cam.get('basis') or len(poses)!=2 or
            len(item.get('box',()))!=4 or min(item['box'][2:])<1 or
            gray.shape!=(3,cam['height'],cam['width']) or masks.shape!=gray.shape or
            ref.shape!=(*gray[0].shape,3) or not 17<=item['box'][3]<=115):
        return
    if any(np.array_equal(gray[i],gray[j]) for i,j in ((0,1),(0,2),(1,2))):
        return
    for end in r['flanks']:
        bed=_measure_end(item,end['side'],ref,gray,masks,poses,scale)
        if bed:
            return bed
