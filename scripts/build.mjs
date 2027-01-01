import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const project = new URL('../', import.meta.url);
const dist = new URL('dist/', project);
await rm(dist, { recursive: true, force: true });
await cp(new URL('public/', project), dist, { recursive: true });
for (const name of ['yulan.png', 'apple-touch-icon-precomposed.png']) {
  await copyFile(new URL('apple-touch-icon.png', dist), new URL(name, dist));
}
const { version } = JSON.parse(await readFile(new URL('package.json', project), 'utf8'));
const index = new URL('index.html', dist);
const html = await readFile(index, 'utf8');
await writeFile(index, html.replace('{{APP_VERSION}}', version));
await mkdir(new URL('vendor/', dist));

for (const name of ['hls.min.js', 'hls.min.js.map']) {
  await copyFile(new URL(`node_modules/hls.js/dist/${name}`, project), new URL(`vendor/${name}`, dist));
}
await copyFile(new URL('node_modules/hls.js/LICENSE', project), new URL('vendor/hls-license.txt', dist));
