// Acha listas de objetos em JSON guardado nos <script> da página
// (Next.js, estados iniciais, variáveis). É onde ficam os dados de muitos sites em JavaScript.
const MAX_LINHAS = 5000;
const MAX_CONJUNTOS = 8;

// Recorta o objeto/lista que começa em `i`, respeitando strings.
function recortar(s, i) {
  let nivel = 0, aspas = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (aspas) {
      if (c === '\\') j++;
      else if (c === '"') aspas = false;
    } else if (c === '"') aspas = true;
    else if (c === '{' || c === '[') nivel++;
    else if ((c === '}' || c === ']') && --nivel === 0) return s.slice(i, j + 1);
  }
  return '';
}

const tentarJson = (s) => { try { return JSON.parse(s); } catch { return undefined; } };

function* fontes(document) {
  let next = '';
  for (const script of document.querySelectorAll('script:not([src])')) {
    const tipo = script.getAttribute('type') || '';
    const texto = script.textContent || '';
    if (tipo === 'application/ld+json') continue; // já tratado no detector
    if (/json/.test(tipo)) {
      yield [script.getAttribute('id') || 'json', tentarJson(texto)];
      continue;
    }
    const re = /([\w$]+(?:\.[\w$]+){0,4})\s*(?:=\s*|(\.push)\(\s*)(?=[{[])/g;
    let m, tentativas = 0;
    while ((m = re.exec(texto)) && tentativas++ < 200) {
      const trecho = recortar(texto, re.lastIndex);
      const dado = trecho && tentarJson(trecho);
      if (!dado) continue;
      re.lastIndex += trecho.length;
      if (m[1].endsWith('__next_f.push') || (m[2] && m[1].endsWith('__next_f'))) {
        if (typeof dado[1] === 'string') next += dado[1];
      } else yield [m[1].replace(/^(window|self|globalThis)\./, ''), dado];
    }
  }
  // Next.js (App Router): linhas "id:JSON"
  for (const linha of next.split('\n')) {
    const m = /^[0-9a-f]+:(?=[{[])/.exec(linha);
    if (m) yield ['next', tentarJson(linha.slice(m[0].length))];
  }
}

function achatar(o, prefixo = '', saida = {}, nivel = 0) {
  for (const [k, v] of Object.entries(o)) {
    if (v == null || v === '') continue;
    if (Array.isArray(v)) saida[prefixo + k] = v.map((x) => (x && typeof x === 'object' ? x.name || x.nome || x.title || x.url || JSON.stringify(x) : x)).join(' | ').slice(0, 2000);
    else if (typeof v === 'object') { if (nivel < 3) achatar(v, prefixo + k + '.', saida, nivel + 1); }
    else saida[prefixo + k] = String(v).trim();
  }
  return saida;
}

export function detectarEmbutidos(document) {
  const listas = new Map();
  let visitados = 0;
  const visitar = (v, caminho, nivel) => {
    if (!v || typeof v !== 'object' || nivel > 25 || ++visitados > 200000) return;
    if (!Array.isArray(v)) return Object.entries(v).forEach(([k, x]) => visitar(x, /^\d+$/.test(k) ? caminho : `${caminho}.${k}`, nivel + 1));
    const objetos = v.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
    if (objetos.length && objetos.length >= v.length * 0.8) {
      if (!listas.has(caminho)) listas.set(caminho, []);
      const l = listas.get(caminho);
      for (const o of objetos) if (l.length < MAX_LINHAS) l.push(o);
    }
    v.forEach((x) => visitar(x, caminho, nivel + 1));
  };
  for (const [nome, dado] of fontes(document)) visitar(dado, nome, 0);

  return [...listas].filter(([, l]) => l.length >= 3).map(([caminho, objetos]) => {
    const linhas = objetos.map((o) => achatar(o)).filter((l) => Object.keys(l).length);
    const contagem = new Map();
    for (const l of linhas) for (const k of Object.keys(l)) contagem.set(k, (contagem.get(k) || 0) + 1);
    const colunas = [...contagem].filter(([, n]) => n >= linhas.length * 0.1).map(([k]) => k).slice(0, 40);
    return {
      tipo: 'embutido', nome: 'Dados internos: ' + caminho.split('.').pop(), chave: 'json:' + caminho, colunas,
      linhas: linhas.map((l) => Object.fromEntries(colunas.map((c) => [c, l[c] ?? '']))),
      nota: Math.sqrt(Math.min(linhas.length, 60)) * Math.min(colunas.length, 8) * 4,
    };
  }).filter((c) => c.colunas.length && c.linhas.length >= 3).sort((a, b) => b.nota - a.nota).slice(0, MAX_CONJUNTOS);
}
