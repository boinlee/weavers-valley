// The same vertices supply the visible ground and foot heights. Local Z runs
// from +12 to -12. Neighbours share the boundary row, including its colours.
import * as THREE from 'three';
import {prepareRidge} from './ridgeline.js';
import { rearLane } from './yardview.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {sandstone,finishStone} from './sandstone.js';
import {bridgePath,bridgeDeck,stoneCrossing,gorge} from './causeway.js';
import {grainFor,mapBeam,finishSolids,finishDeck} from './grain.js';
import {districtPaths,growWalk,timberWalk} from './habitat.js';
import { formation, archPath } from './extension.js';
import {summitStone} from './summitstone.js';
import { hoodoos, hoodooPath, lookout, lookoutRoutes } from './hoodoos.js';
import {icePass,iceColumns,shelfHeight} from './icepass.js';
import {ridgeStone,traverseX} from './ridgeway.js';
import { wayposts } from './waypost.js';
import { winterCrag } from './frostline.js';
import { daylight } from './daylight.js';
import {planGates, installGates} from './yardgate.js';
import { Collision } from './physics.js';
import {seatBed,bedTriangles} from './stonebed.js';
import { outcropMesh, seatOutcrops, stoneSurvey } from './outcrop.js';
import { frostStone, iceFoot } from './froststone.js';
import { fitIce, winterSprig, iceMaterial } from './ice.js';
import { prepareWireFence, wireOpening, seatFence } from './fencerow.js';
import { makeShed, shedLayout, boardFence, yardGround } from './yard.js';
import { fitPathSteps } from './pathcheck.js';
import { fitSwing, buildSwing, SwingSeat } from './swing.js';
import { boardFrame, plankMesh, timberFinish } from './planks.js';
import { cycleLayout, buildCycle } from './tricycle.js';
import { highlands, stoneArch, saddle, saddlePath, notchTrack } from './highlands.js';
import {structureRanges} from './structures.js';
import {treeSurvey} from './canopy.js';
import { groveBank, groveRoute, hillsideHeight, growTree, extendGrove } from './grove.js';

export const LENGTH = 24, HALF = LENGTH/2, LIMIT = 24.25, SPAN = 2*saddle;
const WIDTH = 32, RES = 4, N = WIDTH*RES*2+1, ROWS = LENGTH*RES+1;
export const gridStep=1/RES;
// A uniform quarter metre grid under the player and camera. Stretch only
// the last twelve columns to continue the ground out to the fog line.
const gridX=u=>Math.abs(u)<=saddle ? u : Math.sign(u)*(saddle+8*(Math.abs(u)-saddle));
const column=x=>Math.abs(x)<=saddle ? x : Math.sign(x)*(saddle+(Math.abs(x)-saddle)/8);
const {clamp, smoothstep: smooth, lerp} = THREE.MathUtils;
const V = THREE.Vector3, C = THREE.Color, up = new V(0,1,0);
// At 1.6 m scale the hood extends 35 cm in front of the walker. Its
// centre bobs around 96 cm. Only use this wider shape by a low board.
const hood={radius:.362,step:.56,height:1.37};
const rgb = a => new C().setRGB(...a.map(x => x / 255), THREE.SRGBColorSpace);
const palettes = {
  dune:   [0xc48d63,0xe1b286,0xc29951,0x976854,0x744833,0x697b49],
  snow:   [0xc9dce2,0xe1e7e2,0x9abaad,0x728394,0x654739,0x426b68],
  garden: [0x809151,0xc19b71,0xa0ad4e,0x827765,0x9a5a42,0x466b42],
  meadow: [0x91ab57,0xd0a06d,0xb1b956,0x807969,0x89553e,0x407353]
};
// Each connection meets its neighbour at the same position and tangent.
// Inside a place, the two contour paths bend in different directions.
// Keep a straight walking strip beside the curves as well as the bends.
function pathLayout(data,shed){
  const phase=2*Math.PI*((data.seed>>>7)%4093)/4093;
  const reach=8.85;
  const obstacles=[...(data.grove||[]),...(data.rail?.anchors||[])];
  const side=(sign,z)=>{
    const a=phase*sign+sign*1.9;
    let value=reach+.58*Math.sin(z*.38+a)+.25*Math.sin(z*.71-.5*a);
    for(const tree of obstacles){
      if(tree.x*sign<6.6)continue;
      const weight=1-smooth(Math.abs(tree.z-z),.4,2.7);
      value+=Math.max(0,tree.x*sign+1.12-value)*weight;
    }
    return sign*lerp(reach,value,1-smooth(Math.abs(z),7,11.8));
  };
  const cross=x=>2.48+.216*Math.sin(.79*x+phase)+.091*Math.cos(x*1.32-phase);
  const trunk=z=>-.48-.21*Math.sin(z*Math.PI/6);
  const heights=highlands(data,phase,shed);
  const woods=groveRoute(data.grove);
  const paths={side,cross,trunk,phase,reach,left:-reach,right:reach,heights,woods,open:()=>true};
  if(data.generated?.hoodoo)paths.lookout=lookout(data.generated.hoodoo,data.seed,paths);
  if(data.generated?.district)paths.district=districtPaths(data.generated.district,paths);
  const distance=(x,z)=>Math.min(
    heights.distance(x,z,paths.open),
    paths.arch ? .32+paths.arch.distance(x,z) : Infinity,
    paths.bridge ? .24+paths.bridge.distance(x,z) : Infinity,
    paths.ice ? .28+paths.ice.distance(x,z) : Infinity,
    paths.lookout ? .28+paths.lookout.distance(x,z) : Infinity,
    paths.hoodoo ? .26+paths.hoodoo.distance(x,z) : Infinity,
    paths.district ? .18+paths.district.distance(x,z) : Infinity,
    woods?.center && z>=woods.back && z<=woods.front && paths.open('woods',z)
      ? .34+Math.abs(x-woods.center(z)):Infinity,
    woods?.cross && x>=woods.from && x<=woods.to && paths.open('woodsBack',x)
      ? .34+Math.abs(z-woods.cross(x)):Infinity,
    paths.porch && z>=paths.porch.from && z<=paths.porch.to && paths.open('porch',z)
      ? .3+Math.abs(x-paths.porch.center(z)):Infinity,
    paths.alley ? .39+paths.alley.distance(x,z) : Infinity,
    paths.open('trunk',z)?Math.abs(x-paths.trunk(z)):Infinity,
    paths.open(x<0?'west':'east',z) ? .16+Math.abs(x-paths.side(x<0?-1:1,z)):Infinity,
    paths.open('cross',x) ? .18+Math.hypot(z-paths.cross(x),Math.max(0,paths.left-x,x-paths.right)):Infinity);
  const margin=(x,z)=>Math.min(distance(x,z)-.16,Math.abs(Math.abs(x)-reach),
    Math.hypot(z-2.53,Math.max(0,Math.abs(x)-reach)));
  return Object.assign(paths,{distance,margin});
}

function outcrop(seed,rocky){
  const geo=new THREE.DodecahedronGeometry(1),v=geo.attributes.position;
  const phase=(seed%167)*.03761;
  for(let i=0;i<v.count;i++){
    const x=v.getX(i),y=v.getY(i),z=v.getZ(i);
    // Evaluate a single function at coincident corners to keep the rock
    // closed while retaining the creases of its individual faces.
    const k=.96+.11*Math.sin(3.7*x-5.3*y+2.6*z+phase);
    const top=Math.max(0,y);
    v.setXYZ(i,x*k+.12*y*Math.sin(phase),y*(1-.18*top)+.07*x*Math.cos(phase),
      z*k+(rocky?.17:.07)*y*Math.cos(phase));
  }
  geo.computeVertexNormals();
  return geo;
}

const unit = c => new THREE.Float32BufferAttribute(c,3);
const square = a => a*a;

// Keep the observed outer posts in camera coordinates. Open the centre for
// walking and fill missing intervals using the nearest measured bearings.
function fenceLayout(data,sign){
  const anchors=data.rail?.anchors;
  if(!anchors?.length){
    const seen=data.posts.filter(([x,z])=>x*sign>1.75 && Math.abs(x)<5 && z<-.9 && z>-7.8);
    const start=seen.sort((a,b)=>Math.abs(a[0])-Math.abs(b[0]))[0];
    const x0=start?.[0] ?? sign*2.4, z0=start?.[1] ?? -4.95;
    const far=seen.find(([x])=>Math.abs(x-x0)>.62);
    const gradient=far ? clamp((far[1]-z0)/Math.abs(far[0]-x0),-.41,.41) : .12*sign;
    return Array.from({length:5},(_,i)=>({x:x0+sign*i*1.14,z:z0+i*1.14*gradient+.035*Math.sin(i),
      observed:!!start && i===0}));
  }
  const side=anchors.filter(p=>p.x*sign>1.75 && p.x*sign<=7.2)
    .sort((a,b)=>sign*(a.x-b.x)).map(p=>({...p,observed:true,height:clamp(p.height,.78,1.72)}));
  const fill=x=>{
    const nearest=[...anchors].sort((a,b)=>Math.abs(a.x-x)-Math.abs(b.x-x))[0];
    return {x,z:nearest.z,height:clamp(nearest.height,.95,1.45)};
  };
  if(!side.length || Math.abs(side[0].x)>2.85)side.unshift(fill(sign*2.08));
  if(Math.abs(side.at(-1).x)<5.8)side.push(fill(sign*6.46));
  const row=[side[0]];
  for(const next of side.slice(1)){
    const prev=row.at(-1);
    const spans=Math.ceil(Math.hypot(next.x-prev.x,next.z-prev.z)/1.58);
    for(let n=1;n<spans;n++){
      const t=n/spans;
      row.push({x:lerp(prev.x,next.x,t),z:lerp(prev.z,next.z,t),height:lerp(prev.height,next.height,t)});
    }
    row.push(next);
  }
  return row;
}

function survey(data) {
  // Reproject neighbouring samples with greater weight for tracks supported
  // by all selected frames. Mute isolated points and limit slopes at holes.
  const weight = new Float32Array(N*ROWS), height = weight.slice();
  const red = weight.slice(), green = weight.slice(), blue = weight.slice();
  for (const [i,j,mm,r,g,b,stable] of data.survey) {
    if(stable===5)continue; // The deck is already an exact, separate plane.
    const u = (i/3+WIDTH)*RES, v = (j/3+HALF)*RES;
    for(let y=Math.max(0,Math.ceil(v-4));y<=Math.min(ROWS-1,v+4);y++) {
      for(let x=Math.max(0,Math.ceil(u-4));x<=Math.min(N-1,u+4);x++) {
        const a=(stable ? 1 : .43)*Math.exp(-.32*(square(u-x)+square(v-y))), k=x+y*N;
        weight[k]+=a; height[k]+=a*mm/1000;
        red[k]+=r*a; green[k]+=g*a; blue[k]+=b*a;
      }
    }
  }
  return {weight,height,red,green,blue};
}

// Only the far edge and visible interval are observed. Extend the near end
// underneath the camera. Snap the footprint to the shared ground grid.
function deckLayout(d){
  if(!d)return null;
  const snap=v=>Math.round(v*RES)/RES;
  const half=snap(clamp(d.halfWidth,1.5,4.25)), start=snap(clamp(d.far,-7.25,-.75));
  const end=snap(Math.max(1.75,d.near+.65)), y=.09;
  const count=Math.round(2*half/clamp(d.pitch,.16,.6));
  return {half,start,end,y,count,pitch:2*half/count,color:rgb(d.rgb),
    distance:(x,z)=>Math.max(Math.abs(x)-half,start-z,z-end)};
}

