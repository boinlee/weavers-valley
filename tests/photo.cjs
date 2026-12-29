// node tests/photo.cjs outDir scene.ply : photo space hides the village, limits walking, and the way back restores everything
const { chromium } = require('playwright');
(async () => {
  const [out, f] = process.argv.slice(2), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 900, height: 507 } }), errs = []; p.setDefaultTimeout(240000);
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/fonts|ERR_/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.goto('http://localhost:8080/'); await p.waitForFunction('window.valley', null, { timeout: 60000 });
  await p.evaluate(() => { const V = valley; V.start(); V.S.manual = true; V.S.quality = .4; dispatchEvent(new Event('resize')); V.walker.place(V.b2t(0, -34, 0)); });
  const st = () => p.evaluate(() => { const V = valley; return { photo: !!V.S.photo, fov: V.app.camera.fov, vis: V.app.scene.children.filter(o => o.visible).length, pos: V.walker.pos.toArray().map(v => +v.toFixed(2)), splats: V.actors.splats.length, back: !document.getElementById('bBack').hidden, goal: !document.getElementById('quest').hidden, got: V.story.got.size }; });
  const a = await st(); await p.setInputFiles('#file', f); await p.waitForFunction('valley.S.photo', null, { timeout: 60000 }); await p.waitForTimeout(3500); await p.screenshot({ path: out + '/p1.png', timeout: 240000 }); const c = await st();
  await p.evaluate(() => { for (let i = 0; i < 600; i++) valley.step(1 / 60, 3, -1); }); await p.waitForTimeout(2500); await p.screenshot({ path: out + '/p2.png', timeout: 240000 }); const d = await st();
  await p.evaluate(() => document.getElementById('bBack').click()); await p.waitForTimeout(1500); await p.screenshot({ path: out + '/p3.png', timeout: 240000 }); const e = await st();
  await p.setInputFiles('#file', []); await p.setInputFiles('#file', f); await p.waitForFunction('valley.S.photo', null, { timeout: 60000 }); const g = await st(); await p.evaluate(() => document.getElementById('bBack').click()); const h = await st();
  const ok = c.photo && c.fov < a.fov && e.fov === a.fov && c.vis < a.vis && c.back && Math.hypot(d.pos[0] - a.pos[0], d.pos[2] - a.pos[2]) < 6.01 && !e.photo && e.vis === a.vis + 1 /* splat renderer stays */ && e.pos.join() === a.pos.join() && e.splats === 0 && e.goal && g.photo && h.vis === e.vis && e.got === a.got && !errs.length;
  console.log(ok ? 'PASS' : 'FAIL', JSON.stringify({ a, c, d, e, g, h, errs })); await b.close(); process.exit(ok ? 0 : 1);
})();
