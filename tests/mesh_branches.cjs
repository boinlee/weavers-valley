// Sample a whole body, not a ground ray. Test both shoulders of each path
// with the walking resolver, then walk the side lanes and return via a fork.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
const dog=process.env.WORLD==='e0124fb3fdbd';
play('efe37d174752',dog?'swing':'tree',async({p,state,move,snap,errors,turn,tilt})=>{
  const survey=await p.evaluate(async()=>{
    const {poseGate}=await import('./js/yardgate.js');
    const {THREE,S}=valley,t=S.photo.trail;
    const rows=[];
    for(const {terrain:g,id} of t.cells.values()){
      const side=(sign,z)=>g.paths?.side(sign,z)??sign*8.85,cross=x=>g.paths?.cross(x)??2.53;
      const body={step:.09,radius:.267,height:1.3};
      const row={id,fit:g.pathReport,center:0,blocked:0,main:0,outer:0,fork:0,count:0,grade:0,first:[],length:0};
      const probe=(point,n,kind)=>{
        let prev;
        for(let j=0;j<=n;j++){
          const [x,z]=point(j/n),q=new THREE.Vector3(x,g.at(x,z),z);
          if(prev){
            const d=Math.hypot(prev.x-x,prev.z-z);
            row.grade=Math.max(row.grade,Math.abs(prev.y-q.y)/d);
            if(kind==='outer')row.length+=prev.distanceTo(q);
          }
          prev=q.clone();row.count++;
          if(g.collision.resolve(q,body)){
            if(row.first.length<4)row.first.push([+x.toFixed(2),+z.toFixed(2)]);
            row.blocked++;row[kind]++;
          }
        }
      };
      const phases=(g.gates??[]).map(gate=>gate.phase);
      for(const gate of g.gates??[])poseGate(gate,1);
      for(const delta of [0,-.24,.24]){
        for(const s of [-1,1]){
          probe(u=>[side(s,24*u-12)+delta,24*u-12],240,'outer');
          probe(u=>[s*8.85+delta,24*u-12],240,'main');
        }
        const {left,right,trunk}=g.paths;
        probe(u=>[trunk(24*u-12)+delta*7/12,24*u-12],240,'center');
        probe(u=>{
          const x=left+(right-left)*u;
          return [x,cross(x)+delta];
        },Math.ceil(10*(right-left)),'fork');
        for(const s of [-1,1]){
          const x=s<0?left:right;
          if(Math.abs(side(s,cross(x))-x)>.002)throw Error('Disconnected junction');
        }
      }
      row.grade=+row.grade.toFixed(4);row.length=+(row.length/3).toFixed(2);
      phases.forEach((v,i)=>poseGate(g.gates[i],v));
      rows.push(row);
    }
    return rows;
  });
  console.log(JSON.stringify(survey));
  for(const r of survey){assert.equal(r.blocked,0);assert.deepEqual(r.fit.unresolved,[]);assert(r.grade<.85);}
  if(process.env.SCAN)return;
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.38);await move('d','x',8.68);
    await snap('path-east');await move('w','z',-10.77);await snap('path-pass');
    await move('w','z',-21.31);assert.equal((await state()).index,1);
    await turn(Math.PI);await snap('path-behind');await turn(-Math.PI);
    await move('a','x',-8.69);await turn(-Math.PI*.5);await snap('path-west');await turn(Math.PI*.5);
    await move('s','z',2.44);assert.equal((await state()).index,0);
    await move('d','x',-.97);await snap('path-return');
  }finally{await p.keyboard.up('Shift');console.log(JSON.stringify(await p.evaluate(()=>window.run)),errors);}
  const m=await p.evaluate(()=>window.run);
  assert.equal(m.ids.length,3);assert.equal(m.waiting+m.blocked+m.hidden,0);
  assert(m.high-m.low>1 && m.jump<.46);assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
