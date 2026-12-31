"""Scan a real test video and check the saved queue without starting GPU work."""
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'studio'))
import server
from chapters import stops


def movie(path, ids):
    rng = np.random.default_rng(120)
    images = [rng.integers(0, 256, (108, 192, 3), dtype='uint8') for _ in range(5)]
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*'MJPG'), 12, (192, 108))
    assert writer.isOpened()
    try:
        for i in ids:
            for _ in range(18):
                writer.write(images[i])
    finally:
        writer.release()


def check(root):
    video = root / 'journey.avi'
    movie(video, [0, 0, 0, 0, 0, 0])
    assert len(stops(video)) == 1
    movie(video, [0, 1, 0, 2, 3, 4])
    times = stops(video)
    assert [int(t / 1.5) for t in times] == [0, 1, 3, 4], times
    with (patch.object(server, 'WORLDS', root / 'worlds'),
          patch.object(server, 'APY', Path(sys.executable)),
          patch.object(server.Studio, 'loop', lambda self: None),
          patch.object(server.Studio, 'missing', lambda self: [])):
        studio = server.Studio()
        first = studio.add('Journey', video)['id']
        ids = studio.journey(first)
        assert ids == studio.queue and len(ids) == 4 and ids[0] == first
        for i, uid in enumerate(ids):
            job = studio.public(studio.items[uid])
            assert job['route'] == first and job['stop'] == i
            assert json.loads((studio.dir(uid) / 'options.json').read_text())['time'] == times[i]
            assert (studio.dir(uid) / 'video.avi').samefile(studio.dir(first) / 'video.avi')
        try:
            studio.journey(first)
        except server.Failed:
            pass
        else:
            raise AssertionError('Accepted a second submission')
        studio.remove(first)
        saved = server.Studio()
        assert sorted(j['stop'] for j in saved.items.values()) == [1, 2, 3]
        assert all((saved.dir(uid) / 'video.avi').is_file() for uid in ids[1:])
        assert all(j['route'] == first for j in saved.items.values())


with tempfile.TemporaryDirectory() as tmp:
    check(Path(tmp))
print('Journey scan, ordering, persistence, and shared source checks passed')
