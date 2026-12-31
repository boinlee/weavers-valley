// A vertical camera move measures a distance per compact silhouette.
// The ridgeline lies on those rays. Both shoulders, thickness, underside
// and any continuation beyond the filmed border are generated locally.
import * as THREE from 'three';

const V=THREE.Vector3;
export function iceFoot(stone,camera){
  const {width,height,fx,fy,eye}=camera;
  const {profile,depth:d,foot}=stone;
  const u=(profile[0][0]+profile.at(-1)[0])*.5;
  return new V((u-width*.5)*d/fx,eye-(foot-height*.5)*d/fy,2-d);
}

export function frostStone(stone,camera,at){
  const {width:w,height:h,fx,fy,eye}=camera;
  const {profile,foot,depth:d,clipped,color}=stone;
  const anchor=iceFoot(stone,camera);
  if(Math.abs(at(anchor.x,anchor.z)-anchor.y)>.034)return;
  const span=profile.at(-1)[0]-profile[0][0];
  const line=profile.slice();
  if(clipped){
    const [u,v]=clipped<0?line[0]:line.at(-1);
    for(const t of [.12,.23,.32]){
      const point=[u+clipped*t*span,THREE.MathUtils.lerp(v,foot,t*t*8)];
      if(clipped<0)line.unshift(point);else line.push(point);
    }
  }
  const extent=Math.min(span*d/fx,(foot-Math.min(...profile.map(p=>p[1])))*d/fy*1.6);
  const base=new THREE.Color().setRGB(...color.map(x=>x/255),THREE.SRGBColorSpace);
  const positions=[],colors=[];
  function face(a,b,c){
    for(const p of [a,b,c]){
      positions.push(...p);
      colors.push(base.r*p.light,base.g*p.light,base.b*p.light);
    }
  }
  const ridge=[];
  const rings=line.map(([u,v],i)=>{
    const rim=extent*(.48+.5*Math.sin(Math.PI*i/(line.length-1))+.045*Math.sin(u*2.47));
    const gain=1.16+.21*Math.sin(u*.84);
    function point(dz,lift,light){
      const depth=d+dz*rim,x=(u-w*.5)*depth/fx,z=2-depth;
      const roof=eye-(v-h*.5)*depth/fy;
      const floor=at(x,z);
      const y=lift===1?roof:lift===0?Math.min(floor-.023,roof-.029):
        roof-Math.max(.003,(1-lift)*(roof-floor+.008));
      return Object.assign(new V(x,y,z),{light:light*gain});
    }
    const top=point(0,1,1.43);
    if(u>=0 && u<w)ridge.push(top.toArray());
    return [point(-.31,0,.59),point(-.33,.42,.98),point(-.24,.82,1.21),
      top,point(.28,.74,1.34),point(.48,.33,1.06),point(.43,0,.62)];
  });
  for(let i=1;i<rings.length;i++){
    const a=rings[i-1],b=rings[i];
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length;
      face(a[j],b[j],b[k]);face(a[j],b[k],a[k]);
    }
  }
  for(const row of [rings[0],rings.at(-1)]){
    const centre=new V();
    for(const p of row)centre.add(p);
    centre.divideScalar(row.length);centre.light=.91;
    for(let j=0;j<row.length;j++){
      const a=row[j],b=row[(j+1)%row.length];
      if(row===rings[0])face(centre,a,b);else face(centre,b,a);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(positions.length*2/3),2));
  geometry.computeVertexNormals();geometry.computeBoundingBox();
  const bounds=geometry.boundingBox,size=bounds.getSize(new V()),centre=bounds.getCenter(new V());
  return {geometry,mark:{kind:'frostStone',observed:true,x:centre.x,z:centre.z,
    width:size.x,depth:size.z,faces:positions.length/9,bounds,anchor,ridge,clipped,profile,foot}};
}
