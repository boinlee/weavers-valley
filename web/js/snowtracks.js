// Recent boot contacts in unpacked snow. A mark reuses the grid's
// triangle diagonals, so it follows the ground even across a tile edge.
import * as THREE from 'three';
import {gridStep} from './terrain.js';

const count=64,side=4,points=side*side,lifetime=24;
export class SnowTracks {
  constructor(scene){
    this.scene=scene;
    this.time=0;this.total=0;
    this.raised=[false,false];
  }
  start(){
    const g=new THREE.BufferGeometry(),indices=[];
    for(let i=0;i<count;i++)for(let z=0;z<side-1;z++)for(let x=0;x<side-1;x++){
      const k=i*points+z*side+x;
      indices.push(k,k+side,k+1,k+1,k+side,k+side+1);
    }
    g.setIndex(indices);g.setDrawRange(0,0);
    for(const name of ['position','print']){
      const a=new THREE.BufferAttribute(new Float32Array(3*points*count),3);
      g.setAttribute(name,a.setUsage(THREE.DynamicDrawUsage));
    }
    const mat=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
      uniforms:{now:{value:0}},
      vertexShader:`
        attribute vec3 print;
        varying vec3 sole;
        void main(){
          sole=print;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        uniform float now;
        varying vec3 sole;
        void main(){
          // Toe, waist and heel, with a soft raised rim on the down-sun side.
          vec2 p=sole.xy;
          float toe=length((p+vec2(0.,.29))*vec2(1.04,1.53));
          float heel=length((p-vec2(0.,.55))*vec2(1.29,2.62));
          float d=min(toe,heel);
          float edge=clamp(fwidth(d)*.7,.045,.34);
          float fade=1.-smoothstep(15.,${lifetime}.,now-sole.z);
          float a=(1.-smoothstep(1.-edge,1.14+edge,d))*fade;
          if(a<.002)discard;
          float rim=smoothstep(.78,1.1,d)*(.53+.32*p.y);
          float tread=.06*sin(23.*p.y)*(1.-smoothstep(.04,.17,edge));
          gl_FragColor=vec4(mix(vec3(.075,.165,.207),vec3(.91,.98,1.),rim),a*(.38+tread));
          #include <colorspace_fragment>
        }`
    });
    this.mesh=new THREE.Mesh(g,mat);
    this.mesh.name='Snow tracks';this.mesh.frustumCulled=false;
    this.scene.add(this.mesh);
  }
  stamp(trail,leg,yaw,scale){
    const {x,z}=leg.planted;
    const snow=slot=>slot?.cell.info.landscape.generated && slot.cell.terrain.biome==='snow';
    // Keep the original lake and observed ground clear. Only synthetic
    // snowbanks support impressions. No projection onto a neighbouring lawn.
    if(!snow(trail.slotAt(x,z)))return;
    for(const dx of [-.17,.17])for(const dz of [-.17,.17]){
      if(!snow(trail.slotAt(x+dx,z+dz)))return;
    }
    const {zero}=trail;
    const u=zero.x+(Math.floor((x-zero.x)/gridStep)-1)*gridStep;
    const v=zero.z+(Math.floor((z-zero.z)/gridStep)-1)*gridStep;
    if(!this.mesh)this.start();
    const g=this.mesh.geometry,attr=g.attributes,offset=(this.total%count)*points;
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const w=leg.foot.scale.x*scale,b=leg.foot.scale.z*scale;
    for(let j=0;j<points;j++){
      const px=u+(j%side)*gridStep,pz=v+Math.floor(j/side)*gridStep;
      attr.position.setXYZ(offset+j,px,trail.heightAt(px,pz),pz);
      attr.print.setXYZ(offset+j,((px-x)*c-(pz-z)*s)/w,((px-x)*s+(pz-z)*c)/b,this.time);
    }
    for(const a of [attr.position,attr.print]){
      a.addUpdateRange(offset*3,points*3);a.needsUpdate=true;
    }
    this.total++;this.last=this.time;
    g.setDrawRange(0,Math.min(this.total,count)*(side-1)*(side-1)*6);
  }
  update(trail,traveler,dt){
    this.time+=dt;
    const root=traveler.root;
    for(const [i,leg] of traveler.legs.entries()){
      if(root.visible && this.raised[i] && !leg.lifting && leg.lift===0)
        this.stamp(trail,leg,root.rotation.y,root.scale.x);
      this.raised[i]=root.visible && leg.lifting;
    }
    if(this.mesh){
      this.mesh.visible=this.time-this.last<lifetime;
      this.mesh.material.uniforms.now.value=this.time;
    }
  }
  dispose(){
    if(!this.mesh)return;
    this.mesh.removeFromParent();this.mesh.geometry.dispose();this.mesh.material.dispose();
  }
}
