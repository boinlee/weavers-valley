"""Project a known tilted face in three cameras. Never use recorded footage."""
import copy
from pathlib import Path
import sys
import unittest

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from rock_flank import candidate, measure


def fixture(mirror=False):
    w,h=640,360
    focal=520.
    depth=6.5
    eye,foot,height=1.3,.12,.42
    direction=-1 if mirror else 1
    mid=direction*1.72
    x=np.linspace(mid-.78,mid+.78,10)
    ends=[(.032,-.015),(-.033,.011)]
    profile=[[a,2-depth,height,80,60,50,95,70,65] for a in x]
    camera=dict(width=w,height=h,fx=focal,fy=focal,eye=eye)
    r=dict(base=[foot]*10,frames=[1,11,6],camera=camera,cap=[[0]*7 for _ in profile])
    item=dict(profile=profile,relief=r)
    v,u=np.mgrid[:h,:w]
    s=(eye-foot-(v-h/2)*depth/focal)/height
    images=[]
    poses=[]
    for i,b in enumerate((0,.95,.48)):
        centre=direction*b
        if i:
            poses.append(dict(rotation=np.eye(3).tolist(),centre=[centre,0,0]))
        p=(u-w/2)*depth/focal+centre
        left=x[0]+ends[0][0]*(1-s)+ends[0][1]*s
        right=x[-1]+ends[1][0]*(1-s)+ends[1][1]*s
        # Integrate one pixel of coverage before applying the lens blur.
        cover=np.clip(.5+np.minimum(p-left,right-p)*focal/depth,0,1)
        cover[(s<0)|(s>1)]=0
        brightness=200-114*cover
        brightness+=np.sin(.07*u+.12*v+i)*5
        if i==1:
            brightness[(s>.44)&(s<.55)]=112
        images.append(cv2.GaussianBlur(brightness,(5,5),.88).round().astype(np.uint8))
    return item,np.stack(images),np.zeros((3,h,w),np.uint8),poses,1.,ends


class FlankTest(unittest.TestCase):
    def test_lean_and_occlusion(self):
        for mirror in (False,True):
            *args,expected=fixture(mirror)
            result=measure(*args)
            self.assertEqual(len(result),2)
            for edge,offsets in zip(result,expected):
                np.testing.assert_allclose(edge['offsets'],offsets,atol=.004)
                self.assertLess(edge['views'][1][1],edge['views'][0][1])
                self.assertEqual([v[0] for v in edge['views']],[1,11,6])

    def test_both_baselines_required(self):
        rock,images,mask,poses,scale,_=fixture()
        for repeated in ([poses[0]]*2,poses[:1],poses[::-1]):
            self.assertFalse(measure(rock,images,mask,repeated,scale))
        for index in range(3):
            block=mask.copy()
            block[index]=1
            self.assertFalse(measure(rock,images,block,poses,scale))
        images[1]=images[0]
        self.assertFalse(measure(rock,images,mask,poses,scale))

    def test_missing_end_and_invalid_calibration(self):
        rock,images,mask,poses,scale,_=fixture()
        mask[1,:,:390]=1
        self.assertEqual([v['side'] for v in measure(rock,images,mask,poses,scale)],[1])
        mask.fill(0)
        bad=copy.deepcopy(poses)
        bad[1]['rotation'][0][0]=.7
        self.assertFalse(measure(rock,images,mask,bad,scale))
        images[2]=255-images[2]
        self.assertFalse(measure(rock,images,mask,poses,scale))
        info=dict(outcrops=[rock],frames=[1,11,6])
        self.assertTrue(candidate(info))
        rock['relief']['flankVersion']=1
        self.assertFalse(candidate(info))


if __name__=='__main__':
    unittest.main()
