"""Two openings of known size seen through a thick, tilted frame."""
from pathlib import Path
import json
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from panes import measure


def fixture():
    h,w = 536,960
    camera = dict(width=w,height=h,fx=760,fy=760,eye=.18,pitch=.062)
    wall = dict(side=-1, x=-1.16, rise=.02, depths=[2.12,2.23,2.34], sill=.24, lintel=.545)
    window = dict(side=-1, columns=[60,81,100], rows=[54,76,185,266])
    shifts = [11.,5.7]
    center, thickness = 2.23, .015
    edges = np.array([2.13,center-thickness/2,center+thickness/2,2.33])
    bottom, top, tilt = .276,.526,.086
    cp, sp = np.cos(camera['pitch']),np.sin(camera['pitch'])
    v,u = np.mgrid[0:h,0:160]
    r = (v-h/2)/camera['fy']
    images = []
    for shift in [0,*shifts]:
        masks = []
        for face in [-.5,.5]:
            optical = (abs(wall['x'])*760+shift+face*thickness*760)/(w/2-u)
            along = optical*(cp-sp*r)
            y = camera['eye']-wall['rise']-optical*(sp+cp*r)
            d = along-tilt*(y-(bottom+top)/2)
            gap = ((edges[0]<d)&(d<edges[1]))|((edges[2]<d)&(d<edges[3]))
            masks.append(gap & (bottom<y) & (y<top))
        plane = np.full((h,w),146,'uint8')
        plane[:,:160][masks[0]&masks[1]] = 73
        images.append(cv2.GaussianBlur(plane,(5,5),.88))
    gray = np.stack(images)
    return (gray,np.zeros_like(gray),camera,wall,window,shifts), (edges,bottom,top,tilt,thickness)


def run():
    args,(edges,bottom,top,tilt,thickness) = fixture()
    gray,mask,camera,wall,window,shifts = args
    result = measure(*args)
    assert result
    assert np.max(abs(edges-result['edges'])) < .004
    assert abs(result['thickness']-thickness) < .003
    assert abs(result['bottom']-bottom) < .005 and abs(result['top']-top) < .005
    assert abs(result['tilt']-tilt) < .035
    assert json.loads(json.dumps(result,allow_nan=False)) == result
    mirror = dict(window,columns=[camera['width']-u for u in window['columns']],side=1)
    # The pinhole principal point is width/2, one pixel past the
    # array midpoint after a plain reversal. Reflect about the lens.
    right = measure(np.roll(gray[:,:,::-1],1,axis=2),mask,camera,dict(wall,x=-wall['x'],side=1),mirror,-np.array(shifts))
    assert right and np.max(abs(edges-right['edges'])) < .004
    assert not measure(gray,mask,camera,wall,window,[0,0])
    assert not measure(gray,mask,camera,wall,window,shifts[::-1])
    assert not measure(gray,mask,camera,dict(wall,x=-1.35),window,shifts)
    for i in range(3):
        altered = gray.copy()
        altered[i] = gray[(i+1)%3]
        assert not measure(altered,*args[1:])
        altered[i] = 150
        assert not measure(altered,*args[1:])
        for y in (80,126,169):
            hidden = mask.copy()
            hidden[i,y-4:y+4,61:70] = 1
            assert not measure(gray,hidden,*args[2:])
    print('Two sides, depth, thickness, tilt, masked edges, duplicate and stale baselines passed.')


if __name__=='__main__':
    run()
