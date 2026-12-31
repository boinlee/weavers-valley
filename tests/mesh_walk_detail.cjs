// Run against a read-only fixture of an older saved world, never a new job.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch({headless:!process.env.HEADED,channel:'chromium',args:process.env.DISPLAY?
    ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=x11']:['--enable-unsafe-swiftshader']});
  try{
    const url=process.env.URL||'http://localhost:8122/';
    const world=process.env.WORLD||'e0124fb3fdbd';
    const ends=process.env.ROCK_ENDS==='1';
    const frost=process.env.FROST==='1';
    const posts=process.env.POSTS==='1'; // An oblique fence with a cropped near post
    const crowns=process.env.CROWNS==='1'; // A surfaceVersion 1 save with existing bark textures
    const fixed=process.env.FIXED==='1'; // Original fixed-camera save, without a clock or board plane
    const panes=process.env.PANES_ONLY==='1'; // A moving yard with existing board grain
    const p=await browser.newPage({viewport:{width:412,height:840},hasTouch:true});
    const errors=[],status=new Map(),keys=[],sizes=new Map();
    p.on('pageerror',e=>errors.push(e.message));
    const cdp=await p.context().newCDPSession(p);
    await cdp.send('Network.enable');
    cdp.on('Network.responseReceivedExtraInfo',e=>status.set(e.requestId,e.statusCode));
    cdp.on('Network.responseReceived',e=>{
      if(e.response.url.endsWith('/'+world+'/walk-detail.json'))keys.push(e.requestId);
    });
    cdp.on('Network.loadingFinished',e=>sizes.set(e.requestId,e.encodedDataLength));
    const route='**/'+world+'/walk-detail.json';
    const extra=ends?['moved','duplicate','malformed','angle','support','mixed']:
      posts || frost?['moved','duplicate','malformed']:[];
    for(const mode of ['initial','return','stale',...extra,'unavailable']){
      await p.goto('about:blank');
      if(mode==='stale' || extra.includes(mode)){
        await p.unroute(route);
        await p.route(route,async request=>{
          const json=await (await request.fetch()).json();
          if(mode==='stale')json.seed+=1;
          if(ends){
            const side=json.rockEnds[0].sides[0];
            if(mode==='moved')side.anchor[0]+=.05;
            if(mode==='duplicate')json.rockEnds.push(json.rockEnds[0]);
            if(mode==='malformed')side.views[1]=null;
            if(mode==='angle')side.offsets[0]+=.01;
            if(mode==='support')side.trace[0][0]+=5;
            if(mode==='mixed')side.views[1][0]=side.views[0][0];
          }else if(frost){
            if(mode==='moved')json.frostStones[0].depth+=.2;
            if(mode==='duplicate')json.frostStones.push(json.frostStones[0]);
            if(mode==='malformed')json.frostStones[0].profile[2]=null;
          }else if(mode==='moved')json.postViews.posts[0].prior[0]+=.1;
          else if(mode==='duplicate')json.postViews.frames[0]=json.frames[0];
          else if(mode==='malformed')json.postViews.posts[0].fields.contact.shape[1]=null;
          await request.fulfill({json});
        });
      }
      if(mode==='unavailable'){
        await p.unroute(route);
        await p.route(route,r=>r.fulfill({status:503,body:'unavailable'}));
      }
      await p.goto(url+'?explore=1#local-'+world);
      await p.waitForFunction(()=>window.valley?.S.photo?.trail?.slots?.size===3 && valley.S.photo.hero);
      await p.keyboard.press('i');
      const label=p.locator('#surveyFrames');
      await label.waitFor({state:'visible',timeout:4000});
      const text=await label.innerText();
      const result=await p.evaluate(()=>{
        const info=valley.S.photo.info;
        const g=valley.S.photo.trail.active.terrain;
        const ledge=g.landmarks.find(o=>o.kind==='outcrop');
        return {ends:ledge?.rim.filter(p=>p.flank).length??0,stones:g.landmarks.filter(o=>o.kind==='frostStone').length,plane:!!g.board,site:!!g.landmarks.find(o=>o.kind==='swing')?.registered,
          profile:info.landscape.objects?.[0]?.tracking?.profile?.poses.length??0,
          inferred:g.gates?.[0]?.inferredSide??0,timed:!!info.filmTimed,secs:info.film?.[1],
          bases:info.landscape.rail?.anchors.filter(p=>p.contact).length,
          recovered:!!info.recoveredWalk,patches:info.landscape.grain?.patches?.length||0,
          crowns:info.landscape.grove?.filter(t=>t.envelope).length||0,
          panes:!!valley.S.photo.trail.active.terrain.building?.mark.panes,
          gates:valley.S.photo.trail.active.terrain.gates?.length||0,
          overflow:document.documentElement.scrollWidth-innerWidth};
      });
      console.log(mode,result,status.get(keys.at(-1)),sizes.get(keys.at(-1)),text);
      const accepted=['initial','return'].includes(mode);
      // A corrupt optional fit cannot invalidate an independent one.
      const validSeed=!['stale','unavailable'].includes(mode);
      const recovered=accepted || (validSeed && (ends || posts) && (result.ends===2 || result.bases===8));
      assert.equal(result.recovered,recovered);
      assert.equal(text.includes('이 산책에서만'),recovered);
      if(ends){
        assert.equal(result.ends,accepted?2:0);
        assert.equal(result.bases,validSeed?8:7);
      }else if(frost){
        assert.equal(result.stones,accepted?3:0);
        assert.equal((await p.locator('#surveyFit').innerText()).includes('눈밭 돌'),accepted);
      }else if(posts){
        assert.equal(result.bases,accepted?8:7);
        assert.equal((await p.locator('#surveyFit').innerText()).includes('중간 프레임'),accepted);
      }else assert.equal(result.patches>0,crowns || panes || fixed || accepted);
      if(fixed){
        assert.equal(result.plane,accepted);
        assert.equal(result.site,accepted);
        assert.equal(result.profile,accepted?15:0);
        assert.equal(result.timed,accepted);
        assert.equal(result.secs,accepted?1.291667:1.33);
        assert.equal(result.gates,accepted?1:0);
        assert.equal(result.inferred,accepted?1:0);
        const made=await p.locator('#surveyMade').innerText();
        assert.equal(made.includes('미닫이문'),accepted);
        assert.equal(made.includes('가려진 오른쪽 담장'),accepted);
      }
      if(panes){
        assert.equal(result.panes,accepted);
        assert.equal(result.gates,accepted?2:0);
        assert.equal((await p.locator('#surveyMade').innerText()).includes('미닫이문'),accepted);
        assert.equal((await p.locator('#surveyFit').innerText()).includes('두 창의 안쪽 경계'),accepted);
      }
      if(crowns){
        assert.equal(result.crowns,accepted ? 5 : 0);
        assert.equal((await p.locator('#surveyFit').innerText()).includes('잎 윗선'),accepted);
      }
      assert(result.overflow<=0);
      if(mode==='return'){
        assert.equal(status.get(keys.at(-1)),304);
        assert(sizes.get(keys.at(-1)) < sizes.get(keys[0]));
      }
      if(process.env.SHOTS && mode==='initial')
        await p.screenshot({path:path.join(process.env.SHOTS,world+'.jpg'),quality:91});
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
