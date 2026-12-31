"""Fit skin weights of separated legs to all the recorded poses.

Keep the four original joint ids at each vertex. Only their relative
influence may change. The rigid new tips, soles and upper body stay fixed.
"""
import numpy as np
from scipy.sparse import csr_matrix, diags
from scipy.spatial.transform import Rotation


def _simplex(values):
    """Nearest nonnegative weights with unit sum, one row per vertex."""
    ordered = -np.sort(-values, axis=1)
    count = np.arange(1, values.shape[1]+1, dtype=values.dtype)
    shift = ((np.cumsum(ordered, axis=1)-1)/count).max(axis=1)
    return np.maximum(0, values-shift[:, None])


def _fit(points, influences, poses, left, right, pinned):
    """Lengths are in units of body height. Poses have shape N x 4 x T x 3."""
    n, _, frames, _ = poses.shape
    # Each vertex has a 3T-dimensional trajectory. Subtracting the common
    # motion of its four joints preserves every sum-one change of weights.
    basis = (poses-points[:, None, None, :]).reshape(n, 4, -1)
    source = np.tile(points, frames) + np.einsum('ijk,ij->ik', basis, influences)
    basis -= basis.mean(axis=1, keepdims=True)
    rest = np.linalg.norm(points[right]-points[left], axis=1)
    valid = rest > .0025
    if valid.sum() < 100 or not np.isfinite(source).all():
        return

    def lengths(pos):
        edge = (pos[right]-pos[left]).reshape(len(left), frames, 3)
        return edge, np.sqrt(np.einsum('ijk,ijk->ij', edge, edge))

    def strain(span):
        ratio = span[valid]/rest[valid, None]
        return np.array([(ratio > 1.5).sum(), (ratio > 2).sum(),
                         (ratio < .5).sum(), ratio.max()])

    original = lengths(source)[1]
    before = strain(original)
    severe = (original[valid] > 2*rest[valid, None]).sum(axis=0)
    if np.count_nonzero(severe >= 5) < max(3, frames//4):
        return

    # Opposite ends get opposite pulls. Short edges are sensitive to small
    # displacements, but nearly coincident vertices must not dominate.
    stiffness = 1 / np.maximum(.002, rest)**2
    incidence = csr_matrix((np.r_[stiffness, -stiffness],
                            (np.r_[left, right], np.tile(np.arange(len(left)), 2))),
                           shape=(n, len(left)))
    pull = diags(1/np.maximum(abs(incidence).sum(axis=1).A1, 1e-7)) @ incidence
    fidelity, damping = .017, frames*.0008**2
    # Bound the local step by the normalized graph Laplacian (at most
    # two) and the squared norm of this vertex's four motion vectors.
    scale = 2*(1+fidelity)*np.sum(basis*basis, axis=(1, 2)) + damping
    current = last = influences
    for i in range(35):
        delta = current-influences
        motion = np.einsum('ijk,ij->ik', basis, delta)
        edge, span = lengths(source+motion)
        edge *= 1-rest[:, None, None]/np.maximum(span[:, :, None], 1e-7)
        force = pull @ edge.reshape(len(left), -1) - fidelity*motion
        step = np.einsum('ijk,ik->ij', basis, force) - damping*delta
        weights = _simplex(current + step/scale[:, None])
        weights[pinned] = influences[pinned]
        current = weights + i/(i+3)*(weights-last)
        last = weights

    shift = np.einsum('ijk,ij->ik', basis, weights-influences)
    distance = np.linalg.norm(shift.reshape(n, frames, 3), axis=2)
    after = strain(lengths(source+shift)[1])
    # Reject a fit that changes the action to obtain nicer statistics.
    if (not np.isfinite(distance).all() or distance.max() > .04 or
            np.percentile(distance, 99) > .009 or after[0] >= .8*before[0]
            or after[1] >= .7*before[1] or after[2] > before[2] or after[3] > before[3]):
        return
    return weights, dict(frames=frames, samples=int(valid.sum())*frames,
                         overTwoBefore=int(before[1]), overTwoAfter=int(after[1]),
                         maxShift=round(float(distance.max()), 6))


def relax(vertices, faces, joints, weights, generated, inverse, rotation, translation):
    """Use a single set of weights for the whole clip, including playback in reverse."""
    height = np.ptp(vertices[:, 1])
    if not np.isfinite(height) or height <= 0 or not 0 < generated < len(vertices):
        return
    y = (vertices[:, 1]-vertices[:, 1].min())/height
    active = (y > .084) & (y < .43)
    active[-generated:] = False
    # The repair already checked that every oriented edge has one reverse.
    # Include stationary neighbours at the boundary to avoid a new crease.
    a, b = faces.ravel(), np.roll(faces, 1, axis=1).ravel()
    keep = (a < b) & (active[a] | active[b])
    ends = np.column_stack((a[keep], b[keep]))
    frames = len(translation)
    if not 3 <= frames <= 64 or len(ends)*frames > 2_000_000 or not len(ends):
        return
    sel, local = np.unique(ends, return_inverse=True)
    left, right = local.reshape(-1, 2).T
    ids = joints[sel].astype(int)
    if (ids.min() < 1 or ids.max() >= len(inverse) or
            not np.isfinite(rotation).all() or np.any(np.linalg.norm(rotation, axis=2) < .99)):
        return
    base = np.einsum('nkij,nj->nki', inverse[ids, :3, :3], vertices[sel]) + inverse[ids, :3, 3]
    matrices = Rotation.from_quat(rotation.reshape(-1, 4)).as_matrix().reshape(*translation.shape, 3)
    poses = np.empty((len(sel), 4, frames, 3), dtype=np.float32)
    for k, (rot, offset) in enumerate(zip(matrices, translation)):
        poses[:, :, k] = (np.einsum('nkij,nkj->nki', rot[ids-1], base) + offset[ids-1])/height
    result = _fit(vertices[sel]/height, weights[sel], poses, left, right, ~active[sel])
    if result is not None:
        fitted, report = result
        corrected = weights.copy()
        corrected[sel] = fitted
        return corrected, report
