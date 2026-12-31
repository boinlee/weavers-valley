// Borrow colours only where the other two views support the same ledge.
// Do not propagate camera rays, contacts or measured geometry to new tiles.
import * as THREE from 'three';

const valid=c=>Array.isArray(c) && c.length===3 && c.every(n=>Number.isFinite(n)&&n>=0&&n<=255);
const median=values=>values.slice().sort((a,b)=>a-b)[values.length>>1];
const tint=rows=>[0,1,2].map(j=>median(rows.map(p=>p[j])));
const rgb=c=>new THREE.Color().setRGB(...c.map(n=>n/255),THREE.SRGBColorSpace);
export function sandstone(data){
  if(data.biome!=='dune')return;
  const saved=data.generated?.sandstone;
  if(saved && valid(saved.face) && valid(saved.foot) && valid(saved.cap))return saved;
  if(data.frames?.length!==3 || new Set(data.frames).size!==3)return;
  for(const {profile,relief} of data.outcrops??[]){
    if(!Array.isArray(profile) || !Array.isArray(relief?.hits) || !Array.isArray(relief.cap) ||
       relief.hits.length!==profile.length || relief.cap.length!==profile.length)continue;
    const foot=[],face=[],cap=[];
    for(const [i,row] of profile.entries()){
      const lip=relief.cap[i];
      if(relief.hits[i]>0 && Array.isArray(row) && row.length===9){
        if(valid(row.slice(6)))face.push(row.slice(6));
        if(relief.feet?.[i] && valid(row.slice(3,6)))foot.push(row.slice(3,6));
      }
      if(Array.isArray(lip) && lip[6]>0 && valid(lip.slice(3,6)))cap.push(lip.slice(3,6));
    }
    if(face.length>=5 && foot.length>=3 && cap.length>=3)
      return {face:tint(face),foot:tint(foot),cap:tint(cap)};
  }
}

// One extra byte for each solid vertex. Keep the surveyed front, top
// and every unrelated material unchanged in the shared mesh.
export function finishStone(walls,parts,tones){
  if(!tones)return;
  const weights=new Uint8Array(walls.geometry.attributes.position.count);
  let offset=0;
  for(const g of parts){
    const count=g.attributes.position.count,tag=g.userData.sandstone;
    if(tag===true)weights.fill(255,offset,offset+count);
    else if(tag)weights.set(tag,offset);
    offset+=count;
  }
  if(!weights.some(Boolean))return;
  walls.geometry.setAttribute('sandstone',new THREE.BufferAttribute(weights,1,true));
  applyStone(walls.material,tones);
}

export function applyStone(mat,tones){
  const previous=mat.onBeforeCompile,key=mat.customProgramCacheKey();
  const amount={value:1};
  mat.userData.sandstone={amount,tones};
  mat.customProgramCacheKey=()=>key+'|sandstone';
  mat.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.uniforms.stoneBase={value:rgb(tones.foot)};
    shader.uniforms.stoneFace={value:rgb(tones.face)};
    shader.uniforms.stoneCap={value:rgb(tones.cap)};
    shader.uniforms.stoneAmount=amount;
    shader.vertexShader='attribute float sandstone; varying vec4 rockSite; varying float shelf;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        rockSite=vec4(position,sandstone);
        shelf=smoothstep(.26,.94,normal.y);
      `);
    shader.fragmentShader='varying vec4 rockSite; varying float shelf; uniform vec3 stoneBase,stoneFace,stoneCap; uniform float stoneAmount;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        {
          // All sides use the same material coordinates. A bedding line
          // follows the corner and filters away at grazing angles.
          vec3 p=rockSite.xyz;
          float h=p.y+.062*p.x+.035*p.z+.029*sin(2.4*p.z+1.38*p.x)+.012*sin(6.1*p.x-3.6*p.z);
          float fine=1.-smoothstep(.004,.031,fwidth(h));
          float bands=.5+.5*sin(h*23.+.64*sin(14.*h));
          float dust=sin(h*93.+2.5*bands)*.068+sin(h*172.+p.x*.9)*.042;
          vec3 layer=mix(stoneBase,stoneFace,bands);
          layer=mix(layer,stoneCap,.48*shelf+.19*bands*bands);
          layer*=.96+.23*bands+dust*fine;
          diffuseColor.rgb=mix(diffuseColor.rgb,layer,.55*rockSite.w*stoneAmount);
        }
      `);
  };
}
