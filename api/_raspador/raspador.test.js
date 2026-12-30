import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { detectar } from './detector.js';
import { ipPublico, validarUrl } from './buscar.js';
import { paraCsv } from './csv.js';
import { detectarEmbutidos } from './embutidos.js';
import { ordenar, urlsDoDocumento, urlsDoTexto } from './arquivos.js';

const ler = (corpo) => detectar(parseHTML(`<!doctype html><html><head><title>T</title></head><body>${corpo}</body></html>`).document, 'https://loja.test/lista/');

describe('raspador', () => {
  it('acha cards de produto com título, preço, link e imagem', () => {
    const card = (n) => `<li class="card"><a href="../p/${n}"><img src="/i/${n}.jpg"></a><h3>Produto ${n}</h3><p><span>R$</span> <span>${n}9,90</span></p><button>Comprar</button></li>`;
    const [c] = ler(`<ul>${[1, 2, 3, 4].map(card).join('')}</ul>`).conjuntos;
    expect(c.linhas).toHaveLength(4);
    expect(c.linhas[0]).toEqual({ link: 'https://loja.test/p/1', imagem: 'https://loja.test/i/1.jpg', titulo: 'Produto 1', preco: 'R$ 19,90' });
  });

  it('lê tabela respeitando rowspan', () => {
    const [t] = ler('<table><tr><th>Time</th><th>Jogador</th></tr><tr><td rowspan="2">A</td><td>Ryu</td></tr><tr><td>Ken</td></tr></table>').conjuntos;
    expect(t.linhas).toEqual([{ Time: 'A', Jogador: 'Ryu' }, { Time: 'A', Jogador: 'Ken' }]);
  });

  it('lista iframes com o player no topo e o anúncio por último', () => {
    const [c] = ler('<iframe src="/ad1.html" height="90"></iframe><iframe src="//site.test/embed/1.html" allowfullscreen></iframe><iframe src="about:blank"></iframe>').conjuntos;
    expect(c.chave).toBe('iframes');
    expect(c.linhas.map((l) => [l.conteudo, l.link])).toEqual([['player', 'https://site.test/embed/1.html'], ['anuncio', 'https://loja.test/ad1.html']]);
  });

  it('bloqueia endereços internos', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1']) expect(ipPublico(ip), ip).toBe(false);
    expect(ipPublico('8.8.8.8')).toBe(true);
    for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'file:///etc/passwd', 'http://site.com:22/']) expect(() => validarUrl(u), u).toThrow();
  });

  it('neutraliza fórmulas no CSV', () => {
    expect(paraCsv(['a'], [{ a: '=1+1' }, { a: '-5,2' }])).toBe('\ufeffa\r\n\'=1+1\r\n"-5,2"');
  });

  it('acha listas em JSON dentro de scripts', () => {
    const { document } = parseHTML(`<html><body><script>var data = [{"nome":"a}","p":{"v":1}},{"nome":"b","p":{"v":2}},{"nome":"c","p":{"v":3}}]; f();</script>
      <script id="__NEXT_DATA__" type="application/json">{"props":{"itens":[{"id":1},{"id":2},{"id":3}]}}</script></body></html>`);
    const achados = detectarEmbutidos(document);
    expect(achados.find((c) => c.chave === 'json:data').linhas[0]).toEqual({ nome: 'a}', 'p.v': '1' });
    expect(achados.find((c) => c.chave === 'json:__NEXT_DATA__.props.itens').linhas).toHaveLength(3);
  });

  it('acha arquivos no HTML e em textos', () => {
    const { document } = parseHTML('<html><body><img srcset="/a.png 1x, /b.png 2x"><a href="doc.pdf">x</a><video src="/v"></video></body></html>');
    expect(urlsDoDocumento(document, 'https://x.test/p/').map((a) => a.url)).toEqual(['https://x.test/a.png', 'https://x.test/b.png', 'https://x.test/v', 'https://x.test/p/doc.pdf']);
    expect(urlsDoTexto('load("https:\\/\\/cdn.test\\/m.glb");u="/s.mp3?v=1";import"lib.js";x="m/r.glb";import"a/b.js"', 'https://x.test/')).toEqual(['https://cdn.test/m.glb', 'https://x.test/s.mp3?v=1', 'https://x.test/m/r.glb']);
  });

  it('ordena por tipo e tamanho, com desconhecidos no fim', () => {
    const l = [{ nome: 'a', tipo: 'video', bytes: 5 }, { nome: 'b', tipo: 'imagem', bytes: '' }, { nome: 'c', tipo: 'imagem', bytes: 1 }, { nome: 'd', tipo: 'imagem', bytes: 9 }];
    const nomes = (o) => ordenar(l, o).map((x) => x.nome).join('');
    expect([nomes('tipo'), nomes('maior'), nomes('menor')]).toEqual(['dcba', 'dacb', 'cadb']);
  });
});
