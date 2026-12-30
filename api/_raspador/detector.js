// Descobre o que dá para extrair de uma página: tabelas, listas repetidas,
// dados estruturados e extras. Roda no servidor sobre um documento do linkedom,
// que não tem layout nem todas as propriedades do DOM; por isso lê atributos.
export function detectar(document, urlPagina) {
  const base = (() => {
    try { return new URL(document.querySelector('base[href]')?.getAttribute('href') || '', urlPagina).href; } catch { return urlPagina; }
  })();
  const IGNORAR = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'HEAD', 'OPTION']);
  const FORMATACAO = new Set(['B', 'I', 'EM', 'STRONG', 'BR', 'SMALL', 'MARK', 'SUP', 'SUB', 'U', 'WBR', 'CODE']);
  const PRECO = /^(de |por |a partir de )?(R\$|US\$|\$|€|£|¥)\s*\d[\d.,\s]*$|^\d[\d.,]*\s*(€|reais|USD|BRL)$/i;
  const MAX_LINHAS = 5000;

  const limpar = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const tag = (el) => el.tagName.toUpperCase();
  const assinatura = (el) => {
    const c = [...el.classList].find((x) => !/^(active|selected|first|last|odd|even|hover|open|is-|has-)/i.test(x));
    return el.tagName.toLowerCase() + (c ? '.' + c : '');
  };
  const absoluto = (u) => {
    try {
      const url = new URL(u, base);
      return /^https?:$/.test(url.protocol) ? url.href : '';
    } catch { return ''; }
  };
  const imagemDe = (img) => {
    const candidatos = ['data-src', 'data-original', 'data-lazy-src', 'src'].map((a) => img.getAttribute(a));
    return candidatos.filter(Boolean).map(absoluto).find(Boolean) || '';
  };
  const visivel = (el) => !el.closest('[hidden]');
  const textoSolto = (el, saida = []) => {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) saida.push(n.data);
      else if (n.nodeType === 1 && !IGNORAR.has(tag(n))) textoSolto(n, saida);
    }
    return saida;
  };

  // ---------- campos dentro de um item repetido ----------
  // Retorna Map caminho -> { tipo, el, valores[] }
  function lerItem(item) {
    const campos = new Map();
    const guardar = (caminho, tipo, el, valor) => {
      if (!valor) return;
      const chave = caminho + '|' + tipo;
      if (!campos.has(chave)) campos.set(chave, { tipo, el, valores: [] });
      campos.get(chave).valores.push(valor);
    };
    const visitar = (el, caminho) => {
      if (IGNORAR.has(tag(el))) return;
      if (tag(el) === 'IMG') return guardar(caminho, 'imagem', el, imagemDe(el));
      if (tag(el) === 'A' && el.getAttribute('href')) guardar(caminho, 'link', el, absoluto(el.getAttribute('href')));
      if (tag(el) === 'TIME' && el.getAttribute('datetime')) guardar(caminho, 'data', el, el.getAttribute('datetime'));

      const filhos = [...el.children];
      const completo = limpar(el.textContent);
      // Preços costumam vir quebrados em vários spans: trata como um valor só.
      if (completo.length < 25 && PRECO.test(completo)) return guardar(caminho, 'preco', el, completo);
      if (el.getAttribute('role') === 'img' && el.getAttribute('aria-label')) {
        return guardar(caminho, 'texto', el, limpar(el.getAttribute('aria-label')));
      }
      if (filhos.every((f) => FORMATACAO.has(tag(f)) && !f.querySelector('a,img'))) {
        const cortado = /(\.\.\.|…)$/.test(completo) && limpar(el.getAttribute('title'));
        return guardar(caminho, 'texto', el, cortado || completo);
      }
      const proprio = limpar([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' '));
      if (/[\p{L}\p{N}]/u.test(proprio)) guardar(caminho, 'texto', el, proprio);
      for (const f of filhos) visitar(f, caminho + '>' + assinatura(f));
    };
    visitar(item, '');
    return campos;
  }

  function nomeCampo(tipo, el, valores) {
    if (tipo === 'imagem' || tipo === 'link' || tipo === 'data') return tipo;
    if (tipo === 'preco' || valores.filter((v) => PRECO.test(v)).length > valores.length * 0.6) return 'preco';
    const prop = el.getAttribute('itemprop');
    if (prop) return prop;
    if (el.closest('h1,h2,h3,h4,h5,h6')) return 'titulo';
    const classe = [...el.classList].find((c) => /^[a-z][a-z_-]{2,24}$/i.test(c) && !/^(css|sc|jsx|text|flex|grid|col|row|font|btn)\b/i.test(c));
    return classe ? classe.replace(/^.*__/, '').replace(/-/g, '_').toLowerCase() : 'texto';
  }

  function nomeUnico(nome, usados) {
    let n = nome, i = 2;
    while (usados.has(n)) n = nome + '_' + i++;
    usados.add(n);
    return n;
  }

  function montarColunas(itens) {
    const lidos = itens.map(lerItem);
    const chaves = new Map();
    for (const m of lidos) for (const [k, c] of m) {
      const n = c.valores.length;
      const info = chaves.get(k) || { tipo: c.tipo, el: c.el, min: n, max: n };
      info.min = Math.min(info.min, n);
      info.max = Math.max(info.max, n);
      chaves.set(k, info);
    }
    const colunas = [], vistos = new Set(), usados = new Set();
    for (const [k, info] of chaves) {
      // Quantidade fixa vira colunas separadas; quantidade variável (ex.: tags) vira lista.
      const separar = info.min === info.max && info.max > 1 && info.max <= 4;
      for (let i = 0; i < (separar ? info.max : 1); i++) {
        const valores = lidos.map((m) => {
          const v = m.get(k)?.valores;
          return !v ? '' : separar ? v[i] : [...new Set(v)].join(' | ');
        });
        const cheios = valores.filter(Boolean);
        if (cheios.length < itens.length * 0.1) continue;
        const nome = nomeCampo(info.tipo, info.el, cheios);
        // Texto idêntico em todos os itens é botão/rótulo ("Comprar"), não dado.
        if (new Set(cheios).size === 1 && cheios.length > 2 && nome !== 'preco') continue;
        const digital = JSON.stringify(valores);
        if (vistos.has(digital)) continue;
        vistos.add(digital);
        colunas.push({ nome: nomeUnico(nome, usados), valores });
      }
    }
    return colunas.slice(0, 30);
  }

  // ---------- listas e cards repetidos ----------
  function detectarListas(tabelasUsadas) {
    const grupos = new Map();
    for (const el of document.body.querySelectorAll('*')) {
      const pai = el.parentElement;
      if (IGNORAR.has(tag(el)) || FORMATACAO.has(tag(el)) || el.closest('svg')) continue;
      if (tabelasUsadas.some((t) => t.contains(el))) continue;
      const avo = pai.parentElement;
      const k = (avo ? assinatura(avo) : '') + '>' + assinatura(pai) + '>' + assinatura(el);
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(el);
    }
    // Estimativa barata primeiro, para só analisar a fundo os melhores.
    const candidatos = [...grupos]
      .map(([k, els]) => ({ k, els: els.filter(visivel).slice(0, MAX_LINHAS) }))
      .filter(({ els }) => els.length >= 3)
      .map(({ k, els }) => {
        const amostra = els.slice(0, 20);
        const texto = amostra.reduce((s, e) => s + limpar(e.textContent).length, 0) / amostra.length;
        const filhos = amostra.reduce((s, e) => s + Math.min(e.querySelectorAll('*').length, 30), 0) / amostra.length;
        return { k, els, texto, previa: Math.sqrt(Math.min(els.length, 60)) * Math.log2(2 + texto) * Math.log2(2 + filhos) };
      })
      .sort((a, b) => b.previa - a.previa)
      .slice(0, 40)
      .map((c) => {
        let colunas = montarColunas(c.els);
        // Descarta itens sem nenhum dado e prefere grupos bem preenchidos.
        const cheias = c.els.map((_, i) => colunas.some((x) => x.valores[i]));
        const els = c.els.filter((_, i) => cheias[i]);
        colunas = colunas.map((x) => ({ ...x, valores: x.valores.filter((_, i) => cheias[i]) }));
        const celulas = els.length * colunas.length || 1;
        const preenchido = colunas.reduce((n, x) => n + x.valores.filter(Boolean).length, 0) / celulas;
        const nota = preenchido * Math.sqrt(Math.min(c.els.length, 60)) * Math.min(colunas.length, 8) * Math.log2(2 + Math.min(c.texto, 600));
        const menu = c.els[0].closest('nav,header,footer,[role=navigation]');
        return { ...c, els, colunas, nota: menu ? nota * 0.2 : nota };
      })
      .filter((c) => c.els.length >= 3 && c.colunas.length && c.nota > 8)
      .sort((a, b) => b.nota - a.nota);

    const aceitos = [];
    for (const c of candidatos) {
      const conjunto = new Set(c.els);
      const dentroDe = (el, set) => { for (let p = el; p; p = p.parentElement) if (set.has(p)) return true; return false; };
      const redundante = aceitos.some((a) => {
        const setA = new Set(a.els);
        const contido = c.els.filter((e) => dentroDe(e, setA)).length >= c.els.length * 0.8;
        const contem = a.els.filter((e) => dentroDe(e, conjunto)).length >= a.els.length * 0.8;
        return contem || (contido && c.els.length <= a.els.length * 2.5);
      });
      if (!redundante) aceitos.push(c);
      if (aceitos.length === 6) break;
    }
    return aceitos.map((c) => {
      const nomes = c.colunas.map((x) => x.nome);
      const menu = c.els[0].closest('nav,header,footer,[role=navigation]');
      const nome = menu ? 'Itens de menu' : nomes.includes('preco') ? 'Produtos / itens com preço'
        : nomes.includes('titulo') ? 'Lista de itens com título' : 'Lista de itens';
      return {
        tipo: 'lista', nome, chave: 'lista:' + c.k,
        colunas: nomes,
        linhas: c.els.map((_, i) => Object.fromEntries(c.colunas.map((x) => [x.nome, x.valores[i]]))),
        nota: c.nota,
      };
    });
  }

  // ---------- tabelas ----------
  function detectarTabelas() {
    const achadas = [];
    document.querySelectorAll('table').forEach((t, indice) => {
      if (t.querySelector('table') || t.getAttribute('role') === 'presentation' || !visivel(t)) return;
      const grade = [], trs = [...t.querySelectorAll('tr')];
      const vao = (td, a) => Math.max(1, Math.min(parseInt(td.getAttribute(a), 10) || 1, 50));
      trs.forEach((tr, y) => {
        grade[y] ||= [];
        let x = 0;
        for (const td of [...tr.children].filter((c) => /^T[DH]$/.test(tag(c)))) {
          while (grade[y][x]) x++;
          for (let dy = 0; dy < Math.min(vao(td, 'rowspan'), trs.length - y); dy++) {
            for (let dx = 0; dx < vao(td, 'colspan'); dx++) (grade[y + dy] ||= [])[x + dx] = td;
          }
          x += vao(td, 'colspan');
        }
      });
      const largura = Math.max(0, ...grade.map((l) => l.length));
      const regulares = grade.filter((l) => l.length === largura).length;
      const temTh = !!t.querySelector('th');
      if (largura < 2 || grade.length < 2 || (!temTh && (grade.length < 3 || regulares < grade.length * 0.8))) return;

      const cabecalho = [];
      while (grade.length > 1 && grade[0].length && [...grade[0]].every((c) => c && tag(c) === 'TH')) cabecalho.push(grade.shift());
      const ultimo = cabecalho.at(-1) || [];
      const usados = new Set(), colunas = [], leitores = [];
      for (let x = 0; x < largura; x++) {
        const nome = nomeUnico(limpar(ultimo[x]?.textContent).slice(0, 60) || 'coluna_' + (x + 1), usados);
        colunas.push(nome);
        leitores.push((l) => limpar(l[x]?.textContent));
        const link = (l) => absoluto(l[x]?.querySelector('a[href]')?.getAttribute('href') || '#').replace(/^.*#$/, '');
        if (grade.filter((l) => link(l)).length > grade.length / 2) {
          colunas.push(nomeUnico(nome + ' (link)', usados));
          leitores.push(link);
        }
      }
      const linhas = grade.slice(0, MAX_LINHAS)
        .map((l) => Object.fromEntries(colunas.map((c, i) => [c, leitores[i](l)])))
        .filter((l) => Object.values(l).some(Boolean));
      if (!linhas.length) return;
      const legenda = limpar(t.querySelector('caption')?.textContent).slice(0, 60);
      achadas.push({
        el: t,
        dado: { tipo: 'tabela', nome: legenda ? 'Tabela: ' + legenda : 'Tabela', chave: 'tabela:' + indice, colunas, linhas,
          nota: Math.sqrt(Math.min(linhas.length, 60)) * Math.min(colunas.length, 8) * 6 },
      });
    });
    return achadas;
  }

  // ---------- dados estruturados (JSON-LD) ----------
  function detectarEstruturados() {
    const porTipo = new Map();
    const achatar = (o, prefixo, saida, nivel) => {
      for (const [k, v] of Object.entries(o)) {
        if (k === '@context' || k === '@type' || v == null) continue;
        const nome = prefixo + k;
        if (Array.isArray(v)) {
          saida[nome] = v.map((x) => (x && typeof x === 'object' ? x.name || x.url || JSON.stringify(x) : x)).join(' | ');
        } else if (typeof v === 'object') {
          if (nivel < 3) achatar(v, nome + '.', saida, nivel + 1);
        } else saida[nome] = limpar(String(v));
      }
      return saida;
    };
    const visitar = (o) => {
      if (Array.isArray(o)) return o.forEach(visitar);
      if (!o || typeof o !== 'object') return;
      if (o['@graph']) return visitar(o['@graph']);
      if (Array.isArray(o.itemListElement)) return o.itemListElement.forEach((i) => visitar(i?.item && typeof i.item === 'object' ? { ...i.item, '@type': i.item['@type'] || i['@type'] } : i));
      const t = [].concat(o['@type'] || 'Dados')[0];
      if (!porTipo.has(t)) porTipo.set(t, []);
      porTipo.get(t).push(achatar(o, '', {}, 0));
    };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try { visitar(JSON.parse(s.textContent)); } catch { /* JSON inválido no site */ }
    }
    return [...porTipo].map(([t, linhas]) => {
      const colunas = [...new Set(linhas.flatMap(Object.keys))].slice(0, 40);
      return { tipo: 'estruturado', nome: 'Dados estruturados: ' + t, chave: 'ld:' + t, colunas, linhas, nota: 20 + linhas.length };
    }).filter((d) => d.colunas.length);
  }

  // ---------- iframes (outras páginas embutidas nesta) ----------
  function detectarIframes() {
    const tamanho = (f, lado) => /%/.test(f.getAttribute(lado) || '') ? 0 : parseInt(f.getAttribute(lado) || (f.getAttribute('style') || '').match(new RegExp('(?:^|[;\\s])' + lado + '\\s*:\\s*(\\d+)px'))?.[1], 10) || 0;
    const linhas = [...document.querySelectorAll('iframe')].map((f) => {
      const link = ['src', 'data-src', 'data-lazy-src'].map((a) => absoluto(f.getAttribute(a) || 'about:blank')).find(Boolean) || '';
      if (!link) return null;
      const { hostname, pathname } = new URL(link);
      const alvo = hostname + pathname;
      const telaCheia = f.hasAttribute('allowfullscreen') || /fullscreen/i.test(f.getAttribute('allow') || '');
      const conteudo = /anuncio|doubleclick|googlesyndication|adservice|amazon-adsystem|taboola|outbrain|\/ads?[\d_.\/-]/i.test(alvo) ? 'anuncio'
        : /recaptcha|hcaptcha|turnstile|googletagmanager/i.test(alvo) ? 'servico'
        : /youtube|youtu\.be|vimeo|dailymotion|twitch\.tv/i.test(hostname) ? 'video'
        : /(google\.[a-z.]+\/maps|maps\.google|openstreetmap)/i.test(alvo) ? 'mapa'
        : telaCheia || /\/(embed|player|play|game)\b/i.test(pathname) || tamanho(f, 'height') >= 300 ? 'player' : 'outro';
      return { conteudo, titulo: limpar(f.getAttribute('title') || f.getAttribute('name')), link, largura: f.getAttribute('width') || String(tamanho(f, 'width') || ''), altura: f.getAttribute('height') || String(tamanho(f, 'height') || '') };
    }).filter(Boolean);
    if (!linhas.length) return [];
    const ordem = ['player', 'video', 'mapa', 'outro', 'servico', 'anuncio'];
    linhas.sort((a, b) => ordem.indexOf(a.conteudo) - ordem.indexOf(b.conteudo));
    // Player é o conteúdo principal da página: vai para o topo da lista.
    const principal = linhas[0].conteudo === 'player';
    return [{ tipo: 'extra', nome: principal ? 'Player embutido (iframe)' : 'Iframes da página', chave: 'iframes', topo: principal,
      colunas: ['conteudo', 'titulo', 'link', 'largura', 'altura'].filter((c) => linhas.some((l) => l[c])), linhas, nota: 6 }];
  }

  // ---------- extras da página ----------
  function detectarExtras() {
    const extras = [];
    const add = (nome, chave, colunas, linhas, nota) => linhas.length && extras.push({ tipo: 'extra', nome, chave, colunas, linhas: linhas.slice(0, MAX_LINHAS), nota });
    const unicos = (lista, campo) => [...new Map(lista.filter((l) => l[campo]).map((l) => [l[campo], l])).values()];

    const texto = textoSolto(document.body).join('\n');
    const contatos = [
      ...(texto.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []).map((v) => ({ tipo: 'email', valor: v.toLowerCase() })),
      ...[...document.querySelectorAll('a[href^="mailto:"]')].map((a) => ({ tipo: 'email', valor: a.getAttribute('href').slice(7).split('?')[0].toLowerCase() })),
      ...[...document.querySelectorAll('a[href^="tel:"]')].map((a) => ({ tipo: 'telefone', valor: a.getAttribute('href').slice(4) })),
      ...(texto.match(/(\+55\s?)?\(\d{2}\)\s?9?\d{4}[-\s]?\d{4}/g) || []).map((v) => ({ tipo: 'telefone', valor: v })),
    ];
    add('Contatos', 'contatos', ['tipo', 'valor'], unicos(contatos, 'valor'), 7);
    add('Títulos da página', 'titulos', ['nivel', 'texto'], [...document.querySelectorAll('h1,h2,h3')]
      .map((h) => ({ nivel: h.tagName.toLowerCase(), texto: limpar(h.textContent) })).filter((l) => l.texto), 4);
    add('Todos os links', 'links', ['texto', 'link'], unicos([...document.querySelectorAll('a[href]')]
      .map((a) => ({ texto: limpar(a.textContent).slice(0, 200), link: absoluto(a.getAttribute('href')) })), 'link'), 3);
    add('Todas as imagens', 'imagens', ['descricao', 'imagem'], unicos([...document.querySelectorAll('img')]
      .map((i) => ({ descricao: limpar(i.getAttribute('alt')), imagem: imagemDe(i) })), 'imagem'), 2);
    const meta = [{ campo: 'title', valor: document.title }, ...[...document.querySelectorAll('meta[content]')]
      .map((m) => ({ campo: m.getAttribute('property') || m.getAttribute('name'), valor: m.getAttribute('content') }))
      .filter((m) => /^(description|keywords|author|og:|article:|product:|twitter:)/.test(m.campo || ''))];
    add('Informações da página', 'meta', ['campo', 'valor'], meta.filter((m) => m.valor), 1);
    return extras;
  }

  const tabelas = detectarTabelas();
  const conjuntos = [
    ...tabelas.map((t) => t.dado),
    ...detectarListas(tabelas.map((t) => t.el)),
    ...detectarEstruturados(),
    ...detectarIframes(),
    ...detectarExtras(),
  ].sort((a, b) => !!b.topo - !!a.topo || (a.tipo === 'extra') - (b.tipo === 'extra') || b.nota - a.nota);
  return { url: urlPagina, titulo: limpar(document.title), conjuntos };
}
