"""Repeat the desert survey on six overlapping triples without modifying the source.

Run in the composition environment, passing the converted desert folder and
the Python executable used by the camera/depth pipeline. The fixture has a
24 fps source and a 12 fps tracking timeline, starting on the first frame.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from unittest.mock import patch

import cv2
import numpy as np

studio = Path(__file__).resolve().parents[1]/'studio'
sys.path.insert(0, str(studio))
from landform import build
from multiview import side_chroma


def compare_relief(reference, previous, variants):
    # Scale is estimated again with each camera fit. Compare shape at
    # matching image bearings, removing only one global scale per pair.
    def rays(rock):
        x,z,*_ = np.array(rock['profile']).T
        d=2-z
        return x/d,d
    errors=[[],[]]
    for views,rock in variants:
        u,d=rays(rock)
        ok=np.asarray(rock['relief']['hits'])>0
        d=d[ok]
        row=[]
        for j,candidate in enumerate((previous,reference)):
            bearing,depth=rays(candidate)
            pred=np.interp(u[ok],bearing,depth)
            err=np.abs(pred/d*np.median(d/pred)-1)
            errors[j].extend(err)
            row.append(round(float(np.mean(err)),7))
        print('rock',views,len(d),row,flush=True)
    stats=[np.round([np.mean(a),np.percentile(a,90),max(a)],7).tolist() for a in errors]
    print('relative shape residual',len(errors[0]),stats,flush=True)
    assert len(errors[0])>=50 and stats[1][0]<.55*stats[0][0]


def edge_samples(rock, poses, frames):
    """Locate both dark-to-light edges in frames excluded from the render fit.

    The measured face fixes only a search window. Detect each contrast
    maximum before receiving any geometry of the generated back.
    """
    cam = rock['relief']['camera']
    assert not cam.get('basis') and len(poses) == 6
    assert set(poses).isdisjoint(rock['relief']['frames'])
    rows = []
    for index, entry in sorted(poses.items()):
        pose = entry['pose']
        image = frames[index].astype(float)
        centre = np.array(pose['centre'])*entry['scale']
        rotation = np.array(pose['rotation'])
        K = np.array([[cam['fx'], 0, cam['width']/2],
                      [0, cam['fy'], cam['height']/2], [0, 0, 1.]])
        projection = K @ rotation @ np.column_stack((np.diag([1, -1, -1]),
                                                       [0, cam['eye'], 2]-centre))
        ends = []
        for side, n in enumerate((0, -1)):
            x, z, height = rock['profile'][n][:3]
            base = rock['relief']['base'][n]
            hits = []
            for fraction in np.linspace(.22, .78, 9):
                a, b, c = projection @ [x, base+fraction*height, z, 1.]
                u, v = round(a/c), round(b/c)
                if not (18 <= u < image.shape[1]-18 and 1 <= v < image.shape[0]-1):
                    continue
                r = np.arange(u-16, u+17)
                line = image[v-1:v+2].mean(0)
                score = (line[r-2]+line[r-1]-line[r+1]-line[r+2])*(.5-side)
                k = int(np.argmax(score))
                if not 0 < k < len(r)-1 or score[k] < 26:
                    continue
                curvature = score[k-1]+score[k+1]-2*score[k]
                if curvature >= 0:
                    continue
                x_edge = r[k]+.5*(score[k-1]-score[k+1])/curvature
                hits.append([v, float(x_edge)])
            assert len(hits) >= 6
            ends.append(hits)
        rows.append(dict(frame=index, projection=projection.tolist(), ends=ends))
    return rows


def sweep(source, python, job):
    read = lambda name: json.loads((source/name).read_text())
    info, camera = read('world.json'), read('scene/camera.json')
    with np.load(source/'views.npz') as data:
        ids = data['indices'].tolist()
        gray, blocked = data['gray'], data['masked']
    assert ids == [0, 16, 7], 'Expected the original 17-frame desert take'
    h, w = gray.shape[1:]
    cap = cv2.VideoCapture(str(source/'video.mp4'))
    frames, colours = [], []
    try:
        for i in range(33):
            ok, image = cap.read()
            assert ok
            if i%2 == 0:
                colours.append(image[:h, :w])
                frames.append(cv2.cvtColor(image[:h, :w], cv2.COLOR_BGR2GRAY))
    finally:
        cap.release()
    assert all(np.abs(frames[i].astype(float)-g).mean() < .5 for i, g in zip(ids, gray))

    def mask_at(i):
        if i in ids:
            return blocked[ids.index(i)]
        # The actor was not segmented again. Exclude both neighbouring
        # masks plus a small rim, conservatively losing some background.
        other = 0 if i < 7 else 1
        return cv2.dilate(blocked[other] | blocked[2], np.ones((7, 7), 'uint8'))

    for name in ('scene/image.png', 'scene/camera.json', 'around/paint.json', 'ref.png', 'hole.png'):
        (job/name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source/name, job/name)
    baseline = job/'clean.ply'
    shutil.copyfile(source/'scene/sharp.ply', baseline)
    subprocess.run([python, studio/'clean.py', baseline], check=True)
    run = ('from pathlib import Path; import cv2, multiview, sys; '
           'cv2.setNumThreads(5); multiview.run(Path(sys.argv[1]))')
    results,rocks,contacts = [],[],[]
    auxiliary = {}
    for a, b in [(16, 7), (16, 6), (16, 8), (15, 7), (14, 7), (13, 5)]:
        views = [0, a, b]
        np.savez_compressed(job/'views.npz', indices=views, separated=True,
                            chroma=side_chroma([colours[a], colours[b]]),
                            gray=[frames[i] for i in views], masked=[mask_at(i) for i in views])
        shutil.copyfile(baseline, job/'scene/scene.ply')
        subprocess.run([python, '-c', run, str(job)], check=True, cwd=studio, stdout=subprocess.DEVNULL)
        report = json.loads((job/'multiview.json').read_text())
        assert report.get('applied'), (views, report)
        survey = build(job, info, camera)
        rail = survey.get('rail') or {}
        assert rail.get('method') == 'oblique' and len(rail['levels']) == 6, views
        if os.getenv('WIRE_HOLDOUT') or os.getenv('STONE_HOLDOUT'):
            # The walk and all validation cameras see the same reference.
            # Remove the arbitrary scale of each reconstruction before
            # projecting the fixed browser mesh into unused video frames.
            focal = rail['camera']['fx']
            if not auxiliary and a==16 and b==7:
                base_depth = rail['sourceDepth']
            count = sum(bool(v) for s in rail.get('cables',[]) for v in s['lines'])
            print('wire sections',views,count,flush=True)
            assert count>=8
            for n,pose in zip(views[1:],report['poses']):
                if n in ids:
                    continue
                auxiliary[n] = dict(pose=pose, fx=focal, fy=rail['camera']['fy'],
                                    scale=survey['scale']*info['grow']*base_depth/rail['sourceDepth'])
        columns = [a['pixel'][0] for a in rail['anchors']]
        pins = {a['pixel'][0]:a['contact']['rows'] for a in rail['anchors'] if 'contact' in a}
        print('post ends',views,pins,flush=True)
        assert len(pins)>=4 and all(np.ptp(v)<=3 for v in pins.values())
        contacts.append(dict(views=views,posts=pins))
        assert len(columns) >= 7 and len(set(columns)) == len(columns)
        assert len(survey['outcrops']) == 1
        rock = survey['outcrops'][0]
        surface=rock['relief']
        assert sum(surface['feet'])>=6 and sum(n>0 for n in surface['hits'])>=10
        assert sum(p[-1]>0 for p in surface['cap'])>=6
        assert [end['side'] for end in surface['flanks']] == [0, 1]
        for end in surface['flanks']:
            assert [check[0] for check in end['views']] == views
            assert all(n>=6 and err<.5 for _,n,err,*_ in end['views'])
        if not rocks:
            with patch('rock_surface.refine',return_value=None):
                previous=build(job,info,camera)['outcrops'][0]
            assert 'relief' not in previous
        rocks.append((views,rock))
        ridge = survey['ridge']
        assert ridge['views'] == 3 and len(ridge['angles']) >= 45
        assert max(ridge['alignmentPx']) < 1.5
        reveal = survey['reveal']
        assert reveal and reveal['outside'] >= 5 and reveal['checked'] > 25, (views, reveal)
        assert reveal['chroma'] and reveal['medianDeltaMM'] < 130
        results.append(dict(views=views, reveal=reveal, consistent=report['consistent'], slope=rail['slope'],
                            crest=len(ridge['angles']), registration=ridge['alignmentPx'],
                            posts=columns, box=rock['box'], range=rock['distance']))
        print(json.dumps(results[-1]), flush=True)
    if os.getenv('WIRE_HOLDOUT'):
        assert len(auxiliary)==6
        Path(os.environ['WIRE_HOLDOUT']).write_text(json.dumps(auxiliary))
    if os.getenv('STONE_HOLDOUT'):
        rows = edge_samples(rocks[0][1], auxiliary, frames)
        Path(os.environ['STONE_HOLDOUT']).write_text(json.dumps(rows, allow_nan=False))
    if os.getenv('POST_HOLDOUT'):
        Path(os.environ['POST_HOLDOUT']).write_text(json.dumps(contacts[1:]))
    compare_relief(rocks[0][1],previous,rocks[1:])
    assert np.ptp([r['slope'] for r in results]) < .06
    assert np.ptp([r['range'] for r in results]) < 1.
    assert np.ptp([r['box'] for r in results], axis=0).max() < 8


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('python', type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory:
        sweep(args.source.resolve(), args.python.absolute(), Path(directory))
