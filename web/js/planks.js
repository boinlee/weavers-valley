// Parallel seams recovered from three fixed-camera frames. The visible
// width is extended outwards to the nearest quarter-metre terrain edge.
import * as THREE from 'three';

export function boardFrame(data,deck){
  const p=data.deck?.plane;
  if(!p || !deck || data.courtyard || !p.camera || !p.object || !p.bowl ||
     !data.objects?.[0]?.tracking?.profile || !Array.isArray(p.seams) || p.seams.length<6 ||
     !(p.pitch>.18 && p.pitch<.61 && Math.abs(p.offset)<p.pitch &&
       Math.abs(p.lean)<.12 && p.depth>3 && p.depth<8 && p.span>4 && p.span<8.5))return;
  const originZ=deck.start+p.depth;
  const half=Math.ceil(Math.max(deck.half,p.span*.5)*4)/4;
  const fits=(o,r,l=r)=>Math.abs(o.x)+r<half && o.depth+l<p.depth && originZ-o.depth+l<deck.end;
  const [w,,d]=data.objects[0].mesh.size;
  if(!fits(p.bowl,p.bowl.radius) || !fits(p.object,.5*w,.5*d))return;
  const bowl={...p.bowl,z:originZ-p.bowl.depth};
  const object={...p.object,z:originZ-p.object.depth};
  const subject=p.subject && {scale:p.subject.scale,z:originZ,pitch:p.camera.pitch};
  const cycle=p.cycle && {...p.cycle,rise:deck.y-.028-p.cycle.drop};
  const camera={...p.camera,eye:deck.y+p.eye,originZ};
  const {offset,lean,pitch}=p;
  const {start,end}=deck;
  const drift=(start-end)*lean;
  const first=Math.ceil((-half+.12-offset-Math.min(0,drift))/pitch);
  const last=Math.floor((half-.12-offset-Math.max(0,drift))/pitch);
  Object.assign(deck,{half,first,last,pitch,count:last-first+2,offset,lean,
    distance:(x,z)=>Math.max(Math.abs(x)-half,start-z,z-end)});
  deck.tones=p.colors||[];
  return {originZ,half,camera,bowl,object,subject,cycle,unit:1,plane:p};
}

export function plankMesh(deck,vertices,colors,index){
  const {half,start,end,y,color,first,last,offset,pitch,lean}=deck;
  const n=Math.ceil((end-start)*6);
  const grooves=[];
  const seam=(i,z)=>offset+i*pitch+(start-z)*lean;
  const grain=[0,.018,.052,.081,.21,.35,.39,.61,.67,.83,.948,.982,1];
  const profile=[-.0028,-.0012,0,0,0,0,0,0,0,0,0,-.0012,-.0028];
  const tint=[.18,.48,1.05,1.02,.95,.99,1.05,.96,1,.92,1.04,.50,.18];
  for(let i=first-1;i<=last;i++){
    const board=color.clone().lerp(new THREE.Color(0xca7653),.18).multiplyScalar(.88+.13*Math.sin(15*i+.9));
    const tone=deck.tones.find(row=>row[0]===i);
    if(tone)board.lerp(new THREE.Color().setRGB(tone[1]/255,tone[2]/255,tone[3]/255,THREE.SRGBColorSpace),.65);
    const base=vertices.length/3;
    if(i>=first)grooves.push({id:i,base,count:n+1,stride:grain.length});
    for(let j=0;j<=n;j++){
      const z=start+(end-start)*j/n;
      const L=i<first?-half:seam(i,z),R=i===last?half:seam(i+1,z);
      for(let k=0;k<grain.length;k++){
        const edge=(i<first && k<2)||(i===last && k>grain.length-3);
        const wave=k>3 && k<9 ? .012*Math.cos(4*z+.4*i+k) : 0;
        const f=(grain[k]+wave-.052)/.896;
        const x=k<3?L+pitch*grain[k]:k>=10?R-pitch*(1-grain[k]):
          L+pitch*.052+(R-L-pitch*.104)*f;
        const dy=j===0 || j===n || edge?0:profile[k];
        vertices.push(x,y+dy,z);
        const light=(edge?1:tint[k])*(1+.042*Math.sin(2*z+3*i+k)+.023*Math.cos(8*z+i+.3*k));
        colors.push(board.r*light,board.g*light,board.b*light);
        if(j<n && k+1<grain.length){
          const a=base+j*grain.length+k,b=a+grain.length;
          index.push(a,b,a+1,a+1,b,b+1);
        }
      }
    }
  }
  deck.grooves=grooves;
  // Use the same triangle diagonal, including the two end rows where
  // each groove tapers back to the height of the continuous grass.
  deck.height=(x,z)=>{
    const k=THREE.MathUtils.clamp(Math.floor((z-start)*n/(end-start)),0,n-1);
    const v=(z-start)*n/(end-start)-k;
    const near=Math.round((x-offset-(start-z)*lean)/pitch);
    if(near<first || near>last)return y;
    const dx=(x-seam(near,z))/pitch;
    if(Math.abs(dx)>.052)return y;
    const f=dx<0 ? 1+dx : dx;
    const l=dx<0 ? (f<.982?10:11) : (f<.018?0:1);
    const u=(f-grain[l])/(grain[l+1]-grain[l]);
    const a=k===0?0:profile[l],b=k===0?0:profile[l+1];
    const c=k===n-1?0:profile[l],d=k===n-1?0:profile[l+1];
    return y+(u+v<=1?a*(1-u-v)+b*u+c*v:b*(1-v)+c*(1-u)+d*(u+v-1));
  };
}

// Fine fibres follow the same local axes as the bevels. Fade them below
// pixel size so walking along a grazing view does not produce moiré.
export function timberFinish(material,deck){
  const {half,start,end,lean,offset,pitch}=deck;
  material.onBeforeCompile=shader=>{
    shader.uniforms.plankBounds={value:new THREE.Vector4(half,start,end,lean)};
    shader.uniforms.plankOrigin={value:new THREE.Vector2(offset,pitch)};
    shader.vertexShader='varying vec2 plankXZ;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nplankXZ = position.xz;');
    shader.fragmentShader='varying vec2 plankXZ; uniform vec4 plankBounds; uniform vec2 plankOrigin;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float along = plankXZ.y-plankBounds.y;
        float across = (plankXZ.x-plankOrigin.x+along*plankBounds.w)/plankOrigin.y;
        float density = fwidth(across);
        if(abs(plankXZ.x)<plankBounds.x && along>0. && plankXZ.y<plankBounds.z){
          float board = floor(across);
          float u = fract(across);
          float hue = fract(sin(board*7.13+.9)*3265.15);
          vec2 knot = vec2(u-.19-.6*hue,(along-1.-2.8*fract(hue*19.))*.93);
          float radius = length(knot);
          float curl = .1*exp(-19.*radius*radius);
          float line = u + .011*sin(along*4.1+hue*8.+u*13.) + curl;
          float fibre = sin(99.*line+sin(26.*line+along*1.7)+hue*16.);
          float thread = sin(251.*line+.9*sin(u*45.+along*2.)+along);
          float grain = .063*fibre*(1.-smoothstep(.009,.03,density)) +
                        .038*thread*(1.-smoothstep(.002,.012,density));
          float knotTone = exp(-68.*radius*radius)*(.14+.11*sin(102.*radius));
          diffuseColor.rgb *= 1.+grain-knotTone;
        }
      `);
  };
}
