// Use measured spacing and colour, never place an observation on an
// unobserved tile. Off-screen layout is a function of the grid address.
import * as THREE from 'three';
import {growTree} from './grove.js';
import {treeLine,woodBank,bankTrail,bankHeight} from './woodbank.js';

const {clamp,smoothstep,lerp}=THREE.MathUtils;
const C=THREE.Color,V=THREE.Vector3;
const rgb=values=>new C().setRGB(...values.map(v=>v/255),THREE.SRGBColorSpace);
const names={
  grove:['나무 터널','숲속 갈림길','햇살 공터'],
  timber:['등꽃 회랑','나무 그늘길','노을 덧문길']
};

const readings=new WeakMap();
const color=v=>Array.isArray(v) && v.length===3 && v.every(n=>Number.isFinite(n) && n>=0 && n<=255);
const matches=(checks,ids,key)=>Array.isArray(checks) && checks.length===ids.length &&
  ids.every(i=>checks.some(p=>p?.[key]===i));
function profile(d){
  if(readings.has(d))return readings.get(d);
  const h=d.habitat;
  let result=null;
  if(Array.isArray(h?.frames) && h.frames.length===3 && new Set(h.frames).size===3 &&
     h.frames.every((v,i)=>Number.isInteger(v) && d.frames?.[i]===v) &&
     Number.isInteger(h.count) && Number.isInteger(h.gaps) && h.gaps<h.count){
    if(h.style==='grove' && h.gaps>=2 && h.spacing>0 && Number.isFinite(h.spacing) &&
       Number.isFinite(h.crown) && Array.isArray(d.grove) && Array.isArray(h.bearings)){
      const trees=d.grove?.filter(t=>h.bearings?.includes(t.u) && t.crown?.length>=3 &&
        t.profile?.length>=2 && matches(t.checks,h.frames.slice(1),'index') && t.px>0 &&
        Number.isFinite(t.height) && Number.isFinite(t.radius) && color(t.bark) && color(t.tint));
      if(trees?.length>=3)result={...h,trees};
    }
    if(h.style==='timber' && h.count>=5 && h.gaps>=3 && h.pitch>0 && h.pitch<1 &&
       h.opening>0 && h.opening<=1 && h.rails?.length===2 &&
       h.rails[0]>0 && h.rails[0]<h.rails[1] && h.rails[1]<1 &&
       color(d.panels?.swatch) && color(d.window?.trim) &&
       matches(d.panels.checks,h.frames,'frame') && matches(d.window.checks,h.frames,'frame'))
      result={...h,trim:d.window.trim,wood:d.panels.swatch};
  }
  if(result && d.grain)result.grain=d.grain;
  if(result)result.row=treeLine(result);
  readings.set(d,result);
  return result;
}

export function district(source,seed,row,col,north){
  const h=profile(source);
  if(!h)return null;
  // Alternate side and junction topology separately. Neighbours share
  // their boundary, but need not share a straight corridor inside it.
  // Each cardinal step changes the variant by one or two modulo
  // three. No repeated destination on the sign at a boundary.
  const a=row-1,b=col;
  const layout=h.style==='timber'?h.count:0;
  const variant=(north>>>8)+layout+a+Math.floor(a*.414+.88)+b+Math.floor(b*.618+.25);
  const v=((variant%3)+3)%3;
  const side=(h.side<0?-1:1)*((seed>>>18)&1?-1:1);
  const x=side*(4.16+.46*((seed%313)/312));
  const z=-3.57-.82*((seed>>>7)%197)/196;
  const phase=(seed%709)*Math.PI*2/709;
  return {h,v,x,z,side,title:names[h.style][v],phase,bank:woodBank(h.row,side,phase)};
}

