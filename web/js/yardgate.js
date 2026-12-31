// A registered fence is continuous in the photograph. Where the walking
// routes cut it, put matching boards on runners instead of deleting them.
// Each leaf has its own triangles, translation and local collision BVH.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {mapBeam} from './grain.js';
import {walkerShape} from './pathcheck.js';
const {smoothstep,clamp}=THREE.MathUtils;
const V=THREE.Vector3;
const color=a=>new THREE.Color().setRGB(...a.map(c=>c/255),THREE.SRGBColorSpace);

export function planGates(data,court,half,shed){
  const fixed=!!court?.projectU;
  const source=fixed?data.playground:data.courtyard,run=source?.fence?.run;
  if(!court || !run || !Number.isInteger(run.step) || run.step<4 ||
     !Array.isArray(run.strips) || run.strips.length<8)return;
  const {width,height,fx,fy,pitch}=fixed?data.deck.plane.camera:source.camera;
  if(!(width>0 && height>0 && fx>0 && fy>0 && run.step<width*.08) ||
     !run.strips.every((s,i)=>Array.isArray(s) && s.length===5 && s.every(Number.isInteger) &&
        s[0]>0 && s[0]<width && (i===0 || s[0]-run.strips[i-1][0]>=run.step) &&
        s[1]>0 && s[1]<4 && s.slice(2).every(c=>c>=0 && c<=255)))return;
  const rows=data.panels.rows, mid=(rows[0]+rows[3])*.5;
  const px=fixed?court.projectU(1)-court.projectU(0):fx*(Math.cos(pitch)-Math.sin(pitch)*(mid-height*.5)/fy)/(court.originZ-court.fenceZ);
  const col=x=>width/2+x*px;
  const plans=[];
  function add(a,b,side){
    const band=run.strips.filter(([u])=>u>=col(a) && u<=col(b));
    const coverage=band.length*run.step/((b-a)*px);
    // A covered interval is not an observed board. Only extend one
    // well-supported leaf across a persistent foreground silhouette.
    if(band.length<4 || !band.some(s=>s[1]===3))return;
    const both=coverage>=.43 && band[0][0]<=col(a+.32*(b-a)) && band.at(-1)[0]>=col(b-.32*(b-a));
    let inferredSide=0;
    if(!both && fixed && !side && Array.isArray(run.covered) &&
       run.covered.every((v,i)=>Number.isInteger(v) && v>=0 && v<width &&
         (!i || v-run.covered[i-1]>=run.step))){
      for(const s of [-1,1]){
        const onHalf=u=>s*(u-width/2)>0 && s*(u-width/2)<=half*px;
        const hidden=run.covered.filter(onHalf).length*run.step;
        const visible=band.filter(([u])=>!onHalf(u));
        if(hidden>=.55*half*px && visible.length*run.step>=.72*half*px &&
           visible.filter(r=>r[1]===3).length>=2)inferredSide=s;
      }
    }
    if(!both && !inferredSide)return;
    const z=court.fenceZ+(side?-.306:.202);
    let left=a,right=b,shift=(b-a)*.5+.011;
    if(side){
      // The rear track sits beyond the corner. Extend the closed leaf
      // up to its projected silhouette, capped by available parking
      // space. A projection alone must never narrow the walked lane.
      const edge=Math.max(Math.abs(a),Math.abs(b)),end=edge-(b-a);
      const back=shed.z-shed.depth;
      const pocket=end-half;
      const lap=clamp(edge*(back-z)/(court.originZ-back)+.016,0,
        Math.max(0,Math.min(.33,pocket-(b-a)+.22,(b-a)-1.12)));
      if(side<0)left-=lap;
      else right+=lap;
      shift=-side*Math.min(right-left+.001,pocket+.06);
    }
    const lo=side?Math.min(left,left+shift):left-shift,hi=side?Math.max(right,right+shift):right+shift;
    plans.push({a,b,left,right,side,coverage,z,lo,hi,shift,inferredSide});
  }
  add(-half,half,0);
  if(court.passage && shed?.opening){
    const {side,end}=court.passage;
    const edge=Math.abs(shed.x)-shed.half;
    if(edge-end>=1.12 && edge-end<=1.81 && end-half>edge-end-.04 &&
       court.fenceZ-.306<shed.z-shed.depth-.13)
      add(Math.min(side*end,side*edge),Math.max(side*end,side*edge),side);
  }
  court.strips=run.strips;
  court.sampleU=col;
  court.stripWidth=run.step;
  court.gates=plans;
}

