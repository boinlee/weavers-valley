"""Stand-in for the one `diso` function TripoSG calls (iso-surface of a signed distance grid), so the
CUDA toolkit is not needed. Runs scikit-image's marching cubes on the CPU, which also saves GPU memory.
Works for either sign convention (TripoSG passes positive-inside values); output vertices are in grid cells."""
import numpy as np
import torch


class DiffDMC:
    def __init__(self, dtype=torch.float32):
        self.device = torch.device("cpu")

    def to(self, device):
        self.device = torch.device(device)
        return self

    def __call__(self, sdf, deform=None, return_quads=False, normalize=False):
        from skimage.measure import marching_cubes
        a = sdf.detach().float().cpu().numpy()
        known = np.isfinite(a)                      # TripoSG evaluates only cells near the surface
        if not known.any() or a[known].min() >= 0 or a[known].max() <= 0:
            raise ValueError("no surface in the grid")
        lo = [max(0, int(np.nonzero(known.any(axis=tuple(j for j in range(3) if j != i)))[0][0]) - 1) for i in range(3)]
        hi = [int(np.nonzero(known.any(axis=tuple(j for j in range(3) if j != i)))[0][-1]) + 2 for i in range(3)]
        box = tuple(slice(l, h) for l, h in zip(lo, hi))
        a = np.pad(a[box], 1, constant_values=np.nan)
        # cells TripoSG skipped are fully inside or fully outside: each unknown region takes the sign it touches
        from scipy.ndimage import label
        lab, n = label(np.isnan(a))
        vote = np.zeros(n + 1)
        for ax in range(3):
            p, q = [slice(None)] * 3, [slice(None)] * 3
            p[ax], q[ax] = slice(None, -1), slice(1, None)
            for i, j in ((tuple(p), tuple(q)), (tuple(q), tuple(p))):
                m = (lab[i] > 0) & (lab[j] == 0)
                vote += np.bincount(lab[i][m], weights=np.sign(a[j][m]), minlength=n + 1)
        fill = np.where(vote < 0, -1.0, 1.0).astype(np.float32) * float(np.nanmax(np.abs(a)))
        a = np.where(lab > 0, fill[lab], a)
        v, f, _, _ = marching_cubes(a, 0.0, allow_degenerate=False)
        v = v - 1 + np.array(lo, dtype=v.dtype)
        # TripoSG flips the face order afterwards (diso's faces point inward): hand over the same orientation
        # (all faces: the sum over only a part of a closed surface says nothing about its orientation)
        t = (v - v.mean(0)).astype(np.float64)[f]; vol = np.einsum("ij,ij->", t[:, 0], np.cross(t[:, 1], t[:, 2]))
        if vol > 0:
            f = f[:, ::-1]
        return torch.from_numpy(np.ascontiguousarray(v)).float(), torch.from_numpy(np.ascontiguousarray(f)).long()
