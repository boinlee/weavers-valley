// Run against each version's static server. The initial JS app is ready
// before timing starts. Each scene entry uses an empty browser cache.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function measure(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1040, height: 640 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.valley, null, { timeout: 90000 });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 40, downloadThroughput: 4000000, uploadThroughput: 2000000
    });
    const sample = await page.evaluate(() => new Promise((resolve, reject) => {
      let walk = 0, full = 0, frames = 0, wall = false;
      const start = performance.now(), v = window.valley;
      v.examples.enter(v.examples.list.find(x => x.id === 'llama'));
      function check(time) {
        if (v.S.photo && !walk) {
          walk = performance.now() - start;
          wall = !!v.walker.free.wall;
        }
        if (v.S.photo?.hero && !v.examples.busy && !full) full = performance.now() - start;
        if (full) {
          frames++;
          const elapsed = time - start - full;
          if (elapsed > 3000) return resolve({ walk, full, wall, fps: 1000 * (frames - 1) / elapsed });
        }
        if (time - start > 60000) return reject(new Error('Scene entry timed out'));
        requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    }));
    assert(sample.wall, 'Missing collision boundary on entry');
    return sample;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: process.env.DISPLAY
    ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=gl', '--ozone-platform=x11']
    : ['--enable-unsafe-swiftshader'] });
  try {
    const runs = [];
    for (let i = 0; i < 5; i++) {
      const run = await measure(browser, process.env.URL || 'http://localhost:8080/');
      console.log(i + 1, run);
      runs.push(run);
    }
    const median = key => runs.map(r => r[key]).sort((a, b) => a - b)[2];
    console.log({ walkMs: median('walk'), fullMs: median('full'), fps: median('fps') });
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
