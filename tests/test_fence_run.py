"""Run on the copied moving yard. Optionally emit disjoint check rays."""
import json
from pathlib import Path
import sys
from time import perf_counter
import cv2
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from fence_run import measure
from step1_cut import letterbox, read
from mesh_pane_holdout import prepare
from tempfile import TemporaryDirectory


def check_yard(job, output=None):
    info=json.loads((job/'world.json').read_text())
    d=info['landscape']
    court=d['courtyard']
    rgb=cv2.cvtColor(cv2.imread(str(job/'ref.png')),cv2.COLOR_BGR2RGB)
    with np.load(job/'views.npz') as v:
        g,m,indices=v['gray'],v['masked'],v['indices'].tolist()
    m[0][cv2.imread(str(job/'hole.png'),0)>0]=1
    camera,fence,panels=court['camera'],court['fence'],d['panels']
    shifts=np.array(court['baseline'])
    args=(rgb,camera,fence,panels,shifts)
    r=measure(g,m,*args)
    assert r and len(r['strips'])>=45
    if fence.get('runVersion'):
        assert r==fence['run']
    else:
        from walk_detail import recover
        assert r==recover(job)['fenceRun']
    for i in range(3):
        mask=m.copy()
        mask[i,130:250]=1
        assert not measure(g,mask,*args)
        dup=g.copy()
        dup[i]=g[(i+1)%3]
        assert not measure(dup,m,*args)
    assert not measure(g,m,*args[:-1],shifts[::-1])
    assert not measure(g,m,*args[:-1],-shifts)
    assert not measure(g,m,*args[:-1],shifts*.42)
    assert not measure(g,m,*args[:-1],[1,1])
    assert not measure(g,m,*args[:-2],dict(panels,rows=[121,139,213,253]),shifts)
    assert not measure(g,m,rgb*0,*args[1:])
    masked=m.copy()
    masked[2,:,139:290]=1
    subset=measure(g,masked,*args)
    assert subset and not any(139<=s[0]<=290 for s in subset['strips'])
    t=[]
    for _ in range(15):
        a=perf_counter()
        assert measure(g,m,*args)==r
        t.append(1000*(perf_counter()-a))
    print('strips',len(r['strips']),'upper/lower',*[sum(bool(x[1]&bit) for x in r['strips']) for bit in (1,2)],
          'median ms',round(float(np.median(t)),2))
    if not output:return
    # The reference colour test is deliberately specific to this fixture.
    # It uses no measured strips, fitted rail profile or projected gate.
    with TemporaryDirectory() as temp:
        path=Path(temp)/'views.json'
        prepare(job,path)
        offsets=json.loads(path.read_text())['frames']
    start,length=info['film']
    _,images=read(job/'video.mp4',max(0,start-.005),start+length)
    frames,_=letterbox(images)
    support=[]
    for sample in offsets:
        i=sample['index']
        assert i not in indices
        im=frames[i].astype('int16')
        points=[]
        for y in range(130,245,6):
            for x in range(110,931,5):
                if (x>470 and x<575 and y>=165) or (x<180 and y>212):continue
                # Reject moving objects, the supports of the swing, and
                # sky/grass at the edges of this hand-selected footprint.
                b,gc,r=im[y,x]
                if (64<b<116 and 60<gc<105 and 70<r<126 and -5<r-b<25 and 5<r-gc<29):
                    points.append([x,y])
        assert len(points)>1400
        support.append(dict(index=i,shift=sample['shift'],points=points))
    output.write_text(json.dumps(dict(seed=d['seed'],support=support)))
    print('independent rays',sum(len(a['points']) for a in support))


if __name__=='__main__':
    check_yard(Path(sys.argv[1]),Path(sys.argv[2]) if len(sys.argv)>2 else None)
