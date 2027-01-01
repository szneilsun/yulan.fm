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

test('iOS and favicon share a single static PNG while the header retains a light variant', async () => {
  const html = await readFile(new URL('index.html', dist), 'utf8');
  assert.deepEqual(html.match(/<link rel="apple-touch-icon"[^>]*>/g), [
    '<link rel="apple-touch-icon" href="/yulan.png">',
  ]);
  assert.ok(html.includes('<link rel="icon" type="image/png" href="/yulan.png">'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-title" content="白玉兰FM">'));
  const icon = './yulan.png';
  assert.match(html, /rel="manifest" href="\.\/manifest\.json"/);
  const manifest = JSON.parse(await readFile(new URL('manifest.json', dist), 'utf8'));
  assert.ok(manifest.icons.some(entry => entry.src === icon && entry.sizes === '180x180'));
  for (const size of [192, 512]) {
    const entry = manifest.icons.find(item => item.sizes === `${size}x${size}`);
    const png = await readFile(new URL(entry.src, dist));
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  const lightIcon = html.match(/<source media="\(prefers-color-scheme: light\)" srcset="([^"]+)"/)?.[1];
  assert.ok(lightIcon);
  const images = await Promise.all([icon, lightIcon].map(src => readFile(new URL(src, dist))));
  assert.notDeepEqual(images[0], images[1]);
  for (const png of images) {
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 180);
    assert.equal(png.readUInt32BE(20), 180);
  }
});

test('about dialog displays the package version', async () => {
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const html = await readFile(new URL('index.html', dist), 'utf8');
  assert.ok(html.includes(`当前版本：v${version}`));
  assert.ok(!html.includes('{{APP_VERSION}}'));
});
