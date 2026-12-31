// Rehearse repeatable oblique approaches and fast camera swipes on a
// detached rig. Use the same triangles and controller as the playable walk.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','outcrop',async({p,errors})=>{
  const results=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const info=extension(t.base,1,0).create().info;
    const g=new Terrain(info.landscape,t.vision);
    const cell={terrain:g,info},slot={group:{position:new T.Vector3()},cell};
    const slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
    const b=g.crossing,V=T.Vector3,up=new V(0,1,0),pi=Math.PI;
    const stats={};
    const make=()=>({cases:0,frames:0,hits:0,boot:0,short:0,off:0,jumps:0,tall:0,
      min:9,max:0,lag:0,minK:1,events:[],error:0});
    try{
      for(const fps of [15,30,60])for(const aspect of [390/844,1180/740]){
        for(const side of [-1,1])for(const sign of [-1,1]){
          // Dimensions in the bridge's local coordinates. Move up to
          // 3.9 m/s and finish each orbit before measuring stored input.
          const sweep=(kind,x,z,endX,endZ,top,from,by)=>{
            const m=stats[kind]??=make(),dt=1/fps;
            const rig=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new V(),
              cameraTrack:null,cameraEase:null,armWidth:null,elevation:null,seatOffset:null,shoulderMix:.5,
              pendingYaw:0,sweepWait:0,arborRadius:undefined,galleryTurn:0,inGallery:false,index:0});
            let prev,heading=from,goal=heading,prevK=1,bob;
            const travel=Math.hypot(x-endX,z-endZ)/3.92;
            const start=.54+travel*.43,end=start+.38;
            m.cases++;
            for(let f=0;f<(Math.max(.54+travel,end)+1.57)*fps;f++){
              const time=f*dt,a=travel?T.MathUtils.clamp((time-.54)/travel,0,1):0;
              const pos=new V(b.x+T.MathUtils.lerp(x,endX,a),0,b.z+T.MathUtils.lerp(z,endZ,a));
              pos.y=g.support(pos.x,pos.z,top?Infinity:-Infinity);
              if(g.collision.occupied(pos,walkerShape)){m.hits++;continue;}
              bob=T.MathUtils.lerp(bob??pos.y,pos.y,1-Math.exp(-dt*16));
              const eye=L.eye+bob-pos.y;
              const next=from+by*T.MathUtils.clamp((time-start)/.38,0,1);
              const yaw=rig.sweepYaw(pos,heading+next-goal,aspect,dt,eye);
              goal=next;heading=yaw;
              const arm=S.photo.traveler.boom(aspect,yaw);
              const k=rig.cameraFraction(pos,arm,eye,dt,yaw);
              arm.multiplyScalar(k);arm.y=(eye+rig.rise-1.02)*k;
              const chest=pos.clone();chest.y+=1.02;
              const lens=chest.clone().add(arm);
              if(g.collision.blocked(chest,lens))m.off++;
              chest.y-=.56;
              if(g.collision.blocked(chest,lens))m.off++;
              chest.y-=.36;
              if(g.collision.blocked(chest,lens))m.boot++;
              arm.applyAxisAngle(up,-yaw);
              if(arm.length()<.7)m.short++;
              m.min=Math.min(m.min,arm.length());m.minK=Math.min(m.minK,k);
              if(rig.elevation>1.16)m.tall++;
              if(prev){
                const d=arm.distanceTo(prev);
                if(d>.4){
                  m.jumps++;
                  if(m.events.length<3)m.events.push([prev.x,prev.y,prev.z,arm.x,arm.y,arm.z,yaw,rig.shoulderMix,rig.sweepPitch||0,rig.arborRadius||0].map(v=>+v.toFixed(3)));
                }
                if(d>m.max){
                  m.max=d;
                  m.worst=[fps,aspect,x,z,endX,endZ,from,by,time,yaw,pos.x-b.x,pos.z-b.z,rig.elevation,prevK,k,d].map(x=>+x.toFixed(3));
                }
              }
              if(time>end && Math.abs(goal-yaw)>.01)m.lag=Math.max(m.lag,time-end);
              prev=arm;prevK=k;m.frames++;
            }
            m.error=Math.max(m.error,Math.abs(goal-heading));
          };
          const roll=sign*pi,across=side*pi/2;
          for(const [u,v] of [[2.57,3.6],[2.48,2.27],[2.64,4.8],[3.28,2.68]]){
            sweep('pier',u*side,v*sign,u*side,v*sign,false,sign*.14,roll);
          }
          for(const [u,v] of [[0,1.18],[1.73,.88],[2.23,1.05],[.54,.11]])
            sweep('inside',u*side,v*sign,u*side,v*sign,false,across+.06,roll);
          for(const [u,v] of [[1.06,.26],[1.02,3.65],[.18,1.22]])
            sweep('rail',u*side,v*sign,u*side,v*sign,true,sign*.16,roll);
          sweep('trunk',side*4.68,sign*5.48,side*4.23,sign*.12,false,0,0);
          sweep('pass',side*4.63,sign*1.35,-side*4.41,-sign*.85,false,across-.19,0);
          sweep('wall',side*2.64,sign*5.16,side*2.62,-sign*5.41,false,-across,0);
          sweep('corner',side*3.76,sign*4.68,side*2.49,sign*.12,false,sign*.18,roll);
          sweep('roof',side*.98,sign*6.62,-side*.73,-sign*6.52,true,0,0);
          sweep('exit',side*.54,sign*6.73,-side*3.86,sign*6.74,false,sign===1?pi:0,0);
          sweep('visor',side*.94,sign*4.92,side*1.0,-sign*4.92,true,-across,roll);
        }
      }
    }finally{g.dispose();}
    return stats;
  });
  for(const [label,r] of Object.entries(results))console.log(label,JSON.stringify(r));
  const all=Object.values(results);
  assert.equal(all.reduce((n,m)=>n+m.hits+m.off+m.boot+m.short+m.jumps,0),0);
  // A clear ray alone can still mean a view straight down onto the
  // character's head for the entire length of the wall.
  assert(results.wall.tall<results.wall.frames*.15);
  assert(all.every(r=>r.error<.001 && r.lag<1.1));
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.LANDSCAPE)await p.route('**/js/landscape.js*',r=>r.fulfill({path:process.env.LANDSCAPE,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
