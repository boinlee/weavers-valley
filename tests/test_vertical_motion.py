"""Camera controls for the local ice model, plus an optional real video."""
import base64
import json
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from vertical_motion import _calibrate, _snow
from landform import build


def scene():
    rng=np.random.default_rng(734)
    p=rng.uniform([16.,22.],[944.,525.],(1750,2)).astype('float32')
    u,v=p.T
    # Broad, gently varied floor in front of a fence and a distant skyline.
    y=-.044+.025*np.sin(u*.044)
    depth=np.where(v>353,(1.3-y)*760/np.maximum(v-268,1.),np.where(v>212,10.,46.))
    ones=np.ones(len(p),bool)
    def camera(scale,offset):
        q=p.copy()
        q[:,1]-=scale/depth+offset
        return q
    def fit(q,r,prior=depth,floor=ones):
        return _calibrate(p,[q,r],prior,(536,960),760.,1.3,floor)
    for direction in [1,-1]:
        q,r=camera(direction*84,-1.),camera(direction*58,.7)
        params,dist,good=fit(q,r)
        err=abs(dist[good]/depth[good]-1)
        print('direction',direction,'number',good.sum(),'p95',np.percentile(err,95))
        assert good.sum()>400 and np.percentile(err,95)<.02
        assert fit(q,q) is None
        assert fit(q,r,np.roll(depth,79)) is None
        assert fit(q,r,floor=u<380) is None
        assert fit(q,r+[4.,0.]) is None
    assert fit(p,p) is None
    assert fit(p+[0.,12.],p+[0.,-9.]) is None
    center=np.float32([480,268])
    assert fit((p-center)*1.04+center,(p-center)*.93+center) is None
    # A tilt is a single homography even if the lower rows move faster.
    k=np.array([[760,0,480],[0,760,268],[0,0,1.]])
    def tilt(t):
        R=cv2.Rodrigues(np.float64([t,0,0]))[0]
        return cv2.perspectiveTransform(p[:,None],k@R@np.linalg.inv(k))[:,0]
    assert fit(tilt(.037),tilt(-.021)) is None
    assert fit(p+[0.,12.],camera(80,-1.)) is None
    print('static, repeated, tilt, pan, zoom, narrow foreground and invalid prior rejected')


def clip(job):
    world=json.loads((job/'world.json').read_text())
    camera=json.loads((job/'scene/camera.json').read_text())
    data=build(job,world,camera)
    report=data['vertical']
    film=report['snow']
    assert report==world['landscape']['vertical']
    assert len([s for s in data['survey'] if s[6]==4])==report['checked']>=16
    assert len(data['accents'][0]['tips'])==8 and len(data['accents'][0]['pixels'])==9
    assert data['rail']['method']=='tracked' and data['frames']==[0,17,8]
    packed=np.frombuffer(base64.b64decode(film['bits']),'uint8')
    samples=np.column_stack((packed&15,packed>>4)).reshape(film['height'],film['width'])
    assert np.count_nonzero(samples)==film['samples']
    assert all((samples==n).sum()>150 for n in [0,1,15])
    with np.load(job/'views.npz') as views:
        gray,mask=views['gray'],views['masked']
    visible=cv2.resize((mask[0,film['top']:] == 0).astype('float32'),
                       (film['width'],film['height']),interpolation=cv2.INTER_AREA)
    assert not np.any(samples[visible<.7])
    rgb=cv2.cvtColor(cv2.imread(str(job/'scene/image.png')),cv2.COLOR_BGR2RGB)
    blocked=mask.copy()
    blocked[1]=1
    assert _snow(rgb,gray,blocked,np.ones_like(gray[0]),report['models'],camera['focal_px'],1.3) is None
    print('ice',report['checked'],'height cells,',film['samples'],'coverage samples, masks respected')


if __name__=='__main__':
    scene()
    if len(sys.argv)>1:
        clip(Path(sys.argv[1]))