// A winding entrance from the lateral trail. The back path can return
// towards the centre, turn uphill, or split to meet both. Exact same
// points are used for the walking surface and the map.
export function districtPaths(plan,paths){
  const {v,x,z,side,phase,h}=plan;
  const rear=z-3.82,front=paths.cross(x);
  const sway=h.style==='grove'?.33:.08;
  const axis=q=>x+sway*Math.sin((q-z)*1.21)*Math.cos(phase);
  const lines=[];
  const entry=[];
  for(let i=0;i<=36;i++){
    const q=lerp(front,rear,i/36);
    entry.push({x:axis(q)+(x-axis(front))*smoothstep(q,front-1,front),z:q});
  }
  lines.push(entry);
  for(const dir of [-1,1]){
    if(v===0 && dir>0 || v===2 && dir<0)continue;
    const from=entry.at(-1).x,to=dir<0?paths.trunk(rear):paths.side(side,rear);
    const points=[];
    for(let i=0;i<=16;i++){
      const u=i/16;
      points.push({x:lerp(from,to,u),z:rear+.28*Math.sin(Math.PI*u)*Math.sin(phase+2.3*u)});
    }
    lines.push(points);
  }
  // A break between two supports leads directly to the side trail.
  // Keep this spur perpendicular to the sill until it clears the posts.
  let gate;
  if(v===1 && h.style==='timber'){
    const q=z+.98,to=paths.side(side,q);
    gate=[];
    for(let i=0;i<=20;i++){
      const t=i/20;
      gate.push({x:lerp(axis(q),to,t),z:q+.19*Math.sin(phase)*Math.sin(Math.PI*smoothstep(t,.54,1))});
    }
    lines.splice(1,0,gate);
  }
  const climb=plan.bank && bankTrail(plan.bank,entry,paths,side);
  const segments=[];
  for(const line of climb?[...lines,climb]:lines)for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],dx=b.x-a.x,dz=b.z-a.z;
    segments.push({a,dx,dz,inv:1/(dx*dx+dz*dz),lo:Math.min(a.z,b.z)-1.35,hi:Math.max(a.z,b.z)+1.35});
  }
  function distance(u,q){
    if(side*u< -2 || side*u>11 || q>4.15 || q<(climb?-12:rear-1.7))return Infinity;
    let best=Infinity;
    for(const {a,dx,dz,inv,lo,hi} of segments){
      if(q<lo || q>hi)continue;
      const rx=u-a.x,rz=q-a.z;
      const f=clamp((rx*dx+rz*dz)*inv,0,1);
      best=Math.min(best,(rx-dx*f)**2+(rz-dz*f)**2);
    }
    return Math.sqrt(best);
  }
  // The opening needs a level threshold. Ease the fill back into the
  // hillside well before the next patch, without changing an edge vertex.
  function foundation(u,q,y){
    if(plan.bank)return bankHeight(plan.bank,u*side,q,y);
    if(h.style!=='timber')return y;
    const d=Math.hypot(Math.max(0,Math.abs(x-u)-1.89),Math.max(0,Math.abs(z-q)-2.31));
    return lerp(.36+.08*Math.sin(phase),y,smoothstep(d,.06,1.84));
  }
  return {lines,gate,climb,distance,foundation,axis,front,rear,plan};
}

