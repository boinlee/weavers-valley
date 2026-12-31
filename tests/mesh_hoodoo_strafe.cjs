// Step off the painted trail at speed with the camera still among the
// undercuts. Test each direction on both sides of the two columns.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const m={trials:0,frames:0,blocked:0,lost:0,jumps:0,max:0,events:[],by:{}};
    for(const [row,col] of [[1,1],[-1,-1],[0,3]]){
      const info=extension(t.base,row,col).create().info,g=new Terrain(info.landscape,t.vision);
      const cell={terrain:g,info},slot={group:{position:new T.Vector3()},cell};
      const slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
      const {left}=g.paths.hoodoo;
      const pos=new T.Vector3(),anchor=new T.Vector3();
      try{
        for(const fps of [15,30,60])for(const aspect of [390/844,1180/740])
          for(const sign of [-1,1])for(const side of [-1,1])for(const depth of [2.25,2.7,3.14,3.6,4.3,4.9]){
            const rig=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new T.Vector3(),
              cameraTrack:null,cameraEase:null,armWidth:null,elevation:null,seatOffset:null,shoulderMix:.5,
              sweepPitch:0,pendingYaw:0});
            const yaw=sign<0?0:Math.PI;
            let prev;
            m.trials++;
            for(let f=0;f<fps*2;f++){
              const time=f/fps;
              const x=left+side*Math.max(0,Math.min(4.9,(time-.44)*4.2)),z=-4.58+sign*depth;
              pos.set(x,g.at(x,z),z);
              const boom=S.photo.traveler.boom(aspect,yaw);
              const k=rig.cameraFraction(pos,boom,L.eye,1/fps,yaw);
              const lens=pos.clone().addScaledVector(boom,k);
              lens.y+=1.02+(L.eye+rig.rise-1.02)*k;
              for(const h of [1.02,.46]){
                anchor.copy(pos);anchor.y+=h;
                if(g.collision.blocked(anchor,lens))m.blocked++;
              }
              const arm=lens.sub(pos);
              if(Math.hypot(arm.x,arm.z,arm.y-1.02)<.7)m.lost++;
              m.frames++;
              if(prev){
                const d=arm.distanceTo(prev);
                m.max=Math.max(m.max,d);
                if(d>.4){
                  m.jumps++;
                  const key=sign*depth;
                  m.by[key]=(m.by[key]||0)+1;
                  if(m.events.length<8)m.events.push([col,fps,aspect,sign,side,depth,x,rig.elevation,d].map(u=>+u.toFixed(3)));
                }
              }
              prev=arm;
            }
          }
      }finally{g.dispose();}
    }
    return m;
  });
  console.log(JSON.stringify(m),errors);
  assert.equal(m.trials,432);
  assert.equal(m.blocked+m.lost+m.jumps,0);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
