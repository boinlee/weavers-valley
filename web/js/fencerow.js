// Projected post centres remain in walking coordinates. The gate coincides
// with the masked interval between the two observed stretches. Never draw
// a strand across the main walking lane.
import * as THREE from 'three';
import { floorTriangle, fitContacts, relaxBank } from './groundfit.js';

const V=THREE.Vector3;
const {lerp,clamp,smoothstep}=THREE.MathUtils;

function rowPosts(rail,side){
  const posts=rail?.anchors?.filter(p=>p.x*side>0).sort((a,b)=>side*(a.x-b.x))
    .map(a=>({...a,grade:a.contact?.y}));
  if(posts.length<2)return [];
  if(rail.method==='tracked'){
    // Fill only the unseen stretches, with no evidence marks. Keep a
    // central lane clear when a source post falls on the walking path.
    const extend=(inner,goal)=>{
      const start=inner?posts[0]:posts.at(-1);
      const gap=side*goal-start.x;
      if(Math.abs(gap)<.68)return;
      const count=Math.ceil(Math.abs(gap)/1.35);
      for(let j=1;j<=count;j++){
        const x=start.x+gap*j/count,z=start.z;
        const p={x,z,grade:start.grade,lean:start.lean*.55,radius:Math.min(.062,start.radius),
          height:start.height,rgb:start.rgb,tracked:false,checks:[],ties:start.ties?.slice()};
        if(inner)posts.unshift(p);else posts.push(p);
      }
    };
    if(Math.abs(posts[0].x)>2.85)extend(true,2.08);
    if(Math.abs(posts.at(-1).x)<5.8)extend(false,6.46);
  }
  // Continue a near fence beyond the frame using the measured bearing.
  // Keep this completion away from the cross path and tile joins.
  const tip=posts.at(-1);
  if(tip.z>-4 && Math.abs(tip.x)<4.9){
    const prev=posts.at(-2),axis=new V(tip.x-prev.x,0,tip.z-prev.z).normalize();
    for(let i=1;i<=2;i++){
      const x=tip.x+axis.x*i*1.04,z=tip.z+axis.z*i*1.04;
      if(Math.abs(x)>6.7 || z>1.16 || z<-10.85)break;
      posts.push({...tip,x,z,contact:null,grade:null,height:tip.height*(1-.026*i),
        tracked:false,pixel:null,postFrames:null,checks:[],tracks:0,ties:null});
    }
  }
  // Continue the last measured grade for a short distance, then ease
  // towards level. These targets are never written back to the survey.
  for(const end of [posts,posts.slice().reverse()]){
    const first=end.findIndex(p=>p.pixel);
    if(first<1)continue;
    const a=end[first],b=end[first+1];
    if(!a?.contact || !b?.contact)continue;
    const gap=Math.hypot(a.x-b.x,a.z-b.z);
    if(gap<.25 || gap>2.55)continue;
    const slope=clamp((a.grade-b.grade)/gap,-.16,.16);
    for(let i=first-1;i>=0;i--){
      const p=end[i],dist=Math.hypot(p.x-a.x,p.z-a.z);
      p.grade=a.grade+slope*(1-Math.exp(-dist));
    }
  }
  return posts;
}

