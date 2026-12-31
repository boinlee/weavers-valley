// Sweep both shoulders of every fully reconstructed hill. Check the lens
// against the rendered terrain's collider independently of the pitch solver.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','tree',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain}=await import('./js/terrain.js');
    const {walkerShape}=await import('./js/pathcheck.js');
    const m={runs:0,frames:0,hits:0,off:0,low:0,short:0,jumps:0,tall:0,max:0,highest:0,total:0,events:[],details:[]};
    for(const stop of t.stops){
      const {info,sky}=await stop.prepare(undefined,'mesh');sky.dispose();
      const g=new Terrain(info.landscape,t.vision,info.fps);
      const cell={terrain:g,info},slot={cell,group:{position:new V()}},slots=new Map([[0,slot]]);
      try{
        for(const side of g.paths.heights.sides){
          if(!side.descent)continue;
          const {top,bottom,center}=side.descent;
          const start=m.frames,was=m.tall,prevJ=m.jumps;
          for(const fps of [15,30])for(const aspect of [390/844,1180/740])for(const dir of [1,-1])
          for(const shift of [-.16,0,.16]){
            const yaw=dir*side.sign*Math.PI/2,dt=1/fps;
            const rig=Object.assign(Object.create(t),{active:cell,slots,columns:new Map([[0,slots]]),index:0,column:0,
              cameraTrack:null,zero:new V(),cameraEase:null,elevation:null,armWidth:null,
              seatOffset:null,shoulderMix:0,pendingYaw:0,sweepWait:0,arborRadius:undefined,galleryTurn:0,inGallery:false});
            const length=Math.abs(top-bottom),n=Math.ceil(length/(3.86*dt));m.runs++;
            let last,bob;
            for(let j=-5;j<n+6;j++){
              const u=T.MathUtils.clamp(j/n,0,1),x=T.MathUtils.lerp(bottom,top,dir>0?u:1-u),z=center(x)+shift;
              const a=new V(x,g.at(x,z),z);
              if(g.collision.occupied(a,walkerShape))m.hits++;
              bob=T.MathUtils.lerp(bob??a.y,a.y,1-Math.exp(-dt*16));
              const eye=L.eye+bob-a.y;
              const arm=S.photo.traveler.boom(aspect,rig.sweepYaw(a,yaw,aspect,dt,eye));
              const k=rig.cameraFraction(a,arm,eye,dt,yaw);
              arm.multiplyScalar(k);arm.y=(eye+rig.rise-1.02)*k;
              const root=a.clone();root.y+=1.02;
              const lens=root.clone().add(arm);
              if(g.collision.blocked(root,lens))m.off++;
              root.y-=.56;
              if(g.collision.blocked(root,lens))m.low++;
              if(arm.length()<.75)m.short++;
              if(rig.elevation>.72)m.tall++;
              m.highest=Math.max(m.highest,rig.elevation);m.total+=rig.elevation;
              if(last){
                const d=last.distanceTo(arm);m.max=Math.max(m.max,d);
                if(d>.4){m.jumps++;if(m.events.length<5)m.events.push([stop.id,fps,dir,shift,x,z,d,k,rig.elevation]);}
              }
              last=arm;m.frames++;
            }
          }
          m.details.push([stop.id.slice(0,4),side.sign,m.frames-start,m.tall-was,m.jumps-prevJ]);
        }
      }finally{g.dispose();}
    }
    m.mean=m.total/m.frames;return m;
  });
  console.log('lens',JSON.stringify(m),errors);
  assert(m.runs>0 && m.frames>0,'No downhill path was tested');
  if(!process.env.LANDSCAPE)assert.equal(m.hits+m.off+m.low+m.short+m.jumps,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.LANDSCAPE)await p.route('**/js/landscape.js*',r=>r.fulfill({path:process.env.LANDSCAPE,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
