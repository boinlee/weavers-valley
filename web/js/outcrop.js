// The tracked contour is the near edge. Bury the bottom ring and sweep
// a tapered crest behind it. Use this exact closed mesh for the player,
// sight lines and rendering, including the reverse side.
import {supportedEnds} from './rockflank.js';
import * as THREE from 'three';
import { floorTriangle, fitContacts, relaxBank } from './groundfit.js';

// A 1/3 m survey cell can straddle the stone, especially on a sunlit
// rim missed by the dark front mask. Keep the original scan available
// for inspection, but do not let its raised face lift the walking plane.
export function stoneSurvey(data){
  if(!data.outcrops?.length)return data;
  const items=data.outcrops.filter(({profile,relief:r})=>Array.isArray(profile) && profile.length>=6 &&
    r?.cap?.length===profile.length && r.cap.every(p=>p?.length>=7 && p.every(Number.isFinite)) &&
    profile.every(p=>p?.length===9 && p.every(Number.isFinite)) &&
    r.base?.length===profile.length && r.base.every(Number.isFinite) && r.frames?.length===3 && new Set(r.frames).size===3 &&
    r.frames.every((id,i)=>id===data.frames?.[i]) && r.hits?.length===profile.length);
  if(!items?.length || !data.survey?.length)return data;
  const sections=[];
  for(const {profile,relief:r} of items){
    for(let i=1;i<profile.length;i++){
      const a=profile[i-1],b=profile[i],c=r.cap[i-1],d=r.cap[i];
      if(!(r.hits[i-1] || r.hits[i] || c[6] || d[6]))continue;
      const low=Math.min(r.base[i-1],r.base[i]);
      const high=Math.max(r.base[i-1]+a[2],r.base[i]+b[2],c[1],d[1]);
      const dx=b[0]-a[0],dz=b[1]-a[1],len2=dx*dx+dz*dz;
      if(len2>1e-8)sections.push({a,c,d,low,high,dx,dz,len2});
    }
  }
  const removed=[];
  const survey=data.survey.filter(q=>{
    const [i,j,mm,,,,tag]=q,x=i/3,z=j/3,y=mm/1000;
    if(tag===5)return true;
    for(const {a,c,d,low,high,dx,dz,len2} of sections){
      if(y<low+.055 || y>high+.075)continue;
      // The front and the measured rim bound a strip. Allow half the
      // cell diagonal for quantisation, never the invented rear slope.
      const t=THREE.MathUtils.clamp(((x-a[0])*dx+(z-a[1])*dz)/len2,0,1);
      const u=a[0]+dx*t,v=a[1]+dz*t;
      const sx=THREE.MathUtils.lerp(c[0],d[0],t)-u,sz=THREE.MathUtils.lerp(c[2],d[2],t)-v;
      const f=THREE.MathUtils.clamp(((x-u)*sx+(z-v)*sz)/Math.max(1e-8,sx*sx+sz*sz),0,1);
      if((x-u-f*sx)**2+(z-v-f*sz)**2>1/18)continue;
      removed.push(q);return false;
    }
    return true;
  });
  if(!removed.length)return data;
  const reveal=data.reveal && {...data.reveal};
  if(reveal)for(const [key,tag] of [['outside',2],['covered',3],['checked',4]]){
    reveal[key]=survey.filter(q=>q[6]===tag).length;
  }
  return {...data,survey,reveal,stoneOverlap:removed};
}

