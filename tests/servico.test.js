'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const SEC = require('../js/core/security.js'), P = require('../js/core/prazos.js'), S = require('../js/core/service.js');
const AGORA = Date.parse('2026-12-23T15:00:00Z'), SENHA = 'Poste-azul-42';

async function cena() {
  const db = S.baseInicial(), freio = SEC.createLoginThrottle({ now: () => amb.t }), amb = { t: AGORA };
  const como = (u, m, p) => S.exec(db, m, p, { userId: u && u.id, freio, agora: amb.t }).then(r => r.resultado);
  await como(null, 'configurar', { nome: 'Admin', login: 'admin', senha: SENHA, empresa: 'Teste' });
  await como(db.usuarios[0], 'salvarModulos', { demandasInternas: true }); // vem desativado; boa parte das regras é das internas
  const setor = s => db.setores.find(x => x.sigla === s).id, adm = db.usuarios[0];
  const criarU = async (login, sig, perfil) => { const r = await como(adm, 'salvarUsuario', { nome: login, login, setorId: setor(sig), perfil, ativo: true }); const u = db.usuarios.find(x => x.id === r.id); u.trocarSenha = false; u._s = r.senhaProvisoria; return u; };
  const eng = await criarU('eng', 'ENG', 'operador'), eng2 = await criarU('eng2', 'ENG', 'operador'), tis = await criarU('tis', 'TIS', 'operador'), ver = await criarU('ver', 'ENG', 'consulta');
  const tipo = n => db.tipos.find(t => t.nome === n);
  const dem = (o) => ({ descricao: 'Texto', natureza: 'INTERNA', tipoId: tipo('Vistoria em campo').id, municipioId: db.municipios.find(m => m.nome === 'PILAR').id, pastaId: db.pastas[0].id, setorId: setor('ENG'), pedidoEm: '2026-12-23', vencimento: '2026-12-31', realizadaEm: '', ...o });
  const pega = id => db.demandas.find(d => d.id === id);
  const motivo = db.motivos[0].id;
  return { motivo, db, como, setor, adm, eng, eng2, tis, ver, tipo, dem, pega, amb };
}
const rec = (p, re) => assert.rejects(p, e => e instanceof S.Erro && (!re || re.test(e.message) || re.test(e.codigo)));

