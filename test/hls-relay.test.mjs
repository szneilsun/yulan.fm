import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createHlsRelay } from '../scripts/hls-relay.mjs';

async function listen(relay) {
  const server = createServer(async (request, response) => {
    await relay(request, response, request.url);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    server,
    origin: `http://127.0.0.1:${server.address().port}`,
  };
}

test('relay rewrites an allowed HLS playlist and forwards signed media', async (context) => {
  const station = {
    id: 'test-cn',
    relay: true,
    url: 'https://ngcdn001.cnr.cn/live/test/index.m3u8',
  };
  const relay = createHlsRelay([station]);
  const { server, origin } = await listen(relay);
  context.after(() => server.close());

  const originalFetch = globalThis.fetch;
  const nativeFetch = originalFetch;
  const fetched = [];
  globalThis.fetch = async (url, options = {}) => {
    const href = typeof url === 'string' ? url : url.href;
    if (href.startsWith('http://127.0.0.1:')) {
      return nativeFetch(url, options);
    }
    fetched.push({ url: href, options });
    if (href === station.url) {
      const response = new Response(
        '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-MEDIA:TYPE=AUDIO,URI="audio/playlist.m3u8"\n#EXTINF:6,\nsegment.ts\n',
        { status: 200, headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } },
      );
      Object.defineProperty(response, 'url', { value: station.url });
      return response;
    }
    if (href === 'https://ngcdn001.cnr.cn/live/test/audio/playlist.m3u8') {
      const response = new Response('#EXTM3U\n#EXTINF:6,\naudio.ts\n', {
        status: 200,
        headers: { 'Content-Type': 'application/vnd.apple.mpegurl' },
      });
      Object.defineProperty(response, 'url', { value: href });
      return response;
    }
    if (href === 'https://ngcdn001.cnr.cn/live/test/segment.ts') {
      return new Response(Uint8Array.from([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'video/mp2t', 'Content-Range': 'bytes 0-2/3' },
      });
    }
    return new Response('not found', { status: 404 });
  };
  context.after(() => { globalThis.fetch = originalFetch; });

  const playlist = await nativeFetch(`${origin}/hls/test-cn/index.m3u8`);
  assert.equal(playlist.status, 200);
  assert.equal(playlist.headers.get('content-type'), 'application/vnd.apple.mpegurl');
  const manifest = await playlist.text();
  assert.match(manifest, /\/hls\/test-cn\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}\.\w{1,8}/);
  assert.match(manifest, /URI="\/hls\/test-cn\//);

  const mediaPath = manifest.match(/^(?!#)(\/hls\/[^\r\n]+)$/m)?.[1];
  assert.ok(mediaPath);
  const media = await nativeFetch(`${origin}${mediaPath}`, {
    headers: { Range: 'bytes=1-2' },
  });
  assert.equal(media.status, 200, `Manifest:\n${manifest}\nMedia path: ${mediaPath}`);
  assert.deepEqual([...new Uint8Array(await media.arrayBuffer())], [1, 2, 3]);
  assert.equal(fetched.at(-1).options.headers.Range, 'bytes=1-2');

  const unknown = await nativeFetch(`${origin}/hls/unknown/index.m3u8`);
  assert.equal(unknown.status, 404);
  const malformed = await nativeFetch(`${origin}/hls/test-cn/not-a-route`);
  assert.equal(malformed.status, 404);
});

test('relay rejects foreign playlist origins and tampered signed paths', async (context) => {
  const station = {
    id: 'test-secure',
    relay: true,
    url: 'https://ngcdn001.cnr.cn/live/secure/index.m3u8',
  };
  const relay = createHlsRelay([station]);
  const { server, origin } = await listen(relay);
  context.after(() => server.close());

  const originalFetch = globalThis.fetch;
  const nativeFetch = originalFetch;
  globalThis.fetch = async (url, options = {}) => {
    const href = typeof url === 'string' ? url : url.href;
    if (href.startsWith('http://127.0.0.1:')) {
      return nativeFetch(url, options);
    }
    if (href === station.url) {
      const response = new Response(
        '#EXTM3U\n#EXTINF:6,\nhttps://evil.example/segment.ts\n',
        { status: 200, headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } },
      );
      Object.defineProperty(response, 'url', { value: station.url });
      return response;
    }
    return new Response('not found', { status: 404 });
  };
  context.after(() => { globalThis.fetch = originalFetch; });

  const playlist = await nativeFetch(`${origin}/hls/test-secure/index.m3u8`);
  assert.equal(playlist.status, 502);

  const tampered = await nativeFetch(
    `${origin}/hls/test-secure/aW52YWxpZA.${'A'.repeat(43)}.ts`,
  );
  assert.equal(tampered.status, 404);
});
