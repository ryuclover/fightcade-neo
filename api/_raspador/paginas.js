// Lê a página e os iframes dela (até 2 níveis).
import { parseHTML } from 'linkedom';
import { buscarPagina, ErroBusca } from './buscar.js';

const MAX_IFRAMES = 10, MAX_NIVEL = 2;

function montar(html, base, origem, chave) {
  const { document } = parseHTML(html);
  return document.body ? { document, html, base, origem, chave } : null;
}

// Sem a query: ela pode trazer tokens, e o log vai para o painel da Vercel.
const endereco = (u) => { const { hostname, pathname } = new URL(u); return hostname + pathname; };

export async function lerPaginas(link, { iframes, prazo, registrar = () => {} }) {
  const r = await buscarPagina(link, { prazo });
  const principal = montar(r.html, r.url, '', '');
  if (!principal) throw new ErroBusca('A página veio vazia.');
  registrar(`Página lida: ${endereco(r.url)} (${Math.round(r.html.length / 1024)} KB)`);
  const paginas = [principal], vistos = new Set([r.url]);
  let achados = 0;

  let nivel = iframes ? [principal] : [];
  for (let n = 0; n < MAX_NIVEL && nivel.length; n++) {
    const pendentes = [];
    for (const pai of nivel) for (const [i, el] of [...pai.document.querySelectorAll('iframe,frame')].entries()) {
      const srcdoc = el.getAttribute('srcdoc');
      if (srcdoc) {
        achados++;
        if (achados <= MAX_IFRAMES) pendentes.push(async () => montar(`<html><body>${srcdoc}</body></html>`, pai.base, 'embutido na página', `${pai.chave}srcdoc${i}|`));
        continue;
      }
      let url;
      try { url = new URL(el.getAttribute('src') || el.getAttribute('data-src') || 'about:blank', pai.base); } catch { continue; }
      url.hash = '';
      if (!/^https?:$/.test(url.protocol) || vistos.has(url.href)) continue;
      vistos.add(url.href);
      achados++;
      if (achados > MAX_IFRAMES) continue;
      pendentes.push(async () => {
        const f = await buscarPagina(url.href, { prazo }).catch((e) => {
          registrar(`Iframe falhou: ${endereco(url.href)}: ${e.message}`, 'aviso');
          throw e;
        });
        registrar(`Iframe lido: ${endereco(f.url)} (${Math.round(f.html.length / 1024)} KB)`);
        return montar(f.html, f.url, url.hostname, `iframe:${url.host}${url.pathname}${url.search}|`);
      });
    }
    nivel = (await Promise.all(pendentes.map((f) => f().catch(() => null)))).filter(Boolean);
    paginas.push(...nivel);
  }
  if (achados > MAX_IFRAMES) registrar(`${achados - MAX_IFRAMES} iframes ignorados (limite de ${MAX_IFRAMES})`, 'aviso');
  return { paginas, achados };
}
