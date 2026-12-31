"""Analytic projection of a sloping fence. No clip or trained model needed."""
from pathlib import Path
import sys
import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from strand_fit import fit
from fencerow import _projectors


def scene(mirror=1, occluded=(), stationary=False, patch=False, roll=0., straight=False):
    width,height = 960,536
    K = np.array([[742.,0.,width/2],[0.,753.,height/2],[0.,0.,1.]])
    eye = 1.28
    basis = cv2.Rodrigues(np.array([.025,.01,roll]))[0]
    levels = np.array([.15,.32,.49,.66,.83])
    poles = []
    for i,z in enumerate([-4.8,-5.3,-5.9,-6.6]):
        x = mirror*(1.15+1.08*i)
        base = .05*i
        p = K @ basis.T @ [x,eye-base,2-z]
        poles.append(dict(x=x,z=z,pixel=[round(p[0]/p[2]),0,round(p[1]/p[2])],height=1.3,
                          radius=.05,lean=0.,contact=dict(y=base,shape=[[x,z,.05,3]]*10)))
    poses = []
    for i,x in enumerate([-.49,.65]):
        rot = cv2.Rodrigues(np.array([.008,-.026 if i else .017,.02]))[0]
        poses.append(dict(rotation=rot,centre=np.zeros(3) if stationary else np.array([x,.02,.05])))
    projectors = list(_projectors(K,poses,1.))
    offsets = np.array([-.033,.023,.008,-.021])
    if straight:
        offsets *= 0
    sag = np.array([.036,.007,.029,.015,.042])*(0 if straight else 1)
    images = np.full((3,height,width),194,'uint8')
    masked = np.zeros_like(images)
    for v,P in enumerate([np.eye(3,4),*projectors]):
        if v in occluded:
            masked[v] = 1
        for j,(a,b) in enumerate(zip(poles,poles[1:])):
            u = np.linspace(0.,1.,96)
            t = .037+.926*u
            x = a['x']*(1-t)+b['x']*t
            z = a['z']*(1-t)+b['z']*t
            for k,level in enumerate(levels):
                y = a['contact']['y']*(1-t)+b['contact']['y']*t+level*1.3
                y += offsets[j]*(1-u)+offsets[j+1]*u-4*sag[k]*u*(1-u)
                rays = np.stack((x,eye-y,2-z),axis=-1) @ basis @ K.T
                rays = np.column_stack((rays,np.ones(len(rays)))) @ P.T
                pixels = (rays[:,:2]/rays[:,2:]*16).round().astype('int32')
                if not patch or v==0:
                    cv2.polylines(images[v],[pixels],False,40,1,cv2.LINE_AA,shift=4)
    row = dict(levels=levels.tolist(),referenceHeight=1.3)
    fit(poles,row,images,masked,projectors,K,dict(basis=basis,eye=eye),eye)
    if len(occluded)>1 or stationary or patch:
        assert not row.get('cables') and not any('ties' in p for p in poles)
        return
    assert len(row['cables'])==3
    ties = np.array([p['ties'] for p in poles])
    residual = abs((ties-levels)*1.3-offsets[:,None])
    fitted = np.array([c['lines'] for c in row['cables']])
    error = abs(fitted[:,:,0]-sag)
    print(mirror,occluded,roll,straight,'max tie',residual.max(),'max sag',error.max())
    assert residual.max()<.019 and error.max()<.018
    assert (fitted[:,:,1]==sum(1<<v for v in range(3) if v not in occluded)).all()
    assert (fitted[:,:,2]>=80).all() and (fitted[:,:,3]>0).all()


scene()
scene(-1,roll=-.055)
scene(1,roll=.063,straight=True)
scene(-1,occluded=(2,))
scene(1,occluded=(0,))
scene(1,occluded=(1,2))
scene(-1,stationary=True)
scene(patch=True)
