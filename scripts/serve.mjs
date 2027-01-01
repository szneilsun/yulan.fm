import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createHlsRelay } from './hls-relay.mjs';

const paths = new Map([
  ['/', ['index.html', 'text/html']],
  ['/manifest.json', ['manifest.json', 'application/manifest+json']],
  ['/favicon.ico', ['favicon.ico', 'image/x-icon']],
  ['/apple-touch-icon-precomposed.png', ['apple-touch-icon-precomposed.png', 'image/png']],
  ['/yulan.png', ['yulan.png', 'image/png']],
  ['/icon-192.png', ['icon-192.png', 'image/png']],
  ['/icon-512.png', ['icon-512.png', 'image/png']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/wordmark.png', ['wordmark.png', 'image/png']],
  ['/brand-mark.png', ['brand-mark.png', 'image/png']],
  ['/apple-touch-icon-light.png', ['apple-touch-icon-light.png', 'image/png']],
  ['/apple-touch-icon.png', ['apple-touch-icon.png', 'image/png']],
  ['/receiver.webp', ['receiver.webp', 'image/webp']],
  ['/receiver-knob.webp', ['receiver-knob.webp', 'image/webp']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/stations.js', ['stations.js', 'text/javascript']],
  ['/vendor/hls.min.js', ['vendor/hls.min.js', 'text/javascript']],
  ['/vendor/hls.min.js.map', ['vendor/hls.min.js.map', 'application/json']],
  ['/vendor/hls-license.txt', ['vendor/hls-license.txt', 'text/plain']],
]);
export async function createAppServer(dist = new URL('../dist/', import.meta.url)) {
  await stat(new URL('index.html', dist)).catch(() => {
    throw new Error('请先运行 npm run build');
  });
  const { stations } = await import(new URL('stations.js', dist));
  const relayHls = createHlsRelay(stations);

  return createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const pathname = request.url.split('?', 1)[0];
  if (pathname.startsWith('/hls/')) {
    await relayHls(request, response, pathname);
    return;
  }
  if (pathname === '/runtime.js') {
    response.writeHead(200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    }).end(request.method === 'HEAD' ? undefined : 'export const hlsRelay = true;\n');
    return;
  }
  const logo = pathname.match(/^\/logos\/[\w-]+\.(jpe?g|png)$/);
  const entry = logo
    ? [pathname.slice(1), logo[1] === 'png' ? 'image/png' : 'image/jpeg']
    : paths.get(pathname);
  if (!entry) {
    response.writeHead(404).end();
    return;
  }

  const [name, type] = entry;
  const file = new URL(name, dist);
  try {
    const { size } = await stat(file);
    response.writeHead(200, {
      'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`,
      'Content-Length': size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).on('error', () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const server = await createAppServer();
    const port = Number(process.env.PORT ?? 8080);
    const host = process.env.HOST ?? '127.0.0.1';
    server.listen(port, host, () => console.log(`Web Radio · http://${host}:${server.address().port}`));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
