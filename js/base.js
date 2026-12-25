/* SisDemandas — utilitários de interface: HTML com escape automático, formatos, modais, anexos. */
(function () {
  'use strict';
  const SRV = window.SisService, SEC = window.SisSecurity, PRZ = window.SisPrazos;
  const App = window.App = { R: null, T: null, acoes: {}, envios: {}, mudancas: {}, digitacoes: {}, telas: {} };

  // h`...` escapa todo valor interpolado; só outro h`...` entra como HTML
  class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
  const val = v => (v === null || v === undefined || v === false || v === true ? '' : v instanceof Html ? v.s : Array.isArray(v) ? v.map(val).join('') : SEC.escapeHtml(v));
  const h = (p, ...vs) => new Html(p.reduce((a, s, i) => a + s + (i < vs.length ? val(vs[i]) : ''), ''));
  const $ = id => document.getElementById(id);
  const pintar = (el, html) => { (typeof el === 'string' ? $(el) : el).innerHTML = val(html); };

  const br = iso => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');
  const dt = new Intl.DateTimeFormat('pt-BR', { timeZone: PRZ.FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const dataHora = iso => (iso ? dt.format(new Date(iso)).replace(',', '') : '—');
  const tam = b => (b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB');
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const prazoTxt = d => `${plural(d.prazoQtd, 'dia', 'dias')} ${d.prazoUnidade === 'UTEIS' ? (d.prazoQtd === 1 ? 'útil' : 'úteis') : (d.prazoQtd === 1 ? 'corrido' : 'corridos')}`;

  // Classes do SisDiárias
  const C = {
    cartao: 'bg-white rounded-2xl border border-slate-200 shadow-sm',
    rot: 'block text-xs font-bold text-slate-700 uppercase mb-1.5',
    campo: 'w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-blue-500 outline-none',
    filtro: 'px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white focus:ring-2 focus:ring-blue-500 outline-none',
    pri: 'px-4 py-2 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-bold transition inline-flex items-center justify-center gap-1.5 disabled:opacity-60',
    sec: 'px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60',
    ok: 'px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60',
    perigo: 'px-3.5 py-2 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60',
    selo: 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase whitespace-nowrap',
    th: 'p-3 whitespace-nowrap', thead: 'bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500',
    h3: 'text-sm font-extrabold text-slate-900 flex items-center gap-2'
  };
  const op = (v, txt, atual) => h`<option value="${v}" ${v === atual ? h`selected` : ''}>${txt}</option>`;
  const ops = (mapa, atual) => Object.entries(mapa).map(([k, v]) => op(k, v, atual));
  let nCampo = 0;
  /** Campo de formulário com rótulo associado. */
  function campo(rot, nome, o) {
    o = o || {};
    const id = o.id || `c${++nCampo}`;
    const at = h`id="${id}" name="${nome}" ${o.obrig ? h`required` : ''} ${o.max ? h`maxlength="${o.max}"` : ''} ${o.dica ? h`placeholder="${o.dica}"` : ''} ${o.travado ? h`disabled` : ''} ${o.auto ? h`autocomplete="${o.auto}"` : h`autocomplete="off"`} ${o.lista ? h`list="${o.lista}"` : ''} ${o.min !== undefined ? h`min="${o.min}"` : ''} ${o.maxv !== undefined ? h`max="${o.maxv}"` : ''} ${o.modo ? h`inputmode="${o.modo}"` : ''} ${o.muda ? h`data-m="${o.muda}"` : ''} ${o.nota ? h`aria-describedby="${id}n"` : ''}`;
    const ctl = o.opcoes !== undefined ? h`<select ${at} class="${C.campo} font-semibold">${o.opcoes}</select>`
      : o.linhas ? h`<textarea ${at} rows="${o.linhas}" class="${C.campo}">${o.valor}</textarea>`
        : h`<input type="${o.tipo || 'text'}" ${at} value="${o.valor}" class="${C.campo} ${o.cls || ''}" />`;
    return h`<div class="${o.col || ''}"><label for="${id}" class="${C.rot}">${rot}${o.obrig ? ' *' : ''}</label>${ctl}${o.nota ? h`<p id="${id}n" class="text-[11px] text-slate-500 mt-1">${o.nota}</p>` : ''}</div>`;
  }
  const simNao = (nome, atual, col) => campo('Ativo', nome, { opcoes: [op('true', 'Sim', String(atual)), op('false', 'Não', String(atual))], col });
  const vazio = txt => h`<div class="${C.cartao} p-8 text-center text-xs text-slate-500">${txt}</div>`;

  // ------------------------------------------------------------------ avisos na tela
  function toast(msg, tipo, id) {
    const cor = { sucesso: 'bg-emerald-900', erro: 'bg-rose-900', aviso: 'bg-amber-900', info: 'bg-slate-900' }[tipo || 'sucesso'];
    const d = document.createElement('div');
    d.className = `${cor} text-white pointer-events-auto rounded-2xl shadow-xl px-4 py-3 text-xs font-semibold flex items-start justify-between gap-3`;
    pintar(d, h`${id ? h`<button type="button" data-a="abrir" data-id="${id}" class="text-left hover:underline">${msg}</button>` : h`<span>${msg}</span>`}<button type="button" data-a="fecharToast" aria-label="Fechar aviso" class="opacity-70 hover:opacity-100"><i class="fa-solid fa-xmark"></i></button>`);
    $('toasts').append(d);
    while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
    setTimeout(() => d.remove(), tipo === 'erro' || id ? 9000 : 5000);
  }
  App.acoes.fecharToast = el => el.closest('#toasts > div').remove();

  // ------------------------------------------------------------------ modal
  const pilha = [];
  /** o: { titulo, icone, corpo, botao, classeBotao, largura, enviar(dados, form) } */
  function modal(o) {
    const m = document.createElement('div');
    m.className = 'fixed inset-0 z-[60] overflow-y-auto bg-slate-900/70 p-3 sm:p-5';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', o.titulo);
    pintar(m, h`<div class="${o.largura || 'max-w-xl'} mx-auto bg-white rounded-2xl shadow-2xl border border-slate-200 my-6">
      <div class="px-6 py-4 bg-slate-900 text-white flex items-center justify-between rounded-t-2xl">
        <h3 class="font-bold text-sm flex items-center gap-2"><i class="fa-solid ${o.icone || 'fa-pen'} text-amber-300"></i><span>${o.titulo}</span></h3>
        ${o.fixo ? '' : h`<button type="button" data-a="fecharModal" aria-label="Fechar" class="text-slate-300 hover:text-white px-1"><i class="fa-solid fa-xmark"></i></button>`}
      </div>
      <form class="p-6 space-y-4" novalidate>
        ${o.corpo}
        <div data-erro role="alert" class="hidden p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold"></div>
        <div class="flex justify-end gap-2 pt-4 border-t border-slate-200">
          ${o.fixo ? '' : h`<button type="button" data-a="fecharModal" class="${C.sec}">${o.enviar ? 'Cancelar' : 'Fechar'}</button>`}
          ${o.enviar ? h`<button type="submit" class="${o.classeBotao || C.pri}">${o.botao || 'Salvar'}</button>` : ''}
        </div>
      </form></div>`);
    const volta = document.activeElement, f = m.querySelector('form');
    m._fechar = () => { if (!pilha.includes(m)) return; m.remove(); pilha.splice(pilha.indexOf(m), 1); if (volta && volta.isConnected) volta.focus(); };
    m._fixo = o.fixo;
    f.addEventListener('submit', async ev => { ev.preventDefault(); if (o.enviar) await enviar(f, () => o.enviar(dadosDe(f), f), m); });
    $('modais').append(m); pilha.push(m);
    const pri = f.querySelector('input:not([type=hidden]):not([type=file]),select,textarea');
    if (pri) pri.focus();
    return m;
  }
  App.acoes.fecharModal = el => el.closest('[role=dialog]')._fechar();
  document.addEventListener('keydown', e => {
    const m = pilha[pilha.length - 1];
    if (!m) return;
    if (e.key === 'Escape' && !m._fixo) m._fechar();
    if (e.key === 'Tab') { // mantém o foco dentro do modal
      const fs = [...m.querySelectorAll('button,input,select,textarea,a[href]')].filter(x => !x.disabled && x.offsetParent);
      const p = fs[0], u = fs[fs.length - 1];
      if (e.shiftKey && document.activeElement === p) { e.preventDefault(); u.focus(); } else if (!e.shiftKey && document.activeElement === u) { e.preventDefault(); p.focus(); }
    }
  });
  const fecharModais = () => [...pilha].forEach(m => m._fechar());

  function dadosDe(f) {
    const o = {};
    [...f.elements].forEach(e => {
      if (!e.name || e.type === 'file') return;
      if (e.type === 'checkbox') o[e.name] = e.checked;
      else if (e.type === 'radio') { if (e.checked) o[e.name] = e.value; } else o[e.name] = e.value;
    });
    if (f._anexos) o.anexos = f._anexos.map(a => a.id);
    const refs = f.querySelector('[data-refs]'); // linhas totalmente vazias são ignoradas
    if (refs) o.referencias = [...refs.children].map(l => ({ refId: l.querySelector('select').value, valor: l.querySelector('input').value.trim() })).filter(x => x.refId || x.valor);
    return o;
  }
  function erroForm(f, msg) {
    const e = f.querySelector('[data-erro]');
    if (!e) return toast(msg, 'erro');
    e.textContent = msg; e.classList.toggle('hidden', !msg);
    if (msg) e.scrollIntoView({ block: 'nearest' });
  }
  /** Valida, trava o botão enquanto grava e mostra o erro dentro do formulário. */
  async function enviar(f, fn, m) {
    if (f._ocupado) return;
    erroForm(f, '');
    const ruim = [...f.elements].find(e => e.willValidate && !e.checkValidity());
    if (ruim) {
      const rot = ruim.labels && ruim.labels[0] ? ruim.labels[0].textContent.replace(' *', '') : 'campo';
      ruim.focus();
      return erroForm(f, ruim.validity.valueMissing ? `Preencha o campo "${rot}".` : `Confira o campo "${rot}".`);
    }
    if (f._enviando) return erroForm(f, 'Aguarde o envio dos anexos terminar.');
    const b = f.querySelector('[type=submit]');
    f._ocupado = true; if (b) b.disabled = true;
    try {
      const r = await fn();
      if (m && r !== false) m._fechar();
    } catch (e) {
      if (!App.tratarSessao(e)) erroForm(f, e.message);
    } finally { f._ocupado = false; if (b) b.disabled = false; }
  }
  /** Chama uma ação, atualiza os dados e mostra o retorno. */
  async function agir(metodo, params, msg) {
    const r = await App.T.acao(metodo, params);
    await App.atualizar(true);
    if (msg) toast(msg);
    if (r.aviso) toast(r.aviso, 'aviso');
    return r;
  }
  const confirmar = (titulo, texto, botao, fn, icone) => modal({ titulo, icone: icone || 'fa-triangle-exclamation', corpo: h`<p class="text-sm text-slate-700">${texto}</p>`, botao, classeBotao: C.perigo, enviar: fn, largura: 'max-w-md' });

  // ------------------------------------------------------------------ anexos em formulários
  const tiposTxt = ts => ts.filter(t => t !== 'jpeg').map(t => t.toUpperCase()).join(', ');
  const anexador = rot => h`<div><span class="${C.rot}">${rot || 'Anexos'}</span>
    <label class="block cursor-pointer rounded-2xl border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/30 p-4 text-center transition focus-within:ring-2 focus-within:ring-blue-500" data-solta>
      <input type="file" multiple accept="${App.R.config.anexos.tipos.map(x => '.' + x).join(',')}" data-m="anexar" class="sr-only" />
      <i class="fa-solid fa-cloud-arrow-up text-xl text-brand"></i>
      <span class="block text-xs font-bold text-slate-800 mt-1">Clique ou arraste arquivos para cá</span>
      <span class="block text-[11px] text-slate-500">Até ${App.R.config.anexos.maxMb} MB cada: ${tiposTxt(App.R.config.anexos.tipos)}</span>
    </label><div data-lista-anexos class="mt-2 flex flex-wrap gap-2"></div></div>`;
  async function receberArquivos(f, arqs) {
    f._anexos = f._anexos || [];
    erroForm(f, '');
    for (const a of arqs) {
      f._enviando = (f._enviando || 0) + 1;
      listarAnexos(f);
      try { const { maxMb, tipos } = App.R.config.anexos; if (!tipos.includes(a.name.split('.').pop().toLowerCase())) throw new Error(`"${a.name}": formato não aceito. Use ${tiposTxt(tipos)}.`); if (a.size > SRV.limiteAnexo(App.R.config)) throw new Error(`"${a.name}" passa do limite de ${maxMb} MB.`); f._anexos.push(await App.T.enviar(a)); } catch (e) { if (!App.tratarSessao(e)) erroForm(f, e.message); }
      f._enviando--;
      listarAnexos(f);
    }
  }
  function listarAnexos(f) {
    pintar(f.querySelector('[data-lista-anexos]'), h`${f._anexos.map((a, i) => h`<span class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700"><i class="fa-solid fa-paperclip text-slate-400"></i>${a.nome} (${tam(a.tamanho)})<button type="button" data-a="tirarAnexo" data-i="${i}" aria-label="Remover ${a.nome}" class="text-rose-600"><i class="fa-solid fa-xmark"></i></button></span>`)}${f._enviando ? h`<span class="text-[11px] text-slate-500 py-1.5">Enviando…</span>` : ''}`);
  }
  App.mudancas.anexar = el => { const l = [...el.files]; el.value = ''; receberArquivos(el.form, l); };
  App.acoes.tirarAnexo = el => { const f = el.closest('form'); f._anexos.splice(+el.dataset.i, 1); listarAnexos(f); };
  document.addEventListener('dragover', e => { e.preventDefault(); });
  document.addEventListener('drop', e => { e.preventDefault(); const z = e.target.closest && e.target.closest('[data-solta]'); if (z && e.dataTransfer.files.length) receberArquivos(z.closest('form'), [...e.dataTransfer.files]); });
  const chipAnexo = a => h`<button type="button" data-a="abrirAnexo" data-id="${a.id}" class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 max-w-full"><i class="fa-solid fa-paperclip text-brand"></i><span class="truncate">${a.nome}</span><span class="text-slate-500 shrink-0">${tam(a.tamanho)}</span></button>`;
  App.acoes.abrirAnexo = el => App.T.abrir({ id: el.dataset.id });

  // ------------------------------------------------------------------ campo de busca com resultados
  /** Mostra até 8 resultados; ao escolher chama App.escolhas[acao](id, form). */
  App.escolhas = {}; App.fontes = {};
  const buscador = (fonte, rot, dica) => { const id = `b${++nCampo}`; return h`<div class="relative" data-buscador="${fonte}"><label for="${id}" class="${C.rot}">${rot}</label><input id="${id}" type="search" data-d="buscar" autocomplete="off" placeholder="${dica}" class="${C.campo}" /><div data-res class="mt-1.5 space-y-1"></div></div>`; };
  App.digitacoes.buscar = el => {
    const z = el.closest('[data-buscador]'), q = SRV.semAcento(el.value);
    const r = q ? App.fontes[z.dataset.buscador](q, el.form).slice(0, 8) : [];
    pintar(z.querySelector('[data-res]'), q ? (r.length ? r.map(x => h`<button type="button" data-a="escolher" data-id="${x.id}" class="w-full text-left px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 text-xs"><strong class="font-mono">${x.cod}</strong> ${x.txt}</button>`) : h`<p class="text-[11px] text-slate-500 px-1">Nenhum resultado para "${el.value}".</p>`) : '');
  };
  App.acoes.escolher = el => {
    const z = el.closest('[data-buscador]'), f = el.closest('form');
    App.escolhas[z.dataset.buscador](el.dataset.id, f);
    z.querySelector('input').value = ''; pintar(z.querySelector('[data-res]'), '');
  };

  function baixar(nome, conteudo, tipo) {
    const l = document.createElement('a');
    l.href = URL.createObjectURL(new Blob([conteudo], { type: tipo })); l.download = nome; l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 10000);
  }

  Object.assign(App, { h, $, pintar, br, dataHora, tam, plural, prazoTxt, C, op, ops, campo, simNao, vazio, toast, modal, fecharModais, dadosDe, enviar, agir, confirmar, anexador, chipAnexo, listarAnexos, buscador, baixar });
})();
