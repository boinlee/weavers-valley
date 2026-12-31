"""Known stems and relative ranges with translated or occluded views."""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from grove import fit
from crown import measure


def run():
    h,w,f=360,640,508
    frame=dict(eye=1.3,basis=np.eye(3).tolist())
    rgb=np.full((h,w,3),[168,207,246],'uint8')
    rgb[180:]=[102,160,58]
    depth=np.full((h,w),161.,'float32')
    roots=[(385,181,5,22),(465,178,7,20),(559,183,5,19)]
    for x,y,r,d in roots:
        cv2.ellipse(rgb,(x,104),(45,48),0,0,360,(28,100,76),-1)
        cv2.rectangle(rgb,(x-r,y-41),(x+r,y-1),(24,54,64),-1)
        depth[y-48:y+4,x-r-2:x+r+3]=d
    gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
    offsets=np.array([(0,0),(11,4),(-8,-3)])
    images=np.stack([np.roll(gray,(v,u),(0,1)) for u,v in offsets])
    masks=np.zeros_like(images)
    points=np.array([(x+u,y+v) for x,y,_,_ in roots for u in (-11,-5,5,11) for v in (-14,0,9)],'float32')
    tracks=[points,[points+delta for delta in offsets[1:]]]

    def detect(gray=images,mask=masks,flow=tracks,far=depth,frames=(0,8,15)):
        return fit(rgb,np.ones_like(gray[0]),gray,mask,flow,frames,f,f,frame,far)

    trees=detect()
    print('stems',[(t['u'],t['base'],t['z'],len(t['profile'])) for t in trees])
    assert len(trees)==3 and json.loads(json.dumps(trees))==trees
    for t,(x,y,r,d) in zip(trees,roots):
        assert abs(t['u']-x)<2 and abs(t['base']-y)<3
        assert len(t['profile'])>=4 and len(t['crown'])>=3
        assert len(t['checks'])==2 and max(c['errorPx'] for c in t['checks'])<2
        assert abs(t['relativeDepth']-d/20)<1e-5
        assert abs(t['x']/(2-t['z'])*f+w/2-x)<2
        # Verify the margins against the original ellipses, including
        # sub-window displacement in both independently translated views.
        fitted=t['envelope']
        assert len(fitted['upper'])>=3 and len(fitted['lower'])>=2
        for name,sign in (('upper',-1),('lower',1)):
            for column,row,height,*shifts in fitted[name]:
                expected=104+sign*48*np.sqrt(1-((column-x)/45)**2)
                assert abs(row-expected)<3 and shifts==[11,4,-8,-3]
                assert abs(height-(t['base']-row)*(2-t['z'])/f)<.0002
    # Even with an intact foot, the two other images must support the
    # foliage. Losing only one edge keeps the trunk and its old fallback.
    for i in range(3):
        for a,b in [(10,105),(114,155)]:
            missing=masks.copy()
            dx,dy=offsets[i]
            missing[i,a+dy:b+dy,426+dx:505+dx]=255
            rows=detect(mask=missing)
            assert len(rows)==3 and 'envelope' not in rows[1]
            assert all('envelope' in rows[j] for j in (0,2))
    stems=[{k:v for k,v in tree.items() if k!='envelope'} for tree in trees]
    def contours(rows=stems,ids=(0,8,15)):
        return measure(rows,images,masks==0,ids,frame,f,f)
    assert contours()=={t['u']:t['envelope'] for t in trees}
    assert not contours(ids=(0,15,8)) and not contours(ids=(0,8,8))
    for key in ('x','rise','z','px'):
        assert not contours([dict(t,**{key:t[key]+.05}) for t in stems])
    changed=images.copy()
    changed[2,5:105,:]=148
    bare=detect(gray=changed)
    assert len(bare)==3 and not any('envelope' in t for t in bare)
    blocked=masks.copy()
    blocked[2,:,430:490]=255
    assert [t['u'] for t in detect(mask=blocked)]==[trees[0]['u'],trees[2]['u']]
    assert detect(mask=np.ones_like(masks))==[]
    assert detect(far=np.full_like(depth,161.))==[]
    assert detect(flow=[])==[] and detect(frames=(2,8,2))==[]
    ghost=images.copy()
    ghost[2]=np.roll(ghost[2],18,axis=1)
    assert detect(gray=ghost)==[]
    ghost[2]=ghost[0]
    assert detect(gray=ghost)==[]
    ghost[2]=0
    assert detect(gray=ghost)==[]
    print('range order, bearing, third view, masking, repeated frames and rejected depth passed')


if __name__=='__main__':
    run()
