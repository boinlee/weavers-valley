// Set JOB to a local copy of the grove job and CONTOURS to an output
// JSON file for mesh_crown_holdout.py. Use the same job in the browser.
// Project the actual instanced triangles of the observed trees, including
// tiny leaves. Compare with the same terrain before fitting the margins.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {play}=require('./mesh_play.cjs');
play('efe37d174752','tree',async({p,errors})=>{
  assert(process.env.JOB,'Set JOB to the local grove fixture');
  const result=await p.evaluate(async camera=>{
    const {S,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain,data=t.active.info.landscape;
    const {Terrain}=await import('./js/terrain.js');
    const {basis,eye}=data.floorFrame;
    const {width:w,height:h,focal_px:f}=camera;
    function project(terrain){
      const mesh=terrain.group.children.find(m=>m.name==='Crown and twigs' && m.geometry.type==='IcosahedronGeometry');
      const {position,branchAnchor}=mesh.geometry.attributes;
      const keys=new Set(),q=new T.Vector3(),matrix=new T.Matrix4();
      const key=(x,y,z)=>[x,y,z].map(n=>n.toFixed(4)).join(',');
      const {woods}=terrain.paths;
      for(const tree of data.grove){
        if(!tree.envelope)continue;
        const row=terrain.treeSurvey.find(a=>Math.hypot(a[0]-tree.x,a[2]-tree.z)<.0001);
        for(let j=10;j<row.length;j+=10)keys.add(key(row[j],row[j+1],row[j+2]));
      }
      const upper=Array(w).fill(h),lower=Array(w).fill(0);
      let instances=0,gap=10;
      const edge=(a,b)=>{
        if(b.x<a.x)[a,b]=[b,a];
        if(a.x===b.x)return;
        for(let u=Math.max(0,Math.ceil(a.x));u<=Math.min(w-1,b.x);u++){
          const v=a.y+(u-a.x)*(b.y-a.y)/(b.x-a.x);
          upper[u]=Math.min(upper[u],v);lower[u]=Math.max(lower[u],v);
        }
      };
      const a=new T.Vector2(),b=new T.Vector2(),c=new T.Vector2();
      for(let j=0;j<mesh.count;j++){
        if(!keys.has(key(branchAnchor.getX(j),branchAnchor.getY(j),branchAnchor.getZ(j))))continue;
        mesh.getMatrixAt(j,matrix);instances++;
        for(let i=0;i<position.count;i++){
          q.fromBufferAttribute(position,i).applyMatrix4(matrix);
          if(q.y-terrain.at(q.x,q.z)<1.62)gap=Math.min(gap,Math.abs(q.x-woods.x));
          const x=q.x,y=eye-q.y,z=2-q.z;
          const dot=k=>basis[0][k]*x+basis[1][k]*y+basis[2][k]*z;
          const scale=f/dot(2);
          (i%3===0?a:i%3===1?b:c).set(w*.5+scale*dot(0),h*.5+scale*dot(1));
          if(i%3===2){edge(a,b);edge(b,c);edge(c,a);}
        }
      }
      return {upper,lower,gap,instances};
    }
    const input=structuredClone(data);
    for(const tree of input.grove)delete tree.envelope;
    const old=new Terrain(input,t.vision);
    try{
      return {seed:data.seed,frames:data.frames,trees:data.grove.filter(t=>t.envelope).length,
        before:project(old),after:project(g),overlay:!!t.active.info.recoveredWalk};
    }finally{old.dispose();}
  },JSON.parse(fs.readFileSync(process.env.JOB+'/scene/camera.json')));
  if(process.env.CONTOURS)fs.writeFileSync(process.env.CONTOURS,JSON.stringify(result));
  console.log('trees',result.trees,'overlay',result.overlay,'instances',result.after.instances,
    'gap near ground',result.before.gap,result.after.gap);
  assert.equal(result.trees,5);
  assert.equal(result.before.instances,result.after.instances);
  assert(result.after.instances>=result.trees*55 && result.after.gap>.28);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
