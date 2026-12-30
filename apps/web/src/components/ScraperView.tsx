import React, { useState } from 'react';
import { Check, Copy, Download, Search, Table2 } from 'lucide-react';

interface Conjunto {
  nome: string;
  tipo: string;
  chave: string;
  colunas: string[];
  total: number;
  origem?: string;
  previa: Record<string, string | number>[];
}

interface Resultado {
  url: string;
  titulo: string;
  poucoConteudo: boolean;
  iframes: { achados: number; lidos: number };
  conjuntos: Conjunto[];
}

interface LinhaLog {
  ms: number;
  nivel: 'info' | 'aviso' | 'erro';
  texto: string;
}

type Ordem = 'tipo' | 'maior' | 'menor' | 'nome';

// Mesma ordenação de api/_raspador/arquivos.js, para a tela não precisar raspar de novo.
function ordenar(linhas: Conjunto['previa'], ordem: Ordem) {
  const texto = (campo: string) => (a: Conjunto['previa'][number], b: Conjunto['previa'][number]) => String(a[campo]).localeCompare(String(b[campo]), 'pt-BR');
  const tamanho = (sinal: number) => (a: Conjunto['previa'][number], b: Conjunto['previa'][number]) =>
    a.bytes === '' || b.bytes === '' ? Number(a.bytes === '') - Number(b.bytes === '') : sinal * (Number(a.bytes) - Number(b.bytes));
  const regras = {
    tipo: [texto('tipo'), tamanho(-1)],
    maior: [tamanho(-1)],
    menor: [tamanho(1)],
    nome: [texto('nome')],
  }[ordem];
  return [...linhas].sort((a, b) => regras.reduce((r, f) => r || f(a, b), 0));
}

function montarLink(url: string, conjunto: Conjunto, colunas: string[], formato: 'json' | 'csv', ordem: Ordem) {
  const q = new URLSearchParams({ url, conjunto: conjunto.chave, formato });
  if (conjunto.tipo === 'arquivos') q.set('ordem', ordem);
  if (colunas.length < conjunto.colunas.length) colunas.forEach((c) => q.append('coluna', c));
  return `${window.location.origin}/api/raspar?${q}`;
}

const LinhaLink: React.FC<{ rotulo: string; url: string; arquivo: string }> = ({ rotulo, url, arquivo }) => {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    await navigator.clipboard.writeText(url);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1500);
  };
  return (
    <div className="row" style={{ flexWrap: 'nowrap' }}>
      <span className="pill pill-cyan">{rotulo}</span>
      <input className="input mono" style={{ flex: 1, minWidth: 0 }} readOnly value={url} aria-label={`Link ${rotulo}`} onFocus={(e) => e.target.select()} />
      <button className="btn btn-sm" onClick={() => void copiar()}>
        {copiado ? <Check size={12} /> : <Copy size={12} />} {copiado ? 'Copiado' : 'Copiar'}
      </button>
      <a className="btn btn-sm" href={url} download={arquivo} style={{ textDecoration: 'none' }}>
        <Download size={12} /> Baixar
      </a>
    </div>
  );
};

