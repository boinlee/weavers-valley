// Check contact in the actual ground-triangle overlay, including
// the frame when a new step overwrites the oldest slot in the buffer.
const assert=require('node:assert/strict');
async function observe(p){
  await p.evaluate(()=>{
    const {S}=valley,t=S.photo.trail,tracks=t.snowTracks,player=S.photo.traveler;
    const r=window.printLog={count:0,vertices:0,error:0,miss:0,off:0,original:0,air:0,sites:[],seam:0};
    function tick(){
      if(S.photo?.trail!==t)return;
      const {root,legs}=player,mesh=tracks.mesh;
      if(mesh && tracks.total>r.count){
        const g=mesh.geometry,{position,print}=g.attributes;
        const a=root.rotation.y,c=Math.cos(a),s=Math.sin(a);
        for(let j=r.count;j<tracks.total;j++){
          const first=j%64*16;
          const dx=print.getX(first)*legs[0].foot.scale.x*root.scale.x;
          const dz=print.getY(first)*legs[0].foot.scale.z*root.scale.x;
          const x=position.getX(first)-c*dx-s*dz,z=position.getZ(first)-c*dz+s*dx;
          const at=t.slotAt(x,z);
          if(!at?.cell.info.landscape.generated)r.original++;
          if(!r.sites.includes(at.cell.id))r.sites.push(at.cell.id);
          if(Math.abs((z-t.zero.z)%24+12)<.15)r.seam++;
          const foot=legs.find(l=>Math.hypot(l.planted.x-x,l.planted.z-z)<.0001);
          if(!foot)r.miss++;
          else if(foot.lift || foot.lifting || !root.visible)r.air++;
          for(let i=first;i<first+16;i++){
            const diff=Math.abs(t.heightAt(position.getX(i),position.getZ(i))-position.getY(i));
            r.error=Math.max(diff,r.error);
            r.vertices++;
          }
        }
        if(g.drawRange.count!==Math.min(64,tracks.total)*54 || position.count!==1024)r.off++;
        r.count=tracks.total;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
}
async function check(p){
  const r=await p.evaluate(()=>printLog);
  console.log('tracks',JSON.stringify(r));
  assert(r.count>64 && r.vertices===r.count*16);
  assert.equal(r.air+r.miss+r.off+r.original,0);
  assert(r.sites.length>=2 && r.error<.0001);
}
module.exports={observe,check};

if(require.main===module){
  const {play,limitFrames}=require('./mesh_play.cjs');
  play('db4d96dfd79d','ridge',async({p,move,turn,snap,tilt,errors})=>{
    await observe(p);
    await p.keyboard.down('Shift');
    try{
      await move('w','z',-9);
      assert.equal(await p.evaluate(()=>printLog.count),0);
      await move('w','z',-21);
      await turn(Math.PI);await tilt(-.28);await snap('hill-prints');await tilt(.28);
      await turn(-Math.PI);
      const before=await p.evaluate(()=>printLog.count);
      await p.waitForTimeout(390);
      assert.equal(await p.evaluate(()=>printLog.count),before);
      await p.locator('#bView').tap();
      await p.waitForFunction(()=>!valley.S.third);
      assert(await p.locator('#dot').isVisible());
      await move('w','z',-24);
      assert.equal(await p.evaluate(()=>printLog.count),before);
      await p.locator('#bView').tap();
      await p.waitForFunction(()=>valley.S.third);
      assert(!await p.locator('#dot').isVisible());
      await move('w','z',-38);
      await move('w','z',-42);
      await move('s','z',-34);
      await snap('cross-prints');
      await move('s','z',-16);
      await move('s','z',.4);
    }finally{await p.keyboard.up('Shift');}
    await check(p);
    const run=await p.evaluate(()=>window.run);
    console.log('travel',run.ids,run.frames,run.waiting,run.blocked,run.armSkips);
    assert.equal(run.waiting+run.blocked+run.hidden,0);
    assert.deepEqual(errors,[]);
  },p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
}
