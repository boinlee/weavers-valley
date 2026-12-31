"""CPU-only fixtures for foreground motion, topology, crop and occlusion."""
import base64
from pathlib import Path
import sys

import cv2
import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'studio'))
from objects3d import bowl, motion, objects


def unpack(mesh):
    data = base64.b64decode(mesh['data'])
    n,f = mesh['vertices'],mesh['faces']
    assert len(data)==n*9+f*6
    verts = np.frombuffer(data,'<i2',n*3).reshape(-1,3)/1000
    faces = np.frombuffer(data,'<u2',f*3,n*6).reshape(-1,3)
    colors = np.frombuffer(data,'uint8',n*3,(n+f)*6).reshape(-1,3)
    model = trimesh.Trimesh(verts,faces,process=False)
    assert model.is_watertight and model.is_volume and model.volume>0
    assert model.bounds[0,1]==0 and model.bounds[0,2]<-.04 and model.bounds[1,2]>.04
    assert np.allclose(model.extents,mesh['size'],atol=.002)
    assert np.median(colors[verts[:,2]<-.04,1])<100
    tex = cv2.imdecode(np.frombuffer(base64.b64decode(mesh['texture']),'uint8'),1)
    # The bright green backdrop must never be pasted into the hidden side
    # or the padding around a visible source crop.
    assert tex is not None and np.percentile(tex[:,:,1],99)<100
    return model


def exercise():
    h,w = 240,400
    yy,xx = np.mgrid[:h,:w]
    shape = ((xx-102)/35)**2+((yy-145)/48)**2 <= 1
    img = np.full((h,w,3),(15,240,17),'uint8')
    img[shape] = (163,68,21)
    img[shape & (xx>103) & (yy<130)] = (244,48,42)
    depth = np.where(shape,4.2+.075*np.cos(xx/10),18).astype('float32')
    valid = np.ones_like(shape,'uint8')
    ids = [7,15,0]
    pts = np.mgrid[8:w:8,8:h:8].reshape(2,-1).T.astype('float32')
    shift = pts.copy()
    selected = shape[pts[:,1].astype(int),pts[:,0].astype(int)]
    shift[selected & (pts[:,1]<170)] += (-8,5)
    traces = [pts,[shift,pts.copy()]]
    pan = np.array([12,3],'float32')
    assert motion(shape,[pts,[pts+pan,pts-pan]],ids,260,4.2)['kind']=='steady'
    assert motion(shape,[pts,[shift+pan,pts-pan]],ids,260,4.2)['kind']=='uncertain'
    assert not motion(shape,[],ids,260,4.2)
    assert not motion(shape,[pts[:12],[pts[:12],pts[:12]]],ids,260,4.2)
    props,occupied = objects(img,valid,depth,260,260,1.3,None,traces,ids)
    assert len(props)==1 and occupied[145,102] and not occupied[5,5]
    track = props[0]['tracking']
    assert track['kind']=='moving' and [t[0] for t in track['bend']]==[0,7,15]
    assert track['bend'][-1][1]<-.11 and track['bend'][-1][2]<-.07
    model = unpack(props[0]['mesh'])
    for mask in [valid*(~shape),valid*0]:
        assert not objects(img,mask,depth,260,260,1.3,None,traces,ids)[0]
    assert not objects(img,valid,depth,260,260,1.3,None,[],ids)[0]
    print('Closed solid',len(model.faces),'triangles, volume',round(model.volume,4),'m³')
    # A bounded stable rim on a deck can become a vessel. A moving coloured
    # patch, an occluded rim or missing platform provides too little evidence.
    rim = ((xx-218)/28)**2+((yy-198)/10)**2<=1
    img[rim] = (45,125,135)
    depth[rim] = 4.8
    deck = dict(edge=178,far=-3.25,near=-1.96,halfWidth=3.3)
    def detect(v,platform,path):
        return bowl(img,v,depth,260,260,platform,None,path,ids)
    result = detect(valid,deck,traces)
    assert result and .45<result['radius']<.62 and result['tracks']>=5
    assert not detect(valid,None,traces)
    assert not detect(valid*(~rim),deck,traces)
    moving = pts.copy()
    moving[rim[pts[:,1].astype(int),pts[:,0].astype(int)]] += (8.,1.)
    assert not detect(valid,deck,[pts,[moving,pts]])
    print('Temporal motion, masks, tilt-free projection and vessel checks passed')


if __name__=='__main__':
    exercise()
