// Use the same diagonal as the rendered ground and Terrain.at. Coordinates
// here are fractional grid indices, heights are in walking units.
import { MathUtils } from 'three';

export function floorTriangle(x,z,N){
  const i=Math.floor(x),j=Math.floor(z),a=x-i,b=z-j,k=j*N+i;
  return a+b<=1 ? [[k,1-a-b],[k+1,a],[k+N,b]] :
    [[k+1,1-b],[k+N,1-a],[k+N+1,a+b-1]];
}

// A footprint, when supplied, is already normalised at the contact.
// Otherwise project the residual onto the three supporting vertices.
export function fitContacts(y,list,strength,limit){
  for(const {tri,h,weight=1,patch} of list){
    let error=h,norm=0;
    for(const [k,w] of tri){error-=y[k]*w;norm+=w*w;}
    const delta=weight*strength*MathUtils.clamp(error,-limit,limit)/(patch?1:norm);
    for(const [k,w] of (patch??tri))y[k]+=delta*w;
  }
}

// A mix of thin-plate and harmonic smoothing avoids sharp changes of
// gradient without flattening a sloping bank. Callers omit fixed cells
// and the two outer rows shared with neighbouring terrain.
export function relaxBank(y,N,active,stiffness){
  for(const {k,blend,prior} of active){
    const near=y[k-1]+y[k+1]+y[k-N]+y[k+N];
    const diag=y[k-N-1]+y[k-N+1]+y[k+N-1]+y[k+N+1];
    const far=y[k-2]+y[k+2]+y[k-2*N]+y[k+2*N];
    const plate=(8*near-2*diag-far)*.05;
    y[k]=MathUtils.lerp(prior,MathUtils.lerp(near*.25,plate,stiffness),blend);
  }
}
