'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { criarServidor } = require('../server.js');
const SENHA = 'Poste-azul-42';

async function subir(t) {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'sisdem-')), rel = { t: Date.now() };
  const srv = criarServidor({ dados, agora: () => rel.t });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  t.after(() => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(); fs.rmSync(dados, { recursive: true }); });
  const url = `http://127.0.0.1:${srv.address().port}`;
  const cliente = () => {
    let ck = '';
    const f = async (rota, opc = {}) => {
      const r = await fetch(url + rota, { ...opc, headers: { cookie: ck, ...(opc.headers || {}) } });
      const sc = r.headers.get('set-cookie'); if (sc) { ck = sc.split(';')[0]; f.setCookie = sc; }
      return r;
    };
    f.acao = async (metodo, params, h) => { const r = await f('/api/acao', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify({ metodo, params }) }); return { s: r.status, j: await r.json() }; };
    return f;
  };
  return { dados, rel, url, cliente };
}

test('servidor: configuração, sessão, arquivos e isolamento', async t => {
  const { dados, rel, cliente } = await subir(t), a = cliente(), anon = cliente();
  assert.equal((await (await a('/api/publico')).json()).configurar, true);
  assert.equal((await a.acao('configurar', { nome: 'A', login: 'admin', senha: SENHA, empresa: 'E' })).s, 200);
  assert.match(a.setCookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await a.acao('salvarModulos', { demandasInternas: true })).s, 200);
  assert.equal((await anon.acao('configurar', { nome: 'B', login: 'bbb', senha: SENHA, empresa: 'E' })).s, 403);
  assert.equal((await anon('/api/retrato')).status, 401);

  const base = fs.readFileSync(path.join(dados, 'base.json'), 'utf8');
  assert.ok(base.includes('pbkdf2$sha256$600000$') && !base.includes(SENHA));

  // Pasta de dados e código do servidor não são servidos
  for (const p of ['/dados/base.json', '/server.js', '/js/../server.js', '/js/%2e%2e/server.js', '/package.json', '/js/..%2fdados/base.json']) assert.equal((await anon(p)).status, 404, p);
  const pg = await anon('/'); assert.equal(pg.status, 200); assert.match(pg.headers.get('content-security-policy'), /script-src 'self'/);

  // Origem forjada
  assert.equal((await a.acao('auditoria', {}, { origin: 'http://malicioso.test' })).s, 403);

  // Anexo
  const up = await (await a('/api/arquivo?nome=oficio.pdf', { method: 'POST', body: Buffer.from('%PDF-1.4 x') })).json();
  assert.ok(up.id);
  const r = await (await a('/api/retrato')).json(), tipo = r.tipos.find(x => x.nome === 'Vistoria em campo'), eng = r.setores.find(x => x.sigla === 'ENG').id;
  const d = await a.acao('criarDemanda', { descricao: 'D', natureza: 'INTERNA', tipoId: tipo.id, municipioId: r.municipios[0].id, pastaId: r.pastas[0].id, setorId: eng, pedidoEm: r.hoje, vencimento: '', realizadaEm: '', anexos: [up.id] });
  assert.equal(d.s, 200);
  assert.equal((await anon('/api/arquivo/' + up.id)).status, 401);
  assert.equal(await (await a('/api/arquivo/' + up.id)).text(), '%PDF-1.4 x');

  // Outro usuário, outro setor: não vê a demanda nem o anexo
  const nu = (await a.acao('salvarUsuario', { nome: 'T', login: 'tis', setorId: r.setores.find(x => x.sigla === 'TIS').id, perfil: 'operador', ativo: true })).j;
  const b = cliente();
  assert.equal((await b.acao('login', { login: 'tis', senha: nu.senhaProvisoria })).s, 200);
  assert.equal((await (await b('/api/retrato')).json()).trocarSenha, true);
  assert.equal((await b('/api/arquivo/' + up.id)).status, 401);
  assert.equal((await b.acao('trocarSenha', { atual: nu.senhaProvisoria, nova: SENHA })).s, 200);
  assert.equal((await (await b('/api/retrato')).json()).demandas.length, 0);
  assert.equal((await b('/api/arquivo/' + up.id)).status, 404);
  assert.equal((await b('/api/backup')).status, 403);

  // Inativar derruba a sessão na hora
  await a.acao('salvarUsuario', { id: nu.id, nome: 'T', login: 'tis', setorId: eng, perfil: 'operador', ativo: false });
  assert.equal((await b('/api/retrato')).status, 401);

  // Consulta passiva não renova a sessão; ociosidade de 20 min encerra
  rel.t += 15 * 60000; assert.equal((await a('/api/retrato?ativo=0')).status, 200);
  rel.t += 6 * 60000; assert.equal((await a('/api/retrato?ativo=0')).status, 401);
});

test('servidor: backup completo, restauração e base corrompida', async t => {
  const { dados, cliente } = await subir(t), a = cliente();
  await a.acao('configurar', { nome: 'A', login: 'admin', senha: SENHA, empresa: 'E', demonstracao: true });
  const pac = await (await a('/api/backup')).json();
  assert.equal(pac.base.demandas.length, 7);
  await a.acao('removerDemonstracao', {});
  assert.equal((await a('/api/backup', { method: 'POST', body: JSON.stringify(pac) })).status, 200);
  assert.equal((await a('/api/retrato')).status, 401);
  assert.equal((await a.acao('login', { login: 'admin', senha: SENHA })).s, 200);
  assert.equal((await (await a('/api/retrato')).json()).demandas.length, 7);
  assert.ok(fs.readdirSync(path.join(dados, 'backups')).some(f => f.startsWith('antes-da-restauracao')));
  const ruim = fs.mkdtempSync(path.join(os.tmpdir(), 'sisdem-')); fs.writeFileSync(path.join(ruim, 'base.json'), '{');
  assert.throws(() => criarServidor({ dados: ruim }), SyntaxError);
});
