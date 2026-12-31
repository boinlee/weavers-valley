"""Evaluate the actual projected grooves against independent video samples.

Detect dark gap centres across whole rows first. Compare both candidate
meshes on exactly the same visible strokes, assigned by the ordered fan.
"""
import json
import os
from pathlib import Path
import sys
import cv2
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from step1_cut import read,letterbox


def evaluate(job,report):
    info=json.loads((job/'world.json').read_text())
    edge=info['landscape']['deck']['edge']
    start,length=info['film']
    _,images=read(job/'video.mp4',start,start+length)
    images,_=letterbox(images)
    with np.load(job/'views.npz') as saved:
        skip=set(saved['indices'].tolist())
        for i,j in enumerate(saved['indices']):
            assert np.array_equal(cv2.cvtColor(images[j],cv2.COLOR_BGR2GRAY),saved['gray'][i])
    h,w=images[0].shape[:2]
    def line(sample,idx):
        return np.asarray(next(p['samples'] for p in report[sample]['lines'] if p['id']==idx))
    errors=[]
    ids=set()
    for i,image in enumerate(images):
        if i in skip:
            continue
        gray=cv2.cvtColor(image,cv2.COLOR_BGR2GRAY)
        lum=cv2.GaussianBlur(gray.astype('float32'),(3,3),.7)
        contrast=.5*(np.roll(lum,4,1)+np.roll(lum,-4,1))-lum
        candidates=(contrast==cv2.dilate(contrast,np.ones((1,9),'uint8')))&(contrast>16)
        for idx,top,bottom,count in report['matched']:
            lines=[line(key,idx) for key in ['before','after']]
            for row in range(max(edge+8,top),min(h-3,bottom+1),4):
                if any(row>l[-1,1] or row<l[0,1] for l in lines):
                    continue
                pair=np.array([np.interp(row,l[:,1],l[:,0]) for l in lines])
                peaks=np.flatnonzero(candidates[row])
                # Symmetric search window around both hypotheses. Avoid
                # nearby shapes and rows with ambiguous double shadows.
                peaks=peaks[(peaks>pair.min()-10)&(peaks<pair.max()+10)]
                if len(peaks)!=1:
                    continue
                errors.append(abs(pair-peaks[0]));ids.add(i)
    errors=np.array(errors)
    print('frames',len(ids),'observations',len(errors),'mean',errors.mean(0).round(3),
          'median',np.median(errors,0).round(3),'p90',np.percentile(errors,90,axis=0).round(3))
    assert len(ids)==13 and len(errors)>650
    assert errors[:,1].mean()<.55*errors[:,0].mean() and np.median(errors[:,1])<2.5


if __name__=='__main__':
    evaluate(Path(sys.argv[1]),json.loads(Path(sys.argv[2]).read_text()))
