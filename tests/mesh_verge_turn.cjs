// Follow a single-file track out of both ends. While standing at the fork,
// pan all the way around and run back (also test a reversal without a stop).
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
      const src=new Terrain(info.landscape,t.vision);
      for(const [row,col] of [[1,1],[-1,-1],[0,3]]){
        const cell=extension({info,id:stop.id,terrain:src},row,col).create();
        const g=cell.terrain=new Terrain(cell.info.landscape,t.vision);
        const slot={group:{position:new V()},cell,row:0,col:0},slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
        const trail=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new V(),photo:{traveler:{shoulder:1}}});
        const lane=g.paths.hoodoo,mid=lane.left,neck=(g.hoodoos[0].z+g.hoodoos[1].z)/2;
        const m={biome:g.biome,row,runs:0,frames:0,contacts:0,blocked:0,excess:0,gap:10,peak:0,rest:0,
          clear:0,wait:0,drift:0,near:0,rev:0,failures:[]};
        out.push(m);
        try{
          for(const fps of [15,30,60])for(const side of [-1,1])
            for(const offset of [-.38,0,.38])for(const pause of [0,2.2]){
              const snow=g.biome==='snow',size=snow?1.839:1.857;
              const guide=new Companion(trail,size),dt=1/fps;
              guide.sweep=new T.Sphere(new V(),snow?1.39:1.295);
              guide.sweepHeight=snow?1.464:1.729;guide.headRoom=snow ? .79 : 0;
              const start=neck-3.15*side,end=side<0?lane.back:lane.nose;
              const pos=new V(mid,0,start-side*1.91),player=new V(),goal=new V(),q=new V();
              const steps=Math.ceil(Math.abs(end-start)*fps/3.848),stay=Math.round(pause*fps);
              let rest;
              m.runs++;
              for(let k=0;k<=2*steps+stay;k++){
                const moving=k<steps || k>steps+stay;
                const f=Math.min(1,Math.min(k,2*steps+stay-k)/steps);
                const z=start+f*(end-start),x=mid+offset;
                const yaw=(side<0?0:Math.PI)+(k<steps?0:k>steps+stay?Math.PI:
                  (k-steps)/Math.max(1,stay)*2*Math.PI);
                player.set(x,g.at(x,z),z);
                const front=1.9*size,edge=.45*size;
                goal.set(x-front*Math.sin(yaw)+edge*Math.cos(yaw),0,z-front*Math.cos(yaw)-edge*Math.sin(yaw));
                const move=guide.advance(pos,goal,dt,5.25,.05*size,player);
                const d=Math.hypot(pos.x-x,pos.z-z),gap=d-guide.clearance;
                const excess=Math.hypot(move.x,move.z)-dt*5.25;
                m.frames++;m.gap=Math.min(gap,m.gap);m.peak=Math.max(m.peak,d);m.excess=Math.max(m.excess,excess);
                const blocked=g.collision.occupied(q.set(pos.x,g.at(pos.x,pos.z),pos.z),guide.body);
                if(blocked)m.blocked++;
                if(gap<-.002)m.contacts++;
                if((blocked || gap<-.002 || excess>.025 || d>3.5) && m.failures.length<3)
                  m.failures.push([fps,side,offset,pause,k,steps,pos.x,pos.z,x,z,gap,d]);
                if(!moving && k-steps>fps*1.18){
                  if(!rest){
                    rest=pos.clone();
                    if(side<0){
                      m.wait++;
                      if(Math.abs(pos.x-x)>.94)m.clear++;
                    }
                  }
                  const dr=Math.hypot(rest.x-pos.x,rest.z-pos.z);
                  m.drift=Math.max(m.drift,dr);
                  m.rest++;
                }
                if(moving && Math.abs(z-neck)<.81 && Math.abs(pos.x-mid)<1.15)m.near++;
                if(k>steps+stay && Math.abs(z-neck)<.92 && Math.abs(pos.z-neck)<2.8)m.rev++;
              }
            }
        }finally{g.dispose();}
      }
      src.dispose();
    }
    return out;
  });
  for(const m of result)console.log('verge',JSON.stringify(m));
  assert.equal(result.length,6);assert.deepEqual(errors,[]);
  assert(result.reduce((sum,m)=>sum+m.clear,0)>=42);
  for(const m of result){
    assert.equal(m.contacts+m.blocked,0);
    assert(m.excess<.025 && m.peak<3.5 && m.near>0 && m.rev>0);
    assert(m.drift<.03 && m.wait===9);
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
