// Complete only a collapsed, nearly black region on the unseen side of
// a pale Studio actor. Original GLBs, the comparison clip and all animation
// keys stay untouched. A normally coloured mesh needs no additional work.
import {Matrix4,Quaternion,Vector3} from 'three';

export function candidate(actor,mesh,clip){
  if(!actor.mesh || !actor.splats || !actor.track || !clip || !mesh.isSkinnedMesh ||
     actor.track.length<3 || actor.track.length>64 || !Number.isFinite(actor.yaw) ||
     !(actor.scale>0) || actor.track.some(p=>p.length!==3 || !p.every(Number.isFinite)))return false;
  const g=mesh.geometry,a=g.attributes,c=a.color;
  if(!g.index || !c?.normalized || c.itemSize!==4 || !(c.array instanceof Uint8Array) ||
     c.count<500 || c.count>150000 || g.index.count>900000 ||
     !['position','normal','skinIndex','skinWeight','color'].every(k=>
       a[k]?.count===c.count && !a[k].isInterleavedBufferAttribute))return false;
  const rgb=c.array;
  let dark=0,light=0;
  for(let i=0;i<rgb.length;i+=4){
    const lo=Math.min(rgb[i],rgb[i+1],rgb[i+2]),hi=Math.max(rgb[i],rgb[i+1],rgb[i+2]);
    if(hi<=1)dark++;
    if(lo>50 && hi-lo<62)light++;
  }
  return dark>c.count*.035 && light>c.count*.15;
}

// Sample the original flat rig in the source camera's coordinates. Read
// keys directly, before the walk loop adjusts the clip or plants the feet.
export function views(mesh,clip,actor){
  const {bones,boneInverses}=mesh.skeleton;
  const n=actor.track.length;
  if(bones.length<64 || bones.length>2048 || mesh.bindMode!=='attached' ||
     !bones.slice(1).every(b=>b.parent===bones[0]) ||
     !mesh.bindMatrix.equals(new Matrix4()))return null;
  const tracks=new Map(clip.tracks.map(t=>[t.name,t]));
  const out=new Float32Array(n*bones.length*16);
  const frame=new Matrix4(),root=new Matrix4(),joint=new Matrix4();
  const pos=new Vector3(),rot=new Quaternion(),scale=new Vector3().setScalar(actor.scale);
  const yaw=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),actor.yaw);
  const origin=bones[0];
  root.compose(origin.position,origin.quaternion,origin.scale);
  const channels=[];
  if(tracks.size!==2*(bones.length-1))return null;
  for(let j=1;j<bones.length;j++){
    const name=bones[j].name,tr=tracks.get(name+'.position'),q=tracks.get(name+'.quaternion');
    if(!/^joint_\d+$/.test(name) || !tr || !q || tr.times.length<n || q.times.length<n ||
       tr.getValueSize()!==3 || q.getValueSize()!==4)return null;
    channels.push({j,tr,q});
  }
  for(let i=0;i<n;i++){
    const k=actor.meshReverse?n-1-i:i;
    frame.compose(pos.fromArray(actor.track[i]),yaw,scale).multiply(root);
    const offset=i*bones.length;
    joint.multiplyMatrices(frame,boneInverses[0]).toArray(out,offset*16);
    for(const {j,tr,q} of channels){
      pos.fromArray(tr.values,3*k);rot.fromArray(q.values,4*k);
      joint.compose(pos,rot,bones[j].scale).premultiply(frame).multiply(boneInverses[j]);
      joint.toArray(out,16*(offset+j));
    }
  }
  return out;
}

// Retain at most four paint buffers for this tab. Never hold the original
// rig, clips or geometry. No validator means no reuse, even at the same URL.
const recent=new Map();
export async function completeCoat(g,actor,signal,revision){
  let worker;
  try{
    const clip=g.animations[0],meshes=[];
    g.scene.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o);});
    const mesh=meshes[0];
    if(meshes.length!==1 || !candidate(actor,mesh,clip) || signal?.aborted)return;
    const key=revision && JSON.stringify([revision,actor.scale,actor.yaw,actor.track,!!actor.meshReverse]);
    const {index,attributes:a}=mesh.geometry;
    const apply=data=>{
      a.color.array.set(data.colors);a.color.needsUpdate=true;
      g.scene.userData.coat=data.report;
    };
    if(key && recent.has(key)){
      const record=recent.get(key);
      recent.delete(key);recent.set(key,record);
      apply(record);return;
    }
    const matrices=views(mesh,clip,actor);
    if(!matrices)return;
    const input={matrices,frames:actor.track.length,indices:index.array,film:mesh.userData.filmColor};
    for(const k of ['position','normal','skinIndex','skinWeight','color'])input[k]=a[k].array;
    worker=new Worker(new URL('./coat-worker.js',import.meta.url),{type:'module'});
    const data=await new Promise(resolve=>{
      const finish=result=>{
        clearTimeout(timer);signal?.removeEventListener('abort',abort);resolve(result);
      };
      const abort=()=>finish(null);
      const timer=setTimeout(abort,1600);
      signal?.addEventListener('abort',abort,{once:true});
      worker.onmessage=e=>finish(e.data);
      worker.onerror=e=>{e.preventDefault();abort();};
      worker.postMessage(input,[matrices.buffer]);
    });
    if(data?.colors && !signal?.aborted){
      apply(data);
      if(key){
        recent.set(key,data);
        if(recent.size>4)recent.delete(recent.keys().next().value);
      }
    }
  }catch(e){
    // Sandboxed embedded browsers may disable module workers.
    if(!signal?.aborted)console.warn('Actor colour completion unavailable',e);
  }finally{worker?.terminate();}
}
