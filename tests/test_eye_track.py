"""Check the detector independently of a particular clip or stored mesh."""
import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'studio'))
from eye_track import measure


def sample(cx=206, h=12, side=1, opaque=True):
    y, x = np.ogrid[:320, :320]
    u, v = (x-cx)/14, (y-85)/max(h, 1)
    a = np.full((320, 320, 4), [162, 126, 103, 255], np.uint8)
    a[u*u+v*v < 1.8] = [64, 32, 16, 255]
    if h:
        a[u*u+v*v < 1] = [239, 234, 225, 255]
        a[(u-.61*side)**2 + (v-.4)**2 < .25**2] = [40, 21, 17, 255]
    if not opaque:
        a[:, :, 3] = 0
    return a


class EyeTrack(unittest.TestCase):
    def test_mirrored_profiles_and_blink(self):
        for side in (-1, 1):
            seq = [sample(160+side*(42+i), h, side) for i,h in enumerate([12]*6+[10,6,0])]
            record = measure(seq)
            self.assertGreaterEqual(record['support'], 5)
            self.assertGreater(record['gaze'][0], .35)
            self.assertGreater(record['gaze'][1], .15)
            self.assertEqual(record['open'][-1], 0.)
            self.assertGreater(record['open'][-2], 0.)
            self.assertLess(record['open'][-2], 1.)
            self.assertEqual(len(record['open']), len(seq))
            json.dumps(record, allow_nan=False)

    def test_three_frame_blink_on_a_tilt(self):
        # Both partial whites are too small for the ordinary profile test.
        def pair(dx, closed=False, second=True, hidden=False):
            y, x = np.ogrid[:320, :320]
            f = np.full((320, 320, 4), [162, 126, 103, 255], np.uint8)
            centers = [(190+dx, 96)]
            if second:
                centers.append((225+dx, 74))
            for cx,cy in centers:
                f[((x-cx)/14)**2+((y-cy)/12)**2 < 1] = [64,32,16,255]
                if not closed:
                    f[((x-cx)/6)**2+((y-cy)/3.8)**2 < 1] = [248,242,239,255]
            if hidden:
                f[:, :, 3] = 0
            return f

        def sequence(mid, last=None):
            return [sample()]*4 + [pair(-12), mid, pair(12) if last is None else last] + [sample()]*4

        clip = sequence(pair(0, True))
        for frames in (clip, clip[::-1], [f[:, ::-1] for f in clip]):
            record = measure(frames)
            self.assertAlmostEqual(record['tilt'], np.arctan2(22,35), places=3)
            self.assertEqual(record['open'][5], 0.)
            for frame in (4,6):
                self.assertTrue(0.1 < record['open'][frame] < .5)
            json.dumps(record, allow_nan=False)
        for frames in (sequence(pair(0, True, hidden=True)), sequence(pair(0, True, second=False)),
                       sequence(pair(0)), sequence(pair(0, True), pair(71)),
                       sequence(pair(0, True), pair(12, second=False))):
            record = measure(frames)
            self.assertNotIn('tilt', record)
            self.assertEqual(record['open'], [1.]*11)

    def test_occlusion_is_not_a_blink(self):
        result = measure([sample()]*5+[sample(opaque=False)]+[sample()]*3)
        self.assertIsNotNone(result)
        self.assertEqual(result['open'], [1.]*9)

    def test_insufficient_or_inconsistent_evidence(self):
        self.assertIsNone(measure([sample()]*3))
        self.assertIsNone(measure([sample()]*3+[sample(opaque=False)]*6))
        self.assertIsNone(measure([sample(side=1),sample(side=-1)]*5))
        self.assertIsNone(measure([sample()[:, :, :3]]*8))
        self.assertIsNone(measure([sample(160)]*8))
        self.assertIsNone(measure([sample()]*65))


if __name__ == '__main__':
    unittest.main()
