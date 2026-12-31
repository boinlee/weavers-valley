// A flat reconstructed rig may extend a head tilt into a near inversion.
// Use the live eye line to turn the head as a unit, blending down the
// neck. The source action and its keyframes remain untouched.
import {Vector3,Quaternion,MathUtils,Matrix4} from 'three';
const {smoothstep,clamp}=MathUtils;
const up=new Vector3(0,1,0),a=new Vector3(),b=new Vector3(),axis=new Vector3();
const q=new Quaternion(),pivot=new Vector3();

export function headBalance(mesh,eyes){
  if(eyes?.anchors?.length!==2 || !eyes.open || mesh.bindMode!=='attached')return;
  const {bones,boneInverses}=mesh.skeleton,root=bones[0];
  const g=mesh.geometry,p=g.attributes.position,{min,max}=g.boundingBox,h=max.y-min.y;
  if(!(h>0) || !mesh.bindMatrix.equals(new Matrix4()))return;
  if(root.parent!==mesh.parent || !bones.slice(1).every(b=>b.parent===root))return;
  const [i,j]=eyes.anchors;
  const centre=new Vector3().fromBufferAttribute(p,i).lerp(a.fromBufferAttribute(p,j),.5);
  if(centre.y<min.y+.66*h)return;
  const joints=[],influence=new Float32Array(bones.length);
  const inverse=new Matrix4();
  let total=0;
  for(let k=1;k<bones.length;k++){
    // Rest position of the joint, independent of the animation phase at load.
    const m=inverse.copy(boneInverses[k]).invert();
    const point=a.setFromMatrixPosition(m);
    const gain=(1-smoothstep(point.distanceTo(centre)/h,.239,.477))*
      smoothstep((point.y-min.y)/h,.416,.635);
    if(gain<.001)continue;
    influence[k]=gain;
    const weight=gain*(1-gain);
    total+=weight;
    joints.push({bone:bones[k],gain,weight,position:new Vector3(),rotation:new Quaternion()});
  }
  if(total<1 || joints.length>bones.length*.55)return;
  const {skinIndex,skinWeight}=g.attributes;
  for(const index of eyes.anchors)for(let j=0;j<4;j++){
    if(skinWeight.getComponent(index,j)>.001 && influence[skinIndex.getComponent(index,j)]<.999)return;
  }
  // A filmed three-frame tilt is only projected onto the image plane.
  // Bound its influence and retain a conservative limit for older takes.
  const limit=Number.isFinite(eyes.tilt)?clamp(eyes.tilt,.5,.70)-.34:.22;
  return {
    joints,blend:0,angle:0,
    restore(){
      if(!this.angle)return;
      for(const {bone,position,rotation} of joints){
        bone.position.copy(position);bone.quaternion.copy(rotation);
      }
      this.angle=0;
    },
    pose(follow,dt){
      this.blend+=((follow?1:0)-this.blend)*(1-Math.exp(-dt*13));
      if(this.blend<.001)return;
      mesh.getVertexPosition(i,a).applyMatrix4(mesh.matrixWorld);
      mesh.getVertexPosition(j,b).applyMatrix4(mesh.matrixWorld);
      axis.subVectors(b,a).normalize();
      const tilt=Math.asin(clamp(axis.y,-1,1));
      const excess=Math.abs(tilt)-.34;
      if(excess<=0 || Math.abs(axis.y)>=.998)return;
      // The correction axis becomes ambiguous if the eyes line up
      // vertically. Fade smoothly before that singularity.
      const confidence=1-smoothstep(Math.abs(axis.y),.966,.998);
      // Do not flatten the filmed gesture. Compress the excessive part
      // smoothly so engaging or releasing the limit cannot cause a snap.
      this.angle=-Math.sign(tilt)*Math.min(.66,excess-limit*Math.tanh(excess/limit))*this.blend*confidence;
      axis.cross(up).normalize();
      // The partially weighted joints straddle the moving neck. Keeping
      // this pivot in root space avoids stretching the base of the neck.
      pivot.setScalar(0);
      for(const {bone,weight} of joints)if(weight)pivot.addScaledVector(bone.position,weight);
      pivot.multiplyScalar(1/total);
      axis.applyQuaternion(root.getWorldQuaternion(q).invert());
      for(const link of joints){
        const {bone,gain,position,rotation}=link;
        position.copy(bone.position);rotation.copy(bone.quaternion);
        q.setFromAxisAngle(axis,this.angle*gain);
        bone.position.sub(pivot).applyQuaternion(q).add(pivot);
        bone.quaternion.premultiply(q);
        bone.updateMatrixWorld(true);
      }
    }
  };
}
