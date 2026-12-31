// Walk between the ice and the yard with the evidence panel open.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch({channel:'chromium',headless:!process.env.HEADED,
    args:process.env.DISPLAY?['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    for(const mobile of [false,true]){
      const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1180,height:740},hasTouch:mobile,isMobile:mobile});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      const snap=async name=>{if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,(mobile?'phone-':'wide-')+name+'.jpg'),quality:92});};
      await p.goto((process.env.URL||'http://localhost:8093/')+'#local-'+(process.env.WORLD||'db4d96dfd79d'));
      await p.waitForFunction(()=>window.valley?.S.photo?.trail?.mesh && valley.S.photo.hero);
      const button=p.locator('#where'), panel=p.locator('#surveyNote');
      await p.waitForTimeout(400);await snap('base');
      if(mobile)await button.tap();else await button.click();
      await panel.waitFor({timeout:3500});await snap('lake');
      assert((await panel.innerText()).includes('울타리 기둥'));
      const box=await panel.boundingBox();
      assert(box.x>0 && box.x+box.width<p.viewportSize().width && box.y+box.height<p.viewportSize().height);
      await p.keyboard.down('Shift');await p.keyboard.down('w');
      await p.waitForFunction(()=>valley.S.photo.trail.index===1);
      await p.keyboard.up('w');await p.keyboard.up('Shift');await p.waitForTimeout(300);
      assert((await panel.innerText()).includes('그네 지지대'));
      assert.equal(await p.locator('#surveyTitle').textContent(),await p.locator('#wName').textContent());
      await snap('yard');
      if(mobile)await button.tap();else await p.keyboard.press('Escape');
      assert(await panel.isHidden());
      await p.keyboard.press('i');assert(await panel.isVisible());
      await p.keyboard.press('h');await p.waitForSelector('#title');
      assert(await panel.isHidden());assert.deepEqual(errors,[]);
      await p.close();console.log(mobile?'touch':'desktop','notes and crossing passed');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
