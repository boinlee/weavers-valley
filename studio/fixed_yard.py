"""Read-only upgrades for a timber yard photographed from a fixed camera.

The studio server uses only candidate(). Keep image and numerical libraries
inside recover(), which runs in the isolated local composition process.
"""
import json


def candidate(land):
    yard = land.get('playground') or {}
    objects = land.get('objects') or []
    return bool(not land.get('fixedVersion') and not land.get('courtyard') and
                not land.get('floorFrame') and not land.get('rail') and
                land.get('deck') and land.get('panels') and land.get('bowl') and
                (land.get('swing') or {}).get('truss') and
                len(objects)==1 and (objects[0].get('tracking') or {}).get('bend') and
                (objects[0].get('mesh') or {}).get('soleDrops') and
                not (yard.get('fence') or {}).get('runVersion'))


def recover(job, info, image, ref, gray, masks, frames):
    import cv2
    import numpy as np
    from playground import register

    d = info['landscape']
    if (info.get('moving_camera') or not candidate(d) or
            [a['frame'] for a in d['panels']['checks']]!=frames or
            image.shape!=ref.shape or gray.shape[1:]!=image.shape[:2] or
            not (job/'scene/camera.json').is_file()):
        return
    with np.load(job/'views.npz') as views:
        if 'separated' not in views or bool(views['separated']):
            return
    camera = json.loads((job/'scene/camera.json').read_text())
    h,w = gray.shape[1:]
    fx = camera['focal_px']*w/camera['width']
    fy = camera['focal_px']*h/camera['height']
    old = d['objects'][0]
    plane = d['deck'].get('plane')
    patch = dict(box=old['box'],rows=d['panels']['rows'],edge=d['deck']['edge'])
    if not plane:
        from board_plane import register as fit_plane
        from landform import _frame_support, _project
        from objects3d import objects
        if not (job/'scene/scene.ply').is_file():
            return
        actor=info.get('actor') or {}
        contact=actor.get('shade') or actor.get('meshFoot')
        height=-actor['track'][0][1]-contact['at'][1]*actor['scale'] if contact else 1.6
        scale=float(np.clip(1.3/max(height,.25),.45,2.4))
        if abs(scale-d['scale'])>.00001:
            return
        cloud,_,_=_project(job,camera,(h,w),scale*info['grow'])
        props=d['objects']
        if not old['tracking'].get('profile'):
            track=json.loads((job/'track.json').read_text())
            window=track['source']
            if (info.get('fps')!=track['fps'] or
                    info.get('film')!=[window['start'],window['seconds']]):
                return
            traces=[]
            ok,_,_,indices=_frame_support(job,image,traces)
            if indices!=frames:
                return
            if (job/'hole.png').is_file():
                ok[cv2.resize(cv2.imread(str(job/'hole.png'),0),(w,h),interpolation=cv2.INTER_NEAREST)>0]=0
            verified={}
            props,_=objects(image,ok,cloud,fx,fy,scale*height,None,traces,frames,job,
                            verified_window=verified)
            if len(props)!=1:
                return
            obj=props[0]
            # The motion profile is a function of height. Require the
            # same silhouette, support heights and tracks, never exchange
            # the user's saved geometry for a newly tessellated surface.
            if (any(obj[k]!=old[k] for k in ('box','x','z')) or
                    any(obj['mesh'].get(k)!=old['mesh'].get(k) for k in
                        ('size','frontSamples','soleDrops','vertices','faces')) or
                    any(obj['tracking'].get(k)!=v for k,v in old['tracking'].items()) or
                    not obj['tracking'].get('profile')):
                return
            patch['profile']=obj['tracking']['profile']
            if verified.get('timed'):
                patch['film']=[verified['start'],verified['seconds']]
        plane=fit_plane(job,frames,d['deck'],props,d['bowl'],d.get('tricycle'),actor,cloud,fx,fy)
        if not plane:
            return
        patch['plane']=plane
    if any(abs(plane['camera'][key]-v)>.001 for key,v in [('fx',fx),('fy',fy)]):
        return
    site=register(plane,d['swing'],d['panels'],cv2.cvtColor(ref,cv2.COLOR_BGR2RGB),gray,masks,frames)
    if not site:
        return
    prior=d.get('playground')
    if prior:
        if not site['fence'].get('run') or any(site[k]!=prior[k] for k in ('method','truss','members')):
            return
        if any(site['fence'][key]!=v for key,v in prior['fence'].items()):
            return
        patch['run']=site['fence']['run']
    else:
        patch['playground']=site
    return patch
