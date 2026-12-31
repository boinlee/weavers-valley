// Walk through the gate both ways. Sample the light, shadow direction,
// fog and sky actually set on Three's scene throughout the crossing.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors,move,snap,state,turn})=>{
  await p.evaluate(()=>{
    const {S,walker,THREE}=valley,t=S.photo.trail,sky=t.sky.material.uniforms;
    const m=window.day={frames:0,delta:0,angle:0,weight:0,err:0,sky:0,ground:0,mid:0,
      pass:[],path:[],initial:t.scene.fog.density,high:0,low:1};
    const destination=t.slots.get(1).cell;
    const density=destination.terrain.light.density;
    m.destination=density;
    const direction=new THREE.Vector3();
    let prev;
    function tick(){
      if(t!==S.photo.trail)return;
      const z=t.zero.z-walker.pos.z,s=THREE.MathUtils.smoothstep(z/24,.2,.8);
      const d=t.scene.fog.density,w=t.lightPosition;
      const sun=t.sun.position.clone().sub(t.sun.target.position).normalize();
      m.frames++;
      const yaw=Math.abs(Math.sin(S.yaw));
      if(yaw<.015 && z>=7 && z<14){
        const i=Math.floor(z)-7;
        m.pass[i]=Math.max(m.pass[i]||0,t.elevation);
      }
      m.ground=Math.max(m.ground,Math.abs(t.heightAt(walker.pos.x,walker.pos.z)-walker.pos.y));
      m.err=Math.max(m.err,Math.abs(d-THREE.MathUtils.lerp(m.initial,density,s)));
      m.sky=Math.max(m.sky,Math.abs(s-THREE.MathUtils.lerp(+(sky.a.value===destination.r.sky),+(sky.b.value===destination.r.sky),sky.blend.value)));
      if(t.index!==m.path.at(-1)?.index)m.path.push({index:t.index,d,w,z});
      if(w>.4 && w<.6)m.mid++;
      m.high=Math.max(m.high,d);m.low=Math.min(m.low,d);
      if(prev){
        m.delta=Math.max(m.delta,Math.abs(prev.d-d));
        m.weight=Math.max(m.weight,Math.abs(prev.w-w));
        m.angle=Math.max(m.angle,direction.angleTo(sun)*180/Math.PI);
      }
      direction.copy(sun);prev={d,w};
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const panel=async key=>{
    const info=()=>p.evaluate(()=>{
      const t=valley.S.photo.trail;
      return [t.lightPosition,t.scene.fog.density,...t.sun.position.toArray(),
        ...t.fill.color.toArray(),...t.sky.position.clone().sub(t.localEye).toArray(),t.sky.material.uniforms.blend.value];
    });
    const before=await info();
    await p.keyboard.press('i');await p.locator('#bCompare').click();
    await p.locator('#compareBoards').click();
    await p.getByRole('button',{name:'그네 단서'}).waitFor({state:'visible'});
    const sample=await p.evaluate(()=>{
      const c=document.querySelector('#compareView canvas'),a=c.getContext('2d').getImageData(150,178,192,65).data;
      return [...a].filter((_,i)=>i%4===1).sort((a,b)=>a-b)[a.length>>3];
    });
    console.log(key,before[0],sample);
    await snap(key);await p.keyboard.press('Escape');await p.keyboard.press('Escape');
    await p.waitForTimeout(240);
    const after=await info();
    assert(after.every((v,i)=>Math.abs(v-before[i])<.003));
    return sample;
  };
  const reference=await panel('home');
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-6.32);await snap('lawn');
    await move('w','z',-10.83);await snap('gate');
    const second=await panel('from-gate');
    assert(Math.abs(reference-second)<=1);
    await move('w','z',-12.18);await snap('ice-edge');
    await turn(Math.PI);await snap('over-shoulder');await turn(-Math.PI);
    await move('w','z',-22.9);assert.equal((await state()).index,1);await snap('ice');
    await turn(Math.PI);await move('w','z',-14.2);await snap('gate-back');
    await move('w','z',-8.12);await snap('sundown');
    await move('w','z',1.24);await turn(-Math.PI);await snap('return');
  }finally{await p.keyboard.up('Shift');}
  const {day,run}=await p.evaluate(()=>({day:window.day,run:window.run}));
  console.log(JSON.stringify(day),JSON.stringify(run),errors);
  assert.deepEqual(day.path.map(o=>o.index),[0,1,0]);
  assert(day.mid>=10 && day.high===day.destination && day.high-day.low>.01 && day.low<.034 && day.delta<.0016 && day.angle<7);
  assert(day.pass.length===7 && Math.max(...day.pass)<.66);
  assert(day.err<.0001 && day.sky<.001 && day.ground<.0001);
  assert.equal(run.blocked+run.hidden+run.waiting+run.armSkips,0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
