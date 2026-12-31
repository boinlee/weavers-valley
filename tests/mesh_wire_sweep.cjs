// Sweep a separate camera around the active walk's real fence triangles.
// Exercise both normals, posts, cable centres, and the ends of each row.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','wire',async({p,errors})=>{
  const all=await p.evaluate(async()=>{
    const {S,L,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain;
    const {walkerShape}=await import('./js/pathcheck.js');
    const {ridgeView}=await import('./js/ridgeview.js');
    const V=T.Vector3,up=new V(0,1,0),cell={terrain:g,info:t.active.info};
    const slot={group:{position:new V()},cell,col:0,row:0};
    const slots=new Map([[0,slot]]),columns=new Map([[0,slots]]);
    const stats={},smooth=T.MathUtils.smoothstep;
    for(const [third,pitch] of [[false,0],[true,.4],[true,-.4]]){
      const rig=Object.assign(Object.create(t),{active:cell,slots,columns,index:0,atWire:1,
        ridgeLens:{wide:.18,tilt:.4,third:true}});
      const camera={position:new V(0,3,.4),parent:{position:new V()},rotation:{x:-1.2},aspect:.5,fov:62};
      const zoom=ridgeView(rig,camera,new V(),0,pitch,third,1/30,1);
      if(zoom!==1 || camera.rotation.x!==-1.2)throw Error('Wire view overrides manual aim');
    }
    const rows=g.landmarks.filter(o=>o.oblique);
    const spans=rows.flatMap(o=>o.spans);
    for(const fps of [15,30,60])for(const aspect of [390/844,1180/740]){
      for(const [index,{footprint:{a,b}}] of spans.entries())for(const side of [-1,1]){
        const len=Math.hypot(b.x-a.x,b.z-a.z),u=(b.x-a.x)/len,v=(b.z-a.z)/len;
        const nx=-v*side,nz=u*side,face=Math.atan2(nx,nz);
        const at=(gap,along)=>new V(a.x+nx*gap+u*along,0,a.z+nz*gap+v*along);
        const test=(kind,gap,along,dn,ds,from,by,speed=3.91,aim=.43,delay=.42,warm=.33)=>{
          const m=stats[kind]??={trials:0,frames:0,blocked:0,low:0,short:0,jumps:0,steep:0,skipped:0,miss:0,
            delay:[],stall:0,stuck:0,halt:0,pan:0,panStep:0,sum:0,peak:0,min:10,high:-1,delta:0,step:0,lag:0,events:[],worst:[],errors:[]};
          const rig=Object.assign(Object.create(t),{active:cell,slots,columns,zero:new V(),
            index:0,atWire:0,wireRadius:null,wireSlide:null,cameraTrack:null,cameraEase:null,armWidth:null,elevation:null,seatOffset:null,shoulderMix:0,
            sweepPitch:0,pendingYaw:0,sweepWait:0,ridgeLens:null,faceFrame:null,rockRadius:null,pairMix:0,pairLift:0});
          const pos=at(gap,along),dt=1/fps;
          pos.y=g.at(pos.x,pos.z);
          if(g.collision.occupied(pos,walkerShape)){m.skipped++;return;}
          const dur=Math.hypot(dn,ds)/speed,start=warm+dur*delay,end=start+aim;
          const camera={position:new V(),parent:{position:new V()},rotation:{},aspect,fov:aspect<1 ? 62 : 50};
          let prev,bob,goal=from,yaw=from,last,settled,stall=0,pan=0;
          m.trials++;
          for(let f=0;f<Math.ceil((Math.max(end,dur+warm)+1.17)*fps);f++){
            const time=f*dt,q=dur?T.MathUtils.clamp((time-warm)/dur,0,1):0;
            const move=at(gap+dn*q,along+ds*q).sub(pos);move.y=0;
            move.clampLength(0,speed*dt);
            const n=Math.max(1,Math.ceil(move.length()/.078));
            for(let i=0;i<n;i++){
              pos.addScaledVector(move,1/n);pos.y=g.at(pos.x,pos.z);g.resolveWalker(pos,walkerShape);
            }
            pos.y=g.at(pos.x,pos.z);
            bob=T.MathUtils.lerp(bob??pos.y,pos.y,1-Math.exp(-16*dt));
            const eye=L.eye+bob-pos.y,next=from+by*smooth(time,start,end);
            const previous=yaw;
            yaw=rig.sweepYaw(pos,yaw+next-goal,aspect,dt,eye);goal=next;
            if(time>=end && settled==null && Math.abs(goal-yaw)<=.01)settled=time-end;
            if(Math.abs(goal-yaw)>.12 && Math.abs(previous-yaw)<.001){
              stall+=dt;m.halt++;m.stall=Math.max(m.stall,stall);
            }else stall=0;
            const boom=S.photo.traveler.boom(aspect,yaw);
            const k=rig.cameraFraction(pos,boom,eye,dt,yaw,aspect);
            boom.multiplyScalar(k);boom.y=1.02+(eye+rig.rise-1.02)*k;
            const lens=pos.clone().add(boom);
            const chest=pos.clone();chest.y+=1.02;
            if(g.collision.blocked(chest,lens))m.blocked++;
            chest.y-=.56;if(g.collision.blocked(chest,lens))m.low++;
            camera.parent.position.y=bob;
            camera.position.copy(boom);camera.position.y+=pos.y-bob;
            camera.rotation.y=yaw;camera.rotation.x=-.145-rig.tilt;
            ridgeView(rig,camera,pos,yaw,0,true,dt,1);
            const auto=camera.rotation.y-yaw;
            m.pan=Math.max(m.pan,Math.abs(auto));
            m.panStep=Math.max(m.panStep,Math.abs(auto-pan));pan=auto;
            const down=-camera.rotation.x*180/Math.PI;
            if(down>=60)m.steep++;
            if(last!=null)m.delta=Math.max(m.delta,Math.abs(last-down));
            m.high=Math.max(m.high,down);last=down;
            const arm=boom.clone().applyAxisAngle(up,-yaw);
            const radius=Math.hypot(arm.x,arm.y-1.02,arm.z);
            if(radius<.7)m.short++;
            m.min=Math.min(m.min,radius);
            const info=()=>[fps,aspect,index,side,along,from,by,time,pos.x,pos.z,yaw,rig.elevation,k,rig.sweepPitch].map(v=>+v.toFixed(3));
            if(prev){
              const step=prev.distanceTo(arm);
              if(step>m.step){m.step=step;m.worst=info();}
              if(step>.4){m.jumps++;if(m.events.length<5)m.events.push([...info(),step]);}
            }
            if(time>end && Math.abs(goal-yaw)>.01)m.lag=Math.max(m.lag,time-end);
            prev=arm;m.frames++;
          }
          if(Math.abs(goal-yaw)>.001){m.miss++;m.errors.push([index,side,fps,aspect,along,by]);}
          if(settled==null)m.stuck++;else m.delay.push(settled);
          m.peak=Math.max(m.peak,last);m.sum+=last;
        };
        for(const spin of [-1,1]){
          test('turn',.44,len*.5,0,0,face,Math.PI*spin);
          test('post',.46,0,0,0,face+Math.PI,Math.PI*spin);
          test('slide',.47,len*.5-spin*1.21,0,spin*2.42,face,spin*Math.PI);
        }
        if(fps<=30)for(const spin of [-1,1]){
          // Let the lateral offset settle before turning and sprinting
          // away from the row, or following the row towards a post.
          test('away',.44,len*.5,0,0,face+Math.PI,spin*Math.PI,3.91,.12,0,.94);
          test('depart',.44,len*.5,2.82,spin,face+Math.PI,spin*.95,3.91,.14,0,.94);
          test('sidestep',.45,len*.5,0,spin*2.4,face+Math.PI+spin*.66,spin*1.95,3.91,.14,0,.94);
          test('quick',.43,len*.5,0,0,face,spin*Math.PI,3.91,.085);
          test('fast',.44,len*.5,0,0,face,spin*Math.PI*2,3.91,.28);
          test('diagonal',1.32,len*.5+spin*.75,-1.18,-spin*1.35,face,spin*Math.PI,3.91,.14,.22);
          test('slideLook',.44,len*.5-spin*1.05,0,spin*2.1,face,spin*Math.PI,2.18,.14,.18);
          test('backPost',1.32,len*.16,-1.2,0,face+Math.PI+spin*.59,0);
          test('run',2.37,len*.5,-2.29,0,face+Math.PI+spin*.34,0);
          test('race',.53,len*.5-spin*1.72,0,spin*3.44,face+spin*Math.PI*.5,0);
        }
        test('approach',1.72,len*.5,-1.56,0,face,0);
        test('back',1.72,len*.5,-1.56,0,face+Math.PI,0);
        for(const row of rows){
          if(row.spans[0]?.footprint.a===a || row.spans.at(-1)?.footprint.b===b){
            const end=row.spans[0]?.footprint.a===a?-.51:len+.51;
            test('end',2.15,end,-4.3,0,face,0);
            test('look',2.15,end,-4.3,0,face,side*Math.PI);
          }
        }
      }
    }
    for(const row of Object.values(stats)){
      const samples=row.delay.sort((a,b)=>a-b);
      row.delay={p50:samples[Math.floor(samples.length*.50)],p95:samples[Math.floor(samples.length*.95)],max:samples.at(-1)};
    }
    return stats;
  });
  for(const [key,row] of Object.entries(all))console.log(key,JSON.stringify(row,(_,v)=>typeof v==='number'?+v.toFixed(4):v));
  assert.deepEqual(errors,[]);
  assert.equal(Object.keys(all).length,17);
  for(const [key,r] of Object.entries(all)){
    assert(r.trials>0 && r.frames>0 && r.trials>r.skipped,key);
    assert.equal(r.blocked+r.low+r.short+r.jumps+r.miss+r.stuck,0,key);
    assert.equal(r.steep,0,key);
    assert(r.delay.max<.59 && r.stall<.23,key);
    assert(r.pan<.29 && r.panStep<.095,key);
    if(key==='away')assert(r.delay.max<.37,key);
    if(key==='post' || key==='approach')assert(r.peak<30,key);
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
