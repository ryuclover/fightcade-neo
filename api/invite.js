const GAMES = {
  sfiii3n: { title: 'Street Fighter III: 3rd Strike', image: '/assets/og/sfiii3n.png' },
  sfiii2n: { title: 'Street Fighter III: 2nd Impact', image: '/assets/og/sfiii2n.png' },
  ssf2t: { title: 'Super Street Fighter II Turbo', image: '/assets/og/ssf2t.png' },
  sfa3: { title: 'Street Fighter Alpha 3', image: '/assets/og/sfa3.png' },
  mvsc: { title: 'Marvel vs. Capcom: Clash of Super Heroes', image: '/assets/og/mvsc.png' },
  'dc-mvc2': { title: 'Marvel vs. Capcom 2', image: '/assets/og/dc-mvc2.png' },
  vsav: { title: 'Vampire Savior: The Lord of Vampire', image: '/assets/og/vsav.png' },
  kof98: { title: "The King of Fighters '98", image: '/assets/og/kof98.png' },
  kof2002: { title: 'The King of Fighters 2002', image: '/assets/og/kof2002.png' },
  garou: { title: 'Garou: Mark of the Wolves', image: '/assets/og/garou.png' },
  jojobanr1: { title: "JoJo's Bizarre Adventure: Heritage for the Future", image: '/assets/og/jojobanr1.png' },
  wjammers: { title: 'Windjammers / Flying Power Disc', image: '/assets/og/wjammers.png' },
  'snes-sf2t': { title: 'Street Fighter II Turbo (SNES)', image: '/assets/og/ssf2t.png' },
  'md-umk3': { title: 'Ultimate Mortal Kombat 3', image: '/assets/og/md-umk3.png' },
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ALLOWED_HOSTS = new Set([
  'neoarcade.me',
  'www.neoarcade.me',
  'neoarcade-gg.vercel.app',
  'neoarcade.vercel.app',
  'fightcade-neo.vercel.app',
  'localhost:5173',
  'localhost:3000',
]);

export default function handler(req, res) {
  const rawHostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const safeHost =
    ALLOWED_HOSTS.has(rawHostHeader) ||
    /^(fightcade|neoarcade)-[a-z0-9-]+\.vercel\.app$/.test(rawHostHeader)
      ? rawHostHeader
      : 'neoarcade.me';
  const proto = safeHost.startsWith('localhost') ? 'http' : 'https';
  const origin = `${proto}://${safeHost}`;

  const rawRoom = String(req.query?.room || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12);
  const rawGame = String(req.query?.game || 'sfiii3n').trim().toLowerCase();
  const rawHost = String(req.query?.host || '').trim().slice(0, 28);

  const game = GAMES[rawGame] || GAMES.sfiii3n;
  const targetUrl = rawRoom
    ? `/?room=${encodeURIComponent(rawRoom)}&game=${encodeURIComponent(rawGame)}`
    : '/';

  const title = rawHost
    ? `${rawHost} te chamou para jogar ${game.title}!`
    : `Venha jogar ${game.title} comigo no NEOARCADE!`;

  const description = rawRoom
    ? `Entre na sala ${rawRoom} no NEOARCADE — multiplayer P2P em 60 FPS direto no navegador!`
    : 'Jogue clássicos de arcade online direto no navegador com multiplayer P2P em 60 FPS!';

  const imageUrl = `${origin}${game.image}`;
  const canonicalUrl = `${origin}/r/${encodeURIComponent(rawRoom || 'LOBBY')}?game=${encodeURIComponent(rawGame)}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  res.status(200).send(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta name="theme-color" content="#e11d48" />

  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="NEOARCADE" />
  <meta property="og:url" content="${esc(canonicalUrl)}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(imageUrl)}" />

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(imageUrl)}" />

  <meta http-equiv="refresh" content="0;url=${esc(targetUrl)}" />
  <script>window.location.replace(${JSON.stringify(targetUrl)});</script>
</head>
<body style="background:#0a0b0f;color:#f1f5f9;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <p>Entrando na sala <strong>${esc(rawRoom)}</strong> (${esc(game.title)})... <a href="${esc(targetUrl)}" style="color:#fb7185;">Clique aqui</a></p>
</body>
</html>`);
}
