// Measure how much of the sky is drawn *below* eye level from the actual
// footpath. Switch only the sky material while holding simulation time.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const field=process.env.WORLD==='efe37d174752';
const baseline=!!process.env.BASELINE;
play('e0124fb3fdbd',field?'tree':'swing',async({p,turn,move,snap,tilt,errors,state})=>{
  const samples=[];
  const inspect=async name=>{
    await snap(name);
    const r=await p.evaluate(()=>{
      const {S,app:{renderer},walker,THREE}=valley,t=S.photo.trail;
      const w=400,h=176,cam=new THREE.PerspectiveCamera(360/Math.PI*Math.atan(h/w),w/h,.06,260);
      const rt=new THREE.WebGLRenderTarget(w,h);
      rt.texture.colorSpace=THREE.SRGBColorSpace;
      cam.position.copy(walker.pos);cam.position.y+=1.62;
      const mat=new THREE.MeshBasicMaterial({side:THREE.BackSide,depthTest:false,depthWrite:false,fog:false});
      const old=t.sky.material,sky=t.sky.position.clone(),target=renderer.getRenderTarget();
      const position=cam.position.clone().sub(t.zero);
      const data={at:position.toArray().map(n=>+n.toFixed(3)),below:0,above:0,full:0,loss:0,quadrants:[],bad:0};
      const root=S.photo.traveler.root,shown=root.visible;
      const draw=n=>{
        mat.color.setScalar(n);
        const buf=new Uint8Array(w*h*4);
        renderer.render(t.scene,cam);
        renderer.readRenderTargetPixels(rt,0,0,w,h,buf);
        return buf;
      };
      try{
        renderer.setRenderTarget(rt);
        t.sky.position.copy(cam.position);t.sky.material=mat;root.visible=false;
        for(let i=0;i<4;i++){
          cam.rotation.y=i*Math.PI/2;
          const a=draw(0),b=draw(1);
          let count=0;
          for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            const idx=(x+y*w)*4;
            const delta=Math.max(...[0,1,2].map(k=>Math.abs(a[idx+k]-b[idx+k])));
            if(y>=h/2+20){if(delta>70)data.above++;continue;}
            if(y<h/2-43 || y>=h/2-4)continue;
            data.full++;
            if(delta>70){count++;data.below++;}
            data.loss+=delta/255;
          }
          data.quadrants.push(count);
        }
        data.loss=Math.round(data.loss);data.bad=renderer.getContext().getError();
      }finally{
        t.sky.position.copy(sky);t.sky.material=old;root.visible=shown;
        renderer.setRenderTarget(target);rt.dispose();mat.dispose();
      }
      return data;
    });
    console.log(name,JSON.stringify(r));samples.push(r);
  };
  const start=await state();
  await p.keyboard.down('Shift');
  try{
    await move('s','z',2.36);await inspect('entry');
    await move('d','x',8.52);await move('d','x',19.61);
    await p.keyboard.press('v');await tilt(.07);
    await inspect('crest');
    await turn(-Math.PI/2);await inspect('pass');
    await move('w','x',28.78);await snap('edge');
    await move('w','x',32.42);await inspect('across');
    await move('w','x',39.24);await snap('valley');
    await turn(Math.PI);await snap('behind');
    await move('w','x',19.8);await turn(Math.PI/2);await snap('south');
    await turn(-Math.PI);await tilt(-.07);await p.keyboard.press('v');
    await move('a','x',start.x+.13);
    await move('w','z',1.56);await snap('home');
  }finally{await p.keyboard.up('Shift');}
  const m=await p.evaluate(()=>window.run);
  console.log('walk',JSON.stringify(m),errors);
  assert.deepEqual(errors,[]);assert.equal(m.waiting+m.hidden+m.blocked+m.lowBlocked,0);
  assert(m.ids.length===3 && m.ids[0]===m.ids.at(-1));
  assert(samples.every(r=>!r.bad && r.above));
  if(!baseline)assert(samples.every(r=>r.below<.002*r.full));
},async p=>{
  await limitFrames(p,30);
  if(process.env.ORIG){
    const fs=require('node:fs'),path=require('node:path');
    await p.route('**/js/*.js*',route=>{
      const file=path.join(process.env.ORIG,path.basename(new URL(route.request().url()).pathname));
      return fs.existsSync(file)?route.fulfill({path:file,contentType:'text/javascript'}):route.continue();
    });
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