// One similarity from the level camera into this tile. If a narrow lane,
// an overlapping prop or a steep bank would require moving a single piece,
// reject the whole registration and keep the independent layouts.
function fitCourtyard(data){
  const survey=data.courtyard, boards=data.deck;
  if(!survey || !boards || !data.panels || !data.swing?.truss || data.rail)return null;
  const {deck:near,fence:far}=survey;
  const start=-2, maxScale=(HALF-1.75+start)/(far.depth-near.depth);
  if(!(maxScale>0 && near.depth>0 && near.depth<1 && far.depth>1))return null;
  const swing=fitSwing(data.swing.truss,{start},rgb(data.swing.rgb),{maxScale,deck:near});
  if(!swing)return null;
  const unit=swing.scale,originZ=start+unit*near.depth;
  const fenceZ=originZ-unit*far.depth,fenceY=.028+unit*far.rise,fenceHeight=unit*far.height;
  const deckY=.028+unit*near.rise;
  if(Math.abs(fenceY)>.46 || deckY<-.12 || deckY>.45 || fenceHeight<1.18 || fenceHeight>2.28)return null;
  const half=near.span*unit*.5;
  // Extend the camera-side boards under the player. Only the far edge
  // and the width visible at that edge are constrained by the footage.
  const deck=deckLayout({...boards,far:start,near:0,halfWidth:Math.max(2.75,half),
    pitch:boards.pitch*half/boards.halfWidth});
  deck.y=deckY;
  const court={unit,originZ,fenceZ,fenceY,fenceHeight,seams:far.seams,shift:start-boards.far,cycle:survey.cycle};
  // Scale the companion and its nearby dish together. Retain the prior
  // footprint for both if either contact cannot be confirmed.
  if(survey.subject && (!data.bowl || survey.bowl)){
    court.subject={scale:survey.subject.scale*unit,pitch:data.swing.truss.pitch};
    const b=survey.bowl;
    if(b) court.bowl={x:b.x*unit,z:originZ-b.depth*unit,radius:b.radius*unit,height:b.height*unit};
  }
  return {deck,swing,court};
}

// The fixed camera supplies bearings, not a stereo baseline. A level
// footing fixes the near depth. Extend the far bank until it meets the
// fence rays, leaving a walkable strip in front of the next terrain cell.
function fitPlayground(data,board,deck){
  const site=data.playground;
  if(!board || !site || site.method!=='fixedPerspective' || !data.panels ||
     !data.swing?.truss || !site.truss || site.members?.length!==6 || !(site.members[0]?.diameter>0) ||
     !site.members.every(m=>m?.check?.pixel?.length===4 && m.check.shared>=14) ||
     site.fence?.down?.length!==4 || site.truss.pitch!==board.camera.pitch)return;
  const {truss,members,fence}=site,{eye,originZ,fx}=board.camera;
  const depth=(eye-.028)/truss.eye;
  if(!(depth>board.plane.depth+.68 && depth<9 && depth*truss.height<4.4 &&
       Math.abs(truss.cross)<truss.width*.12))return;
  const shape={...truss,legs:data.swing.truss.legs};
  const swing=fitSwing(shape,deck,rgb(data.swing.rgb),{depth,originZ});
  if(!swing)return;
  const [top,upper,lower,foot]=fence.down;
  const unit=Math.min((eye-.028)/foot,originZ+HALF-1.94,2.24/(foot-top));
  const fenceZ=originZ-unit,fenceY=eye-unit*foot,fenceHeight=unit*(foot-top);
  const back=swing.z-Math.abs(Math.sin(swing.angle))*swing.half-Math.abs(Math.cos(swing.angle))*swing.side;
  if(!(foot>lower && lower>upper && upper>top && back-fenceZ>1.42 && fenceHeight>1.25 &&
       Math.abs(fenceY)<.51 && unit*foot>(eye-.028)*.62 && fence.seams?.length>=5))return;
  swing.members=members;
  swing.radius=clamp(members[0].diameter*.5*depth/fx,.042,.069);
  const levels=[(foot-lower)/(foot-top),(foot-upper)/(foot-top)];
  return {swing,wall:{unit,fenceZ,fenceY,fenceHeight,levels,seams:fence.seams,
    finishes:fence.colors,projectU:x=>board.camera.width/2+fx*x/
      (Math.cos(truss.pitch)*unit+Math.sin(truss.pitch)*(eye-fenceY-fenceHeight*.5))}};
}

const gate=1.6, fenceEnd=6.8;
function fenceReach(court,sign){
  return court.passage?.side===sign ? court.passage.end : fenceEnd;
}
function panelLayout(court,sign){
  // Measured vertical lines are board seams. We build supports on
  // selected seams, omit those in the passage and extend the two ends.
  const line=[{x:sign*gate}], z=court.fenceZ, limit=fenceReach(court,sign);
  const seams=court.seams.map(s=>({x:s.x*court.unit,u:s.u})).sort((a,b)=>sign*(a.x-b.x));
  for(const seam of seams){
    if(sign*(seam.x-line.at(-1).x)>.49 && sign*seam.x<limit-.49)line.push(seam);
  }
  line.push(seams.find(s=>sign*s.x===limit)??{x:sign*limit});
  const posts=[{...line[0],z}];
  for(const end of line.slice(1)){
    const a=posts.at(-1).x, n=Math.ceil(Math.abs(end.x-a)/1.6);
    for(let j=1;j<n;j++)posts.push({x:lerp(a,end.x,j/n),z});
    posts.push({...end,z});
  }
  return posts;
}

// Prefer a fitted truss. With only two visible shafts on one side,
// estimate the opposite feet by symmetry.
function swingLayout(observation,deck) {
  if(!observation)return null;
  const measured=fitSwing(observation.truss,deck,rgb(observation.rgb));
  if(measured)return measured;
  const [near,far]=observation.supports, sign=Math.sign(near.bearing);
  const depth=clamp(near.depth,Math.min(6.9,3.2-(deck?.start??-1.6)),6.9);
  const span=clamp(((far.depth-near.depth)/near.depth)*depth,2.2,2.85);
  const slope=clamp((far.bearing*(depth+span)-near.bearing*depth)/span,-.36,.36);
  const scale=1/Math.hypot(slope,1);
  const dx=slope*scale,dz=-scale;
  const half=span/2, height=clamp(2.3+Math.abs(near.slope)*.85,2.38,2.83);
  const side=clamp(height*(Math.abs(near.slope)+Math.abs(far.slope))*.55,.79,1.08);
  const z=2-depth+dz*half+dx*side*sign;
  let x=near.bearing*depth+dx*half-dz*side*sign;
  const radius=Math.abs(dx)*half-dz*side;
  const gap=deck && deck.start<2-depth+.57 ? deck.half+.55 : 1.8;
  x=sign*clamp(sign*x,gap+radius,7.75-radius);
  const offset=(a,b)=>({x:x+dx*a-dz*b,z:z+dz*a+dx*b});
  const distance=(u,v)=>Math.max(Math.abs((u-x)*dx+(v-z)*dz)-half,Math.abs((v-z)*dx-(u-x)*dz)-side);
  return {x,z,height,half,side,offset,distance,angle:Math.atan2(-dz,dx),color:rgb(observation.rgb)};
}

// Replace the footprint's triangles with board tops. The narrow joins are
// flush and darker. Both boot queries and raycasts see the same plane.
function deckGeometry(deck,vertices,colors,index){
  const {half,start,end,y,count,pitch,color}=deck;
  const n=Math.ceil((end-start)*5);
  const grain=[0,.025,.08,.21,.27,.52,.67,.86,.97,1];
  for(let board=0;board<count;board++){
    const tint=color.clone().lerp(new C(0xc98652),.31).multiplyScalar(.84+.24*Math.sin(26*board+.4));
    const base=vertices.length/3;
    for(let j=0;j<=n;j++){
      const z=lerp(start,end,j/n);
      for(let i=0;i<grain.length;i++){
        const u=grain[i], offset=(i>1 && i<grain.length-2) ? .017*Math.sin(2*z+board+i) : 0;
        vertices.push(-half+pitch*(board+u+offset),y,z);
        const k=i===0||i===grain.length-1 ? .21 : .99+.063*Math.cos(i*17+board*5+z*1.1);
        colors.push(tint.r*k,tint.g*k,tint.b*k);
        if(j<n && i<grain.length-1){
          const a=base+j*grain.length+i,b=a+grain.length;
          index.push(a,b,a+1,a+1,b,b+1);
        }
      }
    }
  }
}

// The end of one patch and the start of the next share a low pass. The
// walking line stays shallow while the flanks rise into asymmetrical banks.
// q is signed distance from the boundary in the same direction on both tiles.
function passHeight(x,q){
  const bank=smooth(Math.abs(x+.55),.7,5.9);
  const crest=.34+.046*Math.sin(.83*x)+bank*(.68+.21*Math.sin(.72*x+.3));
  return crest+.061*Math.sin(.94*q+.45*x)+bank*.087*Math.sin(.72*q-.57*x);
}

// A depth discontinuity at the edge of the foreground can produce a near
// vertical triangle in the floor. Project adjacent samples back to a bounded
// grade. Board tops, swing feet and the shared outside rows are constraints.
function* fairGround(y,fixed){
  const rise=.51/RES;
  function settle(a,b){
    const d=y[b]-y[a], excess=Math.abs(d)-rise;
    if(excess<.00001 || fixed[a] && fixed[b])return 0;
    const correction=Math.sign(d)*excess;
    if(!fixed[a])y[a]+=correction*(fixed[b]?1:.5);
    if(!fixed[b])y[b]-=correction*(fixed[a]?1:.5);
    return excess;
  }
  for(let iter=0;iter<18;iter++){
    let max=0;
    for(let k=0;k<y.length;k++){
      const i=iter%2 ? y.length-1-k : k;
      if(i%N)max=Math.max(max,settle(i-1,i));
      if(i>=N)max=Math.max(max,settle(i-N,i));
    }
    if(max<.00065)break;
    if(iter%3===2)yield 'grade';
  }
}

const BORDER_ROWS=15;

// Fit the gaps between observed patches without making a separate bump
// at each one. Minimise height differences to four neighbours, the local
// stereo estimate and (weakly) the generated bank. Pins remain exact.
function fitLawn(y,fixed,field,samples){
  let left=N,right=0,front=0,back=ROWS;
  for(const [i,j,,,,,code] of samples){
    if(code!==4)continue;
    const x=(i/3+WIDTH)*RES,z=(j/3+HALF)*RES;
    left=Math.min(left,Math.floor(x)-7);right=Math.max(right,Math.ceil(x)+7);
    back=Math.min(back,Math.floor(z)-7);front=Math.max(front,Math.ceil(z)+7);
  }
  const nodes=[];
  for(let j=Math.max(2,back);j<=Math.min(ROWS-3,front);j++){
    for(let i=left;i<=right;i++){
      const k=i+j*N;
      if(fixed[k])continue;
      const bank=.16, weight=field.weight[k]*4;
      nodes.push({k,bias:bank*y[k]+4*field.height[k],inv:1/(4+bank+weight)});
    }
  }
  for(let iter=0;iter<16;iter++){
    for(let i=0;i<nodes.length;i++){
      const {k,bias,inv}=nodes[iter%2?nodes.length-1-i:i];
      y[k]=(y[k-N]+y[k+N]+y[k-1]+y[k+1]+bias)*inv;
    }
  }
}

// Recolour only the shared bands, once when a neighbour arrives. Read the
// immutable source bands, never the previous blend, so a route can be edited
// or streamed in either order. Heights never change under a moving player.
export function joinGround(a,b){
  if(a.joinedAhead===b.key && b.joinedBehind===a.key)return;
  const start=a.surface.geometry.attributes,end=b.surface.geometry.attributes;
  const offset=(ROWS-1)*N;
  for(let i=0;i<N;i++){
    const x=gridX(i/RES-WIDTH);
    // A four-way corner must receive the same mixture from either
    // side, independent of which Z seam was prepared first.
    const bias=(.91*Math.sin(.59*x)+.53*Math.sin(1.67*x+.2)+.2*Math.cos(3.21*x))*
      (1-smooth(Math.abs(x),24,saddle-.25));
    const normal=new V().fromBufferAttribute(start.normal,N+i)
      .add(new V().fromBufferAttribute(end.normal,offset-N+i)).normalize();
    start.normal.setXYZ(i,normal.x,normal.y,normal.z);
    end.normal.setXYZ(offset+i,normal.x,normal.y,normal.z);
    for(let j=0;j<BORDER_ROWS;j++){
      const u=j/BORDER_ROWS,wave=bias*(1-u*u);
      const left=smooth(wave-j/RES,-BORDER_ROWS/RES,BORDER_ROWS/RES);
      const right=smooth(wave+j/RES,-BORDER_ROWS/RES,BORDER_ROWS/RES);
      const k=3*(j*N+i),l=3*(offset-j*N+i);
      for(let c=0;c<3;c++){
        const m=a.edgeFront[k+c],n=b.edgeBack[b.edgeBack.length-3*N-3*j*N+3*i+c];
        start.color.array[k+c]=lerp(m,n,left);
        end.color.array[l+c]=lerp(m,n,right);
      }
    }
  }
  for(const attr of [start.color,start.normal,end.color,end.normal])attr.needsUpdate=true;
  a.joinedAhead=b.key;b.joinedBehind=a.key;
}

