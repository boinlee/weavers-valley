// Turn from the stone stack to the valley, then either walk on or double
// back along the same ridge. These inputs never engage the focus control.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('efe37d174752','pass',async({p,errors})=>{
  const stats=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain}=await import('./js/terrain.js');
    const {Companion}=await import('./js/companion.js');
    const stats={trials:0,paths:0,frames:0,blocked:0,touch:0,worst:0,far:0,drift:0,detours:0,excess:0,maxDrop:0,stuck:0,bad:[],miss:[]};
    for(const stop of t.stops){
      const info=await (await fetch('/api/worlds/'+stop.id+'/world.json')).json();
      const g=new Terrain(info.landscape,t.vision,info.fps);
      g.connectSides(true);
      const slot={cell:{terrain:g,info},group:{position:new V()},row:0,col:0},slots=new Map([[0,slot]]);
      const tr=Object.assign(Object.create(t),{zero:new V(),slots,columns:new Map([[0,slots]]),photo:{traveler:{shoulder:1}}});
      try{
        for(const {shelf:s,sign} of g.paths.heights.sides){
          if(!s)continue;
          stats.paths++;
          for(const size of [.48,2.36])for(const fps of [15,30])for(const shoulder of [1,-1])
          for(const from of [1,-1])for(const back of [true,false]){
            tr.photo.traveler.shoulder=shoulder;
            const c=new Companion(tr,size),mid=(s.from+s.to)/2,span=(s.to-s.from)/2;
            const pos=new V(sign*(mid+from*span),0,s.path(mid+from*span)-1.65);
            const player=new V(),goal=new V(),q=new V(),pin=new V(),dt=1/fps;
            const m=[stop.id,sign,size,fps,shoulder,from,back];
            stats.trials++;
            const tick=(u,yaw,stage)=>{
              const z=s.path(u);player.set(sign*u,g.at(sign*u,z),z);
              const a=Math.max(1.5,1.9*size),b=.45*size,dx=Math.sin(yaw),dz=Math.cos(yaw);
              goal.set(player.x-a*dx+b*dz,0,z-a*dz-b*dx);
              const limit=T.MathUtils.lerp(T.MathUtils.clamp(size*1.45,2.35,3.8),5.25,T.MathUtils.smoothstep(pos.distanceTo(goal),1.1,4.3));
              const mv=c.advance(pos,goal,dt,limit,.05*size,player);
              const gap=Math.hypot(pos.x-player.x,pos.z-player.z);
              q.set(pos.x,g.at(pos.x,pos.z),pos.z);
              const hit=g.collision.occupied(q,c.body),err=c.clearance-gap;
              if(hit)stats.blocked++;
              if(err>.002)stats.touch++;
              if((hit || err>.002) && stats.bad.length<6)stats.bad.push([...m,stage,player.x,player.z,pos.x,pos.z,err]);
              stats.worst=Math.max(stats.worst,err);stats.far=Math.max(stats.far,gap);
              stats.excess=Math.max(stats.excess,mv.length()-5.25*dt);
              if(stage==='wait')pin.copy(pos);
              if(stage==='turn')stats.drift=Math.max(stats.drift,pin.distanceTo(pos));
              stats.frames++;
            };
            const n=Math.ceil(span*fps/3.8),yaw=sign*from*Math.PI/2;
            for(let j=0;j<=n;j++)tick(mid+from*span*(1-j/n),yaw,'climb');
            for(let j=0;j<fps*2;j++)tick(mid,0,'wait');
            stats.maxDrop=Math.max(stats.maxDrop,player.y-q.y);
            if(Math.abs(pos.x-player.x)<.55 || Math.hypot(pos.x-player.x,pos.z-player.z)>3.55){
              stats.detours++;if(stats.miss.length<4)stats.miss.push([...m,pos.x,pos.z]);
            }
            for(let j=0;j<fps*1.5;j++)tick(mid,yaw*Math.min(1,2*j/fps),'turn');
            const exit=back?from:-from;
            for(let j=1;j<=n;j++)tick(mid+exit*span*j/n,back?-yaw:yaw,'leave');
            for(let j=0;j<fps;j++)tick(mid+exit*span,0,'exit');
            if(pos.distanceTo(goal)>6.5)stats.stuck++;
          }
        }
      }finally{g.dispose();}
    }
    return stats;
  });
  console.log('check',JSON.stringify(stats));assert.deepEqual(errors,[]);
  assert(stats.trials>0 && stats.paths>0 && stats.far<7 && stats.excess<.025);
  assert.equal(stats.blocked+stats.touch+stats.stuck+stats.detours,0);
  assert(stats.drift<.06);
}).catch(e=>{console.error(e);process.exitCode=1;});
