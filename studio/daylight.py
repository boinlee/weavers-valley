"""Measure colour bands in an outdoor shot with a registered fence and deck.

These are display colours, not an HDR light probe. In particular, a gradient
on the deck is just a hint for choosing the side of an inferred key light.
"""
import cv2
import numpy as np


def _colours(job, film, ref, views):
    gray, ids = views['gray'], views['indices']
    if not np.array_equal(cv2.cvtColor(ref, cv2.COLOR_RGB2GRAY), gray[0]):
        return
    if 'chroma' in views:
        h, w = gray.shape[1:]
        chroma = views['chroma']
        if chroma.shape != (2, h//4, w//4, 2):
            return
        return [ref] + [cv2.cvtColor(np.dstack((y, cv2.resize(uv, (w,h)))),
                                     cv2.COLOR_YCrCb2RGB)
                        for y,uv in zip(gray[1:],chroma)]
    # Older stationary shots saved only luminance. Never borrow colours
    # from another cut, even if the requested times happen to be in range.
    video = job/'video.mp4'
    if not video.is_file() or not film or film[1] <= 0:
        return
    from step1_cut import read, letterbox
    if len(ids) != 3 or min(ids) < 0 or len(gray) != 3:
        return
    starts = [film[0]]
    # Older jobs rounded the cut time to hundredths. A 1.4167 s frame
    # was stored as 1.42 s and could be skipped by the decoder. Widen
    # just that boundary and still require three exact pixel matches.
    if film[0] > 0 and all(t == round(t, 2) for t in film):
        starts.insert(0, max(0., film[0]-.005))
    for start in starts:
        _, frames = read(video, start, sum(film))
        if len(frames) <= max(ids):
            continue
        frames,_ = letterbox(frames)
        if all(np.array_equal(cv2.cvtColor(frames[i], cv2.COLOR_BGR2GRAY), y)
               for i,y in zip(ids,gray)):
            return [frames[i][:,:,::-1] for i in ids]


def _bands(image, gray, masked, fence, edge):
    h, w = gray.shape
    top, foot = fence[0], fence[-1]
    if not .1*h < top < foot < edge-.09*h or edge > .93*h:
        return
    # Ignore sharp silhouettes and dilate subject exclusions across the
    # low-resolution chroma footprint. Retain connected open sky only.
    clear = cv2.dilate(masked.astype('uint8'), np.ones((7,7),'uint8')) == 0
    clear &= (gray > 20) & (gray < 246)
    smooth = cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, np.ones((5,5),'uint8')) < 25
    lit = clear[:top] & smooth[:top] & (gray[:top] > 148) & (np.ptp(image[:top],2) < 76)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(lit.astype('uint8'))
    sky = np.zeros_like(lit)
    for i, (x,y,width,height,area) in enumerate(stats[1:],1):
        if y < .08*top and height > .58*top and width > .09*w and area > .028*w*top:
            sky |= labels == i

    def region(a,b,mask):
        values = image[a:b][mask[a:b]]
        if len(values) >= .048*(b-a)*w:
            return np.median(values,axis=0)

    # A high quantile of all grass would sample the bicycle and the shed.
    # Separate the distant sunlit strip from the turf near the deck instead.
    r,g,b = image.astype('int16').transpose(2,0,1)
    turf = clear & smooth & (g-b >= 4) & (r-g < 30) & (g-r < 48)
    span = edge-foot
    bands = [region(0, int(.41*top), sky), region(int(.63*top), top, sky),
             region(foot+int(.36*span), edge-int(.09*span), turf),
             region(foot+int(.06*span), foot+int(.27*span), turf)]
    if any(v is None for v in bands):
        return
    # Estimate a lateral gradient on boards of the same finish. Clip
    # near-black seams, cast shadows and highlights with a robust quantile.
    timber = clear & (r-g > 24) & (g-b < 48) & (r-b > 20)
    ends = []
    for sl in (slice(0,w//3),slice(w-w//3,w)):
        pixels = gray[edge+5:,sl][timber[edge+5:,sl]]
        if len(pixels) < .032*w*(h-edge):
            return
        ends.append(np.percentile(pixels,65))
    return np.array(bands), ends[1]-ends[0]


def estimate(images, gray, masks, ids, panels, deck):
    if (images is None or len(images) != 3 or len(set(ids)) != 3 or
            len(ids) != 3 or len(gray) != 3 or masks.shape != gray.shape or
            [c['frame'] for c in panels['checks']] != list(ids)):
        return
    samples, sides = [], []
    for im,y,mask,check in zip(images, gray, masks, panels['checks']):
        if im.shape != (*y.shape,3):
            return
        result = _bands(im, y, mask, check['rows'], deck['edge'])
        if result is None:
            return
        samples.append(result[0])
        sides.append(result[1])
    if np.max(np.ptp(samples,axis=0)) > 22:
        return
    colours = np.rint(np.median(samples,axis=0)).astype(int)
    if np.mean(colours[:2])-np.mean(colours[2:]) < 38:
        return
    side = 1 if min(sides) > 6 else -1 if max(sides) < -6 else 0
    return dict(frames=list(map(int,ids)), side=side,
                **dict(zip(('sky','horizon','lawn','verge'),colours.tolist())))


def measure(job, film, ref, panels, deck):
    with np.load(job/'views.npz') as v:
        images = _colours(job,film,ref,v)
        return estimate(images,v['gray'],v['masked'],v['indices'],panels,deck)
