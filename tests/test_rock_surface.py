"""Known bowed and slanted faces in either direction, occlusion, and bad poses."""
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from rock_surface import fit


def fixture(mirror=False):
    w,h,fx=800,448,636
    K=np.array([[fx,0,w/2],[0,fx,h/2],[0.,0.,1.]])
    width=156
    x,y=(62 if mirror else 582),304
    u=np.arange(w,dtype=float)
    along=(u-x)/width
    if mirror:along=1-along
    distance=7.1+.23*np.cos(along.clip(0,1)*np.pi)+.08*along
    rng=np.random.default_rng(602)
    tex=cv2.GaussianBlur(rng.integers(0,255,(h,w),np.uint8),(5,5),.9)
    images=[tex]
    poses=[]
    for baseline in (1.03,.61):
        if mirror:baseline=-baseline
        projected=u-fx*baseline/distance
        assert np.diff(projected).min()>0
        rows,cols=np.mgrid[:h,:w]
        source=np.interp(cols,projected,u)
        images.append(cv2.remap(tex,source.astype('float32'),rows.astype('float32'),cv2.INTER_LINEAR))
        poses.append(dict(centre=[baseline,0,0],rotation=np.eye(3).tolist()))
    island=np.zeros((h,w),bool)
    island[y:y+23,x:x+width]=True
    bands=[(a+5.5,a,a+11,y,y+22) for a in range(x,x+width,12)]
    rock=dict(profile=[[0,0,0,70,40,30,121,80,65] for _ in bands],box=[x,y,width,23],distance=7.16)
    images=np.stack(images)
    return (rock,bands,island,images,np.zeros_like(images),poses,K,1.,1.3,None),np.interp(np.array(bands)[:,0],u,distance)


def check(mirror):
    args,desired=fixture(mirror)
    rock,bands,island,images,mask,poses,K,*rest=args
    info=fit(*args)
    assert info and 'cap' not in info['relief']
    line=np.array(info['profile'])
    assert np.all(np.diff(line[:,0])>0)
    measured=2-line[:,1]
    error=abs(measured-desired)
    print('mirror',mirror,'median and maximum depth error',round(float(np.median(error)),5),round(float(error.max()),5))
    assert np.median(error)<.021 and max(error)<.055
    assert max(abs(np.array(info['relief']['base'])-(1.3-102.5*desired/636)))<.012
    left,_,width,_=rock['box']
    mask[0,:,left+60:left+82]=1
    gap=fit(*args)
    assert gap and not any(gap['relief']['hits'][5:7])
    mask[2]=1
    assert fit(*args) is None
    mask[:]=0
    assert fit(rock,bands,island,images*0,mask,poses,K,*rest) is None
    assert fit(rock,bands,island,images,mask,[poses[0]]*2,K,*rest) is None
    assert fit(rock,bands,island,images,mask,poses[:1],K,*rest) is None
    bad=[poses[0],dict(poses[1],centre=[0,0,0])]
    assert fit(rock,bands,island,images,mask,bad,K,*rest) is None
    images[2]=np.roll(images[2],25,axis=1)
    assert fit(*args) is None


if __name__=='__main__':
    for reflected in (False,True):
        check(reflected)
