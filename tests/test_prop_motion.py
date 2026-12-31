"""Contact seating, motion gates and optional reconstruction from a real clip."""
from pathlib import Path
import json
import sys
import tempfile

import cv2
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from objects3d import _seat_pair
from prop_motion import profile, source_frames


def fixture():
    def pair(rise):
        return np.array([[x+dx,rise*side+y,z] for side,x in enumerate((-.25,.25))
                         for dx in (-.1,-.05,0,.05,.1) for z in (-.05,.05) for y in (0.,.01,.13,1.)])
    v=pair(.02)
    orig=v.copy()
    assert _seat_pair(v)==[0.,.02]
    assert v[v[:,0]>0,1].min()==0 and v[:,1].min()==0
    assert np.array_equal(orig[orig[:,1]>=.13],v[orig[:,1]>=.13])
    assert (np.diff(v[:,1].reshape(-1,4),axis=1)>0).all()
    for more in (pair(.04),pair(.17),pair(0.)[:40]):
        saved=more.copy()
        assert _seat_pair(more) is None and np.array_equal(more,saved)

    y,x=np.mgrid[:320,:520].astype('float32')
    mask=(x>=140)&(x<=264)&(y>50)&(y<270)
    image=np.random.default_rng(107).integers(14,239,mask.shape,dtype='uint8')
    image=cv2.GaussianBlur(image,(5,5),1)
    valid=np.ones_like(image)
    def sequence(dx,dy):
        return [cv2.remap(image,x-dx*i/9,y-dy*i/9,cv2.INTER_LINEAR) for i in range(10)]
    amp=np.clip((216-y)/130,0,1)*mask
    images=sequence(-8*amp,5*amp)
    data=profile(images,mask,valid,320,320,4)
    assert data is not None and len(data['poses'])==10
    assert all(q[1:3]==[0,0] for q in data['poses'])
    end=data['poses'][-1]
    assert abs(end[-2]+.1)<.018 and abs(end[-1]+.0625)<.015
    assert profile(sequence(6.,4.),mask,valid,320,320,4) is None
    assert profile(images,mask,valid*0,320,320,4) is None
    assert profile(images,mask&False,valid,320,320,4) is None
    assert profile(images[:4],mask,valid,320,320,4) is None
    bad=images.copy();bad[3:8]=[valid*0]*5
    assert profile(bad,mask,valid,320,320,4) is None
    print('Two supports, raised limb, local motion, pan, missing background and occlusion passed')


def clip(job):
    with np.load(job/'views.npz') as views:
        indices=views['indices'].tolist()
        saved={k:views[k] for k in views}
    gray,times,rect=source_frames(job,indices)
    assert gray.shape==(16,536,960) and rect==(0,0,960,540)
    assert np.max(abs(times*12-np.arange(16)))<.0001
    assert source_frames(job,indices[::-1]) is None
    with tempfile.TemporaryDirectory() as folder:
        d=Path(folder)
        (d/'video.mp4').symlink_to((job/'video.mp4').resolve())
        (d/'track.json').write_bytes((job/'track.json').read_bytes())
        saved['gray'][1,20,20]^=1
        np.savez(d/'views.npz',**saved)
        assert source_frames(d,indices) is None
        saved['gray'][1,20,20]^=1
        np.savez(d/'views.npz',**dict(saved,separated=True))
        assert source_frames(d,indices) is None
    scene=json.loads((job/'world.json').read_text())
    prop=scene['landscape']['objects'][0]
    fit=prop['tracking']['profile']
    assert len(fit['poses'])==len(fit['time'])==15 and fit['minTracks']>=20
    assert set(range(16))-{q[0] for q in fit['poses']}=={12}
    assert np.allclose(np.array(fit['rect'])*[960,540,960,540],prop['box'],atol=.001)
    print('Real clip timebase, crop, blink exclusion, stale views and parallax rejection passed')


if __name__=='__main__':
    fixture()
    if len(sys.argv)>1:
        clip(Path(sys.argv[1]))
