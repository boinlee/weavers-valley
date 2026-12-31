// Measure deformation in a live walk. Compare each sampled edge against
// its bind length and isolate the contribution of foot planting by taking
// two measurements of the very same pose, before and after the correction.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('db4d96dfd79d','pass',async({p,errors,move,snap})=>{
  await p.evaluate(()=>{
    const {S,THREE:T}=valley,h=S.photo.hero,r=h.feet,m=r.mesh,g=m.geometry;
    const {position:v,eyePatch}=g.attributes,faces=g.index.array;
    const {min,max}=g.boundingBox,height=max.y-min.y;
    const indices=[],pairs=[],triangles=[],seen=new Uint8Array(v.count);
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),normal=new T.Vector3();
    for(let i=0;i<faces.length;i+=3){
      for(let k=0;k<3;k++){
        const j=faces[i+k],l=faces[i+(k+1)%3];
        if(j>=l || (j+3*l)%5)continue;
        const d=a.fromBufferAttribute(v,j).distanceTo(b.fromBufferAttribute(v,l));
        if(d<height*.0025)continue;
        const y=(a.y+b.y-2*min.y)/(2*height);
        const region=eyePatch?.getZ(j) && eyePatch.getZ(l)?'eye':
          y>.59 && y<.72?'neckBand':y>.06 && y<.4?'legs':'body';
        for(const id of [j,l])if(!seen[id]){indices.push(id);seen[id]=1;}
        pairs.push([j,l,d,region]);
      }
      if(i%15===0){
        const j=faces[i],k=faces[i+1],l=faces[i+2];
        const y=((v.getY(j)+v.getY(k)+v.getY(l))/3-min.y)/height;
        if(y<=.06 || y>=.4)continue;
        for(const id of [j,k,l])if(!seen[id]){indices.push(id);seen[id]=1;}
        triangles.push([j,k,l]);
      }
    }
    const m0=window.strain={frames:0,edges:pairs.length,field:!!r.field,upper:[],home:{},walking:{},rest:{}};
    const pos=new Float32Array(3*v.count),result=new Float32Array(pairs.length);
    const normals=new Float32Array(3*triangles.length);
    function measure(table){
      h.o.updateMatrixWorld(true);
      for(const j of indices)m.getVertexPosition(j,a).toArray(pos,3*j);
      for(let i=0;i<pairs.length;i++){
        const [j,l,d]=pairs[i];
        result[i]=a.fromArray(pos,3*j).distanceTo(b.fromArray(pos,3*l))/d;
      }
      // Compare area vectors in the same pose. A turn beyond 90 degrees
      // is a warning about a possible fold, not proof of self-intersection.
      for(let i=0;i<triangles.length;i++){
        const [j,k,l]=triangles[i];
        a.fromArray(pos,3*j);b.fromArray(pos,3*k).sub(a);c.fromArray(pos,3*l).sub(a);
        normal.crossVectors(b,c);
        if(!table){normal.toArray(normals,3*i);continue;}
        a.fromArray(normals,3*i);
        if(a.lengthSq()<height**4*1e-12)continue;
        const row=table.legFaces??={n:0,turned:0};
        row.n++;
        if(normal.dot(a)<0)row.turned++;
      }
    }
    const pose=r.pose;
    let counter=0,peak=0;
    r.pose=function(){
      const due=++counter%3===0 && !m0.done;
      let before;
      if(due){measure();before=result.slice();}
      pose.apply(this,arguments);
      if(!due)return;
      const table=m0[window.phase||'home'];
      measure(table);
      m0.frames++;
      if(h.eyes)m0.upper.push(h.eyes.lid.value);
      for(let i=0;i<pairs.length;i++){
        const [j,l,d,name]=pairs[i];
        const row=table[name]??={n:0,before:0,after:0,new:0,shortBefore:0,shortAfter:0,peak:0,delta:0};
        row.n++;
        if(before[i]<.5)row.shortBefore++;
        if(result[i]<.5)row.shortAfter++;
        if(before[i]>1.5)row.before++;
        if(result[i]>1.5)row.after++;
        if(result[i]>1.5 && before[i]<=1.5)row.new++;
        row.peak=Math.max(row.peak,result[i]);
        row.delta=Math.max(row.delta,Math.abs(result[i]-before[i]));
        if(result[i]>peak){peak=result[i];m0.worst={name,j,l,bind:d,ratio:peak,raw:before[i],time:h.mixer.time};}
      }
    };
  });
  await p.waitForTimeout(3300);
  await p.keyboard.press('e');
  await p.evaluate(()=>window.phase='walking');
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.42);await move('d','x',14);
    await snap('out');await move('a','x',.08);
  }finally{await p.keyboard.up('Shift');}
  await p.waitForTimeout(680);await p.evaluate(()=>window.phase='rest');
  await p.waitForTimeout(750);await snap('home');
  const m=await p.evaluate(()=>{
    strain.done=true;
    const {upper,...m}=strain;
    return {...m,lids:upper.length?[Math.min(...upper),Math.max(...upper),upper.at(-1)]:null};
  });
  console.log('strain',JSON.stringify(m));
  assert(m.frames>40 && m.edges>1000 && m.walking.legs.n>100);
  // Source skinning can already stretch a small triangle. Bound what
  // planting adds to that edge, measured in units of its bind length.
  if(m.field)for(const phase of [m.home,m.walking,m.rest]){
    assert(phase.legs.delta<1.5,'localized stretching during foot placement');
  }
  if(m.field){
    const {n,turned}=m.walking.legFaces;
    assert(n>1000 && turned<n*.01,'abrupt turns of the skin around the legs');
  }
  if(m.lids){
    assert(m.walking.eye.n>100 && m.walking.eye.delta<.001);
    assert(m.lids[2]>.9);
  }
  assert.deepEqual(errors,[]);
},async p=>{
  if(process.env.FOOTING)await p.route('**/js/footing.js*',r=>r.fulfill({path:process.env.FOOTING,contentType:'application/javascript'}));
  await limitFrames(p,30);
}).catch(e=>{console.error(e);process.exitCode=1;});
