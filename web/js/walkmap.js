// An optional north-up plan of the same triangles and paths used for walking.
// Each streamed terrain gets a single small drawing, released with that tile.
import {LENGTH,HALF,SPAN} from './terrain.js';

import {traverseX} from './ridgeway.js';
import {saddlePath,passZ} from './highlands.js';
import {SurveyLayers,paintSurvey} from './survey.js';

const coverage=new WeakMap(), maps=new WeakMap(), scale=20, width=28, height=20, atlas=SPAN;
const ink='#405247',paper='#fff2ce';
const palettes={
  snow:[174,209,217],garden:[155,184,127],meadow:[138,179,125],dune:[207,172,118]
};
const names={snow:'눈길',garden:'마당',meadow:'들판',dune:'모랫길'};
function line(g,points,color,w){
  g.beginPath();
  let connected=false;
  for(const p of points){
    if(!p){connected=false;continue;}
    if(connected)g.lineTo(p.x,p.z);
    else g.moveTo(p.x,p.z);
    connected=true;
  }
  g.strokeStyle=color;g.lineWidth=w;g.stroke();
}
function dot(g,x,z,r,color){
  g.fillStyle=color;g.beginPath();g.arc(x,z,r,0,Math.PI*2);g.fill();
}
function chart(terrain,data){
  const cache=data?coverage:maps;
  if(cache.has(terrain))return cache.get(terrain);
  const c=document.createElement('canvas');c.width=atlas*scale;c.height=LENGTH*scale;
  const g=c.getContext('2d'),palette=palettes[terrain.biome]||palettes.meadow;
  g.setTransform(scale,0,0,scale,c.width*.5,c.height*.5);
  // Sample the ground on the same quarter-metre grid. Shade each cell
  // from its height and western slope; use thin bands as contour lines.
  // Make one relief pixel per ground cell. Upload the pixels together
  // instead of parsing thousands of CSS colours on the first map frame.
  const tile=document.createElement('canvas');
  tile.width=atlas*4;tile.height=LENGTH*4;
  const raster=tile.getContext('2d'),pixels=raster.createImageData(tile.width,tile.height);
  const rgba=pixels.data;
  for(let j=0,k=0;j<tile.height;j++)for(let i=0;i<tile.width;i++,k+=4){
    const x=i*.25-atlas*.5,z=j*.25-HALF,h=terrain.at(x,z);
    const dy=terrain.at(x+.25,z+.25)-h;
    const band=Math.floor((h+.1)*3)!==Math.floor((h+dy+.1)*3);
    const light=1+Math.min(.14,h*.079)+dy*.53-(band?.055:0);
    const gain=light;
    rgba[k]=palette[0]*gain;rgba[k+1]=palette[1]*gain;rgba[k+2]=palette[2]*gain;rgba[k+3]=255;
  }
  raster.putImageData(pixels,0,0);
  g.imageSmoothingEnabled=false;
  g.drawImage(tile,-atlas/2,-HALF,atlas,LENGTH);
  g.lineJoin=g.lineCap='round';
  const deck=terrain.landmarks.find(l=>l.kind==='deck');
  if(deck){
    g.fillStyle='#c78e66';g.fillRect(-deck.half,deck.start,deck.half*2,deck.end-deck.start);
    for(let i=0;i<=deck.count;i++){
      const x=-deck.half+i*deck.pitch;
      line(g,[{x,z:deck.start},{x,z:deck.end}],'#855c444d',.065);
    }
  }
  const ways=[[],[],[],[]],paths=terrain.paths;
  for(let j=0;j<=96;j++){
    const z=-HALF+j*.25;
    ways[0].push(paths.open('trunk',z) && {x:paths.trunk(z),z});
    ways[1].push(paths.open('west',z) && {x:paths.side(-1,z),z});
    ways[2].push(paths.open('east',z) && {x:paths.side(1,z),z});
    const x=paths.left+(paths.right-paths.left)*j/96;
    ways[3].push(paths.open('cross',x) && {x,z:paths.cross(x)});
  }
  for(const side of paths.heights.sides){
    const crest=[];
    for(let j=0;j<=96;j++){
      const z=-HALF+j*.25;
      crest.push(paths.open(side.name,z) && {x:side.center(z),z});
    }
    ways.push(crest);
    // Draw one half on each tile, so both maps describe a single track.
    const seam=side.sign*atlas/2;
    ways.push([{x:seam,z:-HALF},{x:seam,z:HALF}]);
    const x0=side.center(passZ),pass=[];
    for(let j=0;j<=48;j++){
      const x=x0+(side.sign*atlas/2-x0)*j/48;
      pass.push({x,z:saddlePath(x)});
    }
    ways.push(pass);
    const back=[],u=side.center(-6.5);
    for(let i=0;i<=48;i++){
      const x=u+(side.sign*atlas/2-u)*i/48;
      back.push({x,z:side.ridgeway.back(Math.abs(x))});
    }
    const cross=side.sign*traverseX;
    ways.push(back,[{x:cross,z:-HALF},{x:cross,z:HALF}]);
    if(side.shelf){
      const {from,to,path}=side.shelf;
      ways.push(Array.from({length:33},(_,j)=>{
        const u=from+(to-from)*j/32;
        return {x:side.sign*u,z:path(u)};
      }));
    }
    if(side.descent){
      const {top,bottom,center}=side.descent;
      ways.push(Array.from({length:65},(_,i)=>{
        const x=top+(bottom-top)*i/64;
        return {x,z:center(x)};
      }));
    }
    for(const lane of side.lanes){
      const spur=[];
      for(let j=0;j<=48;j++){
        const x=lane.from+(lane.to-lane.from)*j/48;
        spur.push(paths.open(lane.name,x) && {x,z:lane.center(x)});
      }
      ways.push(spur);
    }
  }
  if(paths.arch)ways.push(paths.arch.points);
  if(paths.bridge)ways.push(...paths.bridge.lines);
  if(paths.ice)ways.push(...paths.ice.lines);
  if(paths.lookout)ways.push(...paths.lookout.lines);
  if(paths.hoodoo)ways.push(...paths.hoodoo.lines);
  if(paths.district)ways.push(...paths.district.lines);
  if(paths.district?.climb)ways.push(paths.district.climb);
  if(paths.woods){
    const {back,front,from,to,center,cross}=paths.woods;
    const trail=[],turn=[];
    for(let j=0;j<=64;j++){
      const z=back+(front-back)*j/64,x=from+(to-from)*j/64;
      trail.push(paths.open('woods',z) && {x:center(z),z});
      turn.push(paths.open('woodsBack',x) && {x,z:cross(x)});
    }
    ways.push(trail,turn);
  }
  if(paths.porch){
    const {from,to,center}=paths.porch,spur=[];
    for(let i=0;i<=32;i++){
      const z=from+(to-from)*i/32;
      spur.push(paths.open('porch',z) && {x:center(z),z});
    }
    ways.push(spur);
  }
  for(const lane of paths.alley?.lanes??[]){
    const spur=[];
    for(let i=0;i<=40;i++){
      const t=lane.from+(lane.to-lane.from)*i/40,v=lane.center(t);
      spur.push(paths.open(lane.name,t) && (lane.across?{x:t,z:v}:{x:v,z:t}));
    }
    ways.push(spur);
  }
  for(const path of ways)line(g,path,'#887e5845',1.12);
  for(const path of ways)line(g,path,paper,path===ways[0]?1.03:.79);
  const lookout=paths.lookout?.crest??paths.ice?.crest??paths.district?.plan.bank?.crest;
  if(lookout){
    const {x,z}=lookout;
    dot(g,x,z,.86,'#fff9e3');dot(g,x,z,.72,terrain.biome==='snow'?'#19526c':paths.lookout?'#8c4c31':'#295842');
    line(g,[{x:x-.45,z:z+.25},{x,z:z-.37},{x:x+.45,z:z+.25}],'#ebfdff',.19);
  }
  if(data)paintSurvey(g,data);
  for(const {x,z,r} of terrain.woods){
    dot(g,x+.11,z+.12,r,'#49785c');
    dot(g,x-.06,z-.08,r*.85,'#689868');
  }
  for(const o of terrain.landmarks){
    const {x,z,r}=o;
    if(o.kind==='fence'){
      if(o.oblique){
        for(const s of o.spans){
          const wire=s.wires[0];
          line(g,[wire.a,wire.b],s.observed?'#674334':'#a97755',.16);
        }
        for(const p of o.posts)dot(g,p.x,p.z,Math.max(.13,p.radius*1.48),p.contact?'#233c56':p.pixel?'#693f2a':'#976c4d');
      }else{
        line(g,o.posts,'#684937',.24);
        for(const p of o.posts)dot(g,p.x,p.z,.19,p.seam!=null?'#233c56':'#935f3c');
      }
    }else if(o.kind==='shed'){
      const a=o.half,d=o.depth;
      g.fillStyle='#c49663';g.fillRect(x-a,z-d,2*a,2*d);
      line(g,[{x:x-o.door,z:z+d},{x:x-a,z:z+d},{x:x-a,z:z-d},
        {x:x+a,z:z-d},{x:x+a,z:z+d},{x:x+o.door,z:z+d}],'#583c2d',.18);
      const wall=x+o.inner*a;
      line(g,[{x:wall,z:z+o.opening.back},{x:wall,z:z+o.opening.front}],'#a4eded',.19);
      if(o.registered)dot(g,wall,z+o.opening.mid,.095,'#233c56');
    }else if(o.kind==='stoneBed'){
      line(g,o.points,'#733f32',.61);line(g,o.points,'#d49d75',.49);
      line(g,o.points,'#ffe4af',.12);
    }else if(o.kind==='outcrop'){
      if(o.rim?.length){
        const border=[...o.rim,...o.heel.slice().reverse(),o.rim[0]];
        line(g,border,'#784d42',.08);
        g.fillStyle='#c08d73';g.fill();
        line(g,o.rim,'#674537',.13);
        for(const p of o.rim)if(p.foot)dot(g,p.x,p.z,.067,'#233c56');
      }else{
        line(g,o.outline,'#784d42',o.depth);
        line(g,o.outline,'#c08d73',o.depth*.46);
      }
    }else if(o.kind==='arch'){
      const shade=o.snow?'#466787':'#863f25';
      g.setLineDash([.21,.22]);line(g,o.feet,shade,.19);g.setLineDash([]);
      for(const foot of o.feet){
        dot(g,foot.x,foot.z,.94,shade);
        dot(g,foot.x-.13,foot.z-.16,.63,o.snow?'#f8fdff':'#dc9168');
      }
    }else if(o.kind==='ridgeStone'){
      line(g,[...o.outline,o.outline[0]],'#604838',.16);
      g.fillStyle=o.style==='snow'?'#74a9bd':o.style==='strip'?'#8b8652':'#ab7253';g.fill();
      line(g,o.spine??[{x:x-.21,z:z-.92},{x:x+.12,z:z-.34},{x:x+.08,z:z+.71}],o.style==='snow'?'#faffff':'#f8dbac',.32);
    }else if(o.kind==='waypost'){
      g.fillStyle='#633e27';g.fillRect(x-.12,z-.81,.24,1.62);
      dot(g,x,z,.54,'#fff2ce');dot(g,x,z,.43,'#194643');
      line(g,[{x:x-.1*o.sign,z:z-.22},{x:x+.14*o.sign,z},{x:x-.1*o.sign,z:z+.22}],'#fff2ce',.12);
    }else if(o.kind==='crossing'){
      const span=o.span,half=o.lane;
      const ends=[{x,z:z-span},{x,z:z+span}];
      line(g,ends,'#674230',2*half+.54);line(g,ends,'#cd8158',2*half);line(g,ends,paper,.83);
      g.save();g.setLineDash([.37,.31]);
      line(g,[{x:x-half-.44,z},{x:x+half+.44,z}],'#482c26',.22);g.restore();
    }else if(o.kind==='arbor'){
      g.fillStyle='#d08c5640';g.fillRect(x-o.half,z-o.depth,o.half*2,o.depth*2);
      for(const rail of o.rails)line(g,[{x:rail.x,z:rail.from},{x:rail.x,z:rail.to}],'#854927',.17);
      for(const a of o.posts){dot(g,a.x,a.z,.25,'#553124');dot(g,a.x,a.z,.15,'#f4b567');}
    }else if(o.kind==='cairn'){
      dot(g,x,z,.72,'#5c5449');dot(g,x,z,.48,'#eed3a3');dot(g,x,z,.27,'#855f48');
    }else if(o.kind==='rock' && (o.hoodoo || o.summit)){
      // Show the overhang without closing the trail beneath it.
      const solid=o.ice?'#32637a':'#733d28';
      for(const [outline,fill,weight] of [[o.rim,o.ice?'#b6e7f577':'#edbc7b77',.063],
          [o.foot,o.ice?'#7bb2cb':'#cc8457',.105]]){
        g.beginPath();
        for(const pt of outline)g.lineTo(pt.x,pt.z);
        g.closePath();g.fillStyle=fill;g.fill();
        g.strokeStyle=solid;g.lineWidth=weight;g.stroke();
      }
      line(g,o.summit?o.rim.slice(0,o.rim.length/2):o.foot.slice(10,17),o.ice?'#effbff':'#ffdd9a',.13);
    }else if(o.kind==='rock' && o.ice){
      dot(g,x+.09,z+.11,r*1.05,'#21526c');dot(g,x,z,r,'#3d98bd');
      dot(g,x-.13*r,z-.14*r,.71*r,'#8dd9e3');dot(g,x-.21*r,z-.3*r,r*.42,'#fbfeff');
    }else if(o.kind==='rock'){
      dot(g,x+.11,z+.12,r*.91,'#565b4f');dot(g,x,z,r*.86,'#8f907b');
      dot(g,x-.21*r,z-.23*r,r*.45,'#b4b29c');
    }else if(o.kind==='tree'){
      const radius=o.span ? .32*o.span:.54;
      dot(g,x+.09,z+.08,radius,'#275645');dot(g,x-.06,z-.07,radius*.92,'#589467');
      if(o.checks)dot(g,x,z,.14,'#674334');
    }else if(o.kind==='swing'){
      const points=[0,1,3,2,0].map(i=>o.feet[i]);
      line(g,points,'#486277',.16);
      if(o.tops){
        line(g,o.tops,'#253856',.22);
        for(const pair of o.braces)line(g,pair,'#5484a3',.12);
        o.feet.forEach((foot,i)=>dot(g,foot.x,foot.z,.17,(o.contacts??o.evidence)[i]?'#233c56':'#f2ca87'));
      }
      for(const [i,seat] of o.seats.entries()){
        const hanger=o.hangers?.[i];
        if(!hanger){dot(g,seat.x,seat.z,.29,'#ba5738');continue;}
        const dx=Math.cos(o.angle)*hanger.width/2,dz=-Math.sin(o.angle)*hanger.width/2;
        line(g,[{x:seat.x-dx,z:seat.z-dz},{x:seat.x+dx,z:seat.z+dz}],
          hanger.observed?'#8a4157':'#f2ca87',.29);
      }
    }else if(o.kind==='frostStone'){
      dot(g,x,z,.29,'#f5f9ec');dot(g,x,z,.21,'#283f51');dot(g,x-.05,z-.05,.085,'#7c96a4');
    }else if(o.kind==='sprig'){
      dot(g,x,z,.49,'#fff3cf');
      for(const [a,b] of [[0,-.19],[-.19,.12],[.19,.12]])dot(g,x+a,z+b,.15,'#ae3547');
    }else if(o.kind==='tricycle'){
      const [a,b,f]=o.wheels;
      line(g,[a,b,f,a],'#b44533',.17);
      for(const p of o.wheels)dot(g,p.x,p.z,.22,'#65392c');
    }else if(o.kind==='object')dot(g,x,z,.38,'#7e4c37');
    else if(o.kind==='bowl')dot(g,x,z,r,'#287d84');
  }
  // The dashed line marks the approach to the next stretch of path.
  g.setLineDash([.28,.38]);line(g,[{x:-atlas/2,z:-HALF+.04},{x:atlas/2,z:-HALF+.04}],'#4b615775',.102);
  cache.set(terrain,c);
  return c;
}

