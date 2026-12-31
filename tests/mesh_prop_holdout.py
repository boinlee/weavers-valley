"""Compare the rendered mesh to 24 Hz frame times not used by the 12 Hz fit."""
import json
from pathlib import Path
import sys
import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from step1_cut import play, letterbox


def lookup(mesh, points, center, unit):
    """Barycentric motion on the projected frontmost triangle at each corner."""
    v=np.array(mesh['rest']).reshape(-1,3)
    tri=np.array(mesh['tri']).reshape(-1,3)
    delta=np.array(mesh['deltas']).reshape(31,-1,2)*1e-5/[unit,-unit]
    loc=v[:,:2]/[unit,-unit]+center
    a,b,c=loc[tri].transpose(1,0,2)
    def cross(x,y):
        return x[:,0]*y[:,1]-x[:,1]*y[:,0]
    out=np.full((31,len(points),2),np.nan)
    with np.errstate(invalid='ignore', divide='ignore'):
        den=cross(b-a,c-a)
        for i,p in enumerate(points):
            u=cross(p-a,c-a)/den
            t=cross(b-a,p-a)/den
            weights=np.column_stack([1-u-t,u,t])
            z=(v[tri,2]*weights).sum(axis=1)
            z[~(weights>=0).all(axis=1)]=-np.inf
            k=z.argmax()
            if z[k]>0:
                out[:,i]=(delta[:,tri[k],:]*weights[k,:,None]).sum(axis=1)
    return out


def exercise(job, result):
    scene=json.loads((job/'world.json').read_text())
    start,length=scene['film']
    frames=[];times=[]
    for t,get in play(job/'video.mp4',start,start+length-.0001):
        frames.append(get());times.append(t)
    assert len(times)==31 and np.max(abs((np.array(times)-start)*24-np.arange(31)))<.001
    gray=[cv2.cvtColor(f,cv2.COLOR_BGR2GRAY) for f in letterbox(frames)[0]]
    with np.load(job/'views.npz') as saved:
        assert all(np.array_equal(gray[2*i],f) for i,f in zip(saved['indices'],saved['gray']))
    obj=scene['landscape']['objects'][0]
    x,y,w,h=obj['box']
    focal=json.loads((job/'scene/camera.json').read_text())['focal_px']
    unit=(2-obj['z'])/focal
    center=[x+(w-1)*.5,y+h-1]
    roi=np.zeros_like(gray[0]);roi[y:y+h,x:x+w]=1
    pts=cv2.goodFeaturesToTrack(gray[0],400,.0003,3,mask=roi,blockSize=5)[:,0]
    old,new=[lookup(mesh,pts,center,unit) for mesh in result]
    both=np.isfinite(old[0,:,0]) & np.isfinite(new[0,:,0])
    assert both.sum()>=28
    errors=[];sizes=[]
    for i in range(1,31,2):
        p=pts[both]
        args=dict(winSize=(21,21),maxLevel=3)
        q,ok,e=cv2.calcOpticalFlowPyrLK(gray[0],gray[i],p,None,**args)
        a,rev,_=cv2.calcOpticalFlowPyrLK(gray[i],gray[0],q,None,**args)
        keep=(np.linalg.norm(a-p,axis=1)<.85)&(e[:,0]<21)&(ok[:,0]>0)&(rev[:,0]>0)
        values=np.column_stack([np.linalg.norm(q-p-pred[i,both],axis=1) for pred in (old,new)])[keep]
        sizes.append(len(values));errors.extend(values)
        print('frame',i,len(values),'mean pixels',values.mean(axis=0).round(3))
    errors=np.array(errors)
    avg=errors.mean(axis=0)
    print('pairs',len(errors),'mean',avg.round(3),'median',np.median(errors,axis=0).round(3),
          'p90',np.percentile(errors,90,axis=0).round(3),'reduction',round(float(1-avg[1]/avg[0]),3))
    assert min(sizes)>=8 and avg[1]<.72*avg[0]


if __name__=='__main__':
    exercise(Path(sys.argv[1]),json.loads(Path(sys.argv[2]).read_text()))
