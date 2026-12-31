"""Check a newly composed ice world in a private scratch directory.

Pass a copy of the five generated Studio worlds. The inputs are read-only.
"""
import json
from pathlib import Path
import shutil
import struct
import sys
from tempfile import TemporaryDirectory

import numpy as np
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from leg_repair import separate, _groups
from leg_strain import relax
from mesh_color import bake


class Model:
    def __init__(self, path):
        raw = path.read_bytes()
        tag, version, length, n = struct.unpack_from('<4sIII', raw)
        assert (tag, version, length) == (b'glTF', 2, len(raw))
        self.doc = json.loads(raw[20:20+n])
        self.payload = raw[28+n:]
        assert struct.unpack_from('<I4s', raw, 20+n) == (len(self.payload), b'BIN\0')
        assert len(self.payload) == self.doc['buffers'][0]['byteLength']
        self.p = self.get(1)
        self.tri = self.get(0).reshape(-1, 3)
        self.height = np.ptp(self.p[:, 1])
        self.low = (self.p[:, 1]-self.p[:, 1].min())/self.height
        self.keys = {}
        anim = self.doc['animations'][0]
        nodes = self.doc['skins'][0]['joints']
        for ch in anim['channels']:
            target = ch['target']
            k = nodes.index(target['node'])
            self.keys.setdefault(target['path'], {})[k] = self.get(anim['samplers'][ch['sampler']]['output'])

    def get(self, index):
        a = self.doc['accessors'][index]
        v = self.doc['bufferViews'][a['bufferView']]
        shape = dict(MAT4=16, VEC3=3, VEC4=4, SCALAR=1)[a['type']]
        kind = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        offset = v.get('byteOffset', 0)+a.get('byteOffset', 0)
        return np.frombuffer(self.payload, kind, a['count']*shape, offset).reshape(-1, shape)

    def topology(self):
        t = self.tri
        assert t.max() < len(self.p) and len(np.unique(t)) == len(self.p)
        edge = np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
        ordered = edge[:, 0].astype(np.int64)*len(self.p)+edge[:, 1]
        flipped = edge[:, 1].astype(np.int64)*len(self.p)+edge[:, 0]
        assert len(np.unique(ordered)) == len(edge)
        assert np.array_equal(np.sort(ordered), np.sort(flipped)), 'unsealed or inverted face'
        assert np.allclose(self.get(5).sum(1), 1, atol=.0001)
        assert self.get(4).max() < len(self.doc['skins'][0]['joints'])
        self.edge = edge[edge[:, 0] < edge[:, 1]]
        return len(self.p)-len(self.edge)+len(t)

    def stretch(self, *, edges=None, skin=None):
        # Evaluate actual bind matrices and skin weights at all keys.
        lo = self.edge[self.low[self.edge].max(1) < .126] if edges is None else edges
        selected, local = np.unique(lo.ravel(), return_inverse=True)
        left, right = local.reshape(-1, 2).T
        ids = self.get(4)[selected]
        weights = (self.get(5) if skin is None else skin)[selected]
        inv = self.get(6).reshape(-1, 4, 4).transpose(0, 2, 1)
        points = np.column_stack([self.p[selected], np.ones(len(selected))])
        base = np.einsum('niab,nb->nia', inv[ids], points)[:, :, :3]
        span = np.linalg.norm(self.p[lo[:, 0]]-self.p[lo[:, 1]], axis=1)
        assert ids.min() > 0 and span.min() > 0
        q, v = [np.stack([channels[k] for k in sorted(channels)], axis=1)
                for channels in (self.keys['rotation'], self.keys['translation'])]
        ratios = []
        for rotations, offsets in zip(q, v):
            rot = Rotation.from_quat(rotations).as_matrix()
            moved = np.einsum('nlab,nlb->nla', rot[ids-1], base)+offsets[ids-1]
            pos = (moved*weights[:, :, None]).sum(1)
            ratios.append(np.linalg.norm(pos[left]-pos[right], axis=1)/span)
        return np.asarray(ratios)


