// Compare the original and the rendered canvases in the registered camera.
// Use real surface intersections to exclude the generated footpaths.
const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');
play('c7b5a7ea79df','swing',async({p,errors,snap})=>{
  await snap('entry');
  await p.keyboard.press('i');
  if(!process.env.BASELINE){
    const detail=await p.locator('#surveyNote').innerText();
    assert.match(detail,/하늘과 담장 아래 잔디 색/);
    assert.match(detail,/햇빛의 방향과 안개 농도/);
  }
  await snap('evidence');
  await p.locator('#bCompare').click();
  await p.locator('#compareBoards').waitFor({state:'visible'});
  await p.locator('#compareBoards').click();
  await p.getByRole('button',{name:'그네 단서'}).waitFor({state:'visible'});
  await p.locator('[data-split="0"]').click();await snap('boards');
  const stats=await p.evaluate(async save=>{
    const {S,THREE}=valley,t=S.photo.trail,g=t.active.terrain;
    const {MeshBVH}=await import('three-mesh-bvh');
    const ground=new MeshBVH(g.surface.geometry,{indirect:true});
    const {width:w,height:h,fx,fy,pitch,originZ,eye}=g.board.camera;
    const ray=new THREE.Ray(new THREE.Vector3(0,eye,originZ));
    const right=new THREE.Vector3(1,0,0);
    const area=[...document.querySelectorAll('#compareView canvas')];
    const buffers=area.map(c=>c.getContext('2d').getImageData(0,0,c.width,c.height));
    if(buffers.some(t=>t.width!==960||t.height!==536))throw Error('wrong crop');
    const [u0,v0,u1,v1]=t.active.info.landscape.playground.members[0].line;
    const ranges={boards:[150,178,342,243],sky:[290,26,472,99],planks:[341,451,433,529],
      grass:[316,306,951,416],post:[778,233,839,393]};
    const m={};
    for(const [id,[a,b,c,d]] of Object.entries(ranges)){
      const pixels=[];
      for(let y=b;y<d;y++)for(let x=a;x<c;x++){
        const i=(x+y*w)*4;
        if(id==='grass'){
          // Avoid the hen, the tricycle and the swing in both images.
          if(x>446 && x<868)continue;
          ray.direction.set((x+.5-w/2)/fx,(h/2-y-.5)/fy,-1).normalize().applyAxisAngle(right,-pitch);
          const hit=ground.raycastFirst(ray,THREE.DoubleSide,0,19);
          if(!hit || hit.point.z> -3.55 || hit.point.z<g.panelFrame.fenceZ+.4 ||
            g.paths.distance(hit.point.x,hit.point.z)<1.38)continue;
        }
        if(id==='post'){
          // Sample the centre of the near blue tube. Ignore occluding
          // feathers, steel collars and the differently painted brace.
          if(Math.abs(x-(u0+(u1-u0)*(y-v0)/(v1-v0)))>2 || buffers[1].data[i+2]-buffers[1].data[i]<22)continue;
        }
        pixels.push(i);
      }
      const values=buffers.map(t=>{
        const l=[[],[],[],[]];
        for(const i of pixels){
          const [r,g,b]=t.data.subarray(i,i+3);
          l[0].push(r);l[1].push(g);l[2].push(b);l[3].push(.2126*r+.7152*g+.0722*b);
        }
        return l.map(seq=>+seq.sort((a,b)=>a-b)[seq.length>>1].toFixed(2));
      });
      m[id]={n:pixels.length,mesh:values[0],source:values[1]};
      if(save)m[id].indices=pixels.map(i=>i/4);
    }
    return m;
  },!!process.env.DAY_REPORT);
  if(process.env.DAY_REPORT){
    require('node:fs').writeFileSync(process.env.DAY_REPORT,JSON.stringify(stats));
    for(const area of Object.values(stats))delete area.indices;
  }
  console.log(JSON.stringify(stats),errors);
  await p.keyboard.press('Escape');
  assert.deepEqual(errors,[]);
  if(!process.env.BASELINE){
    for(const [name,{n,mesh,source}] of Object.entries(stats)){
      assert(n>500 && Math.abs(mesh[3]-source[3])<8,name+' brightness');
      assert(Math.max(...source.slice(0,3).map((v,i)=>Math.abs(v-mesh[i])))<=16,name+' colour');
    }
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
