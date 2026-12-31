// Compare two independent changes on the same terrain. The upper layers
// should affect shading without changing the walkable mesh. The registered
// cliff section should change the lip without moving the route underneath.
const {play}=require('./mesh_play.cjs');
const assert=require('node:assert/strict');
play('ef6178930ef9','pass',async({p,errors})=>{
  const all=await p.evaluate(async()=>{
    const {S,THREE:T}=valley,t=S.photo.trail;
    const {extension}=await import('./js/extension.js');
    const {Terrain}=await import('./js/terrain.js');
    const {hoodoos}=await import('./js/hoodoos.js');
    const out=[];
    for(const stop of t.stops){
      const {info,sky}=await stop.prepare(undefined,'mesh');sky.dispose();
      const src=info.landscape;
      if(!['dune','snow'].includes(src.biome))continue;
      const terrain=new Terrain(src,t.vision),base={info,terrain,id:stop.id};
      const m={biome:src.biome,sites:0,points:0,hits:0,shifted:0,shift:0,outline:0,
        colors:0,deformed:0,source:0,examples:[]};
      try{
        for(let i=0;i<12;i++){
          const row=i-6,col=3*(i%3-1)-2*row;
          const make=()=>extension(base,row,col).create().info.landscape;
          const data=make(),g=new Terrain(data,t.vision),path=g.paths.hoodoo;
          const a=data.generated.hoodoo;
          if(!a || !path)throw Error('Missing generated cleft');
          m.sites++;
          try{
            const x=path.left,q=new T.Vector3();
            const large={radius:.77,height:2.82,step:.055};
            for(const dx of [-.025,0,.025])for(let z=path.back;z<=path.nose;z+=.04){
              q.set(x+dx,g.at(x+dx,z),z);m.points++;
              if(g.collision.occupied(q,large)){
                m.hits++;if(m.examples.length<5)m.examples.push([row,col,q.x,z]);
              }
            }
            const parts=[],marks=[];
            hoodoos(data,g.at,parts,marks);
            for(const [j,c] of marks.entries()){
              const pos=parts[j].attributes.position;
              const offset=Math.abs(c.x-x)-1.96;
              if(offset>.001)m.shifted++;
              m.shift=Math.max(m.shift,offset);
              if(Math.abs(c.y-g.at(c.x,c.z))>1e-5)throw Error('Floating base');
              if(c.foot.length<12 || c.rim.length!==c.foot.length)throw Error('Missing map outline');
              for(const knot of [...c.foot,...c.rim]){
                let nearest=Infinity;
                for(let k=0;k<pos.count;k++)nearest=Math.min(nearest,
                  Math.hypot(pos.getX(k)-knot.x,pos.getZ(k)-knot.z));
                m.outline=Math.max(m.outline,nearest);
              }
            }
            if(i===0){
              const flat=make(),raw=flat.generated.hoodoo;
              const reshaped=make(),other=reshaped.generated.hoodoo;
              if(raw.snow){
                m.source=raw.banks.sectors[0].count+raw.banks.sectors[2].count;
                for(const side of [0,2]){
                  for(const q of raw.snow[side])q.levels.fill(null);
                  other.banks.sectors[side].strength=.5;
                }
                const invalid=structuredClone(src);invalid.winter.bank=[];
                const backup=extension({...base,info:{...info,landscape:invalid}},row,col).create();
                if(backup.info.landscape.generated.hoodoo.banks)throw Error('Unpaired bank retained');
              }else{
                for(const k of raw.stone.knots){if(k.colors)m.source++;delete k.colors;}
                other.stone.setback=other.stone.setback>.65?.2:1.25;
              }
              const plain=[],changed=[];
              hoodoos(flat,g.at,plain,[]);hoodoos(reshaped,g.at,changed,[]);
              for(const j of [0,1]){
                const attr=parts[j].attributes,b=plain[j].attributes,k=changed[j].attributes;
                for(let n=0;n<attr.position.array.length;n++){
                  if(attr.position.array[n]!==b.position.array[n])throw Error('Shading moved a collider');
                  if(Math.abs(attr.color.array[n]-b.color.array[n])>.002)m.colors++;
                  if(Math.abs(attr.position.array[n]-k.position.array[n])>.002)m.deformed++;
                }
                plain[j].dispose();changed[j].dispose();
              }
            }
            parts.forEach(v=>v.dispose());
          }finally{g.dispose();}
        }
      }finally{terrain.dispose();}
      out.push(m);
    }
    return out;
  });
  console.log('fit',JSON.stringify(all));
  assert.equal(all.length,2);
  for(const m of all){
    assert(m.sites===12 && m.source>=5 && m.colors>100 && m.deformed>100);
    assert(m.points>9000 && m.outline<1e-5);
    assert.equal(m.hits,0);
  }
  assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