// Use a narrow contact line instead of a flat apron. Stereo samples
// correct the sand around it, including the path behind the ledge.
// Reapply nearby post constraints where the two banks meet.
function fitBank(profile,relief,y,fixed,{width,half,res,N,rows,survey,rail}){
  const {clamp,lerp,smoothstep}=THREE.MathUtils;
  const measured=survey && relief.feet?.some(Boolean);
  const active=[],support=new Map(),samples=[],pins=[];
  const reach=measured ? 2.75 : 1.32;
  const minX=profile[0][0],maxX=profile.at(-1)[0];
  const back=Math.min(...profile.map(p=>p[1])),front=Math.max(...profile.map(p=>p[1]));
  const left=Math.max(2,Math.floor((minX+width-reach)*res));
  const right=Math.min(N-3,Math.ceil((maxX+width+reach)*res));
  const end=Math.min(rows-3,Math.ceil((front+half+reach)*res));
  for(let j=Math.max(2,Math.floor((back+half-reach)*res));j<=end;j++){
    for(let i=left;i<=right;i++){
      const k=j*N+i;
      if(fixed[k])continue;
      const x=i/res-width,z=j/res-half;
      let best=Infinity,target=0;
      for(let q=1;q<profile.length;q++){
        const [a,b]=profile[q-1],dx=profile[q][0]-a,dz=profile[q][1]-b;
        const len2=dx*dx+dz*dz;
        if(len2<1e-8)continue;
        const t=clamp(((x-a)*dx+(z-b)*dz)/len2,0,1);
        const d=(x-a-t*dx)**2+(z-b-t*dz)**2;
        if(d>=best)continue;
        best=d;
        target=lerp(relief.base[q-1],relief.base[q],t);
      }
      const distance=Math.sqrt(best);
      if(distance>=reach)continue;
      // Old saves without contact labels only supply a smooth base.
      if(!measured){
        y[k]=lerp(target,y[k],smoothstep(distance,.29,reach));
        continue;
      }
      const blend=.989*(1-smoothstep(distance,1.73,reach));
      const prior=lerp(target,y[k],smoothstep(distance,.17,.98));
      y[k]=prior;
      const c={k,blend,prior};
      support.set(k,c);active.push(c);
    }
  }
  if(!active.length)return;
  const weights=(x,z)=>{
    const tri=floorTriangle(x,z,N);
    if(tri.every(([k])=>support.has(k)))return tri;
  };
  for(const [i,j,mm,,,,tag] of survey){
    if(tag!==4)continue;
    const x=(i/3+width)*res,z=(j/3+half)*res;
    const tri=weights(x,z);
    if(!tri)continue;
    const weight=tri.reduce((s,[k,w])=>s+w*support.get(k).blend,0);
    // Spread each noisy 1/3 m sample across a small footprint, with
    // unit response at its barycentric position on the walking mesh.
    const patch=[];
    const gain=(u,v)=>Math.exp(-.89*((x-u)**2+(z-v)**2));
    const scale=tri.reduce((s,[k,w])=>s+w*gain(k%N,Math.floor(k/N)),0);
    for(let v=Math.floor(z)-2;v<=Math.floor(z)+2;v++)for(let u=Math.floor(x)-2;u<=Math.floor(x)+2;u++){
      const k=v*N+u;
      if(support.has(k))patch.push([k,gain(u,v)/scale]);
    }
    samples.push({tri,patch,h:mm/1000,weight});
  }
  const pin=(x,z,h,weight)=>{
    const tri=weights((x+width)*res,(z+half)*res);
    if(tri)pins.push({tri,h,weight});
  };
  profile.forEach(([x,z],i)=>pin(x,z,relief.base[i],relief.feet[i] ? .91 : .42));
  for(const p of rail?.anchors??[])if(Number.isFinite(p.contact?.y))pin(p.x,p.z,p.contact.y,1);
  for(let n=0;n<14;n++){
    relaxBank(y,N,active,.68);
    fitContacts(y,samples,.255,.074);
    fitContacts(y,pins,1,.18);
  }
  // Several measured sections may share a triangle. Finish on the
  // tighter constraints without creating steps between adjacent rows.
  for(let n=0;n<8;n++)fitContacts(y,pins,.96,.022);
}

// The stored profile remains the original stereo evidence. Pin the
// actual foot of each fitted end, including on a sloping bank.
function endSections(profile,relief){
  if(!supportedEnds({profile,relief}))return {profile,ends:[]};
  const seated=profile.slice(),ends=[];
  for(const edge of relief.flanks){
    const i=edge.side?profile.length-1:0;
    const row=seated[i]=profile[i].slice();
    row[0]+=edge.offsets[0];
    ends[i]=edge;
  }
  return {profile:seated,ends};
}

export function seatOutcrops(items,heights,fixed,grid){
  for(const {profile,relief} of items){
    if(!profile?.length || relief?.base?.length!==profile.length || !relief.base.every(Number.isFinite))continue;
    fitBank(endSections(profile,relief).profile,relief,heights,fixed,grid);
  }
}

