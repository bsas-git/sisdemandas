/* SisDemandas — telas. Cada função em App.telas desenha #conteudo a partir de App.R. */
(function () {
  'use strict';
  const App = window.App, SRV = window.SisService, PRZ = window.SisPrazos;
  const { h, $, pintar, C, op, ops, campo, simNao, vazio, toast, modal, br, dataHora, plural, agir } = App;
  const NAT = { INTERNA: 'Interna', EXTERNA: 'Externa' };
  const selo = (txt, cls) => h`<span class="${C.selo} ${cls}">${txt}</span>`;
  const COR_ST = { ABERTA: 'bg-amber-100 text-amber-900', ANDAMENTO: 'bg-blue-100 text-blue-900', AGUARDANDO: 'bg-violet-100 text-violet-900', CONCLUIDA: 'bg-emerald-100 text-emerald-900', CANCELADA: 'bg-slate-100 text-slate-600' };
  App.seloStatus = d => selo(SRV.STATUS[d.status], COR_ST[d.status]);
  function seloPrazo(d) {
    const s = App.sit(d);
    if (s.cod === 'ATRASADA') return selo(`${plural(s.atraso, 'dia', 'dias')} em atraso`, 'bg-rose-100 text-rose-900');
    if (s.cod === 'VENCE_HOJE') return selo('Vence hoje', 'bg-amber-400 text-slate-950');
    if (s.cod === 'NO_PRAZO') return selo(s.restam === 1 ? 'Falta 1 dia' : `Faltam ${s.restam} dias`, s.restam <= App.R.config.diasAviso ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700');
    if (s.cod === 'SEM_PRAZO') return selo('Sem prazo informado', 'bg-slate-100 text-slate-600');
    if (s.cod === 'REALIZADA' && App.aberta(d)) return selo('Realizada', 'bg-emerald-50 text-emerald-800 border border-emerald-200');
    if (s.cod === 'REALIZADA_ATRASO') return selo(`${App.naoAtendida(d) ? 'Encerrada' : 'Realizada'} com ${plural(s.atraso, 'dia', 'dias')} de atraso`, 'bg-rose-50 text-rose-800 border border-rose-200');
    return '';
  }
  App.vinculosDe = d => App.R.vinculos.filter(v => v.de === d.id || v.para === d.id).map(v => { const ida = v.de === d.id; const oid = ida ? v.para : v.de; return { id: v.id, rot: SRV.VINCULOS[v.tipo][ida ? 0 : 1], cod: ida ? v.codPara : v.codDe, outra: App.demanda(oid) }; });
  App.detalheContato = i => (i.canal ? h`<strong>${SRV.CANAIS[i.canal]}, ${br(i.data)}${i.contato ? ', com ' + i.contato : ''}${i.protocolo ? ', protocolo ' + i.protocolo : ''}.</strong> ` : '');
  const setoresAtivos = (atual, exceto) => App.R.setores.filter(s => (s.ativo || s.id === atual) && s.id !== exceto).map(s => op(s.id, s.nome, atual));

  const seloNat = d => (App.internas() || d.natureza === 'INTERNA' ? selo(NAT[d.natureza], 'bg-slate-100 text-slate-700') : '');
  const seloMotivo = d => (d.motivoId ? selo(App.nomeMotivo(d), 'bg-slate-100 text-slate-700') : '');
  const emOrdem = l => l.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const doCadastro = (l, atual) => h`<option value="">Selecione</option>${emOrdem(App.R[l]).filter(x => x.ativo || x.id === atual).map(x => op(x.id, x.nome, atual))}`;

  // ================================================================== painel
  App.telas.painel = function () {
    const R = App.R, ab = R.demandas.filter(App.aberta), atr = ab.filter(d => App.sit(d).cod === 'ATRASADA'), mes = R.hoje.slice(0, 7);
    const vence = ab.filter(d => { const s = App.sit(d); return ['NO_PRAZO', 'VENCE_HOJE'].includes(s.cod) && s.restam <= R.config.diasAviso; });
    const cob = ab.filter(d => d.proximaCobranca && d.proximaCobranca <= R.hoje), concl = R.demandas.filter(d => d.status === 'CONCLUIDA' && PRZ.hojeISO(Date.parse(d.encerradaEm)).startsWith(mes));
    const kpi = (rot, n, sub, f, cor, borda) => h`<button type="button" data-a="ir" data-tela="${f ? 'demandas' : 'recebimento'}" ${f ? h`data-f="${JSON.stringify(f)}"` : ''} class="text-left bg-white rounded-2xl border ${borda || 'border-slate-200'} shadow-sm p-4 hover:shadow-md transition"><span class="block text-[10px] font-bold uppercase ${cor || 'text-slate-500'}">${rot}</span><span class="block text-2xl font-extrabold mt-1 ${cor || 'text-slate-900'}">${n}</span><span class="block text-[11px] text-slate-500 mt-0.5">${sub}</span></button>`;
    const setores = R.setores.map(s => ({ n: s.nome, t: ab.filter(d => d.setorId === s.id).length, a: atr.filter(d => d.setorId === s.id).length })).filter(s => s.t).sort((a, b) => b.a - a.a || b.t - a.t), mx = Math.max(1, ...setores.map(s => s.t));
    const linha = (d, ex) => h`<button type="button" data-a="abrir" data-id="${d.id}" class="w-full text-left flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 hover:bg-slate-50"><span class="min-w-0"><span class="font-mono text-[11px] font-bold text-slate-500">${d.codigo}</span><span class="block text-xs font-bold text-slate-900 truncate">${App.titulo(d)}, ${App.nomeMunicipio(d.municipioId)}</span><span class="block text-[11px] text-slate-500 truncate">${ex}</span></span><span class="shrink-0">${seloPrazo(d)}</span></button>`;
    pintar('conteudo', h`<div class="space-y-6">
      <div class="grid grid-cols-2 md:grid-cols-3 ${App.internas() ? 'xl:grid-cols-6' : 'xl:grid-cols-5'} gap-4">
        ${kpi('Em aberto', ab.length, App.internas() ? `${ab.filter(d => d.natureza === 'EXTERNA').length} externas` : 'no total', { status: 'ABERTAS' })}
        ${App.internas() ? kpi('Aguardam recebimento', App.aReceber().length, 'no seu setor', null, 'text-amber-800', 'border-amber-300') : ''}
        ${kpi('Em atraso', atr.length, 'prazo vencido', { sit: 'ATRASADA' }, 'text-rose-700', 'border-rose-300')}
        ${kpi('A vencer', vence.length, `até ${R.config.diasAviso} dias`, { sit: 'A_VENCER' }, 'text-amber-800')}
        ${kpi('Cobrar hoje', cob.length, 'cobranças agendadas', { sit: 'COBRAR' }, 'text-brand')}
        ${kpi('Encerradas no mês', concl.length, `${concl.filter(d => App.sit(d).cod === 'REALIZADA_ATRASO').length} com atraso`, { status: 'CONCLUIDA' }, 'text-emerald-800')}
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section class="${C.cartao} p-5"><h2 class="${C.h3} mb-3"><i class="fa-solid fa-triangle-exclamation text-rose-600"></i> Maiores atrasos</h2><div class="space-y-2">${atr.length ? atr.slice().sort(App.porPrazo).slice(0, 5).map(d => linha(d, `${App.nomeSetor(d.setorId)}, venceu em ${br(d.vencimento)}`)) : h`<p class="text-xs text-slate-500">Nenhuma demanda em atraso.</p>`}</div></section>
        <section class="${C.cartao} p-5"><h2 class="${C.h3} mb-3"><i class="fa-solid ic-cobranca text-brand"></i> Cobranças para hoje</h2><div class="space-y-2">${cob.length ? cob.slice(0, 5).map(d => linha(d, `Agendada para ${br(d.proximaCobranca)}${d.protocolo ? ', protocolo ' + d.protocolo : ''}`)) : h`<p class="text-xs text-slate-500">Nenhuma cobrança agendada até hoje. Agende a próxima ao registrar uma cobrança.</p>`}</div></section>
        <section class="${C.cartao} p-5"><h2 class="${C.h3} mb-4"><i class="fa-solid fa-building text-brand"></i> Em aberto por setor</h2><div class="space-y-3">${setores.length ? setores.map(s => h`<div><div class="flex justify-between text-xs mb-1"><span class="font-bold text-slate-800">${s.n}</span><span class="text-slate-600">${s.t} em aberto${s.a ? h`, <strong class="text-rose-700">${s.a} em atraso</strong>` : ''}</span></div><div class="h-2 rounded-full bg-slate-100 overflow-hidden flex gap-px"><div class="bg-rose-600" style="width:${(s.a / mx) * 100}%"></div><div class="bg-brand" style="width:${((s.t - s.a) / mx) * 100}%"></div></div></div>`) : h`<p class="text-xs text-slate-500">Nenhuma demanda em aberto.</p>`}</div></section>
        <section class="${C.cartao} p-5"><h2 class="${C.h3} mb-4"><i class="fa-solid fa-list-check text-brand"></i> Por status</h2><div class="grid grid-cols-2 gap-2.5">${Object.entries(App.statusVisiveis()).map(([k, v]) => h`<button type="button" data-a="ir" data-tela="demandas" data-f="${JSON.stringify({ status: k })}" class="flex items-center justify-between gap-2 p-3 rounded-xl text-xs font-bold text-left ${COR_ST[k]}"><span>${v}</span><span class="text-sm">${R.demandas.filter(d => d.status === k).length}</span></button>`)}</div></section>
      </div></div>`);
  };

  // ================================================================== lista de demandas
  const cartao = d => h`<article class="${C.cartao} p-5 space-y-3"><div class="flex flex-wrap items-start justify-between gap-3"><div class="min-w-0">
      <div class="flex flex-wrap items-center gap-2"><span class="font-mono font-extrabold text-sm text-slate-900">${d.codigo}</span><strong class="px-2.5 py-0.5 rounded-lg bg-brand text-white text-sm font-extrabold">${App.nomeMunicipio(d.municipioId)}</strong>${App.seloStatus(d)}${seloMotivo(d)}${seloNat(d)}</div>
      <button type="button" data-a="abrir" data-id="${d.id}" class="text-sm font-bold text-slate-900 hover:text-brand hover:underline text-left mt-1.5">${App.titulo(d)}</button>
      <p class="text-xs text-slate-700 mt-0.5">${App.trecho(d, 160)}</p>
      <div class="text-xs text-slate-600 mt-1">${App.nomePasta(d.pastaId)} · ${d.natureza === 'INTERNA' ? h`${App.nomeSetor(d.setorOrigemId)} → ` : ''}<strong>${App.nomeSetor(d.setorId)}</strong>${d.responsavelId ? ` · ${App.nomeUsuario(d.responsavelId)}` : ''}${d.protocolo ? ` · Protocolo ${d.protocolo}` : ''}</div></div>
      <div class="sm:text-right"><div class="text-[10px] font-bold uppercase text-slate-500">Prazo informado</div><div class="text-base font-extrabold text-slate-900">${br(d.vencimento)}</div>${seloPrazo(d)}<div class="text-[11px] text-slate-500 mt-1">Pedido em ${br(d.pedidoEm)}</div></div></div>
      <div class="flex flex-wrap items-center gap-2">${d.status === 'ABERTA' && d.setorId === App.R.eu.setorId && App.pode('demanda_receber') ? h`<button type="button" data-a="receber" data-id="${d.id}" class="${C.ok}"><i class="fa-solid fa-check"></i> Confirmar recebimento</button>` : ''}
      <button type="button" data-a="abrir" data-id="${d.id}" class="${C.sec}"><i class="fa-solid fa-folder-open"></i> Abrir</button>
      ${App.aberta(d) && App.pode('demanda_acompanhar') ? h`<button type="button" data-a="acompanhar" data-tipo="COBRANCA" data-id="${d.id}" class="${C.sec}"><i class="fa-solid ic-cobranca"></i> Registrar cobrança</button>` : ''}</div></article>`;

  App.telas.demandas = function () {
    const F = App.filtros, R = App.R, f = (n, rot, os) => h`<select id="f-${n}" name="${n}" data-m="filtrar" aria-label="${rot}" class="${C.filtro}">${os}</select>`;
    pintar('conteudo', h`<div class="space-y-5"><div class="${C.cartao} p-4 flex flex-wrap items-center gap-2">
      <input id="f-q" name="q" type="search" data-d="filtrarTexto" value="${F.q}" aria-label="Buscar" placeholder="Código, descrição, protocolo ou referência" class="${C.filtro} !font-normal w-full sm:w-64" />
      ${f('status', 'Status', [op('ABERTAS', 'Em aberto', F.status), op('', 'Todos os status', F.status), ...ops(App.statusVisiveis(), F.status)])}
      ${f('sit', 'Prazo', [op('', 'Qualquer prazo', F.sit), op('ATRASADA', 'Em atraso', F.sit), op('A_VENCER', 'A vencer', F.sit), op('SEM_PRAZO', 'Sem prazo informado', F.sit), op('COBRAR', 'Cobrar hoje', F.sit)])}
      ${App.internas() ? f('natureza', 'Natureza', [op('', 'Internas e externas', F.natureza), op('INTERNA', 'Internas', F.natureza), op('EXTERNA', 'Externas', F.natureza)]) : ''}
      ${f('regional', 'Regional', [op('', 'Todas as regionais', F.regional), ...App.regionais().map(r => op(r, r, F.regional))])}
      ${f('municipio', 'Município', [op('', 'Todos os municípios', F.municipio), ...App.municipiosDe(F.regional).map(s => op(s.id, s.nome, F.municipio))])}
      ${f('pasta', 'Pasta', [op('', 'Todas as pastas', F.pasta), ...emOrdem(R.pastas).map(s => op(s.id, s.nome, F.pasta))])}
      ${App.internas() ? f('setor', 'Setor', [op('', 'Todos os setores', F.setor), ...R.setores.map(s => op(s.id, s.nome, F.setor))]) : ''}
      ${f('tipo', 'Tipo', [op('', 'Todos os tipos', F.tipo), ...App.tiposVisiveis().map(s => op(s.id, s.nome, F.tipo))])}
      <label class="flex items-center gap-2 text-xs text-slate-700 px-1"><input type="checkbox" id="f-minhas" name="minhas" data-m="filtrar" ${F.minhas ? h`checked` : ''} /> Só as minhas</label>
      ${App.pode('demanda_criar') ? h`<button type="button" data-a="ir" data-tela="nova" class="${C.pri} ml-auto"><i class="fa-solid fa-plus"></i> Nova demanda</button>` : ''}
    </div><div id="lista" class="space-y-4"></div></div>`);
    listar();
  };
  function listar() {
    const F = App.filtros, R = App.R, q = SRV.semAcento(F.q);
    if (!App.internas()) F.natureza = F.setor = '';
    const ls = R.demandas.filter(d => {
      const s = App.sit(d);
      if (F.status === 'ABERTAS' ? !App.aberta(d) : F.status && d.status !== F.status) return false;
      if (F.sit === 'ATRASADA' && s.cod !== 'ATRASADA') return false;
      if (F.sit === 'A_VENCER' && !(['NO_PRAZO', 'VENCE_HOJE'].includes(s.cod) && s.restam <= R.config.diasAviso)) return false;
      if (F.sit === 'SEM_PRAZO' && s.cod !== 'SEM_PRAZO') return false;
      if (F.sit === 'COBRAR' && !(App.aberta(d) && d.proximaCobranca && d.proximaCobranca <= R.hoje)) return false;
      if ((F.natureza && d.natureza !== F.natureza) || (F.setor && d.setorId !== F.setor) || (F.tipo && d.tipoId !== F.tipo)) return false;
      if (F.regional && App.regional(d) !== F.regional) return false;
      if ((F.municipio && d.municipioId !== F.municipio) || (F.pasta && d.pastaId !== F.pasta)) return false;
      if (F.minhas && d.criadorId !== R.eu.id && d.responsavelId !== R.eu.id) return false;
      if (q && !SRV.semAcento([d.codigo, App.titulo(d), d.descricao, d.protocolo, App.local(d), App.refsTxt(d), ...d.historico.map(i => i.protocolo || '')].join(' ')).includes(q)) return false;
      return true;
    }).sort((a, b) => App.aberta(b) - App.aberta(a) || (App.aberta(a) ? App.porPrazo(a, b) : (b.encerradaEm || b.criadaEm).localeCompare(a.encerradaEm || a.criadaEm)));
    pintar('lista', ls.length ? h`<p class="text-xs text-slate-600">${plural(ls.length, 'demanda encontrada', 'demandas encontradas')}, por prazo.</p>${ls.slice(0, F.n).map(cartao)}${ls.length > F.n ? h`<div class="text-center"><button type="button" data-a="maisLista" class="${C.sec}">Mostrar mais ${Math.min(30, ls.length - F.n)}</button></div>` : ''}`
      : vazio(R.demandas.length ? 'Nenhuma demanda atende a estes filtros.' : 'Nenhuma demanda cadastrada ainda. Use "Nova demanda" para começar.'));
  }
  App.mudancas.filtrar = el => { App.filtros[el.name] = el.type === 'checkbox' ? el.checked : el.value; App.filtros.n = 30; if (el.name === 'regional') trocarRegional(App.filtros, App.telas.demandas, 'f-regional'); else listar(); };
  // A regional limita a lista de municípios; um município de outra regional é desmarcado
  const trocarRegional = App.trocarRegional = (F, redesenhar, id) => { if (F.municipio && !App.municipiosDe(F.regional).some(m => m.id === F.municipio)) F.municipio = ''; redesenhar(); $(id).focus(); };
  App.digitacoes.filtrarTexto = el => { App.filtros.q = el.value; App.filtros.n = 30; listar(); };
  App.acoes.maisLista = () => { App.filtros.n += 30; listar(); };

  App.telas.recebimento = function () {
    const ls = App.aReceber().sort(App.porPrazo);
    pintar('conteudo', h`<div class="space-y-4"><div class="p-3.5 rounded-2xl border border-blue-200 bg-blue-50 text-blue-900 text-xs"><strong>${App.nomeSetor(App.R.eu.setorId)}:</strong> ao confirmar, seu nome, a data e a hora ficam registrados e quem enviou recebe o aviso de recebimento.</div>${ls.length ? ls.map(cartao) : vazio('Nenhuma demanda aguarda recebimento no seu setor.')}</div>`);
  };
  App.acoes.receber = el => agir('confirmarRecebimento', { id: el.dataset.id }, 'Recebimento confirmado. O setor de origem foi avisado.');

  // ================================================================== cadastro e edição
  App.telas.nova = function () {
    const R = App.R, d = App.V.id ? App.demanda(App.V.id) : null, orig = !d && App.V.origem ? App.demanda(App.V.origem) : null;
    App.V.aberta = true;
    const fixo = k => (d && d[k] ? { travado: true, nota: 'Não muda depois do cadastro.' } : {});
    const nat = d ? d.natureza : orig ? 'INTERNA' : 'EXTERNA', comNat = App.internas() || nat === 'INTERNA';
    const bloco = (n, t, corpo) => h`<section class="${C.cartao} overflow-hidden"><div class="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2.5"><span data-num class="w-6 h-6 rounded-lg bg-brand text-white text-xs font-extrabold flex items-center justify-center">${n}</span><h2 class="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-800">${t}</h2></div><div class="p-5 space-y-4">${corpo}</div></section>`;
    pintar('conteudo', h`<form id="f-dem" class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start" novalidate><div class="lg:col-span-8 space-y-6">
      ${bloco(1, 'Identificação', h`
        ${comNat ? h`<fieldset><legend class="${C.rot}">Natureza *</legend><div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${[['EXTERNA', 'Externa', `Depende da ${R.config.concessionaria}`], ['INTERNA', 'Interna', 'Tramita só entre os setores']].map(([v, t, s]) => h`<label class="flex items-start gap-3 p-3 rounded-xl border border-slate-300 cursor-pointer has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50"><input type="radio" name="natureza" value="${v}" data-m="natureza" ${v === nat ? h`checked` : ''} class="mt-0.5" /><span><strong class="block text-sm">${t}</strong><span class="text-[11px] text-slate-600">${s}</span></span></label>`)}</div></fieldset>` : h`<input type="hidden" hidden name="natureza" value="EXTERNA" />`}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">${campo('Município', 'municipioId', { obrig: true, id: 'd-mun', opcoes: doCadastro('municipios', d ? d.municipioId : orig && orig.municipioId), muda: 'localDem', ...fixo('municipioId') })}${campo('Pasta', 'pastaId', { obrig: true, id: 'd-pasta', opcoes: doCadastro('pastas', d ? d.pastaId : orig && orig.pastaId), muda: 'localDem', ...fixo('pastaId') })}</div>
        ${campo('Tipo de demanda', 'tipoId', { obrig: true, id: 'd-tipo', opcoes: '', muda: 'tipoDem' })}
        ${campo('Descrição', 'descricao', { obrig: true, linhas: 5, max: 8000, valor: d && d.descricao })}`)}
      ${bloco(2, 'Referências', h`<div data-refs class="space-y-3"></div><button type="button" data-a="maisRef" class="${C.sec}"><i class="fa-solid fa-plus"></i> Incluir outra referência</button>`)}
      <div id="d-prot">${bloco(3, 'Protocolo da concessionária', campo('Número do protocolo', 'protocolo', { max: 60, valor: d && d.protocolo, nota: 'Pode ser preenchido depois, na edição.' }))}</div>
      ${d ? '' : bloco(4, 'Datas', h`${camposDatas({ pedidoEm: R.hoje, vencimento: '', realizadaEm: '' }, 'datasDem')}<div id="d-sug"></div>`)}
      ${d ? '' : h`${bloco(5, 'Anexos', App.anexador('Arquivos'))}<div id="d-dest">${bloco(6, 'Destino e associação', h`<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">${campo('Setor de destino', 'setorId', { obrig: true, id: 'd-setor', opcoes: setoresAtivos(R.eu.setorId), muda: 'setorDem' })}${campo('Responsável', 'responsavelId', { id: 'd-resp', opcoes: '', nota: 'Opcional. Só usuários do setor de destino.' })}</div><div id="d-vinc"></div>`)}</div>`}
      </div>
      <aside class="lg:col-span-4 lg:sticky lg:top-28"><div class="${C.cartao} overflow-hidden"><div class="px-5 py-4 bg-slate-900 text-white"><span class="text-[10px] font-bold uppercase tracking-wider text-amber-300 block">${d ? d.codigo : 'Nova demanda'}</span><h2 class="text-sm font-extrabold">${d ? 'Editar demanda' : 'Resumo da demanda'}</h2></div>
        <div class="p-5 space-y-4"><div id="d-resumo"></div><div data-erro role="alert" class="hidden p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold"></div>
        <button type="submit" class="${C.pri} w-full !py-3 !text-sm"><i class="fa-solid ${d ? 'fa-floppy-disk' : 'fa-paper-plane'} text-amber-300"></i> ${d ? 'Salvar alterações' : 'Cadastrar demanda'}</button>
        <button type="button" data-a="ir" data-tela="demandas" class="${C.sec} w-full">Cancelar</button></div></div></aside></form>`);
    const f = $('f-dem');
    const refs = d ? d.referencias : orig ? orig.referencias : [];
    (refs.length ? refs : [{}]).forEach(x => linhaRef(f, x));
    f._anexos = []; f._dem = d;
    tiposDoForm(f, d && d.tipoId);
    if (!d) { respDoForm(f); vincDoForm(f, orig); } else respDoForm(f);
    resumo(f);
    f.addEventListener('submit', ev => {
      ev.preventDefault();
      App.enviar(f, async () => {
        const p = App.dadosDe(f);
        if (d) { p.id = d.id; p.versao = d.versao; p.responsavelId = d.responsavelId; } else if (p.natureza === 'INTERNA' && f._vinc) p.vinculoId = f._vinc;
        const r = await App.T.acao(d ? 'editarDemanda' : 'criarDemanda', p);
        App.V = { tela: 'demanda', id: r.id };
        await App.atualizar(true); window.scrollTo(0, 0);
        toast(d ? 'Alterações salvas.' : `Demanda ${r.codigo} cadastrada.`);
        if (r.aviso) toast(r.aviso, 'aviso');
      });
    });
  };
  const natDe = f => (f.querySelector('[name=natureza]:checked') || f.querySelector('[name=natureza]')).value;
  App.mudancas.localDem = el => resumo(el.form);
  function tiposDoForm(f, atual) {
    const n = natDe(f), ts = App.R.tipos.filter(t => (t.ativo || t.id === atual) && (t.natureza === n || t.natureza === 'AMBAS'));
    pintar('d-tipo', h`<option value="">Selecione</option>${ts.map(t => op(t.id, t.nome, atual))}`);
    $('d-prot').classList.toggle('hidden', n !== 'EXTERNA');
    if ($('d-dest')) $('d-dest').classList.toggle('hidden', n !== 'INTERNA');
    // Protocolo só existe nas externas e destino só nas internas: a numeração acompanha os blocos visíveis
    [...f.querySelectorAll('[data-num]')].filter(x => !x.closest('.hidden')).forEach((x, i) => { x.textContent = i + 1; });
  }
  function respDoForm(f) {
    if (!$('d-resp')) return;
    pintar('d-resp', h`<option value="">Definir depois</option>${App.R.usuarios.filter(u => u.ativo && u.setorId === f.elements.setorId.value).map(u => op(u.id, u.nome))}`);
  }
  function vincDoForm(f, o) {
    f._vinc = o ? o.id : null;
    pintar('d-vinc', o ? h`<span class="${C.rot}">Demanda associada</span><div class="flex flex-wrap items-center gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs"><span>Esta demanda</span><select name="vinculoTipo" aria-label="Tipo de associação" class="${C.filtro}">${Object.entries(SRV.VINCULOS).map(([k, v]) => op(k, v[0].toLowerCase(), 'RELACIONADA'))}</select><strong class="font-mono">${o.codigo}</strong><span class="flex-1 min-w-[120px]">${App.titulo(o)}, ${App.nomeMunicipio(o.municipioId)}</span><button type="button" data-a="tirarVinc" class="text-rose-700 font-bold">Remover</button></div>` : App.buscador('demForm', 'Associar a outra demanda', 'Opcional: código, tipo, município ou protocolo'));
  }
  App.acoes.tirarVinc = el => vincDoForm(el.closest('form'), null);
  const buscaDem = (q, exceto) => App.R.demandas.filter(d => d.id !== exceto && SRV.semAcento(`${d.codigo} ${App.titulo(d)} ${App.nomeMunicipio(d.municipioId)} ${d.protocolo} ${d.descricao}`).includes(q)).map(d => ({ id: d.id, cod: d.codigo, txt: `${App.titulo(d)}, ${App.nomeMunicipio(d.municipioId)}: ${App.trecho(d, 60)}` }));
  App.fontes.demForm = q => buscaDem(q); App.escolhas.demForm = (id, f) => vincDoForm(f, App.demanda(id));
  // Cada linha: dropdown com as referências do cadastro + valor
  function linhaRef(f, x) {
    const l = document.createElement('div');
    l.className = 'flex flex-wrap sm:flex-nowrap items-center gap-2';
    const rs = App.R.referencias.filter(r => r.ativo || r.id === x.refId).sort((a, b) => a.descricao.localeCompare(b.descricao, 'pt-BR'));
    pintar(l, h`<select aria-label="Referência" class="${C.campo} font-semibold sm:!w-2/5 sm:shrink-0"><option value="">Selecione a referência</option>${rs.map(r => op(r.id, r.descricao, x.refId))}</select><input type="text" maxlength="200" autocomplete="off" aria-label="Valor da referência" placeholder="Valor" value="${x.valor}" class="${C.campo} flex-1 !w-auto min-w-0" /><button type="button" data-a="tirarRef" aria-label="Remover referência" class="p-2 text-rose-700 shrink-0"><i class="fa-solid fa-trash"></i></button>`);
    f.querySelector('[data-refs]').append(l);
    return l;
  }
  App.acoes.maisRef = el => linhaRef(el.closest('form'), {}).querySelector('select').focus();
  App.acoes.tirarRef = el => { const f = el.closest('form'); el.parentElement.remove(); if (!f.querySelector('[data-refs]').children.length) linhaRef(f, {}); };
  App.mudancas.natureza = el => { tiposDoForm(el.form); resumo(el.form); };
  App.mudancas.tipoDem = el => resumo(el.form);
  App.mudancas.setorDem = el => { respDoForm(el.form); resumo(el.form); };
  App.mudancas.datasDem = el => resumo(el.form);
  function camposDatas(d, muda, prazoTravado) {
    const hoje = App.R.hoje;
    return h`<div class="grid grid-cols-1 sm:grid-cols-3 gap-4">${campo('Data do pedido', 'pedidoEm', { obrig: true, tipo: 'date', valor: d.pedidoEm, maxv: hoje, muda })}${campo('Prazo informado', 'vencimento', { tipo: 'date', valor: d.vencimento, muda, travado: prazoTravado, nota: prazoTravado ? 'Seu perfil não permite mudar um prazo já informado.' : 'Deixe vazio se ainda não houver.' })}${campo('Data da realização', 'realizadaEm', { tipo: 'date', valor: d.realizadaEm, maxv: hoje, muda, nota: 'Preencha quando o serviço for feito.' })}</div>`;
  }
  // Sugere a data pelo prazo padrão do tipo; só entra no campo se a pessoa pedir
  function sugerirPrazo(f) {
    const e = f.elements, t = App.R.tipos.find(x => x.id === e.tipoId.value);
    const s = t && !e.vencimento.value && PRZ.dataValida(e.pedidoEm.value) ? PRZ.vencimento(e.pedidoEm.value, t.prazoQtd, t.prazoUnidade, App.cal, { prorrogar: App.R.config.prorrogarCorridos }) : '';
    pintar('d-sug', s ? h`<div class="flex flex-wrap items-center gap-2 text-xs text-slate-600"><span>Prazo padrão deste tipo: ${App.prazoTxt(t)}, em <strong>${br(s)}</strong>.</span><button type="button" data-a="usarSugestao" data-v="${s}" class="${C.sec}">Usar esta data</button></div>` : '');
  }
  App.acoes.usarSugestao = el => { const f = el.closest('form'); f.elements.vencimento.value = el.dataset.v; resumo(f); };
  function resumo(f) {
    if (f._dem) return pintar('d-resumo', h`<p class="text-xs text-slate-600">As datas mudam pelo botão "Datas", na tela da demanda. O código não muda com a edição.</p>`);
    const e = f.elements, R = App.R, acha = (l, id) => R[l].find(x => x.id === id), nm = R.config.nomenclatura, interna = natDe(f) === 'INTERNA', setorId = interna ? e.setorId.value : R.eu.setorId, v = e.vencimento.value;
    const prev = e.municipioId.value && e.pastaId.value ? SRV.montarCodigo(nm, { seq: R.proximos[nm.reinicio], hoje: R.hoje, municipio: acha('municipios', e.municipioId.value), pasta: acha('pastas', e.pastaId.value), setor: acha('setores', setorId), natureza: natDe(f) }) : '';
    sugerirPrazo(f);
    pintar('d-resumo', h`${prev ? h`<p class="text-xs text-slate-600 mb-3">Código previsto: <strong class="font-mono text-slate-900">${prev}</strong></p>` : ''}
      <div class="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900"><div class="text-[10px] font-bold uppercase">Prazo informado</div><div class="text-2xl font-extrabold">${v ? br(v) : 'Sem prazo'}</div></div>
      ${v && v < R.hoje && !e.realizadaEm.value ? h`<p class="text-[11px] font-bold text-rose-700 mt-2">Esta demanda já entra em atraso.</p>` : ''}
      <p class="text-xs text-slate-600 mt-3">${interna ? 'Será avisado o setor' : 'Fica no seu setor,'} <strong>${App.nomeSetor(setorId)}</strong>${interna && setorId === R.eu.setorId ? ' (o seu, com recebimento já confirmado)' : ''}.</p>`);
  }
  App.acoes.editar = el => App.ir('nova', el.dataset.id);
  App.acoes.derivar = el => { App.V = { tela: 'nova', id: null, origem: el.dataset.id }; window.scrollTo(0, 0); return App.atualizar(true); };

  // ================================================================== detalhe
  const REG = { OBSERVACAO: ['Observação', 'fa-comment', 'bg-slate-600'], COBRANCA: ['Cobrança', 'ic-cobranca', 'bg-amber-600'], RESPOSTA: ['Resposta', 'fa-reply', 'bg-emerald-600'], SISTEMA: ['Registro do sistema', 'fa-gear', 'bg-slate-400'] };
  App.telas.demanda = function () {
    const d = App.demanda(App.V.id);
    if (!d) { App.V = { tela: 'demandas', id: null }; return App.telas.demandas(); }
    const R = App.R, ab = App.aberta(d), at = App.podeAtuar(d), vs = App.vinculosDe(d), eu = R.eu;
    const b = (a, ic, t, cls, ex) => h`<button type="button" data-a="${a}" data-id="${d.id}" ${ex || ''} class="${cls || C.sec}"><i class="fa-solid ${ic}"></i> ${t}</button>`;
    const info = (r, v) => h`<div class="flex justify-between gap-3 text-xs"><dt class="text-slate-500 shrink-0">${r}</dt><dd class="font-semibold text-slate-900 text-right break-words min-w-0">${v}</dd></div>`;
    const recebida = d.status !== 'ABERTA';
    pintar('conteudo', h`<div class="space-y-5"><section class="${C.cartao} p-5 space-y-4">
      <div class="flex flex-wrap items-center gap-2"><span class="font-mono font-extrabold text-sm">${d.codigo}</span>${App.seloStatus(d)}${seloMotivo(d)}${seloPrazo(d)}${seloNat(d)}</div>
      <div><h2 class="text-lg font-extrabold text-slate-900">${App.titulo(d)}</h2><p class="text-xs text-slate-600 mt-0.5">${App.local(d)}</p></div>
      <div class="flex flex-wrap gap-2">
        ${d.status === 'ABERTA' && d.setorId === eu.setorId && App.pode('demanda_receber') ? b('receber', 'fa-check', 'Confirmar recebimento', C.ok) : ''}
        ${ab && recebida && at && App.pode('demanda_concluir') ? b('encerrar', 'fa-lock', 'Encerrar demanda', C.ok) : ''}
        ${ab && App.pode('demanda_editar') && (at || (d.criadorId === eu.id && !recebida)) ? b('editar', 'fa-pen', 'Editar') : ''}
        ${ab && at && App.pode('demanda_editar') ? b('responsavel', 'fa-user-check', 'Responsável') : ''}
        ${ab && at && d.natureza === 'INTERNA' && App.pode('demanda_encaminhar') ? b('encaminhar', 'fa-share', 'Encaminhar') : ''}
        ${ab && at && App.pode('demanda_editar') ? b('datas', 'fa-calendar-days', 'Datas') : ''}
        ${d.status === 'ANDAMENTO' && d.natureza === 'EXTERNA' && at && App.pode('demanda_acompanhar') ? b('status', 'fa-hourglass-half', 'Aguardar concessionária', null, h`data-s="AGUARDANDO"`) : ''}
        ${d.status === 'AGUARDANDO' && at && App.pode('demanda_acompanhar') ? b('status', 'fa-play', 'Voltar para andamento', null, h`data-s="ANDAMENTO"`) : ''}
        ${b('imprimirFicha', 'fa-print', 'Imprimir ficha')}
        ${!ab && at && App.pode('demanda_concluir') && (d.status !== 'CANCELADA' || App.pode('demanda_cancelar')) ? b('reabrir', 'fa-lock-open', 'Reabrir com senha') : ''}
        ${ab && at && App.pode('demanda_cancelar') ? b('cancelar', 'fa-ban', 'Cancelar demanda', C.perigo) : ''}
      </div></section>
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"><div class="lg:col-span-8 space-y-5">
        <section class="${C.cartao} p-5"><h3 class="${C.h3} mb-2">Descrição</h3><p class="text-sm text-slate-700 whitespace-pre-wrap break-words">${d.descricao}</p>
          <div class="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-slate-100">${d.anexos.map(App.chipAnexo)}${!d.anexos.length ? h`<span class="text-[11px] text-slate-500">Nenhum anexo.</span>` : ''}${ab && App.pode('demanda_acompanhar') ? b('anexarDem', 'fa-paperclip', 'Anexar') : ''}</div></section>
        <section class="${C.cartao} p-5"><div class="flex flex-wrap items-center justify-between gap-2 mb-4"><h3 class="${C.h3}">Acompanhamento</h3>${ab && App.pode('demanda_acompanhar') ? h`<div class="flex flex-wrap gap-2">${b('acompanhar', 'fa-comment', 'Observação', null, h`data-tipo="OBSERVACAO"`)}${ab ? h`${b('acompanhar', 'ic-cobranca', 'Cobrança', C.pri, h`data-tipo="COBRANCA"`)}${b('acompanhar', 'fa-reply', 'Resposta', null, h`data-tipo="RESPOSTA"`)}` : ''}</div>` : ''}</div>
          <ol class="space-y-4">${d.historico.slice().reverse().map(i => h`<li class="flex gap-3"><span class="w-7 h-7 rounded-full ${REG[i.tipo][2]} text-white text-[11px] flex items-center justify-center shrink-0"><i class="fa-solid ${REG[i.tipo][1]}"></i></span><div class="min-w-0 flex-1 ${i.tipo === 'SISTEMA' ? '' : 'p-3 rounded-xl border border-slate-200 bg-slate-50'}"><div class="text-[11px] text-slate-500"><strong class="text-slate-700">${REG[i.tipo][0]}</strong> · ${App.nomeUsuario(i.userId)} · ${dataHora(i.em)}</div><div class="text-xs text-slate-800 whitespace-pre-wrap break-words mt-0.5">${App.detalheContato(i)}${i.texto}</div>${i.proximaCobranca ? h`<div class="text-[11px] text-slate-600 mt-1">Próxima cobrança: ${br(i.proximaCobranca)}</div>` : ''}${i.anexos.length ? h`<div class="flex flex-wrap gap-2 mt-2">${i.anexos.map(App.chipAnexo)}</div>` : ''}</div></li>`)}</ol></section>
      </div><aside class="lg:col-span-4 space-y-5">
        <section class="${C.cartao} overflow-hidden"><div class="px-5 py-4 bg-slate-900 text-white"><span class="text-[10px] font-bold uppercase tracking-wider text-amber-300 block">Prazo informado</span><div class="text-xl font-extrabold">${d.vencimento ? br(d.vencimento) : 'Sem prazo'}</div></div><dl class="p-5 space-y-2.5">
          ${info('Data do pedido', br(d.pedidoEm))}${info(App.rotRealizacao(d), br(d.realizadaEm))}${d.encerradaEm ? info('Encerrada em', dataHora(d.encerradaEm)) : ''}${d.motivoId ? info('Motivo', App.nomeMotivo(d)) : ''}${info('Município', App.nomeMunicipio(d.municipioId))}${info('Pasta', App.nomePasta(d.pastaId))}${info('Tipo', App.nomeTipo(d.tipoId))}${d.natureza === 'EXTERNA' ? info('Protocolo', d.protocolo || 'Não informado') : ''}${d.natureza === 'INTERNA' ? info('Origem', App.nomeSetor(d.setorOrigemId)) : ''}${info('Setor atual', App.nomeSetor(d.setorId))}${info('Responsável', d.responsavelId ? App.nomeUsuario(d.responsavelId) : 'Não definido')}${info('Cadastrada por', App.nomeUsuario(d.criadorId))}${ab ? info('Próxima cobrança', br(d.proximaCobranca)) : ''}</dl></section>
        ${d.natureza === 'INTERNA' || !recebida ? h`<section class="p-4 rounded-2xl border ${recebida ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900'} text-xs"><strong class="block mb-1"><i class="fa-solid ${recebida ? 'fa-circle-check' : 'fa-inbox'}"></i> ${recebida && d.recebidaEm ? 'Recebimento confirmado' : d.status === 'CANCELADA' ? 'Cancelada antes do recebimento' : 'Aguardando recebimento'}</strong>${d.recebidaEm ? h`${App.nomeUsuario(d.recebidaPorId)}, em ${dataHora(d.recebidaEm)}` : `Setor ${App.nomeSetor(d.setorId)}.`}</section>` : ''}
        <section class="${C.cartao} p-5"><h3 class="${C.h3} mb-3">Referências</h3>${d.referencias.length ? h`<dl class="space-y-2.5">${App.refsDe(d).map(x => h`<div class="text-xs"><dt class="text-slate-500">${x.descricao}</dt><dd class="font-semibold text-slate-900 break-words">${x.valor}</dd></div>`)}</dl>` : h`<p class="text-xs text-slate-500">Nenhuma referência informada.</p>`}</section>
        ${App.internas() ? h`<section class="${C.cartao} p-5"><h3 class="${C.h3} mb-3">Demandas associadas</h3>${vs.length ? h`<ul class="space-y-2">${vs.map(v => h`<li class="flex items-start justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs"><div class="min-w-0"><span class="text-slate-500">${v.rot}</span> ${v.outra ? h`<button type="button" data-a="abrir" data-id="${v.outra.id}" class="font-mono font-bold text-brand hover:underline">${v.cod}</button><div class="font-semibold">${App.titulo(v.outra)}</div><div class="mt-1">${App.seloStatus(v.outra)}</div>` : h`<strong class="font-mono">${v.cod}</strong><div class="text-slate-500">De outro setor</div>`}</div>${ab && App.pode('demanda_editar') && (at || d.criadorId === eu.id) ? h`<button type="button" data-a="desassociar" data-id="${v.id}" aria-label="Remover associação com ${v.cod}" class="text-rose-700 p-1"><i class="fa-solid fa-link-slash"></i></button>` : ''}</li>`)}</ul>` : h`<p class="text-xs text-slate-500">Nenhuma associação.</p>`}
          ${App.pode('demanda_editar') && (at || d.criadorId === eu.id) ? h`<div class="flex flex-wrap gap-2 mt-3">${ab && d.natureza === 'INTERNA' ? b('associar', 'fa-link', 'Associar') : ''}${App.internas() && App.pode('demanda_criar') ? b('derivar', 'fa-plus', 'Criar interna associada') : ''}</div>` : ''}</section>` : ''}
      </aside></div></div>`);
  };

  App.acoes.acompanhar = el => {
    const id = el.dataset.id, d = App.demanda(id), tipo = el.dataset.tipo, contato = tipo !== 'OBSERVACAO';
    modal({
      titulo: `${{ OBSERVACAO: 'Nova observação', COBRANCA: 'Registrar cobrança', RESPOSTA: 'Registrar resposta' }[tipo]}: ${d.codigo}`, icone: REG[tipo][1], botao: 'Registrar',
      corpo: h`${contato ? h`<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">${campo('Canal', 'canal', { opcoes: ops(SRV.CANAIS, 'EMAIL') })}${campo('Data do contato', 'data', { obrig: true, tipo: 'date', valor: App.R.hoje, maxv: App.R.hoje })}${campo('Contato', 'contato', { max: 120, dica: 'Nome ou área' })}${campo('Protocolo', 'protocolo', { max: 60 })}</div>` : ''}
        ${campo({ OBSERVACAO: 'Observação', COBRANCA: 'O que foi cobrado', RESPOSTA: 'Resposta recebida' }[tipo], 'texto', { obrig: true, linhas: 4, max: 4000 })}
        ${tipo === 'COBRANCA' ? campo('Próxima cobrança', 'proximaCobranca', { tipo: 'date', min: PRZ.somaDias(App.R.hoje, 1), nota: 'Opcional. No dia, o sistema avisa e mostra no painel.' }) : ''}${App.anexador()}`,
      enviar: p => agir('acompanhar', { ...p, id, tipo }, 'Registro incluído no acompanhamento.')
    });
  };
  App.acoes.status = el => agir('mudarStatus', { id: el.dataset.id, status: el.dataset.s }, 'Status atualizado.');
  App.acoes.anexarDem = el => modal({ titulo: 'Anexar arquivos', icone: 'fa-paperclip', corpo: App.anexador('Arquivos'), botao: 'Anexar', enviar: p => agir('anexar', { ...p, id: el.dataset.id }, 'Anexos incluídos.') });
  App.acoes.encaminhar = el => {
    const d = App.demanda(el.dataset.id);
    modal({ titulo: `Encaminhar ${d.codigo}`, icone: 'fa-share', botao: 'Encaminhar e avisar o setor', corpo: h`${campo('Novo setor', 'setorId', { obrig: true, opcoes: h`<option value="">Selecione</option>${setoresAtivos('', d.setorId)}` })}${campo('Motivo', 'motivo', { obrig: true, linhas: 3, max: 1000 })}<p class="text-[11px] text-slate-600">O novo setor precisará confirmar o recebimento. O prazo não muda.</p>`, enviar: async p => { await App.T.acao('encaminhar', { ...p, id: d.id }).then(async r => { await App.atualizar(true); toast('Demanda encaminhada.'); if (r.aviso) toast(r.aviso, 'aviso'); }); } });
  };
  App.acoes.responsavel = el => {
    const d = App.demanda(el.dataset.id);
    modal({ titulo: `Responsável por ${d.codigo}`, icone: 'fa-user-check', largura: 'max-w-md', corpo: campo('Responsável', 'responsavelId', { opcoes: [op('', 'Não definido', d.responsavelId), ...App.R.usuarios.filter(u => u.ativo && u.setorId === d.setorId).map(u => op(u.id, u.nome, d.responsavelId))], nota: `Usuários ativos de ${App.nomeSetor(d.setorId)}.` }), enviar: p => agir('editarDemanda', { ...d, ...p }, 'Responsável atualizado.') });
  };
  App.acoes.datas = el => {
    const d = App.demanda(el.dataset.id), travado = Boolean(d.vencimento) && !App.pode('demanda_prazo');
    modal({ titulo: `Datas de ${d.codigo}`, icone: 'fa-calendar-days', botao: 'Salvar datas', corpo: h`${camposDatas(d, null, travado)}${d.vencimento && !travado ? campo('Justificativa', 'motivo', { linhas: 2, max: 1000, nota: 'Obrigatória se você mudar o prazo já informado.' }) : ''}`, enviar: p => agir('alterarDatas', { ...p, id: d.id }, 'Datas atualizadas.') });
  };
  const RESP = 'px-4 py-3 rounded-xl border-2 text-sm font-bold inline-flex items-center justify-center gap-2 transition', RESP_SIM = 'border-brand bg-brand text-white', RESP_NAO = 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50';
  const resposta = (v, ic, txt) => h`<button type="button" data-a="atendida" data-v="${v}" aria-pressed="false" class="${RESP} ${RESP_NAO}"><i class="fa-solid ${ic}"></i> ${txt}</button>`;
  // A resposta define os campos; trocar de resposta mantém o resultado e os comprovantes
  App.acoes.atendida = el => {
    const f = el.closest('form'), v = el.dataset.v;
    f.elements.atendida.value = v;
    f.querySelectorAll('[data-a=atendida]').forEach(x => { x.setAttribute('aria-pressed', String(x === el)); x.className = `${RESP} ${x === el ? RESP_SIM : RESP_NAO}`; });
    f.querySelectorAll('[data-se]').forEach(x => { const fora = !x.dataset.se.split(' ').includes(v); x.classList.toggle('hidden', fora); x.querySelectorAll('input,select,textarea').forEach(y => { y.disabled = fora; }); }); // campo desabilitado não é validado
    f.querySelector('[type=submit]').classList.remove('hidden');
    f.querySelector('[data-erro]').classList.add('hidden');
  };
  App.acoes.encerrar = el => {
    const d = App.demanda(el.dataset.id);
    const m = modal({
      titulo: `Encerrar ${d.codigo}`, icone: 'fa-lock', botao: 'Encerrar demanda', classeBotao: C.ok,
      corpo: h`<fieldset><legend class="${C.rot}">Demanda atendida? *</legend><input type="hidden" name="atendida" value="" /><div class="grid grid-cols-2 gap-3">${resposta('SIM', 'fa-check', 'Sim')}${resposta('NAO', 'fa-xmark', 'Não')}</div></fieldset>
        <div data-se="SIM" class="hidden">${campo('Data da realização', 'realizadaEm', { obrig: true, tipo: 'date', valor: d.realizadaEm || App.R.hoje, maxv: App.R.hoje, min: d.pedidoEm, nota: 'O atraso é medido até esta data.' })}</div>
        <div data-se="NAO" class="hidden">${campo('Motivo', 'motivoId', { obrig: true, opcoes: h`<option value="">Selecione</option>${App.R.motivos.filter(x => x.ativo && !x.atendida).map(x => op(x.id, x.descricao))}`, nota: 'O atraso é medido até hoje, data do encerramento.' })}</div>
        <div data-se="SIM NAO" class="hidden space-y-4">${campo('Resultado', 'resultado', { linhas: 3, max: 4000, nota: 'Opcional.' })}${App.anexador('Comprovantes')}<p class="text-[11px] text-slate-600">Depois de encerrada, a demanda fica bloqueada. Para reabrir, o sistema pede a senha.</p></div>`,
      enviar: async p => {
        try { await agir('encerrar', { ...p, id: d.id }, 'Demanda encerrada.'); } catch (e) {
          if (e.codigo !== 'DEPENDENCIA') throw e;
          App.confirmar('Há dependência em aberto', `${e.message} Quer encerrar mesmo assim? Isso ficará no histórico.`, 'Encerrar mesmo assim', async () => { await agir('encerrar', { ...p, id: d.id, forcar: true }, 'Demanda encerrada.'); setTimeout(App.fecharModais); });
          return false;
        }
      }
    });
    m.querySelector('[type=submit]').classList.add('hidden'); // aparece com a resposta
    m.querySelector('[data-a=atendida]').focus();
  };
  App.acoes.reabrir = el => {
    const d = App.demanda(el.dataset.id);
    modal({ titulo: `Reabrir ${d.codigo}`, icone: 'fa-lock-open', botao: 'Reabrir demanda', largura: 'max-w-md', corpo: h`${campo('Motivo', 'motivo', { obrig: true, linhas: 3, max: 1000 })}${campo('Sua senha', 'senha', { obrig: true, tipo: 'password', auto: 'current-password', nota: 'A mesma que você usa para entrar no sistema.' })}`, enviar: p => agir('reabrir', { ...p, id: d.id }, 'Demanda reaberta.') });
  };
  const comMotivo = (acao, titulo, botao, msg, perigo) => el => { const d = App.demanda(el.dataset.id); modal({ titulo: `${titulo} ${d.codigo}`, icone: perigo ? 'fa-ban' : 'fa-rotate-left', botao, classeBotao: perigo ? C.perigo : C.pri, corpo: campo('Motivo', 'motivo', { obrig: true, linhas: 3, max: 1000 }), enviar: p => agir(acao, { ...p, id: d.id }, msg) }); };
  App.acoes.cancelar = comMotivo('cancelar', 'Cancelar', 'Cancelar esta demanda', 'Demanda cancelada.', true);
  App.acoes.associar = el => {
    const d = App.demanda(el.dataset.id), os = Object.entries(SRV.VINCULOS).flatMap(([k, [a, b]]) => (a === b ? [op(k, a)] : [op(k, a), op(k + ':inv', b)]));
    modal({ titulo: `Associar ${d.codigo}`, icone: 'fa-link', botao: 'Associar', corpo: h`${campo('Esta demanda', 'tipo', { opcoes: os })}<div data-escolhida></div>${App.buscador('demModal', 'Outra demanda', 'Código, tipo, município ou protocolo')}<p class="text-[11px] text-slate-600">Com "Depende de", o sistema alerta se você tentar encerrar antes da outra.</p>`, enviar: (p, f) => { if (!f._outra) throw new Error('Busque e escolha a outra demanda.'); const [tipo, inv] = p.tipo.split(':'); return agir('associar', { id: d.id, outraId: f._outra, tipo, inverso: Boolean(inv) }, 'Demandas associadas.'); } });
  };
  App.fontes.demModal = q => buscaDem(q, App.V.id);
  App.escolhas.demModal = (id, f) => { f._outra = id; const o = App.demanda(id); pintar(f.querySelector('[data-escolhida]'), h`<div class="p-3 rounded-xl border border-blue-200 bg-blue-50 text-xs"><strong class="font-mono">${o.codigo}</strong> ${App.titulo(o)}, ${App.nomeMunicipio(o.municipioId)}</div>`); };
  App.acoes.desassociar = el => App.confirmar('Remover associação', 'A remoção fica registrada no histórico das duas demandas.', 'Remover', () => agir('desassociar', { id: el.dataset.id }, 'Associação removida.'), 'fa-link-slash');

  // ================================================================== cadastros base
  let aba = 'usuarios', buscaMun = '';
  const abas = (lista, atual, acao) => h`<div class="flex flex-wrap gap-2 ${C.cartao} p-2">${lista.map(([k, ic, t]) => h`<button type="button" data-a="${acao}" data-k="${k}" ${k === atual ? h`aria-current="true"` : ''} class="px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${k === atual ? 'bg-brand text-white' : 'text-slate-700 hover:bg-slate-100'}"><i class="fa-solid ${ic}"></i>${t}</button>`)}</div>`;
  const ativoSelo = a => selo(a ? 'Ativo' : 'Inativo', a ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600');
  const tabela = (cab, ls) => h`<div class="overflow-x-auto"><table class="w-full text-left text-xs"><thead class="${C.thead}"><tr>${cab.map(t => h`<th scope="col" class="${C.th}">${t}</th>`)}</tr></thead><tbody class="divide-y divide-slate-100">${ls}</tbody></table></div>`;
  const bt = (a, id, t, cls, ex) => h`<button type="button" data-a="${a}" data-id="${id}" ${ex || ''} class="${cls || C.sec}">${t}</button>`;
  App.acoes.abaCad = el => { aba = el.dataset.k; App.telas.cadastros(); };
  App.telas.cadastros = function () {
    const R = App.R;
    const topo = (t, s, acao, botao) => h`<div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="text-sm font-extrabold">${t}</h2><p class="text-[11px] text-slate-500 mt-0.5">${s}</p></div><button type="button" data-a="${acao}" class="${C.pri}"><i class="fa-solid fa-plus"></i> ${botao}</button></div>`;
    const cad = (acao, lista, r) => h`<td class="p-3 text-right whitespace-nowrap space-x-1">${bt(acao, r.id, 'Editar')}${bt('excluirCad', r.id, 'Excluir', C.perigo, h`data-l="${lista}"`)}</td>`;
    const nomeSigla = (l, t, s, acao, botao) => h`${topo(t, s, acao, botao)}${tabela(['Sigla', 'Nome', 'Demandas', 'Situação', ''], emOrdem(R[l]).map(x => h`<tr><td class="p-3 font-mono font-bold">${x.sigla || '—'}</td><td class="p-3 font-semibold">${x.nome}</td><td class="p-3">${R.demandas.filter(d => (l === 'pastas' ? d.pastaId : d.municipioId) === x.id).length}</td><td class="p-3">${ativoSelo(x.ativo)}</td>${cad(acao, l, x)}</tr>`))}`;
    const descricoes = (l, t, s, acao, botao, usa) => h`${topo(t, s, acao, botao)}${tabela(['Descrição', 'Demandas', 'Situação', ''], R[l].slice().sort((a, b) => a.descricao.localeCompare(b.descricao, 'pt-BR')).map(x => h`<tr><td class="p-3 font-semibold">${x.descricao}</td><td class="p-3">${R.demandas.filter(d => usa(d, x.id)).length}</td><td class="p-3">${ativoSelo(x.ativo)}</td>${x.atendida ? h`<td class="p-3 text-right text-[11px] text-slate-500">Fixo</td>` : cad(acao, l, x)}</tr>`))}`;
    const corpo = {
      usuarios: () => h`${topo('Usuários', 'Senhas guardadas com PBKDF2-SHA256, 600 mil iterações e sal individual. Nem o administrador consegue vê-las.', 'editarUsuario', 'Novo usuário')}${tabela(['Nome', 'Login', 'Setor', 'Perfil', 'Último acesso', 'Situação', ''], R.usuarios.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map(u => h`<tr><td class="p-3"><strong>${u.nome}</strong><div class="text-slate-500">${[u.cargo, u.email].filter(Boolean).join(' · ')}</div></td><td class="p-3 font-mono">${u.login}</td><td class="p-3">${App.nomeSetor(u.setorId)}</td><td class="p-3">${SRV.PERFIS[u.perfil]}</td><td class="p-3 whitespace-nowrap">${u.ultimoAcesso ? dataHora(u.ultimoAcesso) : 'Nunca entrou'}</td><td class="p-3">${ativoSelo(u.ativo)}</td><td class="p-3 text-right whitespace-nowrap space-x-1">${bt('editarUsuario', u.id, 'Editar')}${u.id === R.eu.id ? '' : h`${bt('redefinir', u.id, 'Redefinir senha')}${bt('excluirUsuario', u.id, 'Excluir', C.perigo)}`}</td></tr>`))}`,
      setores: () => h`${topo('Setores', 'Os avisos de recebimento vão para os usuários ativos do setor de destino.', 'editarSetor', 'Novo setor')}${tabela(['Sigla', 'Nome', 'Usuários ativos', 'Situação', ''], R.setores.map(s => { const n = R.usuarios.filter(u => u.ativo && u.setorId === s.id).length; return h`<tr><td class="p-3 font-mono font-bold">${s.sigla}</td><td class="p-3 font-semibold">${s.nome}</td><td class="p-3">${n || h`<span class="text-amber-800 font-semibold">Nenhum: ninguém recebe os avisos</span>`}</td><td class="p-3">${ativoSelo(s.ativo)}</td>${cad('editarSetor', 'setores', s)}</tr>`; }))}`,
      municipios: () => h`<div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="text-sm font-extrabold">Municípios</h2><p class="text-[11px] text-slate-500 mt-0.5">${plural(R.municipios.filter(m => m.ativo).length, 'ativo', 'ativos')} de ${R.municipios.length}. Só os ativos aparecem no cadastro de demandas.</p></div>
        <div class="flex flex-wrap gap-2"><input id="mun-q" type="search" data-d="buscaMun" value="${buscaMun}" aria-label="Buscar município" placeholder="Município, CNPJ, parceiro ou regional" class="${C.filtro} !font-normal w-56" /><label class="${C.sec} cursor-pointer focus-within:ring-2 focus-within:ring-blue-500"><i class="fa-solid fa-upload"></i> Importar planilha<input type="file" accept=".xlsx" data-m="importarMun" class="sr-only" /></label><button type="button" data-a="editarMunicipio" class="${C.pri}"><i class="fa-solid fa-plus"></i> Novo município</button></div></div><div id="mun-lista"></div>`,
      pastas: () => nomeSigla('pastas', 'Pastas', 'Área a que a demanda pertence, como Saúde ou Educação. A sigla entra no código com {PASTA}.', 'editarPasta', 'Nova pasta'),
      referencias: () => descricoes('referencias', 'Referências', 'Itens do dropdown "Referências" da demanda. O valor é digitado em cada demanda.', 'editarRef', 'Nova referência', (d, id) => d.referencias.some(y => y.refId === id)),
      motivos: () => descricoes('motivos', 'Motivos de encerramento', 'Opções ao encerrar uma demanda não atendida. "Atendido" é fixo: o sistema usa na resposta "Sim". Um motivo inativo sai do dropdown e continua nas demandas que já o usam.', 'editarMotivo', 'Novo motivo', (d, id) => d.motivoId === id),
      tipos: () => h`${App.internas() ? '' : h`<p class="p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs">O módulo de demandas internas está desativado. Os tipos internos ficam guardados, mas não aparecem no cadastro de demandas.</p>`}${topo('Tipos de demanda', 'O prazo padrão só sugere uma data no cadastro da demanda. Confira os valores com as normas e contratos que você usa.', 'editarTipo', 'Novo tipo')}${tabela(['Tipo', 'Natureza', 'Prazo padrão', 'Situação', ''], R.tipos.map(t => h`<tr><td class="p-3 font-semibold">${t.nome}</td><td class="p-3">${NAT[t.natureza] || 'Ambas'}</td><td class="p-3">${App.prazoTxt(t)}</td><td class="p-3">${ativoSelo(t.ativo)}</td>${cad('editarTipo', 'tipos', t)}</tr>`))}`,
      feriados: () => { const ano = R.hoje.slice(0, 4); return h`${topo('Feriados', `Usados na sugestão de prazo em dias úteis e no atraso em dias úteis. Prazos já informados não mudam. Datas de ${ano}.`, 'editarFeriado', 'Novo feriado')}${tabela(['Data', 'Nome', 'Esfera', 'Repetição', 'Conta como feriado', ''], R.feriados.map(f => ({ f, d: PRZ.dataDoFeriado(f, +ano) || f.data })).map(({ f, d }) => h`<tr><td class="p-3 font-mono whitespace-nowrap">${br(d)}</td><td class="p-3 font-semibold">${f.nome}</td><td class="p-3">${f.esfera}</td><td class="p-3">${{ ANUAL: 'Todo ano', PASCOA: 'Móvel (Páscoa)', DATA: 'Só nesta data' }[f.regra]}</td><td class="p-3">${selo(f.ativo ? 'Sim' : 'Não', f.ativo ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600')}</td>${cad('editarFeriado', 'feriados', f)}</tr>`))}`; }
    }[aba]();
    pintar('conteudo', h`<div class="space-y-5">${abas([['usuarios', 'fa-users', 'Usuários'], ['setores', 'fa-building', 'Setores'], ['municipios', 'fa-map-location-dot', 'Municípios'], ['pastas', 'fa-folder', 'Pastas'], ['tipos', 'fa-tags', 'Tipos de demanda'], ['motivos', 'fa-lock', 'Motivos de encerramento'], ['referencias', 'fa-bookmark', 'Referências'], ['feriados', 'fa-calendar-xmark', 'Feriados']], aba, 'abaCad')}<div class="${C.cartao} p-5 space-y-4">${corpo}</div></div>`);
    if (aba === 'municipios') listarMun();
  };
  function mostrarSenha(u, senha) {
    modal({ titulo: 'Senha provisória', icone: 'fa-key', largura: 'max-w-md', corpo: h`<p class="text-sm text-slate-700">Entregue esta senha a <strong>${u}</strong>. Ela só aparece agora, e o sistema vai pedir uma nova na primeira entrada.</p><div class="flex items-center gap-2"><code class="flex-1 p-3 rounded-xl bg-slate-100 border border-slate-200 text-base font-mono font-bold select-all break-all" id="senha-prov">${senha}</code><button type="button" data-a="copiarSenha" class="${C.sec}"><i class="fa-solid fa-copy"></i> Copiar</button></div>` });
  }
  App.acoes.copiarSenha = async () => {
    const el = $('senha-prov');
    try { await navigator.clipboard.writeText(el.textContent); } catch (e) { const s = getSelection(); s.selectAllChildren(el); if (!document.execCommand('copy')) return toast('Selecione a senha e copie com Ctrl+C.', 'aviso'); s.removeAllRanges(); }
    toast('Senha copiada.');
  };
  const reg = (l, el) => App.R[l].find(x => x.id === el.dataset.id);
  App.acoes.editarUsuario = el => {
    const u = reg('usuarios', el) || { ativo: true, perfil: 'operador' };
    modal({ titulo: u.id ? 'Editar usuário' : 'Novo usuário', icone: 'fa-user', corpo: h`<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">${campo('Nome', 'nome', { obrig: true, max: 120, valor: u.nome, col: 'sm:col-span-2' })}${campo('Login', 'login', { obrig: true, max: 40, valor: u.login })}${campo('E-mail', 'email', { tipo: 'email', max: 120, valor: u.email })}${campo('Setor', 'setorId', { obrig: true, opcoes: h`<option value="">Selecione</option>${setoresAtivos(u.setorId)}` })}${campo('Cargo', 'cargo', { max: 80, valor: u.cargo })}${campo('Perfil', 'perfil', { opcoes: ops(SRV.PERFIS, u.perfil) })}${simNao('ativo', u.ativo)}</div>${u.id ? '' : h`<p class="text-[11px] text-slate-600">O sistema gera uma senha provisória ao salvar.</p>`}`,
      enviar: async p => { const r = await agir('salvarUsuario', { ...p, id: u.id }, 'Usuário salvo.'); if (r.senhaProvisoria) setTimeout(() => mostrarSenha(p.nome, r.senhaProvisoria)); } });
  };
  App.acoes.redefinir = el => { const u = reg('usuarios', el); App.confirmar('Redefinir senha', `A senha atual de ${u.nome} deixa de valer e as sessões abertas são encerradas.`, 'Redefinir senha', async () => { const r = await agir('redefinirSenha', { id: u.id }); setTimeout(() => mostrarSenha(u.nome, r.senhaProvisoria)); }, 'fa-key'); };
  App.acoes.excluirUsuario = el => { const u = reg('usuarios', el); App.confirmar('Excluir usuário', `A conta de ${u.nome} será excluída. Não é possível desfazer.`, 'Excluir usuário', () => agir('excluirUsuario', { id: u.id }, 'Usuário excluído.')); };
  App.acoes.editarSetor = el => { const s = reg('setores', el) || { ativo: true }; modal({ titulo: s.id ? 'Editar setor' : 'Novo setor', icone: 'fa-building', largura: 'max-w-md', corpo: h`${campo('Nome', 'nome', { obrig: true, max: 80, valor: s.nome })}<div class="grid grid-cols-2 gap-4">${campo('Sigla', 'sigla', { max: 10, valor: s.sigla })}${simNao('ativo', s.ativo)}</div>`, enviar: p => agir('salvarSetor', { ...p, id: s.id }, 'Setor salvo.') }); };
  const editarNomeSigla = (l, acao, novo, edita, ic) => el => { const s = reg(l, el) || { ativo: true }; modal({ titulo: s.id ? edita : novo, icone: ic, largura: 'max-w-md', corpo: h`${campo('Nome', 'nome', { obrig: true, max: 80, valor: s.nome })}<div class="grid grid-cols-2 gap-4">${campo('Sigla', 'sigla', { obrig: true, max: 6, valor: s.sigla, dica: 'Ex.: SAU' })}${simNao('ativo', s.ativo)}</div>${s.id ? h`<p class="text-[11px] text-slate-600">Mudar a sigla não altera o código das demandas já cadastradas.</p>` : ''}`, enviar: p => agir(acao, { ...p, id: s.id }, 'Cadastro salvo.') }); };
  function listarMun() {
    const q = SRV.semAcento(buscaMun), ms = emOrdem(App.R.municipios).filter(m => SRV.semAcento(`${m.nome} ${m.parceiro} ${m.regional} ${m.cnpj} ${SRV.formatarCnpj(m.cnpj)}`).includes(q));
    pintar('mun-lista', ms.length ? tabela(['Parceiro', 'Município', 'CNPJ', 'Ativo', 'Regional', ''], ms.map(m => h`<tr><td class="p-3 font-mono">${m.parceiro || '—'}</td><td class="p-3 font-semibold">${m.nome}</td><td class="p-3 font-mono whitespace-nowrap">${SRV.formatarCnpj(m.cnpj) || '—'}</td><td class="p-3">${selo(m.ativo ? 'Sim' : 'Não', m.ativo ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600')}</td><td class="p-3">${m.regional || '—'}</td><td class="p-3 text-right whitespace-nowrap space-x-1">${bt('editarMunicipio', m.id, 'Editar')}${bt('excluirCad', m.id, 'Excluir', C.perigo, h`data-l="municipios"`)}</td></tr>`)) : h`<p class="p-6 text-center text-xs text-slate-500">Nenhum município encontrado.</p>`);
  }
  App.digitacoes.buscaMun = el => { buscaMun = el.value; listarMun(); };
  App.acoes.editarMunicipio = el => {
    const m = reg('municipios', el) || { ativo: true }, regs = [...new Set(['LESTE', 'OESTE', ...App.R.municipios.map(x => x.regional).filter(Boolean)])];
    modal({ titulo: m.id ? 'Editar município' : 'Novo município', icone: 'fa-map-location-dot', largura: 'max-w-md', corpo: h`<div class="grid grid-cols-2 gap-4">${campo('Parceiro', 'parceiro', { max: 20, valor: m.parceiro, modo: 'numeric' })}${campo('Ativo', 'ativo', { opcoes: [op('true', 'Sim', String(m.ativo)), op('false', 'Não', String(m.ativo))] })}${campo('Município', 'nome', { obrig: true, max: 80, valor: m.nome, col: 'col-span-2' })}${campo('CNPJ', 'cnpj', { max: 18, valor: SRV.formatarCnpj(m.cnpj), dica: '00.000.000/0000-00', nota: 'Opcional.', col: 'col-span-2' })}${campo('Regional', 'regional', { max: 40, valor: m.regional, lista: 'l-reg' })}${campo('Sigla no código', 'sigla', { max: 6, valor: m.sigla, nota: 'Usada pelo marcador {MUN}. Vazia, é gerada.' })}</div><datalist id="l-reg">${regs.map(r => h`<option value="${r}"></option>`)}</datalist>`, enviar: p => agir('salvarMunicipio', { ...p, id: m.id }, 'Município salvo.') });
  };
  App.mudancas.importarMun = async el => {
    const arq = el.files[0]; el.value = '';
    if (!arq) return;
    let ls;
    try {
      const { linhas } = await window.SisPlanilha(arq, 'MUN'), cab = (linhas[0] || []).map(x => SRV.semAcento(x)), cols = ['parceiro', 'municipio', 'ativo', 'regional'], pos = cols.map(c => cab.indexOf(c)), falta = cols.filter((c, i) => pos[i] < 0);
      if (falta.length) throw new Error(`Faltam colunas na planilha: ${falta.join(', ').toUpperCase()}. A primeira linha deve ter PARCEIRO, MUNICIPIO, ATIVO e REGIONAL.`);
      ls = linhas.slice(1).map(l => Object.fromEntries(cols.map((c, i) => [c, l[pos[i]] || ''])));
      while (ls.length && Object.values(ls[ls.length - 1]).every(v => !v)) ls.pop();
      if (!ls.length) throw new Error('A planilha não tem municípios.');
    } catch (e) { return toast(e.message || 'Não foi possível ler a planilha.', 'erro'); }
    const ks = new Set(ls.map(l => SRV.chaveMunicipio(l.municipio))), fora = App.R.municipios.filter(m => !ks.has(SRV.chaveMunicipio(m.nome))), novos = ls.filter(l => !App.R.municipios.some(m => SRV.chaveMunicipio(m.nome) === SRV.chaveMunicipio(l.municipio))), inat = ls.filter(l => SRV.semAcento(l.ativo)[0] === 'n');
    modal({ titulo: 'Importar municípios', icone: 'fa-upload', largura: 'max-w-md', botao: 'Importar', corpo: h`<ul class="text-sm text-slate-700 space-y-1.5"><li><strong>${ls.length}</strong> municípios em "${arq.name}"</li><li><strong>${ls.length - novos.length}</strong> atualizados e <strong>${novos.length}</strong> incluídos</li><li><strong>${inat.length}</strong> ficam inativos e saem do cadastro de demandas</li></ul>${fora.length ? h`<p class="text-xs text-slate-600">Fora da planilha, sem mudança: ${fora.slice(0, 8).map(m => m.nome).join(', ')}${fora.length > 8 ? ` e mais ${fora.length - 8}` : ''}.</p>` : ''}`, enviar: () => agir('importarMunicipios', { linhas: ls }, 'Municípios importados.') });
  };
  App.acoes.editarPasta = editarNomeSigla('pastas', 'salvarPasta', 'Nova pasta', 'Editar pasta', 'fa-folder');
  const editarDescricao = (l, acao, novo, edita, ic, dica, msg) => el => { const s = reg(l, el) || { ativo: true }; modal({ titulo: s.id ? edita : novo, icone: ic, largura: 'max-w-md', corpo: h`${campo('Descrição', 'descricao', { obrig: true, max: 80, valor: s.descricao, dica })}${simNao('ativo', s.ativo)}`, enviar: p => agir(acao, { ...p, id: s.id }, msg) }); };
  App.acoes.editarRef = editarDescricao('referencias', 'salvarReferencia', 'Nova referência', 'Editar referência', 'fa-bookmark', 'Ex.: Ordem de serviço', 'Referência salva.');
  App.acoes.editarMotivo = editarDescricao('motivos', 'salvarMotivo', 'Novo motivo de encerramento', 'Editar motivo de encerramento', 'fa-lock', 'Ex.: Desistência do solicitante', 'Motivo salvo.');
  App.acoes.editarTipo = el => { const t = reg('tipos', el) || { ativo: true, natureza: 'EXTERNA', prazoUnidade: 'UTEIS' }; modal({ titulo: t.id ? 'Editar tipo' : 'Novo tipo de demanda', icone: 'fa-tags', largura: 'max-w-md', corpo: h`${campo('Nome', 'nome', { obrig: true, max: 80, valor: t.nome })}<div class="grid grid-cols-2 gap-4">${campo('Natureza', 'natureza', { opcoes: [...ops(NAT, t.natureza), op('AMBAS', 'Ambas', t.natureza)] })}${simNao('ativo', t.ativo)}${campo('Prazo padrão (dias)', 'prazoQtd', { obrig: true, tipo: 'number', min: 1, maxv: 1000, valor: t.prazoQtd })}${campo('Contagem', 'prazoUnidade', { opcoes: [op('UTEIS', 'Dias úteis', t.prazoUnidade), op('CORRIDOS', 'Dias corridos', t.prazoUnidade)] })}</div>`, enviar: p => agir('salvarTipo', { ...p, id: t.id }, 'Tipo salvo.') }); };
  App.acoes.editarFeriado = el => {
    const f = reg('feriados', el) || { ativo: true, regra: 'ANUAL', esfera: 'Municipal' }, movel = f.regra === 'PASCOA', d = f.id && !movel ? f.data || PRZ.dataDoFeriado(f, +App.R.hoje.slice(0, 4)) : '';
    modal({ titulo: f.id ? 'Editar feriado' : 'Novo feriado', icone: 'fa-calendar-xmark', largura: 'max-w-md', corpo: h`${campo('Nome', 'nome', { obrig: true, max: 80, valor: f.nome })}<div class="grid grid-cols-2 gap-4">${movel ? '' : h`${campo('Data', 'data', { obrig: true, tipo: 'date', valor: d })}${campo('Repetição', 'regra', { opcoes: [op('ANUAL', 'Todo ano', f.regra), op('DATA', 'Só nesta data', f.regra)] })}`}${campo('Esfera', 'esfera', { max: 40, valor: f.esfera })}${campo('Conta como feriado', 'ativo', { opcoes: [op('true', 'Sim', String(f.ativo)), op('false', 'Não', String(f.ativo))] })}</div>${movel ? h`<p class="text-[11px] text-slate-600">Data móvel, calculada pela Páscoa de cada ano.</p>` : ''}`, enviar: p => agir('salvarFeriado', { ...p, id: f.id, ...(movel ? { regra: 'PASCOA' } : {}) }, 'Feriado salvo.') });
  };
  App.acoes.excluirCad = el => { const l = el.dataset.l, r = reg(l, el); App.confirmar('Excluir cadastro', `"${r.nome || r.descricao}" será excluído. Não é possível desfazer.`, 'Excluir', () => agir('excluirCadastro', { lista: l, id: r.id }, 'Cadastro excluído.')); };

  // ================================================================== configurações
  let abaC = 'geral', logoNova;
  const TIPOS_ANEXO = {
    Documentos: { pdf: 'PDF', doc: 'Word antigo (DOC)', docx: 'Word (DOCX)', odt: 'Texto ODT', pptx: 'PowerPoint (PPTX)', txt: 'Texto simples (TXT)' },
    Planilhas: { xls: 'Excel antigo (XLS)', xlsx: 'Excel (XLSX)', ods: 'Planilha ODS', csv: 'CSV' },
    'Imagens e vídeo': { jpg: 'JPG e JPEG', png: 'PNG', webp: 'WEBP', mp4: 'Vídeo MP4' },
    'E-mail, mapas, projetos e compactados': { msg: 'E-mail do Outlook (MSG)', eml: 'E-mail (EML)', kmz: 'Google Earth (KMZ)', kml: 'Google Earth (KML)', dwg: 'AutoCAD (DWG)', dxf: 'AutoCAD (DXF)', zip: 'ZIP' }
  };
  App.acoes.abaCfg = el => { abaC = el.dataset.k; App.telas.config(); };
  App.telas.config = function () {
    const R = App.R, c = R.config, m = c.marca;
    logoNova = undefined;
    pintar('conteudo', h`<div class="space-y-5">${abas([['geral', 'fa-sliders', 'Identidade e prazos'], ['nomes', 'fa-hashtag', 'Nomenclatura'], ['modulos', 'fa-puzzle-piece', 'Módulos'], ['anexos', 'fa-paperclip', 'Anexos'], ['perfis', 'fa-users-gear', 'Permissões por perfil'], ['dados', 'fa-box-archive', 'Backup e dados'], ['auditoria', 'fa-shield-halved', 'Auditoria']], abaC, 'abaCfg')}<div class="${C.cartao} p-5" id="cfg"></div></div>`);
    if (abaC === 'geral') {
      pintar('cfg', h`<form id="f-cfg" class="space-y-4" novalidate><div class="grid grid-cols-1 md:grid-cols-2 gap-4">${campo('Nome do sistema', 'sistema', { obrig: true, max: 40, valor: m.sistema })}${campo('Empresa ou órgão', 'empresa', { obrig: true, max: 120, valor: m.empresa })}${campo('CNPJ', 'cnpj', { max: 20, valor: m.cnpj })}${campo('Contato', 'contato', { max: 120, valor: m.contato })}${campo('Endereço', 'endereco', { max: 160, valor: m.endereco })}${campo('Concessionária de energia', 'concessionaria', { obrig: true, max: 80, valor: c.concessionaria })}
        <div><label for="cfg-cor" class="${C.rot}">Cor principal</label><input id="cfg-cor" type="color" name="cor" value="${m.cor}" class="w-16 h-10 rounded-xl border border-slate-300" /></div>
        <div><label for="cfg-logo" class="${C.rot}">Logomarca</label><div class="flex items-center gap-3"><input id="cfg-logo" type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-m="logo" class="text-xs" />${m.logo ? h`<button type="button" data-a="tirarLogo" class="text-rose-700 text-xs font-bold">Remover atual</button>` : ''}</div><p class="text-[11px] text-slate-500 mt-1">Aparece no menu e no cabeçalho impresso. Até 1 MB.</p></div>
        ${campo('Alerta de vencimento (dias antes)', 'diasAviso', { obrig: true, tipo: 'number', min: 1, maxv: 60, valor: c.diasAviso })}</div>
        <label class="flex items-start gap-2.5 text-xs text-slate-700"><input type="checkbox" name="prorrogarCorridos" class="mt-0.5" ${c.prorrogarCorridos ? h`checked` : ''} /><span><strong>Na sugestão de prazo em dias corridos, passar para o próximo dia útil quando a data cair em dia não útil.</strong></span></label>
        <div data-erro role="alert" class="hidden p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold"></div><div class="flex justify-end pt-4 border-t border-slate-100"><button type="submit" class="${C.pri}">Salvar configurações</button></div></form>`);
      $('f-cfg').addEventListener('submit', ev => { ev.preventDefault(); const f = ev.target; App.enviar(f, () => agir('salvarConfig', { ...App.dadosDe(f), logo: logoNova }, 'Configurações salvas.')); });
    } else if (abaC === 'nomes') {
      const n = c.nomenclatura;
      pintar('cfg', h`<form id="f-nom" class="space-y-4" novalidate><p class="text-xs text-slate-600">Vale para as próximas demandas. As já cadastradas mantêm o código.</p>
        ${campo('Padrão do código', 'modelo', { obrig: true, max: 60, valor: n.modelo, id: 'n-modelo' })}
        <div><span class="${C.rot}">Inserir marcador</span><div class="flex flex-wrap gap-2">${Object.entries(SRV.MARCADORES).map(([k, t]) => h`<button type="button" data-a="marcador" data-k="${k}" class="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[11px] text-left"><strong class="font-mono text-brand">{${k}}</strong> <span class="text-slate-600">${t}</span></button>`)}</div></div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">${campo('Dígitos do sequencial', 'digitos', { obrig: true, tipo: 'number', min: 1, maxv: 8, valor: n.digitos })}${campo('Reiniciar a numeração', 'reinicio', { opcoes: ops(SRV.REINICIOS, n.reinicio), muda: 'reinicio' })}${campo('Próximo número', 'proximo', { obrig: true, tipo: 'number', min: 1, maxv: 99999999, valor: R.proximos[n.reinicio], nota: 'Mude para continuar uma numeração existente.' })}</div>
        <div id="n-previa"></div>
        <div data-erro role="alert" class="hidden p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold"></div><div class="flex justify-end pt-4 border-t border-slate-100"><button type="submit" class="${C.pri}">Salvar nomenclatura</button></div></form>`);
      const f = $('f-nom');
      f.addEventListener('input', () => previaNome(f)); previaNome(f);
      f.addEventListener('submit', ev => { ev.preventDefault(); App.enviar(f, () => agir('salvarNomenclatura', App.dadosDe(f), 'Nomenclatura salva.')); });
    } else if (abaC === 'modulos') {
      const n = R.demandas.filter(d => d.natureza === 'INTERNA' && App.aberta(d)).length;
      pintar('cfg', h`<label class="flex items-start gap-3 p-4 rounded-2xl border border-slate-200 cursor-pointer"><input type="checkbox" id="md-int" data-m="modInternas" class="w-4 h-4 mt-0.5" ${c.modulos.demandasInternas ? h`checked` : ''} /><span><strong class="block text-sm">Demandas internas</strong><span class="text-xs text-slate-600">Demandas que tramitam só entre os setores, sem a concessionária. Ao desativar, a escolha entre interna e externa some do cadastro, da lista e do relatório, o Recebimento no Setor sai do menu e toda demanda nova é externa. ${n ? `Há ${plural(n, 'demanda interna em aberto, que continua visível e pode ser recebida e encerrada pela lista de demandas', 'demandas internas em aberto, que continuam visíveis e podem ser recebidas e encerradas pela lista de demandas')}.` : 'As internas já cadastradas continuam visíveis.'}</span></span></label>`);
    } else if (abaC === 'anexos') {
      const usados = Object.values(TIPOS_ANEXO).flatMap(Object.keys);
      pintar('cfg', h`<form id="f-anx" class="space-y-4" novalidate><p class="text-xs text-slate-600">Vale para os próximos envios. Os anexos já gravados continuam disponíveis.</p>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">${campo('Tamanho máximo por arquivo (MB)', 'maxMb', { obrig: true, tipo: 'number', min: 1, maxv: SRV.TETO_ANEXO_MB, valor: c.anexos.maxMb, nota: `De 1 a ${SRV.TETO_ANEXO_MB} MB.` })}</div>
        <fieldset><legend class="${C.rot}">Tipos de arquivo aceitos</legend><div class="grid grid-cols-1 sm:grid-cols-2 gap-4">${Object.entries(TIPOS_ANEXO).map(([g, ts]) => h`<div class="p-4 rounded-2xl border border-slate-200 space-y-2"><strong class="block text-xs">${g}</strong>${Object.entries(ts).map(([t, rot]) => h`<label class="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" name="tipo-${t}" ${c.anexos.tipos.includes(t) ? h`checked` : ''} /> ${rot}</label>`)}</div>`)}</div></fieldset>
        <div data-erro role="alert" class="hidden p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold"></div><div class="flex justify-end pt-4 border-t border-slate-100"><button type="submit" class="${C.pri}">Salvar anexos</button></div></form>`);
      $('f-anx').addEventListener('submit', ev => { ev.preventDefault(); const f = ev.target; App.enviar(f, () => { const p = App.dadosDe(f); return agir('salvarAnexosConfig', { maxMb: p.maxMb, tipos: usados.filter(t => p['tipo-' + t]) }, 'Regras de anexos salvas.'); }); });
    } else if (abaC === 'perfis') {
      pintar('cfg', h`<p class="text-xs text-slate-600 mb-4">A mudança vale na hora. Sem "Ver demandas de todos os setores", o usuário só vê o que passou pelo setor dele, o que cadastrou ou o que está sob sua responsabilidade.</p><div class="overflow-x-auto"><table class="w-full text-left text-xs"><thead class="${C.thead}"><tr><th scope="col" class="p-3">Permissão</th>${Object.values(SRV.PERFIS).map(p => h`<th scope="col" class="p-3 text-center">${p}</th>`)}</tr></thead><tbody class="divide-y divide-slate-100">${Object.entries(SRV.PERMISSOES).map(([k, t]) => h`<tr><th scope="row" class="p-3 font-semibold">${t}</th>${Object.entries(SRV.PERFIS).map(([p, n]) => h`<td class="p-3 text-center"><input type="checkbox" id="pm-${p}-${k}" data-m="permissao" data-p="${p}" data-k="${k}" aria-label="${n}: ${t}" class="w-4 h-4" ${R.permissoes[p][k] ? h`checked` : ''} /></td>`)}</tr>`)}</tbody></table></div>`);
    } else if (abaC === 'dados') {
      const cx = (t, s, b) => h`<div class="p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3"><div class="max-w-xl"><h3 class="text-sm font-extrabold">${t}</h3><p class="text-xs text-slate-600 mt-0.5">${s}</p></div>${b}</div>`;
      pintar('cfg', h`<div class="space-y-3">${cx('Baixar backup', 'Um arquivo com cadastros, demandas, anexos e os hashes de senha. Guarde em local restrito.', h`<button type="button" data-a="backup" class="${C.pri}"><i class="fa-solid fa-download"></i> Baixar backup</button>`)}${cx('Restaurar backup', 'Substitui todos os dados atuais pelos do arquivo e encerra as sessões. Serve também para passar do modo local para o servidor.', h`<label class="${C.sec} cursor-pointer focus-within:ring-2 focus-within:ring-blue-500"><i class="fa-solid fa-upload"></i> Escolher arquivo<input type="file" accept=".json" data-m="restaurar" class="sr-only" /></label>`)}${R.temDemonstracao ? cx('Remover dados de demonstração', 'Exclui as demandas de exemplo e, se não estiverem em uso, os usuários de exemplo.', h`<button type="button" data-a="tirarDemo" class="${C.perigo}">Remover demonstração</button>`) : ''}</div>`);
    } else {
      pintar('cfg', h`<p class="text-xs text-slate-500">Carregando…</p>`);
      App.T.acao('auditoria').then(r => { if ($('cfg') && abaC === 'auditoria') pintar('cfg', h`<p class="text-xs text-slate-600 mb-3">Últimos ${r.itens.length} registros.</p>${tabela(['Data', 'Usuário', 'Ação', 'Registro', 'Detalhe'], r.itens.map(i => h`<tr><td class="p-3 whitespace-nowrap">${dataHora(i.em)}</td><td class="p-3">${i.quem}</td><td class="p-3 font-semibold">${i.acao}</td><td class="p-3">${i.alvo}</td><td class="p-3 text-slate-600">${i.detalhe}</td></tr>`))}`); }).catch(e => { if (!App.tratarSessao(e)) toast(e.message, 'erro'); });
    }
  };
  function previaNome(f) {
    const p = App.dadosDe(f), R = App.R, dig = Number(p.digitos), prox = Number(p.proximo);
    const e = SRV.validarModelo(p.modelo.trim(), p.reinicio) || (dig >= 1 && dig <= 8 && prox >= 1 ? '' : 'Confira os dígitos e o próximo número.');
    const mun = R.municipios.find(x => x.ativo), pasta = R.pastas.find(x => x.ativo), x = { hoje: R.hoje, municipio: mun, pasta, setor: R.setores.find(s => s.ativo), natureza: 'EXTERNA' };
    pintar('n-previa', e ? h`<div class="p-4 rounded-2xl border border-amber-200 bg-amber-50 text-amber-900 text-xs font-semibold">${e}</div>`
      : h`<div class="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900"><div class="text-[10px] font-bold uppercase">Exemplo${mun && pasta ? ` com ${mun.nome} e ${pasta.nome}` : ''}</div><div class="text-lg font-extrabold font-mono break-all">${SRV.montarCodigo({ modelo: p.modelo.trim(), digitos: dig }, { ...x, seq: prox })}</div><div class="text-[11px]">depois, ${SRV.montarCodigo({ modelo: p.modelo.trim(), digitos: dig }, { ...x, seq: prox + 1 })}</div></div>`);
  }
  App.acoes.marcador = el => { const i = $('n-modelo'); i.setRangeText(`{${el.dataset.k}}`, i.selectionStart, i.selectionEnd, 'end'); i.focus(); previaNome(i.form); };
  App.mudancas.reinicio = el => { el.form.elements.proximo.value = App.R.proximos[el.value]; previaNome(el.form); };
  App.mudancas.modInternas = async el => { try { await agir('salvarModulos', { demandasInternas: el.checked }, `Demandas internas ${el.checked ? 'ativadas' : 'desativadas'}.`); } catch (e) { el.checked = !el.checked; if (!App.tratarSessao(e)) toast(e.message, 'erro'); } };
  App.mudancas.logo = el => { const a = el.files[0]; if (!a) return; if (a.size > 1048576) { el.value = ''; return toast('A logomarca deve ter no máximo 1 MB.', 'erro'); } const r = new FileReader(); r.onload = () => { logoNova = r.result; }; r.readAsDataURL(a); };
  App.acoes.tirarLogo = el => { logoNova = ''; el.remove(); toast('A logomarca sai quando você salvar.', 'info'); };
  App.mudancas.permissao = async el => { try { await agir('salvarPermissao', { perfil: el.dataset.p, permissao: el.dataset.k, valor: el.checked }, 'Permissão atualizada.'); } catch (e) { el.checked = !el.checked; if (!App.tratarSessao(e)) toast(e.message, 'erro'); } };
  App.acoes.backup = async el => { el.disabled = true; try { const p = await App.T.exportar(); App.baixar(`sisdemandas-backup-${App.R.hoje}.json`, JSON.stringify(p), 'application/json'); toast('Backup gerado.'); } finally { el.disabled = false; } };
  App.mudancas.restaurar = async el => {
    const a = el.files[0]; el.value = '';
    if (!a) return;
    let p;
    try { p = JSON.parse(await a.text()); if (!p.base) throw 0; } catch (e) { return toast('Este arquivo não é um backup do SisDemandas.', 'erro'); }
    App.confirmar('Restaurar backup', `Os dados atuais serão substituídos por "${a.name}". Baixe um backup antes, se precisar deles.`, 'Substituir os dados', async () => { await App.T.importar(p); location.reload(); });
  };
  App.acoes.tirarDemo = () => App.confirmar('Remover demonstração', 'As demandas de exemplo serão excluídas. Não é possível desfazer.', 'Remover', () => agir('removerDemonstracao', {}, 'Dados de demonstração removidos.'));
})();
