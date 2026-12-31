// Run obliquely across both shoulders of a pass. Hold the camera aimed
// through the gap even when the player starts moving across the slope.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','tree',async({p,errors})=>{
  const stats=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain}=await import('./js/terrain.js');
    const {extension}=await import('./js/extension.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const stats={};
    for(const row of [1,2,3,4]){
      const info=extension(t.base,row,0).create().info;
      const g=new Terrain(info.landscape,t.vision);
      const cell={terrain:g,info},slot={group:{position:new V()},cell};
      const slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
      const {climb,plan}=g.paths.district,c=plan.bank.crest;
      try{
        for(const fps of [15,30,60])for(const aspect of [390/844,1180/740]){
          for(const side of [-1,1])for(const back of [1,-1])for(const angle of [0,.13,-.13]){
            const name=back===1?'outward':'return';
            const m=stats[name]??={cases:0,frames:0,off:0,short:0,hits:0,jumps:0,tall:0,max:0,events:[],blocked:0,crest:0};
            const rig=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new V(),
              cameraTrack:null,cameraEase:null,armWidth:null,elevation:null,seatOffset:null,shoulderMix:.5,
              pendingYaw:0,sweepWait:0,arborRadius:undefined,galleryTurn:0,inGallery:false,index:0});
            const line=[climb[0],c,climb.at(-3),{x:c.x+side*3.1,z:climb.at(-1).z}];
            if(back<0)line.reverse();
            const dt=1/fps,yaw=(back<0?Math.PI:0)+angle;
            let prev,bob;
            m.cases++;
            for(let i=1;i<line.length;i++){
              const a=line[i-1],b=line[i],d=Math.hypot(b.x-a.x,b.z-a.z);
              const n=Math.ceil(fps*d/3.92);
              for(let f=i===1?-Math.ceil(.41*fps):1;f<=n+Math.ceil(.26*fps);f++){
                const u=T.MathUtils.clamp(f/n,0,1),x=a.x+u*(b.x-a.x),z=a.z+u*(b.z-a.z);
                const pos=new V(x,g.at(x,z),z);
                if(g.collision.occupied(pos,walkerShape))m.hits++;
                bob=T.MathUtils.lerp(bob??pos.y,pos.y,1-Math.exp(-dt*16));
                const eye=L.eye+bob-pos.y;
                const arm=S.photo.traveler.boom(aspect,rig.sweepYaw(pos,yaw,aspect,dt,eye));
                const k=rig.cameraFraction(pos,arm,eye,dt,yaw);
                arm.multiplyScalar(k);arm.y=(eye+rig.rise-1.02)*k;
                const chest=pos.clone();chest.y+=1.02;
                const lens=chest.clone().add(arm);
                if(g.collision.blocked(chest,lens))m.off++;
                chest.y-=.56;
                if(g.collision.blocked(chest,lens))m.blocked++;
                if(arm.length()<.7)m.short++;
                if(rig.elevation>1.16)m.tall++;
                if(!angle && b===c && f===n+Math.ceil(.26*fps))m.crest=Math.max(m.crest,rig.elevation);
                if(prev){
                  const delta=arm.distanceTo(prev);
                  if(delta>.4){
                    m.jumps++;
                    if(m.events.length<6)m.events.push([row,fps,aspect,side,angle,x-c.x,z-c.z,rig.elevation,delta].map(v=>+v.toFixed(3)));
                  }
                  if(delta>m.max){
                    m.max=delta;
                    m.worst=[row,fps,aspect,side,angle,x-c.x,z-c.z,rig.elevation,delta,k].map(v=>+v.toFixed(3));
                  }
                }
                prev=arm;m.frames++;
              }
            }
          }
        }
      }finally{g.dispose();}
    }
    return stats;
  });
  for(const [k,m] of Object.entries(stats))console.log(k,JSON.stringify(m));
  for(const m of Object.values(stats)){
    assert.equal(m.hits+m.off+m.blocked+m.short+m.jumps,0);
    assert(m.crest<.55);
  }
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.LANDSCAPE)await p.route('**/js/landscape.js*',r=>r.fulfill({path:process.env.LANDSCAPE,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
