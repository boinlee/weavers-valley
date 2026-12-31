"""Compare the same registered mesh regions to frames outside the light fit."""
import json
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from step1_cut import read,letterbox


def compare(job,before,after):
    data=json.loads((job/'world.json').read_text())
    start,duration=data['film']
    _,images=read(job/'video.mp4',start,start+duration)
    images,_=letterbox(images)
    skip=data['landscape']['daylight']['frames']
    unseen=[im[:,:,::-1].reshape(-1,3) for i,im in enumerate(images) if i not in skip]
    print('frames',len(unseen))
    assert len(unseen)==13
    for name,area in after.items():
        ids=area['indices']
        assert ids==before[name]['indices'] and len(ids)>500
        # Median of the same locations in every frame. No new selections
        # from the held-out images, no manual alignment on those frames.
        reference=np.array([np.median(im[ids] @ [.2126,.7152,.0722]) for im in unseen])
        observed=[before[name]['mesh'][3],area['mesh'][3]]
        error=np.abs(reference[:,None]-observed)
        print(name,len(ids),'luma',np.median(reference).round(2),
              'mean error',error.mean(0).round(2),'max',error.max(0).round(2))
        assert error[:,1].mean()<10
        if name in ('boards','grass'):
            assert error[:,1].mean()<.17*error[:,0].mean()


if __name__=='__main__':
    compare(Path(sys.argv[1]),*[json.loads(Path(f).read_text()) for f in sys.argv[2:]])
