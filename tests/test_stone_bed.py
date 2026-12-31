"""Two depth discontinuities rendered analytically. No user media."""
from pathlib import Path
import sys
import unittest

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from stone_bed import measure


def fixture(side=0,continuous=False):
    w,h,f=800,450,620
    Z=8.0
    d=Z*1.11
    direction=1 if not side else -1
    item=dict(box=[465 if not side else 255,286,80,28],profile=[[1,2-Z]]*9,
              relief=dict(camera=dict(fx=f,fy=f,width=w,height=h,eye=1.3),
                          flanks=[dict(side=side)],frames=[0,12,6],base=[.08]*9))
    images=[]
    poses=[]
    y,x=np.mgrid[:h,:w].astype(np.float32)
    noise=np.random.default_rng(6).normal(0,29,(h,w)).astype(np.float32)
    noise=cv2.GaussianBlur(noise,(3,3),.58)
    for c in (0,.91,.50):
        if c:
            poses.append(dict(rotation=np.eye(3).tolist(),centre=[direction*c,0,0]))
        u=x if not side else w-1-x
        at=u+f*c/d
        depth=d if continuous else 11.2
        back=u+f*c/depth
        image=np.where((at>396)&(at<461)&(y>281)&(y<304),
                       116+cv2.remap(noise,at,y,cv2.INTER_LINEAR),
                       205+cv2.remap(noise,back,y,cv2.INTER_LINEAR))
        images.append(image.clip(0,255).astype(np.uint8))
    gray=np.array(images)
    return item,cv2.cvtColor(gray[0],cv2.COLOR_GRAY2RGB),gray,np.zeros_like(gray),poses,1.


class Bed(unittest.TestCase):
    def test_depth_and_direction(self):
        for side in (0,1):
            bed=measure(*fixture(side))
            self.assertTrue(bed)
            self.assertEqual(bed['side'],side)
            self.assertGreaterEqual(len(bed['rows']),5)
            for row in bed['rows']:
                self.assertLess(abs(.5*(row[2]+row[3])-8.88),.18)

    def test_rejects_paint_occlusion_and_duplicates(self):
        self.assertIsNone(measure(*fixture(continuous=True)))
        sample=fixture()
        sample[3][2].fill(1)
        self.assertIsNone(measure(*sample))
        sample[3].fill(0)
        sample[2][1]=sample[2][2]
        self.assertIsNone(measure(*sample))


if __name__=='__main__':
    unittest.main()