// Fit a continuous bank under the posts and along both walking sides.
// Only measured bases constrain exact heights. An unobserved extension
// supplies a softer grade prior, and never a new observation.
export function seatFence(rail,y,fixed,{N,rows,res,width,half,survey=[],snowPatch,feet=[]}){
  const posts=rail?.anchors?.filter(p=>Number.isFinite(p.contact?.y));
  if(!posts?.length)return;
  const direct=[],spans=[],samples=[],cells=new Array(y.length),active=[];
  const weights=(x,z)=>{
    const i=Math.floor(x),j=Math.floor(z);
    if(i<2 || i>=N-2 || j<2 || j>=rows-3)return;
    const corners=floorTriangle(x,z,N);
    if(corners.some(([n])=>fixed[n]))return;
    return corners;
  };
  const add=(px,pz,h,measured)=>{
    const x=(px+width)*res,z=(pz+half)*res,tri=weights(x,z);
    if(!tri)return;
    // Spread the correction over the bank instead of raising one
    // triangle into a sharp point. Normalise at the actual contact.
    const patch=[];
    const inv=measured ? .68 : 1.05;
    const gain=(u,v)=>Math.exp(-inv*((u-x)**2+(v-z)**2));
    const norm=tri.reduce((s,[k,w])=>s+w*gain(k%N,Math.floor(k/N)),0);
    (measured?direct:spans).push({tri,h,patch});
    const reach=3,span=Math.ceil(reach*res);
    for(let v=Math.max(2,Math.floor(z)-span);v<=Math.min(rows-3,z+span);v++){
      for(let u=Math.max(2,Math.floor(x)-span);u<=Math.min(N-3,x+span);u++){
        const d=Math.sqrt((u-x)**2+(v-z)**2)/res,k=v*N+u;
        if(d>=reach || fixed[k])continue;
        if(d*res<=2.7)patch.push([k,gain(u,v)/norm]);
        let cell=cells[k];
        if(!cell){
          cell=cells[k]={k,weight:0,sum:0,blend:0,prior:0};
          active.push(cell);
        }
        const blend=1-smoothstep(d,.24,reach);
        const w=blend/(.04+d*d);
        cell.sum+=h*w;cell.weight+=w;cell.blend=Math.max(cell.blend,blend);
      }
    }
  };
  for(const p of posts)add(p.x,p.z,p.contact.y,true);
  for(const side of [-1,1]){
    const row=rowPosts(rail,side);
    for(let k=1;k<row.length;k++){
      const a=row[k-1],b=row[k],length=Math.hypot(a.x-b.x,a.z-b.z);
      if(length>(rail.method==='tracked'?2.55:2.25) || !Number.isFinite(a.grade) || !Number.isFinite(b.grade))continue;
      const steps=Math.ceil(length*res);
      for(let j=0;j<=steps;j++){
        if((!j && (a.contact || k>1)) || (j===steps && b.contact))continue;
        const t=j/steps;
        add(lerp(a.x,b.x,t),lerp(a.z,b.z,t),lerp(a.grade,b.grade,t),false);
      }
    }
  }
  for(const c of active){
    const k=c.k;
    // Preserve the independent vertical-motion fit at the frozen shore
    // and the observed base of a shoot, including their feathered edges.
    const ice=snowPatch?.get(k);
    if(ice)c.blend*=1-ice.alpha;
    y[k]=lerp(y[k],c.sum/c.weight,c.blend);
    c.prior=y[k];
    c.blend=.99*Math.min(1,c.blend*5);
  }
  // Only stereo or vertical-motion cells supply secondary constraints.
  // Clamp their influence where a clear timber edge crosses a shadow.
  for(const [i,j,mm,,,,code] of survey){
    if(code!==4)continue;
    const tri=weights((i/3+width)*res,(j/3+half)*res);
    if(!tri || !tri.every(([k])=>cells[k]))continue;
    samples.push({tri,h:mm/1000});
  }
  // Keep lake stones seated when fairing the bank under the posts.
  // Never promote a generated piece of the silhouette to a ground pin.
  for(const p of feet){
    const tri=weights((p.x+width)*res,(p.z+half)*res);
    if(tri?.some(([k])=>cells[k]))samples.push({tri,h:p.y});
  }
  for(let n=0;n<15;n++){
    relaxBank(y,N,active,.85);
    fitContacts(y,samples,snowPatch ? .98 : .31,.061);
    fitContacts(y,spans,.26,.065);
    fitContacts(y,direct,1,1);
  }
}

function section(post,t){
  const curve=post.contact?.shape;
  if(!curve)return {x:post.x+post.lean*t,z:post.z,r:post.radius*(.73+.37*t)};
  const k=clamp(t*curve.length-.5,0,curve.length-1),i=Math.floor(k);
  const a=curve[i],b=curve[Math.min(curve.length-1,i+1)],f=k-i;
  return {x:lerp(a[0],b[0],f),z:lerp(a[1],b[1],f),r:lerp(a[2],b[2],f)};
}

// Inflate the broad-phase query by the complete bent shaft and its metal
// collar. Otherwise the larger ankle capsule switches on inside the post.
function shaftReach(post){
  let reach=0;
  for(const t of [0,.05,.15,.25,.35,.45,.55,.65,.75,.85,.95,1]){
    const {x,z,r}=section(post,t);
    reach=Math.max(reach,Math.hypot(x-post.x,z-post.z)+1.2*r);
  }
  return reach;
}

