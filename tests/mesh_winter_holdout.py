"""Compare frozen reference-camera samples on views not used for colour.

Estimate two separate 2D registrations per view. Do not reselect pixels
by colour on the holdout frames. This measures regional medians, not shape.
"""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from step1_cut import read,letterbox


def register(first,current,ground):
    h,w=first.shape
    v,u=np.mgrid[:h,:w]
    clear=((v>.68*h) if ground else (v<.38*h)) & ((u<.23*w)|(u>.45*w))
    seeds=cv2.goodFeaturesToTrack(first,1000,.001,5,mask=clear.astype('uint8'))
    new,ok,_=cv2.calcOpticalFlowPyrLK(first,current,seeds,None)
    back,valid,_=cv2.calcOpticalFlowPyrLK(current,first,new,None)
    keep=(ok*valid).ravel().astype(bool) & (np.linalg.norm(back-seeds,axis=2).ravel()<.8)
    motion,inliers=cv2.estimateAffinePartial2D(seeds[keep],new[keep],ransacReprojThreshold=1.7)
    assert motion is not None and inliers.sum()>=12 and .8<np.linalg.det(motion[:,:2])<1.2
    return motion


def compare(job,before,after):
    data=json.loads((job/'world.json').read_text())
    start,duration=data['film']
    _,images=read(job/'video.mp4',start,start+duration)
    images,_=letterbox(images)
    selected=data['landscape']['winter']['frames']
    ref=cv2.cvtColor(images[selected[0]],cv2.COLOR_BGR2GRAY)
    h,w=ref.shape
    assert (w,h)==(960,536)
    zones=['ice','snow','sky','shadow','caps']
    values={name:[] for name in zones}
    for i,im in enumerate(images):
        if i in selected:
            continue
        gray=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY)
        for ground in [True,False]:
            mat=register(ref,gray,ground)
            aligned=cv2.warpAffine(im,mat,(w,h),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
            rgb=aligned.reshape(-1,3)[:,::-1]
            for name in zones[:2] if ground else zones[2:]:
                ids=after[name]['indices']
                assert ids==before[name]['indices']
                region=rgb[ids]
                seen=region[np.any(region,axis=1)]
                assert len(seen)>.83*len(ids)
                values[name].append(np.median(seen,axis=0))
    for name,medians in values.items():
        assert len(medians)==15
        new=np.array(medians)
        predictions=np.array([before[name]['mesh'],after[name]['mesh']])
        delta=np.abs(new[:,None]-predictions).mean(2)
        print(name,len(medians),'median',np.median(new,axis=0),'MAE',delta.mean(0).round(2),'max',delta.max(0).round(2))
        assert delta[:,1].mean()<delta[:,0].mean() and delta[:,1].mean()<9


if __name__=='__main__':
    compare(Path(sys.argv[1]),*[json.loads(Path(f).read_text()) for f in sys.argv[2:]])