export function outcropMesh({profile,tracks,box,relief},at,probes){
  const n=profile?.length;
  if(!n || n<6 || n>22 || profile.some(p=>p.length!==9 || !p.every(Number.isFinite)))return null;
  const {profile:seated,ends}=endSections(profile,relief);
  profile=seated;
  const first=profile[0],last=profile.at(-1),width=last[0]-first[0];
  const height=Math.max(...profile.map(p=>p[2]));
  if(width<=0 || width>5 || height<=0 || height>1.1)return null;
  const depth=THREE.MathUtils.clamp(.24*width+.55*height,.24,1.25);
  const color=(p,i)=>new THREE.Color().setRGB(p[i]/255,p[i+1]/255,p[i+2]/255,THREE.SRGBColorSpace);
  const vertices=[],colors=[],outline=[],rings=[],finish=[];
  const measured=relief?.base?.length===n && relief.hits?.length===n;
  const rim=[],heel=[];
  let top=-Infinity;
  for(let i=0;i<n;i++){
    const p=profile[i], [x,z,h]=p;
    const flank=ends[i];
    const lip=measured && relief.cap?.[i];
    const shape=Math.sin(i*Math.PI/(n-1));
    // Leave space for the generated rear slope behind the measured rim.
    const d=Math.max(depth*(.63+.36*shape+.055*Math.sin(x*13)),lip?(z-lip[2])/.56:0);
    const foot=color(p,3),face=color(p,6),back=face.clone().lerp(foot,.45);
    const cap=lip?color(lip,3):face.clone().lerp(new THREE.Color(0xc6a498),.43);
    const seam=back.clone().multiplyScalar(.74);
    const y=at(x,z),mid=at(x,z-d*.43);
    const high=measured ? Math.max(y+.035,relief.base[i]+h) : y+h;
    // Carry neighbouring height across thin breaks in the silhouette,
    // leaving the measured front face exposed below the generated ridge.
    const crown=lip ? lip[1] : measured ? Math.max(high-.036,mid+.54*h) : Math.max(high,mid+.71*h,mid+.45*height);
    const split=.54+.09*Math.sin(11*x+.32);
    const facet=.048*Math.cos(19*x);
    const slope=lip && z-lip[2]>.02 ? THREE.MathUtils.clamp((lip[0]-x)/(z-lip[2]),-1.2,1.2) : 0;
    const section=[
      [measured?z:z-.018,-.095,foot,.64],
      [z,measured?y:y+.26*h,foot,.87],
      [z-.026*d,y+split*h,seam,.94],
      [z-.018*d,y+(split+.12)*h,face,1.06],
      [measured?z:z-(.09+facet)*d,high,lip?face:cap,1.07],
      lip?[lip[2],crown,cap,.98]:[z-(.38+facet)*d,crown+.024*shape,cap,1.13],
      [z-(.75-facet)*d,lip?0:Math.max(at(x,z-.79*d)+.08,crown-.13*h),back,1.24],
      [z-(.88+facet)*d,lip?0:at(x,z-.88*d)+Math.max(.047,.51*h),seam,1.15],
      [z-d,lip?0:at(x,z-d)+Math.max(.03,.27*h),back,.88],
      [z-.95*d,-.095,foot,.68]
    ].map(([v,a,c,gain],j,ring)=>{
      const edge=i===0?1:i===n-1?-1:0;
      const taper=measured?Math.max(0,(j-4)/(ring.length-5)):j/(ring.length-1);
      const cut=edge*Math.min(.09,width*.05,.45*Math.abs(x-profile[i+edge][0]))*Math.sin(Math.PI*taper);
      // Continue the measured bearing into the unseen depth. A
      // straight extrusion in world Z makes the back stick out past
      // the observed outline towards the middle of the photograph.
      let side=lip ? (j===5 ? lip[0] : x+cut+slope*(z-v)) : x+cut;
      if(flank && !(j===5 && lip[6])){
        const {anchor:[x0,,,base],offsets,views}=flank;
        // The measured front sets the near silhouette. Its two end
        // offsets define the first supporting plane. Use the other
        // cameras for the generated heel only, never the matched rim.
        const plane=(height)=>{
          const dy=height-base;
          const dx=offsets[0]+(offsets[1]-offsets[0])*dy/h;
          let limit=x0+dx+(x0+(offsets[0]+offsets[1])*.5)*(z-v)/(2-z);
          if(j>5)for(const [,,,start,tilt,depth] of views.slice(1)){
            const bound=x0+start+tilt*dy+depth*(z-v);
            limit=edge>0?Math.max(limit,bound):Math.min(limit,bound);
          }
          // Extrapolating above the crest or below the soil must
          // never widen the original camera's angular interval.
          const outer=(x0+(edge>0?Math.min:Math.max)(...offsets))*(2-v)/(2-z);
          return edge>0?Math.max(outer,limit):Math.min(outer,limit);
        };
        side=plane(j===0 || j>5 ? y : a);
        if(j===0)side=x;
        if(j>5)for(let pass=0;pass<3;pass++){
          const ground=at(side,v);
          if(j===6)a=Math.max(ground+.08,crown-.13*h);
          if(j===7)a=ground+Math.max(.047,.51*h);
          if(j===8)a=ground+Math.max(.03,.27*h);
          side=plane(j===9?ground+a:a);
        }
        // The slanted end may leave a sliver of daylight on a rising
        // bank. Flare only the buried skirt; the visible foot stays
        // on the measured line. Limit the flare by the local tilt.
        if(j===0 || j===9)side-=edge*Math.min(.021,.095*Math.abs(offsets[1]-offsets[0])/h);
      }else{
        if(lip && j===6)a=Math.max(at(side,v)+.08,crown-.13*h);
        if(lip && j===7)a=at(side,v)+Math.max(.047,.51*h);
        if(lip && j===8)a=at(side,v)+Math.max(.03,.27*h);
      }
      const point={x:side,y:j===0 || j===ring.length-1?at(side,v)+a:a,z:v,c:c.clone().multiplyScalar(gain)};
      point.finish=j>=6?255:0;
      if(lip && j===4)point.lit=cap.clone().multiplyScalar(.78);
      return point;
    });
    rings.push(section);
    if(measured){
      const capPoint=lip && flank && !lip[6]?[section[5].x,...lip.slice(1)]:lip;
      rim.push({x,z,y,high,hits:relief.hits[i],foot:!!relief.feet[i],cap:capPoint||null,
        flank,edge:flank && section.slice(1,5).map(({x,y,z})=>[x,y,z])});
      heel.push({x:section[8].x,z:section[8].z});
    }
    const midX=(x+section[8].x)*.5;
    outline.push({x:midX,z:z-d*.5});
    const roof=Math.max(...section.map(p=>p.y));
    top=Math.max(top,roof);
    const r=Math.max(...section.map(p=>Math.hypot(p.x-midX,p.z-z+d*.5)));
    probes.push({x:midX,z:z-d*.5,top:roof,r:r+.04});
  }
  function face(a,b,c,light=false){
    for(const p of [a,b,c]){
      vertices.push(p.x,p.y,p.z);
      finish.push(p.finish??125);
      const tint=light && p.lit || p.c;
      colors.push(tint.r,tint.g,tint.b);
    }
  }
  for(let i=1;i<n;i++){
    const a=rings[i-1],b=rings[i];
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length;
      face(a[j],b[j],b[k],j===4);face(a[j],b[k],a[k],j===4);
    }
  }
  for(const end of [0,n-1]){
    const ring=rings[end];
    const center={x:0,y:0,z:0,c:ring[2].c};
    for(const p of ring){center.x+=p.x/ring.length;center.y+=p.y/ring.length;center.z+=p.z/ring.length;}
    for(let j=0;j<ring.length;j++){
      const a=ring[j],b=ring[(j+1)%ring.length];
      if(end)face(center,b,a);else face(center,a,b);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(vertices.length*2/3),2));
  g.computeVertexNormals();
  if(measured)g.userData.sandstone=finish;
  const x=(first[0]+last[0])/2,z=outline[Math.floor(n/2)].z;
  g.computeBoundingBox();
  return {geometry:g,mark:{kind:'outcrop',x,z,width,depth,height,top,outline,tracks,box,rim,heel,bounds:g.boundingBox,
    observed:true,faces:vertices.length/9}};
}
