// Measure coverage of the same opening while walking in from the lake
// and the side path. Draw the real compiled fade against an uncut reference
// in the current lens. Neither the avatar nor the camera is repositioned.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');

async function inspect(p){
  return p.evaluate(()=>{
    const {S,THREE:T,app:{renderer,camera}}=valley,t=S.photo.trail;
    const slot=t.slots.get(0),record=t.valley.canopy.tiles.get('0,0');
    const near=slot.group.getObjectByName('Rock, fence and trunk surfaces'),far=record.solid;
    const ranges=slot.cell.terrain.structures.ranges;
    const arch=ranges.find(r=>r.kind==='arch');
    const start=ranges.slice(0,ranges.indexOf(arch)).reduce((v,r)=>v+r.count,0);
    const scene=new T.Scene();scene.fog=t.scene.fog;scene.background=new T.Color(0);
    const target=new T.WebGLRenderTarget(944,592),last=renderer.getRenderTarget();
    const draw=()=>{
      const a=new Uint8Array(target.width*target.height*4);
      renderer.setRenderTarget(target);renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,target.width,target.height,a);
      return a;
    };
    const copy=(obj,root,plain=false)=>{
      // Keep the actual discard, depth and alpha code. Paint surviving
      // fragments white so the score is independent of fog and time of day.
      const src=obj.material,m=plain?new T.MeshBasicMaterial({fog:false}):src.clone();
      if(!plain){
        m.customProgramCacheKey=()=>src.customProgramCacheKey()+'-mask';
        m.onBeforeCompile=(shader,r)=>{
          src.onBeforeCompile(shader,r);
          shader.fragmentShader=shader.fragmentShader.replace('#include <dithering_fragment>',
            'gl_FragColor.rgb=vec3(1.);');
        };
      }
      const mesh=new T.Mesh(obj.geometry,m);mesh.position.copy(root.position);
      mesh.renderOrder=obj.renderOrder;scene.add(mesh);return mesh;
    };
    const ref=copy(near,slot.group,true),close=copy(near,slot.group),distant=copy(far,far);
    const save=[near,far].map(o=>({...o.geometry.drawRange}));
    try{
      near.geometry.setDrawRange(arch.start,arch.count);
      far.geometry.setDrawRange(start,arch.count);
      close.visible=distant.visible=false;const full=draw();
      ref.visible=false;close.visible=true;const single=draw();
      distant.visible=far.visible;const both=draw();
      let pixels=0,old=0,now=0,extra=0;
      for(let i=0;i<full.length;i+=4){
        if(full[i]){pixels++;old+=single[i]/255;now+=both[i]/255;}
        else if(both[i]>2)extra++;
      }
      return {pixels,old:old/pixels,now:now/pixels,extra,triangles:arch.count/3};
    }finally{
      [near,far].forEach((o,i)=>o.geometry.setDrawRange(save[i].start,save[i].count));
      for(const mesh of scene.children)mesh.material.dispose();
      renderer.setRenderTarget(last);target.dispose();
    }
  });
}

play('ef6178930ef9','arch',async({p,layout,snap,state,turn,tilt,move,errors})=>{
  const s=Math.sign(layout.arch.x),toward=s>0?'d':'a',away=s>0?'a':'d';
  const shots={};
  async function probe(name){
    await snap(name);
    const {x,z,index}=await state(),m=shots[name]=await inspect(p);
    console.log(name,JSON.stringify({x,z,index,...m}));
  }
  await p.keyboard.down('Shift');
  try{
    await p.keyboard.press('v');await tilt(.17);
    await move('s','z',23.1);
    const diagonal=-s*.71;
    await turn(diagonal);await probe('lake');await turn(-diagonal);
    await move('w','z',2.59);
    await move(away,'x',-s*8.8);
    const angle=-s*(Math.PI/2-.18);
    for(const [label,x] of [['far',null],['first',-4.25],['mid',-.7],['near',6.1]]){
      if(x!==null)await move(toward,'x',s*x);
      await turn(angle);await probe(label);await turn(-angle);
    }
    await move(toward,'x',s*19.62);
    await move('w','z',-2.1);await snap('under');
    await move('w','z',-6.15);await turn(Math.PI);await snap('reverse');
    await move('w','z',2.34);await turn(-Math.PI);
    await move(away,'x',s*.12);await p.keyboard.press('v');await snap('return');
  }finally{await p.keyboard.up('Shift');}
  const {waiting,ids}=await p.evaluate(()=>run);
  console.log('walk',JSON.stringify({waiting,ids,errors}));
  assert.equal(waiting,0);assert.equal(ids.length,3);
  assert.deepEqual(errors,[]);
  for(const m of Object.values(shots)){
    assert(m.pixels>1000 && m.now>.995 && m.extra<4);
  }
  assert(shots.far.old<.01 && shots.first.old<.8 && shots.near.old>.99);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
