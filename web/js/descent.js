// Trace a way down from the cairn to the actual fitted low road. All
// coordinates are on the walking mesh after objects have been seated.
// A route must also fit the grade and body checks between grid nodes.
import {Vector3,MathUtils} from 'three';
const {clamp,lerp}=MathUtils;
const broad={radius:.89,height:2.82,step:.055},narrow={radius:.64,height:1.6,step:.055};
const sample=new Vector3();

export function descent(ridge,paths,collision,at,half,report){
  const {sign,shelf}=ridge;
  if(!shelf || ridge.lanes.some(l=>l.z>5))return;
  const z0=shelf.path(shelf.from),top=ridge.center(z0);
  if(!paths.open(ridge.name,z0))return;
  const clear=(x,z,shape)=>{
    report.samples++;
    return !collision.occupied(sample.set(x,at(x,z),z),shape);
  };
  // Keep the destination on the lower contour, even if a shed or a
  // cluster of video trees leaves only one approach to the junction.
  for(const shape of [broad,narrow])for(const exit of [z0,z0+.92,z0-1.28]){
    if(!paths.open(sign<0?'west':'east',exit))continue;
    const bottom=paths.side(sign,exit),run=bottom-top;
    if(Math.abs(run)<4 || !clear(bottom,exit,shape))continue;
    const n=Math.ceil(Math.abs(run)/.54),step=run/n;
    let prev=[{x:top,z:z0,y:at(top,z0),cost:0,d:0}];
    for(let j=1;j<=n && prev.length;j++){
      const x=top+j*step,layer=[],end=j===n;
      const mid=lerp(z0,exit,j/n);
      for(let i=end?0:-9;i<=(end?0:9);i++){
        const z=mid+.32*i;
        if(z<4.65 || z>half-1.22 || !clear(x,z,shape))continue;
        const y=at(x,z);
        let best;
        for(const node of prev){
          const d=z-node.z;
          if(Math.abs(d)>.78)continue;
          const dy=y-node.y,grade=Math.abs(dy)/Math.hypot(step,d);
          if(grade>.78)continue;
          const cost=node.cost+d*d+.9*(d-node.d)**2+.003*i*i+
            5*Math.max(0,dy)+3*Math.max(0,grade-.37)**2;
          if(!best || cost<best.cost)best={x,y,z,cost,d,parent:node};
        }
        if(best)layer.push(best);
      }
      prev=layer;
    }
    if(!prev.length)continue;
    const nodes=[];
    for(let p=prev[0];p;p=p.parent)nodes.push(p.z);
    nodes.reverse();
    // Smooth just the bends. If a corner is tight, retain the tested
    // polyline instead of smoothing through a trunk or the foot of a rock.
    for(const weight of [.24,0]){
      const z=nodes.map((v,j)=>!j||j===n?v:v+weight*(nodes[j-1]+nodes[j+1]-2*v));
      const center=x=>{
        const t=clamp((x-top)/step,0,n),i=Math.min(n-1,Math.floor(t));
        return lerp(z[i],z[i+1],t-i);
      };
      const gauge=shape===broad?{...broad,radius:.82}:{...narrow,radius:.575};
      let valid=true,grade=0,last;
      for(let j=0;j<=n*8;j++){
        const x=top+step*j/8,q=center(x),y=at(x,q);
        if(!clear(x,q,gauge)){valid=false;break;}
        if(last)grade=Math.max(grade,Math.abs(y-last.y)/Math.hypot(step/8,q-last.q));
        last={q,y};
      }
      if(!valid || grade>.8)continue;
      const from=Math.min(top,bottom),to=Math.max(top,bottom);
      const distance=(x,v)=>{
        const u=clamp(x,from,to);
        return Math.hypot(x-u,v-center(u));
      };
      const route=stations(bottom,top,shelf,center,at);
      return {top,bottom,from,to,center,distance,wide:shape===broad,grade,route};
    }
  }
}

// Station distances include the vertical change. Use one polyline for
// both the turn ahead on the compass and the rest of the climb on the map.
function stations(bottom,top,shelf,center,at){
  const line=[],sign=Math.sign(top);
  function add(x,z){
    const y=at(x,z),p=line.at(-1);
    const arc=p?p.arc+Math.hypot(x-p.x,y-p.y,z-p.z):0;
    line.push({x,z,arc,y});
  }
  const n=Math.ceil(Math.abs(top-bottom)*6);
  for(let i=0;i<=n;i++){
    const x=lerp(bottom,top,i/n);
    add(x,center(x));
  }
  for(let j=1;j<=16;j++){
    const u=lerp(Math.abs(top),(shelf.from+shelf.to)/2,j/16);
    add(sign*u,shelf.path(u));
  }
  return line;
}

export function descentHint(terrain,x,z,side){
  if(!side || z<4.08 || Math.abs(x)<6.6 || Math.abs(x)>23.64)return;
  const d=terrain.paths.heights.flank(x).descent;
  if(!d)return;
  const line=d.route,up=side===Math.sign(d.top),step=up?1:-1;
  let i=0,best=1.22;
  for(let j=0;j<line.length;j++){
    const delta=(x-line[j].x)**2+(z-line[j].z)**2;
    if(delta<best){best=delta;i=j;}
  }
  if(best>=1.22)return;
  const end=up?line.length-1:0;
  const distance=Math.abs(line[end].arc-line[i].arc);
  if(distance<.72)return;
  let j=i;
  while(j!==end && Math.abs(line[j].arc-line[i].arc)<1.94)j+=step;
  const next=line[j];
  return {x:next.x,z:next.z,distance,angle:Math.atan2(next.z-z,next.x-x)*180/Math.PI,
    label:up?'오르막':'내리막',destination:up?'돌탑 뒷길':'골짜기 입구',line,i,end,step};
}
