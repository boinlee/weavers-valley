// Approach each end of a single-file passage, turn at different depths,
// and immediately run back at the guide. Use the same generated triangles
// and the same controller as a live walk, without animation or rendering.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','pass',async({p,errors})=>{
  const result=await p.evaluate(async()=>{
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
      const m={biome:g.biome,runs:0,frames:0,contacts:0,blocked:0,excess:0,gap:10,peak:0,front:0,near:0,closest:10};
      out.push(m);
      try{
        const mid=g.paths.hoodoo.left,neck=(g.hoodoos[0].z+g.hoodoos[1].z)/2;
        for(const fps of [15,30,60])for(const side of [-1,1])for(const size of [.55,1.85,2.21])
          for(const offset of [-.4,0,.4])for(const depth of [-.6,.6,1.7]){
            m.runs++;
            const dt=1/fps,guide=new Companion(trail,size),x=mid+offset,entry=neck+4.9*side;
            const pos=new V(mid,0,entry+side*1.65),player=new V(),goal=new V(),q=new V();
            const steps=Math.ceil((4.9+depth)*fps/3.848);
            for(let k=0;k<=2*steps;k++){
              const z=entry-side*(4.9+depth)*Math.min(k,2*steps-k)/steps;
              player.set(x,g.at(x,z),z);
              const sign=k<steps?side:-side;
              goal.set(x+sign*.45*size,0,z-sign*Math.max(1.5,1.9*size));
              const move=guide.advance(pos,goal,dt,5.25,.05*size,player);
              const gap=Math.hypot(pos.x-x,pos.z-z)-guide.clearance;
              const excess=Math.hypot(move.x,move.z)-dt*5.25;
              if(gap<m.gap){m.gap=gap;m.at=[fps,side,size,offset,depth,k,steps,x,z,pos.x,pos.z];}
              m.peak=Math.max(m.peak,gap+guide.clearance);m.excess=Math.max(m.excess,excess);
              if(gap<-.002)m.contacts++;
              if(k===steps && (pos.z-z)*side<0)m.front++;
              q.set(pos.x,g.at(pos.x,pos.z),pos.z);
              if(g.collision.occupied(q,guide.body))m.blocked++;
              const d=Math.min(...g.hoodoos.map(c=>Math.hypot(q.x-c.x,q.z-c.z)-c.r-guide.body.radius));
              if(d<.1)m.near++;
              m.closest=Math.min(d,m.closest);m.frames++;
            }
          }
      }finally{g.dispose();src.dispose();}
    }
    return out;
  });
  for(const m of result)console.log('turn',JSON.stringify(m));
  assert.equal(result.length,2);assert.deepEqual(errors,[]);
  for(const m of result){
    assert.equal(m.contacts+m.blocked,0);
    assert(m.excess<.025 && m.peak<3.5);
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
