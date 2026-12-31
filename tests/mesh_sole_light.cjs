// Compare the same frame with and without the short-range occlusion. For
// a sparse set of changed pixels intersect the *actual* terrain and check
// that the hit lies in a measured contact patch, including a hill crest.
const {play,limitFrames}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');

play('efe37d174752','tree',async({p,move,turn,tilt,snap,errors})=>{
  async function inspect(name){
    const {shots,...stats}=await p.evaluate(want=>{
      const {S,THREE:T,app:{renderer,camera}}=valley,t=S.photo.trail;
      const {count,centres,shapes}=t.soleLight,n=count.value;
      const gl=renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      const shots=[],calls=[];
      function draw(value){
        count.value=value;
        renderer.render(t.scene,camera);
        calls.push(renderer.info.render.calls);
        const buf=new Uint8Array(w*h*4);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,buf);
        if(want && shots.length<2)shots.push(renderer.domElement.toDataURL('image/jpeg',.96));
        return buf;
      }
      try{
        const a=draw(0),b=draw(n),c=draw(n);
        const changed=[];
        let drift=0,lightened=0,peak=0;
        for(let i=0;i<a.length;i+=4){
          const diff=a[i+1]-b[i+1];
          if(diff>4)changed.push(i/4);
          peak=Math.max(diff,peak);
          if(diff< -1)lightened++;
          if(Math.abs(c[i+1]-b[i+1])>1)drift++;
        }
        const terrain=[...t.allSlots()].filter(s=>s.group.position.distanceTo(valley.walker.pos)<20)
          .map(s=>s.group.children.find(m=>m.name==='Walking surface')).filter(Boolean);
        const ray=new T.Raycaster(),xy=new T.Vector2();
        let outside=0,hits=0,boot=0,animal=0,maxError=0;
        for(let i=0;i<changed.length;i+=Math.max(1,Math.ceil(changed.length/32))){
          const k=changed[i];
          xy.set((k%w+.5)*2/w-1,(Math.floor(k/w)+.5)*2/h-1);
          ray.setFromCamera(xy,camera);
          const hit=ray.intersectObjects(terrain,false)[0];
          if(!hit){outside++;continue;}
          const {x,y,z}=hit.point;
          maxError=Math.max(maxError,Math.abs(t.heightAt(x,z)-y));hits++;
          let q=Infinity,index=-1;
          for(let j=0;j<n;j++){
            const u=x-centres.value[4*j],v=z-centres.value[4*j+1],m=shapes.value;
            const r=m[j*4]*u*u+m[j*4+1]*v*v+m[j*4+2]*u*v;
            if(r<q){index=j;q=r;}
          }
          if(q>1)outside++;
          else if(S.third && index<2)boot++;else animal++;
        }
        return {n,third:S.third,shots,calls,pixels:changed.length,drift,lightened,
          peak,hits,boot,animal,outside,maxError,gl:gl.getError()};
      }finally{count.value=n;}
    },!!process.env.SHOTS);
    if(process.env.SHOTS)shots.forEach((data,i)=>fs.writeFileSync(
      path.join(process.env.SHOTS,name+(i?'-after':'-before')+'.jpg'),Buffer.from(data.split(',')[1],'base64')));
    console.log(name,stats);
    assert(stats.n>0 && stats.peak>8 && stats.pixels>80 && stats.hits>20);
    assert(stats.maxError<.0001 && stats.outside===0);
    assert.equal(stats.gl+stats.drift+stats.lightened,0);
    assert.equal(new Set(stats.calls).size,1);
    if(!stats.third)assert(stats.animal>0);
    return stats;
  }
  await snap('start');
  const home=await inspect('start');
  assert(home.boot>0 && home.animal>0);
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-10.45);
    await turn(Math.PI-.35);await p.keyboard.press('v');await p.waitForTimeout(420);
    await inspect('rear');
    await p.keyboard.press('v');await turn(-Math.PI+.35);
    await move('d','x',8.67);await move('s','z',-7.48);await move('d','x',17.62);
    await tilt(-.23);await snap('bank');
    const bank=await inspect('bank');
    assert(bank.boot>0);
  }finally{await p.keyboard.up('Shift');}
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