function timber(post,source,wood,part){
  // Three's cylinder has thirteen rings. Sample the ten shaft bands, both
  // ends and one buried ring; keep the original grain and capped seams.
  const g=source.clone(),p=g.attributes.position;
  const r=post.radius,h=post.height,buried=.105;
  for(let i=0;i<p.count;i++){
    const v=p.getY(i),j=Math.round((v+.5)*12);
    const t=j===0?-buried/h:j===1?0:j===12?1:(j-1.5)/10;
    const sample=section(post,t),s=sample.r/((.73+.37*(v+.5))*r);
    p.setXYZ(i,(sample.x-post.x)/r+p.getX(i)*s,(t*h+buried)/(h+buried)-.5,
      (sample.z-post.z)/r+p.getZ(i)*s);
  }
  g.computeVertexNormals();
  part(g,wood,post.x,post.y+(h-buried)/2,post.z,r,h+buried,r,new V(0,1,0),true);
  g.dispose();
}

function weatheredPost(){
  const g=new THREE.CylinderGeometry(1.1,.73,1,15,12);
  const p=g.attributes.position,grain=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),t=Math.atan2(z,x);
    const fine=Math.cos(t*7+.62*Math.sin(8*y));
    const streak=.09*fine+.075*Math.sin(5*t+1.7*y);
    const cut=1+.022*fine+.014*Math.sin(3*t+4*y);
    const value=1+streak+.17*y+.13*Math.sin(y*7+.3)+.22*Math.max(0,y*10-4);
    p.setXYZ(i,x*cut,y,z*cut);
    grain.set([value,value*(1+.07*fine),value*(1+.06*fine)],3*i);
  }
  g.setAttribute('color',new THREE.BufferAttribute(grain,3));
  g.computeVertexNormals();
  return g;
}

// Measure the usable opening between the two inner posts, including
// their lean. The gate need not be perpendicular to the walking trail.
export function wireOpening(rows){
  if(rows.length!==2)return;
  const [a,b]=rows.map(row=>row.a);
  const width=Math.hypot(b.x-a.x,b.z-a.z);
  const left=shaftReach(a),right=shaftReach(b);
  if(width<=left+right)return;
  const u=(b.x-a.x)/width,v=(b.z-a.z)/width;
  const half=(width-left-right)/2;
  return {x:a.x+(half+left)*u,z:a.z+(half+left)*v,u,v,half};
}

// The tube rings, collars and collision surfaces for both rows can
// otherwise occupy the full frame. Keep span order and shared ties intact.
export function* prepareWireFence(rail,at,parts){
  const trunk=weatheredPost();
  try{return yield* wireRows(rail,at,parts,trunk);}
  finally{trunk.dispose();}
}

