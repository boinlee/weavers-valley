"""Exercise private restoration on a copied old moving-camera survey.

Pass the job directory (with the input movie) as the sole argument.
No writes, hardlinks or symlinks are permitted inside the survey.
"""
import json
from pathlib import Path
import sys
from unittest.mock import patch

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
import landform
import multiview
import walk_detail


def snapshot(folder):
    return {p.relative_to(folder): (s.st_ino, s.st_size, s.st_ctime_ns, s.st_mtime_ns)
            for p in folder.rglob('*') for s in [p.stat()]}


def check(job):
    before = snapshot(job)
    info = json.loads((job/'world.json').read_text())
    camera = json.loads((job/'scene/camera.json').read_text())
    prior = json.loads((job/'multiview.json').read_text())
    old = info['landscape']
    indices = old['frames']
    assert prior['applied'] is False and prior['indices'] == indices
    ref = cv2.imread(str(job/'ref.png'))
    with patch('multiview.refine', side_effect=AssertionError('Unexpected stereo pass')):
        for source, frames in [(info, indices[::-1]), (dict(info, moving_camera=False), indices),
                               (dict(info, film=[0, .02]), indices)]:
            assert walk_detail._retry_wide(job, source, camera, ref, frames) is None
    # Both sides of a private mapping must keep the original file intact.
    read = landform.cloud_view(job)
    shadow = landform.cloud_view(job, private=True)
    assert not read.flags.writeable and shadow.mode == 'c'
    sample = read[[0, -1]].copy()
    shadow[[0, -1]] += 1
    shadow.flush()
    assert not np.array_equal(shadow[[0, -1]], sample)
    assert np.array_equal(landform.cloud_view(job)[[0, -1]], sample)
    del shadow
    observed = {}
    refine = multiview.refine

    def verify(path, *, private_cloud):
        assert path != job and not (path/'scene/scene.ply').exists()
        report = refine(path, private_cloud=private_cloud)
        assert not (path/'scene/scene.ply').exists() and not (path/'scene/scene.tmp').exists()
        observed.update(report)
        observed['changed'] = int(np.count_nonzero(private_cloud[:, 2] != read[:, 2]))
        observed['temp'] = path
        return report

    with patch('multiview.refine', side_effect=verify):
        recovered = walk_detail.recover(job)
    assert not observed['temp'].exists()
    assert observed['applied'] and observed['method'] == 'wide' and len(observed['poses']) == 2
    assert observed['changed'] > 0 and observed['splats'] >= observed['changed']
    d = recovered['landscape']
    assert d['seed'] == old['seed'] and d['frames'] == indices and d['tracks'] > old['tracks']
    assert d['rail']['method'] == 'oblique' and d['outcrops'] and d['reveal']['checked'] > 0
    assert snapshot(job) == before
    print('private splats', observed['changed'], 'tracks', d['tracks'], d['reveal'])


if __name__ == '__main__':
    cv2.setNumThreads(4)
    check(Path(sys.argv[1]))
