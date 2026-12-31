// Use real ground heights and both collision rays throughout the whole
// fork. The player may turn in either direction, even while running uphill.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('ef6178930ef9','pass',async({p,errors})=>{
  const report=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const up=new T.Vector3(0,1,0),pos=new T.Vector3(),q=new T.Vector3();
    const m={trials:0,frames:0,blocked:0,jumps:0,lost:0,missed:0,step:0,delay:0,clearance:Infinity,
      high:0,min:Infinity,events:[],near:[],worst:[]};
    for(const [row,col] of [[1,1],[-1,-1],[0,3],[3,0],[0,-3],[-3,0]]){
      const info=extension(t.base,row,col).create().info,g=new Terrain(info.landscape,t.vision);
      const cell={terrain:g,info},slot={group:{position:new T.Vector3()},cell};
      const slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
      try{
        const {lines}=g.paths.lookout;
        const ways=[...lines[0],...lines[1].slice(0,-1).reverse(),...lines[1].slice(1),...lines[2].slice(1)];
        const route=[];
        let total=0;
        for(const [i,p] of ways.slice(1).entries()){
          const a=ways[i],dx=p.x-a.x,dz=p.z-a.z,len=Math.hypot(dx,dz);
          total+=len;
          route.push({a,dx,dz,len,end:total});
        }
        for(const fps of [15,30,60])for(const aspect of [390/844,1180/740])for(const mode of [-1,0,1]){
          const rig=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new T.Vector3(),
            cameraTrack:null,cameraEase:null,armWidth:null,elevation:null,seatOffset:null,shoulderMix:0,
            sweepPitch:0,pendingYaw:0,rockRadius:null});
          let yaw=Math.PI,goal=yaw,last;
          m.trials++;
          for(let f=0;f<=(total/4.2+.85)*fps;f++){
            const time=f/fps,d=Math.min(total,time*4.2);
            const b=route.find(r=>r.end>=d),u=1-(b.end-d)/b.len;
            const x=b.a.x+u*b.dx,z=b.a.z+u*b.dz;
            pos.set(x,g.at(x,z),z);
            const next=Math.PI+mode*d*1.4;
            yaw=rig.sweepYaw(pos,yaw+next-goal,aspect,1/fps,L.eye);goal=next;
            const boom=S.photo.traveler.boom(aspect,yaw);
            const k=rig.cameraFraction(pos,boom,L.eye,1/fps,yaw);
            const lens=pos.clone().addScaledVector(boom,k);
            lens.y+=1.02+(L.eye+rig.rise-1.02)*k;
            const near=g.collision.bvh.closestPointToPoint(lens,{},0,.5);
            for(const h of [1.02,.46]){
              q.copy(pos);q.y+=h;
              if(g.collision.blocked(q,lens))m.blocked++;
            }
            const arm=lens.sub(pos).applyAxisAngle(up,-yaw);
            const radius=Math.hypot(arm.x,arm.y-1.02,arm.z);
            const info=()=>[row,col,fps,aspect,mode,x,z,yaw,rig.elevation,radius].map(k=>+k.toFixed(3));
            if(near && near.distance<m.clearance){m.clearance=near.distance;m.near=info();}
            if(last){
              const step=last.distanceTo(arm);
              if(step>m.step){m.step=step;m.worst=info();}
              if(step>.4){m.jumps++;if(m.events.length<6)m.events.push([...info(),step]);}
            }
            if(radius<.7)m.lost++;
            if(d===total && Math.abs(goal-yaw)>.01)m.delay=Math.max(m.delay,time-total/4.2);
            m.min=Math.min(m.min,radius);
            m.high=Math.max(m.high,rig.elevation);
            last=arm;m.frames++;
          }
          if(Math.abs(goal-yaw)>.001)m.missed++;
        }
      }finally{g.dispose();}
    }
    return m;
  });
  console.log(JSON.stringify(report),errors);
  assert.equal(report.trials,108);
  assert.equal(report.blocked+report.jumps+report.lost+report.missed,0);
  assert(report.delay<.12 && report.clearance>.1);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
