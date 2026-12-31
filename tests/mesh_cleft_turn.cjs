// Reproduce a fast turn *while moving* through the overhangs. Use the
// running camera and generated BVHs without moving the actual player.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const m={trials:0,frames:0,blocked:0,lost:0,jumps:0,step:0,delay:0,missed:0,high:0,
      maxPitch:0,centre:0,minRadius:Infinity,clearance:Infinity,events:[],worst:[]};
    const pos=new T.Vector3(),up=new T.Vector3(0,1,0),a=new T.Vector3(),b=new T.Vector3();
    for(const [row,col] of [[1,1],[-1,-1],[0,3]]){
      const info=extension(t.base,row,col).create().info,g=new Terrain(info.landscape,t.vision);
      const cell={terrain:g,info},slot={group:{position:new T.Vector3()},cell};
      const slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
      const {left}=g.paths.hoodoo;
      try{
        for(const fps of [15,30,60])for(const aspect of [390/844,1180/740])
          for(const sign of [-1,1])for(const shift of [-.48,-.24,0,.24,.48])for(const spin of [-1,1]){
            const rig=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new T.Vector3(),
              cameraTrack:null,cameraEase:null,armWidth:null,elevation:null,seatOffset:null,shoulderMix:.5,
              sweepPitch:0,pendingYaw:0});
            const start=sign<0?0:Math.PI;
            let prev,yaw=start,goal=start;
            m.trials++;
            for(let f=0;f<=fps*3.2;f++){
              const time=f/fps;
              const x=left+shift,z=-4.58+sign*Math.min(5.4,(time-1.3)*4.1);
              pos.set(x,g.at(x,z),z);
              const next=start+spin*2*Math.PI*Math.max(0,Math.min(1,(time-.87)/.86));
              yaw=rig.sweepYaw(pos,yaw+next-goal,aspect,1/fps,L.eye);
              goal=next;
              const boom=S.photo.traveler.boom(aspect,yaw);
              const k=rig.cameraFraction(pos,boom,L.eye,1/fps,yaw);
              const lens=b.copy(pos).addScaledVector(boom,k);
              lens.y+=1.02+(L.eye+rig.rise-1.02)*k;
              for(const h of [1.02,.46]){
                a.copy(pos);a.y+=h;
                if(g.collision.blocked(a,lens))m.blocked++;
              }
              const nearest=g.collision.bvh.closestPointToPoint(lens,{},0,.36);
              if(nearest && nearest.distance<m.clearance){
                m.clearance=nearest.distance;
                m.tight=[row,col,fps,aspect,sign,shift,spin,time,z,yaw,rig.rockRadius,rig.elevation].map(n=>+n.toFixed(3));
              }
              const arm=lens.clone().sub(pos).applyAxisAngle(up,-yaw);
              const radius=Math.hypot(arm.x,arm.z,arm.y-1.02);
              m.minRadius=Math.min(m.minRadius,radius);
              m.maxPitch=Math.max(m.maxPitch,rig.elevation);
              if(!shift)m.centre=Math.max(m.centre,rig.elevation);
              if(rig.elevation>.8)m.high++;
              if(radius<.7)m.lost++;
              m.frames++;
              if(time>1.73 && Math.abs(goal-yaw)>.01)m.delay=Math.max(m.delay,time-1.73);
              if(prev){
                const d=arm.distanceTo(prev);
                if(d>m.step){
                  m.step=d;m.worst=[row,col,fps,aspect,sign,shift,spin,time,z,yaw,radius,rig.elevation].map(n=>+n.toFixed(3));
                }
                if(d>.4){
                  m.jumps++;
                  if(m.events.length<6)m.events.push([col,fps,aspect,sign,shift,spin,time,z,yaw,radius,rig.elevation,d].map(u=>+u.toFixed(3)));
                }
              }
              prev=arm;
            }
            if(Math.abs(yaw-goal)>.001)m.missed++;
          }
      }finally{g.dispose();}
    }
    return m;
  });
  console.log(JSON.stringify(m),errors);
  assert.equal(m.trials,360);
  assert.equal(m.blocked+m.lost+m.jumps+m.missed,0);
  assert(m.delay<.2 && m.centre<.55 && m.clearance>.055);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.RIG)for(const name of ['landscape','traveler','hoodoos','terrain']){
    await p.route('**/js/'+name+'.js*',r=>r.fulfill({path:require('node:path').join(process.env.RIG,name+'.js'),contentType:'application/javascript'}));
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
