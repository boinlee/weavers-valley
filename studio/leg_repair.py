"""Repair a stretched skin bridge in a generated walking mesh.

A silhouette can join two feet during a stride. Only replace the tips if
four distinct shafts lead to three supports AND their animation separates
the two shafts at the joined support. Preserve the source rig and keys.
"""
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components


def _groups(faces, mask):
    f = faces[mask[faces].all(1)]
    a, b = f.ravel(), np.roll(f, 1, axis=1).ravel()
    graph = coo_matrix((np.ones(len(a)), (a, b)), shape=(len(mask),)*2)
    _, labels = connected_components(graph, directed=False)
    return [np.flatnonzero(labels == k) for k in np.flatnonzero(np.bincount(labels) >= 32)]


def _candidate(q, faces):
    # All lengths are fractions of the actor's height in the bind pose.
    low = q[:, 1] < .125
    supports = _groups(faces, low)
    if len(supports) != 3:
        return
    stems = _groups(faces, low & (q[:, 1] > .074))
    if len(stems) != 4 or any(q[s, 1].min() > .055 for s in supports):
        return
    owners = np.full(len(q), -1)
    for i, support in enumerate(supports):
        owners[support] = i
    counts = [sum(owners[s[0]] == i for s in stems) for i in range(3)]
    if sorted(counts) != [1, 1, 2]:
        return
    joined = counts.index(2)
    pair = [s for s in stems if owners[s[0]] == joined]
    if any(np.ptp(q[s], axis=0).max() > .16 for s in pair):
        return
    others = [s for i, s in enumerate(supports) if i != joined]
    return owners == joined, others


def _cut(faces, removed):
    """Find the two oriented boundaries of a discarded patch, without welding."""
    reject = removed[faces].any(1)
    f = faces[reject]
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    _, first, count = np.unique(np.sort(e, axis=1), axis=0, return_index=True, return_counts=True)
    border = e[first[count == 1]]
    links = dict(border.tolist())
    if len(links) != len(border) or set(links) != set(links.values()) or (count > 2).any():
        return
    loops = []
    while links:
        cur = next(iter(links))
        cycle = []
        while cur in links:
            cycle.append(cur)
            cur = links.pop(cur)
        if cur != cycle[0] or not 10 <= len(cycle) <= 96:
            return
        loops.append(np.asarray(cycle))
    if len(loops) == 2:
        return faces[~reject], loops


def _anchors(ring, joints, weights, motion, height):
    # Follow the majority motion of the collar. Skinning back to vertices
    # at the old toes would put the stretching artifact into the new toes.
    idx, w = joints[ring], weights[ring]
    ids, inv = np.unique(idx.ravel(), return_inverse=True)
    scores = np.bincount(inv.ravel(), weights=w.ravel())
    ids = ids[scores > 0]
    scores = scores[scores > 0]
    if len(ids) < 4 or any(i not in motion for i in ids):
        return
    keys = np.stack([motion[i] for i in ids], axis=1)
    delta = (keys-keys[:1])/height
    ref = np.average(delta, axis=1, weights=scores)
    residual = np.linalg.norm(delta-ref[:, None], axis=-1).mean(0)
    best = np.argsort(scores / (.008 + residual)**2)[-4:]
    weight = scores[best] / (.008 + residual[best])**2
    return ids[best], weight/weight.sum(), ref


def _rings(q, colors, loop, axis, floor, tip_color):
    """Round the cut into an ankle and a short toe. Keep the original winding."""
    collar = q[loop]
    center = collar.mean(0)
    v = collar[:, [0, 2]] - center[[0, 2]]
    r = np.linalg.norm(v, axis=1)
    # Reject folded, open or highly eccentric cuffs.
    if r.min() < .004 or r.max() > .063 or not .009 < np.median(r) < .046:
        return
    angle = np.arctan2(v[:, 1], v[:, 0])
    step = np.diff(np.unwrap(np.r_[angle, angle[0]]))
    if abs(abs(step.sum())-2*np.pi) > .05 or np.abs(step).sum() > 10:
        return
    target = np.arange(len(loop))*step.sum()/len(loop)
    target += np.angle(np.mean(np.exp(1j*(angle-target))))
    circle = np.column_stack([np.cos(target), np.sin(target)])
    base = np.clip(np.median(r)*.83, .012, .021)
    colour = colors[loop, :3].astype(float)
    lower = np.median(colour, axis=0)
    # y, ankle radius, forward projection, blend from collar, hoof colour
    profile = [(.078, 1.12, 0, .28, 0), (.065, .94, .001, .65, 0),
               (.051, .82, .002, 1, 0), (.038, .78, .004, 1, 0),
               (.029, .88, .007, 1, .26), (.023, 1, .012, 1, .76),
               (.017, 1.04, .015, 1, 1), (.012, .91, .016, 1, 1)]
    points, rgb = [], []
    for y, width, reach, blend, dark in profile:
        ring = np.zeros_like(collar)
        part = circle * (base*width)
        part += np.outer(circle @ axis, axis)*reach*.38
        ring[:, [0, 2]] = center[[0, 2]] + (1-blend)*v + blend*part + reach*axis
        ring[:, 1] = floor + (y-.012)*(.078-floor)/.066
        points.append(ring)
        c = colour*(1-blend) + lower*blend
        rgb.append(c*(1-dark) + tip_color*dark)
    return points, rgb


