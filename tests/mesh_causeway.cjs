// One uninterrupted walk. Take the high road, circle a pier, cross
// underneath at the same map location, then use the other ramp to return.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','outcrop',async({p,state,snap,move,turn:swipe,tilt,errors})=>{
 const turn=async angle=>{
   await swipe(angle);
   await p.waitForFunction(()=>Math.abs(valley.S.photo.trail.pendingYaw||0)<.001,null,{timeout:1700});
 };
 const map=async(name)=>{
   await p.keyboard.press('m');await p.waitForTimeout(220);
   const text=await p.locator('#walkMap strong').innerText();
   await snap(name);await p.keyboard.press('m');console.log(name,text);return text;
 };
 // Render the same view with contacts disabled, at their true height
 // and at the other floor. Only the real support should darken.
 const shade=async name=>{
   if(process.env.ESCORT==='1')return;
   await p.waitForTimeout(360);
   const result=await p.evaluate(()=>{
     const {S,walker,app:{camera,renderer}}=valley,t=S.photo.trail;
     const {count,shapes}=t.soleLight,n=count.value,backup=shapes.value.slice();
     const old=renderer.getRenderTarget(),gl=renderer.getContext();
     const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
     const draw=enabled=>{
       count.value=enabled?n:0;renderer.render(t.scene,camera);
       const a=new Uint8Array(4*w*h);
       gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,a);return a;
     };
     try{
       renderer.setRenderTarget(null);
       const a=draw(false),b=draw(true);
       const upper=walker.pos.y>t.heightAt(walker.pos.x,walker.pos.z)+1;
       for(let i=0;i<n;i++)shapes.value[i*4+3]+=upper?-3.745:3.745;
       const c=draw(true);
       let active=0,leak=0;
       for(let i=1;i<a.length;i+=4){
         if(a[i]-b[i]>3)active++;
         if(a[i]-c[i]>3)leak++;
       }
       return {active,leak,n};
     }finally{
       count.value=n;shapes.value.set(backup);renderer.setRenderTarget(old);
     }
   });
   console.log(name,result);
   assert(result.active>10 && result.leak===0);
 };
 const pose=async name=>{
   const v=await state(),info=await p.evaluate(()=>{
     const {S}=valley,t=S.photo.trail;
     const h=t.companion,guide=h?.guide;
     const guideState=guide?[h.pos.x-t.zero.x,guide.floor-t.zero.y,h.pos.z-t.zero.z,
       Number(!!guide.route),guide.points.length,guide.goal?.x-t.zero.x,guide.goal?.z-t.zero.z]:[];
     return [t.elevation,t.cameraEase,run.blocked,run.lowBlocked,run.armSkips,...guideState];
   });
   console.log(name,...[v.x,v.y,v.z,v.yaw,...info].map(n=>n==null?null:+n.toFixed(4)));
   await snap(name);return v;
 };
 await p.evaluate(()=>{
   const {S,walker}=valley,t=S.photo.trail,prev=walker.pos.clone();
   const r=window.crossTest={peak:0,grade:0,deck:0,below:0,feet:0,gap:0,lap:0,points:[],frames:0};
   let last;
   function tick(){
     if(S.photo?.trail!==t)return;
     const pos=walker.pos,g=t.active.terrain,offset=t.slots.get(t.index).group.position;
     const x=pos.x-offset.x,z=pos.z-offset.z,y=pos.y-offset.y;
     const d=Math.hypot(pos.x-prev.x,pos.z-prev.z);
     if(d>.0001)r.grade=Math.max(r.grade,Math.abs(pos.y-prev.y)/d);
     r.peak=Math.max(r.peak,Math.abs(pos.y-prev.y));
     prev.copy(pos);
     if(g.crossing){
       const plan=g.crossing;
       r.frames++;
       if(r.circle){
         const a=Math.atan2(z-plan.z+3.8,x-plan.x);
         if(last!==undefined)r.lap+=Math.atan2(Math.sin(a-last),Math.cos(a-last))/(2*Math.PI);
         last=a;
       }
       if(run.armSkips>r.points.length && r.points.length<16)
         r.points.push([x,y,z,S.yaw,t.elevation,t.cameraEase,run.armStep].map(n=>+n.toFixed(3)));
       if(Math.abs(z-plan.z)<.19 && Math.abs(x-plan.x)<.19){
         if(y>g.at(x,z)+.6)r.deck++;else r.below++;
       }
       if(S.third && S.photo.traveler.root.visible && Math.abs(x-plan.x)<plan.lane-.35 && y>g.at(x,z)+.18){
         for(const leg of S.photo.traveler.legs){
           if(leg.lifting)continue;
           const q=leg.planted.clone().sub(offset);
           const top=g.collision.floor(q.x,y+.44,q.z,.93);
           if(!top || top.n.y<.5)r.missing=(r.missing||0)+1;
           else{
             r.feet++;
             r.gap=Math.max(r.gap,Math.abs(top.y+offset.y-leg.ground));
           }
         }
       }
     }
     requestAnimationFrame(tick);
   }
   requestAnimationFrame(tick);

 });
 const walk=move;
 await p.keyboard.down('Shift');
 try{
   await walk('w','z',-10.3);
   await walk('w','z',-21.3);
   const site=await p.evaluate(()=>{
     const t=valley.S.photo.trail,g=t.active.terrain,{x,z,span,lane,section}=g.crossing;
     return {x,z:z+t.slots.get(t.index).group.position.z-t.zero.z,span,lane,pairs:section.paired};
   });
   const {x,z,span}=site;console.log('site',site);
   await walk('d','x',x-.13);
   await pose('entrance');await p.keyboard.press('i');await snap('survey');
   assert.match(await p.locator('#surveyMade').innerText(),/화면 밖에 사암 돌다리/);
   assert.match(await p.locator('#surveyFrames').innerText(),/앞면과 윗면/);
   await p.keyboard.press('i');
   await walk('w','z',z+2.75);await pose('ramp');
   await walk('w','z',z+.115);const above=await pose('above');
   await shade('deck contact');const top=await map('upper-map');
   await turn(Math.PI/2);await tilt(-.21);await pose('lookout');await tilt(.21);
   await turn(-Math.PI/2);
   await walk('w','z',z-span-.28);
   await pose('rear');await turn(Math.PI);await pose('back');
   await turn(-Math.PI);
   await p.evaluate(()=>{crossTest.circle=true;});
   await walk('a','x',-.29);
   await walk('s','z',z-.13);
   await turn(-Math.PI/2);await pose('west');
   await walk('w','x',x-.12);const below=await pose('below');
   await shade('gully contact');const low=await map('lower-map');
   await turn(Math.PI);await pose('turn');
   await turn(-Math.PI);
   await walk('w','x',8.53);await turn(Math.PI);await pose('east');
   await turn(-Math.PI/2);
   await walk('w','z',z-span-.28);
   await walk('a','x',x+.13);
   await p.evaluate(()=>{crossTest.circle=false;});
   await p.keyboard.press('v');await turn(Math.PI);await pose('ascent');
   await walk('w','z',z-.12);await pose('summit');
   await walk('w','z',-21.7);
   await turn(-Math.PI);await p.keyboard.press('v');
   await walk('a','x',-.32);
   await walk('s','z',-14.28);
   await walk('s','z',.16);await pose('home');
   console.log('separation',above.y-below.y);
   assert.match(top,/돌다리 위/);assert.match(low,/돌다리 아래/);
   assert(above.y-below.y>3);
 }finally{
   await p.keyboard.up('Shift');
   console.log('walk',JSON.stringify(await p.evaluate(()=>crossTest)));
   console.log('camera',JSON.stringify(await p.evaluate(()=>run)),errors);
 }
 const [r,m]=await p.evaluate(()=>[crossTest,run]);
 assert(Math.abs(Math.abs(r.lap)-1)<.05 && r.feet>35 && r.gap<.001 && !r.missing);
 assert(r.grade<.92 && r.below && r.deck);
 assert.equal(m.ids.length,3);assert.equal(m.ids.at(-1),m.start);
 assert.equal(m.waiting+m.hidden+m.blocked+m.lowBlocked+m.armSkips,0);
 if(process.env.ESCORT==='1'){
   const e=await p.evaluate(()=>escort);
   console.log('crossing escort',e);
   assert(e.upper>4 && e.lower>4 && e.drift<.001 && e.step<.24);
 }
 assert.deepEqual(errors,[]);
},p=>limitFrames(p,Number(process.env.FPS||30))).catch(e=>{console.error(e);process.exitCode=1;});
