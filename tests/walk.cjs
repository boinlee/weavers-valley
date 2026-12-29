// Drives the real controller (same step() the game loop uses) through the whole story, then tries to escape the map.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 320, height: 200 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/fonts|ERR_CERT|ERR_TUNNEL/.test(m.text() + m.location().url)) errs.push(m.text()); });
  await p.goto(process.env.URL || 'http://localhost:8080/'); await p.waitForFunction('window.valley||!document.getElementById("fail").hidden', null, { timeout: 60000 });
  const r = await p.evaluate(mode => {
    const V = valley, { L, S, walker: w, story, app } = V, out = { fail: [] }; V.start(); S.manual = true; app.renderer.setAnimationLoop(null);
    const DT = 1 / 60, feet = () => [w.pos.x, -w.pos.z, w.pos.y];
    let t = 0; const tick = (vx, vz) => { V.step(DT, vx, vz); V.common(DT); t += DT; };
    const go = (x, y, tol = .25, speed = 3, limit = 60) => { // Blender x,y
      const t0 = t; while (Math.hypot(x - w.pos.x, -y - w.pos.z) > tol) { const dx = x - w.pos.x, dz = -y - w.pos.z, d = Math.hypot(dx, dz); tick(dx / d * speed, dz / d * speed); if (t - t0 > limit) { out.fail.push(`stuck going to ${x.toFixed(1)},${y.toFixed(1)} at ${feet().map(v => v.toFixed(2))}`); return false; } } return true; };
    if (mode === 'story') {
      localStorage.clear(); let maxDrop = 0;
      const pol = (r, a) => [L.cx + r * Math.cos(a), L.cy + r * Math.sin(a)];
      const spool = i => { const s = story.spools[i].position; return [s.x, -s.z]; };
      const seq = []; const via = (...a) => { for (const q of a) { if (!go(...q)) return false; } return true; };
      via([0, L.y_plaza0 + 3], spool(0), [0, L.y_plaza1 - .5], [0, -8], spool(1), [0, 7.5], [0, L.P[1][1]], spool(2), [L.P[2][0], L.P[2][1]], [L.P[3][0], L.P[3][1]], [L.sx_c, L.sy1 + 1]);
      out.atPlateau = feet()[2] - L.z_top; via(spool(3), [L.cx, L.y_d - 1.2]);
      // closed door must stop the player
      for (let i = 0; i < 180; i++) tick(0, -3); out.closedDoorGap = L.y_d - feet()[1]; if (feet()[1] > L.y_d) out.fail.push('walked through the closed door');
      go(L.cx, L.y_d - 1.2); S.yaw = 0; S.pitch = 0; app.camera.rotation.set(0, 0, 0, 'YXZ'); app.rig.position.copy(w.pos); app.camera.position.set(0, L.eye, 0); app.scene.updateMatrixWorld(true);
      out.prompt = V.target()?.text; V.interact(); for (let i = 0; i < 100; i++) tick(0, 0); out.doorDeg = S.door * 57.29578;
      V.door.pivot.updateWorldMatrix(true, true); const bb = new V.THREE.Box3().setFromObject(V.world.nodes.Tower_DoorLeaf, true); out.openLeaf = { x: [bb.min.x - L.cx, bb.max.x - L.cx], intoTower: [-bb.max.z - L.y_d, -bb.min.z - L.y_d] };
      const up = []; for (let k = 0; k <= 60; k++) up.push(pol(L.r_walk, L.th0 + (L.th1 - L.th0) * k / 60));
      via([L.cx, L.y_d + 1.4], pol(L.r_walk, L.th0 - .3), ...up); out.topOfStair = feet()[2] - L.bal;
      via(pol(L.r_walk, L.th1 + .3), pol(1.8, L.th1 + .45), [L.cx, L.cy - 2.2], [L.cx, L.y_d - .5], spool(4)); out.balcony = feet()[2] - L.bal; out.threads = story.got.size;
      for (const [vx, vz] of [[0, 4], [4, 0], [-4, 0]]) for (let i = 0; i < 90; i++) tick(vx, vz); if (Math.abs(feet()[2] - L.bal) > .05) out.fail.push('fell off the balcony');
      via([L.cx, L.y_d - .5], [L.cx, L.cy - 2.2], [L.cx, L.loom[1] - 1.2]);
      app.rig.position.copy(w.pos); app.camera.rotation.set(-.2, 0, 0, 'YXZ'); app.scene.updateMatrixWorld(true); out.loomPrompt = V.target()?.text; V.interact(); for (let i = 0; i < 60 * 10; i++) tick(0, 0); out.woven = story.done;
      // and all the way back to the village gate, down the stair
      via([L.cx, L.cy - 2.2], pol(1.8, L.th1 + .45), pol(L.r_walk, L.th1 + .3), ...up.reverse(), pol(L.r_walk, L.th0 - .3), [L.cx, L.y_d + 1.4], [L.cx, L.y_d - 1.2], [L.sx_c, L.sy1 + .5], [L.sx_c, L.sy0 - 1], [L.P[2][0], L.P[2][1]], [0, L.P[1][1]], [0, -8], [0, L.y_south + 1]);
      out.home = feet(); out.seconds = t;
    } else { // escape attempts: long random runs from many starts, always sprinting, sliding along whatever they hit
      let seed = +mode.slice(4) * 7919 + 13; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const starts = [[0, -50, 0], [-10, -20, 0], [10, -10, 0], [0, 0, 0], [-10, 9, 0], [10, 9, 0], [10, 40, 3], [16, 50, 4], [-3, 52, 4], [-4, 72, 5.2], [18, 73, 5.2], [L.cx, L.y_d + 2, L.z0], [L.cx, L.cy - 2, L.bal], [L.cx, L.y_d - .7, L.bal]];
      out.metres = 0; out.runs = 0; out.low = 1e9; S.door = S.doorTo = 0; V.door.pivot.rotation.y = 0;
      const t0 = performance.now(), bad = new Set();
      while (performance.now() - t0 < 38000) {
        const s = starts[out.runs % starts.length]; const f = V.col.floor(s[0], s[2] + 2.0, -s[1], 6); if (!f) { bad.add('no floor at start ' + s); out.runs++; continue; } w.place(new V.THREE.Vector3(s[0], f.y, -s[1])); S.v.set(0, 0, 0);
        let a = R() * 6.28; for (let i = 0; i < 1500; i++) { if (i % 45 === 0) a += (R() - .5) * 2.4; const x = w.pos.x, z = w.pos.z; V.step(DT, Math.cos(a) * 5.2, Math.sin(a) * 5.2); out.metres += Math.hypot(w.pos.x - x, w.pos.z - z); if (Math.hypot(w.pos.x - x, w.pos.z - z) < .01) a += 1 + R();
          const [X, Y, Z] = feet(), inV = Math.abs(X) < L.VW + .1 && Y > L.y_south - .1 && Y < L.S / 2 + 1.5, inB = Math.abs(X) < L.W / 2 && Math.abs(Y) < 9, inF = Y > 6.8 && Y < L.sy1 + L.pd + .1 && X > -13.5 && X < 20.5; out.low = Math.min(out.low, Z);
          if (!(inV && Y < -L.S / 2 + .1 || inB || inF) || Z < -.4) { bad.add(`escaped from ${s} to ${feet().map(v => v.toFixed(2))}`); break; }
          if (!w.grounded && i % 1 === 0) out.air = (out.air || 0) + 1; }
        out.runs++;
      }
      out.fail.push(...bad);
    }
    return out;
  }, process.argv[2] || 'story');
  r.errors = errs; console.log(process.argv[2] || 'story', JSON.stringify(r)); await b.close(); process.exit(r.fail.length || errs.length ? 1 : 0);
})();
