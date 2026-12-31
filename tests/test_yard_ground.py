"""Known tilted lawn, two baselines, masked props and contradictory flows."""
from pathlib import Path
import sys
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'studio'))
from yard_ground import measure, _lawn


def run():
    h,w,f=480,840,650
    cp,sp=np.cos(.054),np.sin(.054)
    eye=.175
    def slope(v):
        return cp-sp*((v-h/2)/f)
    def down(v):
        return (sp+cp*((v-h/2)/f))/slope(v)
    rgb=np.full((h,w,3),[78,98,62],np.uint8)
    mask=np.zeros((h,w),np.uint8)
    mask[:,385:463]=1
    deck={'edge':405}
    fence={'rows':[128,168,220,250]}
    court={'deck':{'depth':.5,'rise':.035},'fence':{'depth':2.5,'rise':.045}}
    swing={'supports':[{'pixel':[725,40,652,325]}]}
    cycle={'wheel':[160,349,28,55],'seat':[182,311,24,9],
           'bar':[241,291,31,15],'tube':[155,326,66,9]}
    window={'side':-1,'columns':[24,48,72],'rows':[62,78,181,289]}
    scale=np.array([6.2,4.1])
    boards=np.mgrid[12:w:6,422:h:6].reshape(2,-1).T
    args=(deck,fence,swing,cycle,window)
    grid=_lawn(rgb,mask,*args)
    u,v=grid.T
    assert min(v)>=262 and max(v)<393
    assert not ((u>=385)&(u<463)).any()
    assert not ((u<80)&(v<297)).any()
    assert not ((u>140)&(u<280)&(v>284)&(v<371)).any()
    assert not ((abs(u-652)<10)&(abs(v-325)<10)).any()

    def solve(mode,cam=rgb):
        def track(points):
            u,v=points.T
            # Explicitly intersect each ray with Y=.03*D+.012*X-.027.
            ratio=(u-w/2)/(f*slope(v))
            depth=(eye+.027)/(down(v)+.03+.012*ratio)
            delta=scale[:,None]*slope(v)/depth
            vertical=np.zeros_like(delta)
            if mode=='wrong':delta[1]*=1.25
            if mode=='jump':vertical[0]=1.2
            if mode=='wall':delta[:]=scale[:,None]*slope(v)/1.35
            if mode=='sparse':return points[:9],delta[:,:9],vertical[:,:9]
            if mode=='missing':return
            if mode=='outliers':delta[0,::5]*=1.7
            return points,delta,vertical
        return measure(cam,mask,track,scale,slope,down,f,eye,court,*args,boards)

    for mode in ('perfect','outliers'):
        result=solve(mode)
        assert result and len(result['lawn'])>45 and result['boards']
        assert result['pairError']<1e-6
        assert len(result['rays'])==len(result['lawn'])+len(result['boards'])
        for k,(u,v,raw) in enumerate(result['rays']):
            ratio=(u-w/2)/(f*slope(v))
            if k<len(result['lawn']):
                assert not mask[v,u] and v<deck['edge']
                expected=(eye+.027)/(down(v)+.03+.012*ratio)
            else:
                assert v>deck['edge']
                expected=(eye-court['deck']['rise'])/down(v)
            assert abs(raw/10000-expected)<.000051
        for x,d,y,r,g,b,n in result['lawn']:
            assert abs(y-.03*d-.012*x+270)<8 and n>=3
            assert [r,g,b]==[78,98,62]
        print(mode,len(result['lawn']),result['tracks'])
    for mode in ('wrong','jump','wall','sparse','missing'):
        assert solve(mode) is None,mode
    assert not solve('perfect',rgb*0)
    print('Planar lawn recovered. Moving, frontal, obscured and sparse areas rejected.')


if __name__=='__main__':
    run()
