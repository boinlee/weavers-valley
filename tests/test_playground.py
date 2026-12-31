"""Reject uncertain fixed-view fits and exercise mirrored yard footage."""
import copy
import json
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from playground import register,_fence,_stripe


def basic():
    h,w=536,960
    img=np.zeros((h,w),float)
    y,x=np.mgrid[:h,:w]
    img[abs(x-315+.25*y)<5]=62
    bad=np.zeros((h,w),bool)
    stripe=_stripe(img,bad,[290,100,250,260])
    assert stripe and stripe[1]>150 and abs(stripe[2]-10)<=1
    assert not _stripe(img,bad,[290,100,250,100])
    assert not _stripe(img,np.ones_like(bad),[290,100,250,260])
    assert not _stripe(img*.2,bad,[290,100,250,260])
    assert not _stripe(np.full_like(img,44.),bad,[290,100,250,260])
    cam=dict(width=w,height=h,fx=762,fy=762,pitch=.07)
    ids=[0,15,7]
    rows=[164,202,268,292]
    walls=dict(rows=rows,checks=[dict(frame=i,rows=rows[:]) for i in ids],edges=[135,150,166,225,305])
    fit=_fence(walls,cam,ids)
    assert fit and np.all(np.diff(fit['down'])>0)
    assert not _fence(walls,cam,ids[::-1])
    assert not _fence(dict(walls,edges=[101,204]),cam,ids)
    walls['checks'][2]['rows'][2]+=9
    assert not _fence(walls,cam,ids)


def clip(folder):
    g=json.loads((folder/'world.json').read_text())['landscape']
    rgb=cv2.cvtColor(cv2.imread(str(folder/'ref.png')),cv2.COLOR_BGR2RGB)
    with np.load(folder/'views.npz') as src:
        gray,masks,indices=src['gray'],src['masked'],src['indices'].tolist()
    a,b,c=g['deck']['plane'],copy.deepcopy(g['swing']),copy.deepcopy(g['panels'])
    def fit(img=rgb,shots=gray,mask=masks):
        return register(a,b,c,img,shots,mask,indices)
    shape=fit()
    assert shape and shape==g['playground']
    assert sum(bool(o['rows']) for o in shape['members'])>=5
    assert all(o['check']['shared']>=14 for o in shape['members'])
    assert not fit(rgb*0)
    occluded=masks.copy();occluded[2]=1
    assert not fit(mask=occluded)
    assert not fit(shots=gray[:2])
    moved=gray.copy();moved[1]=np.roll(gray[1],19,axis=1)
    assert not fit(shots=moved)
    width=rgb.shape[1]
    tr=b['truss']
    for item in [*b['supports'],*tr['legs'],tr['brace']]:
        item['pixel'][::2]=[width-1-u for u in item['pixel'][::2]]
    for k in ['side','yaw','near']:
        tr[k]*=-1
    for p in tr['projected']:
        p[0]=width-1-p[0]
    c['edges']=[width-1-u for u in reversed(c['edges'])]
    other=fit(rgb[:,::-1],gray[:,:,::-1].copy(),masks[:,:,::-1].copy())
    assert other
    l,r=shape['truss'],other['truss']
    assert r['side']==-1 and r.get('suspension') and r['suspension'][0]
    assert np.allclose([l[k] for k in ['near','yaw','cross']],[-r[k] for k in ['near','yaw','cross']],atol=.005)
    assert abs(r['height']-l['height'])<.005
    print('Repeated fit, colour, masks, camera displacement and reflected frame passed')


if __name__=='__main__':
    basic()
    for folder in sys.argv[1:]:
        clip(Path(folder))
    print('Fixed-camera frame and fence checks passed')
