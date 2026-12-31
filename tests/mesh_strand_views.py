"""Check projected browser wires in six frames never used for fitting.

Run mesh_multiview_sweep.py with WIRE_HOLDOUT, then mesh_strand_fit.cjs
with WIRE_SAMPLES. The search window is symmetric between both predictions.
Do not transfer fitted heights or wire tracks from the extra camera runs.
"""
import json
from pathlib import Path
import sys
import cv2
import numpy as np


def project(line, camera, eye, width, height):
    pose = camera['pose']
    points = line*np.array([1,-1,-1])+np.array([0,eye,2])
    origin = np.array(pose['centre'])*camera['scale']
    local = (points-origin)@np.asarray(pose['rotation']).T
    return local[:,:2]/local[:,2:]*[camera['fx'],camera['fy']]+[width/2,height/2]


def distances(gray, blocked, paths):
    """Find the local wire minimum using the same pixels for both meshes."""
    a, b = paths
    lo = max(a[:,0].min(),b[:,0].min(),4)
    hi = min(a[:,0].max(),b[:,0].max(),gray.shape[1]-5)
    x = np.arange(np.ceil(lo),hi)
    if len(x)<5:
        return
    def interp(q):
        if q[0,0]>q[-1,0]:
            q = q[::-1]
        return np.interp(x,q[:,0],q[:,1])
    y = np.stack([interp(a),interp(b)])
    mid = y.mean(0)
    centre = mid[None,:]+np.arange(-36,37)[:,None]/4
    coords = np.stack([np.broadcast_to(x,centre.shape),centre],axis=2).astype('float32')
    visible = (cv2.remap(blocked,coords,None,cv2.INTER_NEAREST,borderValue=1)==0).all(0)
    luma = cv2.remap(gray,coords,None,cv2.INTER_LINEAR).astype(float)
    flank = 12
    trough = (luma[:-2*flank]+luma[2*flank:])*.5-luma[flank:-flank]
    vertical = np.arange(-24,25)[:,None]/4
    trough[np.abs(vertical)>np.abs(y[1]-y[0])*.5+3] = -np.inf
    peak = np.argmax(trough,axis=0)+flank
    dy = centre[peak,np.arange(len(x))]
    visible &= trough.max(0)>12
    if visible.sum()>=5:
        return abs(y-dy)[:,visible]


def run(job, cameras, samples):
    with np.load(job/'views.npz') as data:
        ids = data['indices'].tolist()
        masks = data['masked']
    c = json.loads((job/'world.json').read_text())['landscape']['rail']['camera']
    assert not c.get('basis') and len(cameras)==6
    w,h = c['width'],c['height']
    capture = cv2.VideoCapture(str(job/'video.mp4'))
    all_errors, measured = [],[]
    try:
        for i in range(33):
            ok, frame = capture.read()
            assert ok
            if i%2 or str(i//2) not in cameras:
                continue
            n = i//2
            assert n not in ids
            camera = cameras[str(n)]
            gray = cv2.cvtColor(frame[:h,:w],cv2.COLOR_BGR2GRAY)
            blocked = cv2.dilate(masks[0 if n<7 else 1]|masks[2],np.ones((7,7),'uint8'))
            checked = []
            for s in samples:
                paths = [project(np.asarray(s[k]),camera,c['eye'],w,h) for k in ('old','now')]
                errors = distances(gray,blocked,paths)
                if errors is None:
                    continue
                all_errors.append(errors)
                if s['views']:
                    checked.append(errors)
            a = np.concatenate(checked,axis=1)
            print('frame',n,a.shape[1],a.mean(1).round(3),np.median(a,axis=1).round(3))
            measured.append(a)
    finally:
        capture.release()
    assert len(measured)==6
    for title,pairs in [('supported',measured),('all',all_errors)]:
        a = np.concatenate(pairs,axis=1)
        print(title,a.shape[1],'MAE',a.mean(1).round(4),'median',np.median(a,axis=1).round(4),
              'p90',np.percentile(a,90,axis=1).round(4))
        assert a.shape[1]>1000 and a[1].mean()<a[0].mean()*.85


if __name__=='__main__':
    run(Path(sys.argv[1]),json.loads(Path(sys.argv[2]).read_text()),json.loads(Path(sys.argv[3]).read_text()))