export function paintBoard(court,x,shade){
  if(!court?.strips)return;
  const col=court.sampleU(x);
  const near=court.strips.reduce((a,b)=>Math.abs(a[0]-col)<Math.abs(b[0]-col)?a:b);
  if(Math.abs(near[0]-col)>.69*court.stripWidth)return;
  shade.lerp(color(near.slice(2)),.74);
  return near[0];
}

function leafGeometry(court,panels,plan,a,b,sign){
  const {z}=plan, y=court.fenceY,h=court.fenceHeight;
  const base=color(panels.swatch).lerp(new THREE.Color(0xb19687),.26);
  const frame=base.clone().multiplyScalar(.64);
  const bronze=new THREE.Color(0xe1b272),iron=new THREE.Color(0x493938);
  const span=b-a,mid=(a+b)/2,pieces=[],unit=new THREE.BoxGeometry().toNonIndexed();
  function finish(g,tone){
    const n=g.attributes.position.count,c=new Float32Array(n*3);
    for(let i=0;i<n;i++)tone.toArray(c,i*3);
    g.setAttribute('color',new THREE.BufferAttribute(c,3));
    g.setAttribute('woodLane',new THREE.BufferAttribute(new Uint8Array(n).fill(g.userData.grain||0),1));
    pieces.push(g);
  }
  function beam(tone,x,level,d,w,h,thick,angle=0){
    const g=unit.clone();
    mapBeam(g,w,h,thick,x*3.57+z*5.23+level*1.7);
    g.scale(w,h,thick).rotateZ(angle).translate(x,y+level,z+d);
    finish(g,tone);
  }
  // Guide shoes straddle the flush steel runner. Both the runner and
  // the brass axles are visible below the gap under the moving wood.
  for(const x of [a+.18,b-.18]){
    for(const face of [-1,1]){
      beam(iron,x,.061,face*.04,.142,.083,.016);
      beam(bronze,x,.054,face*.052,.025,.025,.009);
    }
    beam(iron,x,.028,0,.092,.048,.066);
  }
  const n=Math.max(4,Math.round(span/(h*clamp(panels.spacing,.091,.146))));
  const pitch=span/n;
  for(let i=0;i<n;i++){
    const x=a+pitch*(i+.5),tone=base.clone().multiplyScalar(.94+.1*Math.sin(x*41));
    // Sample the matching visible board for a wholly occluded leaf.
    // Keep the unobserved strip out of the measured colour record.
    const reflected=plan.inferredSide && Math.sign(x)===plan.inferredSide;
    paintBoard(court,reflected?-x:x,tone);
    beam(tone,x,(h+.054)*.5,0,pitch-.004,h-.054,.066);
  }
  const [low,high]=(court.levels??panels.rails).map(u=>u*h);
  for(const level of [low,high]){
    beam(frame,mid,level,.053,span,.083,.04);
    beam(frame,mid,level,-.051,span,.08,.036);
  }
  // Inside and outside have different hardware. Keep both tracks
  // disjoint when the rear side leaf parks behind the front pair.
  const rise=high-low-.08,run=span-.13;
  beam(frame,mid,(low+high)/2,-.05,.073,Math.hypot(rise,run),.034,sign*Math.atan2(run,rise));
  for(const edge of [a+.032,b-.032]){
    beam(frame,edge,(h+.054)*.5,.044,.061,h-.054,.028);
    for(const top of [low,high])beam(bronze,edge,top,.078,.026,.026,.012);
  }
  const handle=mid-sign*(span/2-.145);
  for(const face of [-1,1]){
    for(const level of [.46,.56])beam(iron,handle,h*level,face*.053,.057,.055,.046);
    beam(bronze,handle,h*.51,face*.081,.029,h*.14,.031);
  }
  const geometry=mergeGeometries(pieces);
  pieces.forEach(p=>p.dispose());unit.dispose();
  return geometry;
}

