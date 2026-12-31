// Run on a saved world with a ground actor. Reuse the same observer for
// longer tours via ESCORT=1 on mesh_wire, mesh_yard or mesh_wilderness.
const assert=require('node:assert/strict');

async function watchEscort(p){
  await p.keyboard.press('e');
  await p.waitForFunction(()=>valley.S.photo.trail.companion?.follow,null,{timeout:3000});
  const probe=await p.evaluate(async()=>{
    const {S,walker}=valley,t=S.photo.trail,h=t.companion;
    const {walkerShape}=await import('./js/pathcheck.js');
    const {body,margin}=h.guide;
    const terrain=t.active.terrain,c=terrain.collision,q=h.pos.clone();
    let checks=0,hits=0;
    // Freeze geometry for each pair of queries, including moving seats.
    for(let z=-24;z<=24;z++)for(let x=-26;x<=26;x++){
      q.set(x*.435,0,z*.455);q.y=terrain.at(q.x,q.z);
      for(const shape of [walkerShape,body,margin]){
        const before=q.clone(),occupied=c.occupied(q,shape);
        if(!q.equals(before)||occupied!==c.resolve(before,shape))throw Error('Collision mismatch at '+q.toArray());
        checks++;if(occupied)hits++;
      }
    }
    const m=window.escort={frames:0,minGap:Infinity,furthest:0,contact:0,blocked:0,lost:0,upper:0,lower:0,drift:0,step:0};
    let last;
    function tick(){
      if(S.photo?.trail!==t||t.closed)return;
      const slot=t.slotAt(h.pos.x,h.pos.z);
      m.frames++;
      if(!h.follow||!h.o.visible||!slot)m.lost++;
      const d=Math.hypot(h.pos.x-walker.pos.x,h.pos.z-walker.pos.z);
      const gap=d-body.radius-walkerShape.radius;
      m.minGap=Math.min(m.minGap,gap);m.furthest=Math.max(m.furthest,d);
      if(gap<-.002)m.contact++;
      if(slot){
        const g=slot.cell.terrain;
        q.copy(h.pos).sub(slot.group.position);
        const low=q.y=g.at(q.x,q.z);
        if(g.crossing){
          const {x,z,span}=g.crossing,ref=h.guide.floor-slot.group.position.y;
          q.y=g.support(q.x,q.z,ref);
          if(last!=null)m.step=Math.max(m.step,Math.abs(last-q.y));
          last=q.y;
          if(q.y>low+.1){
            if(Math.abs(q.z-z)<1)m.upper++;
            const hit=g.collision.floor(q.x,q.y+.18,q.z,.31);
            m.drift=Math.max(m.drift,hit?Math.abs(hit.y-q.y):1);
          }else if(Math.abs(q.z-z)<1 && Math.abs(q.x-x)<1.2)m.lower++;
        }else last=null;
        const before=q.clone();
        g.collision.resolve(q,body);
        if(q.distanceTo(before)>.002)m.blocked++;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {checks,hits};
  });
  if(process.env.ESCORT_TRACE)await p.evaluate(()=>{
    const {S}=valley,t=S.photo.trail,h=t.companion,c=h.guide,advance=c.advance,off=t.zero;
    const local=v=>v && v.clone().sub(off).toArray();
    const log=window.escortTrace={id:S.photo.id,size:h.size,origin:off.toArray(),start:local(h.pos),
      points:c.points.map(local),goal:local(c.goal),last:local(c.last),floor:c.floor-off.y,
      detour:c.detour,clock:c.clock,frames:[],trail:[]};
    c.advance=function(pos,goal,dt,speed,stop,a){
      log.frames.push([...local(a),...local(goal),dt,speed,stop,S.yaw]);
      const move=advance.apply(this,arguments),target=this.points[0];
      log.trail.push([...local(pos),target?.x-off.x,target?.z-off.z,this.points.length,this.detour]);
      return move;
    };
  });
  console.log('collision queries',probe);
  assert(probe.hits>0 && probe.hits<probe.checks);
}
async function checkEscort(p){
  const m=await p.evaluate(()=>window.escort);
  if(process.env.ESCORT_TRACE)require('node:fs').writeFileSync(process.env.ESCORT_TRACE,
    JSON.stringify(await p.evaluate(()=>window.escortTrace)));
  console.log('escort',m);
  assert(m.frames>100 && m.furthest<10);
  assert.equal(m.lost,0);
  assert.equal(m.contact,0);
  assert.equal(m.blocked,0);
}
module.exports={watchEscort,checkEscort};

if(require.main===module){
  const {play,limitFrames}=require('./mesh_play.cjs');
  const kind={ef6178930ef9:'arch',db4d96dfd79d:'ridge',c7b5a7ea79df:'swing',e0124fb3fdbd:'swing'};
  play('efe37d174752',kind[process.env.WORLD]||'tree',async({p,turn,snap,move,errors})=>{
    await p.waitForTimeout(1400);
    await turn(Math.PI);await p.waitForTimeout(1500);await snap('reverse');
    await turn(-Math.PI);await p.waitForTimeout(1200);
    await p.keyboard.down('Shift');
    try{
      await move('w','z',-9);await turn(Math.PI);
      await p.waitForTimeout(1350);await snap('return');
      await move('w','z',2.5);
    }finally{await p.keyboard.up('Shift');}
    assert.deepEqual(errors,[]);
  },p=>limitFrames(p,30),module.exports).catch(e=>{console.error(e);process.exitCode=1;});
}
