/* SisDemandas — relatórios (atrasos, serviços realizados e desempenho por usuário) e ficha da demanda, preparados para impressora laser monocromática. */
(function () {
  'use strict';
  const App = window.App, SRV = window.SisService, SEC = window.SisSecurity, PRZ = window.SisPrazos;
  const { h, $, pintar, C, op, ops, campo, br, plural } = App;
  const RELS = { atrasos: ['Atrasos', 'fa-triangle-exclamation'], realizados: ['Serviços realizados', 'fa-circle-check'], desempenho: ['Desempenho por usuário', 'fa-users'] };
  const COMUM = { mes: '', de: '', ate: '', natureza: '', tipo: '', setor: '', resp: '', regional: '', municipio: '', pasta: '', uc: '' };
  const PADRAO = {
    atrasos: () => ({ ...COMUM, sit: 'ATRASADAS', min: '1', grupo: 'setor', cobranca: true }),
    realizados: () => comMes({ ...COMUM, motivo: '', pontual: '', grupo: 'motivo' }, App.R.hoje.slice(0, 7)),
    desempenho: () => comMes({ ...COMUM, detalhe: false }, App.R.hoje.slice(0, 7))
  };
  let rel = 'atrasos', F = null;
  const guardados = {};
  const SITS = { ATRASADAS: 'Em atraso (em aberto)', CONCLUIDAS_ATRASO: 'Realizadas com atraso', TODAS_ATRASO: 'Todas com atraso', A_VENCER: 'A vencer nos próximos dias', SEM_PRAZO: 'Sem prazo informado' };
  const PONTUAL = { SIM: 'No prazo', NAO: 'Com atraso', SEM: 'Sem prazo informado' };
  const GRUPOS = { motivo: 'Motivo', mes: 'Mês da realização', setor: 'Setor', regional: 'Regional', municipio: 'Município', pasta: 'Pasta', tipo: 'Tipo de demanda', resp: 'Responsável', natureza: 'Natureza', nenhum: 'Sem agrupar' };
  const ordem = l => l.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const grupos = () => { const g = { ...GRUPOS }; if (!App.internas()) delete g.natureza; if (rel === 'atrasos') { delete g.motivo; delete g.mes; } return g; };
  const NAT = { INTERNA: 'Interna', EXTERNA: 'Externa' };

  // ------------------------------------------------------------------ mês e período
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const nomeMes = m => `${MESES[+m.slice(5, 7) - 1]} de ${m.slice(0, 4)}`;
  const fimDoMes = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
  function comMes(f, m) { return Object.assign(f, m ? { mes: m, de: m + '-01', ate: fimDoMes(m) } : { mes: '', de: '', ate: '' }); }
  /** Reconhece quando as datas digitadas formam um mês inteiro. '-' indica outro período. */
  const mesDe = f => (!f.de && !f.ate ? '' : f.de && f.de.endsWith('-01') && f.ate === fimDoMes(f.de.slice(0, 7)) ? f.de.slice(0, 7) : '-');
  const dataRef = d => (rel === 'atrasos' ? d.vencimento : SRV.realizada(d) ? d.realizadaEm : '');
  function opcoesMes() {
    const ms = new Set([App.R.hoje.slice(0, 7), ...App.R.demandas.map(d => dataRef(d).slice(0, 7)).filter(Boolean)]);
    if (/^\d/.test(F.mes)) ms.add(F.mes);
    return h`${op('', 'Todos os meses', F.mes)}${F.mes === '-' ? op('-', 'Período informado', F.mes) : ''}${[...ms].sort().reverse().map(m => op(m, nomeMes(m), F.mes))}`;
  }
  const periodoTxt = () => (F.mes && F.mes !== '-' ? nomeMes(F.mes) : F.de || F.ate ? `${F.de ? 'de ' + br(F.de) : ''} ${F.ate ? 'até ' + br(F.ate) : ''}`.trim() : '');
  const invertido = () => Boolean(F.de && F.ate && F.de > F.ate);

  // ------------------------------------------------------------------ seleção das demandas
  function passaComum(d) {
    if (F.natureza && d.natureza !== F.natureza) return false;
    if (F.tipo && d.tipoId !== F.tipo) return false;
    if (F.regional && App.regional(d) !== F.regional) return false;
    if ((F.municipio && d.municipioId !== F.municipio) || (F.pasta && d.pastaId !== F.pasta)) return false;
    return !F.uc || SRV.semAcento(App.refsTxt(d)).includes(SRV.semAcento(F.uc));
  }
  const passaSetorResp = d => (!F.setor || d.setorId === F.setor) && (!F.resp || (F.resp === '-' ? !d.responsavelId : d.responsavelId === F.resp));
  function linhas() {
    const R = App.R;
    const ls = R.demandas.filter(d => passaComum(d) && passaSetorResp(d)).map(d => ({ d, s: App.sit(d) }));
    if (rel === 'realizados') {
      return ls.filter(({ d, s }) => {
        if (!SRV.realizada(d) || !SRV.noPeriodo(d.realizadaEm, F.de, F.ate)) return false;
        if (F.motivo && (F.motivo === '-' ? d.motivoId : d.motivoId !== F.motivo)) return false;
        return !F.pontual || (F.pontual === 'SEM' ? !d.vencimento : Boolean(d.vencimento) && (F.pontual === 'NAO') === s.atraso > 0);
      }).map(x => ({ ...x, dias: PRZ.diffDias(x.d.pedidoEm, x.d.realizadaEm) })).sort((a, b) => b.d.realizadaEm.localeCompare(a.d.realizadaEm) || a.d.codigo.localeCompare(b.d.codigo));
    }
    return ls.filter(({ d, s }) => {
      if (F.sit === 'ATRASADAS' && s.cod !== 'ATRASADA') return false;
      if (F.sit === 'CONCLUIDAS_ATRASO' && s.cod !== 'REALIZADA_ATRASO') return false;
      if (F.sit === 'TODAS_ATRASO' && !['ATRASADA', 'REALIZADA_ATRASO'].includes(s.cod)) return false;
      if (F.sit === 'A_VENCER' && !(['NO_PRAZO', 'VENCE_HOJE'].includes(s.cod) && s.restam <= R.config.diasAviso)) return false;
      if (F.sit === 'SEM_PRAZO') return s.cod === 'SEM_PRAZO';
      if (comAtraso() && s.atraso < (Number(F.min) || 1)) return false;
      return SRV.noPeriodo(d.vencimento, F.de, F.ate);
    }).map(x => { const c = x.d.historico.filter(i => i.tipo === 'COBRANCA'); return { ...x, cobs: c, ult: c.sort((a, b) => (a.data < b.data ? -1 : 1)).at(-1) }; })
      .sort((a, b) => b.s.atraso - a.s.atraso || App.porPrazo(a.d, b.d));
  }
  /** Uma linha por usuário: todos os ativos do setor escolhido e quem mais tiver movimento. */
  function usuarios() {
    const R = App.R, m = SRV.desempenho(R.demandas.filter(passaComum), R.hoje, App.cal, F.de, F.ate), zero = id => ({ id, feitas: [], pendentes: [], comPrazo: 0, noPrazo: 0, comAtraso: 0, atrasadas: 0, dias: 0, cobrancas: 0 });
    const ls = R.usuarios.filter(u => m.has(u.id) || (u.ativo && u.perfil !== 'consulta')).map(u => ({ u, ...(m.get(u.id) || zero(u.id)) }));
    [...m.values()].filter(l => !R.usuarios.some(u => u.id === l.id)).forEach(l => ls.push({ u: null, ...l }));
    return ls.filter(l => (!F.setor || (l.u && l.u.setorId === F.setor)) && (!F.resp || (F.resp === '-' ? !l.id : l.id === F.resp)))
      .sort((a, b) => b.feitas.length - a.feitas.length || b.pendentes.length - a.pendentes.length || nomeU(a).localeCompare(nomeU(b), 'pt-BR'));
  }
  const nomeU = l => (l.u ? l.u.nome : l.id ? 'Usuário excluído' : 'Sem responsável');
  const pct = (n, t) => (t ? Math.round((n / t) * 100) + '%' : '—');
  const soma = (ls, k) => ls.reduce((a, l) => a + l[k], 0);
  const totais = ls => ({ feitas: ls.reduce((a, l) => a + l.feitas.length, 0), pendentes: ls.reduce((a, l) => a + l.pendentes.length, 0), comPrazo: soma(ls, 'comPrazo'), noPrazo: soma(ls, 'noPrazo'), comAtraso: soma(ls, 'comAtraso'), atrasadas: soma(ls, 'atrasadas'), dias: soma(ls, 'dias'), cobrancas: soma(ls, 'cobrancas') });
  const num = n => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const mediaDias = l => { const n = Array.isArray(l.feitas) ? l.feitas.length : l.feitas; return n ? num(l.dias / n) : '—'; };

  const motivoTxt = d => App.nomeMotivo(d) || (App.aberta(d) ? 'Ainda não encerrada' : 'Sem motivo informado');
  const chaveGrupo = d => ({ motivo: () => motivoTxt(d), mes: () => d.realizadaEm.slice(0, 7), setor: () => App.nomeSetor(d.setorId), regional: () => App.regional(d), municipio: () => App.nomeMunicipio(d.municipioId), pasta: () => App.nomePasta(d.pastaId), tipo: () => App.nomeTipo(d.tipoId), resp: () => (d.responsavelId ? App.nomeUsuario(d.responsavelId) : 'Sem responsável'), natureza: () => NAT[d.natureza], nenhum: () => '' }[F.grupo]());
  function agrupar(ls) {
    const m = new Map();
    ls.forEach(l => { const k = chaveGrupo(l.d); m.has(k) ? m.get(k).push(l) : m.set(k, [l]); });
    return [...m].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')).map(([k, xs]) => [F.grupo === 'mes' ? nomeMes(k) : k, xs]);
  }
  const media = ls => num(ls.length ? ls.reduce((a, l) => a + l.s.atraso, 0) / ls.length : 0);
  const mediaTempo = ls => num(ls.length ? ls.reduce((a, l) => a + l.dias, 0) / ls.length : 0);
  function descFiltros() {
    const p = [], per = periodoTxt();
    if (rel === 'atrasos') {
      p.push(SITS[F.sit] + (F.sit === 'A_VENCER' ? ` (${App.R.config.diasAviso})` : ''));
      if (per && F.sit !== 'SEM_PRAZO') p.push('prazo ' + (F.mes === '-' ? '' : 'em ') + per);
    } else p.push(per ? 'realização ' + (F.mes === '-' ? '' : 'em ') + per : 'todo o período');
    if (F.natureza) p.push('natureza ' + NAT[F.natureza].toLowerCase());
    if (F.tipo) p.push('tipo ' + App.nomeTipo(F.tipo));
    if (F.setor) p.push('setor ' + App.nomeSetor(F.setor));
    if (F.resp) p.push(F.resp === '-' ? 'sem responsável' : (rel === 'desempenho' ? 'usuário ' : 'responsável ') + App.nomeUsuario(F.resp));
    if (F.motivo) p.push(F.motivo === '-' ? 'sem motivo informado' : 'motivo ' + App.nomeMotivo({ motivoId: F.motivo }));
    if (F.pontual) p.push(PONTUAL[F.pontual].toLowerCase());
    if (F.regional) p.push(F.regional === 'Sem regional' ? 'sem regional' : 'regional ' + F.regional);
    if (F.municipio) p.push('município ' + App.nomeMunicipio(F.municipio));
    if (F.pasta) p.push('pasta ' + App.nomePasta(F.pasta));
    if (F.uc) p.push(`referência "${F.uc}"`);
    if (rel === 'atrasos' && Number(F.min) > 1 && comAtraso()) p.push(`atraso mínimo de ${F.min} dias`);
    return p.join('; ');
  }
  const ucsTxt = d => App.refsTxt(d);
  const tipoTxt = d => App.nomeTipo(d.tipoId) + (App.internas() || d.natureza === 'INTERNA' ? `, ${NAT[d.natureza].toLowerCase()}` : '');
  const vencer = () => F.sit === 'A_VENCER', comAtraso = () => !['A_VENCER', 'SEM_PRAZO'].includes(F.sit);
  const atrasoTxt = s => (vencer() ? (s.restam === 0 ? 'vence hoje' : `faltam ${s.restam}`) : `${s.atraso}`);
  const pontualTxt = ({ d, s }) => (!d.vencimento ? 'Sem prazo' : s.atraso ? `${plural(s.atraso, 'dia', 'dias')} de atraso` : 'No prazo');
  const pendTxt = s => (s.cod === 'ATRASADA' ? `${plural(s.atraso, 'dia', 'dias')} em atraso` : s.cod === 'SEM_PRAZO' ? 'Sem prazo' : s.restam ? (s.restam === 1 ? 'Falta 1 dia' : `Faltam ${s.restam} dias`) : 'Vence hoje');

  // ------------------------------------------------------------------ tela
  App.telas.relatorio = function () {
    if (rel === 'desempenho' && !App.pode('desempenho')) rel = 'atrasos';
    F = guardados[rel] = guardados[rel] || PADRAO[rel]();
    if (!App.internas()) { F.natureza = ''; if (F.grupo === 'natureza') F.grupo = 'setor'; }
    const R = App.R, us = ordem(R.usuarios), at = rel === 'atrasos', re = rel === 'realizados', semPrazo = at && F.sit === 'SEM_PRAZO';
    const cp = (rot, nome, o) => campo(rot, nome, { ...o, muda: 'filtroRel' });
    const marca = (nome, id, txt) => h`<label class="flex items-end gap-2 text-xs text-slate-700 pb-3"><input type="checkbox" name="${nome}" id="${id}" data-m="filtroRel" ${F[nome] ? h`checked` : ''} /> ${txt}</label>`;
    const dataTxt = at ? 'Prazo' : 'Realização';
    pintar('conteudo', h`<div class="space-y-5">
      <div class="flex flex-wrap gap-2 ${C.cartao} p-2">${Object.entries(RELS).filter(([k]) => k !== 'desempenho' || App.pode('desempenho')).map(([k, [t, ic]]) => h`<button type="button" data-a="trocarRel" data-k="${k}" ${k === rel ? h`aria-current="true"` : ''} class="px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${k === rel ? 'bg-brand text-white' : 'text-slate-700 hover:bg-slate-100'}"><i class="fa-solid ${ic}"></i>${t}</button>`)}</div>
      <form id="f-rel" class="${C.cartao} p-5 space-y-4"><div class="grid grid-cols-2 md:grid-cols-4 gap-4">
        ${at ? cp('Situação', 'sit', { opcoes: ops(SITS, F.sit), id: 'r-sit' }) : ''}
        ${cp(at ? 'Mês do prazo' : 'Mês da realização', 'mes', { opcoes: opcoesMes(), id: 'r-mes', travado: semPrazo })}
        ${cp(`${dataTxt} de`, 'de', { tipo: 'date', valor: F.de, id: 'r-de', travado: semPrazo })}${cp(`${dataTxt} até`, 'ate', { tipo: 'date', valor: F.ate, id: 'r-ate', travado: semPrazo })}
        ${at ? cp('Atraso mínimo (dias)', 'min', { tipo: 'number', valor: F.min, min: 1, id: 'r-min', travado: !comAtraso() }) : ''}
        ${re ? h`${cp('Motivo', 'motivo', { opcoes: [op('', 'Todos', F.motivo), ...R.motivos.map(t => op(t.id, t.descricao, F.motivo)), op('-', 'Sem motivo informado', F.motivo)], id: 'r-motivo' })}${cp('Cumprimento do prazo', 'pontual', { opcoes: [op('', 'Todos', F.pontual), ...ops(PONTUAL, F.pontual)], id: 'r-pontual' })}` : ''}
        ${cp('Regional', 'regional', { opcoes: [op('', 'Todas', F.regional), ...App.regionais().map(r => op(r, r, F.regional))], id: 'r-reg' })}
        ${cp('Município', 'municipio', { opcoes: [op('', 'Todos', F.municipio), ...App.municipiosDe(F.regional).map(t => op(t.id, t.nome, F.municipio))], id: 'r-mun' })}
        ${cp('Pasta', 'pasta', { opcoes: [op('', 'Todas', F.pasta), ...ordem(R.pastas).map(t => op(t.id, t.nome, F.pasta))], id: 'r-pasta' })}
        ${App.internas() ? cp('Natureza', 'natureza', { opcoes: [op('', 'Todas', F.natureza), ...ops(NAT, F.natureza)], id: 'r-nat' }) : ''}
        ${cp('Tipo', 'tipo', { opcoes: [op('', 'Todos', F.tipo), ...App.tiposVisiveis().map(t => op(t.id, t.nome, F.tipo))], id: 'r-tipo' })}
        ${cp(at || re ? 'Setor' : 'Setor do usuário', 'setor', { opcoes: [op('', 'Todos', F.setor), ...R.setores.map(t => op(t.id, t.nome, F.setor))], id: 'r-setor' })}
        ${cp(at || re ? 'Responsável' : 'Usuário', 'resp', { opcoes: [op('', 'Todos', F.resp), op('-', 'Sem responsável', F.resp), ...us.map(t => op(t.id, t.nome, F.resp))], id: 'r-resp' })}
        ${cp('Outras referências', 'uc', { valor: F.uc, dica: 'Descrição ou valor', id: 'r-uc' })}
        ${at || re ? cp('Agrupar por', 'grupo', { opcoes: ops(grupos(), F.grupo), id: 'r-grupo' }) : ''}
        ${at ? marca('cobranca', 'r-cob', 'Incluir texto da última cobrança') : re ? '' : marca('detalhe', 'r-det', 'Listar as demandas de cada usuário')}
      </div><div class="flex flex-wrap justify-end gap-2 pt-4 border-t border-slate-100">
        <button type="button" data-a="limparRel" class="${C.sec}">Limpar filtros</button>
        <button type="button" data-a="csvRel" class="${C.ok}"><i class="fa-solid fa-download"></i> Exportar CSV</button>
        <button type="button" data-a="imprimirRel" class="${C.pri}"><i class="fa-solid fa-print"></i> Imprimir ou salvar PDF</button></div></form>
      <div id="rel-res" class="space-y-5"></div></div>`);
    resultado();
  };
  const kpi = (r, v, s, cor) => h`<div class="${C.cartao} p-4"><div class="text-[10px] font-bold uppercase text-slate-500">${r}</div><div class="text-xl font-extrabold ${cor || 'text-slate-900'} mt-1">${v}</div><div class="text-[11px] text-slate-500 mt-0.5">${s}</div></div>`;
  const quadro = (cab, corpo) => h`<div class="${C.cartao} overflow-x-auto"><table class="w-full text-left text-xs"><thead class="${C.thead}"><tr>${cab.map(t => h`<th scope="col" class="${C.th}">${t}</th>`)}</tr></thead>${corpo}</table></div>`;
  const grupoTela = (n, g, ex) => h`<tr class="bg-slate-50"><th scope="colgroup" colspan="${n}" class="p-3 text-left font-extrabold text-slate-800">${g} <span class="font-semibold text-slate-500">(${ex})</span></th></tr>`;
  const codTela = d => h`<td class="p-3"><button type="button" data-a="abrir" data-id="${d.id}" class="font-mono font-bold text-brand hover:underline whitespace-nowrap">${d.codigo}</button></td>`;
  const demTela = (d, ex) => h`<td class="p-3 min-w-[240px]"><strong>${tipoTxt(d)}</strong><div class="text-slate-700">${App.trecho(d, 120)}</div><div class="text-slate-500">${App.local(d)}${ucsTxt(d) ? ' · ' + ucsTxt(d) : ''}</div>${ex || ''}</td>`;
  const respTela = d => h`<td class="p-3">${App.nomeSetor(d.setorId)}<div class="text-slate-500">${d.responsavelId ? App.nomeUsuario(d.responsavelId) : 'Sem responsável'}</div></td>`;
  const nada = () => App.vazio(invertido() ? 'A data inicial é maior que a final. Confira o período.' : 'Nenhuma demanda atende a estes filtros.');
  function resultado() { pintar('rel-res', { atrasos: telaAtrasos, realizados: telaRealizados, desempenho: telaDesempenho }[rel]()); }
  function telaAtrasos() {
    const ls = linhas();
    return h`<div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      ${kpi('Demandas no relatório', ls.length, SITS[F.sit])}
      ${vencer() ? kpi('Vencem hoje', ls.filter(l => l.s.restam === 0).length, 'Prazo termina hoje', 'text-amber-800') : !comAtraso() ? kpi('Pedido mais antigo', ls.length ? br(ls.map(l => l.d.pedidoEm).sort()[0]) : '—', 'data do pedido') : kpi('Atraso médio', media(ls), 'dias corridos', 'text-rose-700')}
      ${!comAtraso() ? kpi('Sem responsável', ls.filter(l => !l.d.responsavelId).length, 'a definir') : kpi('Maior atraso', ls.length ? ls[0].s.atraso : 0, 'dias corridos', 'text-rose-700')}
      ${kpi('Sem nenhuma cobrança', ls.filter(l => !l.cobs.length).length, 'nenhum contato registrado', 'text-amber-800')}</div>
      ${ls.length ? quadro(['Código', 'Demanda', 'Setor e responsável', 'Pedido', 'Prazo', 'Realização', vencer() ? 'Restam' : 'Atraso', 'Cobranças', 'Status'], agrupar(ls).map(([g, xs]) => h`<tbody class="divide-y divide-slate-100">${g ? grupoTela(9, g, plural(xs.length, 'demanda', 'demandas') + (comAtraso() ? `, média de ${media(xs)} dias` : '')) : ''}
        ${xs.map(({ d, s, cobs, ult }) => h`<tr class="align-top">${codTela(d)}${demTela(d, F.cobranca && ult ? h`<div class="text-slate-600 mt-1">Última cobrança: ${ult.texto}</div>` : '')}${respTela(d)}<td class="p-3">${br(d.pedidoEm)}</td><td class="p-3">${br(d.vencimento)}</td><td class="p-3">${br(d.realizadaEm)}</td>
        <td class="p-3 font-extrabold whitespace-nowrap ${comAtraso() ? 'text-rose-700' : ''}">${vencer() ? atrasoTxt(s) : !comAtraso() ? '—' : h`${plural(s.atraso, 'dia', 'dias')}<div class="font-normal text-slate-500">${plural(s.atrasoUteis, 'útil', 'úteis')}</div>`}</td>
        <td class="p-3 whitespace-nowrap">${cobs.length}${ult ? h`<div class="text-slate-500">${br(ult.data)}</div>` : ''}</td><td class="p-3 font-semibold">${SRV.STATUS[d.status]}${d.motivoId ? h`<div class="font-normal text-slate-500">${App.nomeMotivo(d)}</div>` : ''}</td></tr>`)}</tbody>`)) : nada()}`;
  }
  const porMotivo = ls => { const m = {}; ls.forEach(({ d }) => { const k = motivoTxt(d); m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join(' · '); };
  function telaRealizados() {
    const ls = linhas(), cp = ls.filter(l => l.d.vencimento), at = cp.filter(l => l.s.atraso);
    return h`<div class="grid grid-cols-2 lg:grid-cols-4 gap-4">${kpi('Serviços realizados', ls.length, periodoTxt() || 'todo o período')}${kpi('No prazo', pct(cp.length - at.length, cp.length), `${cp.length - at.length} de ${cp.length} com prazo informado`, 'text-emerald-800')}${kpi('Com atraso', at.length, 'realizados depois do prazo', 'text-rose-700')}${kpi('Tempo médio', ls.length ? mediaTempo(ls) : '—', 'dias do pedido à realização')}</div>
      ${ls.length ? h`<p class="text-xs text-slate-600"><strong>Por motivo:</strong> ${porMotivo(ls)}</p>${quadro(['Código', 'Demanda', 'Setor e responsável', 'Pedido', 'Prazo', 'Realização', 'Tempo', 'Prazo cumprido', 'Motivo'], agrupar(ls).map(([g, xs]) => h`<tbody class="divide-y divide-slate-100">${g ? grupoTela(9, g, `${plural(xs.length, 'serviço', 'serviços')}, tempo médio de ${mediaTempo(xs)} dias`) : ''}
        ${xs.map(l => h`<tr class="align-top">${codTela(l.d)}${demTela(l.d)}${respTela(l.d)}<td class="p-3">${br(l.d.pedidoEm)}</td><td class="p-3">${br(l.d.vencimento)}</td><td class="p-3 font-semibold">${br(l.d.realizadaEm)}</td><td class="p-3 whitespace-nowrap">${plural(l.dias, 'dia', 'dias')}</td><td class="p-3 font-semibold ${l.s.atraso ? 'text-rose-700' : ''}">${pontualTxt(l)}</td><td class="p-3 font-semibold">${motivoTxt(l.d)}</td></tr>`)}</tbody>`))}` : nada()}`;
  }
  const NOTA = 'A demanda conta para o responsável; sem responsável, para quem a cadastrou. Pendentes são os de hoje, sem relação com o período.';
  function telaDesempenho() {
    const ls = usuarios(), t = totais(ls);
    const det = l => [...l.feitas.map(x => [x, true]), ...l.pendentes.map(x => [x, false])];
    return h`<div class="grid grid-cols-2 lg:grid-cols-4 gap-4">${kpi('Serviços realizados', t.feitas, periodoTxt() || 'todo o período')}${kpi('No prazo', pct(t.noPrazo, t.comPrazo), `${t.noPrazo} de ${t.comPrazo} com prazo informado`, 'text-emerald-800')}${kpi('Pendentes hoje', t.pendentes, 'em aberto, sem realização', 'text-amber-800')}${kpi('Pendentes em atraso', t.atrasadas, 'prazo vencido', 'text-rose-700')}</div>
      <p class="text-xs text-slate-600">${invertido() ? 'A data inicial é maior que a final. Confira o período.' : NOTA}</p>
      ${ls.length ? quadro(['Usuário', 'Realizados', 'No prazo', 'Com atraso', 'Tempo médio', 'Pendentes hoje', 'Pendentes em atraso', 'Cobranças feitas'], ls.map(l => h`<tbody class="divide-y divide-slate-100 border-b border-slate-100"><tr><td class="p-3">${l.u ? h`<button type="button" data-a="verUsuario" data-id="${l.id}" class="font-bold text-brand hover:underline text-left">${nomeU(l)}</button>` : h`<strong>${nomeU(l)}</strong>`}<div class="text-slate-500">${l.u ? App.nomeSetor(l.u.setorId) + (l.u.ativo ? '' : ', inativo') : ''}</div></td><td class="p-3 font-extrabold">${l.feitas.length}</td><td class="p-3">${l.noPrazo}${l.comPrazo ? ` (${pct(l.noPrazo, l.comPrazo)})` : ''}</td><td class="p-3 ${l.comAtraso ? 'font-semibold text-rose-700' : ''}">${l.comAtraso}</td><td class="p-3">${l.feitas.length ? `${mediaDias(l)} dias` : '—'}</td><td class="p-3 font-extrabold">${l.pendentes.length}</td><td class="p-3 ${l.atrasadas ? 'font-semibold text-rose-700' : ''}">${l.atrasadas}</td><td class="p-3">${l.cobrancas}</td></tr>
        ${F.detalhe && det(l).length ? h`<tr><td colspan="8" class="p-3 bg-slate-50"><ul class="space-y-1.5">${det(l).map(([x, feita]) => h`<li><button type="button" data-a="abrir" data-id="${x.d.id}" class="font-mono font-bold text-brand hover:underline">${x.d.codigo}</button> <strong>${App.nomeMunicipio(x.d.municipioId)}</strong>, ${tipoTxt(x.d)}: ${feita ? `realizada em ${br(x.d.realizadaEm)}, ${pontualTxt(x).toLowerCase()}, ${motivoTxt(x.d)}` : h`<span class="${x.s.atraso ? 'text-rose-700 font-semibold' : 'text-amber-800 font-semibold'}">pendente, ${pendTxt(x.s).toLowerCase()}</span>`}</li>`)}</ul></td></tr>` : ''}</tbody>`)) : App.vazio('Nenhum usuário atende a estes filtros.')}`;
  }
  App.acoes.trocarRel = el => { rel = el.dataset.k; App.telas.relatorio(); };
  App.acoes.verUsuario = el => { F.resp = el.dataset.id; F.detalhe = true; App.telas.relatorio(); };
  App.mudancas.filtroRel = el => {
    if (el.name === 'mes') { if (el.value !== '-') comMes(F, el.value); $('r-de').value = F.de; $('r-ate').value = F.ate; } else F[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    if (el.name === 'de' || el.name === 'ate') F.mes = mesDe(F);
    if (['mes', 'de', 'ate'].includes(el.name)) pintar('r-mes', opcoesMes());
    if (el.name === 'regional') return App.trocarRegional(F, App.telas.relatorio, 'r-reg');
    if (el.name === 'sit') { $('r-min').disabled = !comAtraso(); $('r-mes').disabled = $('r-de').disabled = $('r-ate').disabled = F.sit === 'SEM_PRAZO'; }
    resultado();
  };
  App.acoes.limparRel = () => { guardados[rel] = null; App.telas.relatorio(); };
  App.acoes.csvRel = () => {
    const base = ['Código', 'Tipo', 'Descrição', 'Natureza', 'Regional', 'Município', 'Pasta', 'Setor', 'Responsável', 'Protocolo', 'Outras referências', 'Data do pedido', 'Prazo informado', 'Data da realização', 'Encerrada em', 'Atraso (dias corridos)', 'Atraso (dias úteis)'];
    const dt = x => (x ? br(x) : '');
    const comuns = ({ d, s }) => [d.codigo, App.nomeTipo(d.tipoId), d.descricao, NAT[d.natureza], App.regional(d), App.nomeMunicipio(d.municipioId), App.nomePasta(d.pastaId), App.nomeSetor(d.setorId), d.responsavelId ? App.nomeUsuario(d.responsavelId) : '', d.protocolo, ucsTxt(d), br(d.pedidoEm), dt(d.vencimento), dt(d.realizadaEm), d.encerradaEm ? App.dataHora(d.encerradaEm) : '', s.atraso, s.atrasoUteis];
    let cab, ls;
    if (rel === 'desempenho' && F.detalhe) {
      cab = ['Usuário', 'Situação', ...base, 'Motivo do encerramento'];
      ls = usuarios().flatMap(l => [...l.feitas.map(x => [nomeU(l), 'Realizada', ...comuns(x), App.nomeMotivo(x.d)]), ...l.pendentes.map(x => [nomeU(l), 'Pendente', ...comuns(x), ''])]);
    } else if (rel === 'desempenho') {
      cab = ['Usuário', 'Setor', 'Realizados', 'No prazo', 'Com atraso', 'Sem prazo informado', 'Tempo médio (dias)', 'Pendentes hoje', 'Pendentes em atraso', 'Cobranças feitas'];
      ls = usuarios().map(l => [nomeU(l), l.u ? App.nomeSetor(l.u.setorId) : '', l.feitas.length, l.noPrazo, l.comAtraso, l.feitas.length - l.comPrazo, l.feitas.length ? mediaDias(l) : '', l.pendentes.length, l.atrasadas, l.cobrancas]);
    } else if (rel === 'realizados') {
      cab = [...base, 'Tempo (dias)', 'Motivo do encerramento', 'Status']; ls = linhas().map(x => [...comuns(x), x.dias, App.nomeMotivo(x.d), SRV.STATUS[x.d.status]]);
    } else {
      cab = [...base, 'Cobranças', 'Última cobrança', 'Status', 'Motivo do encerramento']; ls = linhas().map(x => [...comuns(x), x.cobs.length, x.ult ? br(x.ult.data) : '', SRV.STATUS[x.d.status], App.nomeMotivo(x.d)]);
    }
    if (!ls.length) return App.toast('Não há dados para exportar.', 'aviso');
    App.baixar(`relatorio-${{ atrasos: 'atrasos', realizados: 'servicos-realizados', desempenho: 'desempenho' }[rel]}-${App.R.hoje}.csv`, '\ufeff' + [cab, ...ls].map(l => SEC.csvLine(l)).join('\r\n'), 'text/csv;charset=utf-8');
  };

  // ------------------------------------------------------------------ impressão
  const cssTxt = s => '"' + String(s).replace(/[\\"<>\n\r]/g, ' ') + '"';
  function imprimir(html, orient, rodape) {
    pintar('impressao', html);
    $('pagina-impressao').textContent = `@page { size: A4 ${orient}; margin: 12mm 10mm 14mm; @bottom-left { content: ${cssTxt(rodape)}; font: 7pt Inter, Arial, sans-serif; color: #000; } @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 7pt Inter, Arial, sans-serif; color: #000; } }`;
    const im = [...$('impressao').querySelectorAll('img')];
    Promise.all([document.fonts.ready, ...im.map(i => i.decode().catch(() => {}))]).then(() => window.print());
  }
  function cabecalho(titulo) {
    const m = App.R.config.marca;
    return h`<header class="imp-cab">${m.logo ? h`<img src="${m.logo}" alt="" />` : ''}<div><strong>${m.empresa}</strong><span>${[m.cnpj && 'CNPJ ' + m.cnpj, m.endereco, m.contato].filter(Boolean).join(' · ')}</span></div><div class="imp-tit"><h1>${titulo}</h1><span>Emitido em ${App.dataHora(new Date().toISOString())} por ${App.R.eu.nome}</span></div></header>`;
  }
  const larguras = ws => h`<colgroup>${ws.map(w => h`<col style="width:${w}%">`)}</colgroup>`;
  const demImp = (d, ex) => h`<td><strong>${tipoTxt(d)}</strong><br>${App.local(d)}<br>${App.trecho(d, 160)}${d.protocolo ? h`<br>Protocolo: ${d.protocolo}` : ''}${ucsTxt(d) ? h`<br>${ucsTxt(d)}` : ''}${ex || ''}</td>`;
  const respImp = d => h`<td>${App.nomeSetor(d.setorId)}<br>${d.responsavelId ? App.nomeUsuario(d.responsavelId) : 'Sem responsável'}</td>`;
  const grupoImp = (n, g, ex) => h`<tr class="imp-grupo"><th colspan="${n}">${GRUPOS[F.grupo]}: ${g} (${ex})</th></tr>`;
  const tabImp = (ws, cab, corpo) => h`<table class="imp-tab">${larguras(ws)}<thead><tr>${cab.map(t => h`<th>${t}</th>`)}</tr></thead>${corpo}</table>`;
  function sair(tit, corpo) {
    imprimir(h`${cabecalho(tit)}<p class="imp-filtros"><strong>Filtros:</strong> ${descFiltros()}. <strong>Posição em:</strong> ${br(App.R.hoje)}.</p>${corpo}`, 'landscape', `${App.R.config.marca.sistema} — ${tit}`);
  }
  App.acoes.imprimirRel = () => {
    const ls = rel === 'desempenho' ? usuarios() : linhas();
    if (!ls.length) return App.toast('Não há dados para imprimir com estes filtros.', 'aviso');
    ({ atrasos: impAtrasos, realizados: impRealizados, desempenho: impDesempenho })[rel](ls);
  };
  function impAtrasos(ls) {
    sair(vencer() ? 'Demandas a vencer' : !comAtraso() ? 'Demandas sem prazo informado' : 'Relatório de demandas em atraso', h`
      ${tabImp([10, 28, 13, 8, 8, 8.5, 7, 8, 9.5], ['Código', 'Demanda', 'Setor e responsável', 'Pedido', 'Prazo', 'Realização', vencer() ? 'Dias restantes' : 'Atraso (dias)', 'Cobranças', 'Status'], agrupar(ls).map(([g, xs]) => h`<tbody>${g ? grupoImp(9, g, plural(xs.length, 'demanda', 'demandas') + (comAtraso() ? `; atraso médio de ${media(xs)} dias` : '')) : ''}
        ${xs.map(({ d, s, cobs, ult }) => h`<tr><td class="imp-cod">${d.codigo}</td>${demImp(d, F.cobranca && ult ? h`<br>Última cobrança: ${ult.texto.length > 220 ? ult.texto.slice(0, 217) + '…' : ult.texto}` : '')}${respImp(d)}<td>${br(d.pedidoEm)}</td><td>${br(d.vencimento)}</td><td>${br(d.realizadaEm)}</td>
        <td class="imp-num">${vencer() ? s.restam : !comAtraso() ? '—' : h`<strong>${s.atraso}</strong><br>${plural(s.atrasoUteis, 'útil', 'úteis')}`}</td><td>${cobs.length ? h`${cobs.length}<br>${br(ult.data)}` : 'Nenhuma'}</td><td>${SRV.STATUS[d.status]}${d.motivoId ? h`<br>${App.nomeMotivo(d)}` : ''}</td></tr>`)}</tbody>`))}
      <p class="imp-total"><strong>Total: ${plural(ls.length, 'demanda', 'demandas')}.</strong> ${!comAtraso() ? '' : `Atraso médio: ${media(ls)} dias. Maior atraso: ${ls[0].s.atraso} dias. `}Sem cobrança registrada: ${ls.filter(l => !l.cobs.length).length}.${comAtraso() ? ' Atraso contado em dias corridos do prazo informado até a realização ou até hoje, com o equivalente em dias úteis abaixo.' : ''}</p>`);
  }
  function impRealizados(ls) {
    const cp = ls.filter(l => l.d.vencimento), at = cp.filter(l => l.s.atraso).length;
    sair('Relatório de serviços realizados', h`
      ${tabImp([10, 29, 14, 8, 8, 8.5, 6, 8, 8.5], ['Código', 'Demanda', 'Setor e responsável', 'Pedido', 'Prazo', 'Realização', 'Tempo (dias)', 'Prazo cumprido', 'Motivo'], agrupar(ls).map(([g, xs]) => h`<tbody>${g ? grupoImp(9, g, `${plural(xs.length, 'serviço', 'serviços')}; tempo médio de ${mediaTempo(xs)} dias`) : ''}
        ${xs.map(l => h`<tr><td class="imp-cod">${l.d.codigo}</td>${demImp(l.d)}${respImp(l.d)}<td>${br(l.d.pedidoEm)}</td><td>${br(l.d.vencimento)}</td><td>${br(l.d.realizadaEm)}</td><td class="imp-num">${l.dias}</td><td>${pontualTxt(l)}</td><td>${motivoTxt(l.d)}</td></tr>`)}</tbody>`))}
      <p class="imp-total"><strong>Total: ${plural(ls.length, 'serviço realizado', 'serviços realizados')}.</strong> No prazo: ${cp.length - at} de ${cp.length} com prazo informado (${pct(cp.length - at, cp.length)}). Com atraso: ${at}. Tempo médio do pedido à realização: ${mediaTempo(ls)} dias. ${porMotivo(ls)}.</p>`);
  }
  function impDesempenho(ls) {
    const t = totais(ls), cels = l => h`<td class="imp-num">${l.noPrazo}${l.comPrazo ? ` (${pct(l.noPrazo, l.comPrazo)})` : ''}</td><td class="imp-num">${l.comAtraso}</td><td class="imp-num">${mediaDias(l)}</td>`;
    const comDem = ls.filter(l => l.feitas.length + l.pendentes.length);
    sair('Relatório de desempenho por usuário', h`
      ${tabImp([20, 18, 9, 11, 8, 9, 8, 9, 8], ['Usuário', 'Setor', 'Realizados', 'No prazo', 'Com atraso', 'Tempo médio (dias)', 'Pendentes hoje', 'Pendentes em atraso', 'Cobranças'], h`<tbody>${ls.map(l => h`<tr><td><b>${nomeU(l)}</b></td><td>${l.u ? App.nomeSetor(l.u.setorId) : '—'}</td><td class="imp-num"><strong>${l.feitas.length}</strong></td>${cels(l)}<td class="imp-num"><strong>${l.pendentes.length}</strong></td><td class="imp-num">${l.atrasadas}</td><td class="imp-num">${l.cobrancas}</td></tr>`)}
        <tr><td colspan="2"><b>Total</b></td><td class="imp-num"><strong>${t.feitas}</strong></td>${cels(t)}<td class="imp-num"><strong>${t.pendentes}</strong></td><td class="imp-num">${t.atrasadas}</td><td class="imp-num">${t.cobrancas}</td></tr></tbody>`)}
      <p class="imp-total">${NOTA}</p>
      ${F.detalhe ? comDem.map(l => h`<h3>${nomeU(l)}: ${plural(l.feitas.length, 'realizado', 'realizados')} e ${plural(l.pendentes.length, 'pendente', 'pendentes')}</h3>${tabImp([11, 17, 30, 9, 9, 9, 15], ['Código', 'Município', 'Demanda', 'Pedido', 'Prazo', 'Realização', 'Situação'], h`<tbody>${l.feitas.map(x => h`<tr><td class="imp-cod">${x.d.codigo}</td><td>${App.nomeMunicipio(x.d.municipioId)}</td><td>${tipoTxt(x.d)}</td><td>${br(x.d.pedidoEm)}</td><td>${br(x.d.vencimento)}</td><td>${br(x.d.realizadaEm)}</td><td>${pontualTxt(x)}<br>${motivoTxt(x.d)}</td></tr>`)}${l.pendentes.map(x => h`<tr><td class="imp-cod">${x.d.codigo}</td><td>${App.nomeMunicipio(x.d.municipioId)}</td><td>${tipoTxt(x.d)}</td><td>${br(x.d.pedidoEm)}</td><td>${br(x.d.vencimento)}</td><td>Pendente</td><td>${pendTxt(x.s)}</td></tr>`)}</tbody>`)}`) : ''}`);
  }
  App.acoes.imprimirFicha = el => {
    const d = App.demanda(el.dataset.id), s = App.sit(d), l = (r, v) => h`<tr><th>${r}</th><td>${v || '—'}</td></tr>`;
    const T = { OBSERVACAO: 'Observação', COBRANCA: 'Cobrança', RESPOSTA: 'Resposta', SISTEMA: 'Registro' };
    imprimir(h`${cabecalho(`Ficha da demanda ${d.codigo}`)}<h2>${App.titulo(d)}</h2>
      <table class="imp-ficha">${l('Município e pasta', App.local(d))}${App.internas() ? l('Natureza', NAT[d.natureza]) : ''}${l('Status', SRV.STATUS[d.status] + (s.atraso ? `, ${plural(s.atraso, 'dia', 'dias')} de atraso` : ''))}
      ${l('Data do pedido', br(d.pedidoEm))}${l('Prazo informado', d.vencimento ? br(d.vencimento) : 'Sem prazo informado')}${l('Data da realização', br(d.realizadaEm))}${d.encerradaEm ? l('Encerrada em', App.dataHora(d.encerradaEm)) : ''}${d.motivoId ? l('Motivo do encerramento', App.nomeMotivo(d)) : ''}${d.natureza === 'INTERNA' ? l('Origem e destino', `${App.nomeSetor(d.setorOrigemId)} → ${App.nomeSetor(d.setorId)}`) : l('Setor', App.nomeSetor(d.setorId))}${l('Responsável', d.responsavelId && App.nomeUsuario(d.responsavelId))}
      ${l('Recebimento', d.recebidaEm && `${App.dataHora(d.recebidaEm)}, por ${App.nomeUsuario(d.recebidaPorId)}`)}${d.natureza === 'EXTERNA' ? l('Protocolo', d.protocolo) : ''}${App.refsDe(d).map(x => l(x.descricao, x.valor))}
      ${l('Anexos', d.anexos.map(a => a.nome).join('; '))}</table>
      <h3>Descrição</h3><p class="imp-texto">${d.descricao}</p><h3>Acompanhamento</h3>
      <table class="imp-tab"><colgroup><col style="width:17%"><col style="width:13%"><col style="width:20%"><col></colgroup><thead><tr><th>Data</th><th>Tipo</th><th>Usuário</th><th>Registro</th></tr></thead><tbody>${d.historico.map(i => h`<tr><td>${App.dataHora(i.em)}</td><td>${T[i.tipo]}</td><td>${App.nomeUsuario(i.userId)}</td><td class="imp-texto">${App.detalheContato(i)}${i.texto}${i.anexos.length ? h`<br>Anexos: ${i.anexos.map(a => a.nome).join('; ')}` : ''}</td></tr>`)}</tbody></table>`,
    'portrait', `${App.R.config.marca.sistema} — ${d.codigo}`);
  };
})();
