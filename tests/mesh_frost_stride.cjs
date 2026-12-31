// Stress a second instance of the game rig against the browser's real
// terrain and static collision buffer. The live player is never moved.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','ridge',async({p,errors})=>{
  const reports=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,slot=S.photo.trail.slots.get(0),g=slot.cell.terrain;
    const {walkerShape}=await import('./js/pathcheck.js');
    const {Traveler}=await import('./js/traveler.js');
    const scene={mesh:true,slots:new Map([[0,{cell:slot.cell,group:new T.Group()}]]),index:0,
      active:slot.cell,heightAt:(x,z)=>g.at(x,z),rise:0,tilt:0,cameraFraction:()=>1};
    const camera=new T.PerspectiveCamera(60,1,.05,80),parent=new T.Group();
    parent.add(camera);
    const {collision}=g,stones=g.landmarks.filter(o=>o.kind==='frostStone').slice(1);
    const reports=[];
    for(const enabled of [false,true]){
      const rig=new Traveler({trail:scene},new T.Vector3(),slot.cell.info);
      if(!enabled)rig.placeBoot=()=>{};
      const pt=new T.Vector3(),prev=[],hip=pt.clone();
      const m={enabled,toe:0,torsion:0,turns:0,tests:0,hits:0,hitSteps:0,locked:0,adjust:0,slip:0,gap:0,step:0,leg:0,max:0,foot:0,sole:0,frames:0,paths:0,root:0};
      for(const s of stones)for(const fps of [15,30,60])for(let i=0;i<24;i++){
        const a=Math.PI*i/12,dir=new T.Vector3(Math.cos(a),0,Math.sin(a));
        const side=new T.Vector3(-dir.z,0,dir.x),q=s.anchor.clone().addScaledVector(dir,.71+(i%4)*.037);
        q.addScaledVector(side,((i%5)-2)*.034);
        if(collision.occupied(q.setY(g.at(q.x,q.z)),walkerShape))continue;
        rig.reset();prev.length=0;m.paths++;
        const rest=rig.legs[0].rest;
        let tip=0;
        for(let j=0;j<rest.count;j++)if(rest.getY(j)<-.92 && rest.getZ(j)<rest.getZ(tip))tip=j;
        const dt=1/fps;
        function tick(advance,strafe){
          const n=Math.max(1,Math.ceil(Math.hypot(advance,strafe)/.079));
          for(let k=0;k<n;k++){
            q.addScaledVector(dir,advance/n).addScaledVector(side,strafe/n);
            q.y=g.at(q.x,q.z);
            g.resolveWalker(q,walkerShape);q.y=g.at(q.x,q.z);
          }
          parent.position.copy(q);camera.position.set(0,1.3,0);camera.rotation.set(0,0,0);
          rig.update(dt,q,a,camera,true);rig.root.updateMatrixWorld(true);m.frames++;
          m.root+=q.x+q.z;
          for(const [k,l] of rig.legs.entries()){
            const foot=l.foot,v=foot.localToWorld(new T.Vector3(0,-1,0));
            if(l.avoidance>0){m.adjust++;m.max=Math.max(m.max,l.avoidance);}
            if(prev[k] && v.distanceTo(prev[k].v)>m.step){
              m.step=v.distanceTo(prev[k].v);
              m.jump=[fps,i,k,prev[k].down,!l.lifting,rig.phase,rig.root.rotation.y,advance,strafe,
                ...prev[k].v.toArray(),...v.toArray()].map(x=>+Number(x).toFixed(4));
            }
            const toe=pt.fromBufferAttribute(l.foot.geometry.attributes.position,tip).applyMatrix4(l.foot.matrixWorld).clone();
            if(!l.lifting){
              if(prev[k]?.down){
                const turn=toe.distanceTo(prev[k].toe);
                m.toe=Math.max(m.toe,turn);
                if(turn>.001)m.turns++;
              }
              if(l.heading!=null){
                const a=l.heading-rig.root.rotation.y;
                m.torsion=Math.max(m.torsion,Math.abs(Math.atan2(Math.sin(a),Math.cos(a))));
              }
              if(prev[k]?.down)m.slip=Math.max(m.slip,v.distanceTo(prev[k].v));
              m.gap=Math.max(m.gap,Math.abs(v.y-g.at(v.x,v.z)));m.locked++;
            }
            prev[k]={v,toe,down:!l.lifting};
            hip.set(l.side*.08,.307+rig.body.position.y,0);
            m.leg=Math.max(m.leg,hip.distanceTo(foot.position));
            if(!collision.nearStones(v.x,v.z,.19))continue;
            const mat=foot.matrixWorld;
            if(collision.bvh.intersectsGeometry(foot.geometry,mat)){
              m.hits++;if(!l.lifting)m.hitSteps++;
              if(!m.first)m.first=[i,fps,s.x,q.x,q.z,v.x,v.z,l.lift,l.avoidance];
            }
            m.tests++;
            if(!l.lifting){
              const p=foot.geometry.attributes.position;
              for(let j=0;j<p.count;j++)if(p.getY(j)<-.45){
                pt.fromBufferAttribute(p,j).applyMatrix4(mat);
                m.sole=Math.max(m.sole,g.at(pt.x,pt.z)-pt.y);
              }
            }
          }
        }
        tick(0,0);
        for(let j=0;j<Math.ceil(fps*.39);j++)tick(-dt*(i%3?1.82:3.16),0);
        for(let j=0;j<Math.ceil(fps*.18);j++)tick(0,0);
        for(let j=0;j<Math.ceil(fps*.20);j++)tick(-dt*1.1,dt*1.13*(i%2?1:-1));
        for(let j=0;j<Math.ceil(fps*.23);j++)tick(dt*1.52,dt*-.71*(i%2?1:-1));
      }
      reports.push(m);rig.dispose();
    }
    return reports;
  });
  console.log('stride',JSON.stringify(reports));
  const [bare,safe]=reports;
  assert.equal(bare.root,safe.root);
  assert(safe.toe<1e-5 && safe.torsion<1.32 && safe.leg<.36);
  assert(safe.paths>=125 && safe.adjust>0 && bare.hits>0);
  assert(safe.hits===0 && safe.gap<1e-5 && safe.slip<1e-5 && safe.sole<.001);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