test('senha: PBKDF2 com 600 mil iterações, sal por usuário, nunca devolvida', async () => {
  const { db, eng, eng2, adm } = await cena();
  const h = SEC.parseStoredHash(adm.senhaHash);
  assert.equal(h.kind, 'pbkdf2'); assert.ok(h.iterations >= 600000);
  assert.notEqual(SEC.parseStoredHash(eng.senhaHash).salt, SEC.parseStoredHash(eng2.senhaHash).salt);
  const r = JSON.stringify(S.retrato(db, adm, '2026-12-23'));
  assert.ok(!r.includes('senhaHash') && !r.includes('pbkdf2'));
  assert.ok(!JSON.stringify(db).includes(SENHA));
});
test('login: mensagem única, bloqueio após 5 falhas, e-mail e login no mesmo contador', async () => {
  const { como, adm, amb } = await cena();
  adm.email = 'a@b.co';
  await rec(como(null, 'login', { login: 'naoexiste', senha: 'x' }), /Login ou senha incorretos/);
  for (let i = 0; i < 4; i++) await rec(como(null, 'login', { login: i % 2 ? 'admin' : 'a@b.co', senha: 'errada' }), /Login ou senha incorretos/);
  await rec(como(null, 'login', { login: 'admin', senha: 'errada' }), /Aguarde/);
  await rec(como(null, 'login', { login: 'admin', senha: SENHA }), /BLOQUEADO/);
  amb.t += 31000;
  assert.equal((await como(null, 'login', { login: 'ADMIN', senha: SENHA })).userId, adm.id);
});
test('senha provisória obriga a troca e bloqueia o resto', async () => {
  const { db, como, adm, setor } = await cena();
  const r = await como(adm, 'salvarUsuario', { nome: 'N', login: 'novo', setorId: setor('ENG'), perfil: 'operador', ativo: true });
  const u = db.usuarios.find(x => x.id === r.id);
  await rec(como(u, 'criarDemanda', {}), /TROCAR_SENHA/);
  assert.equal(S.retrato(db, u, '2026-12-23').demandas, undefined);
  await rec(como(u, 'trocarSenha', { atual: r.senhaProvisoria, nova: 'curta' }), /pelo menos 10/);
  await rec(como(u, 'trocarSenha', { atual: 'errada', nova: SENHA }), /não confere/);
  const v = u.sessao;
  await como(u, 'trocarSenha', { atual: r.senhaProvisoria, nova: SENHA });
  assert.equal(u.trocarSenha, false); assert.ok(u.sessao > v);
});
test('chegada no setor avisa os colegas; confirmação devolve aviso a quem enviou', async () => {
  const { db, como, adm, eng, eng2, tis, ver, dem, pega } = await cena();
  const r = await como(adm, 'criarDemanda', dem());
  const d = pega(r.id);
  assert.equal(d.codigo, 'DEM-0001/2026'); assert.equal(d.vencimento, '2026-12-31'); assert.equal(d.status, 'ABERTA');
  assert.deepEqual(db.notificacoes.filter(n => n.tipo === 'CHEGOU').map(n => n.userId).sort(), [eng.id, eng2.id, ver.id].sort());
  await rec(como(adm, 'confirmarRecebimento', { id: d.id }), /setor de destino/);
  await rec(como(tis, 'confirmarRecebimento', { id: d.id }), /não encontrada/);
  await rec(como(ver, 'confirmarRecebimento', { id: d.id }), /perfil/);
  await como(eng, 'confirmarRecebimento', { id: d.id });
  assert.equal(d.status, 'ANDAMENTO'); assert.equal(d.recebidaPorId, eng.id);
  assert.ok(db.notificacoes.some(n => n.tipo === 'CONFIRMADA' && n.userId === adm.id));
  await rec(como(eng2, 'confirmarRecebimento', { id: d.id }), /já foi/);
});
test('setor sem usuários gera alerta a quem cadastrou', async () => {
  const { como, adm, dem, setor } = await cena();
  assert.match((await como(adm, 'criarDemanda', dem({ setorId: setor('SUP') }))).aviso, /não tem usuário ativo/);
});
test('quem é de outro setor não vê nem altera a demanda', async () => {
  const { db, como, adm, tis, eng, dem } = await cena();
  const { id } = await como(adm, 'criarDemanda', dem());
  assert.equal(S.retrato(db, tis, 'x').demandas.length, 0); assert.equal(S.retrato(db, eng, 'x').demandas.length, 1);
  for (const m of ['acompanhar', 'encerrar', 'cancelar', 'encaminhar', 'alterarDatas', 'anexar', 'editarDemanda']) await rec(como(tis, m, { id }));
  for (const m of ['salvarUsuario', 'salvarSetor', 'salvarTipo', 'salvarFeriado', 'salvarConfig', 'salvarPermissao', 'exportarBase', 'importarBase', 'auditoria', 'redefinirSenha', 'removerDemonstracao']) await rec(como(eng, m, {}), /PERMISSAO/);
  await rec(como(adm, 'constructor', {}), /desconhecida/); await rec(como(null, 'criarDemanda', dem()), /SESSAO/);
});
test('cobrança externa: status, próxima cobrança, resposta e validações', async () => {
  const { db, como, adm, tipo, dem, setor, pega, amb } = await cena();
  const { id } = await como(adm, 'criarDemanda', dem({ natureza: 'EXTERNA', tipoId: tipo('Ligação nova').id }));
  const cob = { id, tipo: 'COBRANCA', texto: 'Cobrei', canal: 'EMAIL', data: '2026-12-23', proximaCobranca: '2026-12-28' };
  await rec(como(adm, 'acompanhar', { ...cob, proximaCobranca: '2026-12-23' }), /futura/);
  await rec(como(adm, 'acompanhar', { ...cob, canal: 'x' }), /Canal/);
  await rec(como(adm, 'acompanhar', { ...cob, data: '2026-12-24' }), /futuro/);
  await como(adm, 'acompanhar', cob);
  assert.equal(pega(id).status, 'AGUARDANDO'); assert.equal(pega(id).proximaCobranca, '2026-12-28');
  await como(adm, 'acompanhar', { ...cob, tipo: 'RESPOSTA', proximaCobranca: '' });
  assert.equal(pega(id).status, 'ANDAMENTO'); assert.equal(pega(id).proximaCobranca, '');
  void db; void amb;
});
test('encaminhamento reinicia o recebimento e avisa o novo setor', async () => {
  const { db, como, adm, eng, tis, dem, setor, pega } = await cena();
  const { id } = await como(adm, 'criarDemanda', dem({ responsavelId: eng.id }));
  await como(eng, 'confirmarRecebimento', { id });
  await como(eng, 'encaminhar', { id, setorId: setor('TIS'), motivo: 'Sistema' });
  const d = pega(id);
  assert.equal(d.status, 'ABERTA'); assert.equal(d.responsavelId, ''); assert.equal(d.recebidaEm, '');
  assert.ok(db.notificacoes.some(n => n.tipo === 'CHEGOU' && n.userId === tis.id));
  await rec(como(eng, 'encerrar', { id, realizadaEm: '2026-12-23', resultado: 'x' }), /outro setor/);
});
test('datas: validação, prazo opcional, justificativa e permissão', async () => {
  const { como, adm, eng, dem, pega } = await cena();
  await rec(como(adm, 'criarDemanda', dem({ pedidoEm: '2026-12-24' })), /futuro/); await rec(como(adm, 'criarDemanda', dem({ vencimento: '2026-12-22' })), /anterior/);
  await rec(como(adm, 'criarDemanda', dem({ realizadaEm: '2026-12-22' })), /realização/); await rec(como(adm, 'criarDemanda', dem({ pedidoEm: '' })), /pedido/);
  const { id } = await como(adm, 'criarDemanda', dem({ pedidoEm: '2026-12-10', vencimento: '' }));
  const p = { id, pedidoEm: '2026-12-10', vencimento: '2026-12-15', realizadaEm: '' };
  await como(eng, 'alterarDatas', p); // primeiro prazo: livre
  await rec(como(eng, 'alterarDatas', { ...p, vencimento: '2026-12-20', motivo: 'x' }), /perfil/);
  await rec(como(adm, 'alterarDatas', { ...p, vencimento: '2026-12-20', motivo: ' ' }), /Justificativa/);
  await rec(como(adm, 'alterarDatas', p), /iguais/);
  await como(adm, 'alterarDatas', { ...p, vencimento: '2026-12-20', motivo: 'Acordo' });
  assert.match(pega(id).historico.at(-1).texto, /15\/12\/2026 → 20\/12\/2026. Justificativa: Acordo/);
  await como(eng, 'alterarDatas', { ...p, vencimento: '2026-12-20', realizadaEm: '2026-12-21' }); assert.equal(pega(id).realizadaEm, '2026-12-21');
  assert.equal(pega(id).status, 'ABERTA');
});
test('externa fica no setor de quem cadastra, sem destino, associação nem encaminhamento', async () => {
  const { db, como, adm, eng, dem, tipo, setor, pega } = await cena();
  const ext = o => dem({ natureza: 'EXTERNA', tipoId: tipo('Ligação nova').id, ...o });
  const a = (await como(adm, 'criarDemanda', ext({ setorId: setor('ENG'), responsavelId: eng.id }))).id;
  assert.deepEqual([pega(a).setorId, pega(a).responsavelId, pega(a).status], [adm.setorId, '', 'ANDAMENTO']);
  const b = (await como(adm, 'criarDemanda', ext({ vinculoId: a, vinculoTipo: 'RELACIONADA' }))).id; assert.equal(db.vinculos.length, 0);
  await rec(como(adm, 'encaminhar', { id: a, setorId: setor('ENG'), motivo: 'x' }), /internas/);
  await rec(como(adm, 'associar', { id: a, outraId: b, tipo: 'RELACIONADA' }), /interna/);
  await como(adm, 'criarDemanda', dem({ vinculoId: a, vinculoTipo: 'RELACIONADA' })); assert.equal(db.vinculos.length, 1);
});
test('encerrar bloqueia a demanda; reabrir exige a senha de quem reabre', async () => {
  const { motivo, como, adm, eng, dem, tipo, pega, amb } = await cena();
  const { id } = await como(adm, 'criarDemanda', dem({ natureza: 'EXTERNA', tipoId: tipo('Ligação nova').id, pedidoEm: '2026-12-01', vencimento: '2026-12-10' }));
  await rec(como(adm, 'encerrar', { id, atendida: 'SIM', realizadaEm: '' }), /realização/);
  await como(adm, 'encerrar', { id, atendida: 'SIM', realizadaEm: '2026-12-12' });
  assert.equal(pega(id).status, 'CONCLUIDA'); assert.match(pega(id).historico.at(-1).texto, /2 dia\(s\) de atraso/);
  for (const [m, p] of [['acompanhar', { tipo: 'OBSERVACAO', texto: 'x' }], ['alterarDatas', { pedidoEm: '2026-12-01' }], ['anexar', {}], ['cancelar', { motivo: 'x' }], ['editarDemanda', {}]]) await rec(como(adm, m, { id, ...p }), /encerrada/);
  await rec(como(adm, 'reabrir', { id, motivo: 'x' }), /senha não confere/); await rec(como(adm, 'reabrir', { id, motivo: 'x', senha: eng._s }), /senha não confere/);
  await rec(como(adm, 'reabrir', { id, senha: SENHA }), /Motivo/); assert.equal(pega(id).status, 'CONCLUIDA');
  await como(adm, 'reabrir', { id, motivo: 'Refazer', senha: SENHA });
  assert.deepEqual([pega(id).status, pega(id).realizadaEm, pega(id).encerradaEm], ['ANDAMENTO', '', '']);
  await como(adm, 'encerrar', { id, atendida: 'SIM', realizadaEm: '2026-12-12' });
  for (let i = 0; i < 5; i++) await rec(como(adm, 'reabrir', { id, motivo: 'x', senha: 'errada' }), /não confere/);
  await rec(como(adm, 'reabrir', { id, motivo: 'x', senha: SENHA }), /BLOQUEADO/); amb.t += 31000;
  await como(adm, 'reabrir', { id, motivo: 'x', senha: SENHA });
});
test('associações: inverso, duplicidade, ciclo e bloqueio de conclusão', async () => {
  const { motivo, db, como, adm, eng, dem, pega } = await cena();
  const [a, b, x] = [(await como(adm, 'criarDemanda', dem())).id, (await como(adm, 'criarDemanda', dem())).id, (await como(adm, 'criarDemanda', dem())).id];
  await como(adm, 'associar', { id: a, outraId: b, tipo: 'DEPENDE' });
  await rec(como(adm, 'associar', { id: b, outraId: a, tipo: 'RELACIONADA' }), /já estão/);
  await como(adm, 'associar', { id: b, outraId: x, tipo: 'DEPENDE' });
  await rec(como(adm, 'associar', { id: x, outraId: a, tipo: 'DEPENDE' }), /ciclo/);
  await rec(como(adm, 'associar', { id: a, outraId: x, tipo: 'DEPENDE', inverso: true }), /ciclo/);
  await rec(como(adm, 'associar', { id: a, outraId: a, tipo: 'RELACIONADA' }), /ela mesma/);
  await como(eng, 'confirmarRecebimento', { id: a });
  const fim = { id: a, atendida: 'SIM', realizadaEm: '2026-12-23', resultado: 'ok' };
  await rec(como(eng, 'encerrar', fim), /DEPENDENCIA/); assert.equal(pega(a).status, 'ANDAMENTO');
  await como(eng, 'encerrar', { ...fim, forcar: true }); assert.match(pega(a).historico.at(-1).texto, /em aberto/);
  await como(adm, 'desassociar', { id: db.vinculos[0].id }); assert.equal(db.vinculos.length, 1);
});
test('edição simultânea é detectada', async () => {
  const { como, adm, dem, pega } = await cena();
  const { id } = await como(adm, 'criarDemanda', dem()); const v = pega(id).versao;
  await como(adm, 'editarDemanda', { ...dem({ descricao: 'B' }), id, versao: v });
  await rec(como(adm, 'editarDemanda', { ...dem({ descricao: 'C' }), id, versao: v }), /CONFLITO/);
  assert.equal(pega(id).descricao, 'B');
});
test('referências: cadastro só com descrição e ativo; valor informado na demanda', async () => {
  const { db, como, adm, eng, dem, pega } = await cena();
  await rec(como(eng, 'salvarReferencia', { descricao: 'OS', ativo: true }), /PERMISSAO/); await rec(como(adm, 'salvarReferencia', { descricao: 'oficio', ativo: true }), /Já existe/);
  await como(adm, 'salvarReferencia', { descricao: 'Ordem de serviço', ativo: true, sigla: 'x' });
  const os = db.referencias.at(-1); assert.deepEqual(Object.keys(os), ['id', 'descricao', 'ativo']);
  const cria = refs => como(adm, 'criarDemanda', dem({ referencias: refs })), v = valor => ({ refId: os.id, valor });
  await rec(cria([v(' ')]), /valor de "Ordem/); await rec(cria([{ refId: '', valor: '9' }]), /Escolha a referência/); await rec(cria([{ refId: 'zz', valor: '9' }]), /não encontrado/);
  const { id } = await cria([v('1'), v('2'), v('1')]); assert.deepEqual(pega(id).referencias.map(x => x.valor), ['1', '2']);
  await rec(como(adm, 'excluirCadastro', { lista: 'referencias', id: os.id }), /em uso/);
  await como(adm, 'salvarReferencia', { id: os.id, descricao: 'OS', ativo: false }); await rec(cria([v('3')]), /inativa/);
  await como(adm, 'editarDemanda', { ...dem({ referencias: [v('5')] }), id, versao: pega(id).versao }); assert.equal(pega(id).referencias[0].valor, '5');
  assert.match(pega(id).historico.at(-1).texto, /referências/);
});
test('não é possível ficar sem administrador', async () => {
  const { como, adm } = await cena();
  await rec(como(adm, 'salvarUsuario', { id: adm.id, nome: 'A', login: 'admin', setorId: adm.setorId, perfil: 'operador', ativo: true }), /administrador/);
  await rec(como(adm, 'salvarPermissao', { perfil: 'administrador', permissao: 'config', valor: false }), /sem administrador/);
  await rec(como(adm, 'excluirUsuario', { id: adm.id }), /própria/);
});
test('rotina diária avisa atraso uma vez e cobrança no dia', async () => {
  const { db, como, adm, eng, dem, amb } = await cena();
  await como(adm, 'criarDemanda', dem({ pedidoEm: '2026-12-01', vencimento: '2026-12-08', responsavelId: eng.id }));
  const t = () => db.notificacoes.filter(n => n.tipo === 'ATRASO').length;
  assert.equal(S.rotinaDiaria(db, amb.t), true); assert.equal(t(), 2); // responsável e quem cadastrou
  assert.equal(S.rotinaDiaria(db, amb.t), false);
  S.rotinaDiaria(db, amb.t + 86400000); assert.equal(t(), 2);
});
test('anexos: extensão, conteúdo, dono e acesso', async () => {
  const { db, como, adm, eng, tis, dem } = await cena();
  const pdf = Buffer.from('%PDF-1.4 teste'), em = new Date(AGORA).toISOString();
  assert.throws(() => S.registrarArquivo(db, adm, 'a.exe', pdf, em), /não aceito/);
  assert.throws(() => S.registrarArquivo(db, adm, 'a.pdf', Buffer.from('<html>'), em), /não corresponde/);
  const a = S.registrarArquivo(db, adm, '..\\..\\x/oficio.pdf', pdf, em); assert.equal(a.nome, 'oficio.pdf');
  await rec(como(eng, 'criarDemanda', dem({ anexos: [a.id] })), /anexos/);
  await como(adm, 'criarDemanda', dem({ anexos: [a.id] }));
  assert.ok(S.acharArquivo(db, eng, a.id)); assert.equal(S.acharArquivo(db, tis, a.id), null); assert.equal(db.anexosPendentes.length, 0);
});
test('backup: vai e volta, recusa arquivo inválido', async () => {
  const { db, como, adm, dem } = await cena();
  await como(adm, 'criarDemanda', dem());
  const b = JSON.parse(JSON.stringify((await como(adm, 'exportarBase')).base));
  await rec(como(adm, 'importarBase', { base: { x: 1 } }), /não é um backup/);
  await rec(como(adm, 'importarBase', { base: { ...b, usuarios: [] } }), /administrador/);
  await rec(como(adm, 'importarBase', { base: { ...b, demandas: [{ ...b.demandas[0], id: '"><img' }] } }), /corrompidos/);
  await como(adm, 'cancelar', { id: b.demandas[0].id, motivo: 'x' });
  await como(adm, 'importarBase', { base: b }); assert.equal(db.demandas[0].status, 'ABERTA');
});
test('nomenclatura: marcadores, reinício, próximo número e validação', async () => {
  const { db, como, adm, eng, dem, pega } = await cena();
  const cod = async o => pega((await como(adm, 'criarDemanda', dem(o))).id).codigo;
  const muda = o => como(adm, 'salvarNomenclatura', { modelo: 'DEM-{SEQ}/{ANO}', digitos: 4, reinicio: 'ANUAL', proximo: 1, ...o });
  assert.equal(await cod(), 'DEM-0001/2026');
  await muda({ modelo: '{MUN}-{PASTA}-{SETOR}-{NAT} {SEQ}.{MES}.{AA}', digitos: 3, reinicio: 'MENSAL', proximo: 57 });
  assert.equal(await cod(), 'PIL-SAU-ENG-INT 057.12.26');
  assert.equal(db.demandas[0].codigo, 'DEM-0001/2026');
  await muda({}); // volta ao padrão antigo a partir do 1: pula o código já usado
  assert.equal(await cod(), 'DEM-0002/2026');
  await rec(muda({ modelo: 'DEM/{ANO}' }), /\{SEQ\}/); await rec(muda({ modelo: '{SEQ}{SEQ}/{ANO}' }), /única vez/);
  await rec(muda({ modelo: 'DEM-{SEQ}' }), /anual/); await rec(muda({ modelo: '{SEQ}/{ANO}', reinicio: 'MENSAL' }), /mensal/);
  await rec(muda({ modelo: '{SEQ}/{ANO}{XYZ}' }), /XYZ/); await rec(muda({ modelo: '<b>{SEQ}/{ANO}' }), /só letras/);
  await muda({ modelo: 'D{SEQ}', reinicio: 'CONTINUA', digitos: 1 }); assert.equal(await cod(), 'D1');
  await rec(como(eng, 'salvarNomenclatura', {}), /PERMISSAO/);
});
test('numeração anual reinicia na virada do ano', async () => {
  const { como, adm, dem, pega, amb } = await cena();
  await como(adm, 'criarDemanda', dem()); amb.t = Date.parse('2027-01-04T15:00:00Z');
  assert.equal(pega((await como(adm, 'criarDemanda', dem())).id).codigo, 'DEM-0001/2027');
});
test('município e pasta: obrigatórios, editáveis, sigla única e exclusão protegida', async () => {
  const { db, como, adm, eng, dem, pega } = await cena();
  assert.equal(new Set(db.municipios.map(m => m.sigla)).size, db.municipios.length);
  await rec(como(adm, 'criarDemanda', dem({ municipioId: '' })), /Município/); await rec(como(adm, 'criarDemanda', dem({ pastaId: '' })), /Pasta/);
  await rec(como(adm, 'salvarPasta', { nome: 'Saude', sigla: 'SDE', ativo: true }), /nome/); await rec(como(adm, 'salvarPasta', { nome: 'Cultura', sigla: 'SAU', ativo: true }), /já é usada/);
  await rec(como(eng, 'salvarPasta', { nome: 'Cultura', sigla: 'CUL', ativo: true }), /PERMISSAO/);
  await como(adm, 'salvarPasta', { nome: 'Cultura', sigla: 'cul', ativo: true });
  const cul = db.pastas.at(-1), { id } = await como(adm, 'criarDemanda', dem({ pastaId: cul.id }));
  await rec(como(adm, 'excluirCadastro', { lista: 'pastas', id: cul.id }), /em uso/);
  await como(adm, 'salvarPasta', { id: cul.id, nome: 'Cultura', sigla: 'CUL', ativo: false });
  await rec(como(adm, 'criarDemanda', dem({ pastaId: cul.id })), /inativo/);
  await como(adm, 'editarDemanda', { ...dem({ pastaId: cul.id, descricao: 'N' }), id, versao: pega(id).versao });
});
test('municípios: colunas da planilha, sigla automática e importação tudo ou nada', async () => {
  const { db, como, adm, eng } = await cena();
  assert.equal(db.municipios.length, 102); const an = db.municipios.find(m => m.nome === 'ANADIA');
  await como(adm, 'salvarMunicipio', { id: an.id, parceiro: '9999001', nome: 'Anadia', ativo: 'true', regional: 'leste', sigla: '' });
  assert.deepEqual([an.parceiro, an.nome, an.regional, an.sigla], ['9999001', 'ANADIA', 'LESTE', 'ANA']);
  await rec(como(adm, 'salvarMunicipio', { parceiro: '9999001', nome: 'X' }), /já é usado por ANADIA/); await rec(como(adm, 'salvarMunicipio', { parceiro: 'a1', nome: 'X' }), /só números/); await rec(como(adm, 'salvarMunicipio', { nome: 'tanque darca' }), /já está/);
  const l = (parceiro, municipio, ativo, regional) => ({ parceiro, municipio, ativo, regional });
  await rec(como(eng, 'importarMunicipios', { linhas: [l('1', 'PILAR', 'SIM', 'LESTE')] }), /PERMISSAO/);
  await rec(como(adm, 'importarMunicipios', { linhas: [l('1', 'PILAR', 'SIM', 'LESTE'), l('2', 'PENEDO', 'TALVEZ', '')] }), /Linha 3.*SIM ou NÃO/);
  await rec(como(adm, 'importarMunicipios', { linhas: [l('9999001', 'PILAR', 'SIM', 'LESTE')] }), /repetido/); await rec(como(adm, 'importarMunicipios', { linhas: [l('1', 'PILAR', 'SIM', ''), l('2', 'Pilar', 'SIM', '')] }), /mais de uma vez/);
  assert.equal(db.municipios.find(m => m.nome === 'PILAR').parceiro, '');
  const r = await como(adm, 'importarMunicipios', { linhas: [l('5', 'MAJOR IZIDORO', 'NÃO', 'OESTE'), l('6', 'SAO BRAS', 'S', 'OESTE'), l('7', 'CIDADE NOVA', 'SIM', 'LESTE')] });
  assert.deepEqual(r, { novos: 1, atualizados: 2 }); const mi = db.municipios.find(m => m.nome === 'MAJOR ISIDORO'); assert.deepEqual([mi.ativo, mi.parceiro], [false, '5']);
  assert.equal(new Set(db.municipios.map(m => m.sigla)).size, 103);
});
test('regionais já cadastradas; a migração só preenche as vazias', async () => {
  const db = S.baseInicial(); assert.deepEqual(db.municipios.filter(m => !['LESTE', 'OESTE'].includes(m.regional)).map(m => m.nome), ['JACUÍPE']);
  const m = n => db.municipios.find(x => x.nome === n), certo = m('PILAR').regional;
  db.versaoBase = 6; m('PILAR').regional = ''; m('ANADIA').regional = 'AGRESTE';
  assert.equal(S.migrar(db), true); assert.deepEqual([m('PILAR').regional, m('ANADIA').regional], [certo, 'AGRESTE']);
});
test('módulo de internas: bloqueia novas e preserva as existentes', async () => {
  const { motivo, db, como, adm, eng, dem, tipo, pega } = await cena();
  const { id } = await como(adm, 'criarDemanda', dem());
  await rec(como(eng, 'salvarModulos', { demandasInternas: false }), /PERMISSAO/);
  await como(adm, 'salvarModulos', { demandasInternas: false });
  await rec(como(adm, 'criarDemanda', dem()), /desativado/);
  const ext = (await como(adm, 'criarDemanda', dem({ natureza: 'EXTERNA', tipoId: tipo('Ligação nova').id }))).id;
  await rec(como(adm, 'editarDemanda', { ...dem(), id: ext, versao: pega(ext).versao }), /desativado/);
  await como(adm, 'editarDemanda', { ...dem({ descricao: 'Outra' }), id, versao: pega(id).versao });
  await como(eng, 'confirmarRecebimento', { id }); await como(eng, 'encerrar', { id, atendida: 'SIM', realizadaEm: '2026-12-23', resultado: 'ok' });
  await como(adm, 'salvarConfig', { sistema: 'S', empresa: 'E', concessionaria: 'C', cor: '#1d4ed8', diasAviso: 5, prorrogarCorridos: false });
  assert.equal(db.config.modulos.demandasInternas, false); assert.ok(db.config.nomenclatura.modelo);
  await como(adm, 'salvarModulos', { demandasInternas: true }); await como(adm, 'criarDemanda', dem());
});
test('ambiente de teste: só quando liberado, usuários prontos e saída segura', async () => {
  const db = S.baseInicial(), freio = SEC.createLoginThrottle({ now: () => AGORA }), ex = (m, p, o) => S.exec(db, m, p, { freio, agora: AGORA, ...o }).then(r => r.resultado);
  await rec(ex('configurarTeste', {}), /não está disponível/); assert.equal(db.usuarios.length, 0);
  const { userId } = await ex('configurarTeste', {}, { teste: true });
  const adm = db.setores.find(s => s.nome === 'Administrativo').id;
  for (const login of ['admin', 'leandro', 'anthony', 'bruno']) { const u = db.usuarios.find(x => x.id === undefined || x.login === login); assert.equal((await ex('login', { login, senha: '123456' })).userId, u.id); assert.equal(u.trocarSenha, false); if (login !== 'admin') assert.equal(u.setorId, adm); }
  // Os operadores do Administrativo têm o que ver, e nada é interno
  const doAdm = S.retrato(db, db.usuarios.find(u => u.login === 'bruno'), '2026-12-23').demandas; assert.equal(doAdm.length, 2);
  assert.ok(db.demandas.every(d => d.natureza === 'EXTERNA' && d.demo)); assert.equal(db.config.modulos.demandasInternas, false);
  await rec(ex('configurarTeste', {}, { teste: true }), /já foi configurado/); S.validarBase(db);
  await ex('removerDemonstracao', {}, { userId });
  assert.deepEqual([db.usuarios.map(u => [u.login, u.trocarSenha]), db.demandas.length, db.config.teste], [[['admin', true]], 0, undefined]);
});
test('demonstração carrega coerente e sai por inteiro', async () => {
  const db = S.baseInicial(), freio = SEC.createLoginThrottle();
  const { resultado } = await S.exec(db, 'configurar', { nome: 'A', login: 'admin', senha: SENHA, empresa: 'E', demonstracao: true }, { freio, agora: AGORA });
  assert.equal(db.usuarios.length, 4); assert.equal(new Set(db.usuarios.map(u => u.senhaHash)).size, 4);
  S.validarBase(db);
  const cal = P.calendario(db.feriados), at = db.demandas.filter(d => P.situacao(d, '2026-12-23', cal).cod === 'ATRASADA');
  assert.ok(at.length >= 3);
  assert.ok(db.demandas.every(d => d.natureza === 'EXTERNA' && (d.status === 'CONCLUIDA') === Boolean(d.motivoId) && db.municipios.find(m => m.id === d.municipioId).ativo)); assert.equal(db.vinculos.length, 0);
  await S.exec(db, 'removerDemonstracao', {}, { userId: resultado.userId, freio, agora: AGORA });
  assert.deepEqual([db.demandas.length, db.usuarios.length, db.vinculos.length, db.notificacoes.length], [0, 1, 0, 0]);
});
test('motivos de encerramento: iniciais, obrigatório ao encerrar, editáveis e protegidos', async () => {
  const { db, como, adm, eng, dem, tipo, pega } = await cena();
  assert.deepEqual(db.motivos.map(m => m.descricao), ['Atendido', 'Negado (Débito)', 'Deficiência Técnica']);
  const { id } = await como(adm, 'criarDemanda', dem({ natureza: 'EXTERNA', tipoId: tipo('Ligação nova').id })), fim = { id, atendida: 'NAO' };
  await rec(como(adm, 'encerrar', fim), /motivo do encerramento/); await rec(como(adm, 'encerrar', { ...fim, motivoId: 'zz' }), /não encontrado/);
  await rec(como(eng, 'salvarMotivo', { descricao: 'Desistência', ativo: true }), /PERMISSAO/); await rec(como(adm, 'salvarMotivo', { descricao: 'negado (debito)', ativo: true }), /Já existe/);
  await como(adm, 'salvarMotivo', { descricao: 'Desistência', ativo: true }); const m = db.motivos.at(-1);
  await como(adm, 'encerrar', { ...fim, motivoId: m.id });
  assert.equal(pega(id).motivoId, m.id); assert.match(pega(id).historico.at(-1).texto, /Motivo: Desistência\./);
  await rec(como(adm, 'excluirCadastro', { lista: 'motivos', id: m.id }), /em uso/);
  await como(adm, 'salvarMotivo', { id: m.id, descricao: 'Desistência do cliente', ativo: false });
  await como(adm, 'reabrir', { id, motivo: 'x', senha: SENHA }); assert.equal(pega(id).motivoId, '');
  await rec(como(adm, 'encerrar', { ...fim, motivoId: m.id }), /inativo/);
  await como(adm, 'excluirCadastro', { lista: 'motivos', id: db.motivos[1].id });
  const ult = db.motivos[1]; assert.equal(ult.descricao, 'Deficiência Técnica');
  await rec(como(adm, 'excluirCadastro', { lista: 'motivos', id: ult.id }), /ao menos um motivo/);
  await rec(como(adm, 'salvarMotivo', { id: ult.id, descricao: 'Deficiência Técnica', ativo: false }), /ao menos um motivo/);
  await rec(como(adm, 'excluirCadastro', { lista: 'motivos', id: db.motivos[0].id }), /não pode ser alterado/);
  await rec(como(adm, 'salvarMotivo', { id: db.motivos[0].id, descricao: 'Outro', ativo: true }), /não pode ser alterado/);
});
test('encerrar: "Demanda atendida?" define os dados pedidos', async () => {
  const { db, como, adm, dem, tipo, pega } = await cena(), nova = async () => (await como(adm, 'criarDemanda', dem({ natureza: 'EXTERNA', tipoId: tipo('Ligação nova').id, pedidoEm: '2026-12-01', vencimento: '2026-12-10' }))).id;
  const a = await nova(), b = await nova(), [sim, negado] = db.motivos, hoje = P.hojeISO(AGORA);
  await rec(como(adm, 'encerrar', { id: a, realizadaEm: '2026-12-12' }), /foi atendida/);
  await rec(como(adm, 'encerrar', { id: a, atendida: 'SIM' }), /realização/);
  await como(adm, 'encerrar', { id: a, atendida: 'SIM', realizadaEm: '2026-12-12', motivoId: negado.id }); // o motivo enviado é ignorado
  assert.deepEqual([pega(a).motivoId, pega(a).realizadaEm], [sim.id, '2026-12-12']); assert.match(pega(a).historico.at(-1).texto, /como atendida\. Data da realização: 12\/12\/2026, com 2 dia/);
  await rec(como(adm, 'encerrar', { id: b, atendida: 'NAO', motivoId: sim.id }), /só para demanda atendida/);
  await como(adm, 'encerrar', { id: b, atendida: 'NAO', motivoId: negado.id, realizadaEm: '2026-12-02', resultado: 'Débito' }); // a data enviada é ignorada
  assert.deepEqual([pega(b).motivoId, pega(b).realizadaEm, pega(b).resultado], [negado.id, hoje, 'Débito']); assert.match(pega(b).historico.at(-1).texto, /não atendida\. Motivo: Negado/);
  await como(adm, 'reabrir', { id: b, motivo: 'x', senha: SENHA }); assert.equal(pega(b).realizadaEm, ''); assert.doesNotMatch(pega(b).historico.at(-1).texto, /realização/);
});
test('base da 2.3: "Atendido" vira o motivo fixo, ou é criado se tiver sido excluído', async () => {
  const { db } = await cena(), v10 = f => { const b = JSON.parse(JSON.stringify(db)); b.versaoBase = 10; b.motivos.forEach(m => delete m.atendida); f(b); return b; };
  const x = v10(b => { b.motivos[0].ativo = false; }); assert.equal(S.migrar(x), true);
  assert.deepEqual(x.motivos.map(m => [m.descricao, m.ativo, m.atendida]), [['Atendido', true, true], ['Negado (Débito)', true, false], ['Deficiência Técnica', true, false]]);
  const y = S.validarBase(v10(b => { b.motivos.shift(); })); assert.deepEqual(y.motivos.map(m => m.atendida), [true, false, false]);
});
test('anexos: tamanho e tipos definidos em Configurações', async () => {
  const { db, como, adm, eng } = await cena(), em = new Date(AGORA).toISOString(), envia = (n, b) => S.registrarArquivo(db, adm, n, b, em);
  const jpg = Buffer.from([0xff, 0xd8, 0xff]), pdf = n => Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(n)]);
  assert.equal(db.config.anexos.maxMb, 20); assert.throws(() => envia('a.dwg', Buffer.from('AC1032')), /não aceito/);
  await rec(como(eng, 'salvarAnexosConfig', { maxMb: 5, tipos: ['pdf'] }), /PERMISSAO/);
  for (const maxMb of [0, 101, 'x']) await rec(como(adm, 'salvarAnexosConfig', { maxMb, tipos: ['pdf'] }), /entre 1 e 100/);
  await rec(como(adm, 'salvarAnexosConfig', { maxMb: 1, tipos: ['exe'] }), /ao menos um tipo/);
  await como(adm, 'salvarAnexosConfig', { maxMb: '1', tipos: ['pdf', 'jpg', 'dwg', 'exe'] });
  assert.deepEqual(db.config.anexos, { maxMb: 1, tipos: ['pdf', 'jpg', 'jpeg', 'dwg'] });
  envia('a.pdf', pdf(10)); envia('a.jpeg', jpg); envia('a.dwg', Buffer.from('AC1032'));
  assert.throws(() => envia('a.pdf', pdf(1048576)), /limite de 1 MB/); assert.throws(() => envia('a.png', Buffer.from([0x89, 0x50, 0x4e, 0x47])), /não aceito/);
  assert.deepEqual(S.validarBase(db).config.anexos, db.config.anexos);
  assert.equal(S.validarBase({ ...db, config: { ...db.config, anexos: { maxMb: 9999, tipos: ['pdf'] } } }).config.anexos.maxMb, 20);
});
test('municípios: ativos conforme a planilha', () => {
  const fora = S.baseInicial().municipios.filter(m => !m.ativo).map(m => m.nome);
  assert.equal(fora.length, 19); for (const n of ['MACEIÓ', 'ARAPIRACA', 'MAJOR ISIDORO', 'SÃO BRÁS']) assert.ok(fora.includes(n), n);
});
test('migração da 1.9: tira internas de exemplo, aplica ativos e preserva o que é real', async () => {
  const { db, como, adm, dem, tipo } = await cena(), antiga = x => { const b = JSON.parse(JSON.stringify(x)); b.versaoBase = 7; delete b.motivos; delete b.config.anexos; b.demandas.forEach(d => delete d.motivoId); b.municipios.forEach(m => { m.ativo = true; }); return b; };
  const int = (await como(adm, 'criarDemanda', dem())).id, ext = (await como(adm, 'criarDemanda', dem({ natureza: 'EXTERNA', tipoId: tipo('Ligação nova').id }))).id;
  const a = antiga(db); a.demandas.find(d => d.id === int).demo = true; a.vinculos.push({ id: 'a'.repeat(24), tipo: 'DEPENDE', de: ext, para: int });
  const mac = a.municipios.find(m => m.nome === 'MACEIÓ'); mac.parceiro = '9';
  assert.equal(S.migrar(a), true);
  assert.deepEqual([a.demandas.map(d => d.id), a.vinculos.length, a.notificacoes.filter(n => n.demandaId === int).length, a.config.modulos.demandasInternas], [[ext], 0, 0, false]);
  assert.deepEqual([mac.ativo, a.municipios.filter(m => !m.ativo).length, a.motivos.length, a.demandas[0].motivoId], [true, 18, 3, '']); S.validarBase(a);
  const b = antiga(db); S.migrar(b); assert.equal(b.demandas.length, 2); assert.equal(b.config.modulos.demandasInternas, true); // interna real: módulo não muda
  assert.equal(S.validarBase(antiga(db)).versaoBase, 11);
});
test('desempenho por usuário: dono da demanda, período, pontualidade e pendentes de hoje', async () => {
  const { motivo, db, como, adm, eng, tis, dem, tipo } = await cena(), cal = P.calendario(db.feriados);
  const ext = async (u, o, fim) => { const { id } = await como(u, 'criarDemanda', dem({ natureza: 'EXTERNA', tipoId: tipo('Ligação nova').id, pedidoEm: '2026-11-01', vencimento: '2026-11-20', ...o })); if (fim) await como(u, 'encerrar', { id, atendida: 'SIM', realizadaEm: fim }); return id; };
  await ext(eng, {}, '2026-11-15'); await ext(eng, {}, '2026-11-30'); await ext(eng, { vencimento: '' }, '2026-12-05'); // no prazo, com atraso, sem prazo em outro mês
  await ext(eng, {}); await ext(eng, { vencimento: '2026-12-30' }); const canc = await ext(tis, {}); await como(adm, 'cancelar', { id: canc, motivo: 'x' });
  await como(adm, 'criarDemanda', dem()); // interna sem responsável não conta para quem enviou
  const m = S.desempenho(db.demandas, '2026-12-23', cal, '2026-11-01', '2026-11-30'), e = m.get(eng.id);
  assert.deepEqual([e.feitas.length, e.noPrazo, e.comAtraso, e.comPrazo, e.dias, e.pendentes.length, e.atrasadas], [2, 1, 1, 2, 43, 2, 1]);
  assert.equal(m.has(tis.id), false); assert.equal(m.has(adm.id), false); assert.equal(m.get('').pendentes.length, 1);
  assert.equal(S.desempenho(db.demandas, '2026-12-23', cal, '', '').get(eng.id).feitas.length, 3);
});
test('permissão de desempenho: administradores e gestores, inclusive em bases da 2.0', async () => {
  const { db } = await cena(), quem = b => Object.keys(b.permissoes).filter(k => b.permissoes[k].desempenho);
  assert.deepEqual(quem(db), ['administrador', 'gestor']);
  const a = JSON.parse(JSON.stringify(db)); a.versaoBase = 8; Object.values(a.permissoes).forEach(p => delete p.desempenho);
  assert.deepEqual(quem(S.validarBase(a)), ['administrador', 'gestor']); assert.equal(S.migrar(a), true); assert.equal(a.versaoBase, 11);
});
test('município e pasta não mudam depois de criada; demanda antiga vazia pode ser completada', async () => {
  const { db, como, adm, dem, pega } = await cena(), { id } = await como(adm, 'criarDemanda', dem()), d = pega(id);
  const muda = o => como(adm, 'editarDemanda', { ...dem(o), id, versao: d.versao }), outro = db.municipios.find(m => m.nome === 'PENEDO').id;
  await rec(muda({ municipioId: outro }), /município não pode mudar/); await rec(muda({ pastaId: db.pastas[1].id }), /pasta não pode mudar/);
  await muda({ descricao: 'Outra' }); assert.equal(d.descricao, 'Outra');
  d.municipioId = ''; await muda({ municipioId: outro }); assert.equal(d.municipioId, outro); await rec(muda({}), /município não pode mudar/);
});
test('CNPJ do município: em branco no início, validado, único e preservado na importação', async () => {
  const { db, como, adm } = await cena(), m = n => db.municipios.find(x => x.nome === n), salva = (n, cnpj) => como(adm, 'salvarMunicipio', { ...m(n), cnpj });
  assert.ok(db.municipios.every(x => x.cnpj === ''));
  await rec(salva('PILAR', '11.222.333/0001-80'), /inválido/); await rec(salva('PILAR', '00000000000000'), /inválido/);
  await salva('PILAR', '11.222.333/0001-81'); assert.equal(m('PILAR').cnpj, '11222333000181'); assert.equal(S.formatarCnpj(m('PILAR').cnpj), '11.222.333/0001-81');
  await rec(salva('PENEDO', '11222333000181'), /já é usado por PILAR/);
  await salva('PENEDO', '12.abc.345/01de-35'); assert.equal(m('PENEDO').cnpj, '12ABC34501DE35'); // exemplo alfanumérico da Receita
  await como(adm, 'importarMunicipios', { linhas: [{ parceiro: '1', municipio: 'PILAR', ativo: 'SIM', regional: 'LESTE' }] }); assert.equal(m('PILAR').cnpj, '11222333000181');
  await salva('PILAR', ''); assert.equal(m('PILAR').cnpj, '');
});
test('migração da 2.2: exemplos saem de municípios inativos; demandas reais não mudam', async () => {
  const { db, como, adm, dem } = await cena(), n = id => db.municipios.find(m => m.id === id).nome, id = x => db.municipios.find(m => m.nome === x).id;
  for (let i = 0; i < 4; i++) await como(adm, 'criarDemanda', dem());
  ['MACEIÓ', 'ARAPIRACA', 'CORURIPE', 'MACEIÓ'].forEach((x, i) => { db.demandas[i].municipioId = id(x); db.demandas[i].demo = i < 3; });
  db.municipios.forEach(m => delete m.cnpj); db.versaoBase = 9; assert.equal(S.migrar(db), true);
  const r = db.demandas.map(d => n(d.municipioId)); assert.deepEqual([r[0], r[1], r[3]], ['PALMEIRA DOS ÍNDIOS', 'DELMIRO GOUVEIA', 'MACEIÓ']);
  assert.ok(db.municipios.find(m => m.nome === r[2]).ativo); assert.ok(db.municipios.every(m => m.cnpj === '')); S.validarBase(db);
});
