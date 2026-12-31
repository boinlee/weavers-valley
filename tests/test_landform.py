"""Run with ActionMeshV2's Python. The fixture uses no model or user video."""
import base64
import gzip
import json
from pathlib import Path
import struct
import sys
import tempfile

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'studio'))
from landform import _accents, _deck, _posts, _rail, _survey, _swing, build
from mesh_color import bake
from multiview import collect
from landform import _frame_support, _ground_frame, _grove, _round_prop


def survey():
    h, w = 180, 320
    y, x = np.mgrid[:h, :w]
    ground = np.full((h, w, 3), (173, 152, 114), dtype='uint8')
    d = np.where(y > 110, 1.3 * 180 / np.maximum(y - h/2, 1), 50).astype('float32')
    valid = (x > w/2).astype('uint8')
    tracked = (x > .86*w).astype('uint8')
    cells = _survey(ground, d, 180, 180, 1.3, valid, tracked)
    assert len(cells) > 50 and all(i[0] >= 0 and i[2] == 0 for i in cells)
    assert any(c[-1] for c in cells) and any(not c[-1] for c in cells)
    assert not _survey(ground, d, 180, 180, 1.3, valid * 0, tracked)
    assert not _posts(ground, valid, tracked, d, 180)
    for u in (30, 262, 300):
        cv2.line(ground, (u, 37), (u, 132), (30, 26, 22), 5)
    posts = _posts(ground, valid, tracked, np.full_like(d, 6), 180)
    assert len(posts) >= 2 and all(i > 0 and abs(j + 4) < .01 for i, j in posts)
    # Repeated red tips in the visible half are retained as separate 3D points.
    for u in (230,240,250,65,75,85):
        cv2.circle(ground,(u,129+u%7),3,(199,32,23),-1)
    tips=_accents(ground,valid,np.full_like(d,5),180,180)
    assert len(tips)==1 and len(tips[0]['tips'])==3 and tips[0]['z']==-3
    print('ground samples',len(cells),'posts',posts,'projected tips',len(tips[0]['tips']))


def rail():
    h, w = 180, 320
    rgb = np.full((h,w,3), 198, 'uint8')
    valid = np.ones((h,w), 'uint8')
    def detect(mask, support):
        return _rail(rgb, mask, support, 225, 225, 1.3)
    assert detect(valid,valid) is None
    for u in (15,70,160,218,300):
        cv2.line(rgb,(u,62),(u,125),(62,34,31),4)
    result = detect(valid,valid)
    assert len(result['anchors'])==5 and all(p['tracked'] for p in result['anchors'])
    assert all(-7 < p['z'] < -5 for p in result['anchors'])
    assert not any(p['tracked'] for p in detect(valid,valid*0)['anchors'])
    assert json.loads(json.dumps(result))==result
    valid[:,:175]=0
    assert detect(valid,valid) is None
    print('uprights, masked pixels, support and ground intersections passed')


def planks():
    h, w, edge = 288, 512, 223
    rgb = np.full((h,w,3),(79,101,44),'uint8')
    rgb[edge:] = (180,107,85)
    mask = np.ones((h,w),'uint8')
    depth = np.tile(np.linspace(5.8,3.7,h-edge,dtype='float32')[:,None],(1,w))
    depth = np.pad(depth,((edge,0),(0,0)),constant_values=8)
    assert _deck(rgb,mask,mask,depth,410) is None
    for u in range(-224,225,32):
        cv2.line(rgb,(256+u,edge),(256+round(1.45*u),h-1),(62,34,31),2)
    result = _deck(rgb,mask,mask,depth,410)
    assert result and abs(result['edge']-edge)<4
    assert .35 < result['pitch'] < .51 and result['spans']>6
    assert _deck(rgb,mask*0,mask,depth,410) is None
    assert _deck(rgb,mask,mask,depth*0,410) is None
    print('deck perspective and missing-evidence checks passed',result)


