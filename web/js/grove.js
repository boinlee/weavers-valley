// The stem and its collision surface come from the same closed sweep.
// The reference view gives horizontal bends, widths and the top silhouette.
// Depth around each ring, high branches and the far side are completed here.
import * as THREE from 'three';
const V=THREE.Vector3,C=THREE.Color;
const {clamp,lerp,smoothstep:smooth}=THREE.MathUtils;
const rgb=a=>new C().setRGB(a[0]/255,a[1]/255,a[2]/255,THREE.SRGBColorSpace);

// The uphill side of a new grove faces the lookout. Use the finished
// terrain, including its grade limits, to leave an opening above the
// trees. No camera state, alpha changes or measured trees are involved.
export function hillsideHeight(heights,at,x,z,height,width){
  if(Math.abs(x)<8.6 || z<.5)return height;
  const shelf=heights.flank(x).shelf;
  if(!shelf)return height;
  const u=(shelf.from+shelf.to)/2,foot=shelf.path(u);
  const run=u-Math.abs(x);
  if(run<2 || run>14)return height;
  const edge=Math.abs(z-foot)-width;
  const weight=1-smooth(edge,.24*run+.28,.38*run+.6);
  if(!weight)return height;
  // A little variation in the tops keeps neighbouring crowns distinct.
  const eye=at(Math.sign(x)*u,foot)+1.56;
  const slope=.237+.03*Math.sin(x*1.46+z*.85);
  const room=Math.max(1.8,eye-at(x,z)-slope*run);
  return lerp(height,Math.min(height,room),weight);
}

export function groveBank(trees){
  const points=trees?.filter(t=>t.profile?.length && Number.isFinite(t.rise));
  if(!points?.length)return null;
  const left=Math.min(...points.map(t=>t.x))-3.5,right=Math.max(...points.map(t=>t.x))+3.5;
  return (x,z,y,edge)=>{
    if(x<left || x>right || edge===0)return y;
    let total=0,height=0,nearest=16;
    for(const p of points){
      const d=(p.x-x)**2+(p.z-z)**2;
      if(d>12.25)continue;
      nearest=Math.min(nearest,d);
      const w=(1-d/12.25)**2/(.024+d);
      total+=w;
      height+=w*clamp(p.rise,-.26,1.65);
    }
    if(!total)return y;
    const blend=(1-smooth(Math.sqrt(nearest),.19,3.5))*smooth(edge,0,.68);
    return lerp(y,height/total,blend);
  };
}

// The rendered strip uses small rings even where the image has a sharp
// kink. Smooth only a noisy one-pixel edge. Leave the footprint in place.
function section(tree,t){
  const {profile,px,u,radius}=tree;
  const i=t*(profile.length-1),j=Math.floor(i);
  const read=(k,c)=>profile[clamp(k,0,profile.length-1)][c];
  const sample=(k,c)=>(read(k-1,c)+2*read(k,c)+read(k+1,c))*.25;
  const get=c=>lerp(sample(j,c),sample(j+1,c),i-j);
  return {dx:clamp((get(0)-u)*px,-.28,.28)*smooth(t,0,.22),
    r:clamp(.5*get(2)*px,radius*.7,radius*1.28)};
}

function crownProfile(tree,height,phase){
  if(!tree.envelope)return null;
  const {upper,lower,eye}=tree.envelope;
  const valid=(rows,n)=>Array.isArray(rows) && rows.length>=n && rows.length<=5 &&
    rows.every((p,i)=>Array.isArray(p) && p.length===7 && p.every(Number.isFinite) &&
      p[2]>0 && p[2]<6.5 && (!i || p[0]>rows[i-1][0]));
  if(!Number.isFinite(eye) || !valid(upper,3) || !valid(lower,2) ||
     Math.min(...upper.map(p=>p[2]))<=Math.max(...lower.map(p=>p[2]))+.37)return null;
  const sample=(knots,col)=>{
    let i=1;
    while(i<knots.length-1 && knots[i][0]<col)i++;
    const a=knots[i-1],b=knots[i];
    return lerp(a[2],b[2],clamp((col-a[0])/(b[0]-a[0]),0,1));
  };
  if(tree.generated){
    // A new hill has no source camera. Rotate the local section and
    // transfer proportions only. Lift low branches over the outer trails.
    const axis=Math.cos(phase),cross=Math.sin(phase);
    const peak=Math.max(...upper.map(p=>p[2]));
    return (dx,dz)=>{
      const col=tree.u+(axis*dx+cross*dz)/tree.px;
      const top=height*(.45+.55*sample(upper,col)/peak);
      const base=height*(.34+.65*sample(lower,col)/peak);
      return {top,bottom:Math.min(top-.48,Math.max(1.22,base))};
    };
  }
  // A cluster at a different depth from its stem projects to a
  // different image column. Sample on the stem plane, then lift back.
  if(!(tree.z<0) || !Number.isFinite(tree.bearing))return null;
  return (dx,dz)=>{
    const scale=1-dz/(2-tree.z);
    const col=tree.u+(dx+dz*tree.bearing)/(tree.px*scale);
    const lift=knots=>eye+(sample(knots,col)-eye)*scale;
    return {top:lift(upper),bottom:Math.max(.18,lift(lower))};
  };
}

