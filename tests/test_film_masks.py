"""Verify the two observation masks without loading an existing world."""
import base64
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "studio"))
from mesh_color import film_masks


def encoded(*values):
    return base64.b64encode(bytes(values)).decode("ascii")


class FilmMasks(unittest.TestCase):
    def setUp(self):
        # The last sample crosses a byte boundary. Only sample 8 repeats.
        self.evidence = dict(v=1, seen=encoded(1, 1), repeated=encoded(0, 1))
        self.neighbors = np.array([[0, 2], [2, 8], [8, 3], [8, 4], [5, 6]])
        self.weights = np.array([[1, 100], [3, 2], [2, 2], [3, 1], [1, 2]])

    def transfer(self, evidence):
        return film_masks(dict(count=9, filmColor=evidence), self.neighbors, self.weights)

    def test_any_observation_protects_but_only_a_majority_can_donate(self):
        self.assertEqual(self.transfer(self.evidence),
                         dict(v=1, count=5, seen=encoded(15), repeated=encoded(8)))

    def test_legacy_and_damaged_masks_are_ignored(self):
        self.assertIsNone(film_masks({}, self.neighbors, self.weights))
        for change in [dict(v=2), dict(seen=None), dict(seen="!!"),
                       dict(repeated=encoded(0)), dict(seen=encoded(0, 0)),
                       dict(repeated=encoded(0, 1, 0))]:
            with self.subTest(change=change):
                self.assertIsNone(self.transfer({**self.evidence, **change}))


if __name__ == "__main__":
    unittest.main()