def swings(folder):
    h,w = 284,512
    image = np.full((h,w,3), (201,182,152), 'uint8')
    good = np.ones((h,w),'uint8')
    depth = np.full((h,w),50,'float32')
    depth[:,405:] = 8.4
    def fit(ref, mask):
        return _swing(folder,ref,mask,good,depth,402,402,1.3)
    assert fit(image,good) is None
    cv2.line(image,(479,24),(421,217),(56,91,136),7)
    assert fit(image,good) is None
    cv2.line(image,(397,23),(361,106),(58,92,131),5)
    single=fit(image,good)
    assert single and single['supports'][1]['occluded']
    assert single['supports'][0]['sampled'] and not single['supports'][1]['sampled']
    assert single['supports'][0]['bearing']>single['supports'][1]['bearing']>0
    assert all(p['tracked']==0 for p in single['supports'])
    assert fit(image,good*0) is None
    hidden=good.copy()
    hidden[:,:401]=0
    assert fit(image,hidden) is None
    # A static camera still verifies the same structural feature over time.
    rng=np.random.default_rng(7)
    video=np.clip(image.astype('int16')+rng.integers(-8,9,image.shape),0,255).astype('uint8')
    collect(folder,[video[:,:,::-1].copy()]*3,[good*0]*3,0,[np.eye(3)]*3)
    supported=fit(image,good)
    assert supported and all(p['tracked']>=6 for p in supported['supports'])
    assert json.loads(json.dumps(supported))==supported
    collect(folder,[video]*3,[good*0,good,good],0,[np.eye(3)]*3)
    assert fit(image,good) is None
    (folder/'views.npz').unlink()
    print('swing detection, missing foot, masking and temporal confirmation passed')


def tilted():
    h,w = 240,400
    y,x = np.mgrid[:h,:w]
    nz,nx = -.125,.042
    ny = np.sqrt(1-nz*nz-nx*nx)
    v = nx*(x-w/2)/300+ny*(y-h/2)/300+nz
    d = (1.32/np.maximum(v,.01)).astype('float32')
    rng = np.random.default_rng(81)
    d *= 1+.006*rng.normal(size=d.shape)
    valid = (x<320).astype('uint8')
    d[x>=320] = 3.4
    d[(x>122)&(x<185)&(y>156)] = 4.8
    f = _ground_frame(d,300,300,1.3,valid,valid)
    assert f and f['after']>f['before']+.35
    assert np.linalg.norm(np.asarray(f['basis'][1])-[nx,ny,nz])<.015
    assert abs(f['eye']-1.32)<.045 and abs(f['horizon']-(h/2-nz*300/ny))<2
    assert np.isclose(np.linalg.det(f['basis']),1,atol=1e-5)
    assert _ground_frame(d,300,300,1.3,valid*0,valid) is None
    assert _ground_frame(np.full_like(d,6.),300,300,1.3,valid,valid) is None
    assert _ground_frame(d,300,300,1.3,(x<85).astype('uint8'),valid) is None
    pic = np.full((h,w,3),[103,192,80],dtype='uint8')
    before = _survey(pic,d,300,300,1.3,valid,valid)
    after = _survey(pic,d,300,300,1.3,valid,valid,f)
    assert len(after)>len(before)*2 and np.median([abs(c[2]) for c in after])<25
    print('pitch, roll, outlier, wall and narrow support checks passed',len(before),len(after))


def meadow():
    h,w = 300,540
    frame = dict(eye=1.25,basis=np.eye(3).tolist())
    colors = np.full((h,w,3),(135,193,249),'uint8')
    colors[150:] = (108,176,76)
    valid = np.ones((h,w),'uint8')
    def trees(mask,tracks):
        return _grove(colors,mask,tracks,430,430,frame)
    assert not trees(valid,valid)
    for x in (340,395,457):
        cv2.ellipse(colors,(x,92),(39,38),0,0,360,(26,103,82),-1)
        cv2.rectangle(colors,(x-5,118),(x+5,149),(26,45,56),-1)
    groves=trees(valid,valid)
    assert len(groves)==3 and all(t['x']>1.4 and -9<t['z']<-7 for t in groves)
    assert not trees(valid,valid*0)
    mask=valid.copy()
    mask[:,:430]=0
    assert not trees(mask,valid)
    colors[150:] = (215,220,246)
    assert not trees(valid,valid)
    d = np.full((h,w),4.2,'float32')
    def prop(mask,tracks,depth):
        return _round_prop(colors,mask,tracks,depth,430,430,frame)
    assert prop(valid,valid,d) is None
    cv2.circle(colors,(302,256),16,(222,41,17),-1)
    fruit = prop(valid,valid,d)
    assert fruit and abs(fruit['radius']-.16)<.01 and abs(fruit['z']+2.2)<.001
    assert not prop(valid,valid*0,d) and not prop(mask,valid,d)
    assert not prop(valid,valid,d*10)
    assert json.loads(json.dumps([groves,fruit]))==[groves,fruit]
    print('grove bearings, canopy and grass, red prop, masked and untracked pixels passed')


