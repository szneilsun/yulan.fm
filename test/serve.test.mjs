import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createAppServer } from '../scripts/serve.mjs';

test('preview server serves static assets and rejects unsupported methods', async (context) => {
  const server = await createAppServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;

  const index = await fetch(`${origin}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type'), /^text\/html/);
  assert.match(await index.text(), /<title>白玉兰FM<\/title>/);

  const icon = await fetch(`${origin}/yulan.png`);
  const fallback = await fetch(`${origin}/apple-touch-icon-precomposed.png`);
  assert.equal(fallback.status, 200);
  assert.equal(fallback.headers.get('content-type'), 'image/png');
  assert.deepEqual(await fallback.arrayBuffer(), await icon.arrayBuffer());
  const favicon = await fetch(`${origin}/favicon.ico`);
  assert.equal(favicon.status, 200);
  assert.equal(favicon.headers.get('content-type'), 'image/x-icon');
  assert.deepEqual([...new Uint8Array(await favicon.arrayBuffer(), 0, 4)], [0, 0, 1, 0]);

  const runtime = await fetch(`${origin}/runtime.js`);
  assert.equal(runtime.status, 200);
  assert.equal(await runtime.text(), 'export const hlsRelay = true;\n');

  const missing = await fetch(`${origin}/does-not-exist`);
  assert.equal(missing.status, 404);

  const post = await fetch(`${origin}/`, { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});
