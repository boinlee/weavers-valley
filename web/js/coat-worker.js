import {graph} from './mesh-edges.js';
// Surface visibility across the recovered source poses, independent of
// the walking camera. Its only output is an optional copy of COLOR_0.
const {min,max,floor,ceil,abs}=Math;
function smooth(a,b,x){
  const t=max(0,min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
}

// Perspective depth of the visible triangles. Projecting to the bounds of
// the animal is enough here, since only self-occlusions are relevant.
export function visibility({position,indices,skinIndex,skinWeight,frames,matrices}){
  const n=position.length/3,step=matrices.length/frames,size=336;
  const seen=new Uint8Array(n),depth=new Float32Array(size*size),owner=new Int32Array(size*size);
  const p=new Float32Array(position.length);
  for(let f=0;f<frames;f++){
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(let i=0;i<n;i++){
      const j=3*i,x=position[j],y=position[j+1],z=position[j+2];
      let u=0,v=0,w=0;
      for(let k=4*i;k<4*i+4;k++){
        const a=skinWeight[k];if(!a)continue;
        const m=step*f+16*skinIndex[k],t=matrices;
        u+=a*(x*t[m]+y*t[m+4]+z*t[m+8]+t[m+12]);
        v+=a*(x*t[m+1]+y*t[m+5]+z*t[m+9]+t[m+13]);
        w+=a*(x*t[m+2]+y*t[m+6]+z*t[m+10]+t[m+14]);
      }
      if(!(w<-.01))return null;
      const d=-1/w;
      p[j]=u*=d;p[j+1]=v*=d;p[j+2]=d;
      x0=min(x0,u);x1=max(x1,u);y0=min(y0,v);y1=max(y1,v);
    }
    if(!(x1>x0 && y1>y0))return null;
    const scale=(size-4)/max(x1-x0,y1-y0);
    for(let i=0;i<p.length;i+=3){
      p[i]=(p[i]-x0)*scale+2;p[i+1]=(p[i+1]-y0)*scale+2;
    }
    depth.fill(0);owner.fill(-1);
    for(let k=0;k<indices.length;k+=3){
      const a=3*indices[k],b=3*indices[k+1],c=3*indices[k+2];
      const x=p[a],y=p[a+1],z=p[a+2];
      const bx=p[b]-x,by=p[b+1]-y,bz=p[b+2]-z,cx=p[c]-x,cy=p[c+1]-y,cz=p[c+2]-z;
      const det=bx*cy-by*cx;
      if(abs(det)<1e-7)continue;
      const left=ceil(min(x,p[b],p[c])),right=floor(max(x,p[b],p[c]));
      const bottom=ceil(min(y,p[b+1],p[c+1])),top=floor(max(y,p[b+1],p[c+1]));
      for(let v=bottom;v<=top;v++)for(let u=left;u<=right;u++){
        const s=((u-x)*cy-(v-y)*cx)/det;
        const t=((v-y)*bx-(u-x)*by)/det;
        if(s<0 || t<0 || s+t>1)continue;
        const d=z+s*bz+t*cz,i=v*size+u;
        if(d>depth[i]){depth[i]=d;owner[i]=k;}
      }
    }
    for(let i=0;i<owner.length;i++){
      const k=owner[i];
      if(k!==-1)seen[indices[k]]=seen[indices[k+1]]=seen[indices[k+2]]=1;
    }
    // Guard subpixel triangles along the outline as well.
    for(let i=0;i<n;i++)if(!seen[i]){
      const u=Math.round(p[i*3]),v=Math.round(p[i*3+1]),d=depth[u+size*v];
      if(d && p[3*i+2]>=d*.993)seen[i]=1;
    }
  }
  return seen;
}

const encoded=Float32Array.from({length:256},(_,v)=>{
  const a=v/255;
  return a<.0031308?12.92*a:1.055*a**(1/2.4)-.055;
});
const linear=x=>Math.round(255*(x<.04045?x/12.92:((x+.055)/1.055)**2.4));

// The converter keeps a pair of bit planes in the same order as the
// final skinned vertices. Missing provenance is normal on older saves.
export function filmEvidence(record,n){
  if(!record || record.v!==1 || record.count!==n)return null;
  function read(s){
    if(typeof s!=='string' || s.length!==4*ceil(n/24))return null;
    let data;
    try{data=atob(s);}catch{return null;}
    if(data.length!==ceil(n/8))return null;
    return Uint8Array.from({length:n},(_,i)=>(data.charCodeAt(i>>3)>>(i&7))&1);
  }
  const seen=read(record.seen),stable=read(record.repeated);
  if(!seen || !stable || stable.some((b,i)=>b>seen[i]))return null;
  return {seen,stable};
}

export function complete(input){
  const {color,position,normal,indices,frames}=input,n=position.length/3;
  const seen=visibility(input);
  if(!seen)return null;
  const film=filmEvidence(input.film,n);
  if(input.film && !film)return null;
  let measured=0,repeated=0,extra=0;
  if(film)for(let i=0;i<n;i++){
    if(film.seen[i]){
      measured++;
      if(!seen[i])extra++;
      seen[i]=1;
    }
    repeated+=film.stable[i];
  }
  const luma=new Float32Array(n);
  let observed=0,frontDark=0,backDark=0,frontLight=0,lo=Infinity,hi=-Infinity;
  for(let i=0;i<n;i++){
    const j=4*i,r=color[j],g=color[j+1],b=color[j+2];
    luma[i]=.213*encoded[r]+.715*encoded[g]+.072*encoded[b];
    const dark=max(r,g,b)<=1;
    if(seen[i]){
      observed++;frontDark+=+dark;
      if(min(r,g,b)>50 && max(r,g,b)-min(r,g,b)<62)frontLight++;
    }else if(dark)backDark++;
    lo=min(lo,position[3*i+1]);hi=max(hi,position[3*i+1]);
  }
  const report={frames,observed,measured,repeated,extra,frontDark,backDark,frontLight,count:n,changed:0};
  if(observed<.13*n || frontDark>.023*observed || frontLight<.24*observed ||
     backDark<.055*(n-observed) || backDark<.03*n || !(hi>lo))return {report};
  const {start,edges}=graph(n,indices);
  // Preserve a ring around projected edges. Sample the body palette in
  // horizontal bands so a shaded foot never borrows the eyes or a muzzle.
  const protectedSet=seen.slice(),bands=16,palette=new Float32Array(4*bands);
  for(let i=0;i<n;i++)if(seen[i]){
    for(let k=start[i];k<start[i+1];k++)protectedSet[edges[k]]=1;
    if(film && !film.stable[i])continue;
    const y=(position[3*i+1]-lo)/(hi-lo)*(bands-1);
    const r=encoded[color[i*4]],g=encoded[color[i*4+1]],b=encoded[color[i*4+2]];
    if(luma[i]<.24 || max(r,g,b)-min(r,g,b)>.23)continue;
    for(let j=0;j<bands;j++){
      const w=1/(1+((y-j)*.65)**4);
      palette[4*j]+=r*w;palette[4*j+1]+=g*w;palette[4*j+2]+=b*w;palette[4*j+3]+=w;
    }
  }
  // Infer the low frequency illumination on the back. Retain local
  // variations and continue the field along connected mesh edges only.
  const offset=new Float32Array(n),support=new Uint8Array(n),frontier=new Uint32Array(n);
  let end=0;
  for(let i=0;i<n;i++)if(!protectedSet[i] && luma[i]<.077){
    frontier[end++]=i;support[i]=1;
  }
  for(let h=0;h<end;h++){
    const i=frontier[h];
    for(let k=start[i];k<start[i+1];k++){
      const j=edges[k];
      if(!protectedSet[j] && !support[j] && luma[j]<.68){
        support[j]=1;frontier[end++]=j;
      }
    }
  }
  const chroma=new Float32Array(n*3);
  for(let k=0;k<end;k++){
    const i=frontier[k],y=(position[3*i+1]-lo)/(hi-lo)*(bands-1);
    const a=4*Math.round(y),weight=palette[a+3];
    if(weight<1)return {report};
    const mean=(palette[a]*.213+palette[a+1]*.715+palette[a+2]*.072)/weight;
    const target=mean*(.82+.075*normal[i*3+1]);
    offset[i]=max(0,target-.80*luma[i])*(1-smooth(.23,.68,luma[i]));
    for(let j=0;j<3;j++)chroma[3*i+j]=palette[a+j]/(weight*mean);
  }
  const base=offset.slice();
  for(let pass=0;pass<40;pass++){
    for(let k=0;k<end;k++){
      const i=frontier[pass%2?k:end-1-k];
      let sum=0;
      for(let j=start[i];j<start[i+1];j++)sum+=offset[edges[j]];
      offset[i]=.1*base[i]+.9*sum/max(1,start[i+1]-start[i]);
    }
  }
  const colors=color.slice();
  for(let k=0;k<end;k++){
    const i=frontier[k];
    let changed=false;
    for(let j=0;j<3;j++){
      const q=4*i+j;
      colors[q]=linear(min(1,encoded[color[q]]+offset[i]*chroma[3*i+j]));
      if(colors[q]!==color[q])changed=true;
    }
    if(changed)report.changed++;
  }
  return {colors,report};
}

if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope){
  self.onmessage=({data})=>{
    const result=complete(data);
    self.postMessage(result,result?.colors?[result.colors.buffer]:[]);
  };
}
