// Enter the newest world from the riverside and look at it at several moments: node tests/enter.cjs outDir
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2], b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 960, height: 600 } }), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/fonts|ERR_|404/.test(m.text())) errs.push(m.text().slice(0, 300)); });
  await p.goto('http://localhost:8080/'); await p.waitForFunction('window.valley', null, { timeout: 90000 }); await p.evaluate(() => { const V = valley, L = V.L; V.S.quality = .8; dispatchEvent(new Event('resize')); V.start(); V.S.manual = true; V.walker.place(V.b2t(-2.2, L.y_prom + 2.7, 0)); V.S.yaw = Math.PI - .42; V.S.pitch = .03; });
  await p.waitForTimeout(2500); await p.screenshot({ path: out + '/w0.png' }); console.log(await p.evaluate(() => valley.target()?.text));
  await p.evaluate(() => valley.interact()); await p.waitForFunction('valley.S.photo', null, { timeout: 60000 }); await p.waitForTimeout(3000);
  const shot = async (n, t, x, y, z, yaw, pit, follow) => { await p.evaluate(([t, x, y, z, yaw, pit, follow]) => { const V = valley, c = V.walker.free.center, h = V.S.photo.hero; V.walker.pos.set(c.x + x, c.y + y, c.z + z); V.S.yaw = yaw; V.S.pitch = pit; if (follow) { h.follow = true; for (let i = 0; i < 90; i++) h.update(1 / 30, V.walker.pos.clone().add(new V.THREE.Vector3(0, 1.6, 0)), yaw); } else { h.t = t; h.mixer.setTime(t); for (let i = 0; i < 20; i++) h.update(0.0001, c, 0); h.pos.copy(h.at(t / h.span)); h.turn = 0; } }, [t, x, y, z, yaw, pit, follow]); await p.waitForTimeout(2200); await p.screenshot({ path: out + '/' + n + '.png' }); };
  await shot('w1', 0, 0, 0, 0, 0, 0); await shot('w2', .8, 0, 0, 0, 0, 0); await shot('w3', 1.6, .6, 0, -.6, .35, -.05); await shot('w4', .4, -.5, .1, -.7, -.3, -.05); await shot('w5', 0, 0, 0, 0, 0, -.05, true);
  console.log(JSON.stringify(await p.evaluate(() => { const h = valley.S.photo.hero; return { size: h.size, len: h.len, r: valley.walker.free.r }; })), errs); await b.close();
})();