export function installGates(terrain,panels,material){
  const court=terrain.panelFrame;
  if(!court?.gates?.length)return;
  return court.gates.map(plan=>{
    const {a,b,z,side}=plan;
    const leaves=[];
    function leaf(left,right,sign){
      const geometry=leafGeometry(court,panels,plan,left,right,sign);
      const mesh=new THREE.Mesh(geometry,material);
      mesh.name='Sliding fence leaf';
      mesh.castShadow=mesh.receiveShadow=true;
      const index=terrain.group.children.length;
      terrain.group.add(mesh);
      const pivot=new THREE.Object3D();
      const mover=terrain.collision.addMover(mesh,pivot,{camera:true});
      const travel=side ? plan.shift : sign*plan.shift;
      leaves.push({mesh,index,mover,travel,left,right});
      // The distant copy always sees closed panels, never a frame of
      // the animation baked in as a permanent opening.
      if(terrain.structures){
        const view=terrain.structures,parts=view.leaves??=[];
        // Keep the house last for the independent distant cutaway.
        const at=view.ranges.length-(view.hut?1:0);
        view.ranges.splice(at,0,{kind:'gate',leaf:parts.length,start:0,
          count:geometry.attributes.position.count,x:(left+right)*.5,z});
        parts.push(geometry);
      }
    }
    if(side)leaf(plan.left+.012,plan.right-.012,-side);
    else {leaf(a+.009,-.005,-1);leaf(.005,b-.009,1);}
    return {a,b,z,side,inferredSide:plan.inferredSide,leaves,phase:0,opening:false};
  });
}

export function poseGate(gate,phase,copies){
  gate.phase=phase;
  for(const {mesh,index,mover,travel} of gate.leaves){
    const x=travel*smoothstep(phase,0,1);
    mover.pivot.position.x=mesh.position.x=x;
    for(const group of copies??[])group.children[index].position.x=x;
  }
}

// Decide in the local frame of the closest instance, including when the
// walker is on the far side of a cell boundary. Wait for the companion
// and the trailing camera before closing. No wall is hidden or disabled.
export function advanceGates(trail,dt){
  const p=trail.walker.pos;
  for(const cell of trail.cells.values()){
    const gates=cell.terrain.gates;
    if(!gates)continue;
    for(const gate of gates){
      const {a,b,z}=gate;
      let distance=Infinity;
      const step=Math.min(.1,dt);
      const opening=Math.min(1,gate.phase+step*1.29);
      let obstructed=false;
      function consider(point,origin,radius,margin){
        const x=point.x-origin.x;
        const gap=Math.max(0,a-x,x-b);
        const dz=Math.abs(point.z-origin.z-z);
        distance=Math.min(distance,Math.hypot(gap*2.4,dz)-margin);
        // A sideways approach can put a body in the parking pocket.
        // Sweep both leading edges, including the hardware, before
        // translating either mesh. Allow the trailing edge to retreat.
        if(dz>radius+.10 || opening===gate.phase)return;
        for(const {left,right,travel,mesh} of gate.leaves){
          const sign=Math.sign(travel);
          const edge=(sign>0?right:left)+mesh.position.x;
          const advance=Math.abs(travel*smoothstep(opening,0,1)-mesh.position.x);
          const d=sign*(x-edge);
          if(d>=-radius && d<=advance+radius+.012)obstructed=true;
        }
      }
      for(const slot of trail.allSlots()){
        if(slot.cell!==cell)continue;
        const origin=slot.group.position;
        // Backpedalling can send the lens through the doorway before
        // the walker. Give the leaves enough lead for this part of the
        // boom, without opening earlier on a forward approach.
        const eye=trail.localEye;
        const toward=eye ? Math.sign(origin.z+z-p.z)*(eye.z-p.z) : 0;
        const lead=clamp((toward-.48)*.72,0,2.12);
        consider(p,origin,walkerShape.radius,lead);
        for(const {hero} of trail.cells.values()){
          if(hero?.follow || hero?.returning)
            consider(hero.pos,origin,hero.guide?.body.radius??hero.size*.45,hero.size*.45);
        }
      }
      if(distance<4.75)gate.opening=true;
      if(distance>5.66)gate.opening=false;
      if(gate.opening && obstructed)continue;
      const next=gate.opening ? opening : Math.max(0,gate.phase-step*.88);
      if(next===gate.phase)continue;
      poseGate(gate,next,cell.copies);
    }
  }
}
