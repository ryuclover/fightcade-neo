// Baixa uma página pública. Como a URL vem do usuário, bloqueia endereços internos
// na hora de conectar (vale também para redirecionamentos e DNS malicioso).
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';

const LIMITE = 8 * 1024 * 1024;
const PRAZO_MS = 15000;

export class ErroBusca extends Error {}

const v4 = new net.BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) v4.addSubnet(ip, bits, 'ipv4');
const v6Global = new net.BlockList();
v6Global.addSubnet('2000::', 3, 'ipv6');
const v6Tunel = new net.BlockList(); // embutem um IPv4 no endereço
v6Tunel.addSubnet('2001::', 32, 'ipv6');
v6Tunel.addSubnet('2002::', 16, 'ipv6');

export function ipPublico(ip) {
  if (net.isIPv4(ip)) return !v4.check(ip, 'ipv4');
  return net.isIPv6(ip) && v6Global.check(ip, 'ipv6') && !v6Tunel.check(ip, 'ipv6');
}

function lookup(host, opcoes, cb) {
  dns.lookup(host, { all: true, family: opcoes.family }, (erro, ips) => {
    if (erro) return cb(new ErroBusca('Não encontrei esse site.'));
    if (!ips.length || !ips.every((i) => ipPublico(i.address))) return cb(new ErroBusca('Esse endereço não é público.'));
    opcoes.all ? cb(null, ips) : cb(null, ips[0].address, ips[0].family);
  });
}

export function validarUrl(texto) {
  let url;
  try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(texto) ? texto : 'https://' + texto); } catch { throw new ErroBusca('Link inválido.'); }
  if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password) throw new ErroBusca('Use um link http ou https comum.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !ipPublico(host)) throw new ErroBusca('Esse endereço não é público.');
  url.hash = '';
  return url;
}

function pedir(url, signal, method = 'GET', extras = {}) {
  return new Promise((ok, falha) => {
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      lookup, signal, method,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Raspador/1.0)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.7',
        'Accept-Encoding': 'gzip, deflate, br',
        ...extras,
      },
    }, ok);
    req.on('error', falha);
    req.end();
  });
}

async function lerCorpo(res, limite) {
  const descompactar = { gzip: zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[res.headers['content-encoding']];
  let fluxo = res;
  if (descompactar) {
    fluxo = res.pipe(descompactar());
    res.on('error', (e) => fluxo.destroy(e));
  }
  const partes = [];
  let total = 0;
  for await (const p of fluxo) {
    if ((total += p.length) > limite) { res.destroy(); throw new ErroBusca('Página grande demais (limite de 8 MB).'); }
    partes.push(p);
  }
  return Buffer.concat(partes);
}

export async function buscarPagina(texto, { aceita = /html|xml/i, limite = LIMITE, prazo } = {}) {
  let url = validarUrl(texto);
  const signal = AbortSignal.any([AbortSignal.timeout(PRAZO_MS), ...(prazo ? [prazo] : [])]);
  try {
    for (let i = 0; i < 6; i++) {
      const res = await pedir(url, signal);
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.destroy();
        url = validarUrl(new URL(res.headers.location, url).href);
        continue;
      }
      const tipo = res.headers['content-type'] || '';
      if (res.statusCode >= 400) { res.destroy(); throw new ErroBusca(`O site recusou o acesso (erro ${res.statusCode}).`); }
      if (tipo && !aceita.test(tipo)) { res.destroy(); throw new ErroBusca('Esse link não é uma página web.'); }
      const corpo = await lerCorpo(res, limite);
      const charset = (/charset=["']?([\w-]+)/i.exec(tipo) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(corpo.toString('latin1', 0, 4096)))?.[1];
      let decodificador;
      try { decodificador = new TextDecoder(charset || 'utf-8'); } catch { decodificador = new TextDecoder(); }
      return { url: url.href, html: decodificador.decode(corpo) };
    }
  } catch (e) {
    if (e instanceof ErroBusca) throw e;
    if (signal.aborted) throw new ErroBusca('O site demorou demais para responder.');
    throw new ErroBusca('Não consegui conectar nesse site.');
  }
  throw new ErroBusca('O site redireciona sem parar.');
}

// Descobre tamanho e tipo de um arquivo sem baixar o conteúdo.
// Devolve { bytes, tipo } (bytes null se o site não informa) ou null se não existe.
export async function medir(texto, prazo) {
  const signal = AbortSignal.any([AbortSignal.timeout(6000), prazo]);
  const tentar = async (method, extras) => {
    let url = validarUrl(texto);
    for (let i = 0; i < 4; i++) {
      const res = await pedir(url, signal, method, { Accept: '*/*', 'Accept-Encoding': 'identity', ...extras });
      const { location, 'content-length': tamanho, 'content-range': faixa, 'content-type': tipo = '' } = res.headers;
      const status = res.statusCode;
      method === 'HEAD' ? res.resume() : res.destroy();
      if (status >= 300 && status < 400 && location) { url = validarUrl(new URL(location, url).href); continue; }
      if (status >= 400) return { status };
      const total = status === 206 ? /\/(\d+)$/.exec(faixa || '')?.[1] : tamanho;
      return { status, tipo, bytes: total === undefined ? null : Number(total) };
    }
    return { status: 0 };
  };
  try {
    let r = await tentar('HEAD', {});
    if (r.status === 404 || r.status === 410) return null;
    if (r.bytes == null) {
      const alternativa = await tentar('GET', { Range: 'bytes=0-0' });
      if (alternativa.status === 404 || alternativa.status === 410) return null;
      if (alternativa.tipo !== undefined) r = alternativa;
    }
    return { bytes: r.bytes ?? null, tipo: r.tipo ?? '' };
  } catch {
    return { bytes: null, tipo: '' };
  }
}
