"""Compare the fast suspension-line scan with the original peak detector."""
import sys
from pathlib import Path

import numpy as np
from scipy.signal import find_peaks

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from hangers import _rope_peaks


def test_peaks():
    rng = np.random.default_rng(45)
    for data in ([1, 0, .265, 0, 1], [0]*234, [1]*234, [0, 1, 1, 0],
                 [0, .27, .27, .27, 0, .46, .46, 0], [0, .5]+[0]*15+[.75, 0]):
        scores = np.array(data)
        assert _rope_peaks(scores) == find_peaks(scores, distance=16, height=.265)[0].tolist()
    for _ in range(1000):
        scores = rng.random(234)
        scores[11:17] = scores[11]
        scores[100:103] = scores[100]
        assert _rope_peaks(scores) == find_peaks(scores, distance=16, height=.265)[0].tolist()


if __name__ == '__main__':
    test_peaks()
