// Check animated vertex bounds at each portrait entry, before walking.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
const b=await chromium.launch({headless:!process.env.HEADED,channel:'chromium',args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
try{
 for(const id of (process.env.WORLDS||'db4d96dfd79d,c7b5a7ea79df,efe37d174752').split(',')){
  const p=await b.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
  await p.goto((process.env.URL||'http://localhost:8093/')+'#local-'+id);
  await p.waitForFunction(()=>window.valley?.S.photo?.trail?.mesh && valley.S.photo.hero);
  const m=await p.evaluate(async()=>{
    const {THREE,S,app,walker}=valley,t=S.photo.trail,h=S.photo.hero,v=new THREE.Vector3();
    const m={n:0,min:1,max:-1,above:-1,below:1,cut:0};
    for(let i=0;i<16;i++){
      await new Promise(r=>setTimeout(r,95));
      h.o.traverse(obj=>{
        if(!obj.isSkinnedMesh)return;
        for(let j=0;j<obj.geometry.attributes.position.count;j+=3){
          obj.getVertexPosition(j,v).applyMatrix4(obj.matrixWorld).project(app.camera);
          m.min=Math.min(m.min,v.x);m.max=Math.max(m.max,v.x);
          m.above=Math.max(m.above,v.y);m.below=Math.min(m.below,v.y);
          if(Math.abs(v.x)>1 || Math.abs(v.y)>1)m.cut++;
          m.n++;
        }
      });
    }
    return m;
  });
  console.log(id,JSON.stringify(m));
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'phone-'+id+'.jpg'),quality:92});
  assert(m.n>0);assert.equal(m.cut,0);
  await p.close();
 }
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
