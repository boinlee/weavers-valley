// The same four faces on a pair of real timber posts use one local atlas.
// Text follows the route order, including the walk back from another tile.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export function placeName(info) {
  const d=info.landscape;
  if(!d)return info.title;
  if(!/^video\s*·\s*\d+$/i.test(info.title))return info.title.replace(/^산책길 \d+ · /,'');
  if(d.swing)return '그네 마당';
  if(d.grove?.length)return '숲 옆 들판';
  if(/frozen lake/i.test(d.place))return '얼음 호수';
  return ({garden:'정원',snow:'눈 덮인 언덕',dune:'모래 언덕',meadow:'풀밭'})[d.biome]||info.title;
}

export function wayposts(terrain,{part,plank,stone}){
  const plates=[],marks=[];
  terrain.wayposts=marks;
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=640;
  const ctx=canvas.getContext('2d');
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  for(const sign of [-1,1]){
    const x=sign*23.52,z=.24,y=terrain.at(x,z);
    const mark={kind:'waypost',x,y,z,sign,observed:false};
    terrain.landmarks.push(mark);marks.push(mark);
    // The visible board and the buried stake are part of the walls BVH.
    part(plank,0x784229,x,y+.76,z,.18,1.96,.19,0,true);
    part(stone,0x796d57,x,y+.03,z,.3,.26,.31,.42,true);
    part(plank,0x693e28,x,y+1.48,z,.22,.53,1.61,0,true);
    part(plank,0xc89557,x,y+1.77,z,.28,.082,1.68,0,true);
    // Continue the lower rail down to shoulder height. Otherwise a
    // short walker can slip under the board and pin the camera inside it.
    part(plank,0x885333,x,y+1.07,z,.278,.32,1.68,0,true);
    part(plank,0xc88438,x,y+.87,z,.195,.12,.199,0,true);
    for(const u of [-1,1]){
      const plate=new THREE.PlaneGeometry(1.52,.462);
      plate.rotateY(-Math.PI/2*u*sign);
      plate.translate(x-u*sign*.113,y+1.48,z);
      const uv=plate.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setY(i,(3-plates.length+.03+.94*uv.getY(i))*.25);
      plates.push(plate);
    }
  }
  const mesh=new THREE.Mesh(mergeGeometries(plates),new THREE.MeshBasicMaterial({map:texture}));
  mesh.name='Pass destinations';
  mesh.material.addEventListener('dispose',()=>texture.dispose());
  plates.forEach(g=>g.dispose());terrain.group.add(mesh);
  function paint(index,title,heading){
    const y=index*160;
    ctx.save();ctx.translate(0,y);
    ctx.fillStyle='#173f3c';ctx.fillRect(0,0,512,160);
    ctx.strokeStyle='#d7ba79';ctx.lineWidth=2;
    ctx.strokeRect(9,11,494,138);
    ctx.fillStyle='#f9d283';ctx.textBaseline='middle';ctx.textAlign='center';
    ctx.font='600 27px system-ui,sans-serif';
    ctx.fillText(heading,256,41);
    ctx.font='bold 57px system-ui,sans-serif';ctx.fillStyle='#fff6de';
    ctx.fillText(title,256,99,421);
    for(const x of [29,483]){
      ctx.beginPath();ctx.arc(x,81,5,0,Math.PI*2);ctx.fillStyle='#d7ba79';ctx.fill();
    }
    ctx.restore();
  }
  let previous;
  return function label(home,west,east){
    const key=JSON.stringify([home,west,east]);
    if(key===previous)return;
    previous=key;
    for(const [i,mark] of marks.entries()){
      const txt=i?east:west;
      mark.away=txt||'돌탑 전망대';mark.home=home;
      paint(i*2,home,'이곳은');
      paint(i*2+1,mark.away,txt?(i?'동쪽  ↑':'서쪽  ↑'):'능선길');
    }
    texture.needsUpdate=true;
  };
}
