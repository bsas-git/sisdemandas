/* SisDemandas — sessão, navegação, atualização automática e avisos de recebimento. */
(function () {
  'use strict';
  const App = window.App, SRV = window.SisService, PRZ = window.SisPrazos;
  const { h, $, pintar, C, campo, toast } = App;
  App.V = { tela: 'painel', id: null };
  App.filtros = { q: '', status: 'ABERTAS', sit: '', natureza: '', regional: '', municipio: '', pasta: '', setor: '', tipo: '', minhas: false, n: 30 };

  // ------------------------------------------------------------------ consultas ao retrato
  const por = (l, id) => App.R[l].find(x => x.id === id);
  App.nomeSetor = id => (por('setores', id) || {}).nome || '—';
  App.nomeUsuario = id => (id ? (por('usuarios', id) || {}).nome || 'Usuário excluído' : 'Sistema');
  App.nomeTipo = id => (por('tipos', id) || {}).nome || '—';
  App.nomeMotivo = d => (d.motivoId ? (por('motivos', d.motivoId) || {}).descricao || '' : '');
  App.nomeMunicipio = id => (por('municipios', id) || {}).nome || 'Sem município';
  App.regional = d => (por('municipios', d.municipioId) || {}).regional || 'Sem regional';
  // Filtro por regional: as que existem no cadastro, mais "Sem regional" se houver município sem ela
  App.regionais = () => [...new Set(App.R.municipios.map(m => m.regional || 'Sem regional'))].sort((a, b) => (a === 'Sem regional') - (b === 'Sem regional') || a.localeCompare(b, 'pt-BR'));
  /** Municípios da regional escolhida (ou todos), em ordem. */
  App.municipiosDe = r => App.R.municipios.filter(m => !r || (m.regional || 'Sem regional') === r).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  App.nomePasta = id => (por('pastas', id) || {}).nome || 'Sem pasta';
  App.local = d => `${App.nomeMunicipio(d.municipioId)}, ${App.nomePasta(d.pastaId)}`;
  App.internas = () => App.R.config.modulos.demandasInternas;
  // Com as internas desativadas, os tipos só internos saem dos filtros, a menos que alguma demanda os use
  App.tiposVisiveis = () => App.R.tipos.filter(t => t.natureza !== 'INTERNA' || App.internas() || App.R.demandas.some(d => d.tipoId === t.id));
  // Identificação da demanda, que não tem assunto: tipo e começo da descrição
  App.titulo = d => App.nomeTipo(d.tipoId);
  App.trecho = (d, n) => { const t = d.descricao.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
  App.porPrazo = (a, b) => (a.vencimento || '9999').localeCompare(b.vencimento || '9999') || a.pedidoEm.localeCompare(b.pedidoEm);
  App.refsDe = d => d.referencias.map(x => ({ descricao: (por('referencias', x.refId) || {}).descricao || 'Referência', valor: x.valor }));
  App.refsTxt = d => App.refsDe(d).map(x => `${x.descricao}: ${x.valor}`).join('; ');
  // Recebimento só existe com demandas internas. Desativado o módulo, o status só aparece se ainda houver alguma aguardando
  App.statusVisiveis = () => Object.fromEntries(Object.entries(SRV.STATUS).filter(([k]) => k !== 'ABERTA' || App.internas() || App.R.demandas.some(d => d.status === 'ABERTA')));
  App.demanda = id => por('demandas', id);
  App.pode = k => Boolean(App.R.permissoes && App.R.permissoes[App.R.eu.perfil][k]);
  App.podeAtuar = d => App.pode('ver_todas') || d.setorId === App.R.eu.setorId || d.responsavelId === App.R.eu.id;
  App.sit = d => PRZ.situacao(d, App.R.hoje, App.cal);
  // Encerrada com resposta "Não" em "Demanda atendida?"
  App.naoAtendida = d => Boolean(d.motivoId) && !(por('motivos', d.motivoId) || {}).atendida;
  App.rotRealizacao = d => (App.naoAtendida(d) ? 'Não atendida em' : 'Data da realização');
  App.aberta = d => !SRV.ENCERRADA.includes(d.status);
  App.aReceber = () => App.R.demandas.filter(d => d.status === 'ABERTA' && d.setorId === App.R.eu.setorId);

  // ------------------------------------------------------------------ tela de acesso
  function marcaAcesso(m, internas) {
    aplicarCor(m.cor);
    document.title = m.sistema;
    pintar('acesso-marca', h`<div class="space-y-4">
      <div class="w-16 h-16 rounded-2xl bg-white/15 flex items-center justify-center border border-white/20 overflow-hidden">${m.logo ? h`<img src="${m.logo}" alt="" class="w-full h-full object-contain bg-white" />` : h`<i class="fa-solid fa-bolt text-2xl text-amber-300"></i>`}</div>
      <div><h1 class="text-2xl font-extrabold tracking-tight">${m.sistema}</h1><p class="text-xs text-white/80 mt-1">${m.empresa}</p></div>
      <div class="pt-4 space-y-2.5">${[...(internas ? [['fa-inbox', 'Aviso de recebimento por setor']] : []), ['fa-hourglass-half', 'Datas do pedido, do prazo e da realização'], ['ic-cobranca', 'Histórico de cobranças por demanda']].map(([i, t]) => h`<div class="p-3 rounded-xl bg-white/10 border border-white/15 flex items-center gap-2.5 text-xs"><i class="fa-solid ${i} text-amber-300 w-4 text-center"></i><span>${t}</span></div>`)}</div>
    </div><div class="pt-6 mt-8 border-t border-white/15 text-[11px] text-white/75 space-y-1">${m.cnpj ? h`<div>CNPJ: ${m.cnpj}</div>` : ''}<div>${m.endereco || 'Acompanhamento de demandas de energia'}</div></div>`);
  }
  function aplicarCor(cor) {
    const n = parseInt(cor.slice(1), 16), esc = v => Math.round(v * 0.82), mix = (v, p) => Math.round(255 - (255 - v) * p);
    const rgb = [n >> 16, (n >> 8) & 255, n & 255], s = document.documentElement.style, f = a => `rgb(${a.join(' ')})`;
    s.setProperty('--brand-primary', cor); s.setProperty('--brand-primary-hover', f(rgb.map(esc)));
    s.setProperty('--brand-primary-light', f(rgb.map(v => mix(v, 0.08)))); s.setProperty('--brand-primary-border', f(rgb.map(v => mix(v, 0.3))));
  }
  const rodape = txt => h`<div class="mt-8 pt-4 border-t border-slate-200"><div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2"><i class="fa-solid ${App.T.modo === 'local' ? 'fa-laptop' : 'fa-shield-halved'} text-slate-500 mt-0.5"></i><span>${txt}</span></div></div>`;
  const erro = h`<div data-erro role="alert" class="hidden p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold"></div>`;
  let geracao = 0; // muda a cada saída: respostas pedidas antes dela são descartadas
  async function telaAcesso(aviso) {
    geracao++;
    App.R = null; App.fecharModais(); pintar('impressao', '');
    pintar('acesso-form', ''); // o formulário da entrada anterior não pode reaparecer antes do novo
    $('app').classList.add('hidden'); $('tela-acesso').classList.remove('hidden');
    let p;
    try { p = await App.T.publico(); } catch (e) { return falhaInicial(e); }
    marcaAcesso(p.marca, p.internas);
    const modo = App.T.modo === 'local' ? 'Modo local: os dados ficam só neste navegador. Para avisar outros computadores, use o modo servidor (veja o LEIA-ME).' : 'Acesso exclusivo para usuários cadastrados. Esqueceu a senha? Peça ao administrador para redefinir.';
    if (p.configurar) {
      pintar('acesso-form', h`<div><h2 class="text-xl font-extrabold text-slate-900">Primeiro acesso</h2><p class="text-xs text-slate-500 mt-1 mb-6">Crie a conta do administrador. Não há senha padrão no sistema.</p>
        <form id="f-config" class="space-y-4" novalidate>
          ${campo('Empresa ou órgão', 'empresa', { obrig: true, max: 120 })}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">${campo('Seu nome', 'nome', { obrig: true, max: 120, auto: 'name' })}${campo('Login', 'login', { obrig: true, max: 40, auto: 'username', dica: 'Ex.: nome.sobrenome' })}
          ${campo('Senha', 'senha', { obrig: true, tipo: 'password', auto: 'new-password', nota: 'Mínimo de 10 caracteres.' })}${campo('Repita a senha', 'senha2', { obrig: true, tipo: 'password', auto: 'new-password' })}</div>
          ${p.pedirCodigo ? campo('Código do servidor', 'codigo', { obrig: true, nota: 'Aparece na janela em que o servidor foi iniciado.' }) : ''}
          <label class="flex items-start gap-2.5 text-xs text-slate-700"><input type="checkbox" name="demonstracao" class="mt-0.5" /><span><strong>Carregar dados de demonstração.</strong> Cria 8 demandas e os usuários marina, tiago e paula, com a senha acima e troca obrigatória na primeira entrada. Você pode remover tudo depois.</span></label>
          ${erro}<button type="submit" class="${C.pri} w-full !py-3 !text-sm"><i class="fa-solid fa-user-shield"></i> Criar administrador e entrar</button>
        </form>${p.permiteTeste ? h`<form id="f-teste" class="mt-5 p-4 rounded-2xl border border-amber-200 bg-amber-50 space-y-3" novalidate><p class="text-xs text-amber-900"><strong>Só quer testar?</strong> Cria dados fictícios e os usuários admin, leandro, anthony e bruno, todos com a senha 123456. Não use dados reais.</p>${p.pedirCodigo ? campo('Código do servidor', 'codigo', { obrig: true }) : ''}${erro}<button type="submit" class="${C.sec} w-full"><i class="fa-solid fa-puzzle-piece"></i> Criar ambiente de teste</button></form>` : ''}</div>${rodape(App.T.modo === 'local' ? modo : 'A senha é guardada só como hash PBKDF2 com sal. Ninguém consegue recuperá-la: anote em local seguro.')}`);
      $('f-config').addEventListener('submit', ev => { ev.preventDefault(); const f = ev.target; App.enviar(f, async () => { const d = App.dadosDe(f); if (d.senha !== d.senha2) throw new Error('As duas senhas não são iguais.'); await App.T.acao('configurar', d); await entrar(); }); });
      if ($('f-teste')) $('f-teste').addEventListener('submit', ev => { ev.preventDefault(); const f = ev.target; App.enviar(f, async () => { await App.T.acao('configurarTeste', App.dadosDe(f)); await entrar(); }); });
    } else {
      pintar('acesso-form', h`<div><h2 class="text-xl font-extrabold text-slate-900">Acesso restrito ao sistema</h2><p class="text-xs text-slate-500 mt-1 mb-6">Informe seu login ou e-mail e sua senha.</p>
        ${aviso ? h`<div role="status" class="mb-4 p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs font-semibold">${aviso}</div>` : ''}
        <form id="f-login" class="space-y-4" novalidate>${campo('Login ou e-mail', 'login', { obrig: true, auto: 'username' })}${campo('Senha', 'senha', { obrig: true, tipo: 'password', auto: 'current-password' })}
        ${erro}<button type="submit" class="${C.pri} w-full !py-3 !text-sm"><i class="fa-solid fa-right-to-bracket"></i> Entrar no sistema</button></form></div>${rodape(modo)}`);
      $('f-login').addEventListener('submit', ev => { ev.preventDefault(); const f = ev.target; App.enviar(f, async () => { await App.T.acao('login', App.dadosDe(f)); await entrar(); }); });
      $('f-login').elements.login.focus();
    }
  }
  function falhaInicial(e) {
    $('tela-acesso').classList.remove('hidden');
    pintar('acesso-marca', h`<div class="text-2xl font-extrabold">SisDemandas</div>`);
    pintar('acesso-form', h`<div><h2 class="text-xl font-extrabold">Não foi possível abrir o sistema</h2><p class="text-sm text-slate-600 mt-2 mb-5">${e.message}</p><button type="button" data-a="recarregar" class="${C.pri}">Tentar de novo</button></div>`);
  }
  App.acoes.recarregar = () => location.reload();

  function modalSenha(obrigatoria) {
    App.modal({
      titulo: obrigatoria ? 'Crie sua senha' : 'Trocar minha senha', icone: 'fa-key', fixo: obrigatoria, largura: 'max-w-md', botao: 'Salvar senha',
      corpo: h`${obrigatoria ? h`<p class="text-sm text-slate-700">A senha que você usou é provisória. Crie uma senha só sua para continuar.</p>` : ''}
        ${campo(obrigatoria ? 'Senha provisória' : 'Senha atual', 'atual', { obrig: true, tipo: 'password', auto: 'current-password' })}
        ${campo('Nova senha', 'nova', { obrig: true, tipo: 'password', auto: 'new-password', nota: 'Mínimo de 10 caracteres, sem o seu login.' })}
        ${campo('Repita a nova senha', 'nova2', { obrig: true, tipo: 'password', auto: 'new-password' })}`,
      enviar: async d => { if (d.nova !== d.nova2) throw new Error('As duas senhas não são iguais.'); await App.T.acao('trocarSenha', d); await entrar(); toast('Senha alterada.'); }
    });
  }
  App.acoes.minhaSenha = () => modalSenha(false);

  async function entrar() {
    App.R = null;
    await App.atualizar(true);
    if (App.R.trocarSenha) return modalSenha(true);
    App.fecharModais();
    vistas = new Set(App.R.notificacoes.map(n => n.id));
    $('tela-acesso').classList.add('hidden'); $('app').classList.remove('hidden');
    App.filtros.setor = '';
    const n = App.internas() ? App.aReceber().length : 0;
    App.ir(n && App.pode('demanda_receber') ? 'recebimento' : 'painel');
    if (n) toast(`${App.plural(n, 'demanda aguarda', 'demandas aguardam')} recebimento no seu setor.`, 'aviso');
  }
  App.acoes.sair = async () => { geracao++; App.R = null; App.fecharModais(); try { await App.T.sair(); } catch (e) { /* encerra a tela mesmo sem rede */ } telaAcesso(); };
  App.tratarSessao = e => {
    if (e.codigo !== 'SESSAO' || !App.R) return false;
    telaAcesso('Sua sessão terminou por inatividade ou alteração da conta. Entre de novo.');
    return true;
  };

  // ------------------------------------------------------------------ atualização e avisos
  let vistas = new Set(), ativo = true, semRede = false;
  ['pointerdown', 'keydown', 'wheel'].forEach(t => document.addEventListener(t, () => { ativo = true; }, { passive: true }));
  /** Busca o retrato. Com redesenhar, repinta a tela atual mesmo sem mudança. */
  App.atualizar = async function (redesenhar) {
    const g = geracao, r = await App.T.retrato(App.R ? App.R.rev : 0, redesenhar || ativo);
    if (g !== geracao) return;
    ativo = false;
    if (!r.igual) {
      // Cadastros sempre em ordem alfabética, nas tabelas e nos dropdowns
      ['usuarios', 'setores', 'municipios', 'pastas', 'tipos', 'motivos', 'referencias', 'feriados'].forEach(l => { if (r[l]) r[l].sort((a, b) => (a.nome || a.descricao).localeCompare(b.nome || b.descricao, 'pt-BR')); });
      App.R = r;
      if (r.trocarSenha) return;
      App.cal = PRZ.calendario(r.feriados);
      avisarNovas();
    }
    if (!$('app').classList.contains('hidden') && (redesenhar || !r.igual)) desenhar(redesenhar);
  };
  function avisarNovas() {
    if ($('app').classList.contains('hidden')) return;
    const novas = App.R.notificacoes.filter(n => !n.lidaEm && !vistas.has(n.id));
    App.R.notificacoes.forEach(n => vistas.add(n.id));
    if (!novas.length) return;
    novas.slice(0, 3).forEach(n => toast(n.texto, 'info', n.demandaId));
    if (novas.length > 3) toast(`Mais ${novas.length - 3} avisos no sino.`, 'info');
    if (novas.some(n => n.tipo === 'CHEGOU')) tocar();
    if (window.Notification && Notification.permission === 'granted' && document.hidden) {
      const x = new Notification(App.R.config.marca.sistema, { body: novas[0].texto, tag: 'sisdemandas' });
      x.onclick = () => { window.focus(); App.ir('demanda', novas[0].demandaId); };
    }
  }
  let audio;
  function tocar() { // dois toques curtos; o navegador só libera som depois do primeiro clique na página
    try {
      if (localStorage.getItem('sisdemandas_som') === 'nao') return;
      audio = audio || new AudioContext();
      [[660, 0], [880, 0.16]].forEach(([f, t]) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.12, audio.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + t + 0.15); o.connect(g).connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.16); });
    } catch (e) { /* sem áudio */ }
  }
  async function ciclo() {
    if (App.R && !App.R.trocarSenha) {
      try { await App.atualizar(false); if (App.R && semRede) { semRede = false; faixa(); } } catch (e) {
        if (App.R && !App.tratarSessao(e) && !semRede) { semRede = true; faixa(); }
      }
    }
    setTimeout(ciclo, App.T.modo === 'local' ? 4000 : 10000);
  }

  // ------------------------------------------------------------------ moldura
  function faixa() {
    const R = App.R;
    pintar('faixa', h`<div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-slate-300">Concessionária: <strong class="text-amber-300">${R.config.concessionaria}</strong></span>
      ${R.config.teste ? h`<span class="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-extrabold">AMBIENTE DE TESTE: não use dados reais</span>` : ''}
      ${semRede ? h`<span class="text-rose-300 font-semibold"><i class="fa-solid fa-plug-circle-xmark"></i> Sem conexão: a tela pode estar desatualizada</span>`
      : App.T.modo === 'servidor' ? h`<span class="text-emerald-300 font-semibold"><i class="fa-solid fa-server"></i> Conectado ao servidor</span>`
        : h`<span class="text-amber-300 font-semibold"><i class="fa-solid fa-laptop"></i> Modo local: dados só neste navegador</span>`}</div>`);
  }
  const TITULOS = {
    painel: ['Painel', 'Situação das demandas, atrasos e cobranças do dia'], nova: ['Nova Demanda', 'Município, pasta, tipo, datas e anexos'],
    recebimento: ['Recebimento no Setor', 'Demandas que chegaram e aguardam confirmação'], demandas: ['Demandas', 'Consulta e acompanhamento'],
    demanda: ['Demanda', 'Acompanhamento, cobranças e encerramento'], relatorio: ['Relatórios', 'Atrasos, serviços realizados e desempenho'],
    cadastros: ['Cadastros Base', 'Usuários, setores, municípios, pastas, tipos, motivos, referências e feriados'],
    config: ['Configurações', 'Identidade, nomenclatura, módulos, anexos, permissões e backup']
  };
  const MENU = [['painel', 'fa-gauge-high'], ['nova', 'fa-file-circle-plus', 'demanda_criar'], ['recebimento', 'fa-inbox'], ['demandas', 'fa-list-check'], ['relatorio', 'fa-chart-bar', 'relatorios'], ['cadastros', 'fa-database', 'cadastros'], ['config', 'fa-gear', 'config']];
  function moldura() {
    const R = App.R, m = R.config.marca, naoLidas = R.notificacoes.filter(n => !n.lidaEm).length, rec = App.aReceber().length;
    aplicarCor(m.cor);
    document.title = (naoLidas ? `(${naoLidas}) ` : '') + m.sistema;
    faixa();
    const [t, s] = TITULOS[App.V.tela];
    $('titulo').textContent = App.V.tela === 'nova' && App.V.id ? 'Editar Demanda' : t; $('subtitulo').textContent = s;
    const ini = R.eu.nome.split(/\s+/).filter(Boolean), sigla = (ini[0][0] + (ini.length > 1 ? ini[ini.length - 1][0] : '')).toUpperCase();
    pintar('barra-usuario', h`<button type="button" data-a="avisos" aria-label="Avisos: ${naoLidas} não lidos" class="relative w-10 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700"><i class="fa-solid fa-bell"></i>${naoLidas ? h`<span class="absolute -top-1.5 -right-1.5 min-w-5 px-1 h-5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center">${naoLidas > 99 ? '99+' : naoLidas}</span>` : ''}</button>
      <button type="button" data-a="minhaSenha" title="Trocar minha senha" class="flex items-center gap-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 px-2.5 py-1.5 rounded-2xl">
        <span class="w-8 h-8 rounded-full bg-brand text-white text-xs font-extrabold flex items-center justify-center shrink-0">${sigla}</span>
        <span class="hidden sm:block text-left leading-tight max-w-[210px]"><span class="block text-xs font-bold text-slate-900 truncate">${R.eu.nome}</span><span class="block text-[10px] text-slate-500 truncate mt-0.5">${App.nomeSetor(R.eu.setorId)}, ${SRV.PERFIS[R.eu.perfil]}</span></span></button>
      <button type="button" data-a="sair" class="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition flex items-center gap-1.5 shrink-0"><i class="fa-solid fa-right-from-bracket"></i><span class="hidden sm:inline">Sair</span></button>`);
    const atual = App.V.tela === 'demanda' ? 'demandas' : App.V.tela;
    pintar('lateral', h`<div class="p-4 space-y-5 overflow-y-auto min-h-0"><div class="flex items-center gap-3 pb-3 border-b border-slate-100 min-w-0">
        <div class="w-10 h-10 rounded-xl bg-brand text-white flex items-center justify-center shrink-0 overflow-hidden">${m.logo ? h`<img src="${m.logo}" alt="" class="w-full h-full object-contain bg-white" />` : h`<i class="fa-solid fa-bolt text-amber-300"></i>`}</div>
        <div class="min-w-0"><div class="text-sm font-extrabold text-slate-900 truncate">${m.sistema}</div><div class="text-[10px] text-slate-500 truncate">${m.empresa}</div></div></div>
      <nav class="space-y-1" aria-label="Menu principal">${MENU.filter(x => (!x[2] || App.pode(x[2])) && (x[0] !== 'recebimento' || App.internas())).map(([id, ic]) => { const a = id === atual && !(id === 'nova' && App.V.id); return h`<button type="button" data-a="ir" data-tela="${id}" ${a ? h`aria-current="page"` : ''} class="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition ${a ? 'bg-brand text-white' : 'text-slate-700 hover:bg-slate-100'}"><span class="flex items-center gap-2.5 truncate"><i class="fa-solid ${ic} w-4 text-center shrink-0 ${a ? 'text-amber-300' : 'text-slate-400'}"></i><span class="truncate">${TITULOS[id][0]}</span></span>${id === 'recebimento' && rec ? h`<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${a ? 'bg-amber-400 text-slate-950' : 'bg-amber-100 text-amber-900'}">${rec}</span>` : ''}</button>`; })}</nav></div>
      <div class="p-4 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between"><span>${m.sistema}</span><span class="font-mono font-semibold">v2.4</span></div>`);
  }
  // Formulários em preenchimento não são repintados pela atualização automática
  const EDITANDO = ['nova', 'config'];
  function desenhar(forcado) {
    if (App.V.tela === 'recebimento' && !App.internas()) App.V = { tela: 'painel', id: null };
    moldura();
    if (!forcado && EDITANDO.includes(App.V.tela)) return;
    if (App.V.tela === 'nova' && App.V.aberta) return;
    const foco = document.activeElement, idf = foco && $('conteudo').contains(foco) ? foco.id : '';
    App.telas[App.V.tela]();
    if (idf && $(idf)) $(idf).focus();
  }
  App.ir = function (tela, id) {
    const perm = (MENU.find(x => x[0] === tela) || [])[2];
    if (perm && !App.pode(perm) && !(tela === 'nova' && id)) return toast('Seu perfil não dá acesso a esta tela.', 'aviso');
    if (tela === 'demanda' && !App.demanda(id)) return toast('Você não tem acesso a esta demanda, ou ela não existe mais.', 'aviso');
    App.V = { tela, id: id || null };
    menu(false); window.scrollTo(0, 0);
    desenhar(true);
    if (tela === 'demanda') { const n = App.R.notificacoes.some(x => x.demandaId === id && !x.lidaEm && x.tipo !== 'CHEGOU'); if (n) App.agir('lerNotificacoes', { demandaId: id }).catch(() => {}); }
  };
  App.acoes.ir = el => { if (el.dataset.f) Object.assign(App.filtros, { q: '', status: 'ABERTAS', sit: '', natureza: '', regional: '', municipio: '', pasta: '', setor: '', tipo: '', minhas: false, n: 30 }, JSON.parse(el.dataset.f)); App.ir(el.dataset.tela); };
  App.acoes.abrir = el => { const t = el.closest('#toasts > div'); if (t) t.remove(); App.fecharModais(); App.ir('demanda', el.dataset.id); };
  const menu = v => { const l = $('lateral'), abrir = v === undefined ? l.classList.contains('-translate-x-full') : v; l.classList.toggle('-translate-x-full', !abrir); $('fundo-menu').classList.toggle('hidden', !abrir); };
  App.acoes.menu = () => menu();

  App.acoes.avisos = () => {
    const ns = App.R.notificacoes, som = (() => { try { return localStorage.getItem('sisdemandas_som') !== 'nao'; } catch (e) { return true; } })();
    const IC = { CHEGOU: 'fa-inbox', CONFIRMADA: 'fa-circle-check', ATRASO: 'fa-triangle-exclamation', COBRAR: 'ic-cobranca', COBRANCA: 'ic-cobranca', RESPOSTA: 'fa-reply', CONCLUIDA: 'fa-flag-checkered' };
    App.modal({
      titulo: 'Avisos', icone: 'fa-bell',
      corpo: h`<div class="flex flex-wrap items-center justify-between gap-2"><label class="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" data-m="som" ${som ? h`checked` : ''} /> Tocar som quando chegar demanda no setor</label>
        <div class="flex gap-2">${window.Notification && window.isSecureContext && Notification.permission === 'default' ? h`<button type="button" data-a="permitirAviso" class="${C.sec}">Ativar avisos do navegador</button>` : ''}
        ${ns.some(n => !n.lidaEm) ? h`<button type="button" data-a="lerTudo" class="${C.sec}">Marcar tudo como lido</button>` : ''}</div></div>
        <div class="divide-y divide-slate-100 max-h-[60vh] overflow-y-auto -mx-2">${ns.length ? ns.map(n => h`<button type="button" data-a="abrir" data-id="${n.demandaId}" class="w-full text-left flex gap-3 p-2.5 rounded-lg hover:bg-slate-50 ${n.lidaEm ? 'text-slate-500' : 'text-slate-900 font-semibold'}"><i class="fa-solid ${IC[n.tipo] || 'fa-circle-info'} ${n.tipo === 'ATRASO' ? 'text-rose-600' : 'text-brand'} mt-0.5 w-6 shrink-0 text-xs text-center"></i><span class="text-xs">${n.texto}<span class="block text-[11px] text-slate-500 font-normal mt-0.5">${(App.demanda(n.demandaId) || {}).codigo || ''} · ${App.dataHora(n.em)}${n.lidaEm ? '' : ' · não lido'}</span></span></button>`) : h`<p class="p-6 text-center text-xs text-slate-500">Nenhum aviso.</p>`}</div>`
    });
  };
  App.mudancas.som = el => { try { localStorage.setItem('sisdemandas_som', el.checked ? 'sim' : 'nao'); } catch (e) { /* sem gravação */ } };
  App.acoes.permitirAviso = async el => { const r = await Notification.requestPermission(); el.remove(); toast(r === 'granted' ? 'Avisos do navegador ativados.' : 'O navegador não liberou os avisos.', r === 'granted' ? 'sucesso' : 'aviso'); };
  App.acoes.lerTudo = async () => { await App.agir('lerNotificacoes', {}); App.fecharModais(); };

  // ------------------------------------------------------------------ despacho de eventos (sem onclick no HTML)
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-a]');
    if (!el || el.disabled) return;
    try { await App.acoes[el.dataset.a](el, e); } catch (x) { if (!App.R || !App.tratarSessao(x)) { console.error(x); toast(x.message || 'Algo deu errado.', 'erro'); } }
  });
  document.addEventListener('change', e => { const k = e.target.dataset.m; if (k) App.mudancas[k](e.target); });
  document.addEventListener('input', e => { const k = e.target.dataset.d; if (k) App.digitacoes[k](e.target); });

  (async () => {
    try { App.T = await window.SisTransporte.iniciar(); } catch (e) { return falhaInicial(e); }
    try { await entrar(); } catch (e) { await telaAcesso(); }
    ciclo();
  })();
})();
