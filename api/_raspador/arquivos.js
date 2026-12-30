// Lista os arquivos que a página usa ou cita, com tipo e tamanho.
import { buscarPagina, medir } from './buscar.js';

const TIPOS = {
  imagem: 'png jpg jpeg gif webp avif svg ico bmp tif tiff',
  video: 'mp4 webm mov mkv avi m4v m3u8 mpd',
  audio: 'mp3 ogg wav m4a flac aac opus',
  'modelo 3D': 'glb gltf fbx obj stl 3ds dae usdz ply blend vrm',
  documento: 'pdf doc docx ppt pptx odt epub txt rtf',
  dados: 'csv xls xlsx ods json xml sql parquet',
  compactado: 'zip rar 7z gz tar tgz bz2 xz',
  programa: 'exe msi apk dmg deb rpm iso jar wasm',
  fonte: 'woff woff2 ttf otf eot',
  codigo: 'js mjs css',
};
const POR_EXTENSAO = new Map(Object.entries(TIPOS).flatMap(([t, l]) => l.split(' ').map((e) => [e, t])));
const EXTENSOES = [...POR_EXTENSAO.keys()].sort((a, b) => b.length - a.length).join('|');
const MAX_ARQUIVOS = 400, MAX_MEDIR = 250, MAX_CODIGO = 12;

const absoluto = (u, base) => {
  try {
    const url = new URL(u, base);
    url.hash = '';
    return /^https?:$/.test(url.protocol) ? url.href : '';
  } catch { return ''; }
};
const extensaoDe = (url) => /\.([a-z0-9]{1,5})$/i.exec(new URL(url).pathname)?.[1].toLowerCase() || '';

export function urlsDoDocumento(document, base) {
  const achados = new Map();
  const add = (valor, dica = '') => {
    const url = valor && absoluto(valor.trim(), base);
    if (url && !achados.has(url)) achados.set(url, { url, dica });
  };
  for (const el of document.querySelectorAll('img,source,video,audio,embed,object,model-viewer,input[type=image]')) {
    const nome = el.tagName.toLowerCase();
    const dica = { img: 'imagem', video: 'video', audio: 'audio', 'model-viewer': 'modelo 3D', input: 'imagem' }[nome] || '';
    for (const a of ['src', 'data-src', 'data-original', 'data-lazy-src', 'data']) add(el.getAttribute(a), dica);
    add(el.getAttribute('poster'), 'imagem');
    for (const a of ['srcset', 'data-srcset']) {
      for (const parte of (el.getAttribute(a) || '').split(/,\s+/)) add(parte.trim().split(/\s+/)[0], 'imagem');
    }
  }
  for (const el of document.querySelectorAll('script[src]')) add(el.getAttribute('src'), 'codigo');
  for (const el of document.querySelectorAll('link[href]')) {
    const rel = el.getAttribute('rel') || '';
    if (/stylesheet|icon|preload|manifest/i.test(rel)) add(el.getAttribute('href'), /stylesheet/i.test(rel) ? 'codigo' : /icon/i.test(rel) ? 'imagem' : '');
  }
  for (const el of document.querySelectorAll('a[href]')) {
    const url = absoluto(el.getAttribute('href'), base);
    if (url && (el.hasAttribute('download') || POR_EXTENSAO.has(extensaoDe(url)))) add(url);
  }
  return [...achados.values()];
}

// Procura endereços de arquivos em HTML, CSS ou JS. Fora do CSS, ignora nomes soltos ("lib.js"), que costumam ser módulos.
export function urlsDoTexto(texto, base, soltos = false) {
  const limpo = texto.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/&amp;|\\u0026/g, '&').replace(/&quot;/g, '"');
  const re = new RegExp(`["'(\`]\\s*((?:https?:)?[^\\s"'\`()<>\\\\{}$,;]{1,600}\\.(?:${EXTENSOES})(?:\\?[^\\s"'\`()<>\\\\{}$]{0,600})?)(?=["')\`\\s])`, 'gi');
  const urls = new Set();
  for (const [, u] of limpo.matchAll(re)) {
    const url = absoluto(u, base);
    if (!url) continue;
    const relativo = !/^(https?:\/\/|\/|\.\.?\/)/i.test(u);
    if (relativo && !soltos && (!u.includes('/') || POR_EXTENSAO.get(extensaoDe(url)) === 'codigo')) continue;
    urls.add(url);
  }
  return [...urls];
}

async function emParalelo(itens, limite, fn) {
  const fila = [...itens.entries()], saida = [];
  await Promise.all(Array.from({ length: limite }, async () => {
    for (let x; (x = fila.shift());) saida[x[0]] = await fn(x[1]);
  }));
  return saida;
}

