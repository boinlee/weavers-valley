"""Read a legacy terrain survey without modifying the saved world.

Invoked with the local composition interpreter. Only verified measurements
and generated mesh descriptions leave this process, never the raw views.
"""
import contextlib
import json
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
import zlib

import cv2
import numpy as np


def _retry_wide(job, info, camera, ref, frames):
    """Older moving-camera jobs predate wide-baseline feature matching."""
    if not info.get('moving_camera') or not (job/'multiview.json').is_file():
        return
    prior = json.loads((job/'multiview.json').read_text())
    if (prior.get('indices') != frames or prior.get('applied') is not False or
            prior.get('reason') not in ('low_or_excessive_parallax', 'few_tracks',
                                        'unstable_pose', 'inconsistent_depths')):
        return
    from daylight import _colours
    from landform import build, cloud_view
    from multiview import refine, side_chroma
    with np.load(job/'views.npz') as views:
        if 'separated' in views:
            return
        images = _colours(job, info.get('film'), cv2.cvtColor(ref, cv2.COLOR_BGR2RGB), views)
        if images is None:
            return
        gray, masked = views['gray'], views['masked']
    # Keep the corrected surface private. Only touched pages of the
    # original PLY are copied. Both near and far projections read them.
    cloud = cloud_view(job, private=True)
    with TemporaryDirectory() as temp:
        scratch = Path(temp)
        for name in ('scene/image.png', 'scene/camera.json',
                     'ref.png', 'hole.png', 'around/paint.json', 'track.json'):
            if (job/name).is_file():
                (scratch/name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(job/name, scratch/name)
        np.savez(scratch/'views.npz', indices=frames, gray=gray, masked=masked,
                 separated=True, chroma=side_chroma([im[:, :, ::-1] for im in images[1:]]))
        report = refine(scratch, private_cloud=cloud)
        if (not report.get('applied') or report.get('method') != 'wide' or
                report.get('indices') != frames or len(report.get('poses', [])) != 2):
            return
        (scratch/'multiview.json').write_text(json.dumps(report))
        fresh = build(scratch, info, camera, cloud=cloud)
        if fresh.get('tracks', 0) <= info['landscape'].get('tracks', 0):
            return
        return fresh


def recover(job):
    info = json.loads((job/'world.json').read_text())
    old = info.get('landscape') or {}
    frames = old.get('frames') or []
    if len(frames) != 3 or len(set(frames)) != 3:
        return
    trees = old.get('grove') or []
    fit_crowns = (not old.get('crownVersion') and old.get('floorFrame') and
                  any(t.get('crown') and t.get('checks') and not t.get('envelope') for t in trees))
    court = old.get('courtyard') or {}
    wall = court.get('window')
    fit_panes = wall and not wall.get('paneVersion') and not wall.get('panes')
    fence = court.get('fence')
    panels = old.get('panels')
    fit_run = fence and panels and not fence.get('runVersion') and not fence.get('run')
    from fixed_yard import candidate
    fit_fixed = candidate(old)
    from post_views import candidate as lost_post
    fit_post = lost_post(old.get('rail'))
    from frost_stone import candidate as ice_candidate
    fit_ice = ice_candidate(old)
    from rock_flank import candidate as flank_candidate
    fit_flank = flank_candidate(old)
    if (old.get('surfaceVersion') or old.get('grain')) and not (fit_crowns or fit_panes or fit_run or fit_fixed or fit_post or fit_ice or fit_flank):
        return
    photo = cv2.imread(str(job/'scene/image.png'))
    if photo is None:
        return
    image = cv2.cvtColor(photo, cv2.COLOR_BGR2RGB)
    h, w = image.shape[:2]
    if w > 1200:
        image = cv2.resize(image, (1200, round(h*1200/w)), interpolation=cv2.INTER_AREA)
    seed = zlib.crc32(cv2.resize(image, (32, 18)).tobytes())
    if seed != old.get('seed'):
        return
    with np.load(job/'views.npz') as views:
        if views['indices'].tolist() != frames:
            return
        gray, masked = views['gray'], views['masked']
        if gray.ndim != 3 or gray.shape[0] != 3 or masked.shape != gray.shape:
            return
        if any(np.array_equal(gray[a], gray[b]) for a, b in ((0, 1), (1, 2), (0, 2))):
            return
        ref = cv2.imread(str(job/'ref.png'))
        if ref is None or not np.array_equal(gray[0], cv2.cvtColor(ref, cv2.COLOR_BGR2GRAY)):
            return
        details = {}
        if fit_flank and old.get('scale') and info.get('grow'):
            from rock_flank import recover as fit_ends
            try:
                ends = fit_ends(job, old, gray, masked, info['grow']*old['scale'])
            except (OSError, KeyError, ValueError, TypeError, IndexError, ArithmeticError, np.linalg.LinAlgError):
                ends = None
            if ends:
                details['rockEnds'] = ends
        if fit_ice:
            from frost_stone import survey as frost_survey
            try:
                stones = frost_survey(job, old['vertical'], frames)
            except (cv2.error, OSError, KeyError, ValueError, TypeError, IndexError):
                stones = None
            if stones:
                details['frostStones'] = stones
        if fit_post and old.get('scale') and info.get('grow'):
            from post_views import recover as post_views
            extra = post_views(job, old['rail'], frames, old['scale']*info['grow'])
            if extra:
                details['postViews'] = extra
        if fit_fixed:
            from fixed_yard import recover as fixed_patch
            try:
                patch = fixed_patch(job, info, image, ref, gray, masked, frames)
            except (cv2.error, KeyError, IndexError, OSError, TypeError, ValueError,
                    AttributeError, ArithmeticError, np.linalg.LinAlgError):
                # Missing optional calibration must not veto unrelated
                # colour or terrain evidence from an older save.
                patch = None
            if patch:
                details['fixedYard'] = patch
        if (fit_panes or fit_run) and (job/'multiview.json').is_file():
            from panes import measure
            report = json.loads((job/'multiview.json').read_text())
            poses = report.get('poses') or []
            window = old.get('window') or {}
            if (report.get('applied') and report.get('indices') == frames and len(poses) == 2
                    and len(court.get('baseline', [])) == 2):
                shifts = np.sign([p['centre'][0] for p in poses])*court['baseline']
                if (job/'hole.png').is_file():
                    hole = cv2.imread(str(job/'hole.png'), 0)
                    masked[0][cv2.resize(hole, (gray.shape[2], gray.shape[1]), interpolation=cv2.INTER_NEAREST)>0] = 1
                if fit_panes and [v['frame'] for v in window.get('checks', [])] == frames:
                    panes = measure(gray, masked, court['camera'], wall, window, shifts)
                    if panes:
                        details['panes'] = panes
                if fit_run and [v['frame'] for v in panels.get('checks', [])] == frames:
                    from fence_run import measure as fence_run
                    run = fence_run(gray, masked, cv2.cvtColor(ref, cv2.COLOR_BGR2RGB),
                                    court['camera'], fence, panels, shifts)
                    if run:
                        details['fenceRun'] = run
        if fit_crowns and (job/'scene/camera.json').is_file():
            from crown import measure
            camera = json.loads((job/'scene/camera.json').read_text())
            h, w = image.shape[:2]
            fx = camera['focal_px'] * w / camera['width']
            fy = camera['focal_px'] * h / camera['height']
            planes = [cv2.resize(g, (w, h)) for g in gray]
            masks = [cv2.resize((m == 0).astype('uint8'), (w, h), interpolation=cv2.INTER_NEAREST)
                     for m in masked]
            if (job/'hole.png').is_file():
                hole = cv2.imread(str(job/'hole.png'), 0)
                masks[0][cv2.resize(hole, (w, h), interpolation=cv2.INTER_NEAREST) > 0] = 0
            crowns = measure(trees, planes, masks, frames, old['floorFrame'], fx, fy)
            if crowns:
                details['crowns'] = crowns
    supplemental = dict(seed=seed, frames=frames, **details) if details else None
    if old.get('surfaceVersion') or old.get('grain'):
        return supplemental
    if 'grove' not in old:
        # The first mesh format only carried the ground and post samples.
        # All objects share the rebuilt coordinate frame, so use it whole.
        from landform import build
        camera = json.loads((job/'scene/camera.json').read_text())
        try:
            fresh = _retry_wide(job, info, camera, ref, frames)
        except (cv2.error, KeyError, IndexError, OSError, TypeError, ValueError, np.linalg.LinAlgError):
            fresh = None
        if not fresh:
            fresh = build(job, info, camera)
        if fresh.get('frames') != frames or fresh.get('seed') != seed or not fresh.get('tracks'):
            return
        if not any(fresh.get(key) for key in ('grove', 'panels', 'rail', 'outcrops', 'vertical', 'ridge')):
            return
        return dict(seed=seed, frames=frames, landscape=fresh)
    # Preserve more recent surveys, including any improved pose, camera
    # or lighting. Only add the new optional theme and texture records.
    from habitat import measure as layout
    from surface_grain import measure as texture
    shape = image.shape[:2]
    habitat = layout(job, frames, shape, trees, old.get('panels'), old.get('window'))
    if not habitat or old.get('habitat', habitat) != habitat:
        return supplemental
    grain = texture(job, habitat, shape, old.get('deck'), trees)
    if grain or not old.get('habitat'):
        return dict(seed=seed, frames=frames, habitat=habitat, grain=grain, **details)
    return supplemental


if __name__ == '__main__':
    # The server admits just one of these local CPU passes at a time.
    cv2.setNumThreads(max(1, min(4, cv2.getNumberOfCPUs())))
    with contextlib.redirect_stdout(sys.stderr):
        result = recover(Path(sys.argv[1]))
    print(json.dumps(result or {}, ensure_ascii=False, allow_nan=False, separators=(',', ':')))
