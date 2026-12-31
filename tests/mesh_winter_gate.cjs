// Inspect the next place through the real gate. Measure contrast only at
// projected wire centres. Replace the neighbouring panorama temporarily to
// detect whether it can still contaminate the visible mountain faces.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,move,turn,state,snap,errors})=>{
  async function probe(label){
    await snap(label);
    const stats=await p.evaluate(()=>{
      const {S,THREE,app:{renderer,camera},walker}=valley,t=S.photo.trail;
      const lake=t.slots.get(1),yard=t.slots.get(0),offset=lake.group.position;
      const walls=lake.group.getObjectByName('Rock, fence and trunk surfaces');
      const width=1180,height=740,target=new THREE.WebGLRenderTarget(width,height,{samples:4});
      target.texture.colorSpace=THREE.SRGBColorSpace;
      const prior=renderer.getRenderTarget();
      function render(){
        renderer.setRenderTarget(target);renderer.render(t.scene,camera);
        const buffer=new Uint8Array(4*width*height);
        renderer.readRenderTargetPixels(target,0,0,width,height,buffer);
        return buffer;
      }
      const u=t.sky.material.uniforms;
      const garden=[u.a,u.b].find(item=>item.value===yard.cell.r.sky);
      const old=garden?.value;
      const c=new THREE.DataTexture(new Uint8Array([15,50,13,255]),1,1);
      c.needsUpdate=true;
      const wires=lake.cell.terrain.landmarks.filter(f=>f.oblique).flatMap(f=>f.spans.flatMap(s=>s.wires));
      try{
        const visible=render();walls.visible=false;const hidden=render();walls.visible=true;
        let n=0,found=0,total=0,projected=0;
        for(const {a,b,sag} of wires)for(let k=2;k<19;k++){
          const v=k/20,q=a.clone().lerp(b,v).add(offset);
          q.y-=4*sag*v*(1-v);q.project(camera);
          const x=Math.floor((q.x+1)*width/2),y=Math.floor((q.y+1)*height/2);
          if(x<2||y<2||x>=width-2||y>=height-2)continue;
          let delta=0;
          for(let i=-1;i<=1;i++){
            const idx=4*((y+i)*width+x);
            delta=Math.max(delta,Math.abs(visible[idx+1]-hidden[idx+1]));
          }
          n++;total+=delta;if(delta>=8)found++;
        }
        let bleed=0,peak=0;
        if(garden){
          garden.value=c;
          const altered=render();garden.value=old;
          lake.ridge.visible=false;const clear=render();lake.ridge.visible=true;
          for(let i=0;i<visible.length;i+=4){
            if(Math.abs(altered[i]-clear[i])<4)continue;
            projected++;
            const d=Math.abs(altered[i]-visible[i]);
            if(d>1)bleed++;
            peak=Math.max(peak,d);
          }
        }
        return {z:t.zero.z-walker.pos.z,w:t.lightPosition,n,found,contrast:total/n,projected,bleed,peak};
      }finally{
        if(garden)garden.value=old;
        walls.visible=true;lake.ridge.visible=true;
        renderer.setRenderTarget(prior);target.dispose();c.dispose();
      }
    });
    console.log(label,JSON.stringify(stats));
    return stats;
  }
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-6.2);await move('w','z',-10.85);
    const gate=await probe('gate');
    await move('w','z',-12.12);const edge=await probe('edge');
    await move('w','z',-17.2);const ice=await probe('ice');
    await turn(Math.PI);await snap('reverse');
    await move('w','z',-9.7);await turn(-Math.PI);await snap('home');
    assert.equal((await state()).index,0);
    if(!process.env.BASELINE)for(const m of [gate,edge,ice]){
      assert(m.n>=200 && m.found>.70*m.n && m.contrast>=20);
      assert(m.projected>15000 && m.bleed===0);
    }
  }finally{await p.keyboard.up('Shift');}
  const run=await p.evaluate(()=>window.run);
  assert.equal(run.blocked+run.waiting+run.hidden+run.armSkips,0);
  assert.deepEqual(errors,[]);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
