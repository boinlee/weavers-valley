// Look through the actual walking camera towards both joining patches.
// Compare silhouettes of the distant crowns against the full leaf meshes
// projected to the same lens. No picture is used to synthesize this test.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
const before=!!process.env.ORIG;
play('efe37d174752','tree',async({p,snap,turn,move,errors})=>{
  const inspect=async label=>{
    await p.waitForTimeout(950);
    await snap(label);
    const result=await p.evaluate(()=>{
      const {S,THREE:T,walker,app:{renderer,camera}}=valley,t=S.photo.trail;
      const v=t.valley,belt=v.canopy,tiles=belt?.tiles;
      const report={roots:0,heads:0,ground:0,rootError:0,scaleError:0,colourError:0,
        missing:0,seen:0,same:0,union:0,views:[],changed:0,drift:0};
      // Validate the submitted instance attributes against all current
      // trunks, upright collars, crown matrices and measured tints.
      if(tiles)for(const {group,row,col,cell} of t.allSlots()){
        const g=cell.terrain,tile=tiles.get(col+','+row);
        const stems=g.woods.concat(g.landmarks.filter(m=>m.kind==='tree'));
        const leaves=group.children.find(m=>m.name==='Crown and twigs'&&m.geometry.type==='IcosahedronGeometry');
        if(!stems.length)continue;
        if(!tile || !leaves)throw Error('Missing tree geometry');
        const attr=tile.mesh.geometry.attributes.site.data;
        const xyz=(x,y,z)=>[x,y,z].map(n=>n.toFixed(4)).join(',');
        const sites=new Map(),m=new T.Matrix4(),colour=new T.Color();
        for(let i=0;i<leaves.count;i++){
          leaves.getMatrixAt(i,m);const a=m.elements;
          sites.set(xyz(a[12],a[13],a[14]),i);
        }
        const r=attr.array;
        for(let i=0;i<r.length;i+=attr.stride){
          const x=r[i],y=r[i+1],z=r[i+2];
          if(r[i+3]<0){
            report.roots++;
            const e=Math.min(...stems.map(s=>Math.hypot(s.x-x,s.z-z)));
            report.rootError=Math.max(report.rootError,e,group.position.distanceTo(tile.mesh.position));
            report.ground=Math.max(report.ground,Math.abs(y-g.at(x,z)));
            continue;
          }
          report.heads++;
          const index=sites.get(xyz(x,y,z));
          if(index===undefined){report.missing++;continue;}
          leaves.getMatrixAt(index,m);leaves.getColorAt(index,colour);
          const a=m.elements;
          report.scaleError=Math.max(report.scaleError,Math.abs(Math.hypot(a[0],a[2])-r[i+3]),
            Math.abs(a[5]-r[i+4]),Math.abs(Math.hypot(a[8],a[10])-r[i+5]));
          report.colourError=Math.max(report.colourError,Math.abs(r[i+7]-colour.r),
            Math.abs(r[i+8]-colour.g),Math.abs(r[i+9]-colour.b));
        }
        if(stems.length!==g.treeSurvey.length)throw Error('Incomplete trunk count');
      }
      const w=720,h=380,target=renderer.getRenderTarget(),rt=new T.WebGLRenderTarget(w,h);
      rt.texture.colorSpace=T.SRGBColorSpace;
      const scene=new T.Scene();scene.background=new T.Color(0);
      const draw=(s,c)=>{
        renderer.setRenderTarget(rt);renderer.render(s,c);
        const a=new Uint8Array(w*h*4);renderer.readRenderTargetPixels(rt,0,0,w,h,a);
        return a;
      };
      const diff=(a,b)=>{
        let n=0;
        for(let i=0;i<a.length;i+=4)
          if(Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])))>=4)n++;
        return n;
      };
      try{
        if(tiles){
          const view=draw(t.scene,camera);
          const visible=[...tiles.values()].map(t=>t.mesh).filter(m=>m?.visible);
          for(const mesh of visible)mesh.visible=false;
          try{report.changed=diff(view,draw(t.scene,camera));}
          finally{for(const mesh of visible)mesh.visible=true;}
          report.drift=diff(view,draw(t.scene,camera));
        }
        // Clip to the mid-distance band. Neither the high-detail mesh
        // nor the outer skyline normally supplies pixels in this band.
        for(const side of [1,-1]){
          const slot=t.slots.get(t.index+side);
          const mesh=slot.group.children.find(m=>m.name==='Crown and twigs'&&m.geometry.type==='IcosahedronGeometry');
          const full=new T.InstancedMesh(mesh.geometry,new T.MeshBasicMaterial({color:0xffffff}),mesh.count);
          full.instanceMatrix.copy(mesh.instanceMatrix);
          full.position.copy(slot.group.position);full.frustumCulled=false;
          const low=tiles?.get(slot.col+','+slot.row)?.mesh??v.woods;
          // Remove bark in both cases. Keep the original crown generator,
          // instance attributes, world transforms and visibility ranges.
          const opts=low.material;
          const vPoint=tiles?'point':'vPoint';
          const origin=new T.Vector2(58*slot.col,-24*slot.row);
          const mat=new T.ShaderMaterial({defines:opts.defines,uniforms:{...opts.uniforms,tile:{value:origin}},
            vertexShader:opts.vertexShader.replace(/}\s*$/,tiles?
              'if(form.x<0.)gl_Position=vec4(2.); }':'if(bark>.5)gl_Position=vec4(2.); }'),
            fragmentShader:'uniform vec2 tile; varying vec3 '+vPoint+';'+
              (tiles?'varying float coverage;':'')+'void main(){'+
              'vec2 d=abs(tile-'+vPoint+'.xz);if(d.x>29.||d.y>12.)discard;'+
              (tiles?'if(coverage<.1)discard;':'')+'gl_FragColor=vec4(1.);}'});
          const proxy=new T.Mesh(low.geometry,mat);
          proxy.frustumCulled=false;proxy.position.copy(low.position);
          for(const yaw of [-.31,0,.31]){
            const lens=new T.PerspectiveCamera(54,w/h,24,33);
            lens.position.copy(walker.pos);lens.position.y+=1.62;
            lens.rotation.y=(side===1?0:Math.PI)+yaw;
            scene.add(full);const a=draw(scene,lens);scene.remove(full);
            scene.add(proxy);const b=draw(scene,lens);scene.remove(proxy);
            let area=0,overlap=0,union=0;
            for(let i=0;i<a.length;i+=4){
              if(a[i])area++;
              if(a[i]&&b[i])overlap++;
              if(a[i]||b[i])union++;
            }
            report.seen+=area;report.same+=overlap;report.union+=union;
            report.views.push([side,yaw,area,overlap,union]);
          }
          full.dispose();full.material.dispose();mat.dispose();
        }
        report.iou=report.same/report.union;
        report.gl=renderer.getContext().getError();
      }finally{renderer.setRenderTarget(target);rt.dispose();}
      return report;
    });
    console.log(label,JSON.stringify(result));
    if(!before){
      assert(result.roots>=40 && result.heads>=900 && result.seen>8000);
      assert(Math.max(result.drift,result.gl,result.missing,result.colourError,
        result.scaleError,result.rootError,result.ground)<1e-4);
      assert(result.iou>.73 && result.changed>600);
    }
  };
  await move('s','z',2.35);
  await p.keyboard.press('v');await inspect('north');
  await turn(Math.PI);await inspect('south');
  await turn(-Math.PI);await p.keyboard.press('v');
  await p.keyboard.down('Shift');
  try{
    await move('d','x',9);
    await move('d','x',19.64);
    await inspect('crest');
    await turn(-Math.PI/2);await snap('far');
    await move('w','x',28.86);await snap('threshold');
    await move('w','x',37.1);await snap('approach');
    await move('w','x',46.4);await snap('near');
    await turn(Math.PI);await snap('reverse');
    await move('w','x',24.4);await move('w','x',8.2);await move('w','x',1);
    await turn(-Math.PI/2);await snap('return');
  }finally{await p.keyboard.up('Shift');}
  const run=await p.evaluate(()=>window.run);
  console.log('walk',JSON.stringify(run),errors);
  assert.equal(run.hidden+run.waiting+run.blocked+run.lowBlocked+run.armSkips,0);
  assert(run.ids.length===3 && run.ids[0]===run.ids.at(-1));assert.deepEqual(errors,[]);
},async p=>{
  await limitFrames(p,30);
  if(before){
    const fs=require('node:fs'),path=require('node:path');
    await p.route('**/js/*.js*',route=>{
      const file=path.join(process.env.ORIG,path.basename(new URL(route.request().url()).pathname));
      return fs.existsSync(file)?route.fulfill({path:file,contentType:'text/javascript'}):route.continue();
    });
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
