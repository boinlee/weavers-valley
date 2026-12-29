// 언덕이나 벽을 뚫고 지나가지 않는지: 예시 세계에 들어가 12방향으로 끝까지 걸어 보고, 멈춘 자리가 언제나 그쪽 껍질보다 앞인지 광선을 쏘아 잰다
// node tests/walls.cjs <주소, 예: http://localhost:8080/> [세계 id...]
const { chromium } = require('playwright');
(async () => {
  const [url, ...ids] = process.argv.slice(2), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-certificate-errors'] }), p = await b.newPage({ viewport: { width: 320, height: 200 } }), errs = []; let bad = 0;
  p.on('pageerror', e => errs.push(e.message)); await p.goto(url); await p.waitForFunction('window.valley?.examples?.list?.length', null, { timeout: 90000 });
  for (const id of ids.length ? ids : await p.evaluate(() => valley.examples.list.map(x => x.id))) {
    await p.evaluate(id => { valley.examples.enter(valley.examples.list.find(x => x.id === id)); }, id); await p.waitForFunction(id => valley.S.photo?.hero && valley.S.photo.id === 'ex-' + id, id, { timeout: 150000 });
    const r = await p.evaluate(() => {
      const V = valley, T = V.THREE, W = V.walker, f = W.free, m = V.S.manual, eye = V.S.photo.r.holder.position.clone(); let shell = null; V.S.photo.r.holder.traverse(o => { if (o.isMesh && o.userData.room) shell = o; }); if (!shell) return { none: true }; V.S.manual = true; const out = [], ray = new T.Raycaster();
      for (let a = 0; a < 360; a += 30) { const d = new T.Vector3(-Math.sin(a * Math.PI / 180), 0, -Math.cos(a * Math.PI / 180)); W.pos.copy(f.center); f.lift = 0; for (let i = 0; i < 160; i++) W.step(.05, d.x * 3, d.z * 3); const at = W.pos.clone().sub(f.center), far = at.length(); ray.set(eye, at.normalize()); const hit = ray.intersectObject(shell)[0]; out.push([a, +far.toFixed(2), hit ? +hit.distance.toFixed(2) : null]); }
      W.pos.copy(f.center); f.lift = -1; for (let i = 0; i < 200; i++) W.step(.05, 0, 0); const low = f.center.y - W.pos.y; ray.set(eye, new T.Vector3(0, -1, 0)); const deep = ray.intersectObject(shell)[0].distance; W.pos.copy(f.center); f.lift = 0; V.S.manual = m; return { out, r: f.r, low, deep };
    });
    if (r.none) { console.log(id, '둘레가 없는 세계 (건너뜀)'); continue; }
    const over = r.out.filter(([, far, wall]) => wall !== null && far > wall * .86), short = r.out.filter(([, far]) => far < r.r - .02).length; bad += over.length + (r.low > r.deep * .86); console.log(id, `한계 ${r.r.toFixed(2)}`, r.out.map(([a, far, wall]) => `${a}도 ${far}/${wall ?? '-'}`).join('  '), `땅까지 ${r.deep.toFixed(2)} 중 ${r.low.toFixed(2)} 내려감`, over.length ? '뚫고 지나감!' : `(막힌 방향 ${short})`);
  }
  console.log(errs.length ? '오류: ' + errs.join(' | ') : '화면 오류 없음'); await b.close(); if (bad || errs.length) process.exit(1); console.log('walls: all checks passed');
})().catch(e => { console.error('실패', e.message.slice(0, 400)); process.exit(1); });
