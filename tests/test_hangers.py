"""Recover suspended seats from partial, translated lines with known pose."""
import json
import sys
from pathlib import Path
import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
from hangers import measure
from swing import _check


def scene(side, with_seat=True, cover=False):
    h, w = 540, 960
    shape = dict(near=.405*side, length=.41, width=.45, height=.58,
                 inset=.045, pitch=.06, yaw=-.31*side, eye=.19, side=side)
    frame = np.full((h,w), 61, 'uint8')
    def pixel(f, level):
        a = .045 + .32*f
        b = .225 + .58*(1-level)*.021
        x = .405 + a*np.sin(-.31) + b*np.cos(-.31)
        down = .19 - .58*level
        depth = 1 + a*np.cos(-.31) - b*np.sin(-.31)
        z = depth*np.cos(.06)+down*np.sin(.06)
        return round(480+762*x*side/z), round(270+762*(down*np.cos(.06)-depth*np.sin(.06))/z)
    for anchor in [.16, .355]:
        cv2.line(frame, pixel(anchor, .96), pixel(anchor, .187), 144, 4)
    if with_seat:
        cv2.line(frame, pixel(.102,.14), pixel(.413,.14), 108, 5)
    gray = np.stack([cv2.warpAffine(frame,np.float32([[1,0,x],[0,1,y]]),(w,h))
                     for x,y in [(0,0),(-4,1),(-2,0)]])
    masks = np.zeros_like(gray)
    if cover:
        y = pixel(.25,.14)[1]
        masks[2,y-18:y+18] = 255
    return measure(shape,gray,masks,np.ones_like(frame),762,762,_check,cv2.cvtColor(frame,cv2.COLOR_GRAY2RGB))


if __name__=='__main__':
    for sign in [1,-1]:
        result = scene(sign)
        assert result and result[0] and result[1] is None, result
        seat = result[0]
        assert np.allclose(seat['hinges'], [.16,.355], atol=.025), seat
        assert abs(seat['level']-.14) < .014 and abs(seat['tilt']-.021*sign) < .02
        json.dumps(result, allow_nan=False)
        assert not scene(sign, with_seat=False)
        assert not scene(sign, cover=True)
    print('Tilted, mirrored and shifted ropes passed. Missing and hidden seat surfaces rejected.')
