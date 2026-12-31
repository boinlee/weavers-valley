const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,args:process.env.DISPLAY?
    ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    for(const [width,height] of [[390,844],[844,390],[320,540],[1180,740]]){
      const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:width<1000});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-350));});
      await p.goto((process.env.URL||'http://localhost:8097/')+'#local-ef6178930ef9');
      await p.waitForFunction(()=>window.valley?.S.photo?.trail?.slots?.size===3 && valley.S.photo.hero);
      const coverage=()=>p.evaluate(()=>valley.S.photo.trail.scene.children.filter(o=>o.name==='Ground sample coverage').length);
      await p.waitForTimeout(300);
      await p.locator('#where').tap();
      await p.locator('#bSurveyMap').tap();
      await p.waitForTimeout(260);
      assert.equal(await coverage(),3);
      const read=await p.evaluate(()=>{
        const panel=document.querySelector('#walkMap'),button=document.querySelector('#bGround');
        const rect=panel.getBoundingClientRect(),items=[...document.querySelectorAll('#groundKey i')];
        const over=items.filter(i=>i.scrollWidth>i.clientWidth+1||i.offsetHeight>20);
        const overlaps=items.filter((i,k)=>k&&i.getBoundingClientRect().left<items[k-1].getBoundingClientRect().right-1);
        return {bottom:rect.bottom,right:rect.right,over:over.length,overlaps:overlaps.length,
          size:button.getBoundingClientRect().height,center:document.elementFromPoint(innerWidth*.5,innerHeight*.5)?.id};
      });
      console.log(width,height,read);
      assert(read.bottom<height && read.right<width && read.size>=34 && !read.over && !read.overlaps);
      assert.equal(read.center,'view');
      if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'touch-'+width+'.jpg'),quality:91});
      await p.locator('#bGround').tap();
      assert.equal(await coverage(),0);
      await p.locator('#bGround').tap();
      await p.waitForTimeout(260);
      assert.equal(await coverage(),3);
      if(width===390){
        const c=await p.context().newCDPSession(p);
        const gesture=(type,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:69,y}]:[]});
        await gesture('touchStart',590);await gesture('touchMove',513);
        await p.waitForFunction(()=>valley.S.photo.trail.index===1);
        await gesture('touchEnd');await p.waitForTimeout(500);
        assert.equal(await coverage(),3);
        await gesture('touchStart',580);await gesture('touchMove',655);
        await p.waitForFunction(()=>valley.S.photo.trail.index===0);
        await gesture('touchEnd');await p.waitForTimeout(500);
        assert.equal(await coverage(),3);
      }
      await p.locator('#bMap').tap();
      assert.equal(await coverage(),0);assert.deepEqual(errors,[]);
      await p.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
