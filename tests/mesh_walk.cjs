// Run against Studio with the two converted sample clips. A different pair
// can be selected via JOURNEY. All movement is browser keyboard/touch input.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');

(async()=>{
  const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,
    args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  const url=(process.env.URL || 'http://localhost:8080/')+'#local-'+(process.env.JOURNEY || 'ef6178930ef9');
  const mobile=!!process.env.MOBILE, errors=[];
  const size=mobile?{width:390,height:844}:{width:1180,height:740};
  const context=await browser.newContext({viewport:size,hasTouch:true,isMobile:mobile,
    ...(process.env.RECORD?{recordVideo:{dir:process.env.RECORD,size}}:{})});
  try {
    const p=await context.newPage();
    p.on('pageerror',e=>{if(!errors.length)console.error(e.stack);errors.push(e.message);});
    p.on('console',m=>{if(m.type()==='error') errors.push(m.text().slice(0,250));});
    p.setDefaultTimeout(14000);
    const cdp=await context.newCDPSession(p);
    const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    const drag=async(x,y,u,v)=>{
      await touch('touchStart',[{x,y}]);
      await touch('touchMove',[{x:u,y:v}]);
    };
    const release=()=>touch('touchEnd',[]);
    const snap=async name=>{
      if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,name+'.jpg'),quality:91});
    };
    if(process.env.SURVEY){
      const info=JSON.parse(require('node:fs').readFileSync(process.env.SURVEY,'utf8'));
      await p.route('**/api/worlds/'+url.split('#local-')[1]+'/world.json*',r=>r.fulfill({json:info}));
    }
    if(process.env.HOME_ENTRY){
      await p.goto(url.split('#')[0]);
      await p.waitForSelector('#roam');
      await p.waitForTimeout(500);await snap(mobile?'mesh-mobile-home':'mesh-home');
      await p.click('#roam');
    }else await p.goto(url);
    await p.waitForFunction(()=>window.valley?.S.photo?.trail?.slots?.size===3 && valley.S.photo.hero);
    await p.waitForTimeout(600);
    const initial=await p.evaluate(()=>{
      const {S,walker,THREE}=valley,t=S.photo.trail;
      const {x,z}=t.active.terrain.landmarks.find(o=>o.kind==='rock');
      const m=window.survey={bootCount:0,bootMin:Infinity,bootMax:-Infinity,slide:0,frames:0,jump:0,err:0,high:-Infinity,low:Infinity,turn:0,miss:0,
        minBoom:1,avatar:S.photo.traveler,hidden:0,ids:[S.photo.id],waiting:0};
      let before=walker.pos.clone(), angle;
      const ray=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0);
      function sample(){
        if(S.photo?.trail!==t)return;
        const q=walker.pos.clone().sub(t.zero), a=Math.atan2(q.z-z,q.x-x);
        if(angle!==undefined)m.turn+=Math.atan2(Math.sin(a-angle),Math.cos(a-angle));
        angle=a;
        m.jump=Math.max(m.jump,before.distanceTo(walker.pos));before.copy(walker.pos);
        m.frames++;m.high=Math.max(m.high,q.y);m.low=Math.min(m.low,q.y);
        m.minBoom=Math.min(m.minBoom,t.cameraEase??1);
        if(S.photo.traveler!==m.avatar || document.querySelector('#wait').hidden===false)m.miss++;
        if(t.waiting)m.waiting++;
        if(S.third && !m.avatar.root.visible)m.hidden++;
        if(m.ids.at(-1)!==S.photo.id)m.ids.push(S.photo.id);
        if(m.frames%4===0 && S.third){
          for(const leg of m.avatar.legs){
            if(leg.lifting){leg.lastPlant=null;continue;}
            const {foot}=leg,vertices=foot.geometry.attributes.position;
            const v=new THREE.Vector3();
            let gap=Infinity;
            for(let j=0;j<vertices.count;j++){
              if(vertices.getY(j)>-.45)continue;
              v.fromBufferAttribute(vertices,j).applyMatrix4(foot.matrixWorld);
              gap=Math.min(gap,v.y-t.heightAt(v.x,v.z));
            }
            m.bootCount++;
            m.bootMin=Math.min(m.bootMin,gap);m.bootMax=Math.max(m.bootMax,gap);
            const plant=v.set(0,-1,0).applyMatrix4(foot.matrixWorld);
            if(leg.lastPlant && leg.planted.distanceTo(leg.lastPlant.pos)<.0001)
              m.slide=Math.max(m.slide,plant.distanceTo(leg.lastPlant.contact));
            leg.lastPlant={contact:plant,pos:leg.planted.clone()};
          }
        }
        if(m.frames%8===0){
          ray.set(walker.pos.clone().addScaledVector(down,-4),down);
          const hit=ray.intersectObject(t.slots.get(t.index).group.children[0],false)[0];
          if(hit)m.err=Math.max(m.err,Math.abs(hit.point.y-walker.pos.y));else m.miss++;
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
      const rail=t.active.info.landscape.rail;
      const landmarks=t.active.terrain.landmarks.filter(o=>o.kind==='fence');
      return {id:S.photo.id,x,z,landmarks,oblique:rail?.method==='oblique',anchors:rail?.anchors,spawn:walker.pos.x-t.zero.x};
    });
    console.log('start',initial);
    const state=()=>p.evaluate(()=>{
      const {walker,S}=valley,t=S.photo.trail;
      const {x,y,z}=walker.pos.clone().sub(t.zero);
      return {x,y,z,yaw:S.yaw,count:t.count,turn:window.survey.turn/(2*Math.PI),boom:t.cameraEase};
    });
    const move=async(key,axis,dest)=>{
      const direction=Math.sign(dest-(await state())[axis]);
      if(!direction)return;
      await p.keyboard.down(key);
      try {
        await p.waitForFunction(([axis,dest,dir])=>{
          const {walker,S}=valley;
          return (walker.pos[axis]-S.photo.trail.zero[axis]-dest)*dir>=0;
        },[axis,dest,direction],{timeout:8500});
      } catch(e) {console.log('stopped',key,dest,await state());throw e;}
      finally {await p.keyboard.up(key);}
      await p.waitForTimeout(245);
    };
    const view=async (sign,angle=Math.PI)=>{
      // A drag of pi/.0045 pixels, spread across the right side of the screen.
      for(let i=0;i<2;i++){
        const x=sign>0?1000:590;
        await drag(x,400,x-sign*angle/.009,400);await release();
        await p.waitForTimeout(125);
      }
      await p.waitForTimeout(400);
    };
    await snap(mobile?'mesh-touch':'mesh-start');
    if(mobile){
      await drag(65,600,65,529);
      await p.waitForFunction(()=>valley.S.photo.trail.count>=1);await release();
      await p.waitForTimeout(420);await snap('mesh-touch-yard');
      await drag(58,580,58,652);
      await p.waitForFunction(()=>valley.S.photo.trail.count>=2);await release();
      await p.waitForTimeout(350);assert.equal(await p.evaluate(()=>valley.S.stick),null);
    }else{
      await p.keyboard.down('Shift');
      await move('s','z',2.53);
      await move('d','x',7.16);
      console.log('slope',await state());await snap('mesh-slope');
      await move('w','z',-1.52);
      await move('a','x',1.66);
      await move('s','z',2.5);
      const lap=await state();
      console.log('lap',lap);
      // Walk across the original bearing to close the loop.
      await move('a','x',initial.spawn);await move('w','z',1.47);
      assert(Math.abs((await state()).turn)>.97);
      await move('w','z',initial.z+.01);await p.keyboard.down('d');
      await p.waitForFunction(()=>valley.walker.pos.x-valley.S.photo.trail.zero.x>2.12);
      await p.waitForTimeout(202);await p.keyboard.up('d');
      await p.waitForTimeout(200);
      const stone=await state();console.log('stone contact',stone);
      assert(stone.x<initial.x-.56 && stone.x>initial.x-1.65 && stone.boom>.31);
      await snap('mesh-rock');
      await move('a','x',1.42);
      if(initial.anchors){
        const posts=initial.landmarks.flatMap(l=>l.posts);
        const seen=initial.anchors.filter(p=>Math.abs(p.x)>1.75 && Math.abs(p.x)<=7.2);
        assert(seen.length>0 && seen.every(a=>posts.some(p=>p.x===a.x && p.z===a.z)));
        const row=initial.landmarks.find(f=>f.a.x>0).posts;
        const [a,b]=row.slice(-3,-1),z=(a.z+b.z)*.5,x=(a.x+b.x)*.5;
        // A slanted wire redirects a straight approach along its length.
        // Move perpendicular to this span, then go round its outer end.
        if(initial.oblique){
          const yaw=Math.atan2(a.z-b.z,b.x-a.x);
          const dx=Math.sin(yaw),dz=Math.cos(yaw);
          await move('w','z',-4.76);await move('d','x',5.06);
          await move('w','z',z+dz*1.14+.13);await move('a','x',x+dx*1.14+.13);
          await view(1,yaw);
          await p.keyboard.down('w');await p.waitForTimeout(640);await p.keyboard.up('w');
          await p.waitForTimeout(280);
          const hit=await state(),gap=(hit.x-x)*dx+(hit.z-z)*dz;
          console.log('oblique contact',hit,gap);assert(gap>.24 && gap<.45);
          await snap('mesh-rail');await view(-1,yaw);
          await move('d','x',5.11);await move('w','z',-11.33);await move('a','x',x);
        }else{
          // Stop against a span between uprights, then pass through the opening.
          await move('w','z',z+1.88);await move('d','x',x-.18);
          await p.keyboard.down('w');await p.waitForTimeout(880);await p.keyboard.up('w');
          await p.waitForTimeout(230);
          const fence=await state();console.log('rail contact',fence,'expected z',z);
          assert(fence.z>z+.04 && fence.z<z+.62);
          await snap('mesh-rail');
          await move('s','z',z+1.18);await move('a','x',1.18);
          await move('w','z',Math.min(...row.map(p=>p.z))-1.7);await move('d','x',x);
        }
      }else{
        await move('w','z',-1.42);await move('d','x',4.19);
        await p.keyboard.down('w');await p.waitForTimeout(600);await p.keyboard.up('w');await p.waitForTimeout(240);
        const fence=await state();console.log('fence contact',fence);
        assert(fence.z>-3.2 && fence.z<-1.8);
        await move('a','x',1.38);await move('w','z',-6.08);await move('d','x',4.06);
      }
      await view(1);const back=await state();console.log('behind',back);
      assert(Math.abs(back.yaw-Math.PI)<.025);await snap('mesh-behind');
      await p.keyboard.press('v');await p.waitForTimeout(300);await snap('mesh-first');
      const first=await state();assert(Math.hypot(first.x-back.x,first.z-back.z)<.01);
      await p.keyboard.press('v');await view(-1);
      await move('a','x',-.83);await move('w','z',-15.16);
      await snap('mesh-path');
      await move('w','z',-23.74);await snap('mesh-yard');
      await move('s','z',.1);await p.keyboard.up('Shift');await snap('mesh-return');
    }
    const results=await p.evaluate(()=>{const {avatar,...report}=window.survey;return report;});
    console.log(JSON.stringify(results));
    assert.equal(results.ids.length,3);assert.equal(results.ids[2],initial.id);
    assert.equal(results.miss,0);assert(results.err<.002);assert(results.jump<.48);
    assert(results.bootCount>10 && results.bootMin>-.009 && results.bootMax<.004);
    assert(results.slide<.001 && !results.hidden && !results.waiting);
    if(!mobile)assert(results.high-results.low>1);
    await p.click('#bBack');await p.waitForSelector('#title');
    assert.deepEqual(errors,[]);console.log('Mesh walk passed');
  }finally{await context.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
