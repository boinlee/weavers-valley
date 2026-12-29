// node tests/shot.cjs outDir name:x,y,z(feet, Blender coords),yawDeg,pitchDeg[,evening] ...
const { chromium } = require('playwright');
(async () => {
  const [out, ...views] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 1100, height: 620 } });
  p.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|fonts/.test(m.text())) console.log(m.type(), m.text().slice(0, 400)); }); p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:8080/'); await p.waitForFunction('window.valley||!document.getElementById("fail").hidden', null, { timeout: 120000 });
  for (const v of views) {
    const [n, a] = v.split(':');
    if (n !== 'title') await p.evaluate(a => { const [x, y, z, yaw, pit, e] = a.split(',').map(Number), V = valley; V.start(); V.S.manual = true; V.walker.place(V.b2t(x, y, z)); V.S.yaw = yaw * Math.PI / 180; V.S.pitch = pit * Math.PI / 180; V.S.eve = V.S.eveTo = e || 0; }, a);
    await p.waitForTimeout(2600); await p.screenshot({ path: `${out}/${n}.png` });
  }
  await b.close();
})();
