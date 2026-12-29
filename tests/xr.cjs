// Emulated Quest 3 (iwer): enter VR, walk with the stick, snap turn, teleport, open the tower door with the trigger.
const { chromium } = require('playwright'); const path = process.env.IWER;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 480, height: 300 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); 
  await p.addInitScript(() => { delete Navigator.prototype.xr; }); await p.addInitScript({ path }); await p.addInitScript(() => { const m = window.IWER; window.dev = new m.XRDevice(m.metaQuest3); dev.installRuntime(); dev.position.set(0, 1.6, 0); });
  await p.goto('http://localhost:8080/'); await p.waitForFunction('window.valley', null, { timeout: 60000 });
  const out = { button: await p.isVisible('#bVR') || await p.evaluate('!document.getElementById("bVR").hidden') };
  await p.evaluate(() => valley.S.quality = .5); await p.evaluate(() => valley.xr.enter()); await p.waitForTimeout(2500);
  const st = () => p.evaluate(() => { const V = valley, h = V.app.camera.getWorldPosition(new V.THREE.Vector3()); return { on: V.app.renderer.xr.isPresenting, feet: [V.walker.pos.x, -V.walker.pos.z, V.walker.pos.y].map(v => +v.toFixed(2)), head: +(h.y - V.walker.pos.y).toFixed(2), yaw: +(V.app.rig.rotation.y * 57.3).toFixed(0), door: +(V.S.door * 57.3).toFixed(0) }; });
  const stick = (h, x, y) => p.evaluate(([h, x, y]) => dev.controllers[h].updateAxes('thumbstick', x, y), [h, x, y]);
  out.start = await st(); await stick('left', 0, -1); await p.waitForTimeout(4000); await stick('left', 0, 0); await p.waitForTimeout(600); out.walked = await st();
  await stick('right', 1, 0); await p.waitForTimeout(900); await stick('right', 0, 0); await p.waitForTimeout(700); out.turned = await st();
  await stick('right', -1, 0); await p.waitForTimeout(900); await stick('right', 0, 0); await p.waitForTimeout(700);
  await p.evaluate(() => { const c = dev.controllers.right; c.position.set(.2, 1.3, -.3); }); await stick('right', 0, -1); await p.waitForTimeout(1800); out.aim = await p.evaluate(() => valley.xr.ring.visible); await p.screenshot({ path: process.argv[2] + '/vr.png' }).catch(() => { }); await stick('right', 0, 0); await p.waitForTimeout(900); out.teleported = await st();
  await p.evaluate(() => { const V = valley; V.xr.teleport(V.b2t(V.L.cx, V.L.y_d - 1.3, V.L.z0)); }); await p.waitForTimeout(700); out.doorPrompt = await p.evaluate(() => valley.target()?.text);
  await p.evaluate(() => dev.controllers.right.updateButtonValue('trigger', 1)); await p.waitForTimeout(500); await p.evaluate(() => dev.controllers.right.updateButtonValue('trigger', 0)); await p.waitForTimeout(9000); out.atDoor = await st();
  out.errs = errs; console.log(JSON.stringify(out, null, 1)); await b.close();
})();
