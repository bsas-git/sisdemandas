/* SisDemandas — servidor para uso em rede. Node.js 18+, sem dependências externas.
 * Uso: node server.js   (ou iniciar-windows.bat)
 * Variáveis: PORTA (8080), DADOS (./dados), HOST (0.0.0.0), COOKIE_SEGURO=1 (atrás de proxy HTTPS).
 * HTTPS direto: coloque cert.pem e key.pem na pasta "certificado". */
'use strict';
const http = require('http'), https = require('https'), fs = require('fs'), fsp = fs.promises, path = require('path'), zlib = require('zlib'), crypto = require('crypto'), os = require('os');
if (!globalThis.crypto) globalThis.crypto = crypto.webcrypto; // Node 18
const SEC = require('./js/core/security.js'), PRZ = require('./js/core/prazos.js'), SRV = require('./js/core/service.js');

const SESSAO_OCIOSA = 20 * 60000, SESSAO_MAX = 12 * 3600000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function criarServidor(opc) {
  const dados = path.resolve(opc.dados), pastaAnexos = path.join(dados, 'anexos'), pastaBackup = path.join(dados, 'backups'), arqBase = path.join(dados, 'base.json');
  const agora = opc.agora || Date.now;
  [dados, pastaAnexos, pastaBackup].forEach(p => fs.mkdirSync(p, { recursive: true, mode: 0o700 }));

  let db;
  const carregar = () => { db = fs.existsSync(arqBase) ? JSON.parse(fs.readFileSync(arqBase, 'utf8')) : SRV.baseInicial(); };
  const migrarBase = () => { // guarda a base antiga antes de atualizar o formato
    const v = db.versaoBase;
    if (!SRV.migrar(db)) return;
    fs.copyFileSync(arqBase, path.join(pastaBackup, `base-antes-da-migracao-v${v}.json`));
    fs.writeFileSync(arqBase + '.tmp', JSON.stringify(db), { mode: 0o600 });
    fs.renameSync(arqBase + '.tmp', arqBase);
  };
  carregar(); migrarBase(); // base ilegível interrompe a partida, em vez de começar vazia por cima dela

  // Gravação atômica: arquivo temporário + fsync + troca de nome. Cópia diária antes da primeira gravação do dia.
  async function gravar() {
    const hoje = PRZ.hojeISO(agora()), copia = path.join(pastaBackup, `base-${hoje}.json`);
    if (fs.existsSync(arqBase) && !fs.existsSync(copia)) {
      await fsp.copyFile(arqBase, copia);
      const velhas = (await fsp.readdir(pastaBackup)).filter(f => /^base-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -30);
      await Promise.all(velhas.map(f => fsp.unlink(path.join(pastaBackup, f))));
    }
    const tmp = arqBase + '.tmp', fd = await fsp.open(tmp, 'w', 0o600);
    try { await fd.writeFile(JSON.stringify(db)); await fd.sync(); } finally { await fd.close(); }
    await fsp.rename(tmp, arqBase);
  }
  // Uma alteração por vez; se a gravação falhar, volta ao que está no disco
  let fila = Promise.resolve();
  function emFila(fn) {
    const p = fila.then(fn);
    fila = p.catch(() => {});
    return p;
  }
  async function gravarOuDesfazer() {
    try { await gravar(); } catch (e) {
      console.error('Falha ao gravar a base:', e.message);
      carregar();
      throw new SRV.Erro('O servidor não conseguiu gravar. Nada foi alterado. Verifique o espaço em disco.', 'GRAVACAO', 500);
    }
  }
  async function limparArquivos() {
    if (SRV.limparPendentes(db, agora())) await gravarOuDesfazer();
    const validos = SRV.idsArquivos(db);
    for (const f of await fsp.readdir(pastaAnexos)) {
      const st = await fsp.stat(path.join(pastaAnexos, f));
      if (!validos.has(f) && Date.now() - st.mtimeMs > 86400000) await fsp.unlink(path.join(pastaAnexos, f));
    }
  }

  const freio = SEC.createLoginThrottle({ now: agora });
  const sessoes = new Map(); // guarda só o SHA-256 do token
  const chaveDe = t => crypto.createHash('sha256').update(t).digest('hex');
  const codigoInicial = db.usuarios.length ? null : crypto.randomBytes(4).toString('hex').toUpperCase();
  const teste = opc.teste === true;
  const seguro = opc.https || process.env.COOKIE_SEGURO === '1';
  const NOME = 'sisdemandas';

  function abrirSessao(res, userId) {
    const t = crypto.randomBytes(32).toString('base64url'), u = db.usuarios.find(x => x.id === userId), n = agora();
    sessoes.set(chaveDe(t), { userId, versao: u.sessao, inicio: n, visto: n });
    res.setHeader('Set-Cookie', `${NOME}=${t}; HttpOnly; SameSite=Strict; Path=/${seguro ? '; Secure' : ''}`);
  }
  function sessaoDe(req, renovar) {
    const m = new RegExp(`(?:^|;\\s*)${NOME}=([\\w-]{43})`).exec(req.headers.cookie || '');
    if (!m) return null;
    const k = chaveDe(m[1]), s = sessoes.get(k), n = agora();
    const u = s && db.usuarios.find(x => x.id === s.userId);
    if (!s || !u || !u.ativo || u.sessao !== s.versao || n - s.visto > SESSAO_OCIOSA || n - s.inicio > SESSAO_MAX) { sessoes.delete(k); return null; }
    if (renovar) s.visto = n;
    return { k, u };
  }
  setInterval(() => { const n = agora(); sessoes.forEach((s, k) => { if (n - s.visto > SESSAO_OCIOSA) sessoes.delete(k); }); ips.clear(); }, 60000).unref();

  const ips = new Map(); // tentativas de login por minuto, por endereço
  function limitarIp(req) {
    const ip = req.socket.remoteAddress, n = (ips.get(ip) || 0) + 1;
    ips.set(ip, n);
    if (n > 30) throw new SRV.Erro('Muitas tentativas deste computador. Aguarde um minuto.', 'BLOQUEADO', 429);
  }

  function corpo(req, max) {
    return new Promise((ok, erro) => {
      const partes = []; let n = 0;
      req.on('data', b => {
        n += b.length;
        if (n > max) { erro(new SRV.Erro('Conteúdo grande demais.', 'TAMANHO', 413)); req.removeAllListeners('data'); req.resume(); return; }
        partes.push(b);
      });
      req.on('end', () => ok(Buffer.concat(partes)));
      req.on('error', erro);
    });
  }
  function json(req, res, status, obj) {
    let b = Buffer.from(JSON.stringify(obj));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (b.length > 2048 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { b = zlib.gzipSync(b); res.setHeader('Content-Encoding', 'gzip'); }
    res.writeHead(status, { 'Content-Length': b.length });
    res.end(b);
  }
  const local = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

  async function api(req, res, url) {
    const rota = url.pathname.slice(5);
    if (req.method === 'POST') {
      // SameSite=Strict + conferência de origem barram requisições forjadas por outros sites
      const o = req.headers.origin;
      if (o && new URL(o).host !== req.headers.host) throw new SRV.Erro('Origem não permitida.', 'ORIGEM', 403);
    }
    if (rota === 'publico' && req.method === 'GET') {
      return json(req, res, 200, { ...SRV.publico(db), pedirCodigo: !db.usuarios.length && !local(req), permiteTeste: teste });
    }
    if (rota === 'retrato' && req.method === 'GET') {
      const s = sessaoDe(req, url.searchParams.get('ativo') === '1');
      if (!s) throw new SRV.Erro('Sua sessão terminou. Entre de novo.', 'SESSAO', 401);
      if (db.ultimaRotina !== PRZ.hojeISO(agora())) await emFila(async () => { if (SRV.rotinaDiaria(db, agora())) await gravarOuDesfazer(); });
      const u = db.usuarios.find(x => x.id === s.u.id);
      return json(req, res, 200, Number(url.searchParams.get('rev')) === db.rev ? { igual: true } : SRV.retrato(db, u, PRZ.hojeISO(agora())));
    }
    if (rota === 'acao' && req.method === 'POST') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new SRV.Erro('Formato inválido.', 'FORMATO', 415);
      const s = sessaoDe(req, true);
      const { metodo, params } = lerJson(await corpo(req, 4 * 1024 * 1024));
      if (metodo === 'importarBase' || metodo === 'exportarBase') throw new SRV.Erro('Ação desconhecida.', 'NAO_ENCONTRADO', 404);
      const inicial = metodo === 'configurar' || metodo === 'configurarTeste';
      if (metodo === 'login' || inicial) limitarIp(req);
      if (inicial && codigoInicial && !local(req) && !SEC.constantTimeEqual(String((params || {}).codigo || '').trim().toUpperCase(), codigoInicial)) throw new SRV.Erro('Informe o código mostrado na janela do servidor.', 'PERMISSAO', 403);
      const r = await emFila(async () => {
        const x = await SRV.exec(db, metodo, params, { userId: s && s.u.id, freio, agora: agora(), teste });
        if (x.mudou) await gravarOuDesfazer();
        return x.resultado;
      });
      if (['login', 'configurar', 'configurarTeste', 'trocarSenha'].includes(metodo)) { if (s) sessoes.delete(s.k); abrirSessao(res, r.userId); }
      return json(req, res, 200, r);
    }
    if (rota === 'sair' && req.method === 'POST') {
      const s = sessaoDe(req);
      if (s) sessoes.delete(s.k);
      res.setHeader('Set-Cookie', `${NOME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
      return json(req, res, 200, {});
    }
    // Daqui em diante exige sessão com senha definitiva
    const s = sessaoDe(req, true);
    if (!s || s.u.trocarSenha) throw new SRV.Erro('Sua sessão terminou. Entre de novo.', 'SESSAO', 401);
    if (rota === 'arquivo' && req.method === 'POST') {
      const bytes = await corpo(req, SRV.limiteAnexo(db.config) + 1);
      const a = await emFila(async () => {
        const reg = SRV.registrarArquivo(db, db.usuarios.find(x => x.id === s.u.id), url.searchParams.get('nome'), bytes, new Date(agora()).toISOString());
        try { await fsp.writeFile(path.join(pastaAnexos, reg.id), bytes, { mode: 0o600, flag: 'wx' }); } catch (e) { carregar(); throw e; }
        await gravarOuDesfazer();
        return reg;
      });
      return json(req, res, 200, { id: a.id, nome: a.nome, tamanho: a.tamanho });
    }
    const m = /^arquivo\/([0-9a-f]{24})$/.exec(rota);
    if (m && req.method === 'GET') {
      const a = SRV.acharArquivo(db, s.u, m[1]), arq = path.join(pastaAnexos, m[1]);
      if (!a || !fs.existsSync(arq)) throw new SRV.Erro('Arquivo não encontrado.', 'NAO_ENCONTRADO', 404);
      const abre = /^(application\/pdf|image\/(png|jpeg|webp))$/.test(a.tipo) && url.searchParams.get('baixar') !== '1';
      if (a.tipo !== 'application/pdf') res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox"); else res.removeHeader('Content-Security-Policy');
      res.writeHead(200, { 'Content-Type': a.tipo, 'Content-Length': fs.statSync(arq).size, 'Cache-Control': 'private, no-store', 'Content-Disposition': `${abre ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16))}` });
      return fs.createReadStream(arq).pipe(res);
    }
    if (rota === 'backup' && req.method === 'GET') {
      const pac = await emFila(async () => {
        const { resultado } = await SRV.exec(db, 'exportarBase', {}, { userId: s.u.id, freio, agora: agora() });
        await gravarOuDesfazer();
        const anexos = {};
        for (const id of SRV.idsArquivos(db)) { const f = path.join(pastaAnexos, id); if (fs.existsSync(f)) anexos[id] = (await fsp.readFile(f)).toString('base64'); }
        return { base: resultado.base, anexos };
      });
      return json(req, res, 200, pac);
    }
    if (rota === 'backup' && req.method === 'POST') {
      if (!SRV.pode(db, s.u, 'config')) throw new SRV.Erro('Seu perfil não permite esta ação.', 'PERMISSAO', 403);
      const pac = lerJson(await corpo(req, 400 * 1024 * 1024));
      await emFila(async () => {
        if (fs.existsSync(arqBase)) await fsp.copyFile(arqBase, path.join(pastaBackup, `antes-da-restauracao-${agora()}.json`));
        await SRV.exec(db, 'importarBase', { base: pac.base }, { userId: s.u.id, freio, agora: agora() });
        for (const [id, b64] of Object.entries(pac.anexos || {})) if (/^[0-9a-f]{24}$/.test(id)) await fsp.writeFile(path.join(pastaAnexos, id), Buffer.from(String(b64), 'base64'), { mode: 0o600 });
        await gravarOuDesfazer();
      });
      sessoes.clear();
      return json(req, res, 200, { encerrarSessao: true });
    }
    throw new SRV.Erro('Rota não encontrada.', 'NAO_ENCONTRADO', 404);
  }
  function lerJson(b) { try { return JSON.parse(b.toString('utf8')) || {}; } catch (e) { throw new SRV.Erro('Conteúdo inválido.', 'FORMATO', 400); } }

  // Só index.html, css/ e js/ são públicos; a pasta de dados nunca é servida
  async function estatico(req, res, url) {
    let p;
    try { p = decodeURIComponent(url.pathname); } catch (e) { p = '?'; }
    if (p === '/') p = '/index.html';
    if (!['GET', 'HEAD'].includes(req.method) || !/^\/(index\.html|(css|js)\/[\w./-]+)$/.test(p) || p.includes('..')) { res.writeHead(404); return res.end('Não encontrado'); }
    const arq = path.join(__dirname, p), tipo = MIME[path.extname(arq)];
    let b;
    try { if (!tipo) throw 0; b = await fsp.readFile(arq); } catch (e) { res.writeHead(404); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': b.length, 'Cache-Control': 'no-cache' });
    res.end(b);
  }

  const tratar = async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', CSP);
    if (opc.https) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://interno');
      if (url.pathname.startsWith('/api/')) await api(req, res, url); else await estatico(req, res, url);
    } catch (e) {
      const nosso = e instanceof SRV.Erro;
      if (!nosso) console.error(new Date().toISOString(), req.method, req.url.split('?')[0], e);
      if (!res.headersSent) json(req, res, nosso ? e.http : 500, { erro: nosso ? e.message : 'Erro interno do servidor.', codigo: nosso ? e.codigo : 'INTERNO' }); else res.destroy();
    }
  };
  const srv = opc.https ? https.createServer(opc.https, tratar) : http.createServer(tratar);
  srv.codigoInicial = codigoInicial;
  srv.limparArquivos = () => emFila(limparArquivos);
  return srv;
}

if (require.main === module) {
  const porta = Number(process.env.PORTA) || 8080, host = process.env.HOST || '0.0.0.0';
  const cert = path.join(__dirname, 'certificado');
  const tls = fs.existsSync(path.join(cert, 'cert.pem')) ? { cert: fs.readFileSync(path.join(cert, 'cert.pem')), key: fs.readFileSync(path.join(cert, 'key.pem')) } : null;
  const srv = criarServidor({ dados: process.env.DADOS || path.join(__dirname, 'dados'), https: tls, teste: process.env.TESTE === '1' });
  srv.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `A porta ${porta} já está em uso. Feche o outro programa ou defina PORTA.` : e.message); process.exit(1); });
  srv.listen(porta, host, () => {
    const p = tls ? 'https' : 'http';
    console.log(`\nSisDemandas no ar.\n  Neste computador: ${p}://localhost:${porta}`);
    if (host === '0.0.0.0') Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).forEach(i => console.log(`  Na rede:          ${p}://${i.address}:${porta}`));
    if (srv.codigoInicial) console.log(`\nPrimeiro acesso: abra o endereço e crie o administrador.\nSe abrir de outro computador, use o código: ${srv.codigoInicial}`);
    if (process.env.TESTE === '1') console.log('\nAMBIENTE DE TESTE: senhas fracas. Não use dados reais.');
    if (!tls) console.log('\nAviso: sem HTTPS, as senhas trafegam abertas na rede. Veja o LEIA-ME para ativar o certificado.');
    srv.limparArquivos().catch(e => console.error('Limpeza de anexos:', e.message));
    setInterval(() => srv.limparArquivos().catch(e => console.error('Limpeza de anexos:', e.message)), 6 * 3600000).unref();
  });
}
module.exports = { criarServidor };
