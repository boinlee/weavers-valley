"""Transfer the multi-frame appearance onto the original skinned GLB.
The walking mesh uses the original rig and keys. A confirmed bridge between
two independently moving feet can be rebuilt in this copy only.
"""
import base64
import gzip
import json
import struct
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from leg_repair import separate
from leg_strain import relax


def samples(j):
    n = j['count']
    raw = gzip.decompress(bytes.fromhex('1f8b08000000000002ff') + base64.b64decode(j['data']))
    pos = np.frombuffer(raw, '<u2', n*3).reshape(3, n).T
    xyz = np.asarray(j['lo']) + (np.asarray(j['hi']) - j['lo']) * (pos / 65535)
    col = np.frombuffer(raw, 'u1', n*3, n*12).reshape(3, n).T
    opacity = np.frombuffer(raw, 'u1', n, n*15)
    return xyz, col, opacity


def _weights(vertices, xyz, opacity):
    d, i = cKDTree(xyz).query(vertices, k=8)
    w = np.maximum(.01, opacity[i] / 255) ** 2 / (d**2 + .000012)
    return i, w


def film_masks(record, neighbors, weights):
    """Match the colour transfer exactly, without projecting a still image."""
    evidence = record.get("filmColor")
    if not isinstance(evidence, dict) or evidence.get("v") != 1:
        return
    n = record["count"]
    data = []
    for name in ("seen", "repeated"):
        packed = evidence.get(name)
        if not isinstance(packed, str):
            return
        try:
            raw = base64.b64decode(packed, validate=True)
        except ValueError:
            return
        if len(raw) != (n + 7)//8:
            return
        data.append(np.unpackbits(np.frombuffer(raw, "u1"), bitorder="little")[:n])
    seen, repeated = data
    if np.any(repeated > seen):
        return
    # Any contributing observation protects the vertex. Only use a colour
    # as a repeated observation if it has a majority of the transfer weight.
    measured = np.any(seen[neighbors], axis=1)
    stable = (repeated[neighbors]*weights).sum(1) > .5*weights.sum(1)
    def bits(mask):
        return base64.b64encode(np.packbits(mask, bitorder="little")).decode()
    return dict(v=1, count=len(measured), seen=bits(measured), repeated=bits(stable))


def transfer(vertices, xyz, col, opacity, *, mapping=None):
    # Prefer visible surface samples. Avoid averaging across eyes and other
    # small markings on the face. Use the source colour space until the end.
    i, w = mapping if mapping is not None else _weights(vertices, xyz, opacity)
    mean = np.sum(col[i] * w[..., None], axis=1) / w.sum(1)[:, None] / 255
    linear = np.where(mean <= .04045, mean / 12.92, ((mean + .055) / 1.055)**2.4)
    return np.rint(255 * linear).clip(0, 255).astype('uint8')


def _leg_motion(doc, view, joint_id, timeline, motion):
    """Read the companion rotations only for the Studio flat rig."""
    animation, skin = doc['animations'][0], doc['skins'][0]
    joints = range(1, len(joint_id))
    if set(motion) != set(joints) or 'inverseBindMatrices' not in skin:
        return
    if any('scale' in doc['nodes'][node] or 'matrix' in doc['nodes'][node] for node in joint_id):
        return
    frames = len(motion[1])
    if not 3 <= frames <= 64:
        return
    rotations = {}
    for channel in animation['channels']:
        target = channel['target']
        if target['path'] == 'translation':
            continue
        sampler = animation['samplers'][channel['sampler']]
        track = doc['accessors'][sampler['output']]
        if (target['path'] != 'rotation' or target['node'] not in joint_id or
                sampler['input'] != timeline or sampler.get('interpolation', 'LINEAR') != 'LINEAR'
                or track['type'] != 'VEC4' or track['componentType'] != 5126 or
                track['count'] != frames or 'sparse' in track):
            return
        rotations[joint_id[target['node']]] = view(track, 4, '<f4')
    bind = doc['accessors'][skin['inverseBindMatrices']]
    if (set(rotations) != set(joints) or bind['type'] != 'MAT4' or
            bind['componentType'] != 5126 or bind['count'] != len(joint_id) or 'sparse' in bind):
        return
    inverse = view(bind, 16, '<f4').reshape(-1, 4, 4).transpose(0, 2, 1)
    return inverse, np.stack([rotations[j] for j in joints], 1), np.stack([motion[j] for j in joints], 1)


