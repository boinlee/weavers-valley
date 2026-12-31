// Compare the terrain around each reconstructed fence with its source
// anchors and the actual lowest wire, including unseen continuations.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','wire',async({p,errors})=>{
  const report=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail,g=t.active.terrain;
    const {rail}=t.active.info.landscape;
    const {MeshBVH}=await import('three-mesh-bvh');
    const bvh=new MeshBVH(g.surface.geometry,{indirect:true});
    const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0));
    const out={method:rail.method,rows:[],open:g.pathReport.unresolved,hitError:0,hits:0,base:0,claims:0,min:10,peak:0,rough:0,ends:0};
    for(const {posts,spans} of g.landmarks.filter(m=>m.oblique)){
      const row={posts:[],spans:[]};
      for(const p of posts){
        if(p.contact)out.base=Math.max(out.base,Math.abs(p.contact.y-p.y));
        if(!p.pixel && (p.contact || p.postFrames || p.tracked || p.checks?.length))out.claims++;
        row.posts.push([p.x,p.z,p.y,p.contact?.y,p.pixel?.[0],p.ties[0]*p.height,p.lean,p.height]);
      }
      for(const span of spans){
        const {a,b,sag,radius}=span.wires[0],f=span.footprint;
        const {x,z}=f.a,len=Math.hypot(f.b.x-x,f.b.z-z);
        const u=(f.b.x-x)/len,v=(f.b.z-z)/len;
        let bottom=99,bend=0,peak=0,rough=0;
        const y=g.at(x,z),dy=g.at(f.b.x,f.b.z)-y;
        const mid=[];
        let pos;
        for(let j=0;j<=40;j++){
          const q=j/40,w=a.clone().lerp(b,q);
          w.y-=sag*4*q*(1-q);
          const h=g.at(w.x,w.z);
          bottom=Math.min(bottom,w.y-h-radius);
          const xx=x+u*q*len,zz=z+v*q*len;
          const grade=g.at(xx,zz);
          if(j%8===0)mid.push(grade);
          bend=Math.max(bend,Math.abs(grade-y-q*dy));
          for(let n=-7;n<=7;n++){
            const X=xx-v*n*.11,Z=zz+u*n*.11;
            const ground=g.at(X,Z),d=.082;
            const gradeX=(g.at(X+d,Z)-ground)/d,gradeZ=(g.at(X,Z+d)-ground)/d;
            const s=Math.hypot(gradeX,gradeZ);
            if(s>peak){peak=s;pos=[X,Z];}
            rough=Math.max(rough,Math.abs(g.at(X+.24,Z)+g.at(X-.24,Z)-2*ground),Math.abs(g.at(X,Z+.24)+g.at(X,Z-.24)-2*ground));
            ray.origin.set(X,4,Z);
            const hit=bvh.raycastFirst(ray,T.DoubleSide);
            out.hitError=Math.max(out.hitError,Math.abs((4-hit.distance)-ground));out.hits++;
          }
        }
        if(!span.observed)out.ends++;
        out.min=Math.min(out.min,bottom);out.peak=Math.max(out.peak,peak);out.rough=Math.max(out.rough,rough);
        row.spans.push({measured:span.observed,len,dy,slope:dy/len,bend,bottom,peak,pos,rough,mid});
      }
      out.rows.push(row);
    }
    const survey=t.active.info.landscape.survey;
    out.points=[];
    for(const [i,j,mm,,,,code] of survey)if(code===4){
      const x=i/3,z=j/3,y=g.at(x,z);
      const distance=Math.min(...rail.anchors.filter(a=>a.contact).map(a=>Math.hypot(a.x-x,a.z-z)));
      out.points.push([x,z,distance,y,mm/1000]);
    }
    out.edges=[];
    for(const z of [-12,-11.75,11.75,12])for(let k=-96;k<=96;k++)out.edges.push(g.at(k/4,z));
    return out;
  });
  if(process.env.BANK_SAMPLE)require('node:fs').writeFileSync(process.env.BANK_SAMPLE,JSON.stringify(report));
  delete report.edges;delete report.points;
  console.log('bank',JSON.stringify(report,(_,v)=>typeof v==='number'?+v.toFixed(6):v));
  assert.deepEqual(errors,[]);
  assert.equal(report.claims,0);assert.deepEqual(report.open,[]);
  assert(report.hitError<1e-5 && report.base<.002);
  const ice=report.method==='tracked';
  assert.equal(report.ends,ice?4:2);
  assert(report.min>.025 && report.hits>4000);
  assert(report.peak<(ice?.38:.51) && report.rough<(ice?.045:.08));
  for(const row of report.rows)for(const span of row.spans){
    if(!span.measured)assert(span.bend<.015);
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