// Grow silhouettes of different ages using the distribution of crowns,
// root intervals and bark widths checked in the three source frames.
export function* growWalk(plan,paths,at,marks,kit){
  const {v,x,z,side,phase,h}=plan;
  const pitch=clamp(h.spacing*1.35,1.33,2.18),lane=paths.district;
  const span=v===2?2.05:1.48;
  const trees=[];
  const light=clamp(h.crown/100,.64,1.17);
  let index=0;
  for(const edge of [-1,1]){
    for(let i=-2;i<=2;i++){
      if(v===2 && i===0 || v===1 && i===-2 && edge===side)continue;
      const a=phase+(++index)*2.39996;
      const q=z+i*pitch+.13*Math.cos(a);
      const u=lane.axis(q)+edge*(span+.15*Math.sin(a));
      if(q<lane.rear+1.02 || q>1.05 || Math.abs(u)<1.52 || Math.abs(u)>7 ||
         lane.distance(u,q)<1.08 || paths.margin(u,q)<.6)continue;
      const sample=h.trees[(index+Math.floor(phase))%h.trees.length];
      const age=1.26+.21*Math.cos(a*2.3)+.09*v;
      const tree={...sample,generated:true,x:u,z:q,phase:a,px:sample.px*age,
        height:clamp(sample.height*age,2.74,4.6),radius:clamp(sample.radius*age,.1,.235)};
      const m=growTree(tree,at,kit);
      // These are generated trees, so leave no observed frame or image
      // coordinates on their landmarks or in the ground overlay.
      const mark={kind:'tree',generated:true,observed:false,x:u,z:q,r:m.r,
        y:m.y,span:m.span,height:m.height,spine:m.spine,faces:m.faces};
      marks.push(mark);trees.push(mark);
      const shade=rgb(sample.tint).lerp(new C(0x78b24d),.38).multiplyScalar(.84+light*.18);
      for(let j=0;j<9;j++){
        const b=a+j*2.4,dx=.38*Math.sin(b),dz=.34*Math.cos(b);
        const size=.15+.066*Math.cos(3*b);
        kit.part(kit.bough,shade.clone().multiplyScalar(.85+.26*Math.sin(b)),u+dx,
          at(u+dx,q+dz)+.08,q+dz,size,size*.83,size*1.24,b);
      }
      yield 'canopy';
    }
  }
  if(plan.bank){
    for(const {sample,x:u,z:q} of plan.bank.row){
      const source=h.row.trees[sample];
      const tree={...source,generated:true,x:u,z:q,phase:phase+sample*2.39996,
        height:clamp(source.height*1.23,2.31,3.6),radius:clamp(source.radius*1.21,.083,.163)};
      const m=growTree(tree,at,kit);
      marks.push({kind:'tree',generated:true,observed:false,bank:true,x:u,z:q,r:m.r,
        y:m.y,span:m.span,height:m.height,spine:m.spine,faces:m.faces});
      yield 'canopy';
    }
  }
  marks.push({kind:'avenue',observed:false,x,z,trees:trees.length,pitch});
}

