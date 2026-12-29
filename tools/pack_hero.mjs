// Shrinks an ActionMeshV2 animated.glb (meshopt, quantised) and stores it as {"glb": base64}, like the rest of web/assets.
//   node tools/pack_hero.mjs in.glb out.json        (needs the packages of pack_web.mjs)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, resample, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'node:fs';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder }), doc = await io.read(src);
await doc.transform(dedup(), resample({ tolerance: 2e-4 }), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 8, quantizeTexcoord: 14, quantizeWeight: 8 }));
const b = await io.writeBinary(doc); fs.writeFileSync(out, JSON.stringify({ glb: Buffer.from(b).toString('base64') })); console.log(src.split('/').at(-1), (fs.statSync(src).size / 1e6).toFixed(1), '->', (b.length / 1e6).toFixed(2), 'MB');
