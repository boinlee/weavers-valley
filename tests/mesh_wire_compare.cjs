const assert=require('node:assert/strict');
const {play}=require('./mesh_play.cjs');

const frontal=process.env.WORLD==='db4d96dfd79d';
play('ef6178930ef9',frontal?'ridge':'wire',async({p,snap,state,errors,move})=>{
  const open=p.locator('#bCompare'),panel=p.locator('#sceneCompare');
  const area=id=>panel.locator('[data-area="'+id+'"]'),split=value=>panel.locator('[data-split="'+value+'"]');
  const active=p.locator('#compareSplit'),clues=p.locator('#compareWires');
  const memory=[];
  const supported=await p.evaluate(()=>!!valley.S.photo.info.landscape.rail.cables);
  const highlights=()=>p.evaluate(()=>{
    const panel=document.querySelector('#sceneCompare');
    const counts=Array.from(panel.querySelectorAll('canvas'),c=>{
      const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let n=0;
      for(let i=0;i<a.length;i+=4)if(a[i]===255 && a[i+1]===221 && a[i+2]===98)n++;
      return n;
    });
    return {counts,overflow:[panel.scrollWidth-panel.clientWidth,panel.scrollHeight-panel.clientHeight]};
  });
  // The neighbour's full mesh has cutouts underneath the boardwalk.
  // Its simplified walking surface must still be lit at every vertex.
  const normals=await p.evaluate(()=>{
    const {trail}=valley.S.photo;
    let count=0,bad=0;
    trail.scene.traverse(m=>{
      if(m.name!=='Approach ground')return;
      const n=m.geometry.attributes.normal;
      for(let i=0;i<n.count;i++){
        const length=Math.hypot(n.getX(i),n.getY(i),n.getZ(i));
        if(!(length>.99 && length<1.01))bad++;
        count++;
      }
    });
    return {count,bad};
  });
  console.log('normals',normals);
  assert(normals.count>0 && !normals.bad);
  await p.keyboard.press('i');
  const note=await p.locator('#surveyNote').innerText();
  assert(note.includes('밑동') && note.includes('철사'));
  for(const [name,w,h] of [['wide',1180,740],['phone',390,844],['short',844,390],['small',320,568]]){
    await p.setViewportSize({width:w,height:h});await p.waitForTimeout(200);
    const start=await state();
    const visible=()=>p.evaluate(()=>valley.S.photo.hero.o.visible);
    assert(await visible());
    await open.tap();await active.waitFor({timeout:3600});
    for(const side of ['west','east']){
      await area(side).tap();await snap(name+'-'+side);
      assert(await visible());
      const seen=await p.evaluate(side=>{
        const panel=document.querySelector('#sceneCompare');
        const view=panel.querySelector('#compareView');
        const {S}=valley,t=S.photo.trail,rail=t.active.info.landscape.rail;
        const posts=rail.anchors.filter(p=>p.contact && (p.x<0)===(side==='west'));
        const counts=Array.from(view.querySelectorAll('canvas'),canvas=>{
          const {width:w,height:h}=canvas;
          const a=canvas.getContext('2d').getImageData(0,0,w,h).data;
          const marks=[];
          for(let i=0;i<a.length;i+=4)if(a[i]===118 && a[i+1]===237 && a[i+2]===178){
            const x=(i/4)%w,y=Math.floor(i/4/w);
            if(marks.every(pt=>Math.hypot(x-pt[0],y-pt[1])>14))marks.push([x,y]);
          }
          return marks;
        });
        return {side,n:posts.length,counts,heightExcess:panel.scrollHeight-panel.clientHeight,excess:panel.scrollWidth-panel.clientWidth,
          overflow:document.body.scrollWidth-innerWidth,summary:panel.querySelector('h2').innerText};
      },side);
      console.log(name,JSON.stringify(seen));
      assert(seen.n>0 && seen.excess<=1 && seen.overflow<=1);
      if(w>=620)assert(seen.heightExcess<=1);
      for(const a of seen.counts)assert.equal(a.length,seen.n);
      for(const [x,y] of seen.counts[0])assert(seen.counts[1].some(([i,j])=>Math.hypot(i-x,j-y)<=3));
      assert.equal(await area(side).getAttribute('aria-pressed'),'true');
      await split(0).tap();await snap(name+'-'+side+'-mesh');
      await split(100).tap();await snap(name+'-'+side+'-source');
      assert.equal(await clues.isVisible(),supported);
      if(supported){
        const base=await highlights();
        await clues.tap();assert.equal(await active.inputValue(),'50');
        assert.equal(await clues.getAttribute('aria-pressed'),'true');
        if(frontal)assert((await panel.innerText()).includes('세 화면에서 확인한 철사 '+(side==='west'?6:12)+'구간'));
        const lit=await highlights();
        console.log('highlight',name,side,lit);
        assert(lit.counts[0]>base.counts[0]+100);
        assert.equal(lit.counts[1],base.counts[1]);
        assert(lit.overflow.every(v=>v<=1));
        await snap(name+'-'+side+'-clues');
        await split(0).tap();await snap(name+'-'+side+'-lit');
        await clues.tap();
        assert.equal(await clues.getAttribute('aria-pressed'),'false');
        assert.deepEqual((await highlights()).counts,base.counts);
      }
      await split(50).tap();
    }
    await area('full').tap();assert(await clues.isHidden());assert(await p.locator('#compareView img').isVisible());
    if(!frontal){await area('rock').tap();assert(await p.locator('#comparePixels').isVisible());}
    else assert(await area('rock').isHidden());
    await area('west').tap();await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
    assert(await visible());
    const pos=await state();
    assert(Math.hypot(pos.x-start.x,pos.z-start.z,pos.yaw-start.yaw)<.0001);
    memory.push(await p.evaluate(()=>{
      const {textures,geometries}=valley.app.renderer.info.memory;
      return [textures,geometries];
    }));
  }
  console.log('released',memory);
  assert(memory.at(-1).every((v,i)=>v<=memory[0][i]));
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
