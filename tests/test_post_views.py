"""Check early views, failed registration and a read-only legacy upgrade."""
import json
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from multiview import collect
from post_views import candidate, pair, recover


def selection():
    assert pair([0, 16, 7]) == [1, 2]
    assert pair([12, 0, 5]) == [11, 10]
    assert pair([2, 1, 3]) is None
    assert pair([2, 1, 9]) == [3, 4]
    assert not candidate(dict(method='tracked'))
    assert not candidate(dict(method='oblique', postVersion=1))
    with TemporaryDirectory() as temp:
        rng = np.random.default_rng(20)
        frames = rng.integers(0, 256, (10, 72, 120, 3), dtype='uint8')
        masks = np.zeros((10, 72, 120), dtype='uint8')
        masks[1, 30, 51] = 1
        job = Path(temp)
        transforms = [np.eye(3) for _ in frames]
        collect(job, frames, masks, 0, transforms)
        with np.load(job/'views.npz') as v:
            assert 'nearGray' not in v
        for i, t in enumerate(transforms):
            t[0,2] = 3*i
        collect(job, frames, masks, 0, transforms)
        with np.load(job/'views.npz') as v:
            assert v['nearIndices'].tolist() == [1,2]
            assert v['nearMasked'][0, 35, 51] and not v['nearMasked'][1].any()
            assert np.array_equal(v['nearGray'][1], cv2.cvtColor(frames[2], cv2.COLOR_BGR2GRAY))
    print('Forward, reverse, short sweeps and mask selection passed')


def real(source):
    from walk_detail import recover as detail
    from step1_cut import read, letterbox
    before = (source/'world.json').read_bytes()
    info = json.loads(before)
    land = info['landscape']
    rail, ids, scale = land['rail'], land['frames'], info['grow']*land['scale']
    assert candidate(rail)
    saved = detail(source)['postViews']
    assert len(saved['posts']) == 1 and saved['frames'] == [1, 2]
    post = saved['posts'][0]['fields']
    assert post['postFrames'] == [0, 1, 2] and post['contact']['rows'] == [462]*3
    assert all(a[3] == 3 for a in post['contact']['shape'])
    assert all(n > 90 and err < .2 for n, err in saved['cameras'])
    _, frames = read(source/'video.mp4', 0, 1.42)
    frames, _ = letterbox(frames)
    with np.load(source/'views.npz') as v:
        raw = dict(v)
    gray = np.array([cv2.cvtColor(frames[i], cv2.COLOR_BGR2GRAY) for i in (1,2)])
    masks = np.array([raw['masked'][0] | raw['masked'][2]]*2)
    pair_data = dict(nearGray=gray, nearMasked=masks, nearIndices=[1,2])
    with TemporaryDirectory() as temp:
        job = Path(temp)
        for name in ('multiview.json', 'triangulated.npz'):
            shutil.copyfile(source/name, job/name)
        def assess(**edits):
            np.savez(job/'views.npz', **{**raw, **pair_data, **edits})
            return recover(job, rail, ids, scale)
        result = assess()
        assert result and result['posts'][0]['fields']['contact']['rows'] == [462]*3
        assert not assess(nearIndices=[1,3])
        assert not assess(nearGray=gray[[0,0]])
        assert not assess(nearGray=raw['gray'][:2])
        assert not assess(nearMasked=np.ones_like(masks))
        blocked = masks.copy()
        blocked[:, :, :100] = 1
        assert not assess(nearMasked=blocked)
        assert not assess(separated=False)
        assert not assess(indices=[0,15,7])
        wrong = gray.copy()
        wrong[:, :, :115] = np.roll(gray[:, :, :115],14,axis=1)
        assert not assess(nearGray=wrong)
        assert not assess(nearGray=gray[:1])
        (job/'triangulated.npz').unlink()
        assert not assess()
    assert (source/'world.json').read_bytes() == before
    assert json.loads(before)['landscape']['rail'] == rail
    print('Read-only recovery and ten invalid or occluded pairs passed',saved['cameras'])


if __name__ == '__main__':
    cv2.setNumThreads(3)
    selection()
    if len(sys.argv) > 1:
        real(Path(sys.argv[1]))