function* ground(data, palette, random, deck, swing, cycle, paths, shed, court, evidence, light) {
  const shading=new Float32Array(N*ROWS),ice=new Float32Array(N*ROWS);
  const bankHeight=groveBank(data.grove);
  const field=survey(evidence), phase=(data.seed%101)*.0622;
  const vertices=[], colors=[], index=[], heights=new Float32Array(N*ROWS);
  const skirt=[];
  const frozen=data.surface==='smooth ice' || /frozen lake/.test(data.place);
  const dry=data.biome==='dune', base=palette[0].clone().lerp(rgb(data.ground),dry?.52:light.turf?0:.13);
  if(bankHeight)base.lerp(rgb(data.ground),.49);
  // All three vertices under a fitted foot must share its plane, even
  // where the feathered deck shoulder overlaps the swing's foundation.
  const apron=swing?.shape ? Math.SQRT2/RES : .12;
  const fixed=new Uint8Array(N*ROWS);
  const a=paths.phase,crestZ=1.68+1.81*Math.sin(a),east=7.24+.59*Math.cos(a*3);
  const west=7.6+.89*Math.sin(a*2),hollowZ=-4.65+2.43*Math.cos(a);
  const wide=3.97+.71*Math.cos(a+1.72);
  const c=new C(), measured=new C();
  for(let j=0,k=0;j<ROWS;j++) for(let i=0;i<N;i++,k++){
    if(i===0 && j%4===0)yield 'ground';
    const x=gridX(i/RES-WIDTH), z=j/RES-HALF, q=z-(z>0?HALF:-HALF);
    const edge=smooth(Math.abs(q),.47,4.32);
    const bend=x+Math.sin(z*.53+phase)*.6;
    const hill=Math.exp(-square((bend-east)/wide)-square((z-crestZ)/5.2))*(1.76+.33*Math.sin(phase));
    const bank=Math.exp(-square((bend+west)/(8.28-wide))-square((z-hollowZ)/4.7))*(1.32+.32*Math.sin(a));
    const knoll=.57*Math.exp(-square((bend+8.65)/3.05)-square((z-6-.91*Math.cos(a))/2.75));
    const ridge=smooth(Math.abs(x),10.5,17)*(2.8+.65*Math.cos(z*Math.PI/4)+.31*Math.sin(x+z*.43+phase)*edge);
    const w=field.weight[k], seen=court?.ground ? smooth(w,0,1.32) : Math.min(.88,w*.38);
    const rolling=(.112*Math.sin(.56*x+.67*z+phase)+.075*Math.cos(z-.29*x)+.037*Math.sin(2*x-.77*z))*smooth(Math.abs(x),.95,4);
    const natural=(rolling+bank+hill+knoll)*(data.generated?.relief??1);
    const lowland=court?.ground ? natural : lerp(natural,w ? field.height[k]/w : 0,seen);
    let y=ridge+(1-edge)*passHeight(x,q)+edge*(lowland+.029*Math.sin(z*1.37+x*.25));
    if(bankHeight)y=bankHeight(x,z,y,edge);
    y=paths.heights.height(x,z,y,edge);
    if(paths.district)y=paths.district.foundation(x,z,y);
    if(data.generated?.crossing)y=gorge(data.generated.crossing,x,z,y);
    if(paths.lookout)y+=paths.lookout.height(x,z);
    if(data.generated?.iceShelf)y+=shelfHeight(data.generated.iceShelf,x,z);
    const shore=frozen ? (1-smooth(Math.abs(x+.55*Math.sin(z*.86)),2.15,4.55))*edge : 0;
    y=lerp(y,-.044+.008*Math.sin(2.6*x+z),shore);
    if(swing && !swing.shape)y=lerp(.028,y,smooth(swing.distance(x,z),apron,1.35));
    if(deck)y=lerp(deck.y,y,smooth(deck.distance(x,z),0,1.65));
    if(swing?.shape)y=lerp(.028,y,smooth(swing.distance(x,z),apron,1.35));
    fixed[k]=j<2 || j>=ROWS-2 || Math.abs(x)>=saddle-.5 || (deck && deck.distance(x,z)<=0) || (swing && swing.distance(x,z)<=apron) ? 1 : 0;
    if(court){
      const end=fenceReach(court,Math.sign(x));
      const d=Math.hypot(z-court.fenceZ,Math.max(0,gate-Math.abs(x),Math.abs(x)-end));
      let blend=smooth(d,.36,1.5);
      for(const leaf of court.gates??[]){
        // Keep the runners level. The outer runner is farther back
        // than the fence and must taper before the two shared rows.
        const reach=Math.min(1.5,HALF-Math.abs(leaf.z)-1/RES);
        const edge=Math.hypot(z-leaf.z,Math.max(0,leaf.lo-x,x-leaf.hi));
        blend=Math.min(blend,smooth(edge,.36,reach));
      }
      y=lerp(court.fenceY,y,blend);
      if(!blend)fixed[k]=1;
    }
    heights[k]=y; vertices.push(x,y,z);
    c.copy(base).lerp(palette[2],.14+.105*Math.sin(1.2*x+.8*z)+.12*Math.cos(.89*z-.5*x));
    if(w) {
      measured.setRGB(field.red[k]/(255*w),field.green[k]/(255*w),field.blue[k]/(255*w),THREE.SRGBColorSpace);
      c.lerp(measured,seen*(dry?.7:.41));
    }
    if(light.turf){
      // Carry the distant strip towards the fence, without projecting
      // foreground actors, shadows or painted paths onto the floor.
      const d=court ? Math.abs(z-court.fenceZ) : Infinity;
      const rim=1-smooth(d,1.1,3.55);
      c.lerp(light.turf,.84).lerp(light.verge,.07+.76*rim);
    }
    // Extra terrain must not advance the existing prop placement seed.
    const grain=Math.abs(x)<=18?random():.5+.5*Math.sin(23.9*x+13.4*z+phase);
    shading[k]=.95+.057*Math.sin(4.36*x+.4*z)+.076*grain;
    if(bankHeight){
      // Filtered skylight around the root line. Preserve footpath
      // visibility and let the real canopy cast the moving contact shadow.
      let shade=0;
      for(const t of data.grove){
        const d=square(x-t.x)+square(z-t.z);
        if(d<4)shade=Math.max(shade,.24*(1-smooth(d,.08,3.8)));
      }
      shading[k]*=1-shade+.043*Math.sin(.62*x+z*2.4);
    }
    ice[k]=shore;
    colors.push(c.r,c.g,c.b);
    if(i<N-1 && j<ROWS-1 && (!deck || deck.distance(x+.5/RES,z+.5/RES)>0))
      (x< -saddle || x>=saddle ? skirt:index).push(k,k+N,k+1,k+1,k+N,k+N+1);
  }
  yield 'foundation';
  if(cycle){
    // A calibrated tyre contact specifies the pad height. Otherwise use
    // the previous local average and keep the existing deck constrained.
    const cells=[];
    // Close to a raised deck, fixing the entire chassis bounding box
    // creates a step at its empty corners. Constrain only the triangles
    // carrying the three tyres and blend the intervening grass.
    const contacts=deck?.first!=null && cycle.fit ?
      [cycle.point(0,0),...cycle.wheels.map(([a,b])=>cycle.point(a,b))] : null;
    let sum=0,count=0;
    for(let k=0;k<heights.length;k++){
      if(fixed[k])continue;
      const x=vertices[k*3],z=vertices[k*3+2];
      if(contacts && (Math.abs(x-cycle.x)>5 || Math.abs(z-cycle.z)>5))continue;
      const d=contacts ? Math.min(...contacts.map(p=>Math.hypot(x-p.x,z-p.z))) : cycle.distance(x,z);
      if(contacts)heights[k]=Math.min(heights[k],cycle.level+.48*Math.max(0,d-Math.SQRT2/RES));
      if(d>1.35)continue;
      cells.push([k,d]);
      if(d<=(contacts ? Math.SQRT2/RES : 0)){sum+=heights[k];count++;}
    }
    if(count)for(const [k,d] of cells){
      const flat=cycle.fit ? Math.SQRT2/RES : .25;
      heights[k]=lerp(cycle.level??sum/count,heights[k],smooth(d,flat,1.35));
      if(d<=flat)fixed[k]=1;
    }
  }
  if(shed){
    // Fit a single earthen floor to the bank. Keep the surrounding hill
    // continuous, including the approach through the open front.
    const level=shed.level??heights[Math.round((shed.z+HALF)*RES)*N+Math.round((shed.x+WIDTH)*RES)];
    const flat=shed.opening ? Math.SQRT2/RES : .31;
    for(let k=0;k<heights.length;k++){
      if(fixed[k])continue;
      const d=shed.distance(vertices[k*3],vertices[k*3+2]);
      if(d>2.05)continue;
      heights[k]=lerp(level,heights[k],smooth(d,flat,2.05));
      if(d<=flat)fixed[k]=1;
    }
  }
  if(court?.ground)fitLawn(heights,fixed,field,evidence.survey);
  const snowPatch=data.vertical && fitIce(data,heights,fixed,{N,rows:ROWS,res:RES,width:WIDTH,half:HALF});
  if(data.rail?.camera)seatFence(data.rail,heights,fixed,
    {N,rows:ROWS,res:RES,width:WIDTH,half:HALF,survey:evidence.stoneOverlap ? evidence.survey : data.survey,snowPatch,
      feet:data.frostStones?.map(s=>iceFoot(s,data.vertical.camera))});
  if(data.outcrops?.length)seatOutcrops(data.outcrops,heights,fixed,{width:WIDTH,half:HALF,res:RES,N,rows:ROWS,survey:evidence.survey,rail:data.rail});
  const bed=seatBed(data,heights,fixed,{N,res:RES,width:WIDTH,half:HALF});
  yield 'grade';
  yield* fairGround(heights,fixed);
  yield 'surface';
  for(let k=0;k<heights.length;k++)vertices[k*3+1]=heights[k];
  const paintBed=bedTriangles(bed,vertices,colors,index);
  if(deck?.first!=null)plankMesh(deck,vertices,colors,index);
  else if(deck)deckGeometry(deck,vertices,colors,index);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',unit(vertices)); g.setAttribute('color',unit(colors));
  g.setIndex(index.concat(skirt));
  yield 'normals';
  g.computeVertexNormals();
  // Retain the long outer skirt for an isolated world only. Normals
  // come from the shared periodic profile on both sides of the cut.
  const normal=g.attributes.normal;
  for(let j=0;j<ROWS;j++)for(const sign of [-1,1]){
    const k=j*N+(WIDTH+sign*saddle)*RES;
    const prev=k+(j===0 ? ROWS-2 : -1)*N,next=k+(j===ROWS-1 ? 2-ROWS : 1)*N;
    const nz=(heights[prev]-heights[next])*RES/2;
    const scale=1/Math.hypot(1,nz);
    normal.setXYZ(k,0,scale,nz*scale);
  }
  g.userData.bodyCount=index.length;
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});
  if(frozen)iceMaterial(mat,data.vertical,light);
  else if(deck?.grooves)timberFinish(mat,deck);
  if(deck)finishDeck(mat,deck,grainFor(data));
  const mesh=new THREE.Mesh(g,mat); mesh.receiveShadow=true; mesh.name='Walking surface';
  // Use the selected triangle, including the diagonal, never bilinear filtering.
  function at(x,z) {
    if(deck?.height && deck.distance(x,z)<=0)return deck.height(x,z);
    const u=clamp((column(x)+WIDTH)*RES,0,N-1), v=clamp((z+HALF)*RES,0,ROWS-1);
    const i=Math.min(N-2, Math.floor(u)), j=Math.min(ROWS-2,Math.floor(v));
    const k=i+j*N, a=u-i, b=v-j;
    return a+b<=1 ? heights[k]*(1-a-b)+heights[k+1]*a+heights[k+N]*b
      : heights[k+1]*(1-b)+heights[k+N]*(1-a)+heights[k+N+1]*(a+b-1);
  }
  // Apply the final route once, after collision fitting. Keep the measured
  // colour samples and the raised deck boards independent of path finding.
  function* paint(){
    const color=g.attributes.color;
    const granite=new C(0x898985),dust=new C(0xe4c593),pass=new C();
    // Only the inner shoulders take colour from this side of the film.
    // At the centre both sides share the same worn track and junctions.
    const shoulders=paths.heights.sides.map(side=>side.ridgeway.profile?.bands.map(b=>rgb(b.color)));
    const shelfColors=paths.heights.sides.map(side=>side.shelf?.rows.map(q=>rgb(q.color)));
    const blue=light.water??new C(0x79bcc7),white=light.snow??new C(0xf0f9ef),frostColor=new C();
    for(let k=0;k<heights.length;k++){
      const x=vertices[3*k],z=vertices[3*k+2];
      if(k%(N*6)===0)yield 'paint';
      const trail=1-smooth(paths.distance(x,z)+.1*Math.sin(3.25*z+1.62*x),.55,1.19);
      c.fromBufferAttribute(color,k).lerp(palette[1],trail*.86).multiplyScalar(shading[k]);
      if(shed){
        const room=1-smooth(shed.distance(x,z),.03,.44);
        const entry=1-smooth(Math.hypot(x-shed.x,z-shed.z-shed.depth-.28),.6,1.66);
        c.lerp(palette[1],Math.max(room,entry)*.89).multiplyScalar(1-.26*room);
      }
      if(paths.lookout){
        const distance=paths.lookout.distance(x,z);
        if(distance<1){
          const grit=.78+.13*Math.cos(11*x-5*z+.85*Math.sin(6*z+3*x));
          c.lerp(dry?palette[2]:blue,(1-smooth(distance,.25,.96))*grit*(dry?.44:.61));
        }
      }
      if(paths.ice){
        const distance=paths.ice.distance(x,z);
        if(distance<1){
          const packed=1-smooth(distance,.24,.85);
          const grain=.89+.11*Math.cos(8*x-3*z+1.4*Math.sin(2*x+4*z));
          c.lerp(blue,.74*packed*grain).lerp(white,.08*packed);
        }
      }
      if(ice[k]){
        const frost=smooth(.49*Math.cos(.93*x+1.8*z)+.29*Math.sin(3.6*x-.93*z)+.1*Math.cos(7*x+4*z),.43,.76);
        c.lerp(frostColor.copy(blue).lerp(white,frost*.86),ice[k]*.94);
      }
      const measuredIce=snowPatch?.get(k);
      if(measuredIce)c.lerp(measuredIce.rgb,.74*measuredIce.alpha);
      if(Math.abs(x)>23){
        const trail=paths.heights.flank(x).ridgeway;
        const path=1-smooth(Math.min(Math.abs(z-saddlePath(x)),trail.distance(Math.abs(x),z)),.46,1.12);
        const rock=.92+.085*Math.sin(22*z*Math.PI/12+Math.abs(x)*2.5)+.09*Math.cos(12*z*Math.PI/12);
        const u=Math.abs(x),gap=Math.abs(saddle-u),wear=notchTrack(u,z);
        const samples=shoulders[+(x>0)];
        const bank=smooth(gap,.27,1.45)*(1-smooth(gap,3.45,5.94));
        pass.copy(granite);
        if(samples && bank>0){
          const stripe=clamp(2+1.71*Math.sin(.64*z+.9*u)+.21*Math.sin(1.6*z-u),0,4);
          const j=Math.min(3,Math.floor(stripe));
          measured.lerpColors(samples[j],samples[j+1],stripe-j);
          pass.lerp(measured,.57*bank);
        }
        const patina=.87+.065*Math.sin(7.33*z+gap*5)+.058*Math.cos(9*z-2.31*gap);
        pass.lerp(dust,Math.max(path,wear*patina)).multiplyScalar(rock);
        c.lerp(pass,smooth(Math.abs(x),23,saddle-.35));
      }
      if(z>5 && z<11.56 && Math.abs(x)>18.7 && Math.abs(x)<25){
        const u=Math.abs(x),shelf=paths.heights.flank(x).shelf;
        if(shelf && u>shelf.from && u<shelf.to){
          const tones=shelfColors[+(x>0)],t=shelf.at(u),i=Math.min(tones.length-2,Math.floor(t));
          const d=shelf.distance(u,z),rise=shelf.rise(u,z);
          measured.lerpColors(tones[i],tones[i+1],t-i);
          const layer=.92+.08*Math.cos(28*heights[k]+1.6*x+2.3*z);
          c.lerp(measured,.51*Math.min(1,rise*1.6)*smooth(d,.42,1.14)).multiplyScalar(lerp(1,layer,Math.min(1,rise)));
        }
      }
      color.setXYZ(k,c.r,c.g,c.b);
    }
    paintBed?.(color);
  }
  return {mesh,at,paint,bed};
}