export function growTree(tree,at,{solid,probes,rod,part,bough,recordTree,woods}){
  const {x,z,radius:r,px,profile,crown}=tree;
  const y=at(x,z),phase=tree.phase??tree.u*2.39996;
  const bark=rgb(tree.bark).lerp(new C(0x63462e),.62);
  const height=Math.max(2.12,tree.height);
  const slice=crownProfile(tree,height,phase);
  // At walking scale even two distant silhouettes can close the entire
  // lane. Turn the low branches aside, leaving the upper canopy intact.
  const gap=slice && !tree.generated && woods && z>=woods.back && z<=woods.near+1.15 ? woods : null;
  const side=gap?Math.sign(x-gap.x):0;
  const tuck=(u,width,h)=>{
    if(!side)return u;
    const room=clamp(.31*gap.width,.35,.46);
    const overlap=room+width-side*(u-gap.x);
    return u+side*Math.max(0,overlap)*(1-smooth(h,1.61,2.04));
  };
  const fork=Math.max(1.35,(.51+.035*Math.cos(phase))*height);
  const verts=[],colors=[],rings=[],centers=[],uv=[];
  const corners=11;
  const push=(a,b,c)=>{
    const wrap=Math.max(a.u,b.u,c.u)-Math.min(a.u,b.u,c.u)>.5;
    for(const v of [a,b,c]){
      const u=wrap && v.u===0 ? 1 : v.u;
      uv.push(u*4+phase%1,(v.p.y-y)*1.08+phase%2);
      verts.push(v.p.x,v.p.y,v.p.z);colors.push(v.c.r,v.c.g,v.c.b);
    }
  };
  const n=clamp(profile.length,5,13);
  for(let i=-1;i<=n+1;i++){
    const t=clamp(i/n,0,1),{dx,r:width}=section(tree,t);
    const point=new V(x+dx,i<0?y-.17:y+fork*t+(i>n?.21:0),z+.36*r*Math.sin(t*3.3+phase)*t);
    const radius=(i>n?.75:1)*width;
    const ring=[];
    for(let j=0;j<corners;j++){
      const a=phase+2*Math.PI*j/corners+.11*t;
      const flare=(1-smooth(t,.01,.23))*(.22+.24*Math.cos(4*a));
      const reach=radius*(1+flare+.061*Math.cos(3*a+4*t)+.042*Math.sin(7*a));
      const p=point.clone().add(new V(reach*Math.cos(a),0,reach*Math.sin(a)*.93));
      const c=bark.clone().multiplyScalar(.86+.18*Math.cos(5*a+1.7*t)+.15*t+.12*Math.sin(3*a));
      ring.push({p,c,u:j/corners});
    }
    if(i>=0)probes.push({x:point.x,z:point.z,top:point.y+.12,r:radius+.065});
    rings.push(ring);centers.push({p:point,c:bark,u:.5});
  }
  for(let i=0;i<rings.length;i++){
    const a=rings[i],b=rings[i+1];
    for(let j=0;j<corners;j++){
      const k=(j+1)%corners;
      if(b){push(a[j],b[j],b[k]);push(a[j],b[k],a[k]);}
      if(!i)push(centers[i],a[j],a[k]);
      if(!b)push(centers[i],a[k],a[j]);
    }
  }
  // Taper the flared foot down the actual slope. The first section
  // starts within the trunk. Beyond the flare, even the highest point
  // stays below step height. Bury the sides and tips in the terrain.
  for(let j=0;j<5;j++){
    const a=phase+j*2.39996,dx=Math.cos(a),dz=Math.sin(a);
    const length=Math.min(.48,r*(2.5+.52*Math.sin(2.1*a)));
    let previous;
    for(let i=0;i<=6;i++){
      const t=i/6,reach=lerp(r*.49,length,t);
      const bend=r*.32*Math.sin(5.1*t+.9*a)*t;
      const width=r*(.69-.64*t);
      const rise=Math.min(.18,r*1.48)*(1-t)**2-.019*t;
      const strip=[];
      for(const k of [-1,-.48,.08,.57,1]){
        const u=x+reach*dx-(bend+width*k)*dz,v=z+reach*dz+(bend+width*k)*dx;
        const h=lerp(rise,-.028,Math.abs(k)**1.7);
        const p=new V(u,at(u,v)+h,v);
        const c=bark.clone().multiplyScalar((1.04-.32*Math.abs(k))*(1-.29*t));
        strip.push({p,c,u:.45+.11*k});
      }
      if(previous)for(let k=0;k<strip.length-1;k++){
        push(previous[k],previous[k+1],strip[k]);
        push(strip[k],previous[k+1],strip[k+1]);
      }
      previous=strip;
    }
  }
  const mesh=new THREE.BufferGeometry();
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  mesh.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  mesh.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  mesh.userData.grain=1+Math.floor(Math.abs(phase*7))%4;
  mesh.computeVertexNormals();solid.push(mesh);
  const start=centers.at(-3).p;
  const finish=recordTree(x,y,z,r,centers.at(-2).p,bark);
  const span=clamp((crown.at(-1)[0]-crown[0][0])*px,.96,2.22);
  // Reuse the measured vertical strips on the front. Fan the same
  // palette around a deeper irregular crown, with lighter top growth.
  for(let j=0;j<11;j++){
    const a=phase+j*2.4;
    const reach=j?.35+.12*Math.sin(j*3.37):0;
    const dx=span*Math.cos(a)*reach,dz=span*Math.sin(a)*reach*.93;
    const stripe=crown.reduce((best,q)=>Math.abs((q[0]-tree.u)*px-dx)<Math.abs((best[0]-tree.u)*px-dx)?q:best);
    const top=height+clamp((tree.top-stripe[1])*px,-.31,.24)
      +.12*Math.sin(a*3.7)-.21*reach+.1*Math.cos(phase);
    const mid=slice ? Math.min(fork+.36,slice(dx,dz).top-.25) :
      Math.max(fork+.2,lerp(fork,top,.54));
    const tip=new V(tuck(x+dx,.04,mid),y+mid,z+dz);
    rod(start,tip,r*(.29+.1*Math.sin(a)),bark);
    const shade=rgb(stripe[2]).lerp(new C(0x33532d),.26);
    const middle=rgb(stripe[3]).lerp(new C(0x62833c),.3);
    const sun=rgb(stripe[4]).lerp(new C(0xbfd850),.28);
    for(let l=0;l<5;l++){
      const angle=a+l*2.4;
      let u=x+dx+.17*Math.cos(angle);
      const v=tip.z+.165*Math.sin(angle);
      const f=l/4,k=.76+.22*Math.cos(j*4.6+l*1.7);
      const width=span*((slice ? .226 : .198)+.052*Math.cos(angle))*k;
      let tall,h;
      if(slice){
        let bounds=slice(u-x,v-z);
        if(gap){
          const next=tuck(u,width,lerp(bounds.bottom,bounds.top,f)-.24);
          if(next!==u){u=next;bounds=slice(u-x,v-z);}
        }
        const depth=bounds.top-bounds.bottom;
        tall=depth*(.156+.024*Math.sin(angle));
        const inset=.043*depth*Math.sin(3*a)**2;
        h=y+lerp(bounds.bottom+tall+inset,bounds.top-tall-inset,f);
      }else{
        tall=Math.max(.175,(top-fork)*(.25+.075*Math.sin(angle)));
        h=lerp(y+fork+tall*.62+.13*Math.cos(a*4),y+top-tall*.84,f);
      }
      const color=shade.clone().lerp(middle,.28+.45*f).lerp(sun,.08+.34*f*f);
      const anchor=[u,h,v,Math.max(width,.54*tall)];
      part(bough,color.multiplyScalar(.86+.17*Math.cos(angle)),u,h,v,width,tall,width*.96,angle,false,anchor);
      if(l>=3){
        const chip=.042+.05*(.5+.5*Math.cos(a*5+l*1.9));
        for(let leaf=0;leaf<3;leaf++){
          const phi=a+leaf*2.4;
          part(bough,sun.clone().lerp(middle,.08+.11*leaf),u+width*.75*Math.cos(phi),
            h+tall*(.56+.19*Math.cos(phi*3)),v+width*.7*Math.sin(phi),chip*1.18,chip*.59,chip,phi,false,anchor);
        }
      }
    }
  }
  finish();
  return {kind:'tree',x,y,z,r,u:tree.u,observed:!tree.generated,height,span,faces:verts.length/9,
    spine:centers.slice(1).map(q=>q.p),checks:tree.checks.length,profile:profile.length};
}

