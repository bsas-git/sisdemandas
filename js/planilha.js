/* SisDemandas — leitura de planilha .xlsx no navegador, sem dependências. */
(function () {
  'use strict';
  const erro = m => { throw new Error(m); };
  async function abrirZip(buf) {
    const v = new DataView(buf), b = new Uint8Array(buf), td = new TextDecoder();
    let f = b.length - 22;
    while (f >= 0 && f > b.length - 65558 && v.getUint32(f, true) !== 0x06054b50) f--;
    if (f < 0 || v.getUint32(f, true) !== 0x06054b50) erro('Este arquivo não é uma planilha .xlsx válida.');
    const itens = {};
    let p = v.getUint32(f + 16, true);
    for (let i = v.getUint16(f + 10, true); i > 0; i--) {
      if (v.getUint32(p, true) !== 0x02014b50) erro('A planilha está corrompida.');
      const nn = v.getUint16(p + 28, true);
      itens[td.decode(b.subarray(p + 46, p + 46 + nn))] = { met: v.getUint16(p + 10, true), tam: v.getUint32(p + 20, true), pos: v.getUint32(p + 42, true) };
      p += 46 + nn + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return async nome => {
      const x = itens[nome];
      if (!x) return null;
      const ini = x.pos + 30 + v.getUint16(x.pos + 26, true) + v.getUint16(x.pos + 28, true), dados = b.subarray(ini, ini + x.tam);
      if (x.met !== 0 && x.met !== 8) erro('A planilha usa uma compactação não suportada.');
      const txt = x.met === 0 ? td.decode(dados) : await new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      return new DOMParser().parseFromString(txt, 'application/xml');
    };
  }
  const tags = (n, t) => [...n.getElementsByTagNameNS('*', t)];
  // Texto da célula; ignora a leitura fonética (rPh)
  const textoDe = n => tags(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const coluna = ref => [...ref.replace(/\d/g, '')].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

  /** Lê a aba pedida (ou a primeira) e devolve { aba, linhas: [[texto, …]] }. */
  window.SisPlanilha = async function (arq, abaPreferida) {
    if (arq.size > 5 * 1024 * 1024) erro('A planilha deve ter no máximo 5 MB.');
    if (!window.DecompressionStream) erro('Atualize o navegador para importar planilhas.');
    const ler = await abrirZip(await arq.arrayBuffer());
    const wb = await ler('xl/workbook.xml'), rels = await ler('xl/_rels/workbook.xml.rels');
    if (!wb || !rels) erro('Este arquivo não é uma planilha .xlsx válida.');
    const abas = tags(wb, 'sheet'), aba = abas.find(s => s.getAttribute('name').trim().toUpperCase() === abaPreferida) || abas[0];
    const id = [...aba.attributes].find(a => a.localName === 'id' && a.name.includes(':')).value;
    const alvo = tags(rels, 'Relationship').find(r => r.getAttribute('Id') === id).getAttribute('Target');
    const folha = await ler(alvo[0] === '/' ? alvo.slice(1) : 'xl/' + alvo), ss = await ler('xl/sharedStrings.xml');
    if (!folha) erro('Não foi possível ler a aba da planilha.');
    const comuns = ss ? tags(ss, 'si').map(textoDe) : [];
    const linhas = tags(folha, 'row').map(r => {
      const l = [];
      tags(r, 'c').forEach((c, i) => {
        const v = tags(c, 'v')[0], t = c.getAttribute('t'), ref = c.getAttribute('r');
        l[ref ? coluna(ref) : i] = (t === 's' ? comuns[+(v && v.textContent)] || '' : t === 'inlineStr' ? textoDe(c) : v ? v.textContent : '').trim();
      });
      return Array.from(l, x => x || '');
    });
    return { aba: aba.getAttribute('name'), linhas };
  };
})();
