// Infer a row's relative spacing from independent correspondences.
// Keep only gaps that preserve their order in all three frames. Absolute
// heights, the widened opening and the new hillside belong to the game.
import {MathUtils} from 'three';
const {lerp,clamp,smoothstep}=MathUtils;

export function treeLine(h){
  if(h.style!=='grove' || h.trees.length!==h.count || h.trees.length<4 || h.trees.length>8)return;
  const trees=h.trees.slice().sort((a,b)=>a.u-b.u);
  const n=trees.length;
  const views=[trees.map(t=>t.u)];
  for(const frame of h.frames.slice(1)){
    const row=[];
    for(const tree of trees){
      const p=tree.checks.find(c=>c.index===frame);
      if(!p || !Array.isArray(p.foot) || p.foot.length!==2 || !p.foot.every(Number.isFinite) ||
        !(p.points>=8) || !(p.errorPx>=0 && p.errorPx<3.5))return;
      row.push(p.foot[0]);
    }
    if(row.at(-1)<=row[0])return;
    views.push(row);
  }
  if(trees.some(t=>![t.x,t.z,t.radius,t.height].every(Number.isFinite) || t.radius<=0 || t.height<=0))return;
  const width=trees.at(-1).x-trees[0].x;
  if(width<1.5 || width>14)return;
  let opening,score=0;
  const gaps=[];
  for(let i=1;i<n;i++){
    const a=trees[i-1],b=trees[i],span=b.x-a.x;
    const separations=views.map(row=>(row[i]-row[i-1])/(row[n-1]-row[0]));
    const low=Math.min(...separations),high=Math.max(...separations);
    if(!Number.isFinite(high) || !(low>.04) || high>1.38*low || span<.23)return;
    const portion=.5*(span/width+(separations[0]+separations[1]+separations[2])/3);
    const gap=portion-(a.radius+b.radius)/width;
    // Trees on both sides of the opening keep the path in the grove.
    if(i>1 && i<n-1 && gap>score){score=gap;opening=i;}
    gaps.push(portion);
  }
  if(!opening)return;
  // Remove the row's overall angle before transferring local recesses.
  const bends=trees.map(t=>(t.z-lerp(trees[0].z,trees[n-1].z,(t.x-trees[0].x)/width))/width);
  const bow=Math.max(...bends)-Math.min(...bends);
  if(!Number.isFinite(bow) || bow>.7)return;
  return {trees,gaps,opening,bends,bow};
}

export function woodBank(profile,side,phase){
  if(!profile)return;
  const {trees,opening,gaps,bends,bow}=profile;
  const space=gaps.map((g,i)=>i===opening-1?2.33:clamp(3.65*g,.68,1.19));
  const width=space.reduce((s,v)=>s+v,0);
  if(width>5.38)return;
  const flip=Math.cos(phase)<0?-1:1;
  let u=-width*.5;
  const row=trees.map((t,i)=>{
    if(i)u+=space[i-1];
    return {sample:i,x:side*(4.43+flip*u),z:-9.21+clamp(1.46*bends[i],-.31,.31)};
  });
  const a=row[opening-1],b=row[opening];
  const crest={x:(a.x+b.x)*.5,z:(a.z+b.z)*.5};
  return {row,crest,high:1.65+.88*Math.min(bow,.29),turn:flip};
}

// Descend behind the row rather than doubling back along the approach.
// The trail rejoins a real fitted lane before reaching the next patch.
export function bankTrail(bank,entry,paths,side){
  const {crest}=bank,from=entry.at(-1),back=-10.9;
  const exit=bank.turn<0 ? paths.trunk(back) : paths.side(side,back);
  const line=[from];
  for(let i=1;i<12;i++){
    const u=i/12;
    line.push({x:lerp(from.x,crest.x,smoothstep(u,0,.74)),z:lerp(from.z,crest.z,u)});
  }
  line.push(crest,{x:crest.x,z:back+.23},{x:lerp(crest.x,exit,.12),z:back},{x:exit,z:back});
  return line;
}
export function bankHeight(bank,u,z,y){
  if(z<=-11.66 || z>=-5.23 || u<.4 || u>8.4)return y;
  const across=smoothstep(u,.4,3.67)*(1-smoothstep(u,5.04,8.4));
  const slope=smoothstep(z,-11.66,-9.24)*(1-smoothstep(z,-9.1,-5.23));
  return lerp(y,bank.high,across*slope);
}
