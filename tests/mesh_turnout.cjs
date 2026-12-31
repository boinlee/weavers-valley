// A fast reversal on the ridge puts the companion directly in the path.
// Try it beside every measured rock profile, with both little and large
// animals. Cross the row edge before decelerating on the other side.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','pass',async({p,errors})=>{
  const m=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain,SPAN,HALF}=await import('./js/terrain.js');
    const {Companion}=await import('./js/companion.js');
    const {lerp,clamp,smoothstep}=T.MathUtils;
    const grounds=[];
    const m={runs:0,frames:0,blocked:0,hit:0,left:0,flips:0,min:100,far:0,step:0,centre:0,errors:[],cases:[]};
    for(const s of t.stops){
      const info=await (await fetch('/api/worlds/'+s.id+'/world.json')).json();
      const terrain=new Terrain(info.landscape,t.vision,info.fps);
      terrain.connectSides(true);grounds.push({info,terrain});
    }
    const n=grounds.length,columns=new Map();
    const trail=Object.assign(Object.create(t),{columns,zero:new V()});
    try{
      for(let i=0;i<n;i++){
        for(const col of [-1,0,1]){
          const slots=new Map();
          for(const row of [-1,0,1]){
            const cell=grounds[((i+row+col*t.stride)%n+n)%n];
            slots.set(row,{col,row,cell,group:{position:new V(SPAN*col,0,-2*HALF*row)}});
          }
          columns.set(col,slots);
        }
        trail.slots=columns.get(0);
        for(const sign of [-1,1])for(const dir of [-1,1])for(const fps of [15,30,60])for(const size of [.84,1.84,2.16]){
          const dt=1/fps,x=sign*(SPAN/2-.28),z=dir>0?-1.85:-3.1;
          const c=new Companion(trail,size),pos=new V(x,0,z+dir*2.63),a=new V(),b=new V(),q=new V();
          const view=dir>0?Math.PI:0;
          let over=false,issue=false,bad=false;
          const tick=(at,yaw)=>{
            a.set(x,trail.heightAt(x,at),at);
            const d=Math.max(1.5,size*1.9),h=.45*size;
            b.set(x-d*Math.sin(yaw)+h*Math.cos(yaw),0,at-d*Math.cos(yaw)-h*Math.sin(yaw));
            const speed=lerp(clamp(size*1.45,2.35,3.8),5.25,smoothstep(pos.distanceTo(b),1.1,4.3));
            const motion=c.advance(pos,b,dt,speed,.05*size,a);
            m.step=Math.max(m.step,Math.hypot(motion.x,motion.z));
            const slot=trail.slotAt(pos.x,pos.z),g=slot.cell.terrain;
            q.copy(pos).sub(slot.group.position);q.y=g.at(q.x,q.z);
            const gap=Math.hypot(pos.x-x,pos.z-at),room=gap-c.clearance;
            if(g.collision.occupied(q,c.body)){m.blocked++;issue=true;}
            if(room<-.002){m.hit++;issue=true;}
            if(over!==(slot.col!==0)){over=!over;m.flips++;bad=true;}
            if(slot.col!==0)m.left++;
            if(issue && m.errors.length<8)m.errors.push([i,sign,dir,fps,size,at,pos.x,pos.z,room]);
            m.far=Math.max(m.far,gap);m.min=Math.min(m.min,room);m.frames++;
          };
          // The user stops on the narrow side of the rock and swivels.
          for(let j=0;j<=fps*.4;j++)tick(z,view+sign*Math.PI*(1-j/(fps*.4)));
          for(let j=0;j<fps*1.2;j++)tick(z,view);
          if(Math.abs(pos.x-x)<c.body.radius+.22 && dir*(pos.z-z)>0)m.centre++;
          for(let j=1;j<=fps*5;j++)tick(z+dir*3.848*j/fps,view);
          if(bad&&m.cases.length<8)m.cases.push([i,sign,dir,fps,size]);
          m.runs++;
        }
      }
    }finally{grounds.forEach(g=>g.terrain.dispose());}
    return m;
  });
  console.log('turnout',JSON.stringify(m),errors);
  assert(m.runs>=36 && m.far<5 && m.step<.43);
  if(!process.env.COMPANION)assert.equal(m.centre+m.left+m.flips,0);
  assert.equal(m.blocked+m.hit,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
