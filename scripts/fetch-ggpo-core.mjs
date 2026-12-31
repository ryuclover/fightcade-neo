/**
 * Downloads the custom-compiled FBNeo GGPO WASM core from GitHub Releases into
 * `apps/web/public/cores/` so Vite/Vercel serves it as a Brotli-compressed static
 * CDN asset (same-origin for COOP/COEP, bypassing the 4.5MB serverless body limit).
 */
import fs from 'node:fs';
import path from 'node:path';

const RELEASE_BASE = 'https://github.com/ryuclover/fightcade-neo/releases/download/fbneo-wasm-latest';
const OUT_DIR = path.resolve('apps/web/public/cores');
const FILES = ['fbneo_ggpo.js', 'fbneo_ggpo.wasm'];

fs.mkdirSync(OUT_DIR, { recursive: true });

for (const file of FILES) {
  const dest = path.join(OUT_DIR, file);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 10_000) {
    console.log(`[fetch-ggpo-core] Cached: ${file} (${(fs.statSync(dest).size / (1024 * 1024)).toFixed(2)} MB)`);
    continue;
  }
  const url = `${RELEASE_BASE}/${file}`;
  console.log(`[fetch-ggpo-core] Downloading ${url}...`);
  try {
    const resp = await fetch(url, { redirect: 'follow' });
    if (!resp.ok) {
      console.warn(`[fetch-ggpo-core] Skipping ${file} (HTTP ${resp.status})`);
      continue;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    fs.writeFileSync(dest, buf);
    console.log(`[fetch-ggpo-core] Saved ${file} (${(buf.byteLength / (1024 * 1024)).toFixed(2)} MB)`);
  } catch (err) {
    console.warn(`[fetch-ggpo-core] Failed to download ${file}:`, err);
  }
}
