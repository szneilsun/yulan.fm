import { copyFile, cp, mkdir, rm } from 'node:fs/promises';

const project = new URL('../', import.meta.url);
const dist = new URL('dist/', project);
await rm(dist, { recursive: true, force: true });
await cp(new URL('public/', project), dist, { recursive: true });
await mkdir(new URL('vendor/', dist));

for (const name of ['hls.min.js', 'hls.min.js.map']) {
  await copyFile(new URL(`node_modules/hls.js/dist/${name}`, project), new URL(`vendor/${name}`, dist));
}
await copyFile(new URL('node_modules/hls.js/LICENSE', project), new URL('vendor/hls-license.txt', dist));