function tipoPorMime(mime) {
  if (/^image\//.test(mime)) return 'imagem';
  if (/^video\/|mpegurl/.test(mime)) return 'video';
  if (/^audio\//.test(mime)) return 'audio';
  if (/^model\//.test(mime)) return 'modelo 3D';
  if (/^font\/|font-/.test(mime)) return 'fonte';
  if (/javascript|css/.test(mime)) return 'codigo';
  if (/pdf|msword|officedocument\.(word|presentation)/.test(mime)) return 'documento';
  if (/json|csv|xml|spreadsheet|excel/.test(mime)) return 'dados';
  if (/zip|compressed|x-tar|gzip/.test(mime)) return 'compactado';
  return '';
}

function legivel(bytes) {
  if (bytes == null) return '';
  const i = Math.min(3, Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)));
  return (bytes / 1024 ** i).toLocaleString('pt-BR', { maximumFractionDigits: i ? 1 : 0 }) + ' ' + ['B', 'KB', 'MB', 'GB'][i];
}

// Mesmas regras na tela: apps/web/src/components/ScraperView.tsx
export function ordenar(linhas, ordem) {
  const texto = (c) => (a, b) => String(a[c]).localeCompare(String(b[c]), 'pt-BR');
  const tamanho = (sinal) => (a, b) => (a.bytes === '' || b.bytes === '' ? (a.bytes === '') - (b.bytes === '') : sinal * (a.bytes - b.bytes));
  const regras = { maior: [tamanho(-1)], menor: [tamanho(1)], nome: [texto('nome')] }[ordem] || [texto('tipo'), tamanho(-1)];
  return [...linhas].sort((a, b) => regras.reduce((r, f) => r || f(a, b), 0));
}

export async function listarArquivos(paginas, prazo) {
  const achados = new Map();
  const add = (url, origem, dica, citado) => {
    if (!achados.has(url)) achados.set(url, { url, origem, dica, citado });
  };
  for (const p of paginas) {
    for (const a of urlsDoDocumento(p.document, p.base)) add(a.url, p.origem || 'página', a.dica, false);
    for (const u of urlsDoTexto(p.html, p.base)) add(u, p.origem || 'página', '', true);
  }
  // CSS e JS citam imagens, fontes, modelos e sons que não aparecem no HTML.
  const codigos = [...achados.values()].filter((a) => a.dica === 'codigo').slice(0, MAX_CODIGO);
  const baseJs = paginas[0].base;
  await emParalelo(codigos, 6, async ({ url }) => {
    try {
      const r = await buscarPagina(url, { aceita: /javascript|css|text\/plain/i, limite: 3 * 1024 * 1024, prazo });
      const css = extensaoDe(r.url) === 'css';
      for (const u of urlsDoTexto(r.html, css ? r.url : baseJs, css)) add(u, css ? 'CSS' : 'JavaScript', '', true);
    } catch { /* arquivo indisponível: segue sem ele */ }
  });

  const ehCodigo = (a) => (POR_EXTENSAO.get(extensaoDe(a.url)) || a.dica) === 'codigo';
  const lista = [...achados.values()].sort((a, b) => ehCodigo(a) - ehCodigo(b) || a.citado - b.citado).slice(0, MAX_ARQUIVOS);
  const medidas = await emParalelo(lista.slice(0, MAX_MEDIR), 20, (a) => medir(a.url, prazo));

  const linhas = lista.flatMap((a, i) => {
    const m = medidas[i];
    if (m === null) return []; // o site respondeu que não existe
    const ext = extensaoDe(a.url);
    const caminho = new URL(a.url).pathname.split('/').pop();
    let nome = caminho || new URL(a.url).hostname;
    try { nome = decodeURIComponent(nome); } catch { /* nome mal codificado */ }
    const mime = m?.tipo || '';
    // Endereço citado em script que devolve página HTML não é arquivo.
    if (a.citado && /text\/html/.test(mime)) return [];
    return [{
      tipo: POR_EXTENSAO.get(ext) || tipoPorMime(mime) || a.dica || 'outro',
      extensao: ext || (/^[\w-]+\/([\w-]+)/.exec(mime)?.[1] ?? ''),
      nome, tamanho: legivel(m?.bytes), bytes: m?.bytes ?? '', origem: a.origem, link: a.url,
    }];
  });
  return { tipo: 'arquivos', nome: 'Arquivos', chave: 'arquivos', colunas: ['tipo', 'extensao', 'nome', 'tamanho', 'bytes', 'origem', 'link'], linhas };
}