export const ScraperView: React.FC = () => {
  const [link, setLink] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [log, setLog] = useState<LinhaLog[]>([]);
  const [chave, setChave] = useState('');
  const [ocultas, setOcultas] = useState<string[]>([]);
  const [ordem, setOrdem] = useState<Ordem>('tipo');

  const analisar = async (e: React.FormEvent) => {
    e.preventDefault();
    setCarregando(true);
    setErro('');
    setResultado(null);
    setLog([]);
    try {
      const res = await fetch(`/api/raspar?${new URLSearchParams({ url: link.trim() })}`);
      const dado = await res.json();
      setLog(dado.log ?? []);
      if (!res.ok) throw new Error(dado.erro);
      setResultado(dado);
      setChave(dado.conjuntos[0]?.chave ?? '');
      setOcultas([]);
    } catch (err) {
      setErro(err instanceof Error && !(err instanceof SyntaxError) && err.message ? err.message : 'Não consegui analisar esse site.');
    } finally {
      setCarregando(false);
    }
  };

  const atual = resultado?.conjuntos.find((c) => c.chave === chave);
  const linhas = atual?.tipo === 'arquivos' ? ordenar(atual.previa, ordem) : atual?.previa ?? [];
  const colunas = atual?.colunas.filter((c) => !ocultas.includes(c)) ?? [];

  return (
    <div className="col" style={{ gap: 14 }}>
      <form className="card col" onSubmit={(e) => void analisar(e)}>
        <strong>Cole o link de um site para ver o que dá para extrair</strong>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 0, fontSize: 14 }}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://site.com/produtos"
            aria-label="Link do site"
            required
          />
          <button className="btn btn-primary" disabled={carregando}>
            <Search size={14} /> {carregando ? 'Analisando…' : 'Analisar'}
          </button>
        </div>
      </form>

      {erro && <div className="card" role="alert" style={{ color: '#fca5a5' }}>{erro}</div>}

      {carregando && <div className="card muted" role="status">Lendo a página, os iframes e os arquivos. Pode levar até meio minuto em sites grandes.</div>}

      {resultado && resultado.iframes.achados > 0 && (
        <div className="muted" role="status">Iframes lidos: {resultado.iframes.lidos} de {resultado.iframes.achados}</div>
      )}

      {log.length > 0 && (
        <details className="card" open={!!erro}>
          <summary style={{ cursor: 'pointer', fontSize: 13 }}>
            Log ({log.length}){log.some((l) => l.nivel !== 'info') && <span style={{ color: 'var(--amber)' }}> com avisos</span>}
          </summary>
          <div className="mono" style={{ marginTop: 8, fontSize: 12, maxHeight: 220, overflow: 'auto', overflowWrap: 'anywhere' }}>
            {log.map((l, i) => (
              <div key={i} style={{ color: l.nivel === 'erro' ? '#fca5a5' : l.nivel === 'aviso' ? 'var(--amber)' : 'var(--text-soft)' }}>
                {(l.ms / 1000).toFixed(2)}s {l.texto}
              </div>
            ))}
          </div>
        </details>
      )}

      {resultado?.poucoConteudo && (
        <div className="card" role="status" style={{ color: 'var(--amber)' }}>
          Não achei listas nem tabelas. O site pode carregar os dados por JavaScript ou exigir login, e isso não aparece por aqui.
        </div>
      )}

      {resultado && atual && (
        <div style={{ display: 'grid', gridTemplateColumns: '240px minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
          <div className="col">
            {resultado.conjuntos.map((c) => (
              <button
                key={c.chave}
                className={`btn ${c.chave === chave ? 'btn-active' : ''}`}
                style={{ justifyContent: 'space-between', textAlign: 'left' }}
                aria-pressed={c.chave === chave}
                onClick={() => { setChave(c.chave); setOcultas([]); }}
              >
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  {c.nome}
                  {c.origem && <small className="muted" style={{ display: 'block', fontSize: 10.5 }}>iframe: {c.origem}</small>}
                </span>
                <span className="mono">{c.total}</span>
              </button>
            ))}
          </div>

          <div className="card col" style={{ gap: 12, minWidth: 0 }}>
            <div>
              <strong><Table2 size={14} /> {atual.nome}</strong>
              <div className="muted">{resultado.titulo || resultado.url}</div>
            </div>
            <div className="row">
              {atual.colunas.map((c) => (
                <label key={c} className="row" style={{ gap: 4, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={!ocultas.includes(c)}
                    onChange={() => setOcultas((o) => (o.includes(c) ? o.filter((x) => x !== c) : [...o, c]))}
                  />
                  {c}
                </label>
              ))}
            </div>
            {atual.tipo === 'arquivos' && (
              <label className="row" style={{ fontSize: 12 }}>
                Ordenar por
                <select className="select" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>
                  <option value="tipo">Tipo, depois tamanho</option>
                  <option value="maior">Maior tamanho</option>
                  <option value="menor">Menor tamanho</option>
                  <option value="nome">Nome</option>
                </select>
              </label>
            )}
            {atual.tipo === 'arquivos' && linhas.some((l) => l.bytes === '') && (
              <div className="muted">
                {linhas.filter((l) => l.bytes === '').length} sem tamanho: o site não informou, recusou, ou a página tem arquivos demais para medir todos. Ficam no fim da ordem.
              </div>
            )}
            {colunas.length === 0 ? (
              <div className="muted">Marque pelo menos uma coluna.</div>
            ) : (
              <>
                <div style={{ overflow: 'auto', maxHeight: 460 }}>
                  <table className="esports-table">
                    <thead><tr>{colunas.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                    <tbody>
                      {linhas.map((l, i) => (
                        <tr key={i}>
                          {colunas.map((c) => (
                            <td key={c} title={String(l[c] ?? '')} style={{ maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l[c]}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {atual.total > atual.previa.length && (
                  <div className="muted">Mostrando {atual.previa.length} de {atual.total}. O link traz todas.</div>
                )}
                <LinhaLink rotulo="JSON" url={montarLink(resultado.url, atual, colunas, 'json', ordem)} arquivo="dados.json" />
                <LinhaLink rotulo="CSV" url={montarLink(resultado.url, atual, colunas, 'csv', ordem)} arquivo="dados.csv" />
                <div className="muted">O link busca o site de novo a cada acesso, então os dados vêm sempre atuais.</div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
