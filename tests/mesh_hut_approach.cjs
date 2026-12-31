// From the field, look back at the last house. Isolate the actual colour
// contribution of its distant roof and walls at a fixed camera and pose.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('efe37d174752','tree',async({p,move,turn,snap,errors})=>{
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-10.45);await move('a','x',-1.46);await turn(Math.PI-.35);
    await p.keyboard.press('v');await p.waitForTimeout(420);
    await snap('house');
    const result=await p.evaluate(()=>{
      const {app:{renderer,camera},S,THREE:T,walker}=valley,t=S.photo.trail;
      const slot=t.slots.get(-1),terrain=slot.cell.terrain;
      const far=t.valley.canopy.tiles.get('0,-1').solid;
      const {ranges}=far.userData;
      const last=ranges.at(-1);
      if(last.kind!=='shed')throw Error('Missing separate house surface');
      const target=new T.WebGLRenderTarget(944,592),prior=renderer.getRenderTarget();
      target.texture.colorSpace=T.SRGBColorSpace;
      const draw=()=>{
        const data=new Uint8Array(4*944*592);
        renderer.setRenderTarget(target);renderer.render(t.scene,camera);
        renderer.readRenderTargetPixels(target,0,0,944,592,data);
        return data;
      };
      const g=far.geometry,old={...g.drawRange};
      const diff=(a,b)=>{
        let n=0;
        for(let i=0;i<a.length;i+=4)
          if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>3)n++;
        return n;
      };
      try{
        const full=draw();
        g.setDrawRange(0,g.attributes.position.count-last.count);
        const missing=draw();
        g.setDrawRange(old.start,old.count);
        return {z:slot.group.position.z+terrain.building.mark.z-walker.pos.z,
          faces:last.count/3,changed:diff(full,missing),drift:diff(full,draw())};
      }finally{
        g.setDrawRange(old.start,old.count);renderer.setRenderTarget(prior);target.dispose();
      }
    });
    console.log('house',result,errors);
    assert(result.z>24 && result.changed>350 && result.drift===0);
    assert.deepEqual(errors,[]);
  }finally{await p.keyboard.up('Shift');}
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