def reconstruction(folder):
    scene = folder/'scene'
    scene.mkdir()
    rgb = np.full((192, 320, 3), (227, 205, 166), dtype='uint8')
    cv2.imwrite(str(scene/'image.png'), rgb[..., ::-1])
    y, x = np.mgrid[122:191, 7:315]
    z = 1.6 * 195 / (y-96)
    points = np.zeros((x.size,14), '<f4')
    points[:, :3] = np.column_stack((((x-160)*z/195).ravel(),np.full(x.size,1.6),z.ravel()))
    points[:, 6] = 1
    (scene/'scene.ply').write_bytes(f'ply\nelement vertex {len(points)}\nend_header\n'.encode()+points.tobytes())
    camera = dict(width=320,height=192,focal_px=195)
    world = build(folder,dict(grow=1),camera)
    assert world['tracks']==0 and not world['painted'] and world['biome']=='dune'
    assert len(world['survey']) > 100
    assert json.loads(json.dumps(world))==build(folder,dict(grow=1),camera)
    cv2.imwrite(str(folder/'hole.png'),np.ones(y.shape,'uint8')*255)
    assert not build(folder,dict(grow=1),camera)['survey']
    print('unobserved regions excluded, deterministic reconstruction passed')
    # Camera with no translation. Feature support is valid, new depth is not.
    still = np.random.default_rng(42).integers(0, 255, size=rgb.shape, dtype='uint8')
    mask = np.zeros(rgb.shape[:2], 'uint8')
    collect(folder, [still]*7, [mask]*7, 0, [np.eye(3)]*7)
    with np.load(folder/'views.npz') as views:
        assert not views['separated'].item() and views['indices'].tolist()==[0,6,3]
    _, support, count, ids = _frame_support(folder, still)
    assert count>100 and support.any() and len(set(ids))==3
    print('static camera temporal support without triangulation:',count)


def colors(folder):
    anim = folder/'anim'
    anim.mkdir()
    assert bake(folder) is None
    doc = dict(meshes=[dict(primitives=[dict(attributes=dict(POSITION=0,COLOR_0=1))])],
        accessors=[dict(bufferView=0,componentType=5126,type='VEC3',count=2),
                   dict(bufferView=1,componentType=5121,type='VEC4',count=2)],
        bufferViews=[dict(byteOffset=0),dict(byteOffset=24)])
    header = json.dumps(doc).encode()
    header += b' ' * (-len(header)%4)
    blob = np.array([[0.,0.,0.],[1.,1.,1.]],'<f4').tobytes()+bytes([5,7,9,255])*2
    original = struct.pack('<4sIII4s',b'glTF',2,28+len(header)+len(blob),len(header),b'JSON')+header
    original += struct.pack('<I4s',len(blob),b'BIN\0')+blob
    (anim/'animated.glb').write_bytes(original)
    xyz = np.tile(np.array([0,65535],'<u2'),24).tobytes()
    channels = np.array([[255,0],[0,255],[0,0]],'uint8').repeat(8,axis=1)
    channels[:,::2] = [[255],[0],[0]]
    channels[:,1::2] = [[0],[255],[0]]
    raw = xyz + bytes(16*6) + channels.tobytes() + bytes([255]*16)
    data = base64.b64encode(gzip.compress(raw)[10:]).decode()
    (anim/'hero.json').write_text(json.dumps(dict(count=16,lo=[0]*3,hi=[1]*3,data=data)))
    result = (folder/bake(folder)).read_bytes()
    assert (anim/'animated.glb').read_bytes()==original
    assert result[-8:]==bytes([255,0,0,255,0,255,0,255])
    assert struct.unpack_from('<I',result,8)[0]==len(result)
    print('colour baking preserved the original and vertex alpha')


with tempfile.TemporaryDirectory() as tmp:
    survey()
    rail()
    planks()
    tilted()
    meadow()
    swings(Path(tmp))
    reconstruction(Path(tmp))
    colors(Path(tmp))
