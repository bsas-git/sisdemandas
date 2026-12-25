/* SisDemandas — cálculo de prazos (puro, sem DOM).
 * Datas trafegam como 'AAAA-MM-DD'. O dia do início não conta: a contagem
 * começa no dia seguinte (dias corridos) ou no dia útil seguinte (dias úteis). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SisPrazos = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DIA = 86400000;
  const FUSO = 'America/Maceio';

  function dataValida(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return false;
    const d = new Date(iso + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === iso && +iso.slice(0, 4) >= 2000 && +iso.slice(0, 4) <= 2100;
  }
  const paraMs = iso => Date.parse(iso + 'T00:00:00Z');
  const paraIso = ms => new Date(ms).toISOString().slice(0, 10);
  const somaDias = (iso, n) => paraIso(paraMs(iso) + n * DIA);
  const diffDias = (a, b) => Math.round((paraMs(b) - paraMs(a)) / DIA);

  function hojeISO(ms) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date(ms === undefined ? Date.now() : ms));
  }

  // Domingo de Páscoa (algoritmo gregoriano anônimo)
  function pascoa(ano) {
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  }

  /* Feriado: { regra: 'ANUAL', dia, mes } | { regra: 'PASCOA', deslocamento } | { regra: 'DATA', data } */
  function dataDoFeriado(f, ano) {
    if (f.regra === 'ANUAL') {
      const iso = `${ano}-${String(f.mes).padStart(2, '0')}-${String(f.dia).padStart(2, '0')}`;
      return dataValida(iso) ? iso : null;
    }
    if (f.regra === 'PASCOA') return somaDias(pascoa(ano), Number(f.deslocamento) || 0);
    if (f.regra === 'DATA') return String(f.data).slice(0, 4) === String(ano) ? f.data : null;
    return null;
  }

  function calendario(feriados) {
    const cache = new Map();
    const ativos = (feriados || []).filter(f => f.ativo !== false);
    const doAno = ano => {
      if (!cache.has(ano)) cache.set(ano, new Map(ativos.map(f => [dataDoFeriado(f, ano), f.nome]).filter(x => x[0])));
      return cache.get(ano);
    };
    const feriado = iso => doAno(+iso.slice(0, 4)).get(iso) || null;
    const util = iso => {
      const ds = new Date(paraMs(iso)).getUTCDay();
      return ds !== 0 && ds !== 6 && !feriado(iso);
    };
    return { feriado, util };
  }

  function proximoUtil(iso, cal) {
    let d = iso;
    while (!cal.util(d)) d = somaDias(d, 1);
    return d;
  }

  /** unidade: 'UTEIS' | 'CORRIDOS'. opcoes.prorrogar: corridos que caem em dia não útil vão ao útil seguinte. */
  function vencimento(inicio, qtd, unidade, cal, opcoes) {
    if (unidade === 'UTEIS') {
      let d = inicio, n = qtd;
      while (n > 0) { d = somaDias(d, 1); if (cal.util(d)) n--; }
      return d;
    }
    const d = somaDias(inicio, qtd);
    return opcoes && opcoes.prorrogar ? proximoUtil(d, cal) : d;
  }

  // Dias úteis no intervalo (a, b]
  function uteisEntre(a, b, cal) {
    let n = 0;
    for (let d = somaDias(a, 1); d <= b; d = somaDias(d, 1)) if (cal.util(d)) n++;
    return n;
  }

  /** Situação das datas. O atraso para de contar na data da realização. */
  function situacao(demanda, hoje, cal) {
    const r = (cod, x) => ({ cod, atraso: 0, atrasoUteis: 0, restam: 0, ...x });
    const { vencimento, realizadaEm } = demanda;
    if (demanda.status === 'CANCELADA') return r('CANCELADA');
    if (!vencimento) return r(realizadaEm ? 'REALIZADA' : 'SEM_PRAZO');
    const ref = realizadaEm || hoje, dias = diffDias(vencimento, ref);
    if (dias > 0) return r(realizadaEm ? 'REALIZADA_ATRASO' : 'ATRASADA', { atraso: dias, atrasoUteis: uteisEntre(vencimento, ref, cal) });
    if (realizadaEm) return r('REALIZADA');
    return r(dias === 0 ? 'VENCE_HOJE' : 'NO_PRAZO', { restam: -dias });
  }

  return { FUSO, dataValida, somaDias, diffDias, hojeISO, pascoa, dataDoFeriado, calendario, proximoUtil, vencimento, uteisEntre, situacao };
});
