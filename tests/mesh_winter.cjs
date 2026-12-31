// Sample the real ice and distant triangles from the fitted film camera.
// Keep the same pixel indices to test the remaining video frames separately.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
play('db4d96dfd79d','ridge',async({p,errors,snap})=>{
  await snap('entry');
  await p.keyboard.press('i');
  await snap('info');await p.locator('#bCompare').click();
  await p.locator('#sceneCompare [data-area=full]').waitFor({state:'visible'});
  await p.locator('[data-split="0"]').click();await snap('scene');
  const {result,raw}=await p.evaluate(async save=>{
    const {S}=valley,t=S.photo.trail;
    const {referenceView}=await import('./js/compare.js');
    const canvas=document.createElement('canvas'),original=document.createElement('canvas');
    referenceView(t,canvas,null,null,true);
    const {width:w,height:h}=canvas;
    if(w!==960||h!==536)throw Error('Unexpected fitted camera');
    const image=document.querySelector('#compareView img');
    original.width=w;original.height=h;
    original.getContext('2d').drawImage(image,0,0,w,h);
    const buffers=[canvas,original].map(c=>c.getContext('2d').getImageData(0,0,w,h).data);
    const src=buffers[1];
    const zones={sky:[],shadow:[],caps:[],bank:[],ice:[],snow:[],pine:[]};
    const {ridge,rail:{camera}}=t.active.info.landscape;
    const edges=ridge.angles.map(([a,s])=>[w/2+Math.tan(a)*camera.fx,h/2-camera.fy*s/Math.cos(a)]);
    for(let x=16;x<w-16;x++){
      const j=edges.findIndex(p=>p[0]>x);
      if(j<1)continue;
      const [u,v]=edges[j-1],[a,b]=edges[j];
      const top=v+(b-v)*(x-u)/(a-u);
      for(let y=3;y<h-3;y++){
        const k=y*w+x,[r,g,b]=src.subarray(k*4,k*4+3);
        if(y<Math.min(43,top-14))zones.sky.push(k);
        if(a-u<39 && y>top+6 && y<Math.min(156,top+48) && (x<247||x>396)){
          if(g-r>=23)zones.shadow.push(k);
          if(g-r<=10 && r>199)zones.caps.push(k);
        }
        if(y>292 && y<347 && x>777 && x<893 && Math.abs(r-g)<14&&g>195)zones.bank.push(k);
        if(y>=415 && (x<136 || (x>410 && x<562) || (x>720 && x<900))){
          if(g-r>28 && b-r>21 && g>145)zones.ice.push(k);
          if(Math.abs(g-r)<12 && r>182)zones.snow.push(k);
        }
        if(x>=730&&x<753&&y>248&&y<338&&r-g>32)zones.pine.push(k);
      }
    }
    const result={};
    for(const [name,ids] of Object.entries(zones)){
      const [mesh,film]=buffers.map(data=>[0,1,2].map(c=>ids.map(i=>data[4*i+c]).sort((a,b)=>a-b)[ids.length>>1]));
      result[name]={n:ids.length,mesh,film};
      if(save)result[name].indices=ids;
    }
    return {result,raw:canvas.toDataURL()};
  },!!process.env.WINTER_REPORT);
  if(process.env.SHOTS)fs.writeFileSync(process.env.SHOTS+'/calibrated.png',Buffer.from(raw.split(',')[1],'base64'));
  if(process.env.WINTER_REPORT)fs.writeFileSync(process.env.WINTER_REPORT,JSON.stringify(result));
  for(const v of Object.values(result))delete v.indices;
  console.log(JSON.stringify(result),errors);
  if(!process.env.WINTER_BASELINE){
    for(const [name,tolerance] of Object.entries({sky:6,shadow:10,caps:9,ice:6,snow:6,bank:12})){
      const {mesh,film,n}=result[name];
      assert(n>3000 && mesh.every((value,i)=>Math.abs(value-film[i])<=tolerance),name);
    }
  }
  await p.keyboard.press('Escape');assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
