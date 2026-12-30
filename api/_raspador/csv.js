// Gera o CSV do link e dos downloads.
function celula(valor) {
  let s = valor == null ? '' : String(valor);
  // Impede que um texto vindo do site seja executado como fórmula no Excel.
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().,-]+$/.test(s))) s = "'" + s;
  return /[",;\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function paraCsv(colunas, linhas) {
  const saida = [colunas, ...linhas.map((l) => colunas.map((c) => l[c]))];
  return '\ufeff' + saida.map((l) => l.map(celula).join(',')).join('\r\n');
}
