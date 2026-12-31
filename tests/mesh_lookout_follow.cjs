// Immediate reversal at the summit, holding the guide at its top speed.
// Check both body sizes on each side of the original boulder.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','pass',async({p,errors})=>{
 const m=await p.evaluate(async()=>{
  const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
  const {Terrain}=await import('./js/terrain.js');
  const {extension}=await import('./js/extension.js');
  const {Companion}=await import('./js/companion.js');
  const out=[];
  for(const stop of t.stops){
   const {info,sky}=await stop.prepare(undefined,'mesh');sky.dispose();
   if(!['dune','snow'].includes(info.landscape.biome))continue;
   const src=new Terrain(info.landscape,t.vision),cell=extension({info,id:stop.id,terrain:src},1,1).create();
   const g=cell.terrain=new Terrain(cell.info.landscape,t.vision);
   const slot={group:{position:new V()},cell,row:0,col:0},slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
   const trail=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new V(),photo:{traveler:{shoulder:1}}});
   try{
    for(const line of g.paths.lookout.lines.slice(0,2))for(const size of [.55,2.21]){
     const c=new Companion(trail,size),pos=new V(line[0].x,0,line[0].z-1.7);
     const m={biome:g.biome,leg:line[0].x,size,frames:0,peak:0,blocked:0,gap:Infinity};out.push(m);
     const route=[...line,...line.slice(0,-1).reverse()];
     for(let j=1;j<route.length;j++){
      const a=route[j-1],b=route[j],l=Math.hypot(b.x-a.x,b.z-a.z),dx=(b.x-a.x)/l,dz=(b.z-a.z)/l;
      const n=Math.ceil(l*30/3.848);
      for(let i=0;i<n;i++){
       const x=a.x+dx*l*i/n,z=a.z+dz*l*i/n;
       const player=new V(x,g.at(x,z),z),r=Math.max(1.5,1.9*size),side=.45*size;
       const goal=new V(x+r*dx-side*dz,0,z+r*dz+side*dx);
       c.advance(pos,goal,1/30,5.25,.05*size,player);
       const d=Math.hypot(x-pos.x,z-pos.z);
       m.peak=Math.max(m.peak,d);m.gap=Math.min(m.gap,d-c.clearance);
       if(g.collision.occupied(new V(pos.x,g.at(pos.x,pos.z),pos.z),c.body))m.blocked++;
       m.frames++;
      }
     }
    }
   }finally{g.dispose();src.dispose();}
  }
  return out;
 });
 console.log(JSON.stringify(m),errors);
 assert.equal(m.length,8);
 assert(m.every(a=>a.frames>100 && a.peak<3 && a.blocked===0 && a.gap>=0));
 assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
