// finished tapestry, phone layout, title: node tests/look.cjs outDir
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2], b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const run = async (name, opt, fn) => { const c = await b.newContext(opt), p = await c.newPage(); p.on('pageerror', e => console.log(name, 'ERR', e.message)); await p.goto('http://localhost:8080/'); await p.waitForFunction('window.valley', null, { timeout: 60000 }); await p.evaluate(() => { valley.S.quality = .6; dispatchEvent(new Event('resize')); }); await fn(p); await p.waitForTimeout(2500); await p.screenshot({ path: `${out}/${name}.png` }); await c.close(); };
  await Promise.all([
    run('tapestry', { viewport: { width: 900, height: 507 } }, p => p.evaluate(() => { const V = valley, L = V.L; V.start(); V.S.manual = true; for (let i = 0; i < 5; i++) V.story.collect(i, true); V.story.weave(); V.story.woven = .97; V.walker.place(V.b2t(L.cx - .3, L.loom[1] - 1.5, L.bal)); V.S.yaw = -.12; V.S.pitch = -.22; })),
    (async () => { const { deviceScaleFactor, ...d } = devices['iPhone 13']; await run('phone', { ...d, deviceScaleFactor: 1 }, async p => { await p.tap('#start'); await p.waitForTimeout(500);
      const y0 = await p.evaluate(() => -valley.walker.pos.z), cdp = await p.context().newCDPSession(p), t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
      await t('touchStart', 90, 500); await t('touchMove', 90, 440); await p.waitForTimeout(3000); const y1 = await p.evaluate(() => -valley.walker.pos.z); console.log('phone stick walked', (y1 - y0).toFixed(1), 'm'); await t('touchMove', 90, 455); }); })(),
    run('phonetitle', { viewport: { width: 390, height: 664 } }, async () => { }),
  ]);
  await b.close();
})();
