// The detected wheel is one end of the rear axle. Fit the other two to
// the same local ground patch. The handlebar and spokes leave real gaps.
import * as THREE from 'three';

const {clamp}=THREE.MathUtils;
const V=THREE.Vector3;
const swatch=a=>new THREE.Color().setRGB(...a.map(v=>v/255),THREE.SRGBColorSpace);

export function cycleLayout(data,deck,swing,court){
  if(!data || !deck)return null;
  const fit=court?.cycle;
  if(fit){
    // Keep the grounded rim fixed. Never move just one wheel or trim
    // the measured wheelbase to make an otherwise impossible fit.
    const k=court.unit;
    const measured={...data,x:fit.x*k,z:court.originZ-fit.depth*k,
      length:fit.length*k,axle:fit.axle*k,radius:fit.radius*k,
      yaw:fit.yaw,height:fit.height*k};
    const level=.028+fit.rise*k;
    if(measured.radius>=.085 && measured.radius<=.46 && Math.abs(level)<.38){
      const pose=layout(measured,deck,swing,fit);
      if(pose)return {...pose,level};
    }
  }
  return layout(data,deck,swing);
}

function layout(data,deck,swing,fit){
  const {yaw,axle,length,radius:r}=data,sign=Math.sign(yaw);
  const s=Math.sin(yaw),c=Math.cos(yaw),h=clamp(data.height,r*3.8,r*5.16);
  const x=data.x+sign*c*axle*.5+s*length*.5;
  let z=data.z-sign*s*axle*.5+c*length*.5;
  const point=(a,b,y=0)=>new V(x+c*a+s*b,y,z-s*a+c*b);
  const wheels=[[-axle*.5,-length*.5,r],[axle*.5,-length*.5,r],[0,length*.5,r*1.24]];
  const distance=(u,v)=>Math.max(Math.abs((u-x)*c-(v-z)*s)-.5*axle-.11,
    Math.abs((u-x)*s+(v-z)*c)-.5*length-1.1*r);
  // Reserve a footpath between the far wheel and the completed fence.
  // Only permit a small displacement relative to the observed wheel.
  const shift=fit ? 0 : Math.max(0,...wheels.map(([a,b,t])=>-8.45+t-point(a,b).z));
  if(shift>.72)return null;
  z+=shift;
  for(const [a,b,t] of wheels){
    const p=point(a,b);
    if(Math.abs(p.x)<(fit ? .59 : 1.27)+t || Math.abs(p.x)>7.9 || p.z< -8.64+t ||
       deck.distance(p.x,p.z)<t+.23 || (swing && swing.distance(p.x,p.z)<t+.6))return null;
  }
  return {data,x,z,point,wheels,distance,h,shift,fit};
}