// Assemble a real see-through timber walk. The sills, lattice and braces
// have thickness and join the same BVH as the two rows of support posts.
export function* timberWalk(plan,at,marks,{part,plank,rod,pebble,bough,probes}){
  const {h,v,x,z,phase}=plan;
  const y=at(x,z),half=1.36+.085*v,depth=1.96;
  const wood=rgb(h.wood).lerp(new C(0x884323),.47),trim=rgb(h.trim).lerp(new C(0xdc954b),.43);
  const dark=wood.clone().multiplyScalar(.44),lit=trim.clone().lerp(new C(0xffda8a),.25);
  const postTop=2.67+.29*h.opening+.11*v;
  const posts=[],rails=[];
  const box=(u,b,q,w,t,d,c,solid=true)=>part(plank,c,x+u,y+b,z+q,w,t,d,0,solid);
  const joint=(a,b,r,c)=>rod(new V(x+a[0],y+a[1],z+a[2]),new V(x+b[0],y+b[1],z+b[2]),r,c,true,plank);
  for(const s of [-1,1]){
    const u=s*half;
    for(const q of [-depth,0,depth]){
      const start=probes.length;
      box(u,.09,q,.35,.36,.35,0x695e54);
      box(u,postTop*.5,q,.209,postTop,.209,wood);
      for(const [b,w,t,c] of [[.31,.26,.13,dark],[.41,.247,.05,lit],[postTop-.28,.24,.085,trim],
        [postTop-.145,.315,.12,dark],[postTop-.046,.43,.1,trim]])box(u,b,q,w,t,w,c);
      for(let i=start;i<probes.length;i++)probes[i].barrier=true;
      posts.push({x:x+u,z:z+q,r:.115});
      joint([u,postTop-.69,q],[u-s*.5,postTop-.1,q],.095,trim);
    }
    // Leave one side bay open in the forked version. Feet can pass the
    // opening, and camera rays can pass real gaps in the other panels.
    for(const bay of [-1,1]){
      if(v===1 && s===plan.side && bay===1)continue;
      const q=bay*depth*.5;
      const height=1.29+.21*v;
      const bottom=.12+h.rails[0]*height,top=.18+h.rails[1]*height;
      const count=clamp(Math.round((depth-.24)/(height*h.pitch*1.28)),5,13);
      for(const b of [bottom,top])box(u,b,q,.104,.092,depth-.12,trim);
      for(let k=0;k<count;k++){
        const pos=q+(k-(count-1)*.5)*(depth-.2)/count;
        const a=phase+k*.46;
        const tall=top+.16+.094*Math.cos(a*1.68);
        box(u,tall/2+.075,pos,.065,tall-.15,(depth-.24)/count*.63,wood.clone().multiplyScalar(.9+.19*Math.sin(a)));
      }
      rails.push({x:x+u,from:z+q-depth*.5,to:z+q+depth*.5,count});
    }
    box(u,postTop+.06,0,.19,.19,2*depth+.81,wood);
    box(u,postTop+.17,0,.24,.046,2*depth+.88,lit);
    yield 'timber';
  }
  const start=probes.length;
  for(const end of [-depth,0,depth]){
    box(0,postTop-.044,end,half*2+.77,.193,.18,trim);
    box(0,postTop-.15,end,half*2+.64,.04,.19,dark);
  }
  const bays=6+2*v;
  for(let j=0;j<=bays;j++){
    const q=lerp(-depth-.11,depth+.11,j/bays);
    box(0,postTop+.24,q,half*2+.64+.14*Math.cos(j),.115,.107,wood);
  }
  for(let i=start;i<probes.length;i++)probes[i].overhead=true;
  // Thick foliage supplies a soft edge. Flowers and leaves are clustered
  // decoration, without any invisible collider between the rafters.
  const leaves=new C(0x41613b),sun=new C(0xc7c24c),bud=new C(v===0?0xb58ad3:v===1?0xf9d692:0xd86051);
  for(const edge of [-1,1])for(let j=0;j<32;j++){
    const a=phase+edge*1.3+j*2.4,q=-depth-.21+4.31*j/31;
    const u=edge*(half+.27*Math.sin(a));
    const b=postTop+.25+.14*Math.cos(3*a);
    const anchor=[x+u,y+b,z+q,.49];
    part(bough,leaves.clone().lerp(sun,.28+.24*Math.cos(a)),x+u,y+b,z+q,.34,.206,.32,a,false,anchor);
    if(j%3===0 || Math.sin(a)<-.53)continue;
    const n=4+Math.floor(4*(.5+.5*Math.sin(8*a)));
    for(let i=0;i<n;i++){
      const r=.082-.042*i/n;
      part(pebble,bud.clone().lerp(new C(0xfff1c6),.46*i/n),x+u+.054*Math.cos(a+2.4*i),
        y+b-.125-i*.063,z+q+.068*Math.sin(a+2.4*i),r,r*1.12,r,a+i);
    }
  }
  // Flowers cascade over the two open ends as well as the eaves.
  // Keep the middle clear for a view through both ends of the gallery.
  for(const end of [-1,1])for(const edge of [-1,1]){
    for(let i=0;i<7;i++){
      const a=phase+edge*end*1.6+i*2.4;
      const u=edge*(half+.24-.156*i),q=end*(depth+.163+.026*Math.cos(a));
      const b=postTop+.27-.068*Math.cos(i*1.5);
      part(bough,leaves.clone().lerp(sun,.32+.27*Math.cos(a)),x+u,y+b,z+q,.21,.134,.19,a);
      const n=2+Math.floor((7-i)*(.48+.6*Math.abs(Math.sin(a))));
      for(let j=0;j<n;j++){
        const r=.086-.048*j/n,angle=a+2.4*j;
        const color=bud.clone().lerp(new C(0xffe5d8),.16+.4*j/n);
        part(pebble,color,x+u+.047*Math.cos(angle),y+b-.11-j*.069,z+q+.034*Math.sin(angle),r,r*1.25,r,angle);
      }
    }
  }
  const arbor={kind:'arbor',x,y,z,half,depth,posts,rails,observed:false,soffit:postTop-.17,top:postTop+.3};
  marks.push(arbor);
  return arbor;
}
