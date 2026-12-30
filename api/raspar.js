// GET /api/raspar?url=...                         -> resumo do que dá para extrair
// GET /api/raspar?url=...&conjunto=...&formato=csv -> os dados (json ou csv), sempre atuais
//     &coluna=a&coluna=b limita as colunas
//     &ordem=tipo|maior|menor|nome ordena a lista de arquivos
import { ErroBusca } from './_raspador/buscar.js';
import { lerPaginas } from './_raspador/paginas.js';
import { listarArquivos, ordenar } from './_raspador/arquivos.js';
import { detectarEmbutidos } from './_raspador/embutidos.js';
import { detectar } from './_raspador/detector.js';
import { paraCsv } from './_raspador/csv.js';

const PREVIA = 8;
const PRAZO_MS = 25000;

export const config = { maxDuration: 60 };

function enviar(res, status, tipo, corpo, cabecalhos = {}) {
  res.statusCode = status;
  const todos = { 'Content-Type': tipo + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cabecalhos };
  for (const [k, v] of Object.entries(todos)) res.setHeader(k, v);
  res.end(corpo);
}

export default async function raspar(req, res) {
  const inicio = Date.now(), log = [];
  // Aparece na aba SCRAPER e nos logs da Vercel.
  const registrar = (texto, nivel = 'info') => {
    log.push({ ms: Date.now() - inicio, nivel, texto });
    console.log(`[raspar] +${Date.now() - inicio}ms ${nivel}: ${texto}`);
  };
  const json = (status, dado, cabecalhos) => enviar(res, status, 'application/json', JSON.stringify(dado, null, 2), cabecalhos);
  try {
    if (req.method !== 'GET') return json(405, { erro: 'Use GET.' });
    const q = new URL(req.url, 'http://local').searchParams;
    if (!q.get('url')) return json(400, { erro: 'Falta o link do site.' });

    const chave = q.get('conjunto');
    const prazo = AbortSignal.timeout(PRAZO_MS);
    // Um link de dados só faz o trabalho de que precisa; o resumo e a lista de arquivos leem tudo.
    const { paginas, achados } = await lerPaginas(q.get('url').trim(), { iframes: !chave || /^(arquivos$|iframe:|srcdoc)/.test(chave), prazo, registrar });
    const [principal] = paginas;

    let conjuntos = chave === 'arquivos' ? [] : paginas.flatMap((p) => [...detectarEmbutidos(p.document), ...detectar(p.document, p.base).conjuntos]
      // Dos iframes, só o que interessa: título e meta de cada um seriam ruído.
      .filter((c) => !p.origem || c.tipo !== 'extra' || ['contatos', 'links'].includes(c.chave))
      .map((c) => ({ ...c, chave: p.chave + c.chave, origem: p.origem || undefined })));
    if (chave !== 'arquivos') registrar(`Conjuntos de dados achados: ${conjuntos.length}`);
    if (!chave || chave === 'arquivos') {
      const arquivos = await listarArquivos(paginas, prazo);
      arquivos.linhas = ordenar(arquivos.linhas, q.get('ordem'));
      if (arquivos.linhas.length) conjuntos.push(arquivos);
      const porTipo = {};
      for (const l of arquivos.linhas) porTipo[l.tipo] = (porTipo[l.tipo] || 0) + 1;
      registrar(`Arquivos achados: ${arquivos.linhas.length}${arquivos.linhas.length ? ` (${Object.entries(porTipo).map(([t, n]) => `${t}: ${n}`).join(', ')})` : ''}`);
      if (prazo.aborted) registrar('Tempo esgotado: o resultado pode estar incompleto', 'aviso');
    }

    if (!chave) {
      const grupo = (c) => (c.tipo === 'extra' ? 2 : c.tipo === 'arquivos' ? 1 : 0);
      conjuntos = conjuntos.sort((a, b) => !!b.topo - !!a.topo || grupo(a) - grupo(b) || (b.nota ?? 0) - (a.nota ?? 0));
      registrar('Pronto');
      return json(200, {
        log, url: principal.base, titulo: (principal.document.title || '').trim(),
        iframes: { achados, lidos: paginas.length - 1 },
        // Sites montados por JavaScript chegam quase sem conteúdo no HTML.
        poucoConteudo: !conjuntos.some((c) => grupo(c) === 0),
        conjuntos: conjuntos.map(({ nome, tipo, chave, origem, colunas, linhas }) => ({
          nome, tipo, chave, origem, colunas, total: linhas.length, previa: tipo === 'arquivos' ? linhas : linhas.slice(0, PREVIA),
        })),
      });
    }
    const c = conjuntos.find((x) => x.chave === chave);
    if (!c) return json(404, { erro: 'Esses dados não estão mais na página. O site pode ter mudado; gere o link de novo.' });
    const pedidas = q.getAll('coluna');
    const colunas = pedidas.length ? c.colunas.filter((x) => pedidas.includes(x)) : c.colunas;
    const publico = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=0, s-maxage=60' };
    if (q.get('formato') === 'csv') return enviar(res, 200, 'text/csv', paraCsv(colunas, c.linhas), publico);
    return json(200, c.linhas.map((l) => Object.fromEntries(colunas.map((x) => [x, l[x] ?? '']))), publico);
  } catch (e) {
    registrar(e instanceof ErroBusca ? e.message : 'Erro interno', 'erro');
    if (e instanceof ErroBusca) return json(422, { erro: e.message, log });
    console.error(e);
    return json(500, { erro: 'Erro ao analisar a página.', log });
  }
}
