// Adjacency with one contribution per face and direction. Shared by
// skin detail fitting and the off-thread colour completion pass.
export function graph(n,faces){
  const start=new Uint32Array(n+1);
  for(let i=0;i<faces.length;i++)start[1+faces[i]]+=2;
  for(let i=1;i<=n;i++)start[i]+=start[i-1];
  const next=start.slice(),edges=new Uint32Array(start[n]);
  for(let k=0;k<faces.length;k+=3)for(let j=0;j<3;j++){
    const a=faces[k+j],b=faces[k+(j+1)%3];
    edges[next[a]++]=b;edges[next[b]++]=a;
  }
  return {start,edges};
}
