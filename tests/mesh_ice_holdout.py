"""Reproject browser geometry into six unseen frames of the lake video.

Estimate camera motion on the ground only. Read the fruit centres directly
from each colour frame, without optical flow or height predictions.
"""
import json
from pathlib import Path
import sys

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment, least_squares


def fruit(frame):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    hue, sat, val = cv2.split(hsv)
    red = ((hue < 8) | (hue > 170)) & (sat > 105) & (val > 52)
    n, _, stats, centres = cv2.connectedComponentsWithStats(red.astype('uint8'))
    good = [i for i in range(1, n) if 18 < stats[i,4] < 130 and
            570 < centres[i,0] < 695 and 378 < centres[i,1] < 502]
    assert len(good)==8, centres[good]
    return centres[good]


def fit_camera(ref, gray, mask, camera):
    # Different features, robust loss and support window than the builder.
    valid = (mask==0).astype('uint8')
    valid[:373] = 0
    valid[389:,565:699] = 0
    p = cv2.goodFeaturesToTrack(ref, 2400, .001, 4, mask=valid, blockSize=5)
    q, ok, _ = cv2.calcOpticalFlowPyrLK(ref, gray, p, None, winSize=(19, 19))
    back, rev, _ = cv2.calcOpticalFlowPyrLK(gray, ref, q, None, winSize=(19, 19))
    valid = ((ok & rev).ravel()>0) & (np.linalg.norm(p-back, axis=2).ravel()<.55)
    v = p[valid,0,1]-camera['height']/2
    dy = (p-q)[valid,0,1]
    assert len(v)>100
    a, b = least_squares(lambda k: k[0]*v+k[1]-dy,[.07,-2.],
                         loss='soft_l1', f_scale=.45).x
    return a*camera['fy']*(camera['eye']+.044), b


def project(pts, camera, scale, shift):
    x,y,z = np.asarray(pts).T
    u = camera['width']/2+camera['fx']*x/(2-z)
    v = camera['height']/2+camera['fy']*(camera['eye']-y)/(2-z)
    return np.column_stack([u,v-(scale/(2-z)+shift)])


def run(job, report):
    camera=json.loads((job/'world.json').read_text())['landscape']['vertical']['camera']
    with np.load(job/'views.npz') as data:
        ids, ref, mask=data['indices'].tolist(), data['gray'][0], data['masked'].max(0)
    held=[2,4,6,10,12,15]
    assert set(ids).isdisjoint(held)
    cap=cv2.VideoCapture(str(job/'video.mp4'))
    assert cap.get(cv2.CAP_PROP_FPS)==24
    errors, ground, shifts = [], [], []
    # Project each survey cell once. Compare a separate ground track
    # against both browser meshes and an entirely level ice plane.
    cells=np.array(report['measured'])
    foot=project(cells[:,[0,4,2]],camera,0,0).astype('float32')
    depths=2-np.asarray(report['centres'])[:,2]
    try:
        for i in range(held[-1]*2+1):
            ok, frame=cap.read()
            assert ok
            if i==0:
                first=fruit(frame)
                uv=project(report['centres'],camera,0,0)
                first=first[linear_sum_assignment(np.linalg.norm(uv[:,None]-first[None,:],axis=2))[1]]
            if i%2 or i//2 not in held:
                continue
            frame=frame[:camera['height'], :camera['width']]
            measured=fruit(frame)
            gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
            model=fit_camera(ref,gray,mask,camera)
            pair=[]
            for key in ['legacy','centres']:
                predicted=project(report[key],camera,*model)
                dist=np.linalg.norm(predicted[:,None,:]-measured[None,:,:],axis=2)
                pair.append(dist[linear_sum_assignment(dist)])
            # Is the extra difference in depth among berries resolved?
            # Compare image motion alone to a shared-distance estimate.
            ordered=measured[linear_sum_assignment(dist)[1]]
            dy=first[:,1]-ordered[:,1]
            scale,offset=model
            shifts.append([abs(dy-scale/depths.mean()-offset),abs(dy-scale/depths-offset)])
            q,ok,_=cv2.calcOpticalFlowPyrLK(ref,gray,foot,None,winSize=(29,29))
            back,rev,_=cv2.calcOpticalFlowPyrLK(gray,ref,q,None,winSize=(29,29))
            delta=foot[:,1]-q[:,1]-offset
            good=(ok&rev).ravel().astype(bool)&(np.linalg.norm(back-foot,axis=1)<.55)&(abs(delta)>1)
            height=camera['eye']-(foot[good,1]-camera['height']/2)*scale/(camera['fy']*delta[good])
            ground.append(np.stack([abs(height-cells[good,3]),abs(height-cells[good,1]),abs(height+.044)]))
            e=np.array(pair)
            print('frame', i//2,'scale/offset',np.round(model,3),'MAE',e.mean(1).round(3))
            errors.append(e)
    finally:
        cap.release()
    a=np.concatenate(errors,axis=1)
    print('points',a.shape[1],'mean',a.mean(1).round(3),'max',a.max(1).round(3))
    h=np.concatenate(ground,axis=1)
    print('ground',h.shape[1],'previous, fitted, level',h.mean(1).round(5))
    print('tip motion in pixels, shared and individual depth',np.array(shifts).mean((0,2)).round(4))
    assert h.shape[1]>110 and h[1].mean()<min(.035,h[0].mean()*.5,h[2].mean()*.8)
    assert a.shape==(2,48) and a[1].mean()<1. and a[1].max()<2.
    assert all(e[1].mean()<.15*e[0].mean() for e in errors)


if __name__=='__main__':
    run(Path(sys.argv[1]),json.loads(Path(sys.argv[2]).read_text()))
