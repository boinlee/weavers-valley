// Run with a local viewer or Studio. URL=http://localhost:8080 node tests/frame_walk.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel:'chromium', args:process.env.DISPLAY
    ? ['--enable-gpu','--use-angle=gl','--ozone-platform=x11'] : ['--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({viewport:{width:1060, height:660}});
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    let release, unblock = new Promise(r => release = r);
    await p.route('**/llama/hero.json', async r => { await unblock; await r.continue().catch(() => {}); });
    await p.goto(process.env.URL || 'http://localhost:8080/');
    await p.waitForFunction(() => window.valley);
    await p.click('#help');
    await p.keyboard.press('Escape');
    await p.click('#walk');
    await p.waitForFunction(() => window.valley.S.photo?.id === 'ex-llama');
    const position = () => p.evaluate(() => valley.walker.pos.x);
    const x = await position();
    assert(await p.evaluate(() => !valley.S.photo.hero && !!valley.walker.free.wall));
    await p.keyboard.down('d');
    await p.waitForFunction(x => valley.walker.pos.x > x + .08, x);
    await p.keyboard.up('d');
    await p.keyboard.press('r');
    await p.waitForFunction(() => valley.S.photo?.id === 'ex-penguin');
    release();
    await p.waitForFunction(() => !valley.examples.busy);
    assert(await p.evaluate(() => valley.S.photo.hero?.path.length === 1));
    await p.click('#bView');
    assert(await p.evaluate(() => !valley.S.third));
    await p.keyboard.press('v');
    await p.keyboard.press('e');
    assert(await p.evaluate(() => valley.S.photo.hero.follow));
    const worlds = await p.evaluate(() => valley.examples.list);
    const seen = new Set();
    for (let i=0;i<worlds.length;i++) {
      const id = worlds[(i+1)%worlds.length].id;
      await p.waitForFunction(id => valley.S.photo?.id === 'ex-' + id && !valley.examples.busy, id);
      const summary = await p.evaluate(() => {
        const { S, walker, actors } = valley;
        const wall = walker.free.wall;
        return { scene:S.photo.id, hero:!!S.photo.hero, count:actors.splats.length,
          bounded:!!wall && wall(900,0,0) < 1, avatar:S.photo.traveler.root.visible };
      });
      console.log(summary);
      assert.equal(summary.count, 1);
      assert(summary.hero && summary.bounded);
      seen.add(summary.scene);
      if (i < worlds.length-1) await p.click('#rNext');
    }
    assert.equal(seen.size, worlds.length);
    await p.click('#bBack');
    await p.waitForSelector('#title');
    assert.equal(await p.evaluate(() => valley.actors.splats.length), 0);
    assert.deepEqual(errors, []);
    console.log('All scene, movement, and cancellation checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
