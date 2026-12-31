"""Colour and a second ridgeline from registered views of a frozen lake.

The far slopes follow the distant affine fit. Snow on the lake follows
the measured parallax of the ground instead. Never mix these two warps.
"""
import base64

import cv2
import numpy as np

from daylight import _colours


def _median(colours, valid, minimum):
    p = colours[valid]
    if len(p) < minimum:
        return
    return np.rint(np.median(p,axis=0)).astype(int).tolist()


def _lake(images, masks, site):
    cam, snow = site['camera'], site['snow']
    w,h,top = cam['width'],cam['height'],snow['top']
    raw = np.frombuffer(base64.b64decode(snow['bits']), np.uint8)
    code = np.stack((raw & 15, raw >> 4),axis=1).reshape(snow['height'],snow['width'])
    v,u = np.mgrid[top:h,:w].astype('float32')
    codes = cv2.resize(code,(w,h-top),interpolation=cv2.INTER_NEAREST)
    clean = codes>0
    samples = []
    for image,mask,(k,b) in zip(images,masks,[(0,0),*site['models']]):
        y = v-k*(v-h*.5)/(cam['fy']*(cam['eye']+.044))-b
        colour = cv2.remap(image,u,y,cv2.INTER_LINEAR)
        clean &= cv2.remap(mask,u,y,cv2.INTER_NEAREST,borderValue=1)==0
        samples.append(colour)
    clean &= np.ptp(samples,axis=0).max(2)<23
    rgb = np.median(samples,axis=0)
    r,g,b = rgb.transpose(2,0,1)
    bare = clean & (codes<=3) & (g-r>21) & (b-r>18)
    drift = clean & (codes>=12) & (abs(g-r)<14) & (r>155)
    water = _median(rgb,bare,.04*codes.size)
    white = _median(rgb,drift,.025*codes.size)
    if water and white and white[0]-water[0]>29:
        return dict(ice=water,snow=white,wet=int(bare.sum()),dry=int(drift.sum()))


def _mountains(images,masks,reg,camera):
    h,w = masks.shape[1:]
    fx,fy = camera['fx'],camera['fy']
    size = (w,round(.42*h))
    valid = np.ones(size[::-1],bool)
    samples = []
    for image,mask,mat in zip(images,masks,reg['transforms']):
        blur = cv2.GaussianBlur(image,(5,5),1.2)
        samples.append(cv2.warpAffine(blur,mat,size,flags=cv2.WARP_INVERSE_MAP|cv2.INTER_LINEAR))
        cut = cv2.dilate(mask,np.ones((7,7),np.uint8))
        valid &= cv2.warpAffine(cut,mat,size,borderValue=1,
                                flags=cv2.WARP_INVERSE_MAP|cv2.INTER_NEAREST)==0
    valid &= np.ptp(samples,axis=0).max(2)<18
    rgb = np.median(samples,axis=0)
    r,g,b = rgb.transpose(2,0,1)
    valid &= (r>103) & (g>135) & (r-g<12) & (g-b<26)
    x,y = np.array(reg['breaks']).T
    # Only use unmasked columns near confirmed skyline rays.
    cols = np.arange(w)
    near = np.min(abs(cols[:,None]-x),axis=1)<w*.017
    top = np.interp(cols,x,y)
    v = np.arange(size[1])[:,None]
    sky = valid & near & (v<top-h*.022)
    high = sky & (v<.077*h) & (g-r>18)
    light = sky & (g-r<12)
    sky_colour = _median(rgb,high,.005*w*h)
    cloud = _median(rgb,light,.002*w*h)
    rock = valid & near & (v>top+.009*h) & (v<np.minimum(top+.151*h,.307*h))
    shade = _median(rgb,rock & (g-r>25),.003*w*h)
    sun = _median(rgb,rock & (g-r<12) & (r>189),.0015*w*h)
    if not all((sky_colour,cloud,shade,sun)) or sun[0]-shade[0]<18:
        return
    # Locate a second break where the blue wall gives way to a pale
    # bank. Require unmasked support on both sides in every view.
    gap = max(3,round(h*.014))
    rx = max(2,round(w*.005))
    kernel = (rx*2+1,gap+1)
    chroma = cv2.blur(g-r,kernel)
    cover = cv2.blur(valid.astype('float32'),kernel)
    align = []
    for u,peak in zip(x,y):
        rows = np.arange(max(peak+2*gap,round(.196*h)),round(.38*h))
        if not len(rows):
            continue
        upper, lower = rows-gap,rows+gap
        a,b = chroma[upper,u],chroma[lower,u]
        ok = (cover[upper,u]>.86)&(cover[lower,u]>.86)&(a>21)&(b<14)&(a-b>14)
        if not np.any(ok):
            continue
        row = rows[np.argmax(np.where(ok,a-b,0))]
        align.append((int(u),int(row)))
    bank = []
    for u,row in align:
        q = [v for x0,v in align if abs(x0-u)<.067*w]
        if len(q)<3 or abs(row-np.median(q))>.024*h:
            continue
        a = np.arctan((u-w*.5)/fx)
        slope = (h*.5-row)*np.cos(a)/fy
        bank.append([round(float(a),5),round(float(slope),5)])
    if len(bank)<10 or bank[-1][0]-bank[0][0]<.5:
        return
    # Six short samples below every supported crest. Each byte is the
    # fraction of sunlit snow, with 0 reserved for an unknown patch.
    levels = 6
    pitch = h*.021
    mix = np.zeros((len(x),levels),np.uint8)
    dark,bright = shade[1]-shade[0],sun[1]-sun[0]
    for i,(u,peak) in enumerate(zip(x,y)):
        for j in range(levels):
            row = round(peak+(.66+j)*pitch)
            if row>=round(h*.325) or cover[row,u]<.85:
                continue
            t = np.clip((dark-chroma[row,u])/(dark-bright),0,1)
            mix[i,j] = 1+round(254*t)
    if np.count_nonzero(mix)<len(x)*2:
        return
    return dict(sky=sky_colour,cloud=cloud,shade=shade,sun=sun,bank=bank,
                levels=levels,step=round(pitch/fy,7),samples=int(np.count_nonzero(mix)),
                light=base64.b64encode(mix.tobytes()).decode('ascii'))


def estimate(images,masks,ids,reg,site):
    if (images is None or len(images)!=3 or len(ids)!=3 or len(set(ids))!=3
            or len(reg.get('transforms',[]))!=3 or len(reg.get('breaks',[]))<18
            or not site.get('snow') or len(site.get('models',[]))!=2):
        return
    cam=site['camera']
    shape=(cam['height'],cam['width'])
    if masks.shape!=(3,*shape) or any(im.shape!=(*shape,3) for im in images):
        return
    masks=masks.astype('uint8')
    lake=_lake(images,masks,site)
    if lake:
        mountain=_mountains(images,masks,reg,cam)
        if mountain:
            return dict(frames=list(map(int,ids)),**lake,**mountain)


def measure(job,film,reg,site):
    ref=cv2.imread(str(job/'ref.png'))
    if ref is None:
        return
    with np.load(job/'views.npz') as views:
        frames=_colours(job,film,cv2.cvtColor(ref,cv2.COLOR_BGR2RGB),views)
        return estimate(frames,views['masked'],views['indices'],reg,site)
