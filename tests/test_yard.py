"""Synthetic camera pan, reflected window, missing frames and false positives."""
from pathlib import Path
import sys
import json
import cv2
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from yard import detect


def fixture(mirror=False,boards=True):
    h,w=540,960
    rgb=np.full((h,w,3),(144,173,187),'uint8')
    rgb[293:]=(70,93,42)
    rgb[164:293]=(94,80,87)
    if boards:
        for x in range(120,940,18):
            rgb[164:293,x:x+3]=(69,55,58)
    rgb[199:206]=(63,51,52)
    rgb[265:272]=(66,52,54)
    rgb[293:303]=(42,39,35)
    rgb[96:309,:108]=(80,62,52)
    for x in [58,79,100]:
        rgb[104:307,x-4:x+5]=(201,128,57)
    rgb[110:125,55:104]=(208,148,61)
    rgb[210:222,55:104]=(208,148,61)
    if mirror:
        rgb=rgb[:,::-1].copy()
    gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
    p=np.mgrid[12:w-12:12,23:h-23:13].reshape(2,-1).T.astype('float32')
    frames=[gray];tracks=[]
    for dx,dy in [(9,2),(-10,-3)]:
        frames.append(cv2.warpAffine(gray,np.float32([[1,0,dx],[0,1,dy]]),(w,h)))
        tracks.append(p+np.float32([dx,dy]))
    return rgb,np.ones_like(gray),np.array(frames),np.zeros((3,h,w),'uint8'),[p,tracks],[1,14,8],762,762


def run():
    a=detect(*fixture())
    b=detect(*fixture(mirror=True))
    assert a[0] and b[0] and len(a[0]['edges'])>=18
    assert a[1] and b[1] and a[1]['side']==-b[1]['side']
    assert abs(a[1]['bearing']+b[1]['bearing'])<.012
    assert all(abs(u-v)<.025 for u,v in zip(a[0]['rails'],[.19,.70]))
    assert len(a[0]['checks'])==len(a[1]['checks'])==3
    json.dumps(a,allow_nan=False)
    assert detect(*fixture(boards=False))[0] is None
    f=fixture()
    f[3][2,:,:155]=255
    assert detect(*f)[1] is None
    f=fixture()
    f[2][1]=85
    assert detect(*f)==(None,None)
    f=fixture()
    f[1][:,:170]=0
    assert detect(*f)[1] is None
    f=fixture()
    f[4][1].pop()
    assert detect(*f)==(None,None)
    print('Board lines and pane geometry survived a pan and reflection. Flat, masked or unsupported views rejected.')


if __name__=='__main__':
    run()