export class WalkMap{
  constructor(panel,button){
    this.panel=panel;this.button=button;
    this.canvas=panel.querySelector('canvas');this.status=panel.querySelector('strong');
    this.ahead=panel.querySelector('span');
    this.layers=new SurveyLayers();
    this.switch=panel.querySelector('#bGround');
    this.legend=panel.querySelector('#groundKey');
    this.under=panel.querySelector('#groundHere');
    this.switch.onclick=()=>this.showGround(!this.ground);
    this.canvas.width=width*scale;this.canvas.height=height*scale;
  }
  showGround(on){
    this.ground=on;this.next=0;
    this.switch.setAttribute('aria-pressed',String(on));
    this.legend.hidden=!on;
    if(!on){this.layers.clear();this.under.textContent='';}
  }
  open(show,ground=false,focus=null){
    this.focus=focus;
    this.showGround(show && ground);
    this.panel.hidden=!show;this.button.setAttribute('aria-pressed',String(show));this.next=0;
  }
  draw(t,yaw,now){
    if(!t?.mesh || this.panel.hidden || now<this.next)return;
    this.next=now+50;
    if(this.focus && !t.active.terrain.landmarks.includes(this.focus.stone))this.focus=null;
    const target=this.focus?.stone.anchor;
    const detour=target?null:t.viewWalk;
    this.ahead.hidden=!target && !t.connected && !detour;
    const direction=detour?'보이는 곳':t.bend?.line?t.bend.label:t.bend?(t.bend.behind?'↑ 뒷길로':'↓ 고갯길로'):t.hintSide?(t.hintSide>0?'→ 동쪽 길':'← 서쪽 길'):
      t.explore || t.active.info.landscape.generated ? (t.hintDirection===-1?'↓ 남쪽 길':'↑ 북쪽 길') :
      t.hintDirection===-1?'↓ 이전 장소':'↑ 다음 장소';

    const p=t.walker.pos,origin=t.slots.get(t.index).group.position;
    const x=p.x-origin.x,z=p.z-origin.z;
    const g=this.canvas.getContext('2d'),grounds=t.active.terrain;
    const distance=target?Math.hypot(target.x-x,target.z-z):0;
    const heading=target?distance.toFixed(1)+' m':direction;
    if(this.ahead.textContent!==heading)this.ahead.textContent=heading;
    if(this.ground){
      const label='발밑 · '+this.layers.update(t,x,z);
      if(this.under.textContent!==label)this.under.textContent=label;
    }
    g.setTransform(scale,0,0,scale,this.canvas.width/2,this.canvas.height/2);
    g.fillStyle=ink;g.fillRect(-width/2,-height/2,width,height);
    // Keep a stable centre in the valley and pan the continuous strip
    // when climbing, leaving room to see beyond the player's arrow.
    // Bring the arrow back to centre by the pass, before local X
    // changes sign. Both charts then keep scrolling without a snap.
    const lead=5.6*Math.min(1,Math.max(0,(atlas/2-Math.abs(x))/8.5));
    const pan=Math.sign(x)*Math.max(0,Math.abs(x)-lead);
    // The marker is a bearing, not a proposed route through obstacles.
    // Frame both ends and recover the ordinary map on closing or leaving.
    const zoomTo=target?Math.min(3.25,22/(Math.abs(target.x-x)+3),16/(Math.abs(target.z-z)+3)):1;
    if(target){
      g.scale(zoomTo,zoomTo);
      g.translate(-(target.x+x)*.5,(z-target.z)*.5);
    }else if(detour){
      // Zoom the same chart around the short walk. Keep both ends in
      // view, including when they lie on opposite sides of a terrain seam.
      const last=detour.next || detour.to;
      const zoom=Math.min(2.65,13/(Math.hypot(last.x-p.x,last.z-p.z)+1));
      g.scale(zoom,zoom);
      g.translate(-(x+last.x-origin.x)/2,(p.z-last.z)/2);
    }else g.translate(-Math.round(pan*scale)/scale,0);
    for(const {group,cell} of t.allSlots()){
      const dz=group.position.z-p.z,dx=group.position.x-origin.x;
      if(!target && (Math.abs(dz)>HALF+height/2 || Math.abs(dx-pan)>(atlas+width)/2))continue;
      g.save();g.translate(dx,0);
      g.drawImage(chart(cell.terrain,this.ground && cell.terrain.evidence),-atlas/2,Math.round((dz-HALF)*scale)/scale,atlas,LENGTH);
      // Draw live leaves over the cached chart. The dashed track
      // remains visible when the pass opens into the neighbouring cell.
      for(const {a,b,z,leaves} of cell.terrain.gates??[]){
        const segment=(u,v)=>[{x:u,z:z+dz},{x:v,z:z+dz}];
        g.setLineDash([.15,.12]);line(g,segment(a,b),paper,.21);g.setLineDash([]);
        for(const {index,left,right} of leaves){
          const off=group.children[index].position.x;
          line(g,segment(left+off,right+off),'#51343a',.27);
          line(g,segment(left+off,right+off),'#f3ac55',.13);
        }
      }
      if(cell.terrain.fruit){
        const a=cell.terrain.fruit.mesh.position;dot(g,a.x,a.z+dz,.25,'#c03e2d');
      }
      g.restore();
    }
    // Continue in one coordinate frame across a seam, including a guide
    // whose own place has already left the streaming window.
    if(detour){
      const to={x:detour.to.x-origin.x,z:detour.to.z-p.z};
      g.save();g.lineCap='round';
      if(detour.next){
        const b={x:detour.next.x-origin.x,z:detour.next.z-p.z};
        g.setLineDash([.12,.19]);line(g,[to,b],'#173e3a',.15);g.setLineDash([]);
        dot(g,b.x,b.z,.32,'#173e3a');dot(g,b.x,b.z,.22,'#ffce62');
      }
      line(g,[{x,z:0},to],'#173e3a',.32);
      line(g,[{x,z:0},to],'#ffc959',.16);
      dot(g,to.x,to.z,.35,'#173e3a');dot(g,to.x,to.z,.24,'#ffce62');
      dot(g,to.x,to.z,.11,'#173e3a');
      g.restore();
    }else if(!target && t.bend){
      const to={x:t.bend.x,z:t.bend.z-z};
      g.save();g.lineCap='round';
      if(t.bend.line){
        const {line:route,i,end,step}=t.bend;
        const pts=[{x,z:0}];
        for(let j=i;j!==end+step;j+=step)pts.push({x:route[j].x,z:route[j].z-z});
        line(g,pts,'#683720',.64);
        line(g,pts,'#ffca60',.36);
      }else{
        g.setLineDash([.27,.49]);line(g,[{x,z:0},to],'#904421',.3);
      }
      g.restore();
      dot(g,to.x,to.z,.57,'#703c24');dot(g,to.x,to.z,.41,'#ffd261');
      dot(g,to.x,to.z,.22,'#a34823');
    }
    const guide=detour?.hero || t.companion;
    if(guide?.o.visible){
      const u=guide.pos.x-origin.x,v=guide.pos.z-p.z;
      dot(g,u,v,.48,'#fff7dd');dot(g,u,v,.33,'#9d4c39');
    }
    if(target){
      g.save();g.translate(target.x,target.z-z);g.scale(1/zoomTo,1/zoomTo);
      g.beginPath();g.arc(0,0,.72,0,Math.PI*2);
      g.strokeStyle='#1b3547';g.lineWidth=.42;g.stroke();
      g.strokeStyle='#ffda64';g.lineWidth=.23;g.stroke();
      dot(g,0,0,.27,'#20384b');g.restore();
    }
    g.save();g.translate(x,0);g.rotate(-yaw);
    if(target)g.scale(1/zoomTo,1/zoomTo);
    if(detour)g.scale(.48,.48);
    g.beginPath();g.moveTo(0,0);g.arc(0,0,2.8,-2.12,-1.02);g.closePath();
    g.fillStyle='#214e7070';g.fill();
    g.beginPath();g.moveTo(0,-.95);g.lineTo(.62,.61);g.lineTo(0,.4);g.lineTo(-.62,.61);g.closePath();
    g.lineJoin='round';g.lineWidth=.39;g.strokeStyle='#fff8e2';g.stroke();
    g.lineWidth=.16;g.strokeStyle='#273945';g.stroke();g.fillStyle='#ffb72b';g.fill();g.restore();
    const path=grounds.paths,sign=x<0?-1:1;
    const deck=grounds.landmarks.find(o=>o.kind==='deck');
    const swing=grounds.panelFrame && grounds.landmarks.find(o=>o.kind==='swing');
    const behind=swing && z>grounds.panelFrame.fenceZ && z<Math.min(...swing.feet.map(f=>f.z))
      && x>Math.min(...swing.feet.map(f=>f.x))-.5 && x<Math.max(...swing.feet.map(f=>f.x))+.5;
    const room=grounds.building?.mark,woods=path.woods;
    const side=path.heights.flank(x);
    const arch=grounds.landmarks.find(o=>o.kind==='arch');
    const cairn=grounds.landmarks.find(o=>o.kind==='cairn' && Math.hypot(x-o.x,z-o.z)<2.2);
    const bed=grounds.landmarks.find(o=>o.kind==='stoneBed' && o.points.some(p=>Math.hypot(x-p.x,z-p.z)<.30));
    const ledge=grounds.landmarks.find(o=>o.kind==='outcrop' && o.rim.length &&
      Math.abs(x-o.x)<o.width*.5+.74 && Math.abs(z-o.z)<o.depth*.5+1.83);
    const plant=grounds.sprigs.some(({mark})=>Math.hypot(x-mark.x,z-mark.z)<1.45);
    const lane=path.district,spot=lane?.plan;
    const inside=spot && Math.abs(spot.x-x)<1.66 && Math.abs(spot.z-z)<2.19;
    const spur=lane?.gate?.some(q=>Math.hypot(q.x-x,q.z-z)<.64);
    const bridge=grounds.crossing;
    const onBridge=bridge && Math.abs(x-bridge.x)<bridge.lane+.14 && Math.abs(z-bridge.z)<=bridge.span &&
      p.y-origin.y>grounds.at(x,z)+.06;
    const hill=spot?.bank?.crest;
    const gate=grounds.gates?.find(a=>x>a.a && x<a.b && Math.abs(z-a.z)<.40);
    const label=gate ? (gate.side?'창가 샛길 · 미닫이문':'가운데 미닫이문') : hill && Math.hypot(x-hill.x,z-hill.z)<.78 ? '나무 사이 전망대' :
      hill && z<lane.rear-.3 && lane.distance(x,z)<.81 ? (z<hill.z-.64?'언덕 너머 샛길':'숲 언덕길') :
      onBridge ? '돌다리 위' :
      bridge && Math.abs(x-bridge.x)<bridge.lane+.6 && Math.abs(z-bridge.z)<1.96 ? '돌다리 아래' :
      path.bridge?.distance(x,z)<.74 ? '협곡 샛길' : inside ? spot.title : spur ? '회랑 옆길' : lane?.distance(x,z)<.79 ? (z<spot.z-2.28?'뒤쪽 샛길':'그늘 샛길') :
      bed ? '낮은 암반 위' : plant ? '붉은 열매 옆' : ledge ? (Math.abs(x-ledge.x)>ledge.width*.5 ? '바위 옆' : z<ledge.z?'바위 뒤':'바위 앞') :
      room && Math.abs(room.x-x)<room.half && Math.abs(room.z-z)<room.depth ? '창고 안' :
      path.porch && z>=path.porch.from && z<path.porch.to-.6 && path.open('porch',z)
        && Math.abs(x-path.porch.center(z))<.68 ? '창고 가는 길' :
      path.alley?.distance(x,z)<.62 ? (z<room.z-room.depth?'창고 뒷길':'창가 샛길') :
      deck && Math.abs(x)<deck.half && z<deck.end && z>deck.start ? '나무 마루' :
      behind ? '그네 뒷길' :
      woods && z>woods.back-.5 && z<woods.front-.5 && path.open('woods',z)
        && Math.abs(x-woods.center(z))<.68 ? '나무 사이길' :
      woods && x>=woods.from && x<=woods.to && path.open('woodsBack',x)
        && Math.abs(z-woods.cross(x))<.66 ? '숲 뒷길' :
      cairn ? '돌탑 전망대' :
      side.descent?.distance(x,z)<.76 ? '골짜기 샛길' :
      side.shelf?.distance(Math.abs(x),z)<.78 ? '돌탑 뒷길' :
      Math.abs(x)>20.5 && Math.abs(z-side.ridgeway.back(Math.abs(x)))<.96 ? '겹바위 뒷길' :
      t.connected && Math.abs(x)>atlas/2-.86 && Math.abs(z-saddlePath(x))>1.1 ? '돌틈길' :
      Math.abs(Math.abs(x)-traverseX)<.94 && Math.abs(z-saddlePath(x))>1.1 ? '능선 갈림길' :
      arch && Math.abs(x-arch.x)<3.4 && Math.abs(z-arch.z)<2.1 ? (arch.snow?'눈 덮인 아치':'바위 아치') :
      path.arch?.distance(x,z)<.74 ? '바위문 샛길' :
      path.lookout && Math.hypot(x-path.lookout.crest.x,z-path.lookout.crest.z)<.8 ? '버섯바위 전망대' :
      path.lookout?.distance(x,z)<.82 ? (z>path.lookout.crest.z+.61?'남쪽 고갯길':'전망대 오솔길') :
      path.hoodoo?.distance(x,z)<.82 ? (z<path.hoodoo.back+.74?'버섯바위 뒷길':'버섯바위 사이길') :
      path.ice?.crest && Math.hypot(x-path.ice.crest.x,z-path.ice.crest.z)<.72 ? '눈 언덕 전망대' :
      path.ice?.climb && z<path.ice.back-.61 && path.ice.distance(x,z)<.72 ? '눈 언덕 샛길' :
      path.ice?.distance(x,z)<.72 ? (z<path.ice.back+.76 ? '얼음기둥 뒷길' : '얼음기둥 사이길') :
      Math.abs(x-side.center(z))<1.3 && path.open(side.name,z) ? '능선길' :
      side.lanes.some(l=>x>l.from && x<l.to && path.open(l.name,x) && Math.abs(z-l.center(x))<.86) ? '언덕길' :
      Math.abs(x)>19.6 && Math.abs(z-saddlePath(x))<1.25 ? '돌탑 고갯길' :
      Math.abs(x)>16 ? '높은 언덕' :
      path.open('cross',x) && Math.abs(z-path.cross(x))<.72 && x>path.left-.7 && x<path.right+.7 ? '갈림길' :
      path.open(x<0?'west':'east',z) && Math.abs(x-path.side(sign,z))<1.3 ? (sign<0?'왼쪽 길':'오른쪽 길') :
      path.open('trunk',z) && Math.abs(x-path.trunk(z))<1.2 ? '가운데 길' : '길 옆';
    let text=(names[grounds.biome]||'산책로')+' · '+label;
    if(target){
      const facing=((x-target.x)*target.x+(z-target.z)*(target.z-2))/
        (Math.max(.01,distance)*Math.hypot(target.x,target.z-2));
      const where=distance>1.55?'찾는 중':facing>.45?'뒤':facing<-.45?'앞':'옆';
      text='눈밭 돌 '+this.focus.index+' · '+where;
    }
    if(this.status.textContent!==text)this.status.textContent=text;
  }
}
