"""Compare registered grain with unselected frames from the same clip."""
import base64
import json
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from board_plane import _fit
from step1_cut import letterbox, read
from surface_grain import measure, _detail
from walk_detail import recover


def coordinates(data, gray, masks, frame, nearest):
    """Project the saved patch onto the new image without refitting its values."""
    grain = data['grain']
    w, h = grain['size']
    if grain['style'] == 'timber':
        deck = data['deck']
        edge = round(deck['edge'])
        pitch = gray.shape[2]*.5*deck['pitch']/deck['halfWidth']
        first = _fit(gray[0], masks[0] != 0, edge, pitch)
        fit = _fit(frame, masks[nearest] != 0, edge, pitch)
        if not fit:
            return
        a, b, c, d = fit[0]
        shift = round((first[0][0]-a)/b)
        for patch in grain['patches']:
            i = patch['key']+shift
            if i not in fit[1] or i+1 not in fit[1]:
                continue
            y = np.linspace(*patch['rows'], h)[:, None]
            u = i+np.linspace(.125, .875, w)
            yield patch, a+b*u+(c+d*u)*(y-edge), y
    else:
        for patch in grain['patches']:
            trunk = next(t for t in data['grove'] if t['u'] == patch['key'])
            prof = np.array(trunk['profile'])[::-1]
            y = np.linspace(prof[-1, 1]-1, prof[0, 1]+1, h)[:, None]
            x = np.interp(y, prof[:, 1], prof[:, 0])
            x = x+np.interp(y, prof[:, 1], prof[:, 2])*np.linspace(-.31, .31, w)
            src = np.array([[x.mean(), y.mean()]], 'float32')
            dst, ok, _ = cv2.calcOpticalFlowPyrLK(gray[0], frame, src, None)
            if ok.all():
                dx, dy = (dst-src)[0]
                yield patch, x+dx, y+dy


def check(job):
    info = json.loads((job/'world.json').read_text())
    data = info['landscape']
    ids, grain = data['frames'], data['grain']
    with np.load(job/'views.npz') as record:
        gray, masks = record['gray'], record['masked']
    args = (data['habitat'], gray.shape[1:], data['deck'], data['grove'])
    assert measure(job, *args) == grain
    with TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        shutil.copy(job/'ref.png', tmp)
        def reject(images, hidden, indices=ids):
            np.savez(tmp/'views.npz', indices=indices, gray=images, masked=hidden)
            assert measure(tmp, *args) is None
        for j in range(3):
            altered = gray.copy()
            altered[j] = gray[(j+1) % 3]
            reject(altered, masks)
            altered[j] = 128
            reject(altered, masks)
            hidden = masks.copy()
            hidden[j] = True
            reject(gray, hidden)
        reject(gray, masks, ids[::-1])
        # A legacy save may refer to an unrelated capture, even if frame
        # numbers match. Reject either a wrong seed or a mismatched ref.
        data.pop('surfaceVersion', None)
        data.pop('grain')
        (tmp/'scene').mkdir()
        shutil.copy(job/'scene/image.png', tmp/'scene')
        np.savez(tmp/'views.npz', indices=ids, gray=gray, masked=masks)
        (tmp/'world.json').write_text(json.dumps(info))
        assert recover(tmp)['grain'] == grain
        data['seed'] ^= 1
        (tmp/'world.json').write_text(json.dumps(info))
        assert recover(tmp) is None
        data['seed'] ^= 1
        (tmp/'world.json').write_text(json.dumps(info))
        cv2.imwrite(str(tmp/'ref.png'), gray[1])
        assert recover(tmp) is None and measure(tmp, *args) is None
        data['grain'] = grain

    start, duration = info['film']
    _, frames = read(job/'video.mp4', max(0, start-.005), start+duration)
    frames, _ = letterbox(frames)
    scores, control, total, matched = [], [], 0, 0
    for i, bgr in enumerate(frames):
        frame = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        if i in ids:
            assert np.array_equal(frame, gray[ids.index(i)])
            continue
        total += 1
        prev = len(scores)
        nearest = int(np.argmin(np.abs(np.array(ids)-i)))
        for patch, x, y in coordinates(data, gray, masks, frame, nearest):
            x, y = [v.astype('float32') for v in np.broadcast_arrays(x, y)]
            clear = (masks[nearest] == 0).astype('uint8')*255
            if cv2.remap(clear, x, y, cv2.INTER_LINEAR).min() < 255:
                continue
            actual = _detail(cv2.remap(frame.astype('float32'), x, y, cv2.INTER_LINEAR))
            if actual.std() < .65:
                continue
            saved = np.frombuffer(base64.b64decode(patch['values']), 'uint8').reshape(x.shape)
            scores.append(np.corrcoef(saved.ravel(), actual.ravel())[0, 1])
            control.append(np.corrcoef(saved.ravel(), actual[::-1, ::-1].ravel())[0, 1])
        matched += len(scores) > prev
    print(job.name, grain['style'], 'frames', matched, '/', total, 'patches', len(scores),
          'median correlation', round(float(np.median(scores)), 3),
          'rotated', round(float(np.median(control)), 3))
    assert matched >= total*.5 and np.median(scores) > max(.25, np.median(control)+.15)


if __name__ == '__main__':
    cv2.setNumThreads(1)
    for directory in sys.argv[1:]:
        check(Path(directory))
