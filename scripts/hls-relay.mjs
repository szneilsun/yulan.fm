import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const upstreams = new Map([
  ['ngcdn001.cnr.cn', []],
  ['ngcdn002.cnr.cn', []],
  ['ls.qingting.fm', ['ls-hw-ot.qtfm.cn']],
  ['radio.0472.org', ['ytcast.radio.cn', 'ytcast2.radio.cn']],
  ['live.xmcdn.com', ['broadcast.tx.xmcdn.com']],
]);
const signingKey = randomBytes(32);
const pathPattern = /^\/hls\/([\w-]+)\/(?:index\.m3u8|([\w-]+)\.([\w-]{43})\.(\w{1,8}))$/;
const playlistType = 'application/vnd.apple.mpegurl';
const manifestLimit = 1024 * 1024;

function sign(stationId, encodedUrl, suffix) {
  return createHmac('sha256', signingKey).update(`${stationId}/${encodedUrl}.${suffix}`).digest('base64url');
}

function allowed(url, hosts) {
  return (url.protocol === 'https:' || url.protocol === 'http:') &&
    !url.username && !url.password && !url.port && hosts.has(url.hostname);
}

function playlistUrl(stationId, base, uri, hosts) {
  if (uri.startsWith('data:')) return uri;
  const url = new URL(uri, base);
  if (!allowed(url, hosts)) throw new Error('Unexpected HLS origin');
  url.hash = '';
  const ext = extname(url.pathname).slice(1).toLowerCase();
  const encoded = Buffer.from(url.href).toString('base64url');
  const suffix = /^\w{1,8}$/.test(ext) ? ext : 'bin';
  return `/hls/${stationId}/${encoded}.${sign(stationId, encoded, suffix)}.${suffix}`;
}

async function fetchHls(url, hosts, options) {
  for (let redirects = 0; redirects <= 4; redirects += 1) {
    if (!allowed(url, hosts)) throw new Error('Unexpected redirect origin');
    const upstream = await fetch(url, { ...options, redirect: 'manual' });
    const location = upstream.headers.get('location');
    if (upstream.status < 300 || upstream.status >= 400 || !location) return upstream;
    await upstream.body?.cancel();
    url = new URL(location, url);
  }
  throw new Error('Too many upstream redirects');
}

async function readPlaylist(body) {
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > manifestLimit) throw new Error('Playlist exceeds size limit');
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

export function createHlsRelay(stations) {
  const sources = new Map();
  for (const station of stations) {
    if (!station.relay) continue;
    const url = new URL(station.url);
    const cdns = upstreams.get(url.hostname);
    if (!cdns) throw new Error(`No relay origins for ${station.id}`);
    sources.set(station.id, { url, hosts: new Set([url.hostname, ...cdns]) });
  }

  return async (request, response, pathname) => {
    const match = pathname.match(pathPattern);
    const [, stationId, encoded, signature, suffix] = match ?? [];
    const source = sources.get(stationId);
    if (!source || (encoded && !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(stationId, encoded, suffix))))) {
      response.writeHead(404).end();
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    response.once('close', () => controller.abort());

    try {
      const url = encoded ? new URL(Buffer.from(encoded, 'base64url').toString()) : source.url;
      const playlist = !encoded || suffix === 'm3u8';
      const headers = { 'Accept-Encoding': 'identity' };
      if (!playlist && request.headers.range) headers.Range = request.headers.range;
      const upstream = await fetchHls(url, source.hosts, { signal: controller.signal, headers });
      if (!upstream.ok) {
        await upstream.body?.cancel();
        response.writeHead(502).end();
        return;
      }

      const type = upstream.headers.get('content-type') ?? 'application/octet-stream';
      const mediaHeaders = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      if (playlist || type.toLowerCase().includes('mpegurl')) {
        const body = await readPlaylist(upstream.body);
        if (!body.startsWith('#EXTM3U')) throw new Error('Invalid HLS playlist');
        const rewrite = (uri) => playlistUrl(stationId, upstream.url, uri, source.hosts);
        const manifest = body.split(/\r?\n/).map((line) => {
          if (!line.trim()) return line;
          if (!line.startsWith('#')) return rewrite(line.trim());
          return line.replace(/\bURI="([^"]+)"/g, (_attribute, uri) => `URI="${rewrite(uri)}"`);
        }).join('\n');
        response.writeHead(200, { ...mediaHeaders, 'Content-Type': playlistType });
        response.end(request.method === 'HEAD' ? undefined : manifest);
        return;
      }

      const contentRange = upstream.headers.get('content-range');
      if (contentRange) mediaHeaders['Content-Range'] = contentRange;
      response.writeHead(upstream.status, mediaHeaders);
      if (request.method === 'HEAD' || !upstream.body) {
        await upstream.body?.cancel();
        response.end();
      } else {
        await pipeline(Readable.fromWeb(upstream.body), response);
      }
    } catch {
      if (response.headersSent) response.destroy();
      else if (!response.destroyed) response.writeHead(controller.signal.aborted ? 504 : 502).end();
    } finally {
      clearTimeout(timeout);
    }
  };
}