// Approximate a round foreground prop in its measured colour. The stem and
// leaf share the rolling mesh, so the angular displacement is visible.
function makeFruit(data) {
  const pieces=[];
  function piece(geometry,color){
    if(geometry.index)geometry=geometry.toNonIndexed();
    const colors=new Float32Array(geometry.attributes.position.count*3);
    for(let i=0;i<colors.length;i+=3)color.toArray(colors,i);
    geometry.setAttribute('color',unit(colors));pieces.push(geometry);
  }
  const body=new THREE.IcosahedronGeometry(1,3),p=body.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i),y=p.getY(i),r=1+.115*y;
    p.setXYZ(i,x*r,y-.17*Math.exp(-14*(x*x+z*z))*Math.max(0,y),z*r);
  }
  body.computeVertexNormals();
  piece(body,rgb(data.tint));
  piece(new THREE.CylinderGeometry(.042,.062,.51,7).rotateZ(-.24).translate(.04,1.02,0),new C(0x623f26));
  piece(new THREE.IcosahedronGeometry(1,1).scale(.32,.054,.16).rotateZ(.32).translate(.32,1.18,0),new C(0x719737));
  const fruit=new THREE.Mesh(mergeGeometries(pieces),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.54}));
  pieces.forEach(g=>g.dispose());
  fruit.castShadow=fruit.receiveShadow=true;
  fruit.scale.setScalar(data.radius);fruit.name='Rolling fruit';
  return fruit;
}

// When the lens is inside a dense crown even a clear ray to the trunk can
// leave the whole screen green. Fade only the intersecting clusters, with a
// multisampled edge. Keep trunk collisions and cast shadows intact.
function foliageMaterial(vision){
  const mat=new THREE.MeshLambertMaterial({flatShading:true});
  mat.alphaToCoverage=true;
  mat.onBeforeCompile=shader=>{
    shader.uniforms.walkFocus=vision.player;
    shader.uniforms.walkFriend=vision.friend;
    shader.vertexShader=`
      uniform vec4 walkFocus,walkFriend;
      attribute vec4 branchAnchor;
      varying float leafCoverage;
      float visibility(vec3 center,float radius,vec4 anchor){
        vec3 view=anchor.xyz-cameraPosition;
        float t=clamp(dot(center-cameraPosition,view)/max(.0001,dot(view,view)),0.,1.);
        float gap=distance(center,cameraPosition+t*view)-radius;
        float width=mix(.47,anchor.w,t);
        return smoothstep(width,width+.31,gap);
      }
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 center=(modelMatrix*instanceMatrix[3]).xyz;
      float width=max(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz));
      float radius=max(width,.54*length(instanceMatrix[1].xyz));
      // Keep the small sunlit growth attached while the larger
      // leaf mass fades between the camera and the walker.
      if(branchAnchor.w>0.){
        center=(modelMatrix*vec4(branchAnchor.xyz,1.)).xyz;
        radius=branchAnchor.w;
      }
      leafCoverage=visibility(center,radius,walkFocus);
      if(walkFriend.w>0.)leafCoverage=min(leafCoverage,visibility(center,radius,walkFriend));
    `);
    shader.fragmentShader='varying float leafCoverage;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      #include <opaque_fragment>
      if(leafCoverage<.01)discard;
      gl_FragColor.a=leafCoverage;
    `);
  };
  return mat;
}

// Millimetre positions, triangle indices and sRGB samples. Keep the geometry
// in object space for its collision tree, independent of the streaming tile.
function objectGeometry({vertices:n,faces:f,data}){
  if(!Number.isInteger(n)||!Number.isInteger(f)||n<3||n>4096||f<1||f>8192||
     typeof data!=='string'||data.length>120000)return null;
  let raw;
  try{raw=Uint8Array.from(atob(data),c=>c.charCodeAt(0));}catch{return null;}
  if(raw.length!==9*n+6*f)return null;
  const xyz=Float32Array.from(new Int16Array(raw.buffer,0,3*n),v=>v*.001);
  const triangles=new Uint16Array(raw.buffer,6*n,3*f);
  if(triangles.some(i=>i>=n))return null;
  const color=new C(),colors=new Float32Array(n*3);
  for(let k=0;k<colors.length;k+=3){
    const i=6*(n+f)+k;
    color.setRGB(raw[i]/255,raw[i+1]/255,raw[i+2]/255,THREE.SRGBColorSpace).toArray(colors,k);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',unit(xyz));g.setAttribute('color',unit(colors));
  g.setIndex(new THREE.BufferAttribute(triangles,1));g.computeVertexNormals();
  return g;
}

// Bind the small source crop to the observed front. A signed depth weight
// softens the transition to the generated colours at the sides and back.
function objectMaterial(g,{uv,texture}){
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.91});
  if(!uv || !texture || texture.length>250000)return mat;
  const p=g.attributes.position,coords=new Float32Array(2*p.count);
  for(let i=0;i<p.count;i++){
    coords[2*i]=p.getX(i)/uv[0]+.5;coords[2*i+1]=p.getY(i)/uv[1]+uv[2];
  }
  g.setAttribute('uv',new THREE.BufferAttribute(coords,2));
  let disposed=false;
  mat.addEventListener('dispose',()=>{disposed=true;mat.map?.dispose();});
  new THREE.TextureLoader().load('data:image/webp;base64,'+texture,map=>{
    if(disposed){map.dispose();return;}
    map.colorSpace=THREE.SRGBColorSpace;
    mat.map=map;
    mat.needsUpdate=true;
  });
  mat.onBeforeCompile=shader=>{
    if(!mat.map)return;
    shader.vertexShader='varying float frontZ;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n frontZ=position.z;');
    shader.fragmentShader='varying float frontZ;\n'+shader.fragmentShader.replace('#include <map_fragment>','')
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(map,vMapUv).rgb,smoothstep(.005,.061,frontZ));
      `);
  };
  return mat;
}

// Bind vertices once. Each horizontal section includes the unseen back as
// well as the textured front. A failed or incomplete fit uses the older bend.
function bindProfile(item,profile){
  const {levels,poses}=profile||{};
  if(!Array.isArray(levels)||levels.length<3||levels.length>12||
     levels.some((v,i)=>!Number.isFinite(v)||v<=0||v>1||(i&&v<=levels[i-1]))||
     !Array.isArray(poses)||poses.length<3||poses.length>49)return;
  const size=2*levels.length;
  for(let j=0;j<poses.length;j++){
    const row=poses[j];
    if(!Array.isArray(row)||row.length!==size+1||!row.every(Number.isFinite)||
       (j?row[0]<=poses[j-1][0]:row[0]!==0)||row[1]!==0||row[2]!==0)return;
    for(let k=1;k<levels.length;k++){
      const span=item.h*(levels[k]-levels[k-1]);
      if(Math.abs(row[2*k+2]-row[2*k])>.6*span||Math.abs(row[2*k+1]-row[2*k-1])>.72*span)return;
    }
  }
  const band=new Uint8Array(item.weights.length),mix=new Float32Array(band.length);
  for(let i=0;i<band.length;i++){
    const u=item.rest[3*i+1]/item.h;
    let j=1;
    while(j<levels.length-1&&u>levels[j])j++;
    band[i]=2*(j-1);
    mix[i]=smooth(u,levels[j-1],levels[j]);
  }
  // Monotone Hermite interpolation preserves brief pauses and keeps each
  // component between observations. Stop at both ends of the reverse loop.
  const slopes=poses.map((row,i)=>{
    const out=new Float32Array(size),a=poses[i-1],b=poses[i+1];
    if(a&&b)for(let k=0;k<size;k++){
      const l=(row[k+1]-a[k+1])/(row[0]-a[0]),r=(b[k+1]-row[k+1])/(b[0]-row[0]);
      if(l*r>0)out[k]=2*l*r/(l+r);
    }
    return out;
  });
  item.frames=poses;
  item.profile={band,mix,slopes,current:new Float32Array(size),next:new Float32Array(size)};
}

function poseAt(item,j,frame){
  const {slopes,current,next}=item.profile;
  const a=item.frames[j-1],b=item.frames[j],span=b[0]-a[0],t=(frame-a[0])/span;
  const s=t*t*(3-2*t),v=t*(1-t)*span;
  let change=0;
  for(let i=0;i<next.length;i++){
    next[i]=lerp(a[i+1],b[i+1],s)+v*((1-t)*slopes[j-1][i]-t*slopes[j][i]);
    change=Math.max(change,Math.abs(next[i]-current[i]));
  }
  return change>.00025;
}