def check_skin(a, b, report):
    # Recreate the separated mesh without the subsequent multi-frame fit.
    raw = separate(a.p, a.get(2), a.get(4), a.get(5), a.tri, a.keys['translation'])
    faces, p, _, joints, weights, _, _ = raw
    assert np.array_equal(b.tri, faces) and np.array_equal(b.p, p)
    assert np.array_equal(b.get(4), joints) and b.get(5).min() >= 0
    fixed = (b.low <= .084) | (b.low >= .43)
    fixed[-report['generatedVertices']:] = True
    assert np.array_equal(b.get(5)[fixed], weights[fixed])
    edges = b.edge[~fixed[b.edge].all(axis=1)]
    d = np.linalg.norm(p[edges[:, 0]] - p[edges[:, 1]], axis=1)
    edges = edges[d > .0025*b.height]
    before = b.stretch(edges=edges, skin=weights)
    after = b.stretch(edges=edges)
    stats = report['strain']
    assert stats['frames'] == len(before) and stats['samples'] == before.size
    assert stats['overTwoBefore'] == (before > 2).sum()
    assert stats['overTwoAfter'] == (after > 2).sum()
    assert (after > 2).sum() < .4*(before > 2).sum()
    assert (after < .5).sum() < (before < .5).sum()
    assert after.max() < .7*before.max() and stats['maxShift'] <= .04
    # A single extreme pose is not enough evidence to alter every frame.
    inverse = b.get(6).reshape(-1, 4, 4).transpose(0, 2, 1)
    q, x = [np.stack([channels[k] for k in sorted(channels)], axis=1)
            for channels in (b.keys['rotation'], b.keys['translation'])]
    q[:-1] = q[:1]
    x[:-1] = x[:1]
    assert relax(p, faces, joints, weights, report['generatedVertices'], inverse, q, x) is None


def check(root):
    for actor in ('db4d96dfd79d', 'ef6178930ef9', 'e0124fb3fdbd', 'efe37d174752', 'c7b5a7ea79df'):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            anim = path/'anim'
            anim.mkdir()
            for name in ('animated.glb', 'hero.json'):
                shutil.copyfile(root/actor/'anim'/name, anim/name)
            source = anim/'animated.glb'
            before = source.read_bytes()
            result = path/bake(path, ground=True)
            stamp = result.stat().st_mtime_ns
            assert path/bake(path, ground=True) == result and result.stat().st_mtime_ns == stamp
            assert before == source.read_bytes()
            a, b = Model(source), Model(result)
            assert a.doc['animations'] == b.doc['animations'] and a.doc['skins'] == b.doc['skins']
            assert all(np.array_equal(a.get(i), b.get(i)) for i in range(6, len(a.doc['accessors'])))
            report = b.doc['meshes'][0].get('extras', {}).get('contactRepair')
            if actor != 'db4d96dfd79d':
                assert report is None
                assert all(np.array_equal(a.get(i), b.get(i)) for i in (0, 1, 3, 4, 5))
                print(actor, 'unchanged geometry')
                continue
            assert report['tips'] == 2 and report['frames'] == 18
            assert a.topology() == 0 and b.topology() == 2
            assert len(_groups(a.tri, a.low < .125)) == 3
            assert len(_groups(b.tri, b.low < .125)) == 4
            check_skin(a, b, report)
            # A rigid bridge, or a single bad key, must not trigger a cut.
            for n in (0, 1):
                keys = {k: np.repeat(v[:1], len(v), axis=0) for k, v in a.keys['translation'].items()}
                if n:
                    for k, v in keys.items():
                        v[-1] = a.keys['translation'][k][-1]
                assert separate(a.p, a.get(2), a.get(4), a.get(5), a.tri, keys) is None
            old, new = a.stretch(), b.stretch()
            assert np.isfinite(new).all() and np.ptp(new) > 0
            assert np.percentile(new, 99) < 2 and np.percentile(old, 99) > 4
            print(actor, report, 'vertices', len(a.p), len(b.p), 'faces', len(a.tri), len(b.tri))
            for label, arr in [('before', old), ('after', new)]:
                print(label, arr.shape, 'median, p99, maximum', np.percentile(arr, [50, 99, 100]),
                      'over 3x', (arr > 3).sum())


if __name__ == '__main__':
    check(Path(sys.argv[1]))