def _repair(doc, view, payload):
    # Restrict the rewrite to the Studio generator's flat, non-interleaved
    # skinned layout. Other GLBs keep the original colour-only path.
    if not (len(doc.get('skins', [])) == len(doc.get('animations', [])) ==
            len(doc.get('meshes', [])) == len(doc.get('buffers', [])) == 1):
        return
    mesh, skin = doc['meshes'][0], doc['skins'][0]
    if len(mesh['primitives']) != 1:
        return
    prim = mesh['primitives'][0]
    keys = ['POSITION', 'COLOR_0', 'JOINTS_0', 'WEIGHTS_0', 'NORMAL']
    if (prim.get('mode', 4) != 4 or 'targets' in prim or 'indices' not in prim
            or set(prim['attributes']) != set(keys)):
        return
    access = doc['accessors']
    ids = [prim['indices']] + [prim['attributes'][k] for k in keys]
    layout = [(5125, 1, '<u4'), (5126, 3, '<f4'), (5121, 4, 'u1'),
              (5123, 4, '<u2'), (5126, 4, '<f4'), (5126, 3, '<f4')]
    views = doc['bufferViews']
    arrays = []
    for key, (code, dim, kind) in zip(ids, layout):
        item = access[key]
        block = views[item['bufferView']]
        if (item['componentType'] != code or item.get('byteOffset', 0) or
                'byteStride' in block or 'sparse' in item or
                block['byteLength'] != item['count']*dim*np.dtype(kind).itemsize or
                sum(a.get('bufferView') == item['bufferView'] for a in access) != 1):
            return
        arrays.append(view(item, dim, kind))
    faces, vertices, rgba, joints, weights, normals = arrays
    if len(faces) % 3 or faces.max(initial=0) >= len(vertices) or any(
            len(a) != len(vertices) for a in arrays[2:]):
        return
    nodes = skin['joints']
    if len(nodes) < 64 or set(doc['nodes'][nodes[0]].get('children', [])) != set(nodes[1:]):
        return
    anim = doc['animations'][0]
    joint_id = {node: i for i, node in enumerate(nodes)}
    motion = {}
    timeline = None
    for channel in anim['channels']:
        target = channel['target']
        if target['path'] != 'translation' or target['node'] not in joint_id:
            continue
        sampler = anim['samplers'][channel['sampler']]
        if timeline is None:
            timeline = sampler['input']
        if sampler['input'] != timeline or sampler.get('interpolation', 'LINEAR') != 'LINEAR':
            return
        track = access[sampler['output']]
        if track['type'] != 'VEC3' or track['componentType'] != 5126:
            return
        motion[joint_id[target['node']]] = view(track, 3, '<f4')
    if len(set(len(v) for v in motion.values())) != 1:
        return
    result = separate(vertices, rgba, joints, weights, faces.reshape(-1, 3), motion,
                      source_normals=normals)
    if result is None:
        return
    triangles, pos, color, indices, weight, normal, report = result
    poses = _leg_motion(doc, view, joint_id, timeline, motion)
    if poses is not None:
        fit = relax(pos, triangles, indices, weight, report['generatedVertices'], *poses)
        if fit is not None:
            weight, report['strain'] = fit
    replacements = [triangles.reshape(-1, 1), pos, color, indices, weight, normal]
    # Only the six leading geometry blocks change. Copy the complete rig,
    # animation and any trailing bytes verbatim, shifting their offsets.
    blocks = [access[k]['bufferView'] for k in ids]
    if sorted(blocks) != list(range(6)) or not isinstance(mesh.get('extras', {}), dict):
        return
    end = views[5].get('byteOffset', 0) + views[5]['byteLength']
    if any(v.get('byteOffset', 0) < end for v in views[6:]):
        return
    raw = bytearray()
    for k, arr in sorted(zip(ids, replacements), key=lambda pair: access[pair[0]]['bufferView']):
        item = access[k]
        v = views[item['bufferView']]
        v.update(byteOffset=len(raw), byteLength=arr.nbytes)
        item['count'] = len(arr)
        if 'min' in item or 'max' in item:
            item.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
        raw.extend(arr.tobytes())
    for v in views[6:]:
        v['byteOffset'] += len(raw)-end
    raw.extend(payload[end:])
    doc['buffers'][0]['byteLength'] = len(raw)
    mesh.setdefault('extras', {})['contactRepair'] = report
    return struct.pack('<I4s', len(raw), b'BIN\0') + raw


