// Use the touch stick to run from the original meadow across three
// successive hills, follow both types of exit and retrace the route.
const {play,limitFrames}=require('./mesh_play.cjs');
const {phone}=require('./mesh_phone.cjs');
const {watchEscort,checkEscort}=require('./mesh_escort.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','tree',async({p,state,snap,errors})=>{
  const {walk,turn,pose}=await phone(p,state,snap);
  const go=({x,z})=>walk(x,z,true);
  await p.evaluate(capture=>{
    const {walker,S}=valley,t=S.photo.trail,h=t.companion;
    if(capture){
      const raw=h.guide.advance;
      const trace=window.inputs={start:h.pos.clone().sub(t.zero).toArray(),size:h.size,frames:[]};
      h.guide.advance=function(q,to,dt,speed,stop,person){
        const v=person.clone().sub(t.zero),a=to.clone().sub(t.zero);
        trace.frames.push([v.x,v.y,v.z,a.x,a.y,a.z,dt,stop]);
        return raw.apply(this,arguments);
      };
    }
    const m=window.tour={frames:0,travel:0,friend:0,gates:[],passed:[[],[]],lap:0,around:false,
      far:0,peak:0,faint:1,dimmed:0,labels:0,overlap:0,bumps:[],heightStep:0,skips:[]};
    const label=document.querySelector('#edge'),head=new valley.THREE.Vector3();
    const last=[walker.pos.clone(),h.pos.clone()];
    let angle;
    function tick(){
      if(S.photo?.trail!==t)return;
      m.frames++;
      m.faint=Math.min(m.faint,h.sight.value);
      if(h.sight.value<.6)m.dimmed++;
      if(!label.hidden && label.textContent.includes('동행')){
        const box=label.getBoundingClientRect();
        head.copy(walker.pos);head.y+=1.27;head.project(valley.app.camera);
        const x=(1+head.x)*innerWidth/2,y=(1-head.y)*innerHeight/2;
        if(x>box.left-22 && x<box.right+22 && y>box.top-30 && y<box.bottom+30)m.overlap++;
        m.labels++;
      }
      const [a,b]=last;
      m.travel+=walker.pos.distanceTo(a);
      m.friend+=Math.hypot(h.pos.x-b.x,h.pos.z-b.z);
      m.far=Math.max(m.far,walker.pos.distanceTo(h.pos));
      m.heightStep=Math.max(m.heightStep,Math.abs(walker.pos.y-a.y));
      m.peak=Math.max(m.peak,walker.pos.y);
      if(m.around){
        const u=m.gates[0].tree;
        const next=Math.atan2(walker.pos.z-t.zero.z-u.z,walker.pos.x-t.zero.x-u.x);
        if(angle!=null)m.lap+=Math.atan2(Math.sin(next-angle),Math.cos(next-angle))/(2*Math.PI);
        angle=next;
      }
      for(const [i,q] of [walker.pos,h.pos].entries()){
        for(const {peak,idx} of m.gates){
          const z=peak.z+t.zero.z,before=last[i].z-z,after=q.z-z;
          if((before<0)===(after<0))continue;
          const x=last[i].x+(q.x-last[i].x)*before/(before-after)-peak.x-t.zero.x;
          m.passed[i].push([idx,Math.sign(after-before),+x.toFixed(3)]);
        }
        last[i].copy(q);
      }
      if(escort.contact+escort.blocked>m.bumps.length && m.bumps.length<12){
        m.bumps.push([walker.pos.x,walker.pos.z,h.pos.x,h.pos.z,t.index].map(n=>+n.toFixed(3)));
      }
      if(run.armSkips>m.skips.length && m.skips.length<10)m.skips.push(run.armAt);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  },!!process.env.FOREST_TRACE);
  const gates=[];
  try{
    await walk(-.46,-10.91,true);
    let x=-.46;
    for(let i=1;i<=3;i++){
      await walk(x,-24*i+2.55,true);
      const gate=await p.evaluate(idx=>{
        const {S}=valley,t=S.photo.trail,g=t.active.terrain;
        if(t.index!==idx)throw Error('Wrong hill '+t.index);
        const {climb,plan,lines}=g.paths.district,b=plan.bank;
        const origin=t.slots.get(t.index).group.position.clone().sub(t.zero);
        const world=q=>({x:q.x+origin.x,z:q.z+origin.z});
        const [first,mid,from,peak,bend,exit]=[lines[0][0],lines[0][18],climb[0],b.crest,climb.at(-3),climb.at(-1)].map(world);
        const dir=Math.sign(exit.x-peak.x);
        const tree=world(b.row.filter(v=>(v.x-b.crest.x)*dir>0).sort((a,c)=>(a.x-c.x)*dir)[0]);
        const gate={first,mid,from,peak,bend,exit,tree,idx};
        tour.gates.push(gate);
        return gate;
      },i);
      const {first,mid,from,peak,bend,exit}=gate;
      gate.arrive={x,z:-24*i+2.55};
      gates.push(gate);
      await go(first);await go(mid);await go(from);
      if(i===1)await p.evaluate(()=>tour.around=true);
      await go(peak);await pose('hill'+i);
      if(i===1){
        await turn(Math.PI);await pose('behind');
        await go(bend);await go(exit);await walk(exit.x,from.z,true);await go(from);
        await p.evaluate(()=>tour.around=false);
        await turn(-Math.PI);await go(peak);
      }
      await go(bend);await go(exit);await pose('exit'+i);
      x=exit.x;
    }
    await walk(x,-87.67,true);await turn(Math.PI);await pose('far');
    for(const {first,mid,from,peak,bend,exit,arrive,idx} of gates.reverse()){
      await go(exit);await go(bend);
      // Pause on the return bend, turn away, then re-enter the gap.
      if(idx===2 && process.env.RETRACE){
        await pose('bend');await turn(Math.PI);
        await go(exit);await pose('reverse');await turn(-Math.PI);await go(bend);
      }
      await go(peak);await pose('back'+idx);
      await go(from);await go(mid);await go(first);await go(arrive);
    }
    await walk(-.46,-10.91,true);await walk(-.46,.25,true);await pose('home');
  }finally{
    const [r,m,h]=await p.evaluate(()=>[tour,run,escort]);
    if(process.env.FOREST_TRACE){
      const trace=await p.evaluate(()=>({...window.inputs,gates:tour.gates}));
      require('node:fs').writeFileSync(process.env.FOREST_TRACE,JSON.stringify(trace));
    }
    delete r.gates;
    console.log('tour',JSON.stringify(r));console.log('walk',JSON.stringify(m));console.log('friend',JSON.stringify(h),errors);
  }
  const [r,m]=await p.evaluate(()=>[tour,run]);
  assert(Math.abs(Math.abs(r.lap)-1)<.05);
  assert(r.labels>10 && r.overlap===0);
  // At least one passage each way, on each ridge, through the actual
  // gap. A companion taking the long route around the row can be less
  // than six metres away and still miss the whole climb.
  for(const idx of [1,2,3])for(const sign of [-1,1])for(const path of r.passed)
    assert(Math.abs(path.findLast(([hill,direction])=>idx===hill && sign===direction)?.[2])<.55);
  assert.equal(new Set(m.ids).size,5);
  assert.equal(m.ids.length,9);assert.equal(m.ids.at(-1),m.start);
  assert.equal(m.armSkips+m.waiting+m.blocked+m.lowBlocked+m.hidden,0);
  assert.deepEqual(errors,[]);
},async p=>{
  await p.setViewportSize({width:390,height:844});await limitFrames(p,30);
},{watchEscort,checkEscort}).catch(e=>{console.error(e);process.exitCode=1;});
