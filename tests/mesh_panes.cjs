// Set PANES to the output of mesh_pane_holdout.py. Score only rays
// that actually cross the full thickness of the finished shed wall.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {play}=require('./mesh_play.cjs');
play('e0124fb3fdbd','shed',async({p,errors,snap})=>{
  const masks=JSON.parse(fs.readFileSync(process.env.PANES));
  const report=await p.evaluate(async ({seed,frames,rect})=>{
    const {S,THREE:T}=valley,t=S.photo.trail,cell=t.active,g=cell.terrain;
    const data=cell.info.landscape;
    if(data.seed!==seed || !g.building?.mark.panes)throw Error('Expected a fitted side wall');
    const {Terrain}=await import('./js/terrain.js');
    const control=structuredClone(data);
    delete control.courtyard.window.panes;
    const old=new Terrain(control,t.vision);
    const {width,height,fx,fy,pitch,eye}=data.courtyard.camera;
    const {unit,originZ}=g.courtyard,cp=Math.cos(pitch),sp=Math.sin(pitch);
    const [left,top,w,h]=rect,ray=new T.Ray();
    function score(terrain){
      const {mark:m,mover}=terrain.building;
      const results={rays:0,same:0,union:0,worst:1,visible:0,source:0};
      for(const frame of frames){
        if(data.frames.includes(frame.index))throw Error('Reused a fitting frame');
        ray.origin.set(frame.shift*unit/fx,.028+eye*unit,originZ);
        let same=0,union=0;
        for(let j=0;j<h;j++)for(let i=0;i<w;i++){
          const y=(j+top-height/2)/fy;
          ray.direction.set((i+left-width/2)/fx,-sp-cp*y,sp*y-cp).normalize();
          const length=(m.x+m.inner*(m.half-.14)-ray.origin.x)/ray.direction.x;
          const seen=!mover.bvh.raycastFirst(ray,T.DoubleSide,0,length);
          const measured=frame.mask[j*w+i]>0;
          results.visible+=+seen;results.source+=+measured;
          if(seen && measured)same++;
          if(seen || measured)union++;
          results.rays++;
        }
        results.same+=same;results.union+=union;
        results.worst=Math.min(results.worst,same/union);
      }
      results.iou=results.same/results.union;
      return results;
    }
    try{
      const mesh=g.building.mesh;
      const shared=mesh.material.userData.grain?.texture===g.surface.material.userData.grain?.texture;
      const timber=mesh.geometry.attributes.woodLane?.array.filter(id=>id>0).length;
      return {before:score(old),after:score(g),overlay:!!cell.info.recoveredWalk,shared,timber};
    }finally{old.dispose();}
  },masks);
  console.log('openings',JSON.stringify(report));
  for(const phone of [false,true]){
    const label=phone?'phone':'wide';
    if(phone)await p.setViewportSize({width:390,height:844});
    await p.locator('#where').tap();
    await p.locator('#bCompare').tap();
    const frame=p.locator('[data-area=window]');
    const ground=p.locator('#compareGround');
    await frame.waitFor({timeout:3500});
    await ground.tap();await frame.tap();
    const split=p.locator('#compareSplit');
    const pos=Number(await split.inputValue());
    assert(pos>10 && pos<45);
    assert(await ground.isHidden());
    assert.match(await p.locator('#compareMessage').innerText(),/두 창/);
    const dlg=p.locator('#sceneCompare');
    assert(await dlg.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    await snap(label+'-panes');
    await p.locator('[data-split="0"]').tap();await snap(label+'-mesh');
    await p.locator('[data-split="100"]').tap();await snap(label+'-film');
    await p.locator('[data-area=full]').tap();
    assert.equal(await split.inputValue(),'50');
    assert.equal(await ground.getAttribute('aria-pressed'),'false');
    assert(await ground.isVisible());
    await ground.tap();await ground.tap();
    await p.locator('#compareClose').tap();await p.keyboard.press('Escape');
  }
  assert(report.shared && report.timber>1000);
  assert(report.after.iou>report.before.iou && report.after.worst>.78);
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
