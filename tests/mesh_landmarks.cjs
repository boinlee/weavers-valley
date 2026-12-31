// Travel until each of the five places has been streamed at least once.
// Compare the retained drawing buffers to the actual collision geometry
// and the freshly joined ground, including revisits from the other side.
const assert=require('node:assert/strict');
const {play,limitFrames}=require('./mesh_play.cjs');
play('ef6178930ef9','arch',async({p,move,turn,errors,snap})=>{
  await p.evaluate(()=>{
    const t=valley.S.photo.trail;
    const seen=new WeakSet(),resources=new Set();
    window.stats={kinds:{},nodes:0,freed:0,bad:0,anchors:0,drift:0,ground:0,seams:0,late:0,
      places:[],peakBytes:0,faces:0,fields:0,shared:0};
    const m=stats;
    window.inspectTerrain=()=>{
      const cache=t.valley.canopy.tiles;
      let bytes=0;
      for(const {solid,land} of cache.values())for(const mesh of [solid,land]){
        const g=mesh.geometry;
        bytes+=g.index?.array.byteLength??0;
        for(const attr of Object.values(g.attributes))bytes+=attr.array.byteLength;
        if(!seen.has(mesh)){
          seen.add(mesh);m.nodes++;
          for(const res of [mesh.geometry,mesh.material]){
            resources.add(res);res.addEventListener('dispose',()=>{m.freed++;resources.delete(res);});
          }
        }
      }
      m.peakBytes=Math.max(m.peakBytes,bytes);
      for(const {group,col,row,cell} of t.allSlots()){
        const tile=cache.get(col+','+row);
        const {solid,land}=tile,terrain=cell.terrain;
        if(!m.places.includes(cell.id))m.places.push(cell.id);
        if(!solid.position.equals(group.position)||!land.position.equals(group.position))m.drift++;
        const {source,ranges,grid,grain}=terrain.structures;
        const a=solid.geometry.attributes;
        if(a.woodLane && solid.material.userData.grain.texture!==grain.texture)m.bad++;

        let start=0;
        for(const {kind,x,z,count,start:src,leaf} of ranges){
          const house=kind==='shed';
          const moving=kind==='gate'?terrain.gates.flatMap(g=>g.leaves)[leaf]:house?terrain.building:null;
          const originalMesh=moving?moving.mesh.geometry:source;
          const hit=(moving?moving.mover.bvh:terrain.collision).geometry.attributes.position.array;
          m.kinds[kind]=(m.kinds[kind]||0)+1;m.faces+=count/3;
          for(let i=start;i<start+count;i++){
            const anchor=a.bearing.array;
            if(anchor[2*i]!==Math.round(x*100)||anchor[2*i+1]!==Math.round(z*100))m.anchors++;
          }
          for(const [name,dest] of Object.entries(a)){
            if(name==='bearing')continue;
            const original=originalMesh.attributes[name],size=dest.itemSize;
            for(let j=0;j<count*size;j++){
              const v=dest.array[start*size+j];
              m.fields++;
              if(v!==(original?.array[src*size+j]??0) || (name==='position' && v!==hit[src*size+j]))m.bad++;
            }
          }
          start+=count;
        }
        if(start!==a.position.count)m.bad++;
        const {RES,WIDTH,N}=grid;
        const ground=terrain.surface.geometry.attributes,far=land.geometry.attributes;
        const v=far.position;
        for(let i=0;i<v.count;i++){
          const x=v.getX(i),z=v.getZ(i),k=RES*(x+WIDTH+N*(z+grid.LENGTH/2));
          if(Math.abs(v.getY(i)+.025-terrain.at(x,z))>1e-5)m.ground++;
          for(const key of ['color','normal'])for(let c=0;c<3;c++){
            if(far[key].array[3*i+c]!==ground[key].array[3*k+c])m.late++;
          }
          if(z===-grid.LENGTH/2){
            const next=t.columns.get(col).get(row+1);
            if(!next)continue;
            const right=cache.get(col+','+(row+1)).land.geometry.attributes;
            const offset=v.count-(2*grid.SPAN+1);
            m.shared++;
            if(Math.abs(right.position.getY(offset+i)-v.getY(i))>1e-5)m.seams++;
          }
        }
      }
    };
  });
  const inspect=async()=>{
    await p.waitForFunction(()=>valley.S.photo.trail.slots.size===3);
    await p.evaluate(()=>inspectTerrain());
  };
  await inspect();
  await p.keyboard.down('Shift');
  try{
    await move('w','z',-24);await inspect();
    await move('w','z',-48);await inspect();await turn(Math.PI);await snap('look-back');
    await move('w','z',-24);await inspect();
    await move('w','z',-.12);await inspect();await turn(-Math.PI);
  }finally{await p.keyboard.up('Shift');}
  await p.keyboard.press('h');await p.waitForSelector('#title');
  const m=await p.evaluate(()=>stats);console.log('landmarks',JSON.stringify(m),errors);
  assert.deepEqual(errors,[]);
  assert(m.faces>10000 && m.places.length===5 && m.shared>=1000);
  for(const kind of ['fence','arch','cairn','rock','rim','ridgeStone','outcrop','shed','swing'])assert(m.kinds[kind]>0);
  assert.equal(m.anchors+m.bad+m.drift+m.seams+m.ground+m.late,0);
  assert.equal(m.freed,2*m.nodes);
},p=>limitFrames(p,30)).catch(e=>{console.error(e);process.exitCode=1;});
