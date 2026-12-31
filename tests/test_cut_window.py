"""The preview must end before the first picture of the next place."""
from pathlib import Path
import sys
from unittest.mock import patch

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
import step1_cut as cut


def run():
    rng=np.random.default_rng(42)
    images=[rng.integers(0,256,(108,192,3),dtype=np.uint8) for _ in range(3)]
    images[0][:,:,2]//=3
    images[1][:,:,0]//=4
    images[2][:,:,1]//=3
    for fps in (24000/1001,24,25,30,50,60000/1001,60,None):
        # Deliberately cut on an odd input frame, between two 12 Hz samples.
        times=np.arange(101)/fps if fps else np.r_[0,np.cumsum(rng.uniform(.011,.062,100))]
        def play(path,begin,end):
            for i,t in enumerate(times):
                if begin<=t<end:
                    yield float(t),lambda i=i:images[int(i>=33)+int(i>=71)]
        with patch.object(cut,'play',play):
            for first,stop in ((0,33),(33,71),(71,101)):
                end=times[stop] if stop<len(times) else 2*times[-1]-times[-2]
                a,b,previous,following=cut.segment('clip',times[first],6)
                assert previous==(first>0) and following==(stop<101)
                assert abs(a-times[first])<1e-6 and abs(b-end)<1e-6
                stamps,_=cut.read('clip',a,b)
                info=cut.source_window(stamps,0,len(stamps),b,7,12)
                assert abs(info['start']-a-7)<1e-6
                assert stamps[-1]<info['start']+info['seconds']-7<=end+1e-6
                # A shortened actor run also has an earlier exclusive end.
                part=cut.source_window(stamps,1,len(stamps)-1,b,0,12)
                assert abs(part['start']+part['seconds']-stamps[-1])<1e-6
        print(fps or 'variable','3 cuts and trimmed excerpts passed')


if __name__=='__main__':
    run()
