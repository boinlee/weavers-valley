"""Recover local bending between sparse scene views without inventing parallax."""
import json

import cv2
import numpy as np


def source_frames(job, indices, *, verified_window=None):
    """Reuse the cut decoder only when its timebase and all saved views agree."""
    from step1_cut import read, letterbox
    video = next(job.glob('video.*'), None)
    if not video or not (job/'track.json').exists() or not (job/'views.npz').exists():
        return
    track = json.loads((job/'track.json').read_text())
    window = track.get('source') or {}
    n = track.get('frames', 0)
    legacy = 'timed' not in window
    if (track.get('kind') != 'film' or track.get('moving_camera') or
            not (legacy or window.get('timed')) or not 6 <= n <= 49 or
            not 0 < window.get('seconds',0) <= 5 or len(indices) == 0):
        return
    # Earlier saves rounded a count/rate duration to centiseconds. Only
    # recover one if the first and last chosen images bookend the clip.
    if legacy and (indices[0] != 0 or n-1 not in indices or len(set(indices)) != 3 or
                   track.get('reverse') or not 0 < track.get('fps',0) <= 12 or
                   abs(window['seconds']-n/track['fps']) > .0051):
        return
    local = np.asarray(indices)-indices[0]
    if local.min() < 0 or local.max() >= n:
        return
    with np.load(job/'views.npz') as views:
        if bool(views['separated']) or not np.array_equal(indices, views['indices']):
            return
        saved = views['gray']
    start = window['start']
    times, images = read(video, start, start + window['seconds'])
    if len(images) != n or np.max(abs((times-start)*track['fps']-np.arange(n))) > .45:
        return
    height,width = images[0].shape[:2]
    images, (left,top) = letterbox(images)
    gray = np.stack([cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in images])
    if not np.array_equal(gray[local], saved):
        return
    if legacy:
        # Reject a different movie, a skipped shot boundary or a temporal
        # offset. A nearby cut can fall between the last two 12 Hz samples.
        if (abs(times[0]-start)>.00051 or len(saved)!=3 or
                any(np.array_equal(saved[i],saved[j]) for i,j in ((0,1),(0,2),(1,2)))):
            return
        from step1_cut import segment, source_window, Bad
        try:
            begin, end, _, _ = segment(video, .5*(times[0]+times[-1]), .5*window['seconds']+.05)
        except Bad:
            return
        if begin>times[0]+.0001 or end<=times[-1]+.0001:
            return
        if verified_window is not None:
            verified_window.update(source_window(times,0,n,end,0,track['fps']))
    return gray, (times-start).round(6), (left,top,width,height)


def _flow(a, b, points):
    args = dict(winSize=(17, 17), maxLevel=3, minEigThreshold=.00004)
    q, ok, error = cv2.calcOpticalFlowPyrLK(a, b, points, None, **args)
    p, back, _ = cv2.calcOpticalFlowPyrLK(b, a, q, None, **args)
    good = ((ok[:, 0] > 0) & (back[:, 0] > 0) & (error[:, 0] < 24) &
            (np.linalg.norm(p-points, axis=1) < 1.2))
    return q-points, good


def profile(gray, patch, valid, fx, fy, distance):
    """Track the upper, middle and lower body independently with planted feet.

    Coordinates are object-space metres, from the sole upwards. No relative
    camera depth can be recovered from a fixed view. A row of the mesh moves
    as a unit, preserving the thickness of the completed back.
    """
    if gray is None or len(gray) < 6:
        return
    h,w = patch.shape
    if gray[0].shape != patch.shape:
        gray = [cv2.resize(g, (w,h), interpolation=cv2.INTER_AREA) for g in gray]
    rows = np.flatnonzero(patch.any(axis=1))
    if len(rows) < 60:
        return
    height = rows[-1]-rows[0]+1
    far = (valid>0) & (cv2.dilate(patch.astype('uint8'), np.ones((37,37),'uint8')) == 0)
    fg = cv2.goodFeaturesToTrack(gray[0], 220, .001, 4, mask=patch.astype('uint8'))
    bg = cv2.goodFeaturesToTrack(gray[0], 450, .006, 10, mask=far.astype('uint8'))
    if fg is None or len(fg)<16 or bg is None or len(bg)<45:
        return
    points = np.concatenate([fg[:,0], bg[:,0]])
    u = (rows[-1]-fg[:,0,1])/height
    levels = np.array([.13, .32, .49, .7, .9])
    times = sorted(set(np.linspace(0, len(gray)-1, min(len(gray),25)).round().astype(int)))
    poses = [[0]+[0.]*(2*len(levels))]
    counts = []
    for t in times[1:]:
        delta, ok = _flow(gray[0], gray[t], points)
        good = ok[len(fg):]
        background = delta[len(fg):][good]
        if (len(background)<35 or np.ptp(bg[good,0,0])<w*.4 or
                np.percentile(np.linalg.norm(background,axis=1),80)>1.8):
            return
        residual = delta[:len(fg)]-np.median(background,axis=0)
        use = ok[:len(fg)] & (np.linalg.norm(residual,axis=1)<.23*height)
        if (use & (u<.13) & (np.linalg.norm(residual,axis=1)<2)).sum()<2:
            continue
        # Skip a blink or occlusion instead of pinning the head back to rest.
        if (use & (u>.78)).sum()<4 or (use & (u>.2) & (u<.75)).sum()<4:
            continue
        flow = [np.zeros(2)]
        for level, width in zip(levels[1:], (.145,.15,.105,.117)):
            band = use & (abs(u-level) < width)
            if band.sum()<3:
                break
            centre = np.median(residual[band],axis=0)
            if np.median(np.linalg.norm(residual[band]-centre,axis=1))>.045*height:
                break
            # Bound vertical compression and shear at adjacent cross-sections.
            span = (level-levels[len(flow)-1])*height
            flow.append(flow[-1]+np.clip(centre-flow[-1],-.56*span,.46*span))
        if len(flow)!=len(levels):
            continue
        offsets = np.array(flow)*[distance/fx, -distance/fy]
        poses.append([int(t), *offsets.ravel().round(4).tolist()])
        counts.append(int(use.sum()))
    if (len(poses)<max(5,.7*len(times)) or poses[-1][0]!=len(gray)-1 or
            np.diff([row[0] for row in poses]).max()>max(3, .13*len(gray))):
        return
    return dict(levels=levels.tolist(), poses=poses, minTracks=min(counts))
