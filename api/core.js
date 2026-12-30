/**
 * Vercel Serverless Proxy for Custom FBNeo GGPO WASM Core
 * Serves `fbneo_ggpo.js` & `fbneo_ggpo.wasm` from GitHub Releases as same-origin
 * (required for COOP/COEP SharedArrayBuffer pages) with Edge caching.
 */

const ALLOWED_FILES = new Set(['fbneo_ggpo.js', 'fbneo_ggpo.wasm']);
const RELEASE_BASE = 'https://github.com/ryuclover/fightcade-neo/releases/download/fbneo-wasm-latest';

export default async function handler(req, res) {
  const url = new URL(req.url || '/', 'https://fightcade-neo.vercel.app');
  const file = String(url.searchParams.get('file') || '').trim();

  if (!ALLOWED_FILES.has(file)) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Core file not found' }));
    return;
  }

  try {
    const upstream = await fetch(`${RELEASE_BASE}/${file}`, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Fightcade-Neo-Core-Proxy/1.0' },
    });

    if (!upstream.ok) {
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `Upstream returned ${upstream.status}` }));
      return;
    }

    const contentType = file.endsWith('.wasm')
      ? 'application/wasm'
      : 'application/javascript; charset=utf-8';

    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');

    const arrayBuffer = await upstream.arrayBuffer();
    res.end(Buffer.from(arrayBuffer));
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: String(err) }));
  }
}