// Select a real, traversable gap in a measured row. Connect its far
// side to the outer path without disturbing the neighbouring seam.
export function groveRoute(grove){
  const trees=grove?.filter(p=>p.checks?.length===2).sort((a,b)=>a.x-b.x);
  if(!trees || trees.length<2)return null;
  let best;
  for(let i=1;i<trees.length;i++){
    const l=trees[i-1],r=trees[i];
    if(l.x*r.x<=0 || Math.abs(l.z-r.z)>2.3)continue;
    const left=l.x+l.radius,right=r.x-r.radius,width=right-left;
    if(width<1.06||width>4)continue;
    const x=(left+right)/2,sign=Math.sign(x);
    if(Math.abs(x)<1.32 || Math.abs(x)>7.1)continue;
    const row=trees.filter(p=>p.x*sign>0);
    const back=Math.min(...row.map(t=>t.z))-1.38;
    if(back< -11.15)continue;
    if(!best||best.width<width)best={x,sign,width,back,near:Math.max(l.z,r.z)};
  }
  return best;
}

// Continue a measured stand outside the camera frustum. Place two loose
// clumps along the uphill route. Nothing here is an observed landmark.
export function extendGrove(row,paths,at,{solid,probes,rod,part,bough,recordTree}){
  const trees=row.filter(t=>t.profile?.length>=2 && t.crown?.length>=3 && t.checks?.length===2);
  if(trees.length<2)return [];
  const sign=paths.woods?.sign||Math.sign(trees[0].x);
  const side=paths.heights.flank(sign);
  const stand=[];
  const sorted=trees.slice().sort((a,b)=>a.x-b.x);
  const spaces=sorted.slice(1).map((t,i)=>Math.hypot(t.x-sorted[i].x,t.z-sorted[i].z));
  const spacing=clamp(spaces.sort((a,b)=>a-b)[Math.floor(spaces.length/2)],1.22,1.84);
  const clear=(x,z)=>Math.abs(z)<10.65 && Math.abs(x-side.center(z))>1.48 &&
    side.lanes.every(l=>Math.abs(z-l.z)>1.72) &&
    probes.every(p=>Math.hypot(x-p.x,z-p.z)>p.r+.95);
  for(let i=0;i<16 && stand.length<8;i++){
    const source=trees[(i*3+1)%trees.length];
    const angle=i*2.39996+paths.phase;
    const z=(i%2 ? 7.16 : -2.72)+Math.sin(angle)*spacing*(1.2+.16*(i%4));
    const x=sign*(15.42+2.14*Math.cos(angle)+.43*Math.sin(z*.76));
    if(!clear(x,z))continue;
    const planned=1.04+.24*Math.sin(i*3.84+paths.phase);
    const h=source.height*planned;
    const scale=h>0?planned*hillsideHeight(paths.heights,at,x,z,h,1.34)/h:planned;
    const seed={...source,x,z,generated:true,phase:angle,
      px:source.px*scale,radius:source.radius*scale,height:source.height*scale};
    const mark=growTree(seed,at,{solid,probes,rod,part,bough,recordTree});
    stand.push({x,z,r:mark.span*.39,y:mark.y,generated:true,height:mark.height,faces:mark.faces});
  }
  return stand;
}
