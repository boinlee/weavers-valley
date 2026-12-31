// Feed the same oblique glances to the live camera solver on both sides
// of a pass. This complements, and does not move, the player in the live walk.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  const report=await p.evaluate(async pillars=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const up=new T.Vector3(0,1,0);
    const stats={trials:0,frames:0,blocked:0,lost:0,jumps:0,arm:0,pitch:0,off:0,delay:0,events:[]};
    for(const col of pillars?[-3,3]:[-1,2]){
      const info=extension(t.base,0,col).create().info;
      const g=new Terrain(info.landscape,t.vision);
      const cell={terrain:g,info},slot={group:{position:new T.Vector3()},cell};
      const slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
      const {left,right}=pillars?g.paths.hoodoo:g.paths.ice;
      const stations=pillars?g.hoodoos.map(c=>[left,c.z]):[left,right].map(x=>[x,g.iceColumns[1].z]);
      try{
        for(const fps of [15,30,60])for(const aspect of [390/844,1180/740]){
          for(const [x,z] of stations)for(const direction of [-1,1])for(const side of [-1,1]){
            const rig=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new T.Vector3(),
              cameraTrack:null,cameraEase:null,armWidth:null,elevation:null,seatOffset:null,shoulderMix:.5});
            const pos=new T.Vector3(x+.1*side,0,z+.16*direction);
            pos.y=g.at(pos.x,pos.z);
            let prev,heading=side*.19,goal=heading;
            stats.trials++;
            for(let f=0;f<=3*fps;f++){
              const time=f/fps;
              const next=side*.19+direction*Math.PI*Math.max(0,Math.min(1,(time-.35)/.42));
              const yaw=rig.sweepYaw(pos,heading+next-goal,aspect,1/fps,L.eye);
              goal=next;heading=yaw;
              const boom=S.photo.traveler.boom(aspect,yaw);
              const k=rig.cameraFraction(pos,boom,L.eye,1/fps,yaw);
              const lens=pos.clone().addScaledVector(boom,k);
              lens.y+=1.02+(L.eye+rig.rise-1.02)*k;
              const a=pos.clone();a.y+=1.02;
              if(g.collision.blocked(a,lens))stats.blocked++;
              a.y-=.56;
              if(g.collision.blocked(a,lens))stats.blocked++;
              const arm=lens.sub(pos).applyAxisAngle(up,-yaw);
              if(Math.hypot(arm.x,arm.z,arm.y-1.02)<.7)stats.lost++;
              stats.frames++;
              if(prev){
                const d=arm.distanceTo(prev);
                stats.arm=Math.max(stats.arm,d);
                if(d>.4){
                  stats.jumps++;
                  if(stats.events.length<6)stats.events.push([col,fps,aspect,x,direction,side,f,yaw,rig.elevation,d].map(u=>+u.toFixed(3)));
                }
              }
              if(time>.77 && Math.abs(goal-yaw)>.01)stats.delay=Math.max(stats.delay,time-.77);
              prev=arm;
            }
            stats.off=Math.max(stats.off,Math.abs(goal-heading));
            stats.pitch=Math.max(stats.pitch,rig.elevation);
          }
        }
      }finally{g.dispose();}
    }
    return stats;
  },process.env.HOODOO==='1');
  console.log(JSON.stringify(report),errors);
  assert.equal(report.trials,96);
  assert.equal(report.blocked+report.lost+report.jumps,0);
  assert(report.off<.001 && report.pitch<.55 && report.delay<.85);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
