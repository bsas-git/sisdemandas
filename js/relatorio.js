/* SisDemandas — relatório de atraso e ficha da demanda, preparados para impressora laser monocromática. */
(function () {
  'use strict';
  const App = window.App, SRV = window.SisService, SEC = window.SisSecurity;
  const { h, $, pintar, C, op, ops, campo, br, plural } = App;
  const PADRAO = { sit: 'ATRASADAS', de: '', ate: '', natureza: '', tipo: '', setor: '', resp: '', regional: '', municipio: '', pasta: '', uc: '', min: '1', grupo: 'setor', cobranca: true };
  let F = { ...PADRAO };
  const SITS = { ATRASADAS: 'Em atraso (em aberto)', CONCLUIDAS_ATRASO: 'Realizadas com atraso', TODAS_ATRASO: 'Todas com atraso', A_VENCER: 'A vencer nos próximos dias', SEM_PRAZO: 'Sem prazo informado' };
  const GRUPOS = { setor: 'Setor', regional: 'Regional', municipio: 'Município', pasta: 'Pasta', tipo: 'Tipo de demanda', resp: 'Responsável', natureza: 'Natureza', nenhum: 'Sem agrupar' };
  const ordem = l => l.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const grupos = () => { const g = { ...GRUPOS }; if (!App.internas()) delete g.natureza; return g; };
  const NAT = { INTERNA: 'Interna', EXTERNA: 'Externa' };

  function linhas() {
    const R = App.R, q = SRV.semAcento(F.uc);
    return R.demandas.map(d => ({ d, s: App.sit(d) })).filter(({ d, s }) => {
      if (F.sit === 'ATRASADAS' && s.cod !== 'ATRASADA') return false;
      if (F.sit === 'CONCLUIDAS_ATRASO' && s.cod !== 'REALIZADA_ATRASO') return false;
      if (F.sit === 'TODAS_ATRASO' && !['ATRASADA', 'REALIZADA_ATRASO'].includes(s.cod)) return false;
      if (F.sit === 'A_VENCER' && !(['NO_PRAZO', 'VENCE_HOJE'].includes(s.cod) && s.restam <= R.config.diasAviso)) return false;
      if (F.sit === 'SEM_PRAZO' && s.cod !== 'SEM_PRAZO') return false;
      if (comAtraso() && s.atraso < (Number(F.min) || 1)) return false;
      if (F.sit !== 'SEM_PRAZO' && ((F.de && d.vencimento < F.de) || (F.ate && d.vencimento > F.ate))) return false;
      if (F.natureza && d.natureza !== F.natureza) return false;
      if (F.tipo && d.tipoId !== F.tipo) return false;
      if (F.setor && d.setorId !== F.setor) return false;
      if (F.resp && (F.resp === '-' ? d.responsavelId : d.responsavelId !== F.resp)) return false;
      if (F.regional && App.regional(d) !== F.regional) return false;
      if ((F.municipio && d.municipioId !== F.municipio) || (F.pasta && d.pastaId !== F.pasta)) return false;
      if (q && !SRV.semAcento(App.refsTxt(d)).includes(q)) return false;
      return true;
    }).map(x => { const c = x.d.historico.filter(i => i.tipo === 'COBRANCA'); return { ...x, cobs: c, ult: c.sort((a, b) => (a.data < b.data ? -1 : 1)).at(-1) }; })
      .sort((a, b) => b.s.atraso - a.s.atraso || App.porPrazo(a.d, b.d));
  }
  const chaveGrupo = d => ({ setor: () => App.nomeSetor(d.setorId), regional: () => App.regional(d), municipio: () => App.nomeMunicipio(d.municipioId), pasta: () => App.nomePasta(d.pastaId), tipo: () => App.nomeTipo(d.tipoId), resp: () => (d.responsavelId ? App.nomeUsuario(d.responsavelId) : 'Sem responsável'), natureza: () => NAT[d.natureza], nenhum: () => '' }[F.grupo]());
  function agrupar(ls) {
    const m = new Map();
    ls.forEach(l => { const k = chaveGrupo(l.d); m.has(k) ? m.get(k).push(l) : m.set(k, [l]); });
    return [...m].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }
  const media = ls => (ls.length ? ls.reduce((a, l) => a + l.s.atraso, 0) / ls.length : 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  function descFiltros() {
    const p = [SITS[F.sit] + (F.sit === 'A_VENCER' ? ` (${App.R.config.diasAviso})` : '')];
    if (F.sit !== 'SEM_PRAZO' && (F.de || F.ate)) p.push(`prazo ${F.de ? 'de ' + br(F.de) : ''} ${F.ate ? 'até ' + br(F.ate) : ''}`.replace(/\s+/g, ' ').trim());
    if (F.natureza) p.push('natureza ' + NAT[F.natureza].toLowerCase());
    if (F.tipo) p.push('tipo ' + App.nomeTipo(F.tipo));
    if (F.setor) p.push('setor ' + App.nomeSetor(F.setor));
    if (F.resp) p.push(F.resp === '-' ? 'sem responsável' : 'responsável ' + App.nomeUsuario(F.resp));
    if (F.regional) p.push(F.regional === 'Sem regional' ? 'sem regional' : 'regional ' + F.regional);
    if (F.municipio) p.push('município ' + App.nomeMunicipio(F.municipio));
    if (F.pasta) p.push('pasta ' + App.nomePasta(F.pasta));
    if (F.uc) p.push(`referência "${F.uc}"`);
    if (Number(F.min) > 1 && comAtraso()) p.push(`atraso mínimo de ${F.min} dias`);
    return p.join('; ');
  }
  const ucsTxt = d => App.refsTxt(d);
  const tipoTxt = d => App.nomeTipo(d.tipoId) + (App.internas() || d.natureza === 'INTERNA' ? `, ${NAT[d.natureza].toLowerCase()}` : '');
  const vencer = () => F.sit === 'A_VENCER', comAtraso = () => !['A_VENCER', 'SEM_PRAZO'].includes(F.sit);
  const atrasoTxt = s => (vencer() ? (s.restam === 0 ? 'vence hoje' : `faltam ${s.restam}`) : `${s.atraso}`);

  App.telas.relatorio = function () {
    if (!App.internas()) { F.natureza = ''; if (F.grupo === 'natureza') F.grupo = 'setor'; }
    const R = App.R, us = R.usuarios.slice().sort((a, b) => a.nome.localeCompare(b.nome));
    const cp = (rot, nome, o) => campo(rot, nome, { ...o, muda: 'filtroRel' });
    pintar('conteudo', h`<div class="space-y-5">
      <form id="f-rel" class="${C.cartao} p-5 space-y-4"><div class="grid grid-cols-2 md:grid-cols-4 gap-4">
        ${cp('Situação', 'sit', { opcoes: ops(SITS, F.sit), id: 'r-sit' })}
        ${cp('Prazo de', 'de', { tipo: 'date', valor: F.de, id: 'r-de', travado: F.sit === 'SEM_PRAZO' })}${cp('Prazo até', 'ate', { tipo: 'date', valor: F.ate, id: 'r-ate', travado: F.sit === 'SEM_PRAZO' })}
        ${cp('Atraso mínimo (dias)', 'min', { tipo: 'number', valor: F.min, min: 1, id: 'r-min', travado: !comAtraso() })}
        ${cp('Regional', 'regional', { opcoes: [op('', 'Todas', F.regional), ...App.regionais().map(r => op(r, r, F.regional))], id: 'r-reg' })}
        ${cp('Município', 'municipio', { opcoes: [op('', 'Todos', F.municipio), ...App.municipiosDe(F.regional).map(t => op(t.id, t.nome, F.municipio))], id: 'r-mun' })}
        ${cp('Pasta', 'pasta', { opcoes: [op('', 'Todas', F.pasta), ...ordem(R.pastas).map(t => op(t.id, t.nome, F.pasta))], id: 'r-pasta' })}
        ${App.internas() ? cp('Natureza', 'natureza', { opcoes: [op('', 'Todas', F.natureza), ...ops(NAT, F.natureza)], id: 'r-nat' }) : ''}
        ${cp('Tipo', 'tipo', { opcoes: [op('', 'Todos', F.tipo), ...App.tiposVisiveis().map(t => op(t.id, t.nome, F.tipo))], id: 'r-tipo' })}
        ${cp('Setor', 'setor', { opcoes: [op('', 'Todos', F.setor), ...R.setores.map(t => op(t.id, t.nome, F.setor))], id: 'r-setor' })}
        ${cp('Responsável', 'resp', { opcoes: [op('', 'Todos', F.resp), op('-', 'Sem responsável', F.resp), ...us.map(t => op(t.id, t.nome, F.resp))], id: 'r-resp' })}
        ${cp('Outras referências', 'uc', { valor: F.uc, dica: 'Descrição ou valor', id: 'r-uc' })}
        ${cp('Agrupar por', 'grupo', { opcoes: ops(grupos(), F.grupo), id: 'r-grupo' })}
        <label class="flex items-end gap-2 text-xs text-slate-700 pb-3"><input type="checkbox" name="cobranca" id="r-cob" data-m="filtroRel" ${F.cobranca ? h`checked` : ''} /> Incluir texto da última cobrança</label>
      </div><div class="flex flex-wrap justify-end gap-2 pt-4 border-t border-slate-100">
        <button type="button" data-a="limparRel" class="${C.sec}">Limpar filtros</button>
        <button type="button" data-a="csvRel" class="${C.ok}"><i class="fa-solid fa-download"></i> Exportar CSV</button>
        <button type="button" data-a="imprimirRel" class="${C.pri}"><i class="fa-solid fa-print"></i> Imprimir ou salvar PDF</button></div></form>
      <div id="rel-res" class="space-y-5"></div></div>`);
    resultado();
  };
  function resultado() {
    const ls = linhas(), kpi = (r, v, s, cor) => h`<div class="${C.cartao} p-4"><div class="text-[10px] font-bold uppercase text-slate-500">${r}</div><div class="text-xl font-extrabold ${cor || 'text-slate-900'} mt-1">${v}</div><div class="text-[11px] text-slate-500 mt-0.5">${s}</div></div>`;
    pintar('rel-res', h`<div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      ${kpi('Demandas no relatório', ls.length, SITS[F.sit])}
      ${vencer() ? kpi('Vencem hoje', ls.filter(l => l.s.restam === 0).length, 'Prazo termina hoje', 'text-amber-800') : !comAtraso() ? kpi('Pedido mais antigo', ls.length ? br(ls.map(l => l.d.pedidoEm).sort()[0]) : '—', 'data do pedido') : kpi('Atraso médio', media(ls), 'dias corridos', 'text-rose-700')}
      ${!comAtraso() ? kpi('Sem responsável', ls.filter(l => !l.d.responsavelId).length, 'a definir') : kpi('Maior atraso', ls.length ? ls[0].s.atraso : 0, 'dias corridos', 'text-rose-700')}
      ${kpi('Sem nenhuma cobrança', ls.filter(l => !l.cobs.length).length, 'nenhum contato registrado', 'text-amber-800')}</div>
      ${ls.length ? h`<div class="${C.cartao} overflow-x-auto"><table class="w-full text-left text-xs"><thead class="${C.thead}"><tr>${['Código', 'Demanda', 'Setor e responsável', 'Pedido', 'Prazo', 'Realização', vencer() ? 'Restam' : 'Atraso', 'Cobranças', 'Status'].map(t => h`<th scope="col" class="${C.th}">${t}</th>`)}</tr></thead>
      ${agrupar(ls).map(([g, xs]) => h`<tbody class="divide-y divide-slate-100">${g ? h`<tr class="bg-slate-50"><th scope="colgroup" colspan="9" class="p-3 text-left font-extrabold text-slate-800">${g} <span class="font-semibold text-slate-500">(${plural(xs.length, 'demanda', 'demandas')}${!comAtraso() ? '' : `, média de ${media(xs)} dias`})</span></th></tr>` : ''}
        ${xs.map(({ d, s, cobs, ult }) => h`<tr class="align-top"><td class="p-3"><button type="button" data-a="abrir" data-id="${d.id}" class="font-mono font-bold text-brand hover:underline whitespace-nowrap">${d.codigo}</button></td>
        <td class="p-3 min-w-[240px]"><strong>${tipoTxt(d)}</strong><div class="text-slate-700">${App.trecho(d, 120)}</div><div class="text-slate-500">${App.local(d)}${ucsTxt(d) ? ' · ' + ucsTxt(d) : ''}</div>${F.cobranca && ult ? h`<div class="text-slate-600 mt-1">Última cobrança: ${ult.texto}</div>` : ''}</td>
        <td class="p-3">${App.nomeSetor(d.setorId)}<div class="text-slate-500">${d.responsavelId ? App.nomeUsuario(d.responsavelId) : 'Sem responsável'}</div></td><td class="p-3">${br(d.pedidoEm)}</td><td class="p-3">${br(d.vencimento)}</td><td class="p-3">${br(d.realizadaEm)}</td>
        <td class="p-3 font-extrabold whitespace-nowrap ${comAtraso() ? 'text-rose-700' : ''}">${vencer() ? atrasoTxt(s) : !comAtraso() ? '—' : h`${plural(s.atraso, 'dia', 'dias')}<div class="font-normal text-slate-500">${plural(s.atrasoUteis, 'útil', 'úteis')}</div>`}</td>
        <td class="p-3 whitespace-nowrap">${cobs.length}${ult ? h`<div class="text-slate-500">${br(ult.data)}</div>` : ''}</td><td class="p-3 font-semibold">${SRV.STATUS[d.status]}${d.motivoId ? h`<div class="font-normal text-slate-500">${App.nomeMotivo(d)}</div>` : ''}</td></tr>`)}</tbody>`)}</table></div>` : App.vazio('Nenhuma demanda atende a estes filtros.')}`);
  }
  App.mudancas.filtroRel = el => { F[el.name] = el.type === 'checkbox' ? el.checked : el.value; if (el.name === 'regional') return App.trocarRegional(F, App.telas.relatorio, 'r-reg'); if (el.name === 'sit') { $('r-min').disabled = !comAtraso(); $('r-de').disabled = $('r-ate').disabled = F.sit === 'SEM_PRAZO'; } resultado(); };
  App.acoes.limparRel = () => { F = { ...PADRAO }; App.telas.relatorio(); };
  App.acoes.csvRel = () => {
    const ls = linhas();
    if (!ls.length) return App.toast('Não há demandas para exportar.', 'aviso');
    const cab = ['Código', 'Tipo', 'Descrição', 'Natureza', 'Regional', 'Município', 'Pasta', 'Setor', 'Responsável', 'Protocolo', 'Outras referências', 'Data do pedido', 'Prazo informado', 'Data da realização', 'Encerrada em', 'Atraso (dias corridos)', 'Atraso (dias úteis)', 'Cobranças', 'Última cobrança', 'Status', 'Motivo do encerramento'];
    const txt = [cab, ...ls.map(({ d, s, cobs, ult }) => [d.codigo, App.nomeTipo(d.tipoId), d.descricao, NAT[d.natureza], App.regional(d), App.nomeMunicipio(d.municipioId), App.nomePasta(d.pastaId), App.nomeSetor(d.setorId), d.responsavelId ? App.nomeUsuario(d.responsavelId) : '', d.protocolo, ucsTxt(d), br(d.pedidoEm), d.vencimento ? br(d.vencimento) : '', d.realizadaEm ? br(d.realizadaEm) : '', d.encerradaEm ? App.dataHora(d.encerradaEm) : '', s.atraso, s.atrasoUteis, cobs.length, ult ? br(ult.data) : '', SRV.STATUS[d.status], App.nomeMotivo(d)])].map(l => SEC.csvLine(l)).join('\r\n');
    App.baixar(`relatorio-atraso-${App.R.hoje}.csv`, '\ufeff' + txt, 'text/csv;charset=utf-8');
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
  App.acoes.imprimirRel = () => {
    const ls = linhas();
    if (!ls.length) return App.toast('Não há demandas para imprimir com estes filtros.', 'aviso');
    const tit = vencer() ? 'Demandas a vencer' : !comAtraso() ? 'Demandas sem prazo informado' : 'Relatório de demandas em atraso';
    imprimir(h`${cabecalho(tit)}
      <p class="imp-filtros"><strong>Filtros:</strong> ${descFiltros()}. <strong>Posição em:</strong> ${br(App.R.hoje)}.</p>
      <table class="imp-tab"><colgroup>${[10, 28, 13, 8, 8, 8.5, 7, 8, 9.5].map(w => h`<col style="width:${w}%">`)}</colgroup>
      <thead><tr><th>Código</th><th>Demanda</th><th>Setor e responsável</th><th>Pedido</th><th>Prazo</th><th>Realização</th><th>${vencer() ? 'Dias restantes' : 'Atraso (dias)'}</th><th>Cobranças</th><th>Status</th></tr></thead>
      ${agrupar(ls).map(([g, xs]) => h`<tbody>${g ? h`<tr class="imp-grupo"><th colspan="9">${GRUPOS[F.grupo]}: ${g} (${plural(xs.length, 'demanda', 'demandas')}${!comAtraso() ? '' : `; atraso médio de ${media(xs)} dias`})</th></tr>` : ''}
        ${xs.map(({ d, s, cobs, ult }) => h`<tr><td class="imp-cod">${d.codigo}</td><td><strong>${tipoTxt(d)}</strong><br>${App.local(d)}<br>${App.trecho(d, 160)}${d.protocolo ? h`<br>Protocolo: ${d.protocolo}` : ''}${ucsTxt(d) ? h`<br>${ucsTxt(d)}` : ''}${F.cobranca && ult ? h`<br>Última cobrança: ${ult.texto.length > 220 ? ult.texto.slice(0, 217) + '…' : ult.texto}` : ''}</td>
        <td>${App.nomeSetor(d.setorId)}<br>${d.responsavelId ? App.nomeUsuario(d.responsavelId) : 'Sem responsável'}</td><td>${br(d.pedidoEm)}</td><td>${br(d.vencimento)}</td><td>${br(d.realizadaEm)}</td>
        <td class="imp-num">${vencer() ? s.restam : !comAtraso() ? '—' : h`<strong>${s.atraso}</strong><br>${plural(s.atrasoUteis, 'útil', 'úteis')}`}</td><td>${cobs.length ? h`${cobs.length}<br>${br(ult.data)}` : 'Nenhuma'}</td><td>${SRV.STATUS[d.status]}${d.motivoId ? h`<br>${App.nomeMotivo(d)}` : ''}</td></tr>`)}</tbody>`)}</table>
      <p class="imp-total"><strong>Total: ${plural(ls.length, 'demanda', 'demandas')}.</strong> ${!comAtraso() ? '' : `Atraso médio: ${media(ls)} dias. Maior atraso: ${ls[0].s.atraso} dias. `}Sem cobrança registrada: ${ls.filter(l => !l.cobs.length).length}.${comAtraso() ? ' Atraso contado em dias corridos do prazo informado até a realização ou até hoje, com o equivalente em dias úteis abaixo.' : ''}</p>`,
    'landscape', `${App.R.config.marca.sistema} — ${tit}`);
  };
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
