"""Independent textured planes and a held-out pair from the local video."""
import json
import os
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from yard_depth import register, detect, deck_subject, _window_wall
from tricycle import register_cycle


def fixture(direction=1, wrong=False):
    h, w = 480, 840
    y,x = np.mgrid[:h,:w].astype('float32')
    rng = np.random.default_rng(7129)
    ref = cv2.GaussianBlur(rng.integers(0, 255, (h,w), dtype=np.uint8), (5,5), .96)
    # Two upright reference poles, a distant wall, and the camera-side
    # floor with disparity proportional to distance below the horizon.
    inv = np.full_like(x, 1 / 2.35)
    inv[:,530:680] = 1
    inv[:,680:] = 1 / 1.5
    inv[410:] = (y[410:] - 240) / 85
    images = [ref]
    poses = []
    for b in (7.,4.5):
        if wrong and b < 5:
            inv[:, :530] *= 1.64
        images.append(cv2.remap(ref, x+direction*b*inv, y, cv2.INTER_LINEAR))
        poses.append(dict(centre=[direction*b/600,0,0],rotation=np.eye(3).tolist()))
    truss = dict(pitch=0., yaw=0., length=.5, height=.5, eye=.2, inset=0., side=1, width=.24,
                 projected=[[600,360],[740,320],[],[],[600,60],[740,120]])
    swing = dict(relative=[1,1.5],truss=truss,
                 supports=[dict(pixel=[600,60,600,360]),dict(pixel=[740,120,740,320])])
    panels = dict(edges=list(range(55,500,38)),rows=[175,205,255,284])
    return np.stack(images),np.zeros_like(images),poses,600,600,dict(edge=410),swing,panels


def side_wall():
    scale=np.array([5.8,3.7])
    for side in (-1,1):
        window=dict(side=side,columns=[480+side*k for k in (420,400,380)],rows=[53,74,181,267])
        def sample(points):
            delta=scale[:,None]*abs(points[:,0]-480)/(760*1.15)
            return points,delta,np.zeros_like(delta)
        def wall(track,fence=2.54):
            return _window_wall(window,track,scale,lambda v:1,lambda v:(v-268)/760,960,760,.1,fence)
        result=wall(sample)
        assert result and result['x']==1.15*side
        assert max(abs(np.array(result['depths'])-760*1.15/np.array([420,400,380])))<1e-6
        assert not wall(sample,2.15)
        for i in range(5):
            index=iter(range(5))
            def inconsistent(points):
                p,delta,vertical=sample(points)
                if next(index)==i:
                    delta[1]*=1.55
                return p,delta,vertical
            assert not wall(inconsistent)
        def frontal(points):
            return points,np.repeat(scale[:,None]/2.2,len(points),axis=1),np.zeros((2,len(points)))
        assert not wall(frontal)


def synthetic():
    side_wall()
    for sign in (1,-1):
        sample = fixture(sign)
        result = register(*sample)
        assert result and abs(result['deck']['depth']-.5)<.015, result
        assert abs(result['fence']['depth']-2.35)<.06
        assert abs(result['deck']['rise']-(.2-.5*170/600))<.006
        assert abs(result['fence']['height']-2.35*109/600)<.013
        json.dumps(result, allow_nan=False)
    assert not register(*fixture(wrong=True))
    g,m,poses,*rest = fixture()
    assert not register(g[[0,0,0]],m,poses,*rest)
    assert not register(g[[0,1,1]],m,poses,*rest)
    assert not register(g[:2],m[:2],poses[:1],*rest)
    for patch in (np.s_[:,410:],np.s_[:,:,:520],np.s_[:,:,555:670]):
        masked=m.copy()
        masked[patch]=1
        assert not register(g,masked,poses,*rest)
    poses[0]['rotation']=cv2.Rodrigues(np.array([0.,.02,0.]))[0]
    assert not register(g,m,poses,*rest)
    print('Two travel directions recovered. Masks, missing, flat, inconsistent and rotating views rejected.')


