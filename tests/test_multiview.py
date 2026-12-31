"""Known translations, a static camera, masked foreground and planted feet."""
import sys
from pathlib import Path
import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'studio'))
from multiview import estimate
from footlock import stabilize

rng = np.random.default_rng(24)
h, w = 360, 640
K = np.array([[480., 0, w/2], [0, 480., h/2], [0, 0, 1]])
ref = cv2.GaussianBlur(rng.integers(0, 255, (h, w), dtype='uint8'), (3, 3), 0)
depth = np.repeat(np.array([3., 6., 9.]), 120)[:, None] * np.ones((h, w))
gray = [ref]
for dx in (-.15, .15):
    gray.append(np.vstack([np.roll(row, int(-480*dx/z)) for row, z in zip(ref, depth[:, 0])]))
mask = np.zeros_like(gray)
mask[:, 40:110, 80:410] = 1
guess = depth * (1 + rng.normal(0, .045, depth.shape))
support, report = estimate(gray, mask, guess, K)
assert report['consistent'] > 100, report
points, old, new = support
x, y = points.astype(int).T
assert not mask[0, y, x].any()
truth = depth[y, x]
before = np.median(abs(old / truth - 1))
after = np.median(abs((old * (new / old)**.65) / truth - 1))
print('synthetic median relative depth error (matched points):', before, after)
assert after < before
assert estimate([ref]*3, mask, depth, K)[0] is None
track = np.zeros((12, 3))
track[:, 0] = np.arange(12)*.012
track[5:8, 1] = [.13, .3, .13]
feet = np.zeros((12, 50, 3))
result, stats = stabilize(track, feet, 1.)
assert stats['after'] < stats['before']
assert np.array_equal(track[:, 1], result[:, 1]) and np.array_equal(result[5:8], track[5:8])
print('contact drift:', stats)

# Two rigid tubes at different depths. Perturb the pose scales independently,
# so the per-view depths differ but the ratio must stay invariant.
from multiview import relative_depth

centres = [-.093, .156]
poses = [dict(rotation=np.eye(3).tolist(),centre=[x*gain,0,0])
         for x,gain in zip(centres,(.91,1.18))]
def tube(distance):
    p = np.column_stack((np.linspace(380,450,36),np.linspace(45,310,36)))
    return p,[p-[K[0,0]*x/distance,0] for x in centres]

near,far = tube(5.5),tube(8.25)
ratio = relative_depth([near,far],poses,K)
assert ratio['ratio']==1.5 and ratio['counts']==[36,36],ratio
assert relative_depth([near,far],poses[:1],K) is None
assert relative_depth([near,tube(80)],poses,K) is None
far[1][1][:] = tube(11.5)[1][1]
assert relative_depth([near,far],poses,K) is None
print('two-baseline tube ratio, distant rays and disagreement checks passed')

# Large displacements defeat an unseeded pyramid. A known, non-planar scene
# lets us check metric accuracy independently of descriptor match counts.
def wide_baseline():
    random = np.random.default_rng(24)
    h, w = 420, 760
    lens = np.array([[600., 0, w/2], [0, 600., h/2], [0, 0, 1]])
    ref = cv2.GaussianBlur(random.integers(0, 255, (h, w), dtype='uint8'), (3, 3), 0)
    depth = np.repeat(np.array([4., 6., 8., 12.]), 105)[:, None]*np.ones((h, w))
    mask = np.zeros((3, h, w), 'uint8')
    mask[:, 110:230, 320:480] = 1
    def shift(baseline):
        return np.vstack([np.roll(row, int(-600*baseline/z)) for row, z in zip(ref, depth[:, 0])])
    def turn(theta):
        rotation = cv2.Rodrigues(np.array([0., theta, 0.]))[0]
        return cv2.warpPerspective(ref, lens@rotation@np.linalg.inv(lens), (w, h))
    guess = depth*(1+random.normal(0, .045, depth.shape))
    for baseline in (1.2, -.84):
        measured, report = estimate([ref, shift(baseline), shift(.72)], mask, guess, lens)
        assert report.get('method') == 'wide' and report['consistent'] > 200
        p, old, new = measured
        for view, blocked in zip(report['wideTracks'], mask):
            x, y = np.rint(view).astype(int).T
            assert not blocked[y, x].any()
        x, y = p.astype(int).T
        truth = depth[y, x]
        before = np.median(abs(old/truth-1))
        after = np.median(abs(old*(new/old)**.65/truth-1))
        print('wide', baseline, 'consistent', len(p), 'median relative error', before, after)
        assert after < .55*before and after < .018
    for q, r in [(np.roll(ref, 78, 1), np.roll(ref, -103, 1)),
                 (turn(.17), turn(-.14)), (shift(.84), shift(.84))]:
        assert estimate([ref, q, r], mask, guess, lens)[0] is None
    assert estimate([ref, shift(.84), shift(.72)], np.ones_like(mask), guess, lens)[0] is None


wide_baseline()