def bake(job, *, ground=False):
    source = job / 'anim/animated.glb'
    splats = job / 'anim/hero.json'
    target = job / 'anim/walk.glb'
    if not source.exists() or not splats.exists():
        return None
    dependencies = [source, splats, Path(__file__)]
    if ground:
        dependencies.extend(Path(__file__).with_name(name) for name in ('leg_repair.py', 'leg_strain.py'))
    if target.exists() and target.stat().st_mtime_ns > max(p.stat().st_mtime_ns for p in dependencies):
        return 'anim/walk.glb'
    data = bytearray(source.read_bytes())
    n = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20+n])
    primitive = doc['meshes'][0]['primitives'][0]
    attrs = primitive['attributes']
    if 'COLOR_0' not in attrs:
        return None
    def view(a, components, kind):
        v = doc['bufferViews'][a['bufferView']]
        size = np.dtype(kind).itemsize
        offset = 28+n+v.get('byteOffset', 0)+a.get('byteOffset', 0)
        return np.ndarray((a['count'], components), kind, data, offset,
                          strides=(v.get('byteStride', size*components), size))
    p, c = (doc['accessors'][attrs[name]] for name in ('POSITION', 'COLOR_0'))
    if p['componentType'] != 5126 or c['componentType'] != 5121 or c['type'] != 'VEC4':
        return None
    vertices = view(p, 3, '<f4')
    rgba = view(c, 4, 'u1')
    record = json.loads(splats.read_text())
    xyz, colors, opacity = samples(record)
    mapping = _weights(vertices, xyz, opacity)
    rgba[:, :3] = transfer(vertices, xyz, colors, opacity, mapping=mapping)
    # Update accessor ranges without touching offsets within the binary chunk.
    c['min'], c['max'] = rgba.min(0).tolist(), rgba.max(0).tolist()
    tail = data[20+n:]
    if ground:
        replacement = _repair(doc, view, memoryview(data)[28+n:])
        if replacement is not None:
            tail = replacement
            # A repaired ankle can change both vertex order and count.
            # Rebuild the evidence mask from the final geometry in that case.
            if record.get("filmColor"):
                offset = 8 + doc['bufferViews'][p['bufferView']].get('byteOffset', 0)
                final = np.frombuffer(tail, '<f4', p['count']*3, offset).reshape(-1, 3)
                mapping = _weights(final, xyz, opacity)
    masks = film_masks(record, *mapping)
    if masks and isinstance(doc['meshes'][0].get('extras', {}), dict):
        doc['meshes'][0].setdefault('extras', {})['filmColor'] = masks
    header = json.dumps(doc, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    temp = target.with_suffix('.tmp')
    temp.write_bytes(struct.pack('<4sIII4s', b'glTF', 2, 20+len(header)+len(tail),
                                len(header), b'JSON') + header + tail)
    temp.replace(target)
    return 'anim/walk.glb'
