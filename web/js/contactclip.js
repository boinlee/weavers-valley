// A reconstructed rig has a flat cloud of animated joints. Evaluate only
// those influencing the sole samples, without seeking the live mixer.
import {Vector3,Matrix4,Quaternion,MathUtils} from 'three';

const {smoothstep}=MathUtils;
const V=Vector3;

// Penalize motion between successive planted samples. At liftoff the
// coupling vanishes, letting the original swing absorb the correction.
// The three diagonals of this symmetric system suffice for the entire clip.
function plant(samples,weight,height){
  const n=samples.length,b=new Float64Array(n);
  const shift=samples.map(()=>new V());
  for(let i=0;i<n;i++){
    const prev=i?weight[i-1]:0,next=weight[i]||0;
    b[i]=1+prev+next;
    if(i){
      b[i]-=prev*prev/b[i-1];
      shift[i].addScaledVector(shift[i-1],prev/b[i-1]);
      shift[i].addScaledVector(samples[i-1],prev).addScaledVector(samples[i],-prev);
    }
    if(next)shift[i].addScaledVector(samples[i+1],next).addScaledVector(samples[i],-next);
    shift[i].y=0;
  }
  for(let i=n-1;i>=0;i--){
    if(i<n-1)shift[i].addScaledVector(shift[i+1],weight[i]);
    shift[i].divideScalar(b[i]);
  }
  // Keep an exceptionally long or ambiguous stance within the leg's reach.
  for(const q of shift)q.clampLength(0,.092*height);
  return shift;
}

export function contactClip(rig,hero){
  const {mesh,feet,height}=rig,{clip}=hero;
  if(!clip || clip.duration<=0 || !hero.path || hero.mixer.period || mesh.bindMode!=='attached')return;
  const {bones,boneInverses}=mesh.skeleton;
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes;
  const tracks=new Map(clip.tracks.map(t=>[t.name,t]));
  const channels=new Map();
  const samples=feet.map(f=>f.points.map(index=>{
    const p=new V().fromBufferAttribute(position,index).applyMatrix4(mesh.bindMatrix);
    const links=[];
    for(let i=0;i<4;i++){
      const j=skinIndex.getComponent(index,i),w=skinWeight.getComponent(index,i);
      if(!w)continue;
      if(!channels.has(j)){
        const name=bones[j].name;
        const tr=tracks.get(name+'.position'),rot=tracks.get(name+'.quaternion');
        if(!j || !tr || !rot || tracks.has(name+'.scale'))return null;
        channels.set(j,{tr:tr.createInterpolant(),rot:rot.createInterpolant(),
          matrix:new Matrix4(),scale:bones[j].scale,inverse:boneInverses[j]});
      }
      links.push([channels.get(j).matrix,w]);
    }
    return {p,links};
  }));
  if(samples.some(group=>group.includes(null)) || !channels.size)return;
  const n=Math.min(64,Math.max(hero.path.length,channels.values().next().value.tr.parameterPositions.length));
  if(n<3)return;
  // Work in path-relative coordinates. Tile translation is deliberately
  // absent so the same profile works on the outbound and return passes.
  hero.o.updateMatrixWorld(true);
  const root=new Matrix4().copy(bones[0].matrixWorld);
  const base=hero.o.position;
  root.elements[12]-=base.x;root.elements[13]-=base.y;root.elements[14]-=base.z;
  const q=new V(),v=new V(),rotation=new Quaternion();
  const curves=feet.map(()=>({positions:[],lows:[]}));
  for(let i=0;i<n;i++){
    const seconds=clip.duration*i/(n-1),phase=(seconds/hero.span)%2;
    const offset=hero.at(phase<=1?phase:2-phase).sub(hero.path[0]);
    for(const {matrix,tr,rot,scale,inverse} of channels.values()){
      v.fromArray(tr.evaluate(seconds));rotation.fromArray(rot.evaluate(seconds));
      matrix.compose(v,rotation,scale).premultiply(root).multiply(inverse);
    }
    let min=Infinity;
    for(const [k,group] of samples.entries()){
      const centre=new V();
      let low=Infinity;
      for(const {p,links} of group){
        q.setScalar(0);
        for(const [matrix,w] of links)q.addScaledVector(v.copy(p).applyMatrix4(matrix),w);
        centre.add(q);low=Math.min(low,q.y);
      }
      curves[k].positions.push(centre.divideScalar(group.length).add(offset));
      curves[k].lows.push(low);
      min=Math.min(min,low);
    }
    for(const c of curves)c.lows[i]-=min;
  }
  for(const c of curves){
    // A foot raised for the whole take cannot establish a sole offset.
    const floor=Math.min(...c.lows);
    c.bias=floor<=.021*height?floor:0;
    const weight=[];
    for(let i=1;i<n;i++){
      const lift=Math.max(c.lows[i-1],c.lows[i])-c.bias;
      weight.push(48*(1-smoothstep(lift/height,.006,.019)));
    }
    c.shifts=plant(c.positions,weight,height);
    c.touch=c.lows.map((y,i)=>{
      if((i!==0 && i!==n-1) || y-c.bias>=.006*height || weight[i-1] || weight[i])return 0;
      const j=i===0?1:i-1;
      const travel=c.positions[i].distanceTo(c.positions[j]);
      const low=(.009*height+c.bias-y)/(c.lows[j]-y);
      return Math.max(0,Math.min(.44,low,.088*height/Math.max(travel,1e-6)-.04));
    });
  }
  return {curves,n,duration:clip.duration};
}

// Near a ping-pong turn the contact can be shorter than a key interval.
// The approach and departure retrace the same curve. Stop at the release
// point, rounding its corner over 8% of an interval. Its derivative stays
// between zero and one, so the hoof never has to race to catch up.
export function clipShift(curve,i,u,height,out){
  const j=Math.min(i+1,curve.shifts.length-1);
  const edge=curve.touch[i]||curve.touch[j];
  if(!edge || i===j)return out.lerpVectors(curve.shifts[i],curve.shifts[j],u);
  const distance=curve.touch[i]?u:1-u;
  if(distance>=edge+.08)return out.lerpVectors(curve.shifts[i],curve.shifts[j],u);
  const x=edge+.04+Math.max(0,distance-edge)**2/.16;
  const t=curve.touch[i]?x:1-x;
  out.lerpVectors(curve.shifts[i],curve.shifts[j],t);
  out.addScaledVector(curve.positions[i],u-t).addScaledVector(curve.positions[j],t-u);
  out.y=0;
  return out.clampLength(0,.092*height);
}
