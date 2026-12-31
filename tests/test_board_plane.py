"""A fixed view can constrain the deck from perspective, never stereo."""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from board_plane import measure,register
from landform import _project
from yard_depth import deck_subject


def fixture():
    h,w,edge=536,960,433
    y,x=np.mgrid[:h,:w]
    def fan(step=52,slope=.24,skew=.025,move=0):
        t=y-edge
        period=step+t*slope
        centre=w/2+skew*t+move
        delta=x-centre-np.rint((x-centre)/period)*period
        img=155-95*np.exp(-.5*(delta/1.05)**2)*(y>=edge)
        return img.astype('uint8')
    rng=np.random.default_rng(2031)
    def stack(img):
        return np.uint8(np.clip(img+rng.normal(0,1.4,(3,h,w)),0,255))
    photos=stack(fan());mask=np.zeros_like(photos)
    result=measure(photos,mask,edge,52)
    assert result and len(result[1])>=10
    assert np.allclose(result[0],[480,52,.025,.24],atol=[.65,.3,.007,.004])
    assert not measure(stack(fan(slope=0)),mask,edge,52)
    assert not measure(stack(fan(skew=.83)),mask,edge,52)
    mask[2,:,w//3:]=1
    assert not measure(photos,mask,edge,52)
    mask.fill(0)
    moved=photos.copy();moved[1]=fan(move=8)
    assert not measure(moved,mask,edge,52)
    moved[1]=0
    assert not measure(moved,mask,edge,52)
    assert not measure(photos[:2],mask[:2],edge,52)
    print('Projected lattice, parallel lines, off-axis vanishing point, mask, pan and missing views passed')


def clip(path):
    info=json.loads((path/'world.json').read_text());g=info['landscape']
    camera=json.loads((path/'scene/camera.json').read_text())
    with np.load(path/'views.npz') as data:
        ids=data['indices'].tolist()
        mask=data['masked']
    depth,fx,fy=_project(path,camera,mask.shape[1:],g['scale']*info['grow'])
    def fit(dep=depth,frames=ids,props=g['objects'],bowl=g['bowl']):
        return register(path,frames,g['deck'],props,bowl,g['tricycle'],info['actor'],dep,fx,fy)
    result=fit()
    assert result and result==g['deck']['plane']
    assert len(result['seams'])==9 and result['subject'] and result['cycle']
    assert not fit(depth*.45) and not fit(frames=ids[::-1]) and not fit(props=[]) and not fit(bowl=None)
    assert not fit(bowl=dict(g['bowl'],box=[462,390,94,36]))
    cam=result['camera']
    kwargs=dict(actor=info['actor'],deck=dict(rise=0,span=1.28,depth=1),eye=result['eye']/result['depth'],
                pitch=cam['pitch'],fy=fy)
    # A tail leaves the shot. Only a full lower section can still be used.
    assert deck_subject(mask,**kwargs) is None
    assert deck_subject(mask,allow_side_crop=True,**kwargs)
    cut=mask.copy();cut[1,460:504,830:]=1
    assert deck_subject(cut,allow_side_crop=True,**kwargs) is None
    print('Exact repeat, bad depth, wrong frame order, missing contacts, clipped tail vs foot passed')


if __name__=='__main__':
    fixture()
    if len(sys.argv)>1:
        clip(Path(sys.argv[1]))
