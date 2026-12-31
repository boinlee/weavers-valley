// Show sample footprints on the actual walking triangles. This is an optional
// overlay only. Neither vertex colours, collision meshes nor foot heights change.
import * as THREE from 'three';

const size=65, mid=32;
const swatches=['#51c6e9','#51c6e9','#ff8197','#ff8197','#76edb2','#76edb2'];
const names=['기준 화면','기준 화면','화면 밖','가려진 곳','높이 보정','마루 높이'];
const tables=new WeakMap();
function table(data){
  if(tables.has(data))return tables.get(data);
  const grid=new Uint8Array(size*size*4);
  for(const [x,z,,,,,tag] of data.survey){
    if(Math.abs(x)>mid||Math.abs(z)>mid)continue;
    const k=4*((mid+z)*size+mid+x),code=tag??0;
    const colour=parseInt(swatches[code].slice(1),16);
    grid[k]=colour>>16;grid[k+1]=colour>>8;grid[k+2]=colour;grid[k+3]=code+1;
  }
  tables.set(data,grid);
  return grid;
}

export function paintSurvey(ctx,data){
  ctx.save();
  ctx.fillStyle='rgba(13,34,46,.61)';
  ctx.fillRect(-32,-12,64,24);
  ctx.scale(1/3,1/3);
  // Adjacent cells touch, with a small inset to keep the resolution visible.
  for(const [x,z,,,,,tag] of data.survey){
    ctx.fillStyle=swatches[tag??0];
    ctx.fillRect(x-.48,z-.48,.96,.96);
  }
  ctx.restore();
}

function surfaceLayer(cell){
  const tex=new THREE.DataTexture(table(cell.terrain.evidence),size,size);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.needsUpdate=true;
  const mat=new THREE.ShaderMaterial({
    uniforms:{survey:{value:tex}},transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    vertexShader:`
      varying vec2 local;
      void main(){
        local=position.xz*3.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 local;
      uniform sampler2D survey;
      void main(){
        vec2 cell=floor(local+.5);
        if(max(abs(cell.x),abs(cell.y))>${mid}.)discard;
        vec4 ink=texture2D(survey,cell/${size}.+.5);
        if(ink.a<.001)discard;
        vec2 edge=abs(local-cell);
        float line=smoothstep(.42,.49,max(edge.x,edge.y));
        gl_FragColor=vec4(ink.rgb,(ink.a<.009?.53:.83)*(1.-line*.59));
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(cell.terrain.surface.geometry,mat);
  mesh.name='Ground sample coverage';
  mesh.renderOrder=-5;
  mesh.raycast=()=>{};
  // The terrain owns the geometry and may still be visible in another slot.
  return {mesh,dispose(){mesh.removeFromParent();tex.dispose();mat.dispose();}};
}

export class SurveyLayers{
  constructor(){
    this.slots=new Map();
  }
  clear(){
    for(const layer of this.slots.values())layer.dispose();
    this.slots.clear();
  }
  update(t,x,z){
    for(const [index,layer] of this.slots){
      if(t.slots.get(index)!==layer.entry){
        layer.dispose();this.slots.delete(index);
      }
    }
    for(const [index,entry] of t.slots){
      if(!entry.cell.terrain.evidence.survey?.length)continue;
      if(this.slots.has(index))continue;
      const layer=surfaceLayer(entry.cell);
      layer.mesh.position.copy(entry.group.position);
      t.scene.add(layer.mesh);
      // Slot changes can occur between map updates. Release the overlay
      // before its owner disposes the shared buffers on the very same frame.
      const dispose=()=>{
        entry.group.removeEventListener('removed',dispose);
        layer.dispose();this.slots.delete(index);
      };
      entry.group.addEventListener('removed',dispose);
      this.slots.set(index,{entry,dispose});
    }
    const data=t.active.terrain.evidence;
    const u=Math.round(x*3),v=Math.round(z*3);
    if(Math.abs(u)>mid||Math.abs(v)>mid||!data.survey?.length)return '생성 지면';
    const code=table(data)[4*((mid+v)*size+mid+u)+3]-1;
    if(data.vertical && code===4)return '눈과 얼음 높이';
    if(data.grass && code===4)return '잔디 높이';
    return names[code]??'생성 지면';
  }
}
