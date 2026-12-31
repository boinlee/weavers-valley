"""Replay a pre-clock yard and compare against a fresh step 5 composition.

Usage: test_fixed_yard.py older-save fresh-composition [registered-save-without-gate]
All files used for invalidation tests are private to the temporary directory.
"""
import json
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from fixed_yard import candidate
from prop_motion import source_frames
from server import detail_key
from walk_detail import recover


def read(job, name):
    return json.loads((job/name).read_text())


def check_replay(saved, fresh, prior=None):
    info = read(saved, 'world.json')
    track = read(saved, 'track.json')
    current = read(fresh, 'world.json')
    expected = current['landscape']
    ids = info['landscape']['frames']
    key = detail_key(saved)
    assert candidate(info['landscape']) and key
    assert not candidate(expected) and not detail_key(fresh)
    patch = recover(saved)['fixedYard']
    assert detail_key(saved) == key
    assert info == read(saved, 'world.json') and track == read(saved, 'track.json')
    assert patch['profile'] == expected['objects'][0]['tracking']['profile']
    assert patch['plane'] == expected['deck']['plane']
    assert patch['playground'] == expected['playground']
    assert patch['film'] == current['film'] == [1.5, 1.291667] and current['filmTimed']
    run = patch['playground']['fence']['run']
    assert len(run['strips']) >= 30 and len(run['covered']) >= 15
    assert not set(run['covered']).intersection(r[0] for r in run['strips'])
    if prior:
        partial = recover(prior)['fixedYard']
        assert set(partial) == {'box', 'rows', 'edge', 'run'} and partial['run'] == run
    with tempfile.TemporaryDirectory() as tmp:
        job = Path(tmp)
        for name in ('video.mp4', 'ref.png', 'scene', 'hole.png'):
            (job/name).symlink_to((saved/name).resolve())
        (job/'world.json').write_text(json.dumps(info))
        with np.load(saved/'views.npz') as views:
            arrays = dict(views)
        np.savez(job/'views.npz', **arrays)
        def save(changes):
            (job/'track.json').write_text(json.dumps({**track, **changes}))
        save({})
        verified = {}
        gray, times, _ = source_frames(job, ids, verified_window=verified)
        assert verified['timed'] and verified['seconds'] == patch['film'][1]
        assert len(gray) == len(times) == 16 and times[0] == 0
        for change in ({'moving_camera':True}, {'reverse':True}, {'frames':17}, {'fps':11},
                       {'source':dict(track['source'], timed=False)},
                       {'source':dict(track['source'], start=1.51)},
                       {'source':dict(track['source'], seconds=1.39)}):
            save(change)
            invalid = {}
            assert source_frames(job, ids, verified_window=invalid) is None and not invalid
        save({})
        old_key = detail_key(job)
        assert old_key and source_frames(job, ids[::-1]) is None
        np.savez(job/'views.npz', **dict(arrays, separated=True))
        assert old_key != detail_key(job) and source_frames(job, ids) is None
        assert not (recover(job) or {}).get('fixedYard')
        arrays['gray'][2,0,0] ^= 1
        np.savez(job/'views.npz', **arrays)
        assert source_frames(job, ids) is None
        assert not (recover(job) or {}).get('fixedYard')
        arrays['gray'][2,0,0] ^= 1
        np.savez(job/'views.npz', **arrays)
        info['landscape']['objects'][0]['mesh']['soleDrops'][0] += .01
        (job/'world.json').write_text(json.dumps(info))
        assert not (recover(job) or {}).get('fixedYard')
    print('Verified legacy cut, geometry, read-only replay, masked strips and stale inputs')


if __name__ == '__main__':
    check_replay(*map(Path,sys.argv[1:]))
