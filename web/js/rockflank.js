import {bedProfile} from './stonebed.js';
// Check that a reconstruction belongs to this exact profile. A cached
// supplemental fit may have the same frame IDs but a different scale.
export function supportedEnds({profile,relief:r},ends=r?.flanks){
  const c=r?.camera,n=profile?.length;
  const numbers=(a,len)=>Array.isArray(a) && a.length===len && a.every(Number.isFinite);
  if(!Array.isArray(ends) || !ends.length || ends.length>2 || !c || c.basis || !(c.fx>0 && c.fy>0) ||
     !numbers(r.frames,3) || new Set(r.frames).size!==3 || !(n>=6) || r.cap?.length!==n ||
     r.base?.length!==n || new Set(ends.map(p=>p?.side)).size!==ends.length)return false;
  return ends.every(edge=>{
    const {side,anchor,offsets,views,trace}=edge??{};
    if(![0,1].includes(side) || !numbers(anchor,4) || !numbers(offsets,2) ||
       !Array.isArray(views) || views.length!==3 || !Array.isArray(trace) || trace.length>180)return false;
    const i=side?n-1:0,[x,z,h,y]=anchor;
    if(!anchor.every((v,j)=>v===(j===3?r.base[i]:profile[i][j])) ||
       !(h>.09 && h<1.1 && z>-10.1 && z<-1.3))return false;
    const room=Math.min(.085,.45*Math.abs(profile[side?n-2:1][0]-x));
    const pixel=(2-z)/c.fx;
    if(!offsets.every(d=>Math.abs(d)<=room+.000001) ||
       !views.every((v,j)=>numbers(v,6) && v[0]===r.frames[j] && Number.isInteger(v[1]) &&
         v[1]>=6 && v[1]<=180 && v[2]>=0 && v[2]<=.66 && Math.abs(v[3])<.18 &&
         Math.abs(v[4])<=.42 && Math.abs(v[5])<=1.4))return false;
    const spread=a=>Math.max(...a)-Math.min(...a);
    const centres=views.map(v=>v[3]+.5*h*v[4]),angles=views.map(v=>v[4]).sort((a,b)=>a-b);
    if(spread(centres)>2.61*pixel || spread(angles)*h>1.86*pixel ||
       Math.abs(.5*(offsets[0]+offsets[1])-centres[0])>.000003 ||
       Math.abs(offsets[1]-offsets[0]-h*angles[1])>.000003)return false;
    const [,count,,start,slope]=views[0];
    return trace.length===count && trace.every((p,j)=>{
      if(!numbers(p,2) || p[0]<0 || p[0]>=c.width || p[1]<0 || p[1]>=c.height ||
         !Number.isInteger(p[1]) || (j && p[1]<=trace[j-1][1]))return false;
      const dy=c.eye-(p[1]-c.height/2)*(2-z)/c.fy-y;
      return dy>=0 && dy<=h && Math.abs((x+start+slope*dy)/pixel+c.width/2-p[0])<1.6;
    });
  });
}

export function restoreEnds(data,patch){
  if(!Array.isArray(patch) || !patch.length || patch.length>3 ||
     new Set(patch.map(p=>p?.index)).size!==patch.length)return false;
  const same=(a,b)=>a===b || !!(a && b && typeof a==='object' && typeof b==='object' &&
    Array.isArray(a)===Array.isArray(b) && Object.keys(a).length===Object.keys(b).length &&
    Object.keys(a).every(k=>Object.hasOwn(b,k) && same(a[k],b[k])));
  for(const item of patch){
    if(!Number.isInteger(item?.index))return false;
    const o=data.outcrops?.[item.index],r=o?.relief;
    if(!r || r.bedVersion || r.bed ||
       (r.flankVersion && (!item.bed || !same(r.flanks,item.sides))) ||
       !supportedEnds(o,item.sides) || !r.frames.every((id,j)=>id===data.frames[j]))return false;
  }
  let changed=false;
  for(const {index,sides,bed} of patch){
    const o=data.outcrops[index],r=o.relief;
    if(!r.flankVersion){
      Object.assign(r,{flankVersion:1,flanks:sides});
      changed=true;
    }
    if(bed && bedProfile(o,bed)){
      Object.assign(r,{bedVersion:1,bed});
      changed=true;
    }
  }
  return changed;
}
