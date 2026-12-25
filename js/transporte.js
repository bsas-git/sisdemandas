/* SisDemandas — acesso aos dados. Dois modos com a mesma interface:
 *  - servidor: a página foi aberta pelo server.js (vários usuários, sessão no servidor)
 *  - local: a página foi aberta direto do disco (dados no IndexedDB deste navegador) */
(function () {
  'use strict';
  const SRV = window.SisService, SEC = window.SisSecurity, PRZ = window.SisPrazos;
  const erroDe = (msg, codigo) => Object.assign(new Error(msg), { codigo });

  // ------------------------------------------------------------------ servidor
  async function pedir(rota, opc) {
    let r;
    try { r = await fetch('api/' + rota, { credentials: 'same-origin', ...opc }); } catch (e) { throw erroDe('Sem conexão com o servidor. Verifique a rede e tente de novo.', 'REDE'); }
    let j = {};
    try { j = await r.json(); } catch (e) { /* corpo vazio */ }
    if (!r.ok) throw erroDe(j.erro || 'O servidor não respondeu como esperado.', j.codigo || 'HTTP');
    return j;
  }
  const servidor = {
    modo: 'servidor',
    publico: () => pedir('publico'),
    acao: (metodo, params) => pedir('acao', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ metodo, params: params || {} }) }),
    retrato: (rev, ativo) => pedir(`retrato?rev=${rev || 0}&ativo=${ativo ? 1 : 0}`),
    enviar: arq => pedir('arquivo?nome=' + encodeURIComponent(arq.name), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: arq }),
    abrir: async a => { window.open('api/arquivo/' + a.id, '_blank', 'noopener'); },
    exportar: () => pedir('backup'),
    importar: pac => pedir('backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pac) }),
    sair: () => pedir('sair', { method: 'POST' })
  };

  // ------------------------------------------------------------------ local
  function banco() {
    return new Promise((ok, erro) => {
      const r = indexedDB.open('sisdemandas', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('arquivos'); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => erro(erroDe('Este navegador bloqueou o armazenamento local. Saia da janela anônima ou use o modo servidor.', 'ARMAZENAMENTO'));
    });
  }
  let idb;
  const loja = async (nome, modo, fn) => {
    idb = idb || banco();
    const tx = (await idb).transaction(nome, modo), req = fn(tx.objectStore(nome));
    return new Promise((ok, erro) => {
      tx.oncomplete = () => ok(req && req.result);
      tx.onabort = tx.onerror = () => erro(erroDe('Não foi possível gravar neste navegador. Verifique o espaço em disco.', 'GRAVACAO'));
    });
  };
  const ler = async () => { const db = (await loja('kv', 'readonly', s => s.get('base'))) || SRV.baseInicial(); const antiga = JSON.stringify(db), v = db.versaoBase; if (SRV.migrar(db)) { await loja('kv', 'readwrite', s => s.put(antiga, `base-antes-da-migracao-v${v}`)); await gravar(db); } return db; };
  const gravar = db => loja('kv', 'readwrite', s => s.put(db, 'base'));
  // A trava evita que duas abas gravem ao mesmo tempo
  let cadeia = Promise.resolve();
  const comTrava = fn => {
    if (navigator.locks) return navigator.locks.request('sisdemandas', fn);
    const p = cadeia.then(fn); cadeia = p.catch(() => {}); return p;
  };
  let guarda = null;
  try { guarda = window.localStorage; } catch (e) { /* bloqueado */ }
  const freio = SEC.createLoginThrottle({ storage: guarda });
  let sessao = null; // sobrevive a F5 via sessionStorage
  try { sessao = JSON.parse(sessionStorage.getItem('sisdemandas_sessao')); } catch (e) { /* sem sessão */ }
  const guardarSessao = s => { sessao = s; try { s ? sessionStorage.setItem('sisdemandas_sessao', JSON.stringify(s)) : sessionStorage.removeItem('sisdemandas_sessao'); } catch (e) { /* só em memória */ } };
  const OCIOSA = 20 * 60000;
  function usuarioLocal(db, ativo) {
    const u = sessao && db.usuarios.find(x => x.id === sessao.id && x.ativo && x.sessao === sessao.v);
    if (!u || Date.now() - sessao.visto > OCIOSA) { guardarSessao(null); throw erroDe('Sua sessão terminou. Entre de novo.', 'SESSAO'); }
    if (ativo) guardarSessao({ ...sessao, visto: Date.now() });
    return u;
  }
  const b64 = async blob => new Promise(ok => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1] || ''); f.readAsDataURL(blob); });
  const local = {
    modo: 'local',
    publico: async () => ({ ...SRV.publico(await ler()), permiteTeste: true }),
    acao: (metodo, params) => comTrava(async () => {
      const db = await ler();
      const aberta = ['login', 'configurar', 'configurarTeste'].includes(metodo);
      const u = aberta ? null : usuarioLocal(db, true);
      const r = await SRV.exec(db, metodo, params, { userId: u && u.id, freio, teste: true });
      if (r.mudou) await gravar(db);
      if (r.resultado.userId && ['login', 'configurar', 'configurarTeste', 'trocarSenha'].includes(metodo)) {
        guardarSessao({ id: r.resultado.userId, v: db.usuarios.find(x => x.id === r.resultado.userId).sessao, visto: Date.now() });
      }
      return r.resultado;
    }),
    retrato: async (rev, ativo) => {
      let db = await ler();
      if (db.ultimaRotina !== PRZ.hojeISO()) db = await comTrava(async () => { const d = await ler(); if (SRV.rotinaDiaria(d)) { SRV.limparPendentes(d, Date.now()); await gravar(d); } return d; });
      const u = usuarioLocal(db, ativo);
      return db.rev === rev ? { igual: true } : SRV.retrato(db, u, PRZ.hojeISO());
    },
    enviar: arq => comTrava(async () => {
      const db = await ler(), u = usuarioLocal(db, true);
      if (arq.size > SRV.limiteAnexo(db.config)) throw erroDe(`"${arq.name}" passa do limite de ${db.config.anexos.maxMb} MB.`, 'VALIDACAO');
      const bytes = new Uint8Array(await arq.arrayBuffer());
      const a = SRV.registrarArquivo(db, u, arq.name, bytes, new Date().toISOString());
      await loja('arquivos', 'readwrite', s => s.put(new Blob([bytes], { type: a.tipo }), a.id));
      await gravar(db);
      return { id: a.id, nome: a.nome, tamanho: a.tamanho };
    }),
    abrir: async a => {
      const db = await ler(), meta = SRV.acharArquivo(db, usuarioLocal(db, true), a.id);
      const blob = meta && await loja('arquivos', 'readonly', s => s.get(a.id));
      if (!blob) throw erroDe('Arquivo não encontrado.', 'NAO_ENCONTRADO');
      const l = document.createElement('a');
      l.href = URL.createObjectURL(blob);
      if (/pdf|image/.test(meta.tipo)) { l.target = '_blank'; l.rel = 'noopener'; } else l.download = meta.nome;
      l.click();
      setTimeout(() => URL.revokeObjectURL(l.href), 60000);
    },
    exportar: async () => {
      const { base } = await local.acao('exportarBase');
      const anexos = {};
      for (const id of SRV.idsArquivos(base)) { const b = await loja('arquivos', 'readonly', s => s.get(id)); if (b) anexos[id] = await b64(b); }
      return { base, anexos };
    },
    importar: async pac => {
      const r = await local.acao('importarBase', { base: pac.base });
      for (const [id, txt] of Object.entries(pac.anexos || {})) {
        if (!/^[0-9a-f]{24}$/.test(id)) continue;
        const meta = [...pac.base.anexosPendentes, ...pac.base.demandas.flatMap(d => [...d.anexos, ...d.historico.flatMap(h => h.anexos)])].find(a => a.id === id);
        const tipo = Object.values(SRV.TIPOS_ARQ).map(t => t[0]).find(t => meta && t === meta.tipo) || 'application/octet-stream';
        const bin = atob(String(txt)), by = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) by[i] = bin.charCodeAt(i);
        await loja('arquivos', 'readwrite', s => s.put(new Blob([by], { type: tipo }), id));
      }
      guardarSessao(null);
      return r;
    },
    sair: async () => guardarSessao(null)
  };

  window.SisTransporte = {
    async iniciar() {
      if (location.protocol === 'file:') return local;
      try { await servidor.publico(); return servidor; } catch (e) { if (e.codigo === 'REDE') throw e; return local; }
    }
  };
})();
