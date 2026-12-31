"""Bounded horizontal root correction from planted splat samples, in metres.

Read the actual packed animation so old and newly generated worlds use the
same motion, including clips restored to forward time after tracking.
"""
import base64
import gzip
import json
import math

import numpy as np


def foot_samples(hero):
    n, frames, bones = (hero[k] for k in ('count', 'frames', 'bones'))
    buf = gzip.decompress(bytes.fromhex('1f8b08000000000002ff') + base64.b64decode(hero['data']))
    lo, hi = np.array(hero['lo']), np.array(hero['hi'])
    pos = np.frombuffer(buf, '<u2', n*3).reshape(3, n).T / 65535 * (hi - lo) + lo
    alpha = np.frombuffer(buf, 'u1', n, 15*n)
    low, high = np.percentile(pos[alpha > 80, 1], [.5, 99.5])
    ids = np.flatnonzero((alpha > 80) & (pos[:, 1] < low + .13 * (high - low)))
    if len(ids) < 20:
        return None
    ids = ids[::max(1, len(ids)//1500)]
    p = pos[ids]
    bones4 = np.frombuffer(buf, 'u1', n*4, 16*n).reshape(4, n).T[ids]
    weights = np.frombuffer(buf, 'u1', n*3, 20*n).reshape(3, n).T[ids] / 255
    weights = np.column_stack((weights, np.maximum(0, 1 - weights.sum(1))))
    qs = np.frombuffer(buf, '<f4', frames*bones*4, 23*n).reshape(frames, bones, 4)
    ts = np.frombuffer(buf, '<f4', frames*bones*3, 23*n + qs.nbytes).reshape(frames, bones, 3)
    out = []
    for qs_i, ts_i in zip(qs, ts):
        # Blend rigid dual quaternions with antipodal rotations in one hemisphere.
        q, t = qs_i[bones4], ts_i[bones4]
        w = weights * np.where((q * q[:, :1]).sum(2) < 0, -1, 1)
        v, r = q[..., :3], q[..., 3:]
        d = np.concatenate((r*t + np.cross(t, v), -(t*v).sum(2, keepdims=True)), axis=2)
        q = (q*w[..., None]).sum(1)
        d = (d*w[..., None]).sum(1)
        v, r = q[:, :3], q[:, 3:]
        a = 2 * np.cross(v, np.cross(v, p) + r*p)
        b = r*d[:, :3] - d[:, 3:]*v + np.cross(v, d[:, :3])
        out.append(p + (a+b) / np.maximum((q*q).sum(1, keepdims=True), 1e-8))
    return np.array(out), high - low


def stabilize(track, samples, height):
    """Fit adjacent-frame velocities. Airborne frames are hard constraints."""
    feet = samples + track[:, None]
    floor = np.percentile(np.percentile(feet[:, :, 1], 3, axis=1), 25)
    low = feet[:, :, 1] < floor + .042 * height
    delta = np.diff(feet, axis=0)
    stable = low[:-1] & low[1:] & (abs(delta[:, :, 1]) < .022 * height)
    stable &= np.linalg.norm(delta[:, :, [0, 2]], axis=2) < .095 * height
    contact = stable.sum(1) >= max(6, samples.shape[1] * .012)
    if not contact.any():
        return track, None
    speed = np.array([np.median(row[mask][:, [0, 2]], axis=0)
                      for row, mask in zip(delta[contact], stable[contact])])
    D = np.diff(np.eye(len(track)), axis=0)
    allowed = np.r_[contact, False] | np.r_[False, contact]
    A = np.vstack([D[contact], .26 * np.eye(len(track)), .45 * np.diff(D, axis=0)])
    rhs = np.zeros((len(A), 2))
    rhs[:len(speed)] = -speed
    offset = np.zeros((len(track), 2))
    offset[allowed] = np.linalg.lstsq(A[:, allowed], rhs, rcond=None)[0]
    offset *= min(1., .07 * height / max(1e-8, np.linalg.norm(offset, axis=1).max()))
    corrected = track.copy()
    corrected[:, [0, 2]] += offset
    drift = lambda v: round(float(np.linalg.norm(v, axis=1).mean() / height), 6)
    before, after = drift(speed), drift(speed + (D @ offset)[contact])
    if after >= before:
        return track, None
    return corrected, dict(intervals=int(contact.sum()), before=before, after=after)


def apply(actor, filename):
    if not actor.get('shade') or 'contact' in actor or len(actor['track']) < 3:
        return
    hero = json.loads(filename.read_text())
    if hero.get('v') != 1 or 'data' not in hero or hero['frames'] < len(actor['track']):
        return
    result = foot_samples(hero)
    if result is None:
        return
    feet, height = result
    s, angle = actor['scale'], actor['yaw']
    c, t = math.cos(angle), math.sin(angle)
    track = np.array(actor['track'], float)
    feet = feet[:len(track)] @ np.array([[c, 0, -t], [0, 1, 0], [t, 0, c]]) * s
    corrected, stats = stabilize(track, feet, height*s)
    if stats:
        actor.update(track=corrected.round(6).tolist(), contact=stats)
        print('foot contact:', stats)