export function applyPropPose(item,g,pose,dx=0,dy=0){
  const {rest,weights}=item,p=g.attributes.position;
  for(let i=0;i<weights.length;i++){
    if(pose){
      const k=item.profile.band[i],t=item.profile.mix[i];
      p.setXY(i,rest[i*3]+lerp(pose[k],pose[k+2],t),rest[i*3+1]+lerp(pose[k+1],pose[k+3],t));
    }else p.setXY(i,rest[i*3]+weights[i]*dx,rest[i*3+1]+weights[i]*dy);
  }
  p.needsUpdate=true;
  g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
}

function bendObject(item,dx,dy,pose){
  applyPropPose(item,item.model.geometry,pose,dx,dy);
  item.mover.bvh.refit();
}

export class Terrain {
  // Startup and the geometry tools consume exactly the same generator as
  // streaming. A partially built neighbour never enters the live scene.
  constructor(data,vision,fps=12){
    const steps=this.build(data,vision,fps);
    while(!steps.next().done){ /* the starting surface is needed now */ }
  }

  static *prepare(data,vision,fps=12){
    const terrain=Object.create(Terrain.prototype);
    let ready=false;
    try{
      yield* terrain.build(data,vision,fps);
      if(vision && data.ridge?.angles?.length>=2)terrain.stagedRidge=yield* prepareRidge(data);
      ready=true;
      return terrain;
    }finally{
      if(!ready && terrain.group)terrain.dispose();
    }
  }