function* wireRows(rail,at,{rod,part,winter=false},trunk){
  const marks=[];
  const steel=new THREE.Color(0x51444b);
  const tie=new THREE.CylinderGeometry(1,1,1,10);
  const cap=new THREE.CylinderGeometry(.93,1,1,11);
  const knots=new THREE.TorusGeometry(1,.095,5,13).rotateX(Math.PI/2);
  const levels=rail.levels;
  const point=(p,t)=>{
    const {x,z}=section(p,t);
    return new V(x,p.y+p.height*t,z);
  };
  for(const side of [-1,1]){
    const posts=rowPosts(rail,side);
    if(posts.length<2)continue;
    for(const p of posts)p.y=at(p.x,p.z);
    // The image gives one physical strand spacing. A taller brace extends
    // above the top knot. Do not stretch all the wires to the brace height.
    const reference=rail.referenceHeight ?? posts.reduce((n,p)=>n+p.height,0)/posts.length;
    for(const p of posts){
      const scale=Math.min(reference/p.height,.946/levels.at(-1));
      // Two neighbouring spans share exactly one tie at this height.
      // New posts beyond the frame receive the original spacing prior.
      if(p.ties && Number.isFinite(p.tieOrigin)){
        const offset=clamp((p.tieOrigin-p.y)/p.height,
          Math.max(-.09,.07-p.ties[0]),Math.min(.09,.968-p.ties.at(-1)));
        p.ties=p.ties.map(y=>y+offset);
      }else p.ties ??= levels.map(y=>y*scale);
    }
    // On unseen extensions, infer curvature from this side of the
    // fence. A cable under similar tension sags with the span squared.
    // Leave space for the tube and snow below the lowest knot.
    const curvature=[];
    if(rail.method==='tracked'){
      for(const c of rail.cables??[]){
        const [p,q]=c.ends.map(u=>posts.find(a=>a.pixel?.[0]===u));
        if(!p || !q)continue;
        const length2=(p.x-q.x)**2+(p.z-q.z)**2;
        for(const line of c.lines)if(line && length2>.01)curvature.push(line[0]/length2);
      }
    }
    curvature.sort((a,b)=>a-b);
    const bend=curvature[Math.floor(curvature.length/2)]??0;
    const spans=[];
    for(let i=0;i<posts.length;i++){
      if(i%2===0)yield 'wire';
      const p=posts[i],radius=p.radius;
      const wood=new THREE.Color().setRGB(...p.rgb.map(c=>c/255),THREE.SRGBColorSpace)
        .lerp(new THREE.Color(0xa85432),.31);
      // The winter sky contributes blue light, already present in the
      // measured timber. Compensate the albedo before lighting it again.
      if(winter)wood.multiply(new THREE.Color(1.16,.94,.55));
      const base=point(p,-.1/p.height),top=point(p,1);
      const axis=top.clone().sub(base).normalize();
      if(p.contact)timber(p,trunk,wood,part);
      else rod(base,top,radius,wood,true,trunk);
      const endRadius=p.contact?section(p,1).r:radius*1.1;
      // End grain, iron ties and the turned ends on the reverse side.
      part(cap,wood.clone().lerp(new THREE.Color(0xe6ac6b),.64),top.x,top.y,top.z,
        endRadius,.012,endRadius,axis);
      for(const level of p.ties){
        const a=point(p,level),r=p.contact?section(p,level).r*1.07:radius*(.81+.37*level);
        part(knots,steel,a.x,a.y,a.z,r,r,r,axis);
        if(radius>.084){
          part(knots,steel,a.x,a.y+.019,a.z,r*.99,r*.99,r*.99,axis);
          const end=a.clone().add(new V(-r*.64,-.023,-r*1.37));
          rod(a.clone().add(new V(-r*.32,.022,-r*.88)),end,.009,steel,false,tie);
        }
      }
      if(i===0)continue;
      const prev=posts[i-1],length=Math.hypot(p.x-prev.x,p.z-prev.z);
      if(length>(rail.method==='tracked'?2.55:2.25))continue;
      const evidence=prev.pixel && p.pixel && rail.cables?.find(
        c=>c.ends[0]===prev.pixel[0] && c.ends[1]===p.pixel[0]);
      const wires=[];
      for(let j=0;j<levels.length;j++){
        const trace=evidence?.lines[j];
        const clearance=Math.min(prev.ties[0]*prev.height,p.ties[0]*p.height)-.047;
        const guessed=bend && (!prev.pixel || !p.pixel) ?
          clamp(bend*length*length,0,Math.max(0,clearance)) : rail.sag;
        const sag=Math.min(trace?.[0]??guessed,length*.055);
        const a=point(prev,prev.ties[j]),b=point(p,p.ties[j]);
        // End just inside the metal collar. Ending at the axis makes steep
        // wires emerge visibly below their ties on a thick shaft.
        const dir=b.clone().sub(a);dir.y=0;dir.normalize();
        a.addScaledVector(dir,prev.contact?.shape ? section(prev,prev.ties[j]).r*.85 : prev.radius*(.67+.36*prev.ties[j]));
        b.addScaledVector(dir,p.contact?.shape ? -section(p,p.ties[j]).r*.85 : -p.radius*(.67+.36*p.ties[j]));
        const control=a.clone().lerp(b,.5);
        control.y-=2*sag;
        const path=new THREE.QuadraticBezierCurve3(a,control,b);
        const radius=THREE.MathUtils.clamp(length*.013,.009,.016);
        // Use an even number of chords so the midspan low point is a ring
        // on the collision surface, including for short or steep spans.
        const segments=2*Math.max(2,Math.ceil(length/.66),Math.ceil(Math.sqrt(sag/.0015)/2));
        const tube=new THREE.TubeGeometry(path,segments,radius,6,false);
        part(tube,steel,0,0,0,1,1,1,0,true);
        tube.dispose();
        wires.push({a,b,radius,sag,views:trace?.[1]??0,support:trace?.[2]??0,bands:trace?.[3]??0});
      }
      const footprint={a:{x:prev.x,z:prev.z},b:{x:p.x,z:p.z},pad:Math.max(shaftReach(prev),shaftReach(p))};
      spans.push({wires,footprint,observed:!!(prev.pixel && p.pixel)});
    }
    marks.push({kind:'fence',a:posts[0],b:posts.at(-1),posts,spans,oblique:true,
      observed:posts.filter(p=>p.pixel).length,tracked:posts.some(p=>p.tracked)});
  }
  return marks;
}
