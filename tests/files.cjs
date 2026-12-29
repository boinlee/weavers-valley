// node tests/files.cjs outDir x,y,z,yaw file...   puts files in front of the player through the real file input
const { chromium } = require('playwright');
(async () => {
  const [out, name, pose, ...files] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 900, height: 507 } }), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/fonts|ERR_/.test(m.text())) errs.push(m.text().slice(0, 300)); });
  await p.goto('http://localhost:8080/'); await p.waitForFunction('window.valley', null, { timeout: 60000 });
  await p.evaluate(a => { const [x, y, z, yaw] = a.split(',').map(Number), V = valley; V.start(); V.S.manual = true; V.walker.place(V.b2t(x, y, z)); V.S.yaw = yaw * Math.PI / 180; V.S.pitch = -.12; V.S.quality = .7; dispatchEvent(new Event('resize')); const A = V.actors, w = f => { const o = A[f].bind(A); A[f] = async (...q) => { const r = await o(...q); window.placed = { ...r, holder: 0, y: r.holder.position.y, s: r.holder.scale.x }; return r; }; }; w('addAnimated'); w('addSplats'); }, pose);
  await p.waitForTimeout(800); await p.setInputFiles('#file', files);
  await p.waitForFunction('window.placed', null, { timeout: 45000 }).catch(() => { }); await p.waitForTimeout(5000); await p.screenshot({ path: `${out}/${name}.png` });
  console.log(name, JSON.stringify(await p.evaluate(() => ({ placed: window.placed, toast: document.getElementById('toast').textContent }))), errs); await b.close();
})();