  *build(data,vision,fps){
    const group=this.group=new THREE.Group(), palette=(palettes[data.biome]||palettes.meadow).map(c=>new C(c));
    const light=this.light=data.climate??daylight(data);
    if(light.water){
      palette[0].copy(light.snow);
      palette[1].lerp(light.snow,.86);
      if(data.winter)palette[2].lerp(rgb(data.winter.shade),.73);
      else palette[2].lerp(light.water,.45);
    }
    if(light.turf){
      palette[0].copy(light.turf);
      palette[2].copy(light.verge);
      palette[1].lerp(palette[0],.53);
      palette[5].lerp(palette[0],.38);
    }
    let state=data.seed || 1;
    const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
    const aligned=fitCourtyard(data);
    const court=this.courtyard=aligned?.court;
    this.actorFrame=court?.subject ? {...court.subject,z:court.originZ} :
      {scale:data.scale,z:2+(court?.shift??0),pitch:0};
    const deck=aligned?.deck??deckLayout(data.deck);
    const board=this.board=boardFrame(data,deck);
    if(board?.subject)this.actorFrame=board.subject;
    const playground=fitPlayground(data,board,deck);
    const wall=this.panelFrame=court??playground?.wall;
    if(wall)this.gateway={z:wall.fenceZ,half:gate-.1};
    const swing=aligned?.swing??playground?.swing??swingLayout(data.swing,deck);
    const cycle=cycleLayout(data.tricycle,deck,swing,court??board);
    const shed=shedLayout(data,court,swing,cycle);
    if(shed?.opening){
      // Finish at a measured seam if possible, without squeezing the
      // player between that post and the window at the rear corner.
      const side=shed.side,limit=side*shed.x-shed.half-1.15;
      const ends=court.seams.map(s=>side*s.x*court.unit).filter(x=>x<=limit && x>Math.max(gate+.5,limit-.62));
      court.passage={side,end:ends.length?Math.max(...ends):limit};
      shed.passage={x:(shed.x+side*(court.passage.end-shed.half))/2,
        back:Math.min(shed.z-shed.depth-.93,court.fenceZ-.89)};
    }
    if(wall)planGates(data,wall,gate,shed);
    const alignedGround=yardGround(data,court,deck,swing,cycle,shed);
    if(alignedGround)court.ground=alignedGround;
    this.evidence=alignedGround??stoneSurvey(data);
    const paths=this.paths=pathLayout(data,shed);
    const {at,mesh,paint,bed}=yield* ground(data,palette,random,deck,swing,cycle,paths,shed,wall,this.evidence,light);
    yield 'props';
    this.at=at; this.biome=data.biome; group.add(mesh);
    this.surface=mesh;
    this.key=mesh.uuid;
    const colors=mesh.geometry.attributes.color.array;
    const normals=mesh.geometry.attributes.normal.array;
    this.normalFront=normals.slice(0,3*N);
    this.normalBack=normals.slice(3*N*(ROWS-1),3*N*ROWS);
    this.landmarks=[];
    if(bed){
      for(const p of bed.points)p.ground=at(p.x,p.z);
      this.landmarks.push(bed);
    }
    if(deck){
      const {half,start,end,y,count,pitch}=deck;
      this.landmarks.push({kind:'deck',half,start,end,y,count,pitch,grooves:deck.grooves});
    }
    const solid=[], decor=new Map(), dummy=new THREE.Object3D();
    const scenery=[];
    const keep=(kind,first)=>{
      if(first<solid.length)scenery.push({kind,first,end:solid.length});
    };
    const stone=new THREE.DodecahedronGeometry(1), pebble=new THREE.IcosahedronGeometry(1),
      plank=new THREE.BoxGeometry(), pole=new THREE.CylinderGeometry(.88,1,1,9),
      leaf=new THREE.ConeGeometry(1,1,4), bough=new THREE.IcosahedronGeometry(1,1);
    const tint=(c,k)=>new C(c).multiplyScalar(k);
    const dry=data.biome==='dune', garden=data.biome==='garden', snow=data.biome==='snow';
    const probes=this.probes=[],seats=[];
    const grain=grainFor(data),sand=sandstone(data);
    let timber=false,suspended=null;
    function suspend(anchor,axis,seat,links,draw){
      const start=probes.length;
      suspended=[];
      draw();
      const geometry=mergeGeometries(suspended).translate(-anchor.x,-anchor.y,-anchor.z);
      suspended.forEach(g=>g.dispose());
      suspended=null;
      seats.push({anchor,axis,seat,links,geometry,probes:probes.slice(start)});
    }
    const strata=[outcrop(data.seed,dry),outcrop(data.seed+61,dry),outcrop(data.seed+103,dry)];
    function part(shape,col,x,y,z,w,h,d,rotation=0,collide=false,anchor=null) {
      dummy.position.set(x,y,z); dummy.scale.set(w,h,d);
      if(typeof rotation==='number') dummy.rotation.set(0,rotation,0);
      else dummy.quaternion.setFromUnitVectors(up,rotation);
      dummy.updateMatrix();
      const color=new C(col);
      if(collide || suspended) {
        // A sparse silhouette anticipates camera obstructions. Movement and
        // final eye clearance still use the triangles of the finished mesh.
        if(shape.isTubeGeometry || shape.type==='TubeGeometry'){
          const {path,radius}=shape.parameters;
          for(const p of path.getSpacedPoints(Math.ceil(path.getLength()/.16)))
            probes.push({x:p.x,z:p.z,top:p.y+radius,r:radius+.062});
        }else if(typeof rotation!=='number'){
          const n=Math.max(1,Math.ceil(Math.hypot(rotation.x,rotation.z)*h/.24));
          for(let i=0;i<=n;i++){
            const a=h*(i/n-.5);
            probes.push({x:x+a*rotation.x,z:z+a*rotation.z,top:y+a*rotation.y+w,r:w+.062});
          }
        }else{
          const block=shape===plank;
          const r=block ? .5*Math.hypot(w,d) : w;
          const top=y+(shape===pole || block ? .5 : 1)*h;
          probes.push({x,z,top,r});
        }
        const g=shape.index ? shape.toNonIndexed() : shape.clone();
        if(sand && strata.includes(shape))g.userData.sandstone=true;
        if(timber && shape===plank)mapBeam(g,w,h,d,x*3.57+z*5.23+y*1.7);
        g.applyMatrix4(dummy.matrix);
        const c=new Float32Array(g.attributes.position.count*3);
        for(let j=0;j<c.length;j+=3)color.toArray(c,j);
        const grain=g.attributes.color?.array;
        if(grain)for(let j=0;j<c.length;j++)c[j]*=grain[j];
        g.setAttribute('color',unit(c)); (suspended??solid).push(g);
      } else {
        if(!decor.has(shape))decor.set(shape,[]);
        decor.get(shape).push([dummy.matrix.clone(),color,anchor]);
      }
    }
    function rod(a,b,r,c,collide=false,shape=pole) {
      const centre=a.clone().lerp(b,.5);
      part(shape,c,centre.x,centre.y,centre.z,r,a.distanceTo(b),r,b.clone().sub(a).normalize(),collide);
    }
    if(cycle)this.landmarks.push(buildCycle(cycle,at,{part,rod,pole,plank}));
    let lowDish;
    if(deck && data.bowl){
      const fitted=court?.bowl??board?.bowl;
      const {radius:r,height:h}=fitted??data.bowl;
      const x=clamp(fitted?.x??data.bowl.x,r-deck.half,deck.half-r);
      const z=clamp(fitted?.z??(data.bowl.z+(court?.shift??0)),deck.start+r,deck.end-r),y=at(x,z);
      const lathe=new THREE.LatheGeometry([[0,0],[1,0],[.99,.15],[.81,.94],[.77,1],
        [.69,.99],[.64,.26],[0,.22]].map(([u,v])=>new THREE.Vector2(u,v)),40);
      const teal=rgb(data.bowl.rgb);
      part(lathe,teal,x,y,z,r,h,r,0,true);
      lathe.dispose();
      const rim=new THREE.TorusGeometry(.735,.038,8,40).rotateX(Math.PI/2);
      part(rim,teal.clone().lerp(new C(0xd6fff2),.46),x,y+h*.985,z,r,r,r);
      this.landmarks.push({kind:'bowl',x,z,r,height:h,observed:true,registered:!!fitted});
      if(fitted && h<.14)lowDish={x,z,r};
    }
    yield 'rocks';
    const rock=(x,z,r,h,summit=false)=>{
      if(shed && shed.clearance(x,z)<1.55+r)x=shed.side*(14.4+r);
      const site=paths.heights.spare(x,z,1.32*r);
      if(!site)return;
      ({x,z}=site);
      const y=at(x,z);
      const first=solid.length;
      const shape=strata[Math.floor(Math.abs(x*7+z*3))%strata.length];
      const mark={kind:'rock',x,z,r,height:h};
      // Keep the downstream seeded scatter independent of this choice.
      const shade=.85+random()*.4,spin=random()*6;
      if(summit)solid.push(summitStone(mark,data.generated.hoodoo,data.seed,at,probes));
      else{
        part(shape,tint(palette[3],shade),x,y+h*.29,z,r,h*.79,r*.83,spin,true);
        if(snow)part(stone,0xe3f1f3,x,y+h*.76,z,r*.88,h*.32,r*.78,.33,true);
      }
      keep('rock',first);
      this.landmarks.push(mark);
      for(let i=0;i<7;i++){
        const a=random()*6.28, t=r*(.59+random()*.68), b=x+Math.cos(a)*t, d=z+Math.sin(a)*t, s=.05+random()*r*.25;
        const hue=tint(palette[3],.74+random()*.66);
        if(paths.margin(b,d)>.59+s)part(pebble,hue,b,at(b,d),d,s,s*.83,s*.74,a,s>.18);
      }
      return mark;
    };
    const recordTree=treeSurvey(this.treeSurvey=[],decor,bough);
    const district=paths.district?.plan;
    if(district){
      const kit={part,rod,plank,pebble,bough,solid,probes,recordTree};
      if(district.h.style==='grove')yield* growWalk(district,paths,at,this.landmarks,kit);
      else{
        timber=grain?.style==='timber';
        const first=solid.length;
        this.arbor=yield* timberWalk(district,at,this.landmarks,kit);
        keep('arbor',first);
        timber=false;
      }
    }else if(data.generated){
      const first=solid.length;
      if(data.generated.crossing && sand){
        const plan=this.crossing=data.generated.crossing;
        const geometry=stoneCrossing(plan,sand);
        solid.push(geometry);
        this.landmarks.push({kind:'crossing',observed:false,x:plan.x,z:plan.z,span:plan.span,lane:plan.lane});
      }else if(snow && data.generated.kind===1)this.iceColumns=iceColumns(data,at,probes,solid,this.landmarks);
      else if(data.generated.hoodoo)this.hoodoos=hoodoos(data,at,solid,this.landmarks);
      else formation(data,at,probes,solid,this.landmarks,part,strata[1],palette);
      keep(data.generated.kind===0?'arch':'formation',first);
    }
    const relief=Math.sin(paths.phase),drift=Math.cos(paths.phase*2);
    const boulder=rock(Math.max(3.64,deck ? deck.half+1.44 : 0)+random()*.63+.26*drift,
      (data.generated ? 5.74 : .08)+random()*.31+.23*relief,1.01+.09*relief,1.61+.31*drift,!!paths.lookout);
    if(paths.lookout && boulder){
      paths.lookout.rock=boulder;
      this.orbitRocks=[...this.hoodoos,boulder];
    }
    rock(-4.54-random()*.7-.65*relief,4.79+random()*.85+.34*drift,.93+.13*drift,1.36+.51*relief);
    for(let j=0;j<11;j++){
      const side=j%2 ? 1:-1, raw=8.25+random()*4.65, z=(random()-.5)*19;
      const r=.45+random()*.97, h=.66+random()*1.7;
      const edge=Math.max(paths.reach,Math.abs(paths.side(side,z)));
      const x=side*Math.max(raw,edge+1.22*r+.87+.35*Math.sin(paths.phase+1.69*j));
      rock(x,z,r,h);
    }
    yield 'rim';
    const rim=light.water && data.winter ? [0,61,103].map(k=>winterCrag(data.seed+k,data.winter)) : strata;
    for(const side of paths.heights.sides){
      if(side.arch){
        const arch=stoneArch(side,at,data,probes);
        solid.push(arch.geometry);this.landmarks.push(arch.mark);this.arch=arch.mark;
        keep('arch',solid.length-1);
      }
      // A stack of broad stones marks the lookout. Give it a collision
      // surface on every side without closing off the high trail.
      const sign=side.sign,x=sign*22.43,z=4.96+.64*Math.sin(paths.phase*sign);
      const h=at(x,z),tintRock=snow?new C(0xa9c8d8):palette[3];
      const begin=solid.length;
      let y=h-.11;
      for(let i=0;i<5;i++){
        const radius=.67-.108*i,thick=.32-.049*i;
        part(stone,tint(tintRock,1.04+.24*Math.cos(i*4.13+paths.phase)),x+.05*Math.sin(.8*i+paths.phase),
          y+thick*.83,z+.06*Math.cos(1.7*i),radius,thick,radius*.74,.64*i+paths.phase,true);
        y+=thick*1.55;
      }
      keep('cairn',begin);
      this.landmarks.push({kind:'cairn',x,z,r:.65,y:h,observed:false});
      const fin=ridgeStone(side,paths.phase,at,probes,tintRock,snow);
      if(sand)fin.geometry.userData.sandstone=true;
      solid.push(fin.geometry);keep('ridgeStone',solid.length-1);
      this.landmarks.push(fin.mark);
      for(let i=0;i<14;i++){
        const a=paths.phase*sign+i*2.4;
        const u=sign*(26.8+.9*Math.sin(a)+1.63*Math.cos(a*3.4)),v=(i-6.5)*1.54;
        const size=.47+.398*(1+Math.sin(a*1.75));
        // Leave an opening past the cairn and keep the full collider in
        // this tile. A hand-off must never bisect a rock or a camera probe.
        if(Math.abs(v-saddlePath(u))<1.54+size || Math.abs(v)+size>11.8)continue;
        const rp=sign*clamp(Math.abs(u),25.05+size,28.03-size*1.25);
        // The rear path and its north/south link have room for a large
        // companion. Only generated stones can be dropped here.
        if(Math.abs(rp)-traverseX<1.21*size+.97 ||
           Math.abs(v-side.ridgeway.back(Math.abs(rp)))<1.21*size+1.19 ||
           Math.abs(v-fin.mark.z)<1.21*size+1.91)continue;
        const py=at(rp,v),first=solid.length;
        part(rim[i%3],tint(light.water?0xffffff:tintRock,.9+.22*Math.cos(a)),rp,py+size*.33,v,size,size*1.13,size*.94,a,true);
        keep('rim',first);
      }
    }
    yield 'signs';
    if(vision)this.labelPass=wayposts(this,{part,plank,stone});
    if(rim!==strata)for(const shape of rim)shape.dispose();
    for(const shape of strata)shape.dispose();
    yield 'fence';
    const railStart=solid.length;
    if(data.rail?.method==='oblique' || data.rail?.method==='tracked'){
      const first=probes.length;
      const rows=yield* prepareWireFence(data.rail,at,{rod,part,winter:!!light.water});
      for(let i=first;i<probes.length;i++)probes[i].wire=true;
      this.wireOpening=wireOpening(rows);
      this.landmarks.push(...rows);
    }else if(data.fence) for(const sign of [-1,1]){
      const layout=wall ? panelLayout(wall,sign) : fenceLayout(data,sign),posts=[];
      // The plank seams can look like fence uprights in a foreground deck.
      if(deck && !data.rail)for(const post of layout){
        if(post.z>deck.start-1.4){post.z=deck.start-1.4;post.observed=false;}
      }
      // Keep a passage on both sides of the play frame. A foreground
      // brace must not turn into a second fence through the seats.
      if(swing && !wall)for(const post of layout){
        if(post.z>-9.58){post.z=-9.58;post.observed=false;}
      }
      if(data.panels && !data.rail){
        const first=probes.length;
        timber=grain?.style==='timber';
        this.landmarks.push(boardFence(layout,data.panels,at,{part,rod,plank,pebble},wall));
        timber=false;
        for(let i=first;i<probes.length;i++)probes[i].barrier=true;
        continue;
      }
      const levels=(snow || dry) && data.rail ? [.25,.53,.78] : [.285,.72];
      for(const {x,z,height} of layout){
        const y=at(x,z),h=height ?? 1.27+.07*random();
        part(pole,tint(palette[4],.88+.25*random()),x,y+h*.46,z,.102,h*1.14,.102,.24,true);
        part(pole,0xd49b60,x,y+h*1.03,z,.1,.027,.1,.24);
        for(const t of levels)part(pole,0x513d34,x,y+t*h,z,.111,.052,.111,.24);
        const prev=posts.at(-1);
        if(prev){
          for(const t of levels){
            const a=new V(prev.x,prev.y+t*prev.height,prev.z), b=new V(x,y+t*h,z);
            rod(a,b,snow?.021:dry?.044:.127,dry||snow?0x67483c:palette[4],true,dry||snow?pole:plank);
          }
          if(!dry && !snow){
            const angle=-Math.atan((z-prev.z)/(x-prev.x));
            const count=Math.max(2,Math.round(Math.hypot(x-prev.x,z-prev.z)/.19));
            for(let n=1;n<count;n++){
              const t=n/count,k=lerp(prev.height,h,t),u=lerp(prev.x,x,t),v=lerp(prev.z,z,t);
              part(plank,tint(palette[4],1+.42*random()),u,at(u,v)+k*.53,v,.15,k*.81+.05*random(),.071,angle,true);
            }
          }
        }
        posts.push({x,y,z,height:h});
      }
      this.landmarks.push({kind:'fence',a:posts[0],b:posts.at(-1),posts,
        observed:layout.filter(p=>p.observed).length,tracked:layout.some(p=>p.tracked)});
    }
    for(const {lo,hi,z} of wall?.gates??[]){
      // Flush with the walking surface, below the capsule step. Two
      // flanges leave a dark groove underneath the sliding shoes.
      for(const side of [-1,1])
        part(plank,0x756351,(lo+hi)/2,wall.fenceY-.008,z+side*.027,hi-lo,.025,.036);
      part(plank,0x302b2c,(lo+hi)/2,wall.fenceY-.009,z,hi-lo,.023,.020);
    }
    keep('fence',railStart);
    yield 'woods';
    this.woods=[];
    const sourceLeaves=data.grove?.filter(t=>t.checks?.length===2);
    const tree=(x,z,size)=>{
      const sign=Math.sign(x);
      if(swing && swing.distance(x,z)<1.26 || paths.margin(x,z)<1.19)
        x=sign*(Math.max(paths.reach,Math.abs(paths.side(sign,z)))+1.42+.47*Math.sin(z));
      if(shed && shed.clearance(x,z)<1.6+size*.21)x=shed.side*(14.05+.43*size);
      if(district && x*district.side>0 && Math.abs(x)<10.4 && z<1.66)return;
      if(this.crossing && x>0 && x<9.5 && z<3.8)return;
      if(data.generated && !district && x>0 && x<8.8 && Math.abs(z+4.7)<3.7)return;
      const site=paths.heights.spare(x,z,.12*size);
      if(!site)return;
      ({x,z}=site);
      // Grow the whole tree at the chosen scale, before creating its
      // trunk collider, camera probes, crown instances and distant twin.
      size=hillsideHeight(paths.heights,at,x,z,1.31*size,.52*size)/1.31;
      this.woods.push({x,z,r:size*.2});
      const y=at(x,z), base=new V(x,y-.16,z), fork=base.clone().add(new V(.1,size*.67,.09));
      const species=sourceLeaves?.length?rgb(sourceLeaves[this.woods.length%sourceLeaves.length].tint):null;
      const finish=recordTree(x,y,z,size*.064,fork,0x633d30);
      rod(base,fork,size*.064,0x633d30,true);
      for(let j=0;j<5;j++){
        const ang=j*2.4, q=fork.clone().add(new V(Math.cos(ang)*size*.23,(.12+random()*.24)*size,Math.sin(ang)*size*.23));
        rod(fork,q,.033*size,0x6d4937);
        for(let n=0;n<4;n++){
          const r=(.14+random()*.18)*size;
          const hue=palette[5].clone().lerp(palette[2],random()*.65);
          if(species)hue.lerp(species,.76);
          part(bough,tint(hue,.69+random()*.5),
            q.x+r*(random()-.5),q.y+r*(random()-.5),q.z+r*(random()-.5),r,r*.9,r,ang+n);
        }
      }
      finish();
    };
    const grove=data.grove || [];
    for(let i=0;i<(snow?0:dry?6:22);i++) {
      const x=(i%2 ? 1:-1)*(i<4 ? 7.1+random()*2.3 : 11+random()*5);
      const z=(random()-.5)*20;
      if(!grove.some(t=>Math.hypot(x-t.x,z-t.z)<2.2))tree(x,z,(dry?1.45:2.75)+random()*1.85);
    }
    yield 'trees';
    for(const tree of grove){
      if(tree.profile?.length>=2 && tree.crown?.length>=3 && tree.checks?.length===2){
        this.landmarks.push(growTree(tree,at,{solid,probes,rod,part,bough,recordTree,woods:paths.woods}));
        continue;
      }
      const {x,z,radius,height,tint:color,u}=tree;
      const floor=at(x,z),base=new V(x,floor-.13,z);
      // Leave headroom under low silhouettes but retain differences in
      // crown height and shape between the near and distant trees.
      const fork=new V(x+.04,floor+Math.max(1.69,height*.74),z);
      const finish=recordTree(x,floor,z,radius,fork,0x533832);
      rod(base,fork,radius,0x533832,true);
      const foliage=rgb(color).lerp(palette[5],.36);
      const size=clamp(height*.48,.74,1.54);
      for(let i=0;i<7;i++){
        const a=i*2.4+u,r=i===0?0:size*(.43+random()*.37);
        const tip=fork.clone().add(new V(Math.cos(a)*r,.22+size*.78-r*.36,Math.sin(a)*r));
        rod(fork,tip,radius*.42,0x623e2f);
        for(let j=0;j<5;j++){
          const s=size*(.38+random()*.28);
          const lift=(random()-.35)*s;
          const decoration=foliage.clone().lerp(palette[2],.025+random()*.12+.24*Math.max(0,lift));
          part(bough,tint(decoration,.84+lift*.8),tip.x+s*(random()-.5),tip.y+lift,tip.z+s*(random()-.5),s,s*.93,s,j+a);
        }
      }
      finish();
      this.landmarks.push({kind:'tree',x,z,r:radius,u,observed:true});
    }
    yield 'grove';
    if(grove.length)this.woods.push(...extendGrove(grove,paths,at,{solid,probes,rod,part,bough,recordTree}));
    yield 'fruit';
    if(data.roundProp){
      const {x,z,radius}=data.roundProp;
      const mesh=makeFruit(data.roundProp);
      mesh.position.set(x,at(x,z)+radius,z);
      this.fruit={mesh,radius,velocity:new V(),index:group.children.length};
      group.add(mesh);
    }
    // The frame stays planted. Moving seats keep their own pivots.
    const frameStart=solid.length;
    if(swing?.shape){
      const start=probes.length;
      this.landmarks.push(buildSwing(swing,at,{part,rod,pole,plank,pebble,suspend,light}));
      for(let i=start;i<probes.length;i++)probes[i].overhead=true;
    }else if(swing || (garden && (!("swing" in data) || /playground|swing/.test(data.place)))){
      const {x,z,half,side,height,angle,color,offset}=swing ?? {
        x:5.9,z:5.7,half:1.36,side:.81,height:2.53,angle:0,color:new C(0x466784),
        offset:(a,b)=>({x:5.9+a,z:5.7+b})};
      const beam=at(x,z)+height, feet=[], seats=[];
      const point=(a,b,y)=>{
        const p=offset(a,b);
        return new V(p.x,y??at(p.x,p.z),p.z);
      };
      for(const end of [-half,half]){
        const top=point(end,0,beam);
        for(const b of [-side,side]){
          const base=point(end,b);
          feet.push(base.clone());
          rod(base.addScaledVector(up,-.08),top,.063,color,true);
        }
        const cross=side*.62;
        rod(point(end,-cross,beam-height*.62),point(end,cross,beam-height*.62),.033,color,true);
        part(pebble,0xe7bc77,top.x,beam,top.z,.092,.105,.092);
      }
      rod(point(-half-.11,0,beam),point(half+.11,0,beam),.087,color,true);
      for(const a of [-half*.405,half*.405]){
        const seat=point(a,0);seat.y+=.58;
        seats.push(seat);
        for(const b of [-.274,.274]){
          rod(point(a+b,0,beam),point(a+b,0,seat.y),.019,0xe2bd87,true);
          const end=point(a+b,0,beam-.1);
          part(pole,0x485565,end.x,end.y,end.z,.041,.12,.041);
        }
        part(plank,0xa63e32,seat.x,seat.y,seat.z,.68,.075,.39,angle,true);
      }
      this.landmarks.push({kind:'swing',x,z,feet,seats,angle,beam,observed:!!swing});
    }
    keep('swing',frameStart);
    // Small high-chroma clusters are projected from the background image.
    // Reconstruct their measured silhouette, with a little depth behind it.
    yield 'sprigs';
    this.sprigs=[];
    for(const accent of data.accents || []){
      const {x,z,tips}=accent;
      if(accent.pixels){
        const sprig=winterSprig(accent,at);
        this.sprigs.push(sprig);this.landmarks.push(sprig.mark);
        group.add(sprig.mesh);
        // Preserve the random sequence for distant rocks and grass.
        for(let i=0;i<tips.length;i++)random();
        continue;
      }
      const y=at(x,z), base=new V(x,y,z);
      for(const [dx,dy,r,color] of tips){
        const dz=(random()-.5)*dy*.39;
        const end=new V(x+dx,y+dy,z+dz);
        const mid=base.clone().lerp(end,.49);mid.y+=dy*.125;
        rod(base,mid,.011,0x86913a);rod(mid,end,.008,0xadb350);
        part(bough,rgb(color),end.x,end.y,end.z,r,r*1.15,r);
        const v=new V(-dx*.9,.07,dz+.02).normalize();
        part(leaf,0xbbbd55,mid.x+.038*v.x,mid.y+.038*v.y,mid.z+.038*v.z,.018,.13,.024,v);
      }
    }
    const ledges=[];
    if(snow && data.vertical?.camera)for(const entry of data.frostStones||[]){
      const fitted=frostStone(entry,data.vertical.camera,at);
      if(!fitted)continue;
      solid.push(fitted.geometry);keep('frostStone',solid.length-1);
      this.landmarks.push(fitted.mark);ledges.push(fitted.mark);
    }
    for(const entry of data.outcrops||[]){
      const fitted=outcropMesh(entry,at,probes);
      if(!fitted)continue;
      solid.push(fitted.geometry);keep('outcrop',solid.length-1);
      this.landmarks.push(fitted.mark);
      ledges.push(fitted.mark);
      // Short fragments lie below step height. Keep the measured edge and
      // nearby routes clear, and leave the rest of the world's RNG untouched.
      const edge=fitted.mark.outline;
      for(let i=0;i<14;i++){
        const a=i*2.39996, tip=edge[i%2 ? 0 : edge.length-1];
        const x=tip.x+Math.sin(a)*.34,z=tip.z+Math.cos(a)*(.29+.025*i);
        if(paths.margin(x,z)<.52)continue;
        const s=.029+.039*(.5+.5*Math.sin(7.13*i));
        part(pebble,tint(palette[3],.95+.24*Math.cos(a)),x,at(x,z),z,s*1.33,s*.63,s,a);
      }
    }
    yield 'merge';
    const walls=new THREE.Mesh(mergeGeometries(solid),new THREE.MeshStandardMaterial({vertexColors:true,roughness:1}));
    finishSolids(walls,solid,grain);
    finishStone(walls,solid,sand);
    if(this.crossing)this.deckMaterial=walls.material;
    // Navigation uses the same bounds with or without distant scenery.
    this.rearLane=rearLane(this);
    const nearHead=({kind})=>kind==='arch'||kind==='fence'||(this.rearLane && kind==='swing');
    const ranges=structureRanges(solid,vision?scenery:scenery.filter(nearHead));
    this.turnZones=ranges.filter(nearHead).map(r=>r.box);
    if(vision){
      this.structures={source:walls.geometry,ranges,grain,sand,
        grid:{N,RES,WIDTH,SPAN,LENGTH}};
      walls.material.userData.approach=true;
    }
    walls.name='Rock, fence and trunk surfaces'; walls.castShadow=walls.receiveShadow=true;
    group.add(walls);
    this.collision=new Collision();
    this.collision.lowProp=lowDish;
    const lowStrands=this.landmarks.filter(o=>o.oblique).flatMap(o=>o.spans.map(s=>s.footprint));
    if(lowStrands.length)this.collision.lowStrands=lowStrands;
    if(ledges.length){
      const small=[],large=[];
      for(const mark of ledges){
        const low=mark.kind==='frostStone' && mark.bounds.max.y-mark.anchor.y<=.10 &&
          Math.max(mark.width,mark.depth)<=.28;
        (low?small:large).push(mark.bounds);
      }
      if(small.length)this.collision.ankleStones=small;
      if(large.length)this.collision.ledges=large;
    }
    yield 'bvh';
    this.collision.setStatic([walls]);
    yield 'seats';
    this.swings=seats.map(item=>{
      const model=new THREE.Mesh(item.geometry,walls.material);
      model.name='Suspended seat';
      model.castShadow=model.receiveShadow=true;
      return new SwingSeat(item,model,this);
    });
    solid.forEach(g=>g.dispose());
    if(shed){
      const {mesh,mark,photo,expose}=makeShed(shed,at,vision,grain);
      group.add(mesh,photo);
      if(this.structures){
        // The house has its own camera cutaway and BVH. Only the solid
        // walls, roof and trim are needed in the distant draw.
        mesh.material.userData.approach=true;
        this.structures.hut=mesh.geometry;
        this.structures.ranges.push({kind:'shed',start:0,count:mesh.geometry.attributes.position.count,
          x:mark.x,z:mark.z});
      }
      this.landmarks.push(mark);
      // The room uses its own camera cutaway. Navigation uses every face
      // of the rendered structure, including the window sill and jambs.
      this.building={mesh,mark,photo,expose,mover:this.collision.addMover(mesh,new THREE.Object3D(),{camera:!vision})};
    }
    yield 'extras';
    this.extras=[];
    for(const obj of data.objects||[]){
      const g=objectGeometry(obj.mesh);
      if(!g)continue;
      const [w,h,d]=obj.mesh.size;
      // Preserve registered contacts. The entry point can use the actual
      // free space between the fixed dish and the moving mesh.
      const x=board?.object.x??Math.sign(obj.x)*Math.max(Math.abs(obj.x),1.24+w*.5);
      const z=board?.object.z??(deck && deck.distance(x,obj.z)<0 ?
        clamp(obj.z,deck.start+d*.5+.04,deck.end-d*.5-.04) : obj.z);
      const y=at(x,z),pivot=new THREE.Object3D();
      const model=new THREE.Mesh(g,objectMaterial(g,obj.mesh));
      model.name='Tracked foreground';model.castShadow=model.receiveShadow=true;
      pivot.position.set(x,y,z);model.position.copy(pivot.position);
      const index=group.children.length;
      group.add(model);
      const {kind,frames,bend}=obj.tracking;
      const mover=this.collision.addMover(model,pivot,{camera:true,deform:!!bend});
      const probe={x,z,r:Math.hypot(w,d)*.5,top:y+h};
      probes.push(probe);
      const item={x,z,h,index,model,mover,probe,time:0,fps:fps||12,frames:kind==='moving'?(bend||frames):null};
      if(bend){
        item.rest=g.attributes.position.array.slice();
        item.weights=Float32Array.from({length:g.attributes.position.count},(_,i)=>smooth(item.rest[3*i+1]/h,.13,.95));
        item.dx=item.dy=0;
        bindProfile(item,obj.tracking.profile);
        if(item.profile)item.source=obj;
      }
      this.extras.push(item);
      this.landmarks.push({kind:'object',x,z,width:w,height:h,depth:d,observed:true,motion:kind});
    }
    yield 'paths';
    this.pathReport=yield* fitPathSteps(paths,this.collision,at,HALF,LIMIT,shed);
    if(district)paths.district=districtPaths(district,paths);
    else if(data.generated?.kind===0)paths.arch=archPath(paths);
    else if(this.crossing)paths.bridge=bridgePath(this.crossing,paths);
    else if(this.iceColumns)paths.ice=icePass(paths,this.iceColumns,data.generated.iceShelf);
    else if(this.hoodoos){
      paths.hoodoo=hoodooPath(paths);
      Object.assign(paths.lookout,lookoutRoutes(paths.lookout,at));
    }
    // Route validation checks the unimpeded lane. Moving leaves then
    // participate in all normal body, visibility and camera queries.
    this.gates=installGates(this,data.panels,walls.material);
    yield* paint();
    yield 'edges';
    this.edgeFront=colors.slice(0,3*N*BORDER_ROWS);
    this.edgeBack=colors.slice(3*N*(ROWS-BORDER_ROWS),3*N*ROWS);
    for(let i=0;i<(snow?420:1850);i++) {
      if(i%175===0)yield 'grass';
      const x=(random()-.5)*31, z=(random()-.5)*23.85, y=at(x,z), lane=paths.distance(x,z), a=random()*6.28;
      if(this.crossing && Math.abs(x-this.crossing.x)<2.35 && Math.abs(z-this.crossing.z)<6.3)continue;
      if(ledges.some(l=>l.kind!=='frostStone' && Math.abs(x-l.x)<l.width*.5+.16 && Math.abs(z-l.z)<l.depth*.5+.16))continue;
      if(deck && deck.distance(x,z)<.15)continue;
      if(shed && (shed.distance(x,z)<.25 || Math.hypot(x-shed.x,z-shed.z-shed.depth)<1.05))continue;
      if(swing && swing.distance(x,z)<.24)continue;
      if(cycle && cycle.distance(x,z)<.18)continue;
      if(snow){
        if((Math.abs(x)<2.6 || lane<.94) && (i%18!==0 || paths.ice || paths.lookout))continue;
        // Consume the same two random values even when a surveyed stone
        // takes precedence. Keep the full snow clump off its approach.
        const r=.09+.38*random(),lightness=.89+.15*random();
        if(ledges.some(l=>l.kind==='frostStone' &&
            Math.hypot(x-l.x,z-l.z)<1.4*r+.5*Math.hypot(l.width,l.depth)+.34))continue;
        part(stone,tint(0xdff1fa,lightness),x,y-.02,z,r*1.4,r*.37,r,a);
        continue;
      }
      if(district?.h.style==='timber' && Math.abs(x-district.x)<1.82 && Math.abs(z-district.z)<2.29)continue;
      if(lane<.91 || i%5===0){
        const r=.012+.065*random();
        part(pebble,tint(palette[1],.58+.71*random()),x,y,z,r*1.46,r*.49,r,a);
        continue;
      }
      const h=(dry?.075:.11)+random()*(dry?.19:.23), blades=dry?6:8;
      const c=palette[5].clone().lerp(palette[2],dry ? .62+random()*.38 : random()*.78);
      // Do not scatter random grass through the surveyed stone. Keep
      // the generator in sync so the adjacent walk remains unchanged.
      if(bed && bed.points.some(p=>Math.hypot(x-p.x,z-p.z)<.36)){
        for(let n=0;n<5*blades;n++)random();
        continue;
      }
      for(let j=0;j<blades;j++){
        const tilt=new V(random()-.5,.48+random()*.36,random()-.5).normalize();
        const r=h*(.5+random()*.64);
        part(leaf,tint(c,.77+random()*.45),x+tilt.x*r*.54,y+tilt.y*r*.44,z+tilt.z*r*.54,r*.092,r,r*.049,tilt);
      }
      if(i%(dry?13:5)===1){
        rod(new V(x,y,z),new V(x,y+h,z),.009,c);
        const flower=[0xffc443,0xffeac7,0xe17c55,0xe2bdff][i%4];
        for(let k=0;k<5;k++){
          const angle=k*1.2566;
          part(pebble,flower,x+.032*Math.cos(angle),y+h+.01,z+.032*Math.sin(angle),.03,.02,.03,angle);
        }
        part(pebble,0xf8a12d,x,y+h+.022,z,.026,.028,.026);
      }
    }
    for(let i=0;i<650;i++){
      if(i%210===0)yield 'stones';
      const x=(i%2?1:-1)*(15.4+random()*12),z=(random()-.5)*23.7;
      const y=at(x,z), r=.035+.155*random(),a=random()*6.28;
      if(paths.distance(x,z)<.82)continue;
      if(snow || i%3===0)part(pebble,tint(snow?0xe0edf4:palette[3],.83+.28*random()),x,y,z,r*1.15,r*.58,r,a);
      else for(let j=0;j<5;j++){
        const dir=new V(Math.cos(a+2.4*j)*.53,1,Math.sin(a+2.4*j)*.53).normalize();
        part(leaf,tint(palette[5],.9+.43*random()),x+dir.x*r,y+r*.84,z+dir.z*r,.28*r,r,.2*r,dir);
      }
    }
    const mat=new THREE.MeshLambertMaterial({flatShading:true});
    yield 'instances';
    const canopy=vision ? foliageMaterial(vision) : mat;
    for(const [geo,instances] of decor){
      yield 'instances';
      const leaves=geo===bough || geo===pole;
      const m=new THREE.InstancedMesh(geo,leaves?canopy:mat,instances.length);
      if(leaves){
        m.name='Crown and twigs';
        const anchors=new Float32Array(instances.length*4);
        instances.forEach(([, ,a],i)=>{if(a)anchors.set(a,4*i);});
        geo.setAttribute('branchAnchor',new THREE.InstancedBufferAttribute(anchors,4));
      }
      instances.forEach(([matrix,color],i)=>{m.setMatrixAt(i,matrix);m.setColorAt(i,color);});
      m.castShadow=geo===bough || geo===plank; m.receiveShadow=true;
      group.add(m);
    }
  }
  connectSides(enabled){
    const g=this.surface.geometry;
    g.setDrawRange(0,enabled?g.userData.bodyCount:Infinity);
  }
  // Only a surface reachable from the previous support is a floor.
  // A ray or a walker in the gully must not jump to the upper deck.
  support(x,z,y,step=.11){
    const low=this.at(x,z);
    if(!this.crossing)return low;
    const top=bridgeDeck(this.crossing,x,z);
    return top>low && top<=y+step ? top : low;
  }
  resolveWalker(local,body){
    const hit=this.collision.resolve(local,body);
    const post=this.wayposts?.[local.x>0?1:0];
    if(post && Math.abs(post.x-local.x)<.6 && Math.abs(post.z-local.z)<1.28)
      return this.collision.resolve(local,hood) || hit;
    return hit;
  }
  walk(local,body,dt,twin){
    const wanted=this.swings.length?local.clone():null;
    const hit=this.resolveWalker(local,body);
    for(const seat of this.swings){
      if(hit)seat.nudge(wanted,local,body);
      seat.advance(dt,local,body,twin);
    }
    for(const plant of this.sprigs)plant.bend(local,dt);
    this.roll(local,body,dt,twin);
  }
  // The foreground can already be moving by the time the main actor
  // arrives. Start only a matching, newly loaded ping-pong clip in phase.
  syncProps(hero){
    if(!hero.clip || hero.mixer.period || hero.mixer.time!==0 ||
       Math.abs(hero.span-hero.clip.duration)>.0002)return;
    const matched=this.extras.filter(item=>item.profile && item.fps===hero.fps &&
      item.frames.at(-1)[0]===hero.path.length-1);
    if(!matched.length)return;
    hero.mixer.setTime(matched[0].time/hero.fps);
    for(const item of matched)item.synced=true;
  }
  // Replay the measured residual, reversing at both ends. A stationary
  // contact patch anchors the base when only the upper part is moving.
  // A blocked pose must also leave the render mesh and camera probe behind.
  animateProps(dt,local,twin,hero){
    for(const item of this.extras){
      const {x,z,h,index,model,mover,probe,frames,fps}=item;
      if(!frames || frames.length<2)continue;
      const start=frames[0][0],span=frames.at(-1)[0]-start;
      if(span<=0)continue;
      let tick=dt*fps;
      if(item.synced && hero?.o.visible && !hero.follow && !hero.returning){
        // A collision may hold just this mesh. Close the gap gradually,
        // following the shorter arc around the two-way animation period.
        const gap=THREE.MathUtils.euclideanModulo(hero.mixer.time*fps-item.time+span,2*span)-span;
        tick+=clamp(gap,-tick*.35,tick*.35);
      }
      const time=(item.time+tick)%(2*span);
      const frame=start+span-Math.abs(span-time);
      let j=1;
      while(j<frames.length-1 && frames[j][0]<frame)j++;
      const [a,u]=frames[j-1],[b,v]=frames[j];
      if(item.profile){
        const {current,next}=item.profile;
        if(poseAt(item,j,frame)){
          bendObject(item,0,0,next);
          if(Math.abs(local.z-z)<probe.r+1 && this.collision.overlaps(local,mover,.267)){
            bendObject(item,0,0,current);
            continue;
          }
          current.set(next);
          probe.top=model.position.y+model.geometry.boundingBox.max.y;
        }
        item.time=time;
        continue;
      }
      const phase=smooth(frame,a,b),dx=lerp(u,v,phase);
      if(item.rest){
        const dy=lerp(frames[j-1][2],frames[j][2],phase);
        if(Math.hypot(item.dx-dx,item.dy-dy)>.00065){
          bendObject(item,dx,dy);
          if(Math.abs(local.z-z)<probe.r+1 && this.collision.overlaps(local,mover,.267)){
            bendObject(item,item.dx,item.dy);
            continue;
          }
          item.dx=dx;item.dy=dy;probe.top=model.position.y+h+dy;
        }
        item.time=time;
        continue;
      }
      const next=x+dx,p=mover.pivot.position;
      p.set(next,this.at(next,z),z);
      if(Math.abs(local.z-z)<probe.r+1 && this.collision.overlaps(local,mover,.267)){
        p.copy(model.position);
        continue;
      }
      item.time=time;model.position.copy(p);
      probe.x=next;probe.top=p.y+h;
      if(twin)twin.children[index].position.copy(p);
    }
  }
  // A user can remove a neighbour while standing here. A solitary tile
  // should not retain the tint or lighting normal of the deleted world.
  openEnd(sign){
    const front=sign>0,key=front?'joinedAhead':'joinedBehind';
    if(!this[key])return;
    const {color,normal}=this.surface.geometry.attributes;
    color.array.set(front?this.edgeFront:this.edgeBack,front?0:3*N*(ROWS-BORDER_ROWS));
    normal.array.set(front?this.normalFront:this.normalBack,front?0:3*N*(ROWS-1));
    color.needsUpdate=normal.needsUpdate=true;
    this[key]=null;
  }
  // Integrate near the feet in the same short substeps used for walking.
  // Retain local coordinates so a return visit finds the displaced fruit.
  roll(local,body,dt,twin) {
    if(!this.fruit || dt<=0)return;
    const {mesh,radius:r,velocity:v,index}=this.fruit;
    const p=mesh.position,dx=p.x-local.x,dz=p.z-local.z,d=Math.hypot(dx,dz);
    const contact=r+body.radius;
    if(d>=contact && v.lengthSq()<.0001)return;
    const next=p.clone().addScaledVector(v,dt);
    if(d<contact && d>1e-5){
      const nx=dx/d,nz=dz/d,push=contact-d;
      const impulse=clamp(1.08*push/dt-v.x*nx-v.z*nz,0,2.7);
      v.x+=nx*impulse;v.z+=nz*impulse;
      next.x=p.x+nx*push;next.z=p.z+nz*push;
    }
    next.x=clamp(next.x,-LIMIT+r,LIMIT-r);
    next.z=clamp(next.z,-HALF+r,HALF-r);
    next.y=this.at(next.x,next.z);
    if(this.collision.resolve(next,{radius:r,height:2*r,step:0}))v.set(0,0,0);
    next.y=this.at(next.x,next.z)+r;
    const axis=new V(next.z-p.z,0,p.x-next.x),distance=axis.length();
    if(distance>1e-6)mesh.rotateOnWorldAxis(axis.normalize(),distance/r);
    p.copy(next);v.multiplyScalar(Math.exp(-3.8*dt));
    if(twin){
      twin.children[index].position.copy(p);
      twin.children[index].quaternion.copy(mesh.quaternion);
    }
  }
  releaseStaged(){
    const mesh=this.stagedStructures;
    if(!mesh)return;
    this.stagedStructures=null;
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  dispose(){
    this.group.removeFromParent();
    this.releaseStaged();
    this.stagedRidge?.geometry.dispose();
    this.stagedRidge?.material.dispose();
    this.collision?.geometry?.dispose();
    this.building?.mover.bvh.geometry.dispose();
    for(const gate of this.gates??[])for(const leaf of gate.leaves)leaf.mover.bvh.geometry.dispose();
    for(const seat of this.swings??[])seat.mover.bvh.geometry.dispose();
    this.building?.photo.material.map?.dispose();
    for(const {mover,model} of this.extras??[])
      if(mover.bvh.geometry!==model.geometry)mover.bvh.geometry.dispose();
    const materials=new Set();
    for(const m of this.group.children){m.geometry.dispose();m.dispose?.();materials.add(m.material);}
    materials.forEach(m=>m.dispose());
  }
}

// End a solitary or still-generating route in low hills. These start at the
// actual edge vertices so even an unpainted neighbour doesn't leave a gap.
export function foothills(terrain,sign) {
  const {position,color}=terrain.surface.geometry.attributes;
  const row=sign>0 ? 0 : (ROWS-1)*N;
  const points=[],tints=[],indices=[];
  for(let j=0;j<=24;j++)for(let i=0;i<N;i++){
    const idx=row+i, x=position.getX(idx), k=j*N+i;
    const rise=smooth(j,0,9)*(1.45+.65*Math.cos(.4*x+.24*j)+.5*Math.sin(x*.77-j*.68));
    points.push(x,position.getY(idx)+rise,-sign*(HALF+j));
    const gain=1-.19*smooth(j,0,8);
    const c=new C(color.getX(idx),color.getY(idx),color.getZ(idx));
    if(terrain.biome==='snow')c.lerp(new C(0xd2e8f0),smooth(j,0,2));
    tints.push(c.r*gain,c.g*gain,c.b*gain);
    if(j<24 && i<N-1){
      if(sign>0)indices.push(k,k+1,k+N,k+1,k+N+1,k+N);
      else indices.push(k,k+N,k+1,k+1,k+N,k+N+1);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',unit(points));g.setAttribute('color',unit(tints));
  g.setIndex(indices);g.computeVertexNormals();
  const mesh=new THREE.Mesh(g,terrain.surface.material);
  mesh.name='Unfinished trail horizon';
  return mesh;
}

// While a side survey is in flight, continue the existing edge into fog.
// Copy only the outer columns so removing a temporary strip never frees
// any GPU buffer used by the permanent surface or one of its instances.
export function saddleSkirt(terrain,side){
  const attributes=terrain.surface.geometry.attributes;
  const extra=(WIDTH-saddle)*RES;
  const columns=extra+1,left=side<0 ? 0 : N-columns;
  const g=new THREE.BufferGeometry();
  for(const name of ['position','color','normal']){
    const src=attributes[name].array,dst=new Float32Array(3*columns*ROWS);
    for(let j=0;j<ROWS;j++){
      const start=3*(j*N+left);
      dst.set(src.subarray(start,start+3*columns),3*j*columns);
    }
    g.setAttribute(name,unit(dst));
  }
  const index=[];
  for(let j=0;j<ROWS-1;j++)for(let i=0;i<extra;i++){
    const k=j*columns+i;
    index.push(k,k+columns,k+1,k+1,k+columns,k+columns+1);
  }
  g.setIndex(index);
  const mesh=new THREE.Mesh(g,terrain.surface.material);
  mesh.name='Unfinished lateral horizon';
  return mesh;
}
