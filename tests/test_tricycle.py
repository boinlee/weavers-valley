"""Synthetic tricycle landmarks, mirrored views and missing evidence."""
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'studio'))
from tricycle import detect


def fixture(mirror=False):
    h,w = 540,960
    image = np.full((h,w,3),(60,73,29),'uint8')
    cv2.ellipse(image,(108,398),(10,25),5,0,360,(57,85,120),-1)
    cv2.ellipse(image,(108,398),(4,13),5,0,360,(196,95,49),-1)
    cv2.ellipse(image,(197,334),(15,7),0,0,360,(187,78,145),-1)
    cv2.line(image,(144,365),(188,368),(201,66,118),7)
    cv2.line(image,(204,312),(249,316),(252,244,215),6)
    depth = np.full((h,w),8.85,'float32')
    valid = np.ones((h,w),'uint8')
    pts = np.mgrid[95:229:6,325:428:6].reshape(2,-1).T.astype('float32')
    if mirror:
        image = image[:,::-1].copy()
        pts[:,0] = w-1-pts[:,0]
    traces = [pts,[pts+[7.,1.],pts-[4.,0.]]]
    return image,valid,depth,traces


def check(image,valid,depth,traces):
    return detect(image,valid,depth,762.,762.,dict(edge=432,far=-3.32),None,traces,[3,9,0])


def run():
    a = check(*fixture())
    b = check(*fixture(True))
    assert a and b and a['tracks']>=11
    assert abs(a['yaw']+b['yaw'])<.05 and abs(a['x']+b['x'])<.02
    assert abs(a['z']-b['z'])<.02 and abs(a['radius']-.295)<.025
    assert a['reprojection']<10 and a['checks'][0]['error']==0
    image,valid,depth,traces = fixture()
    for x,y,w,h in [(82,360,48,70),(137,355,57,23),(170,322,48,23),(190,300,75,20)]:
        masked = valid.copy()
        masked[y:y+h,x:x+w] = 0
        assert not check(image,masked,depth,traces)
    assert not check(image,valid,depth,[])
    assert not check(image,valid,depth,[traces[0],traces[1][:1]])
    other = depth.copy()
    other[320:350] = 4.2
    assert not check(image,valid,other,traces)
    # An independently moving seat must not be joined to the wheel.
    traces[1][0][traces[0][:,1]<351,1]+=12
    assert not check(image,valid,depth,traces)
    print('Tricycle pose, reflection, masks, depth discontinuity and independent movement passed')


if __name__=='__main__':
    run()