def _sealed(faces, count):
    a = faces.astype(np.int64, copy=False).ravel()
    b = np.roll(faces, 1, axis=1).ravel()
    ordered = np.sort(a*count+b)
    return (not np.any(a == b) and not np.any(np.diff(ordered) == 0)
            and np.array_equal(ordered, np.sort(b.astype(np.int64)*count+a)))


def separate(vertices, colors, joints, weights, faces, motion, *, source_normals=None):
    """Return compact replacement arrays and evidence, or None on ambiguity."""
    height = float(np.ptp(vertices[:, 1]))
    if not np.isfinite(height) or height <= 0 or not motion:
        return
    bottom = float(vertices[:, 1].min())
    q = vertices/height
    q[:, 1] -= bottom/height
    candidate = _candidate(q, faces)
    if candidate is None:
        return
    joined, others = candidate
    for level in (.09, .094, .086, .098):
        cut = _cut(faces, joined & (q[:, 1] < level))
        if cut is not None:
            break
    if cut is None:
        return
    keep, loops = cut
    anchors = [_anchors(r, joints, weights, motion, height) for r in loops]
    if any(x is None for x in anchors):
        return
    a, b = [q[r].mean(0) for r in loops]
    dist = float(np.linalg.norm(b-a))
    if not .10 < dist < .32:
        return
    gaps = np.linalg.norm(b-a+anchors[1][2]-anchors[0][2], axis=1)
    # Several frames have to pull the two ankles apart. A single bad pose
    # or a joined base that moves as one rigid object is not evidence.
    apart = int(np.count_nonzero(gaps > dist*1.55))
    if apart < max(3, len(gaps)*.25):
        return
    # The stockier ankle is usually the rear one. Use its actual width,
    # independent of how densely either limb was triangulated.
    widths = [np.median(np.linalg.norm((q[r]-c)[:, [0, 2]], axis=1))
              for r, c in zip(loops, (a, b))]
    direction = (b-a)[[0, 2]] * (1 if widths[0] >= widths[1] else -1)
    if np.linalg.norm(direction) < .085 or not np.isfinite(gaps).all():
        return
    direction /= np.linalg.norm(direction)
    # Reuse the low colours and sole height of the two intact supports.
    samples = np.concatenate([s[q[s, 1] < q[s, 1].min()+.012] for s in others])
    tip = np.median(colors[samples, :3], axis=0)
    floor = np.clip(q[samples, 1].min(), .008, .02)
    retained, compact = np.unique(keep.ravel(), return_inverse=True)
    reindex = np.full(len(vertices), -1)
    reindex[retained] = np.arange(len(retained))
    new_faces = [compact.reshape(-1, 3)]
    new = [[arr[retained]] for arr in (vertices, colors, joints, weights)]
    count = len(retained)
    for loop, (ids, w, _) in zip(loops, anchors):
        patch = _rings(q, colors, loop, direction, floor, tip)
        if patch is None:
            return
        rings, tints = patch
        previous = reindex[loop]
        for pts in rings:
            now = count + np.arange(len(loop))
            count += len(loop)
            nxt = np.roll(previous, -1)
            new_faces.extend([np.column_stack((previous, nxt, np.roll(now, -1))),
                              np.column_stack((previous, np.roll(now, -1), now))])
            previous = now
        new_faces.append(np.column_stack((previous, np.roll(previous, -1), np.full(len(loop), count))))
        count += 1
        xyz = np.vstack([*rings, rings[-1].mean(0)])*height
        xyz[:, 1] += bottom
        rgba = np.column_stack([np.vstack([*tints, tip]), np.full(len(xyz), 255)])
        for dest, arr in zip(new, (xyz, rgba, np.tile(ids, (len(xyz), 1)), np.tile(w, (len(xyz), 1)))):
            dest.append(arr.astype(dest[0].dtype))
    out = [np.vstack(x) for x in new]
    triangles = np.vstack(new_faces).astype(faces.dtype)
    # Require exactly one oppositely wound neighbour across every
    # touched edge. Never emit holes or inside-out patches.
    if not _sealed(triangles, len(out[0])):
        return
    p = out[0][triangles]
    face_normals = np.cross(p[:, 1]-p[:, 0], p[:, 2]-p[:, 0])
    if np.any(np.linalg.norm(face_normals[len(keep):], axis=1) < 1e-10*height**2):
        return
    normals = np.zeros_like(out[0])
    for column in triangles.T:
        np.add.at(normals, column, face_normals)
    normals /= np.maximum(1e-15, np.linalg.norm(normals, axis=1, keepdims=True))
    if source_normals is not None:
        untouched = np.ones(len(retained), dtype=bool)
        untouched[reindex[np.concatenate(loops)]] = False
        normals[np.flatnonzero(untouched)] = source_normals[retained[untouched]]
    evidence = {'frames': len(gaps), 'separated': apart, 'generatedVertices': int(count-len(retained)),
                'cutHeight': level, 'tips': 2}
    return triangles, *out, normals, evidence
