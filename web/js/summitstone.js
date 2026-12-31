// The hill is generated terrain. Use successive registered samples to
// shape both flanks of a closed outcrop, without placing a second copy
// of the original object behind the camera.
import {BufferGeometry,Color,Float32BufferAttribute,MathUtils,SRGBColorSpace} from 'three';
const {clamp,lerp,smoothstep}=MathUtils;
const rgb=c=>new Color().setRGB(...c.map(v=>v/255),SRGBColorSpace);

export function summitStone(mark,profile,seed,at,probes){
  const {x,z,r,height:h}=mark,ice=!!profile.snow,ground=at(x,z);
  const samples=ice?profile.snow[1]:profile.stone.knots;
  const layer=profile.banks?.sectors[1],phase=(seed%743)*2*Math.PI/743;
  const flip=(seed&1)!==0;
  const foot=[],rim=[],positions=[],colors=[];
  const body=new Color(ice?0x617e96:0x97583f),crown=new Color(ice?0xf7fcff:0xe8aa7b);
  // The base of each section keeps its original spacing. The west wall and
  // the more eroded east wall meet on a common ridge. Keeping the
  // measured order preserves both narrow notches and changes of slope.
  const sections=samples.map((_,k)=>{
    const i=flip?samples.length-1-k:k,s=samples[i];
    const t=ice?k/(samples.length-1):flip?1-s.t:s.t;
    const a=phase+5.8*t,side=.075*Math.sin(a)+.035*Math.cos(3*a);
    const tip=Math.min(t,1-t),taper=(1-smoothstep(tip,0,.34));
    const fracture=.12*Math.exp(-(((t-.58-.12*Math.cos(phase))/.087)**2));
    const gap=layer?.gaps?.[i];
    const cut=ice?clamp(((gap??layer?.angle??.06)-.06)*12,-.65,.65):clamp(s.cut-1,-.67,1.25);
    const rise=ice?s.rise:s.rise-1;
    const v=z+(2*t-1)*r*.82,w=r*(.92+.053*Math.cos(2*a)+.068*cut-fracture)*(1-.64*taper);
    const centre=x+r*side,top=ground+h*(.9+.165*rise-(.43+.09*Math.cos(a))*taper+.052*Math.sin(a)-fracture);
    const lip=ice?.17+.093*cut:.12+.036*cut,lean=.16*Math.cos(phase)+.085*cut;
    const wall=s.colors?body.clone().lerp(rgb(s.colors.slice(0,3)),.66):body;
    const lid=s.colors?crown.clone().lerp(rgb(s.colors.slice(3)),.63):crown;
    const pts=[];
    function vertex(offset,level,gain,cap=0){
      const u=centre+w*offset*(1-.15*Math.max(0,level));
      const depth=v-.13*r*(2*t-1)*Math.max(0,level);
      const floor=at(u,depth),y=level<0?floor-.18:lerp(floor,Math.max(top,floor+.39*h),level);
      const c=wall.clone().lerp(lid,cap);
      const light=s.levels?.[clamp(Math.floor(6*(1-level)),0,5)];
      if(light!=null)c.lerp(crown,.23*light).multiplyScalar(.88+.2*light);
      pts.push({x:u,y,z:depth,c:c.multiplyScalar(gain)});
    }
    const seam=.39+.045*rise;
    vertex(-.96,-1,.58);
    vertex(-1,.12,.83);
    vertex(-.84,seam,.89);
    vertex(-.90,seam+.062,1.04);
    vertex(-.77,.73-.11*cut,.93);
    vertex(-.71,.94-lip,.94);
    vertex(-.83,.99-lip,1.01,ice?.83:.24);
    vertex(-.58,1-.45*lip,1,ice?1:.59);
    vertex(lean,1,1,1);
    vertex(.46+.27*lean,.94,.96,1);
    vertex(.70,.98-lip,1,.91);
    vertex(.67,.91-lip,.84,.11);
    vertex(.84,.53+.06*rise,.97);
    vertex(.72,seam-.02,.81);
    vertex(.95,seam-.08,.92);
    vertex(.98,.11,.77);
    vertex(.93,-1,.72);
    const plan=p=>({x:p.x,z:p.z});
    foot.push(plan(pts[1]));foot.unshift(plan(pts[15]));
    rim.push(plan(pts[6]));rim.unshift(plan(pts[10]));
    probes.push({x:centre,z:pts[8].z,top:Math.max(...pts.map(p=>p.y)),r:w});
    return pts;
  });
  const record=(a,b,c)=>{
    for(const v of [a,b,c]){
      positions.push(v.x,v.y,v.z);
      colors.push(v.c.r,v.c.g,v.c.b);
    }
  };
  for(let i=0;i<sections.length;i++){
    const a=sections[i],b=sections[i+1];
    const end={x:(a[0].x+a.at(-1).x)*.5,y:lerp(a[0].y,a[8].y,.47),
      z:a[0].z+(i?.13:-.13)*r,c:a[3].c};
    for(let j=0;j<a.length;j++){
      const n=(j+1)%a.length;
      if(b){record(a[j],b[j],a[n]);record(a[n],b[j],b[n]);}
      if(!i)record(end,a[j],a[n]);
      if(!b)record(end,a[n],a[j]);
    }
  }
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(positions,3));
  g.setAttribute('color',new Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new Float32BufferAttribute(new Float32Array(positions.length/3*2),2));
  g.computeVertexNormals();g.computeBoundingBox();
  if(!ice)g.userData.sandstone=true;
  let radius=0;
  for(let j=0;j<positions.length;j+=3)radius=Math.max(radius,Math.hypot(positions[j]-x,positions[j+2]-z));
  Object.assign(mark,{summit:true,ice,foot,rim,observed:false,cameraRadius:radius+.04});
  return g;
}
