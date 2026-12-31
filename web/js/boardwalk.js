// A single piece of walkable geometry, in traveler-height units. Both ends
// share the same camera and ground, even if their source videos have different scales.
import * as THREE from 'three';
const V = THREE.Vector3, UP = new V(0, 1, 0);

export class Boardwalk {
  constructor() {
    const stage = this.scene = new THREE.Scene();
    const box = new THREE.BoxGeometry(), post = new THREE.CylinderGeometry(1,1,1,10);
    const cap = new THREE.CylinderGeometry(.04,1,1,4), lamp = new THREE.SphereGeometry(1,10,7);
    const stone = new THREE.DodecahedronGeometry(1,0), tuft = new THREE.IcosahedronGeometry(1,0);
    const groups = new Map(), dummy = new THREE.Object3D();
    let seed = 3127;
    const rng = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    function part(geo, color, x,y,z, w,h,d, rotation=0) {
      dummy.position.set(x,y,z);
      dummy.scale.set(w,h,d);
      if (typeof rotation === 'number') dummy.rotation.set(0,rotation,0);
      else dummy.quaternion.setFromUnitVectors(UP,rotation);
      dummy.updateMatrix();
      if (!groups.has(geo)) groups.set(geo, []);
      groups.get(geo).push([dummy.matrix.clone(),new THREE.Color(color)]);
    }
    function cord(a,b) {
      const p = a.clone().lerp(b,.5);
      part(post,0xa47745,p.x,p.y,p.z,.016,a.distanceTo(b)+.007,.016,b.clone().sub(a).normalize());
    }
    const wood = [0x99613d,0xad7751,0xc68e5d,0xb17950,0xb07b50,0xc18d60];
    for (let i=-15; i<=15; i++) {
      const z=i*.24;
      part(box,wood[Math.floor(rng()*wood.length)],0,-.038,z,2.93+rng()*.09,.075,.233,.003*(rng()-.5));
      for (const side of [-1,1]) {
        part(post,0x594634,1.18*side,.002,z,.019,.008,.019);
        for (let n=0;n<4;n++) {
          part(box,0x9f6a44,(.12+rng()*.92)*side,.0003,z+.18*(rng()-.5),rng()*.65+.09,.002,.002+rng()*.005);
        }
      }
    }
    for (const side of [-1,1]) {
      const x=1.355*side;
      part(box,0x63442f,x,-.1,0,.11,.14,7.48);
      for(let j=-2;j<=2;j++){
        const z=j*1.72, lit=j%2===0;
        part(post,0x68422e,x,.19,z,.067,.74,.067);
        part(post,0xe2bc7b,x,.505,z,.076,.058,.076);
        part(post,0xa16b3e,x,.56,z,.073,.044,.073);
        if(lit){
          part(post,0x394047,x,.602,z,.121,.053,.121);
          part(post,0xffdf88,x,.729,z,.096,.213,.096);
          for(const a of [-1,1]) for(const b of [-1,1])
            part(box,0x48362a,x+a*.075,.732,z+b*.075,.015,.223,.015);
          part(cap,0x344b48,x,.885,z,.196,.121,.196,Math.PI/4);
          part(lamp,0xe9bd60,x,.954,z,.028,.033,.028);
        }
        if(j===2) continue;
        const knot = t => new V(x,.468-.095*Math.sin(Math.PI*t),z+t*1.72);
        for(let i=0;i<10;i++) cord(knot(i/10),knot((i+1)/10));
      }
    }
    // Banks of layered leaves, seed heads and river stones on either side.
    // The positions belong to the bridge, so looking back gives the same view.
    const palette = [0x2b5b4b,0x42735b,0x4e7750,0x577d47,0x8c9d51,0x9fac63];
    const pick = a => a[Math.min(a.length-1,Math.floor(rng()*a.length))];
    const stem=(a,b,c,r)=>{ const d=b.clone().sub(a), m=a.clone().lerp(b,.5);
      part(post,c,m.x,m.y,m.z,r,d.length(),r,d.normalize()); };
    for (const side of [-1,1]) {
      for (let i=0;i<80;i++) {
        const z=6.1*(rng()-.5), x=side*(1.63+1.45*rng()), size=.23+.48*rng();
        const y=-.43+.24*rng()+.2*(1-Math.abs(z)/3.2);
        part(stone,pick([0x6d7162,0x73695e,0x817a65,0x545553]),x,y-.28,z,size*1.4,size,size*1.4,rng()*3);
        part(stone,pick(palette.slice(0,4)),x,y,z,size,.75*size,size,rng()*3);
      }
      for(let n=0;n<105;n++){
        const z=6.2*(rng()-.5), x=side*(1.54+1.05*rng()), base=new V(x,-.18+rng()*.32,z);
        const height=(.25+rng()*.43)*(.88-.38*Math.abs(z)/3.2);
        for(let k=0;k<9;k++){
          const tilt=new V((rng()-.48)*1.32,.32+rng()*.73,(rng()-.5)*1.8).normalize();
          const r=height*(.4+rng()*.34), mid=base.clone().addScaledVector(tilt,r);
          part(tuft,pick(palette),mid.x,mid.y,mid.z,r*.28,r,.048,tilt);
        }
        if(n%3===0){
          const tip=base.clone().add(new V(.06*side,height+.12,0));
          stem(base,tip,0x5e804c,.008);
          const tint=pick([0xffc246,0xffe78f,0xfff0da,0xff9951]);
          for(let i=0;i<5;i++){
            const a=2*i*Math.PI/5;
            part(tuft,tint,tip.x+.036*Math.cos(a),tip.y+.036*Math.sin(a),tip.z,.033,.035,.019,a);
          }
          part(lamp,0xdf8529,tip.x,tip.y,tip.z,.022,.022,.028);
        }
      }
      // Small windswept trees frame the two very different horizons.
      for (let j=0;j<3;j++) {
        const x=side*(2.3+rng()*.6), z=(j-1)*1.99+.22*rng(), ht=1.7+rng()*.64;
        const foot=new V(x,-.47,z), fork=new V(x+.14*side,ht*.54,z-.14);
        stem(foot,fork,0x554035,.125);
        for(let k=0;k<6;k++){
          const crown = new V(x+(rng()-.5)*1.46,ht+rng()*.8,z+(rng()-.5)*1.24);
          stem(fork,crown,0x634634,.041);
          for (let n=0;n<13;n++) {
            const u=rng(), r=.24+.38*rng();
            part(stone,pick(palette.slice(u>.67 ? 2 : 0,u>.67 ? 6 : 4)),crown.x+(rng()-.5)*.9,
              crown.y+u*.63,crown.z+(rng()-.5),r,r*.83,r,rng()*3);
          }
        }
      }
    }
    this.amount = {value:1};
    this.mat = new THREE.ShaderMaterial({
      uniforms:{amount:this.amount}, transparent:true,
      vertexShader:`
        varying vec3 tint; varying vec3 p;
        void main() {
          p = (instanceMatrix * vec4(position,1.)).xyz;
          vec3 n = normalize(mat3(instanceMatrix)*normal);
          float sun = max(0.,dot(n,normalize(vec3(-.46,1.,.32))));
          float leaves = smoothstep(1.46,1.62,abs(p.x));
          tint = instanceColor * (vec3(.47,.48,.55)+.68*sun);
          tint *= 1.-.18*leaves*(1.-smoothstep(0.,2.,p.y));
          if (instanceColor.r > .98) tint = instanceColor*1.6;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
      fragmentShader:`
        varying vec3 tint; varying vec3 p; uniform float amount;
        void main(){
          float grain=1.;
          if(p.y<.009 && abs(p.x)<1.49){
            float a=230.*p.z+1.7*sin(p.x*5.+p.z*30.);
            grain=.965+.044*sin(a)+.026*sin(a*2.7+sin(p.x*7.));
            grain*=1.-.23*smoothstep(.62,1.52,abs(p.x));
            vec2 shadow=vec2(abs(p.x)-1.33,mod(p.z+.86,1.72)-.86);
            grain*=1.-.39*exp(-dot(shadow,shadow)*26.);
            float pool=length(vec2(abs(p.x)-1.27, mod(p.z+1.72,3.44)-1.72));
            grain+=.2*exp(-pool*pool*2.2);
          }
          float d=abs(p.z); float fog=smoothstep(3.45,3.74,d);
          gl_FragColor=vec4(tint*grain,amount*(1.-fog));
          #include <colorspace_fragment>
        }`
    });
    for (const [g, instances] of groups) {
      const mesh=new THREE.InstancedMesh(g,this.mat,instances.length);
      instances.forEach(([mat,color],i)=>{ mesh.setMatrixAt(i,mat); mesh.setColorAt(i,color); });
      stage.add(mesh);
    }
  }

  draw(renderer,camera,x,y,z,h,opacity) {
    if(opacity<.001) return;
    this.amount.value=opacity;
    this.scene.position.set(x,y,z);
    this.scene.scale.setScalar(h);
    const auto=renderer.autoClear;
    renderer.autoClear=false;
    renderer.clearDepth();
    try { renderer.render(this.scene,camera); } finally { renderer.autoClear=auto; }
  }

  dispose() {
    for (const mesh of this.scene.children) { mesh.geometry.dispose(); mesh.dispose(); }
    this.mat.dispose();
  }
}