def original(job):
    # The fixture is a 24 Hz clip. Confirm identities before comparing
    # against two different intervening frames, absent from views.npz.
    from multiview import estimate
    import clean
    info=json.loads((job/'world.json').read_text())
    data=info['landscape']
    with np.load(job/'views.npz') as pack:
        gray,mask,ids=pack['gray'],pack['masked'],pack['indices'].tolist()
    h,w=gray.shape[1:]
    cap=cv2.VideoCapture(str(job/'video.mp4'))
    try:
        cap.set(cv2.CAP_PROP_POS_FRAMES,34)
        frames=np.stack([cv2.cvtColor(cap.read()[1][:h,:w],cv2.COLOR_BGR2GRAY) for _ in range(14)])
    finally:
        cap.release()
    assert np.array_equal(gray,frames[[0,8,4]])
    camera=json.loads((job/'scene/camera.json').read_text())
    fx=camera['focal_px']*w/camera['width']
    fy=camera['focal_px']*h/camera['height']
    K=np.array([[fx,0,w/2],[0,fy,h/2],[0,0,1.]])
    mattes=mask.copy()
    mask[0]|=cv2.imread(str(job/'hole.png'),0)
    valid=(mask[0]==0).astype('uint8')
    args=[fx,fy,data['deck'],data['swing'],data['panels'],data['tricycle'],data['bowl']]
    window=data['window']
    result=detect(job,ids,valid,*args,info['actor'],window)
    expected=data['courtyard']
    if expected.get('window') and 'paneVersion' not in expected['window']:
        from walk_detail import recover
        overlay=recover(job)
        assert overlay and overlay.get('panes')
        expected={**expected,'window':dict(expected['window'],paneVersion=1,panes=overlay['panes'])}
    if 'runVersion' not in expected['fence']:
        from walk_detail import recover
        overlay=recover(job)
        assert overlay and overlay.get('fenceRun')
        expected={**expected,'fence':dict(expected['fence'],runVersion=1,run=overlay['fenceRun'])}
    assert result and result==expected
    assert len(result['window']['panes']['rays'])==3
    assert not detect(job,ids[::-1],valid,*args)
    assert not detect(job,[0,0,2],valid,*args)
    assert not detect(job,ids,valid*0,*args)
    wall=result['window']
    assert len(wall['tracks'])==5 and min(wall['tracks'])>=15
    assert np.ptp(wall['ratios'])<.04 and wall['depths'][-1]<result['fence']['depth']
    for u in window['columns']:
        blocked=valid.copy()
        blocked[:,u-2:u+3]=0
        partial=detect(job,ids,blocked,*args,info['actor'],window)
        assert partial and 'window' not in partial and 'cycle' in partial and 'bowl' in partial
    # Hide a single component. This must revoke the registered vehicle
    # without discarding the independently recovered deck and fence.
    for key in ('wheel','seat','bar','tube'):
        x,y,dx,dy=data['tricycle'][key]
        if key=='wheel':
            x,y=round(x-dx/2),round(y-dy/2)
        blocked=valid.copy()
        blocked[y:y+dy,x:x+dx]=0
        partial=detect(job,ids,blocked,*args,info['actor'])
        assert partial and 'cycle' not in partial and 'bowl' in partial,key
    shape=data['swing']['truss']
    for missing in (np.zeros_like(mattes),mattes.copy()):
        missing[2,-32:,60:180]=1
        assert not deck_subject(missing,info['actor'],result['deck'],shape['eye'],shape['pitch'],fy)
    assert result['cycle']['error']<3
    assert all(s['tracks']>=9 for s in result['cycle']['parts'].values())
    # Mirror each image bearing about the principal point, preserving
    # each component's two independent depth estimates.
    cycle=data['tricycle']
    mirror=dict(cycle,yaw=-cycle['yaw'],wheel=[w-cycle['wheel'][0],*cycle['wheel'][1:]])
    for name in ('seat','tube','bar'):
        x,y,dx,dy=cycle[name]
        mirror[name]=[w-x-dx,y,dx,dy]
    def sample(box):
        key=next((k for k in ('seat','tube','bar') if mirror[k]==box),'wheel')
        return result['cycle']['parts'][key]
    reflected=register_cycle(mirror,sample,w,h,fx,fy,shape,result['deck']['depth'])
    for key in ('x','yaw'):
        assert abs(result['cycle'][key]+reflected[key])<.0001
    for key in ('radius','axle','length','height','level','saddle'):
        assert abs(result['cycle'][key]-reflected[key])<.0001
    def moving(box):
        return dict(ratios=[.5,.5]) if box==mirror['seat'] else sample(box)
    assert not register_cycle(mirror,moving,w,h,fx,fy,shape,result['deck']['depth'])
    assert len(result['subject']['rows'])==3
    rgb=cv2.cvtColor(cv2.imread(str(job/'ref.png')),cv2.COLOR_BGR2RGB)
    hsv=cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV)
    blue=cv2.inRange(hsv,(70,41,49),(108,255,255))
    bare=register(gray,mask,json.loads((job/'multiview.json').read_text())['poses'],*args,blue*0)
    assert bare and 'bowl' not in bare and 'cycle' in bare
    floor=result['ground']
    assert floor['pairError']<.009 and len(floor['boards'])>=12 and len(floor['lawn'])>=35
    assert len(floor['rays'])==len(floor['lawn'])+len(floor['boards'])
    assert all(0<=u<w and 0<=v<h and valid[v,u] and d>0 for u,v,d in floor['rays'])
    assert sum(a[-1] for a in floor['lawn'])==floor['tracks'] and floor['tracks']>350
    assert all(a[-1]>=3 for a in floor['lawn']+floor['boards'])
    assert all(a[1]/10000>result['deck']['depth']+.055 for a in floor['lawn'])
    assert all(a[1]/10000<result['deck']['depth'] for a in floor['boards'])
    poses=json.loads((job/'multiview.json').read_text())['poses']
    invisible=register(gray,mask,poses,*args,blue,window,rgb*0)
    assert invisible and 'ground' not in invisible and 'cycle' in invisible and 'window' in invisible
    assert 'ground' not in bare
    # Re-estimate poses in memory. Never recompute or rewrite the saved job.
    cloud=clean.load(job/'scene/scene.ply')[1].reshape(-1,14)
    uv=cloud[:,:3]@K.T
    x,y=np.rint(uv[:,:2]/np.maximum(uv[:,2:],1e-6)).astype(np.int32).T
    ok=(x>=0)&(x<w)&(y>=0)&(y<h)&(cloud[:,2]>.05)&(cloud[:,6]>-.4)
    depth=np.full((h,w),np.inf,'float32')
    np.minimum.at(depth,(y[ok],x[ok]),cloud[ok,2])
    depth=cv2.medianBlur(cv2.erode(depth,np.ones((3,3),'uint8')),3)
    mask[1:]|=np.max(mask,axis=0)
    # The truss and reference edges stay fixed. Only disparities and
    # camera motion are tested out of sample, not object detection.
    accepted=0
    walls=[]
    floors=[]
    for i,j in [(7,3),(9,5),(10,6),(11,7),(9,3),(7,5),(13,5)]:
        views=frames[[0,i,j]]
        support,report=estimate(views,mask,depth,K)
        assert support is not None
        alt=register(views,mask,report['poses'],*args,blue,window,rgb)
        if not alt:
            print('Skipped',34,34+i,34+j)
            continue
        accepted+=1
        if 'ground' in alt:
            rows=alt['ground']['lawn']
            floors.append(dict(frames=[34,34+i,34+j],samples=[a[:3] for a in rows]))
            # Compare the same neighbourhood in camera units. The common
            # reference image is fixed, but neither baseline was used in
            # the recovered terrain. Do not compare by array index.
            a=np.array(floor['lawn'])[:,:3]/10000
            b=np.array(rows)[:,:3]/10000
            dist=np.linalg.norm(a[:,None,:2]-b[None,:,:2],axis=2)
            shared=dist.min(axis=1)<.047
            diff=abs(a[:,2]-b[dist.argmin(axis=1),2])[shared]
            assert len(diff)>22 and np.median(diff)<.008
            print('Ground',i,j,len(diff),'median',round(float(np.median(diff)),5),
                  'p90',round(float(np.percentile(diff,90)),5))
        for key in ('deck','fence','cycle','bowl'):
            assert abs(alt[key]['depth']/result[key]['depth']-1)<.05
        assert abs(alt['cycle']['yaw']-result['cycle']['yaw'])<.05
        if 'window' in alt:
            errors=[abs(alt['window'][k]/wall[k]-1) for k in ('x','sill','lintel')]
            errors.extend(abs(x/y-1) for x,y in zip(alt['window']['depths'],wall['depths']))
            walls.append(max(errors))
        print('Raw frames',34,34+i,34+j,alt['deck']['depth'],alt['fence']['depth'],
              alt['cycle']['depth'],alt['cycle']['yaw'],alt['cycle']['error'],alt['bowl']['tracks'])
    assert accepted>=3
    assert len(walls)>=3 and max(walls)<.05
    assert len(floors)>=3
    if os.getenv('YARD_HOLDOUT'):
        Path(os.environ['YARD_HOLDOUT']).write_text(json.dumps(floors))
    print('Side planes',len(walls),'of',accepted,'max relative change',max(walls))


if __name__=='__main__':
    synthetic()
    if len(sys.argv)>1:
        original(Path(sys.argv[1]))
    if len(sys.argv)>2:
        assert json.loads((Path(sys.argv[2])/'world.json').read_text())['landscape']['courtyard'] is None
