// Reproject rendered plank vertices and actual prop anchors. Compare an
// earlier world, under the same inferred camera, without replacing the save.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {play}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors,state,snap})=>{
  const results=await p.evaluate(async prior=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain,land=t.active.info.landscape;
    const {Terrain}=await import('./js/terrain.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const old=new Terrain(prior,null);
    const {entryOffset}=await import('./js/pathcheck.js');
    // Reflect the measured envelope to exercise a right-framed prop.
    const start=entryOffset(g,-.86),item=g.extras[0];
    const flip=o=>({...o,x:-o.x});
    const mirror=entryOffset({board:{...g.board,bowl:flip(g.board.bowl),object:flip(g.board.object)},
      landmarks:[],at:g.at,collision:{resolve:()=>false},extras:[{
        rest:item.rest.map((v,k)=>k%3===0?-v:v),
        frames:item.frames.map(row=>row.map((v,k)=>k%2===1?-v:v))}]},.86);
    if(Math.abs(start+mirror)>1e-6)throw Error('Asymmetric free lane');
    const {width:w,height:h,fx,fy,eye,pitch,originZ}=g.board.camera;
    function project(v){
      const cp=Math.cos(pitch),sp=Math.sin(pitch),x=v.x,y=eye-v.y,d=originZ-v.z;
      return [w/2+fx*x/(cp*d+sp*y),h/2+fy*(cp*y-sp*d)/(cp*d+sp*y)];
    }
    const V=THREE.Vector3,ray=new THREE.Ray(new V(),new V(0,-1,0));
    const surface=new MeshBVH(g.surface.geometry,{indirect:true});
    const fit=land.deck.plane;
    function inspect(terrain){
      const mark=kind=>terrain.landmarks.find(m=>m.kind===kind);
      const deck=mark('deck'),prop=mark('object'),bowl=mark('bowl'),bike=mark('tricycle');
      const [x,y,dx,dy]=land.objects[0].box;
      const error=(v,uv)=>{const [u,t]=project(v);return Math.hypot(u-uv[0],t-uv[1]);};
      const wheel=bike.wheels[bike.hub],body=terrain.extras[0];
      const result={prop:error(body.model.position,[x+dx/2,y+dy-1]),
        dish:Math.abs(project(new V(bowl.x,deck.y,bowl.z+bowl.r))[1]-land.bowl.box[1]-land.bowl.box[3]),
        hub:error(wheel,land.tricycle.wheel),saddle:error(bike.saddle,fit.cycle.pixels.seat),
        bar:error(bike.stem,fit.cycle.pixels.bar),grade:0,where:[],wheel:0,bad:0,rays:0,bottom:0};
      for(const wheel of bike.wheels)result.wheel=Math.max(result.wheel,
        Math.abs(terrain.at(wheel.x,wheel.z)+wheel.r-wheel.y));
      const attr=terrain.surface.geometry.attributes.position;
      const lines=[];
      const grooves=deck.grooves || Array.from({length:deck.count-1},(_,i)=>({
        id:i+1-deck.count/2,base:257*97+(i+1)*10*(Math.ceil((deck.end-deck.start)*5)+1),
        count:Math.ceil((deck.end-deck.start)*5)+1,stride:10}));
      for(const {id,base,count,stride} of grooves){
        const samples=[];
        for(let j=0;j<count;j++){
          const v=new V().fromBufferAttribute(attr,base+j*stride);
          if(Math.abs(v.z-(deck.start+j/(count-1)*(deck.end-deck.start)))>.00001)throw Error('Seam addressing');
          samples.push(project(v));
          if(terrain===g)for(const offset of [-.025,-.012,-.005,.0001,.006,.013,.023]){
            for(const delta of [.007,.101,.162]){
              const z=v.z+delta,x=v.x+offset;if(z>=deck.end)continue;
              ray.origin.set(x,1,z);const hit=surface.raycastFirst(ray,THREE.DoubleSide);
              if(!hit)throw Error('Missing plank');
              result.bad=Math.max(result.bad,Math.abs(hit.point.y-terrain.at(x,z)));result.rays++;
              result.bottom=Math.max(result.bottom,deck.y-hit.point.y);
            }
          }
        }
        lines.push({id,samples});
      }
      for(let i=-112;i<=-12;i++)for(let j=-145;j<-61;j++){
        const x=i/20,z=j/20,y=terrain.at(x,z);
        const slope=Math.hypot(terrain.at(x+.05,z)-y,terrain.at(x,z+.05)-y)/.05;
        if(slope>result.grade){result.grade=slope;result.where=[x,z];}
      }
      return {result,lines};
    }
    const result={before:inspect(old),after:inspect(g),matched:fit.seams,open:g.pathReport.unresolved};
    old.dispose();
    return result;
  },JSON.parse(fs.readFileSync(process.env.BOARD_BEFORE,'utf8')).landscape);
  fs.writeFileSync(process.env.BOARD_REPORT,JSON.stringify(results));
  const a=results.before.result,b=results.after.result;
  console.log(JSON.stringify([a,b,await state()]));
  assert(b.rays>8000 && b.bad<1e-5 && b.bottom>.0025 && b.bottom<.00281);
  assert(b.prop<.1 && b.dish<.1 && b.hub<.1 && b.saddle<3 && b.bar<3);
  assert(b.wheel<1e-5 && b.grade<.79);
  assert.deepEqual(results.open,[]);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
