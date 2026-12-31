// Run with ?explore=1, using the lake recording as the only source.
// Walk a four-legged companion over the generated bank in both directions.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('db4d96dfd79d','ridge',async({p,move,snap,turn,errors})=>{
  await p.keyboard.press('e');
  await p.evaluate(()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,h=t.companion,r=h.feet;
    if(!t.explore || r.feet.length!==4)throw Error('Expected a quadruped on the generated route');
    const mesh=r.mesh,geom=mesh.geometry,pos=geom.attributes.position,v=new T.Vector3();
    const {min,max}=geom.boundingBox,ids=[];
    for(let i=0;i<pos.count;i++)if(pos.getY(i)<min.y+.1*(max.y-min.y))ids.push(i);
    const report=window.bank={frames:0,vertices:ids.length,rise:0,fall:0,delta:0,relative:0,
      air:0,deep:0,missing:0,below:0,above:0};
    let prev;
    function tick(){
      if(S.photo?.trail!==t)return;
      const {x,z}=h.pos,y=h.o.position.y,floor=t.heightAt(x,z);
      if(!t.slotAt(x,z)||!h.follow||!h.o.visible)report.missing++;
      if(prev && x-t.zero.x>64 && x-t.zero.x<81){
        report.frames++;
        const dy=y-prev.y,dh=floor-prev.floor;
        report.delta=Math.max(report.delta,Math.abs(dy));
        report.relative=Math.max(report.relative,Math.abs(dy-dh));
        if(dh>.04)report.rise++;
        if(dh<-.04)report.fall++;
        let low=Infinity;
        for(const i of ids){
          mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
          low=Math.min(low,v.y-t.heightAt(v.x,v.z));
        }
        report.below=Math.min(report.below,low);report.above=Math.max(report.above,low);
        if(low>.02)report.air++;
        if(low<-.02)report.deep++;
      }
      prev={y,floor};
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.34);
    for(const x of [16,31,49,57.5,77,82])await move('d','x',x);
    await snap('summit');
    await move('a','x',63.76);await snap('descent');
    await turn(Math.PI);await snap('behind');
    await turn(-Math.PI);
    for(const x of [47,31,16,.8])await move('a','x',x);
  }finally{await p.keyboard.up('Shift');}
  const [a,m]=await p.evaluate(()=>[bank,run]);
  console.log(a,m.ids,errors);
  assert(a.rise>20 && a.fall>20 && a.vertices>1000);
  assert(a.delta<.19 && a.relative<.13);
  assert.equal(a.air+a.deep+a.missing+m.waiting+m.hidden+m.blocked,0);
  assert.equal(m.ids.length,3);assert.equal(m.ids.at(-1),m.start);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