export function buildCycle(layout,at,{part,rod,pole,plank}){
  const {data,point,wheels,x,z,h,fit}=layout;
  const {yaw,radius:r,length:L,axle:A}=data;
  const y=at(x,z),u=r/.29;
  const P=(a,b,t)=>point(a*A,b*L,y+t*h);
  const tire=swatch(data.rim).multiplyScalar(.45);
  const red=swatch(data.paint).lerp(new THREE.Color(0xe13924),.57);
  const wine=red.clone().multiplyScalar(.55);
  const cushion=swatch(data.saddle).lerp(new THREE.Color(0xc74962),.38);
  const metal=0xb2c9ce,white=0xffeac6,gold=0xf3ad4f,ink=0x282d38;
  const ball=new THREE.SphereGeometry(1,14,9);
  const rubber=new THREE.TorusGeometry(.83,.17,10,36).rotateY(Math.PI/2);
  const rim=new THREE.TorusGeometry(.664,.058,7,32).rotateY(Math.PI/2);
  const stripe=new THREE.TorusGeometry(.789,.038,6,36).rotateY(Math.PI/2);
  function shape(geo,color,p,w,d,b,solid=true){
    part(geo,color,p.x,p.y,p.z,w,d,b,yaw,solid);
  }
  const link=(p,q,t,color,solid=true)=>rod(p,q,u*t,color,solid,pole);
  const cap=(p,t,color,solid=true)=>shape(ball,color,p,t*u,t*u,t*u,solid);
  const pipe=(points,t,col)=>{
    const curve=new THREE.CatmullRomCurve3(points);
    const tube=new THREE.TubeGeometry(curve,Math.max(12,points.length*5),u*t,10,false);
    part(tube,col,0,0,0,1,1,1,0,true);
    tube.dispose();
    cap(points[0],t,col);cap(points.at(-1),t,col);
  };
  const hubs=[];
  for(const [a,b,radius] of wheels){
    const hub=point(a,b,y+radius);
    hubs.push({x:hub.x,y:hub.y,z:hub.z,r:radius});
    shape(rubber,tire,hub,radius,radius,radius);
    shape(rim,metal,hub,radius,radius,radius);
    for(const side of [-1,1]){
      const edge=point(a+side*.16*radius,b,hub.y);
      shape(stripe,white,edge,radius,radius,radius,false);
      cap(point(a+side*.22*radius,b,hub.y),.048,red);
    }
    link(point(a-.25*radius,b,hub.y),point(a+.25*radius,b,hub.y),.057,metal);
    for(let i=0;i<10;i++){
      const t=i*Math.PI/5;
      const end=point(a,b+.664*radius*Math.cos(t),hub.y+.664*radius*Math.sin(t));
      link(hub,end,.009,i%2===0?white:metal);
    }
  }
  // Rear axle and step, twin open stays and a curved, lowered frame.
  const rear=r/h,front=1.24*r/h;
  link(P(-.5,-.5,rear),P(.5,-.5,rear),.04,metal);
  shape(plank,red,P(0,-.5,rear+.046),.78*A,.078*u,.176*L);
  shape(plank,white,P(0,-.51,rear+.082),.7*A,.021*u,.12*L,false);
  for(const sign of [-1,1]){
    link(P(sign*.36,-.5,rear+.04),P(0,-.1,.35),.036,red);
    cap(P(sign*.36,-.5,rear+.04),.047,gold,false);
  }
  pipe([P(0,-.5,rear+.07),P(0,-.12,.35),P(0,.15,.36),P(0,.4,.59)],.052,red);
  const saddle=fit?.saddle??-.044,level=fit?.level??.649;
  const leather=P(0,saddle,level),stem=P(0,.48,.938);
  link(P(0,-.1,.35),P(0,saddle+.026,level-.009),.032,metal);
  link(P(0,-.1,.35),P(0,-.1+(saddle+.126)*.48,.35+(level-.35)*.48),.049,wine);
  shape(ball,wine,P(0,saddle+.009,level-.04),.116*A,.053*u,.168*L);
  shape(ball,cushion,leather,.126*A,.064*u,.175*L);
  // The two fork blades straddle the front wheel. A short bent bar
  // carries a bell and separate rubber grips, with no invisible wall.
  for(const sign of [-1,1]){
    pipe([P(sign*.064,.5,front),P(sign*.068,.46,.54),P(sign*.046,.427,.65),P(0,.42,.69)],.028,red);
    const pedal=P(sign*.123,.5+.088*sign,front+.052*sign);
    link(P(0,.5,front),P(sign*.092,.5,front),.021,metal);
    link(P(sign*.092,.5,front),pedal,.021,metal);
    shape(plank,ink,pedal,.131*u,.045*u,.096*u);
    shape(plank,gold,pedal.clone().add(new V(0,.025*u,0)),.116*u,.012*u,.083*u,false);
  }
  link(P(0,.39,.56),P(0,.43,.757),.06,red);
  link(P(0,.43,.757),stem,.029,metal);
  cap(P(0,.43,.757),.069,metal);
  const grips=[];
  for(const sign of [-1,1]){
    pipe([P(0,.48,.938),P(sign*.14,.47,.94),P(sign*.247,.44,.99),P(sign*.31,.4,1)],.023,metal);
    const grip=P(sign*.39,.335,1);
    link(P(sign*.30,.407,1),grip,.041,red);
    cap(grip,.043,wine);
    grips.push(grip.toArray());
    for(let k=0;k<3;k++){
      link(grip,P(sign*(.391+.012*k),.315-.016*k,.83-.024*k),.006,[gold,cushion,red][k],false);
    }
  }
  const bell=P(-.215,.454,1.016);
  shape(ball,gold,bell,.053*u,.045*u,.053*u,false);
  cap(P(-.215,.454,1.049),.013,ink,false);
  rubber.dispose();rim.dispose();stripe.dispose();ball.dispose();
  return {kind:'tricycle',x,y,z,yaw,wheels:hubs,grips,height:h,observed:true,tracks:data.tracks,
    shift:layout.shift,registered:!!fit,hub:Math.sign(yaw)>0?0:1,saddle:leather,stem};
}
