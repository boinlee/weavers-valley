// Walk side by side, catch the guide and turn back on sloping geometry.
// The same start, gaze and speed are used on either shoulder of every hill.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','pass',async({p,errors})=>{
  const stats=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain,SPAN,LENGTH}=await import('./js/terrain.js');
    const {Companion}=await import('./js/companion.js');
    const {clamp,lerp,smoothstep}=T.MathUtils;
    const cells=[],m={runs:0,frames:0,blocked:0,hits:0,failures:0,far:0,peak:0,warp:0,front:0,back:0,
      min:10,errors:[],worst:null,paths:0,walked:0,turns:0};
    try{
      for(const stop of t.stops){
        const {info,sky}=await stop.prepare(undefined,'mesh');sky.dispose();
        const terrain=new Terrain(info.landscape,t.vision,info.fps);
        terrain.connectSides(true);cells.push({info,terrain,id:stop.id});
      }
      const n=cells.length;
      for(const [index,cell] of cells.entries()){
        const columns=new Map();
        for(const col of [-1,0,1]){
          const slots=new Map();
          for(const row of [-1,0,1])slots.set(row,{col,row,cell:cells[(n*2+index+row+col*t.stride)%n],
            group:{position:new V(col*SPAN,0,-row*LENGTH)}});
          columns.set(col,slots);
        }
        const trail=Object.assign(Object.create(t),{active:cell,zero:new V(),slots:columns.get(0),columns,
          photo:{traveler:{shoulder:cell.info.actor?.track[0][0]<-.12?-1:1}}});
        for(const flank of cell.terrain.paths.heights.sides){
          const lane=flank.descent;
          if(!lane?.wide)continue;
          m.paths++;
          for(const dir of [-1,1])for(const fps of [15,30,60])for(const size of [.48,1.84,2.21])for(const shift of [-.14,.14]){
            const dt=1/fps,from=dir>0?lane.from:lane.to,to=dir>0?lane.to:lane.from;
            const x0=from+1.2*dir,x1=to-.91*dir;
            const c=new Companion(trail,size),xq=x0+dir*2.34,pos=new V(xq,0,lane.center(xq));
            const a=new V(),b=new V(),q=new V(),key=[cell.id.slice(0,4),flank.sign,dir,fps,size,shift];
            let issue=false;
            function tick(x,yaw,walk){
              const z=lane.center(x)+shift;
              a.set(x,trail.heightAt(x,z),z);
              const u=-Math.sin(yaw),v=-Math.cos(yaw),r=Math.max(1.5,1.9*size),side=.45*size;
              b.set(x+r*u-side*v,0,z+r*v+side*u);
              const speed=lerp(clamp(size*1.45,2.35,3.8),5.25,smoothstep(pos.distanceTo(b),1.1,4.3));
              const motion=c.advance(pos,b,dt,speed,.05*size,a);
              m.warp=Math.max(m.warp,Math.hypot(motion.x,motion.z)-dt*5.25);
              const dx=pos.x-x,dz=pos.z-z,d=Math.hypot(dx,dz),gap=d-c.clearance;
              const s=trail.slotAt(pos.x,pos.z),g=s.cell.terrain;
              q.copy(pos).sub(s.group.position);q.y=g.at(q.x,q.z);
              const hit=g.collision.occupied(q,c.body);
              if(hit)m.blocked++;
              if(gap<-.002)m.hits++;
              if(!issue && (hit || gap<-.002 || d>5.5)){
                issue=true;m.failures++;
                if(m.errors.length<12)m.errors.push([...key,x,z,pos.x,pos.z,gap,hit]);
              }
              m.min=Math.min(m.min,gap);
              if(d>m.peak){m.peak=d;m.worst=[...key,x,z,pos.x,pos.z];}
              if(d>5.5)m.far++;
              if(walk){
                m.walked++;
                if(Math.abs(dx*v-dz*u)<c.body.radius+.36){
                  if(dx*u+dz*v>0)m.front++;else m.back++;
                }
              }
              m.frames++;
            }
            const yaw=-dir*Math.PI/2;
            for(let j=0;j<fps*.8;j++)tick(x0,yaw,false);
            const count=Math.ceil(Math.abs(x1-x0)*fps/3.848);
            for(let i=1;i<=count;i++)tick(lerp(x0,x1,i/count),yaw,true);
            for(let j=1;j<=fps*.4;j++)tick(x1,yaw+Math.PI*j/(fps*.4),false);
            for(let j=0;j<fps*.65;j++)tick(x1,yaw+Math.PI,false);
            for(let i=1;i<=count;i++)tick(lerp(x1,x0,i/count),yaw+Math.PI,true);
            m.turns++;m.runs++;
          }
        }
      }
    }finally{cells.forEach(c=>c.terrain.dispose());}
    return m;
  });
  console.log('banks',JSON.stringify(stats),errors);
  assert(stats.runs>0 && stats.runs===stats.paths*36);
  assert(stats.warp<.025 && stats.turns===stats.runs);
  assert.equal(stats.hits+stats.blocked+stats.far,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.COMPANION)await p.route('**/js/companion.js*',r=>r.fulfill({path:process.env.COMPANION,contentType:'application/javascript'}));
}).catch(e=>{console.error(e);process.exitCode=1;});
