"""The ridge and lake must both have independent support in three views."""
from pathlib import Path
import base64
import json
import sys

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from landform import _frame_support
from daylight import _colours
from ridgeline import trace
from winter import estimate,measure


def check(job):
    info=json.loads((job/'world.json').read_text())
    land=info['landscape']
    site=land['vertical']
    cam=site['camera']
    ref=cv2.cvtColor(cv2.imread(str(job/'ref.png')),cv2.COLOR_BGR2RGB)
    traces,reg=[],{}
    _frame_support(job,ref,traces)
    with np.load(job/'views.npz') as v:
        masks,ids=v['masked'],v['indices']
        ridge=trace(v['gray'],masks,ref,traces,cam['fx'],cam['fy'],None,reg)
        frames=_colours(job,info['film'],ref,v)
        assert _colours(job,info['film'],ref*0,v) is None
        if 'chroma' not in v:
            assert measure(job,[0,.01],reg,site) is None
    def fit(images=frames,mask=masks,indices=ids,registration=reg):
        return estimate(images,mask,indices,registration,site)
    result=fit()
    assert result and result==land['winter']
    assert len(ridge['angles'])==len(reg['breaks'])
    support=base64.b64decode(result['light'])
    assert len(support)==len(ridge['angles'])*result['levels']
    assert sum(bool(x) for x in support)==result['samples']
    assert all(p[0] in {q[0] for q in ridge['angles']} for p in result['bank'])
    assert not fit(indices=[ids[0],ids[0],ids[-1]])
    assert not fit(images=[*frames[:2],frames[2]*0])
    assert not fit(registration=dict(reg,transforms=reg['transforms'][:2]))
    assert not fit(registration=dict(reg,breaks=reg['breaks'][:12]))
    for region in [slice(0,cam['height']//2),slice(cam['height']//2,None)]:
        blocked=masks.copy()
        blocked[2,region]=1
        assert not fit(mask=blocked)
    print('views',ids,'far',len(ridge['angles']),'near',len(result['bank']),
          'lit',result['samples'],'ice',result['wet'],'snow',result['dry'])


if __name__=='__main__':
    for arg in sys.argv[1:]:
        check(Path(arg))
