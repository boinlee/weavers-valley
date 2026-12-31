// A small reflected view of the actual articulated meshes. No second tick,
// second shadow pass, depth readback, screen capture or per-frame textures.
import * as THREE from 'three';

const {smoothstep}=THREE.MathUtils;
const up=new THREE.Vector3(0,1,0);
const layer=29;
export class LakeView {
  constructor(){
    this.camera=new THREE.PerspectiveCamera();
    this.camera.layers.set(layer);
    this.direction=new THREE.Vector3();
    this.orientation=new THREE.Quaternion();
    this.visible=[];
    this.enabled=[];
  }

  render(trail,camera){
    const {scene,renderer,walker,photo}=trail;
    if(renderer.xr.isPresenting)return;
    const p=walker.pos;
    let level,amount=0;
    for(const {group,cell} of trail.allSlots()){
      const u=cell.terrain.surface.material.lake;
      if(!u)continue;
      const gain=(1-smoothstep(Math.abs(group.position.z-p.z),8,14))*
        (1-smoothstep(Math.abs(group.position.x-p.x),4,9));
      if(gain>amount){
        amount=gain;
        level=group.position.y-.044;
      }
      if(gain>0)this.enabled.push(u);
    }
    if(!amount)return;
    const mirror=this.camera;
    camera.getWorldPosition(mirror.position);
    if(mirror.position.y<level+.08){
      this.enabled.length=0;
      return;
    }
    const target=this.target??=new THREE.WebGLRenderTarget(384,240,{
      depthBuffer:true,stencilBuffer:true,generateMipmaps:false
    });
    const forward=camera.getWorldDirection(this.direction).reflect(up);
    mirror.position.y=2*level-mirror.position.y;
    mirror.up.copy(up).applyQuaternion(camera.getWorldQuaternion(this.orientation)).reflect(up).negate();
    mirror.lookAt(forward.add(mirror.position));
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirror.updateMatrixWorld();
    const show=o=>{
      if(o.layers.isEnabled(layer))return;
      o.layers.enable(layer);this.visible.push(o);
    };
    const add=m=>{
      if(m.isMesh && m.material.depthWrite!==false)show(m);
    };
    const last=renderer.getRenderTarget(),alpha=renderer.getClearAlpha();
    const shadow=renderer.shadowMap,auto=shadow.autoUpdate,update=shadow.needsUpdate;
    try{
      show(trail.sun);show(trail.fill);
      photo.traveler.root.traverseVisible(add);
      for(const {hero} of trail.cells.values())if(hero && hero.o.position.distanceToSquared(p)<225){
        hero.o.traverseVisible(add);
      }
      for(const {cell,group} of trail.allSlots())if(cell.terrain.surface.material.lake &&
          Math.abs(group.position.z-p.z)<14 && Math.abs(group.position.x-p.x)<9){
        for(const plant of cell.terrain.sprigs)show(plant.mesh);
      }
      shadow.autoUpdate=false;shadow.needsUpdate=false;
      renderer.setClearAlpha(0);
      renderer.setRenderTarget(target);
      renderer.render(scene,mirror);
      for(const u of this.enabled){
        u.map.value=target.texture;
        u.projection.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
        u.gain.value=amount;
      }
    }finally{
      renderer.setRenderTarget(last);renderer.setClearAlpha(alpha);
      shadow.autoUpdate=auto;shadow.needsUpdate=update;
      for(const o of this.visible)o.layers.disable(layer);
      this.visible.length=0;
    }
  }

  // Only the live camera has a corresponding reflection this frame.
  // A separate comparison camera must not sample the previous image.
  end(){
    for(const u of this.enabled)u.gain.value=0;
    this.enabled.length=0;
  }

  dispose(){this.target?.dispose();}
}

export function lakeShader(shader,u){
  shader.uniforms.lakeProjection=u.projection;
  shader.uniforms.lakeView=u.map;
  shader.uniforms.lakeGain=u.gain;
  shader.vertexShader='uniform mat4 lakeProjection; varying vec4 reflectedPoint;\n'+
    shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      reflectedPoint=lakeProjection*modelMatrix*vec4(transformed.x,-.044,transformed.z,1.);
    `);
  shader.fragmentShader='uniform sampler2D lakeView; uniform float lakeGain; varying vec4 reflectedPoint;\n'+
    shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(lakeGain>0. && lake>0. && reflectedPoint.w>0.){
        vec2 uv=.5+.5*reflectedPoint.xy/reflectedPoint.w;
        vec2 rim=smoothstep(vec2(0.),vec2(.024),min(uv,1.-uv));
        // Thin ridges roughen the reflection in the direction of the grain.
        uv+=vec2(.0012*veins,.003*(grain-.5));
        vec2 blur=vec2(.0014,.006);
        vec4 echo=texture2D(lakeView,uv)*.42
          +.29*(texture2D(lakeView,uv-blur)+texture2D(lakeView,uv+blur));
        float bare=1.-smoothstep(.09,.74,frost);
        bare*=smoothstep(.025,.125,diffuseColor.g-diffuseColor.r);
        float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
        float weight=bare*lake*lakeGain*rim.x*rim.y*(.24+.29*grazing*grazing);
        outgoingLight+=weight*(echo.rgb-outgoingLight*echo.a);
      }
      #include <opaque_fragment>
    `);
}
