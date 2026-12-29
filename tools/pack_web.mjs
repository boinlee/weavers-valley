// Copies exports/ into web/assets/, quantised + meshopt-compressed (the originals stay plain GLB for Blender/Unreal).
// Each GLB is stored as {"glb": base64} in a .json file: some hosts refuse to serve .glb to a page.
//   cd tools && npm i && node pack_web.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, quantize, meshopt, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const out = path.join(root, 'web/assets');
fs.mkdirSync(path.join(out, 'actors'), { recursive: true });
const put = (n, bytes) => fs.writeFileSync(path.join(out, n + '.json'), JSON.stringify({ glb: Buffer.from(bytes).toString('base64') }));
for (const z of ['Village', 'Forest', 'Tower', 'Vista']) {
  const doc = await io.read(path.join(root, `exports/dressed/${z}.glb`));
  await doc.transform(dedup(), weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeColor: 8, quantizeNormal: 8, quantizeTexcoord: 12 }));
  put(z, await io.writeBinary(doc));
}
for (const z of ['Village', 'Forest', 'Tower']) put(z + '_COL', fs.readFileSync(path.join(root, `exports/${z}_COL.glb`)));
put('actors/sheep', fs.readFileSync(path.join(root, 'exports/actors/sheep.glb')));
let t = 0; for (const f of fs.readdirSync(out)) if (f.endsWith('.json')) { const s = fs.statSync(path.join(out, f)).size; t += s; console.log(f, (s / 1e3).toFixed(0) + ' KB'); }
console.log('total', (t / 1e6).toFixed(2), 'MB');
