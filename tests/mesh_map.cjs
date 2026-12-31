// Real keyboard and touch navigation with the local relief map kept open.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,
    args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    for(const mobile of [false,true]){
      const viewport=mobile?{width:390,height:844}:{width:1180,height:740};
      const p=await browser.newPage({viewport,isMobile:mobile,hasTouch:true});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,170));});
      const snap=async name=>{if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,(mobile?'mobile':'desktop')+'-'+name+'.jpg'),quality:92});};
      await p.goto((process.env.URL||'http://localhost:8093/')+'#local-c7b5a7ea79df');
      await p.waitForFunction(()=>window.valley?.S.photo?.trail?.slots?.size===3 && valley.S.photo.hero);
      const panel=p.locator('#walkMap'),button=p.locator('#bMap');
      assert(await panel.isHidden());assert(await button.isVisible());
      const show=()=>mobile?button.tap():p.keyboard.press('m');
      await show();await panel.waitFor();await p.waitForTimeout(400);await snap('yard');
      const sample=()=>p.evaluate(()=>{
        const {S,walker}=valley,t=S.photo.trail,map=document.querySelector('#walkMap canvas');
        const a=map.getContext('2d').getImageData(0,0,map.width,map.height).data;
        let x=0,n=0;
        for(let i=0;i<a.length;i+=4)if(a[i]===255&&a[i+1]===183&&a[i+2]===43){x+=(i/4)%map.width;n++;}
        const here=document.querySelector('#where').getBoundingClientRect(),tools=document.querySelector('#tools').getBoundingClientRect();
        return {error:Math.abs(x/n-map.width/2-(walker.pos.x-t.zero.x)*20),overlap:here.right>tools.left,
          name:document.querySelector('#wName').textContent,next:document.querySelector('#rName').textContent,
          label:document.querySelector('#walkMap strong').textContent,index:t.index,n};
      });
      const a=await sample();console.log('yard',a);assert(a.label.includes('마당')&&a.error<2&&a.n>25&&!a.overlap);
      assert.equal(a.name,'그네 마당');assert.equal(a.next,'숲 옆 들판');
      const rect=await panel.boundingBox();
      assert(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=viewport.width&&rect.y+rect.height<=viewport.height);
      const cdp=await p.context().newCDPSession(p);
      const event=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
      const heading=async (dx)=>{
        const x=viewport.width*.76;
        await event('touchStart',x,423);
        for(let i=1;i<=6;i++)await event('touchMove',x+dx*i/6,423);
        await event('touchEnd');await p.waitForTimeout(160);
      };
      const mapPixels=()=>p.locator('#walkMap canvas').evaluate(c=>c.toDataURL());
      const initial=await mapPixels();await heading(-76);
      assert(Math.abs(await p.evaluate(()=>valley.S.yaw))>.3);assert(initial!==await mapPixels());
      await heading(76);assert(Math.abs(await p.evaluate(()=>valley.S.yaw))<.01);
      if(mobile){
        await event('touchStart',68,580);await event('touchMove',68,505);
      }else{
        await p.keyboard.down('Shift');await p.keyboard.down('w');
      }
      await p.waitForFunction(()=>valley.S.photo.trail.index===1,null,{timeout:18000});
      if(mobile)await event('touchEnd');else{await p.keyboard.up('w');await p.keyboard.up('Shift');}
      await p.waitForTimeout(500);await snap('crossed');
      const b=await sample();console.log('crossed',b);assert.equal(b.index,1);assert(b.error<2&&b.label.includes('들판')&&!b.overlap);
      assert.equal(b.name,'숲 옆 들판');assert.equal(b.next,'얼음 호수');
      await p.keyboard.press('i');assert(await panel.isHidden());assert(await p.locator('#surveyNote').isVisible());
      await show();assert(await panel.isVisible());assert(await p.locator('#surveyNote').isHidden());
      if(mobile)await button.tap();else await p.keyboard.press('Escape');
      assert(await panel.isHidden());await show();await p.keyboard.press('h');await p.waitForSelector('#title');
      assert(await panel.isHidden()&&await button.isHidden());assert.deepEqual(errors,[]);
      console.log(mobile?'mobile':'desktop','map passed');await p.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
