// Verify slope routes and forest geometry in the five original films
// and their neighbours. With BASE_DIR, also load the earlier tree builder
// in this browser and compare the original measured trunks and crowns.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('efe37d174752','pass',async({p,errors})=>{
  const stats=await p.evaluate(async compare=>{
    const {S,THREE:T}=valley,t=S.photo.trail,V=T.Vector3;
    const {Terrain,HALF}=await import('./js/terrain.js');
    const earlier=compare?(await import('./js/previous-terrain.js')).Terrain:null;
    const {walkerShape}=await import('./js/pathcheck.js');
    const {descent}=await import('./js/descent.js');
    const {extension}=await import('./js/extension.js');
    const {MeshBVH}=await import('three-mesh-bvh');
    const body={radius:.77,height:2.71,step:.09};
    const ray=new T.Ray(new V(),new V(0,-1,0)),q=new V();
    const m={trees:0,observed:0,changed:0,modified:0,moved:0,ungrounded:0,shadowless:0,unrooted:0,
      shelves:0,added:0,existing:0,deadEnds:0,probes:0,blocked:0,rays:0,holes:0,error:0,wide:0,hits:0,
      gap:0,grade:0,lowest:Infinity,highest:0,details:[],first:[],times:[]};
    const xz=(x,z)=>x.toFixed(4)+'/'+z.toFixed(4);
    function inspect(g,old,label){
      const records=new Map(old?.treeSurvey.map(a=>[xz(a[0],a[2]),a]));
      const leaves=g.group.children.filter(o=>o.name==='Crown and twigs' && o.geometry.type==='IcosahedronGeometry');
      if(g.treeSurvey.length && (!leaves.length || leaves.some(o=>!o.castShadow)))m.shadowless++;
      for(const a of g.treeSurvey){
        const [x,y,z]=a;
        m.trees++;
        const source=g.landmarks.find(p=>p.kind==='tree' && p.observed && Math.hypot(x-p.x,z-p.z)<.0001);
        if(source)m.observed++;
        if(Math.abs(y-g.at(x,z))>.0001)m.ungrounded++;
        if(!g.collision.occupied(q.set(x,y,z),walkerShape))m.unrooted++;
        if(old){
          const b=records.get(xz(x,z));
          if(!b || Math.abs(y-b[1])>.0001){m.moved++;continue;}
          if(a.length!==b.length || a.some((v,i)=>Math.abs(v-b[i])>1e-6)){
            m.changed++;if(source)m.modified++;
          }
        }
      }
      if(old)m.moved+=Math.abs(old.treeSurvey.length-g.treeSurvey.length);
      const bvh=new MeshBVH(g.surface.geometry,{indirect:true});
      m.times.push(+g.pathReport.ms.toFixed(2));
      for(const side of g.paths.heights.sides){
        if(!side.shelf)continue;
        m.shelves++;
        const d=side.descent;
        if(!d){
          if(side.lanes[1].z>5)m.existing++;
          m.details.push([label,side.sign,side.lanes[1].z>5?'return':'none']);continue;
        }
        m.added++;if(d.wide)m.wide++;
        // A local shortcut is useless if the outer trail was cut off.
        // Simulate each broken junction without disturbing the real walk.
        for(const cut of [side.name,side.sign<0?'west':'east']){
          const paths={...g.paths,open:(name,t)=>name!==cut && g.paths.open(name,t)};
          if(descent(side,paths,g.collision,(x,z)=>g.at(x,z),HALF,{samples:0}))m.deadEnds++;
        }
        const drop=g.at(d.top,d.center(d.top))-g.at(d.bottom,d.center(d.bottom));
        m.lowest=Math.min(m.lowest,drop);m.highest=Math.max(m.highest,drop);
        m.gap=Math.max(m.gap,Math.abs(d.bottom-g.paths.side(side.sign,d.center(d.bottom))),
          Math.abs(d.top-side.center(d.center(d.top))));
        const arr=[];
        for(const shift of [-.24,0,.24]){
          let last;
          for(let j=0;j<=256;j++){
            const x=d.top+(d.bottom-d.top)*j/256,z=d.center(x)+shift,y=g.at(x,z);
            if(!shift && !(j%32))arr.push(+z.toFixed(1));
            if(last)m.grade=Math.max(m.grade,Math.abs(y-last.y)/Math.hypot(x-last.x,z-last.z));
            last={x,y,z};q.set(x,y,z);m.probes++;
            if(g.collision.occupied(q,walkerShape)){m.blocked++;if(m.first.length<4)m.first.push([label,x,z]);}
            if(shift)continue;
            if(d.wide && g.collision.occupied(q,body))m.hits++;
            ray.origin.set(x,y+1,z);
            const hit=bvh.raycastFirst(ray,T.FrontSide,0,2);
            if(!hit)m.holes++;else m.error=Math.max(m.error,Math.abs(hit.point.y-y));
            m.rays++;
          }
        }
        m.details.push([label,side.sign,d.wide,+drop.toFixed(2),...arr]);
      }
    }
    for(const stop of t.stops){
      const {info,sky}=await stop.prepare(undefined,'mesh');
      sky.dispose();
      const g=new Terrain(info.landscape,t.vision,info.fps);
      try{
        const title=stop.id.slice(0,4),prev=earlier&&new earlier(structuredClone(info.landscape),t.vision,info.fps);
        try{inspect(g,prev,title);}finally{prev?.dispose();}
        const d=extension({id:stop.id,info,terrain:g},2,2).create().info.landscape;
        const a=new Terrain(d,t.vision),b=earlier&&new earlier(structuredClone(d),t.vision);
        try{inspect(a,b,title+'+');}finally{b?.dispose();a.dispose();}
      }finally{g.dispose();}
    }
    return m;
  },!!process.env.BASE_DIR);
  console.log('timber',JSON.stringify(stats),errors);
  assert.equal(stats.moved+stats.modified+stats.ungrounded+stats.unrooted+stats.shadowless,0);
  assert(stats.added>0 && stats.gap<1e-5 && stats.error<1e-5 && stats.grade<.84);
  assert.equal(stats.holes+stats.hits+stats.blocked+stats.deadEnds,0);
  assert.deepEqual(errors,[]);
},async p=>{
  if(!process.env.BASE_DIR)return;
  const {readFileSync}=require('node:fs');
  for(const name of ['terrain','grove']){
    const js=readFileSync(require('node:path').join(process.env.BASE_DIR,name+'.js'),'utf8');
    await p.route('**/js/previous-'+name+'.js',r=>r.fulfill({body:js.replace("'./grove.js'","'./previous-grove.js'"),contentType:'application/javascript'}));
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
