// Local occlusion on the walking triangles themselves. Both sides of a
// streamed seam use the same world coordinates. There is no extra ground
// plane, shadow texture, depth offset or draw call per foot.
import {MathUtils} from 'three';

const {smoothstep,clamp}=MathUtils;
const capacity=10; // two boots and two nearby four-legged actors

export class SoleLight {
  constructor(){
    this.count={value:0};
    this.centres={value:new Float32Array(capacity*4)};
    this.shapes={value:new Float32Array(capacity*4)};
  }
  install(material){
    const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
    const {count,centres,shapes}=this;
    material.customProgramCacheKey=()=>key+'-sole-light';
    material.onBeforeCompile=function(shader,renderer){
      compile.call(this,shader,renderer);
      Object.assign(shader.uniforms,{soleCount:count,soleCentres:centres,soleShapes:shapes});
      shader.vertexShader='varying vec3 solePoint;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        solePoint=(modelMatrix*vec4(transformed,1.)).xyz;`);
      shader.fragmentShader=`
        varying vec3 solePoint;
        uniform int soleCount;
        uniform vec4 soleCentres[${capacity}],soleShapes[${capacity}];
        float soleShade(){
          float cover=0.;
          for(int i=0;i<soleCount;i++){
            vec4 foot=soleCentres[i];
            vec2 delta=solePoint.xz-foot.xy;
            if(abs(solePoint.y-soleShapes[i].w)>.28)continue;
            if(dot(delta,delta)>=foot.z)continue;
            vec3 q=soleShapes[i].xyz;
            float r=dot(delta*delta,q.xy)+delta.x*delta.y*q.z;
            float k=max(0.,1.-r);
            cover=max(cover,foot.w*k*k*k);
          }
          return cover;
        }
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        outgoingLight*=1.-soleShade();
        #include <opaque_fragment>`);
    };
  }
  ellipse(x,z,xx,zz,xz,strength,ground){
    if(this.count.value>=capacity || strength<.002)return;
    const i=this.count.value++*4,c=this.centres.value,q=this.shapes.value;
    // Invert the regularised two-dimensional covariance once per foot.
    const inv=1/(xx*zz-xz*xz);
    c[i]=x;c[i+1]=z;c[i+2]=xx+zz;c[i+3]=strength;
    q[i]=zz*inv;q[i+1]=xx*inv;q[i+2]=-2*xz*inv;q[i+3]=ground;
  }
  begin(traveler){
    this.count.value=0;
    if(!traveler.root.visible)return;
    const s=traveler.root.scale.x,a=traveler.root.rotation.y;
    const c=Math.cos(a),b=Math.sin(a);
    for(const leg of traveler.legs){
      const h=leg.lift*s;
      const width=(.123*s+h*.46)**2,length=(.179*s+h*.46)**2;
      this.ellipse(leg.planted.x,leg.planted.z,width*c*c+length*b*b,
        width*b*b+length*c*c,(length-width)*b*c,.65*(1-smoothstep(h,.001,.082)),leg.ground);
    }
  }
  animal(foot,height,offset,fade){
    // Heights here are signed clearances from the actual triangles, not
    // distances from a horizontal plane through the centre of the body.
    const h=Math.max(0,foot.clearance+offset);
    const strength=.63*fade*(1-smoothstep(h/height,.002,.077));
    if(strength<.002)return;
    const a=foot.surface;
    let x=0,z=0,xx=0,zz=0,xz=0,n=0;
    // Local moments avoid loss of precision on distant tiles.
    for(let i=0;i<a.length;i+=3){
      const w=1-smoothstep((a[i+2]-foot.clearance)/height,.004,.037);
      const u=a[i]-a[0],v=a[i+1]-a[1];
      n+=w;x+=w*u;z+=w*v;xx+=w*u*u;zz+=w*v*v;xz+=w*u*v;
    }
    if(!n)return;
    x/=n;z/=n;
    xx=Math.max(0,xx/n-x*x);zz=Math.max(0,zz/n-z*z);xz=xz/n-x*z;
    const blur=(clamp(.096*height,.055,.195)+h*.6)**2;
    const gain=Math.min(10,(.34*height)**2/Math.max(1e-8,xx+zz));
    this.ellipse(x+a[0],z+a[1],xx*gain+blur,zz*gain+blur,xz*gain,strength,foot.floor);
  }
}
