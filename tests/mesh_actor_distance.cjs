// Walk through the distance where detailed foot planting begins and ends.
// Measure the actor's height relative to its own triangle on every frame.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const rabbit='efe37d174752';
play('e0124fb3fdbd','tricycle',async({p,move,turn,errors,snap})=>{
 await p.waitForFunction(id=>valley.S.photo.trail.cells.get(id)?.hero?.feet,rabbit);
 await p.evaluate(id=>{
   const {walker,S}=valley,t=S.photo.trail,h=t.cells.get(id).hero;
   const rows=window.heightRows=[];
   function tick(){
     if(t!==S.photo?.trail)return;
     const q=h.o.position,d=Math.abs(q.z-walker.pos.z);
     rows.push([d,q.y-t.heightAt(q.x,q.z),h.mixer.time]);
     requestAnimationFrame(tick);
   }
   tick();
 },rabbit);
 await p.keyboard.down('Shift');
 await move('w','z',-12);await snap('approach');
 await move('w','z',-23);await turn(Math.PI);
 await move('w','z',-.25);await turn(-Math.PI);await snap('back');
 await p.keyboard.up('Shift');
 const rows=await p.evaluate(()=>heightRows);
 let jump=0,perFrame=0,seam=0,pair,crossings=0;
 for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i];

   if(b[0]<8 || b[0]>21)continue;
   const step=Math.abs(b[1]-a[1]);
   // A busy browser may submit several animation ticks at once.
   // Check both directions at the old hard cutoff, and limit vertical
   // speed over the rest of the approach including the fade endpoints.
   if((a[0]<13)!==(b[0]<13)){crossings++;seam=Math.max(seam,step);}
   perFrame=Math.max(perFrame,step/Math.max(1,(b[2]-a[2])*30));
   if(step>jump){jump=step;pair=[a,b];}
 }
 console.log({frames:rows.length,jump,pair,perFrame,seam,crossings,errors});
 assert.deepEqual(errors,[]);assert(crossings>=2);assert(seam<.065 && perFrame<.05);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
