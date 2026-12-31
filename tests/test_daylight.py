"""Exercise colour recovery, exclusion, mirrored light and older job caches."""
from pathlib import Path
import json
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from daylight import estimate, measure, _colours
from multiview import collect


def test_bands():
    a = np.zeros((224,400,3),'uint8')
    a[:32]=[190,195,208]
    a[32:65]=[221,192,164]
    a[65:126]=[91,85,99]
    a[126:146]=[103,102,48]
    a[146:181]=[65,62,45]
    a[181:,:200]=[163,78,82]
    a[181:,200:]=[206,115,108]
    ids=[0,2,1]
    deck={'edge':181}
    panels={'checks':[dict(frame=i,rows=[65,77,113,126]) for i in ids]}
    images=[a.copy() for _ in ids]
    mask=np.zeros((3,*a.shape[:2]),'uint8')
    for i,image in enumerate(images):
        # Moving bright object covers a different section in each view.
        band=slice(55*i,55*i+136)
        mask[i,:,band]=1
        image[:,band]=[191,229,177]
    def fit(frames=images, masks=mask, indices=ids):
        gray=np.stack([cv2.cvtColor(f,cv2.COLOR_RGB2GRAY) for f in frames])
        return estimate(frames,gray,masks,indices,panels,deck)
    # Leave part of the left planks visible.
    mask[0]=0
    images[0]=a.copy()
    result=fit()
    assert result and result['side']==1 and result['lawn']==[65,62,45], result
    other=fit([f[:,::-1] for f in images],mask[:,:,::-1])
    assert other==dict(result,side=-1)
    assert not fit(indices=ids[::-1])
    assert not fit(indices=[0,2,2])
    assert not fit(masks=np.ones_like(mask))
    cloudy=a.copy()
    cloudy[:65]=[65,77,82]
    assert not fit([a,cloudy,a])
    cut=a.copy()
    cut[146:181]=[104,108,60]
    assert not fit([a,cut,a])
    with TemporaryDirectory() as d:
        job=Path(d)
        # A fixed camera needs chroma even without a stereo baseline.
        frames=[images[i][:,:,::-1].copy() for i in ids]
        collect(job,frames,mask[ids],0,[np.eye(3)]*3)
        with np.load(job/'views.npz') as cache:
            assert not cache['separated'] and cache['chroma'].shape==(2,56,100,2)
        result=measure(job,None,a,panels,deck)
        assert result and result['side']==1
        assert not measure(job,None,a*0,panels,deck)


def test_rounding():
    frames = [np.full((32, 64, 3), k, 'uint8') for k in [107, 118, 129]]
    view = dict(gray=np.stack([f[:, :, 0] for f in frames]), indices=np.arange(3))
    def read(video, start, end):
        return [], frames if start <= 34/24 else [frames[1], *frames[1:]]
    with TemporaryDirectory() as tmp, patch('step1_cut.read', side_effect=read):
        job = Path(tmp)
        (job/'video.mp4').touch()
        assert _colours(job, [1.42, 1.17], frames[0], view) is not None
        assert _colours(job, [1.42, 1.166667], frames[0], view) is None
        view['gray'][2, 0, 0] += 1
        assert _colours(job, [1.42, 1.17], frames[0], view) is None


def clip(job):
    info=json.loads((job/'world.json').read_text())
    land=info['landscape']
    ref=cv2.cvtColor(cv2.imread(str(job/'ref.png')),cv2.COLOR_BGR2RGB)
    result=measure(job,info['film'],ref,land['panels'],land['deck'])
    assert result==land['daylight'] and result['side']==1
    assert result['lawn'][1]<74 and result['horizon'][0]-result['sky'][0]>14
    with np.load(job/'views.npz') as v:
        if 'chroma' not in v:
            assert not measure(job,[0,.02],ref,land['panels'],land['deck'])
    print(job.name,result)


if __name__=='__main__':
    test_bands()
    test_rounding()
    for arg in sys.argv[1:]:
        clip(Path(arg))
