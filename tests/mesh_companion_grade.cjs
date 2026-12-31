// Walk a companion over the eastern bank, through the pass and back.
// Check the lower mesh independently of the ankle solver's sample set.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','tree',async({p,move,turn,snap,errors})=>{
  if(process.env.ESCORT!=='1')await p.keyboard.press('e');
  await p.evaluate(()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,h=t.companion;
    const rig=h.feet,m=rig.mesh,v=new T.Vector3();
    const pos=m.geometry.attributes.position,b=m.geometry.boundingBox;
    const limit=b.min.y+(b.max.y-b.min.y)*.095,ids=[];
    for(let i=0;i<pos.count;i++)if(pos.getY(i)<limit)ids.push(i);
    const prev=h.pos.clone();
    const data=window.grade={frames:0,moving:0,vertices:ids.length,deep:0,air:0,
      below:0,above:0,soleAir:0,hidden:0,step:0,travel:0,low:Infinity,high:-Infinity};
    let y=h.o.position.y;
    function tick(){
      if(S.photo?.trail!==t)return;
      const travel=prev.distanceTo(h.pos);
      data.frames++;
      if(!h.o.visible || !h.follow)data.hidden++;
      data.travel+=travel;prev.copy(h.pos);
      data.high=Math.max(data.high,h.o.position.y);data.low=Math.min(data.low,h.o.position.y);
      data.step=Math.max(data.step,Math.abs(y-h.o.position.y));y=h.o.position.y;
      if(travel>.02 && rig.blend>.9){
        data.moving++;
        function gap(i){
          m.getVertexPosition(i,v).applyMatrix4(m.matrixWorld);
          return v.y-t.heightAt(v.x,v.z);
        }
        let low=Infinity,sole=Infinity;
        for(const i of ids)low=Math.min(low,gap(i));
        for(const foot of rig.feet)for(const i of foot.points)sole=Math.min(sole,gap(i));
        data.below=Math.min(data.below,low);data.above=Math.max(data.above,low);
        if(low<-.02)data.deep++;
        if(low>.02)data.air++;
        if(sole>.02)data.soleAir++;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',3.64);await move('d','x',1.62);
    await move('w','z',-9.86);await move('d','x',8.67);await move('s','z',-7.48);
    await move('d','x',19.59);await p.waitForTimeout(900);
    await snap('hill');await turn(Math.PI/2);await snap('overlook');await turn(-Math.PI/2);
    await move('w','z',-21.48);await turn(Math.PI);await p.waitForTimeout(550);
    await snap('pass');await move('w','z',2.36);await move('d','x',-.59);
    await turn(-Math.PI);await snap('home');
  }finally{await p.keyboard.up('Shift');}
  const [m,r]=await p.evaluate(()=>[window.grade,window.run]);
  console.log(JSON.stringify(m),r.ids,errors);
  assert.deepEqual(r.ids,['efe37d174752','c7b5a7ea79df','efe37d174752']);
  assert(m.moving>350 && m.high-m.low>4 && m.vertices>1500 && m.travel>75);
  assert.equal(m.hidden+r.waiting+r.skip,0);
  assert(m.below>-.0001 && m.air/m.moving<.01 && m.soleAir/m.moving<.02);
  assert(m.step<.19);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
