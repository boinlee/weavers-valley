"""Score both browser meshes against the same painted tubes in unused frames.

Search for actual connected stripes first. Retain only isolated strokes
in the span of each measured member. Use distance to the finite segment
so a beam that stops too early is penalised, even if its direction is right.
"""
import json
from pathlib import Path
import sys
import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from step1_cut import read,letterbox


def distance(points,lines):
    a,b=lines[:,0],lines[:,1]
    along=b-a
    q=points[:,None,:]-a
    t=(q*along).sum(2)/(along*along).sum(1)
    return np.linalg.norm(q-t.clip(0,1)[:,:,None]*along,axis=2)


def compare(job,data):
    world=json.loads((job/'world.json').read_text())
    start,duration=world['film']
    _,frames=read(job/'video.mp4',start,start+duration)
    frames,_=letterbox(frames)
    with np.load(job/'views.npz') as src:
        skip=set(src['indices'].tolist())
        for i,j in enumerate(src['indices']):
            assert np.array_equal(src['gray'][i],cv2.cvtColor(frames[j],cv2.COLOR_BGR2GRAY))
    errors=[]
    seen=set()
    for i,(x,y,u,v) in enumerate(data['source']):
        if not world['landscape']['playground']['members'][i]['rows']:
            continue  # dark, partially hidden upright has no distinct paint band
        along=i<4
        if not along:
            x,y,u,v=y,x,v,u
        points=[]
        for j,image in enumerate(frames):
            if j in skip:
                continue
            # Decode the held-out colours directly, no mask reuse or filling.
            strength=image[:,:,0].astype(float)-image[:,:,2]
            if not along:
                strength=strength.T
            for t in range(round(min(y,v)+3),round(max(y,v)-2),3):
                row=strength[t]
                transitions=np.flatnonzero(np.diff(np.r_[0,row>23,0])).reshape(-1,2)
                centres=[]
                for a,b in transitions:
                    if not 4<=b-a<=15 or a==0 or b==len(row) or row[a:b].max()<32:
                        continue
                    mid=(a+b-1)*.5
                    if abs(mid-x-(t-y)*(u-x)/(v-y))<19:
                        centres.append(mid)
                if len(centres)!=1:
                    continue
                seen.add(j)
                points.append([centres[0],t] if along else [t,centres[0]])
        lines=np.array([data[k]['lines'][i] for k in ('before','after')])
        assert len(points)>100,(i,len(points))
        residual=distance(np.array(points),lines)
        print(i,len(points),'mean',residual.mean(0).round(3),'p90',np.percentile(residual,90,axis=0).round(3))
        errors.extend(residual)
    e=np.array(errors)
    print('frames',len(seen),'samples',len(e),'mean',e.mean(0).round(3),
          'median',np.median(e,0).round(3),'p90',np.percentile(e,90,axis=0).round(3))
    assert len(seen)==13 and len(e)>1500 and e[:,1].mean()<2.5 and e[:,1].mean()<.24*e[:,0].mean()


if __name__=='__main__':
    compare(Path(sys.argv[1]),json.loads(Path(sys.argv[2]).read_text()))
