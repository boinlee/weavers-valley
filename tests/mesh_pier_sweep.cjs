// Rehearse both shoulders and oblique turns on the actual arch and ridge.
// This detached rig uses the live walk's terrain, tree and arch triangles.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','arch',async({p,errors})=>{
  const all=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain,a=g.arch;
    const {walkerShape}=await import('./js/pathcheck.js');
    const {ridgeView}=await import('./js/ridgeview.js');
    const V=T.Vector3,up=new V(0,1,0),cell={terrain:g,info:t.active.info};
    const slot={group:{position:new V()},cell,col:0,row:0};
    const slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
    const stats={},smooth=T.MathUtils.smoothstep;
    const signs=g.landmarks.filter(o=>o.kind==='waypost');
    const pivots=[...a.feet,...signs];
    // At the centre of the arch, check that switching to first person
    // and both directions of manual pitch suppress the automatic lens.
    for(const [third,pitch] of [[false,0],[true,.4],[true,-.4]]){
      const rig=Object.assign(Object.create(t),{active:cell,slots,columns,
        ridgeLens:{wide:.18,tilt:.4,third:true}});
      const pos=new V(a.x,a.y,a.z);
      const cam={position:new V(0,3,.4),parent:{position:pos},rotation:{x:-1.23},aspect:1.5,fov:62};
      const zoom=ridgeView(rig,cam,pos,0,pitch,third,1/30,1);
      if(zoom!==1 || cam.rotation.x!==-1.23)throw Error('Ridge lens overrides manual aim');
    }
    for(const fps of [15,30,60])for(const aspect of [390/844,1180/740]){
      for(const foot of pivots)for(const spin of [-1,1]){
        const post=foot.kind==='waypost';
        const side=post?foot.sign:Math.sign(foot.x-a.x);
        const test=(kind,offset,z0,z1,from,by)=>{
          const m=stats[kind]??={trials:0,frames:0,blocked:0,low:0,short:0,jumps:0,steep:0,skipped:0,miss:0,
            min:10,high:-1,delta:0,step:0,lag:0,events:[],worst:[],errors:[]};
          const rig=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new V(),
            cameraTrack:null,cameraEase:null,armWidth:null,elevation:null,seatOffset:null,shoulderMix:0,
            sweepPitch:0,pendingYaw:0,sweepWait:0,ridgeLens:null,faceFrame:null,rockRadius:null,pairMix:0,pairLift:0});
          const pos=new V(foot.x+side*offset,0,foot.z+z0),dt=1/fps;
          pos.y=g.at(pos.x,pos.z);
          if(g.collision.occupied(pos,walkerShape)){m.skipped++;return;}
          const dur=Math.abs(z1-z0)/3.91,start=.33+dur*.42,end=start+.43;
          const camera={position:new V(),parent:{position:new V()},rotation:{},aspect,fov:62};
          let prev,bob,goal=from,yaw=from,last;
          m.trials++;
          for(let f=0;f<Math.ceil((Math.max(end,dur+.33)+1.17)*fps);f++){
            const time=f*dt,z=foot.z+T.MathUtils.lerp(z0,z1,dur?T.MathUtils.clamp((time-.33)/dur,0,1):0);
            // A blocked test keeps pressing on the solid at running speed.
            const move=T.MathUtils.clamp(z-pos.z,-3.91*dt,3.91*dt);
            const n=Math.max(1,Math.ceil(Math.abs(move)/.078)),dz=move/n;
            for(let i=0;i<n;i++){
              pos.z+=dz;pos.y=g.at(pos.x,pos.z);g.resolveWalker(pos,walkerShape);
            }
            pos.y=g.at(pos.x,pos.z);
            bob=T.MathUtils.lerp(bob??pos.y,pos.y,1-Math.exp(-16*dt));
            const eye=L.eye+bob-pos.y,next=from+by*smooth(time,start,end);
            yaw=rig.sweepYaw(pos,yaw+next-goal,aspect,dt,eye);goal=next;
            const boom=S.photo.traveler.boom(aspect,yaw);
            const k=rig.cameraFraction(pos,boom,eye,dt,yaw,aspect);
            boom.multiplyScalar(k);boom.y=1.02+(eye+rig.rise-1.02)*k;
            const lens=pos.clone().add(boom);
            const chest=pos.clone();chest.y+=1.02;
            if(g.collision.blocked(chest,lens))m.blocked++;
            chest.y-=.56;if(g.collision.blocked(chest,lens))m.low++;
            camera.parent.position.y=bob;
            camera.position.copy(boom);camera.position.y+=pos.y-bob;
            camera.rotation.x=-.145-rig.tilt;
            ridgeView(rig,camera,pos,yaw,0,true,dt,1);
            const down=-camera.rotation.x*180/Math.PI;
            if(down>=60)m.steep++;
            if(last!=null)m.delta=Math.max(m.delta,Math.abs(last-down));
            m.high=Math.max(m.high,down);last=down;
            const arm=boom.clone().applyAxisAngle(up,-yaw);
            const radius=Math.hypot(arm.x,arm.y-1.02,arm.z);
            if(radius<.7)m.short++;
            m.min=Math.min(m.min,radius);
            const info=()=>[fps,aspect,side,spin,offset,z0,z1,time,pos.x,pos.z,yaw,rig.elevation,k,rig.sweepPitch].map(v=>+v.toFixed(3));
            if(prev){
              const step=prev.distanceTo(arm);
              if(step>m.step){m.step=step;m.worst=info();}
              if(step>.4){m.jumps++;if(m.events.length<5)m.events.push([...info(),step]);}
            }
            if(time>end && Math.abs(goal-yaw)>.01)m.lag=Math.max(m.lag,time-end);
            prev=arm;m.frames++;
          }
          if(Math.abs(goal-yaw)>.001){m.miss++;m.errors.push([offset,z0,fps,aspect,spin,side]);}
        };
        if(post){
          for(const d of [-.52,-.4,-.33,-.2,-.1,0,.04,.135,.26,.32,.43,.54]){
            test('post',d,spin*2.2,-spin*2.2,spin>0?0:Math.PI,0);
            test('postTurn',d,spin*2.2,0,spin>0?0:Math.PI,Math.PI*side);
          }
          for(const gap of [1.205,1.31,1.48]){
            for(const offset of [-.14,0,.14]){
              test('tip',offset,spin*gap,spin*gap,spin>0?0:Math.PI,side*Math.PI);
              test('tipBack',offset,spin*gap,spin*gap,spin>0?Math.PI:0,side*Math.PI);
            }
          }
          for(const z of [-.85,-.37,0,.37,.85]){
            test('face',spin*.508,z,z,spin*side*Math.PI/2,Math.PI);
            test('cheek',spin*.523,z,z,spin*side*Math.PI/2,-Math.PI);
          }
          continue;
        }
        for(const gap of [1.52,1.85,2.22]){
          test('outer',gap,.07,.07,side*Math.PI/2,spin*Math.PI);
          test('corner',gap,spin*1.27,spin*1.27,.14,spin*Math.PI);
          test('bank',gap,3.15*spin,-3.15*spin,0,0);
        }
        test('moving',1.84,-3.25*spin,3.25*spin,side*Math.PI/2,spin*Math.PI);
        test('inside',-1.75,0,0,.06,spin*Math.PI);
      }
    }
    return stats;
  });
  for(const [key,row] of Object.entries(all))console.log(key,JSON.stringify(row,(_,v)=>typeof v==='number'?+v.toFixed(4):v));
  assert.deepEqual(errors,[]);
  for(const key of ['outer','corner','bank','moving','inside','post','postTurn','tip','tipBack','face','cheek']){
    const r=all[key];
    assert(r.trials>0 && r.frames>0 && r.trials>r.skipped,key);
    assert.equal(r.blocked+r.low+r.short+r.jumps+r.miss,0,key);
    assert(r.lag<.96,key);
    // The reverse sweep starts with the plank directly behind the lens.
    assert(r.steep/r.frames<(key==='tipBack'?.22:.075),key);
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
