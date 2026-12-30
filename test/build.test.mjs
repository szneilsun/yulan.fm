import assert from 'node:assert/strict';
import { access, readFile, stat } from 'node:fs/promises';
import test from 'node:test';

const dist = new URL('../dist/', import.meta.url);

test('build produces the static site and vendor assets', async () => {
  await Promise.all([
    access(new URL('index.html', dist)),
    access(new URL('app.js', dist)),
    access(new URL('stations.js', dist)),
    access(new URL('vendor/hls.min.js', dist)),
    access(new URL('vendor/hls.min.js.map', dist)),
    access(new URL('vendor/hls-license.txt', dist)),
  ]);

  const html = await readFile(new URL('index.html', dist), 'utf8');
  assert.ok(html.includes('src="./app.js"'));
  assert.ok(html.includes('src="./vendor/hls.min.js"'));
  assert.ok((await stat(new URL('vendor/hls.min.js', dist))).size > 100_000);
});
