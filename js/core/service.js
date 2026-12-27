/* SisDemandas — regras de negócio e autorização (sem DOM).
 * O mesmo arquivo roda no servidor (Node) e no navegador (modo local).
 * Toda ação passa por exec(): quem não tem permissão é barrado aqui, não na tela. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./security.js') : root.SisSecurity, node ? require('./prazos.js') : root.SisPrazos, node ? require('./municipios.js') : root.SisMunicipios);
  if (node) module.exports = api; else root.SisService = api;
})(typeof self !== 'undefined' ? self : this, function (SEC, PRZ, MUNICIPIOS) {
  'use strict';

  const VERSAO_BASE = 11;
  const PERFIS = { administrador: 'Administrador', gestor: 'Gestor', operador: 'Operador', consulta: 'Consulta' };
  const PERMISSOES = {
    ver_todas: 'Ver demandas de todos os setores',
    demanda_criar: 'Cadastrar demandas',
    demanda_editar: 'Editar demandas e associações',
    demanda_receber: 'Confirmar recebimento no setor',
    demanda_acompanhar: 'Registrar observações e cobranças',
    demanda_encaminhar: 'Encaminhar a outro setor',
    demanda_prazo: 'Mudar um prazo já informado (com justificativa)',
    demanda_concluir: 'Encerrar e reabrir demandas',
    demanda_cancelar: 'Cancelar demandas',
    relatorios: 'Relatórios de atrasos e de serviços realizados',
    desempenho: 'Relatório de desempenho por usuário',
    cadastros: 'Cadastros base (usuários, setores, municípios, tipos, motivos, referências, feriados)',
    config: 'Configurações, auditoria e backup'
  };
  const todas = v => Object.fromEntries(Object.keys(PERMISSOES).map(k => [k, v]));
  const PERM_PADRAO = {
    administrador: todas(true),
    gestor: { ...todas(true), cadastros: false, config: false },
    operador: { ...todas(false), demanda_criar: true, demanda_editar: true, demanda_receber: true, demanda_acompanhar: true, demanda_encaminhar: true, demanda_concluir: true, relatorios: true },
    consulta: { ...todas(false), relatorios: true }
  };
  const STATUS = { ABERTA: 'Aguardando recebimento', ANDAMENTO: 'Em andamento', AGUARDANDO: 'Aguardando concessionária', CONCLUIDA: 'Encerrada', CANCELADA: 'Cancelada' };
  const CANAIS = { EMAIL: 'E-mail', TELEFONE: 'Telefone', OFICIO: 'Ofício', PORTAL: 'Portal / agência virtual', PRESENCIAL: 'Presencial', MENSAGEM: 'Aplicativo de mensagem', OUTRO: 'Outro' };
  const VINCULOS = {
    RELACIONADA: ['Relacionada a', 'Relacionada a'],
    DEPENDE: ['Depende de', 'É pré-requisito de'],
    ORIGEM: ['Originou', 'Originada de'],
    DUPLICADA: ['Duplicada de', 'Tem como duplicada']
  };
  const ENCERRADA = ['CONCLUIDA', 'CANCELADA'];

  class Erro extends Error {
    constructor(msg, codigo, http) { super(msg); this.codigo = codigo || 'VALIDACAO'; this.http = http || 400; }
  }
  const falha = (m, c, h) => { throw new Erro(m, c, h); };
  const uid = () => SEC.toHex(SEC.randomBytes(12));

  // ---------------------------------------------------------------- validação
  function texto(v, nome, max, obrig) {
    const s = String(v === null || v === undefined ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    if (obrig && !s) falha(`Preencha o campo "${nome}".`);
    if (s.length > max) falha(`"${nome}" aceita no máximo ${max} caracteres.`);
    return s;
  }
  function opcao(v, mapa, nome) {
    if (!Object.prototype.hasOwnProperty.call(mapa, v)) falha(`Escolha uma opção válida em "${nome}".`);
    return v;
  }
  function inteiro(v, nome, min, max) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) falha(`"${nome}" deve ser um número inteiro entre ${min} e ${max}.`);
    return n;
  }
  function data(v, nome, obrig) {
    if (!v && !obrig) return '';
    if (!PRZ.dataValida(v)) falha(`Informe uma data válida em "${nome}".`);
    return v;
  }
  const semAcento = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  // ---------------------------------------------------------------- nomenclatura das demandas
  const REINICIOS = { ANUAL: 'A cada ano', MENSAL: 'A cada mês', CONTINUA: 'Nunca (contínua)' };
  const MARCADORES = {
    SEQ: 'Número sequencial (obrigatório)', ANO: 'Ano com 4 dígitos', AA: 'Ano com 2 dígitos', MES: 'Mês com 2 dígitos',
    MUN: 'Sigla do município', PASTA: 'Sigla da pasta', SETOR: 'Sigla do setor de destino', NAT: 'EXT ou INT, conforme a natureza'
  };
  const NOMENCLATURA_PADRAO = { modelo: 'DEM-{SEQ}/{ANO}', digitos: 4, reinicio: 'ANUAL' };
  /** Devolve a mensagem de erro do modelo, ou '' se ele for válido. */
  function validarModelo(modelo, reinicio) {
    const usados = [...modelo.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]);
    const estranho = usados.find(t => !Object.prototype.hasOwnProperty.call(MARCADORES, t));
    if (estranho !== undefined) return `O marcador {${estranho}} não existe.`;
    if (!/^[A-Za-zÀ-ÿ0-9 ._\/-]*$/.test(modelo.replace(/\{[A-Z]+\}/g, ''))) return 'Fora dos marcadores, use só letras, números, espaço, ponto, hífen, barra e sublinhado.';
    if (usados.filter(t => t === 'SEQ').length !== 1) return 'O padrão precisa ter o marcador {SEQ} uma única vez.';
    const ano = usados.includes('ANO') || usados.includes('AA');
    if (reinicio === 'ANUAL' && !ano) return 'Com reinício anual, inclua {ANO} ou {AA} para o código não se repetir.';
    if (reinicio === 'MENSAL' && !(ano && usados.includes('MES'))) return 'Com reinício mensal, inclua {MES} e {ANO} ou {AA} para o código não se repetir.';
    return '';
  }
  const chaveSeq = (reinicio, hoje) => (reinicio === 'ANUAL' ? hoje.slice(0, 4) : reinicio === 'MENSAL' ? hoje.slice(0, 7) : 'geral');
  const proximoSeq = (db, reinicio, hoje) => (db.sequencias[chaveSeq(reinicio, hoje)] || 0) + 1;
  /** x: { seq, hoje, municipio, pasta, setor, natureza } com os registros dos cadastros. */
  function montarCodigo(n, x) {
    const sig = r => (r ? r.sigla || semAcento(r.nome).replace(/[^a-z0-9]/g, '').slice(0, 3).toUpperCase() : 'XXX');
    const v = { SEQ: String(x.seq).padStart(n.digitos, '0'), ANO: x.hoje.slice(0, 4), AA: x.hoje.slice(2, 4), MES: x.hoje.slice(5, 7), MUN: sig(x.municipio), PASTA: sig(x.pasta), SETOR: sig(x.setor), NAT: x.natureza === 'INTERNA' ? 'INT' : 'EXT' };
    return n.modelo.replace(/\{([A-Z]+)\}/g, (t, k) => v[k]);
  }
  function novoCodigo(db, campos, setorId, hoje) {
    const n = db.config.nomenclatura, k = chaveSeq(n.reinicio, hoje), acha = (l, id) => db[l].find(r => r.id === id);
    const x = { hoje, municipio: acha('municipios', campos.municipioId), pasta: acha('pastas', campos.pastaId), setor: acha('setores', setorId), natureza: campos.natureza };
    let codigo;
    do { // pula números cujo código já exista, por exemplo depois de trocar o padrão
      db.sequencias[k] = (db.sequencias[k] || 0) + 1;
      codigo = montarCodigo(n, { ...x, seq: db.sequencias[k] });
    } while (db.demandas.some(d => d.codigo === codigo));
    return codigo;
  }

  // ---------------------------------------------------------------- base inicial e migração
  // Ids fixos: a migração dá o mesmo resultado em qualquer aba ou computador
  const idFixo = (grupo, i) => grupo + i.toString(16).padStart(20, '0');
  // Compara nomes sem acento, espaço nem apóstrofo; aceita as duas grafias de Major Isidoro
  const chaveMunicipio = n => { const k = semAcento(n).replace(/[^a-z0-9]/g, ''); return k === 'majorizidoro' ? 'majorisidoro' : k; };
  /** Sigla de 3 letras que ainda não esteja em uso; preferida, se livre. */
  function siglaLivre(lista, nome, preferida) {
    const usada = s => lista.some(m => m.sigla === s);
    if (preferida && !usada(preferida)) return preferida;
    const p = semAcento(nome).toUpperCase().replace(/[^A-Z ]/g, '').split(/\s+/).filter(w => w && !['DE', 'DO', 'DA', 'DOS', 'DAS'].includes(w)), j = p.join('') || 'MUN', cs = [];
    if (p.length > 2) cs.push(p[0][0] + p[1][0] + p[2][0]);
    if (p.length > 1) cs.push(p[0].slice(0, 2) + p[1][0], p[0][0] + p[1].slice(0, 2));
    cs.push(j.slice(0, 3));
    for (let a = 1; a < j.length; a++) for (let b = a + 1; b < j.length; b++) cs.push(j[0] + j[a] + j[b]);
    for (let n = 1; n < 1000; n++) cs.push(j[0] + n);
    return cs.find(s => s.length >= 2 && !usada(s));
  }
  const municipiosIniciais = () => MUNICIPIOS.map(([nome, sigla, regional, ativo], i) => ({ id: idFixo('aa01', i), parceiro: '', cnpj: '', nome, sigla, ativo: ativo === 1, regional }));
  const pastasIniciais = () => [['Saúde', 'SAU'], ['Educação', 'EDU'], ['Administração', 'ADM'], ['Assistência Social', 'ASS'], ['Infraestrutura', 'INF']].map(([nome, sigla], i) => ({ id: idFixo('bb01', i), nome, sigla, ativo: true }));

  // Catálogo do que pode ser informado em cada demanda; o valor é digitado na própria demanda
  const referenciasIniciais = () => [['cc01', 0, 'Unidade consumidora'], ['cc02', 0, 'Demanda contratada (kW)'], ['cc02', 1, 'Demanda solicitada (kW)'], ['cc01', 1, 'Processo administrativo'], ['cc01', 2, 'Ofício'], ['cc01', 3, 'Contrato']].map(([g, i, descricao]) => ({ id: idFixo(g, i), descricao, ativo: true }));
  const motivosIniciais = () => ['Atendido', 'Negado (Débito)', 'Deficiência Técnica'].map((descricao, i) => ({ id: idFixo('dd01', i), descricao, ativo: true, atendida: i === 0 }));
  /** Deixa um único motivo fixo para a resposta "Sim" de "Demanda atendida?"; os demais são as opções do "Não". */
  function fixarAtendido(db) {
    let fixo = db.motivos.find(m => m.atendida === true) || db.motivos.find(m => semAcento(m.descricao) === 'atendido') || db.motivos.find(m => semAcento(m.descricao).startsWith('atendid'));
    if (!fixo) { fixo = { id: uid(), descricao: 'Atendido' }; db.motivos.unshift(fixo); }
    db.motivos.forEach(m => { m.atendida = m === fixo; });
    fixo.ativo = true;
  }
  // Limite e formatos iniciais dos anexos; mudam em Configurações → Anexos
  const TETO_ANEXO_MB = 100;
  const anexosPadrao = () => ({ maxMb: 20, tipos: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'docx', 'xlsx', 'odt', 'ods', 'kmz', 'zip', 'doc', 'xls', 'msg', 'eml', 'txt', 'csv'] });
  const limiteAnexo = config => config.anexos.maxMb * 1024 * 1024;
  // Só para converter bases antigas
  const tiposReferenciaIniciais = () => [['Unidade consumidora', 'UC', true], ['Processo administrativo', 'PROC', false], ['Ofício', 'OFIC', false], ['Contrato', 'CONTR', false]].map(([nome, sigla, energia], i) => ({ id: idFixo('cc01', i), nome, sigla, energia, ativo: true }));

  /** Atualiza uma base antiga no lugar. Devolve true se mudou algo. */
  function migrar(db) {
    if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10].includes(db.versaoBase)) return false;
    if (db.versaoBase === 1) migrarV1(db);
    if (db.versaoBase === 2) migrarV2(db);
    if (db.versaoBase === 3) migrarV3(db);
    if (db.versaoBase === 4) migrarV4(db);
    if (db.versaoBase === 5) migrarV5(db);
    if (db.versaoBase === 6) migrarV6(db);
    if (db.versaoBase === 7) migrarV7(db);
    if (db.versaoBase === 8) migrarV8(db);
    if (db.versaoBase === 9) migrarV9(db);
    migrarV10(db);
    db.rev++;
    return true;
  }
  // 2.3 → 2.4: encerrar pergunta se a demanda foi atendida
  function migrarV10(db) {
    fixarAtendido(db);
    db.versaoBase = 11;
  }
  // 2.2 → 2.3: município ganha CNPJ; demandas de exemplo em município inativo passam para um ativo
  function migrarV9(db) {
    db.municipios.forEach(m => { m.cnpj = m.cnpj || ''; });
    const troca = { MACEIO: 'PALMEIRA DOS ÍNDIOS', ARAPIRACA: 'DELMIRO GOUVEIA' }, ativos = db.municipios.filter(m => m.ativo);
    db.demandas.filter(d => d.demo).forEach(d => {
      const m = db.municipios.find(x => x.id === d.municipioId);
      if (!m || m.ativo || !ativos.length) return;
      const alvo = troca[semAcento(m.nome).toUpperCase()];
      d.municipioId = (ativos.find(x => x.nome === alvo) || ativos[0]).id;
    });
    db.versaoBase = 10;
  }
  // 2.0 → 2.1: relatório de desempenho, liberado para administradores e gestores
  function migrarV8(db) {
    Object.keys(PERFIS).forEach(k => { if (db.permissoes[k]) db.permissoes[k].desempenho = PERM_PADRAO[k].desempenho; });
    db.versaoBase = 9;
  }
  // 1.9 → 2.0: internas desabilitadas por padrão e fora dos exemplos; ativos da planilha; anexos configuráveis; motivos de encerramento
  function migrarV7(db) {
    const internas = new Set(db.demandas.filter(d => d.demo && d.natureza === 'INTERNA').map(d => d.id));
    db.demandas = db.demandas.filter(d => !internas.has(d.id));
    db.vinculos = db.vinculos.filter(v => !internas.has(v.de) && !internas.has(v.para));
    db.notificacoes = db.notificacoes.filter(n => !internas.has(n.demandaId));
    // Quem já usa internas de verdade continua com o módulo como estava
    if (!db.demandas.some(d => d.natureza === 'INTERNA')) db.config.modulos = { demandasInternas: false };
    // Com parceiro preenchido, o município já veio da planilha ou foi editado: a situação dele não muda
    const inativos = new Set(municipiosIniciais().filter(m => !m.ativo).map(m => chaveMunicipio(m.nome)));
    db.municipios.filter(m => !m.parceiro && inativos.has(chaveMunicipio(m.nome))).forEach(m => { m.ativo = false; });
    db.config.anexos = anexosPadrao();
    db.motivos = motivosIniciais();
    db.demandas.forEach(d => { d.motivoId = ''; });
    db.versaoBase = 8;
  }
  // 1.8 → 1.9: preenche a regional dos municípios que ainda não a têm; as já informadas não mudam
  function migrarV6(db) {
    const iniciais = municipiosIniciais();
    db.municipios.filter(m => !m.regional).forEach(m => { m.regional = (iniciais.find(x => chaveMunicipio(x.nome) === chaveMunicipio(m.nome)) || {}).regional || ''; });
    db.versaoBase = 7;
  }
  // 1.6 → 1.7: município ganha parceiro e regional; a lista inicial passa a ter os 102 municípios
  function migrarV5(db) {
    db.municipios.forEach(m => {
      if (m.nome === 'MATARACA / MATRIZ DE CAMARAGIBE') m.nome = 'MATRIZ DE CAMARAGIBE'; // erro da lista inicial
      m.parceiro = m.parceiro || ''; m.regional = m.regional || '';
    });
    municipiosIniciais().forEach((m, i) => {
      if (db.municipios.some(x => chaveMunicipio(x.nome) === chaveMunicipio(m.nome))) return;
      db.municipios.push({ ...m, id: idFixo('aa02', i), sigla: siglaLivre(db.municipios, m.nome, m.sigla) });
    });
    db.versaoBase = 6;
  }
  // 1.3 → 1.4: a referência vira só descrição e ativo; número e demais dados viram valores na demanda
  function migrarV4(db) {
    const [contratada, solicitada] = [1, 2].map(i => referenciasIniciais()[i]);
    db.referencias = db.tiposReferencia.map(t => ({ id: t.id, descricao: t.nome, ativo: t.ativo }));
    [contratada, solicitada].forEach(r => { if (!db.referencias.some(x => semAcento(x.descricao) === semAcento(r.descricao))) db.referencias.push(r); });
    const kw = n => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    db.demandas.forEach(d => {
      d.referencias = d.ucIds.map(id => db.ucs.find(u => u.id === id)).filter(Boolean).flatMap(u => [
        { refId: u.tipoRefId, valor: (u.nome ? `${u.numero} - ${u.nome}` : u.numero).slice(0, 200) },
        ...(typeof u.demandaContratada === 'number' ? [{ refId: contratada.id, valor: kw(u.demandaContratada) }] : []),
        ...(typeof u.demandaSolicitada === 'number' ? [{ refId: solicitada.id, valor: kw(u.demandaSolicitada) }] : [])
      ]);
      delete d.ucIds;
    });
    delete db.ucs; delete db.tiposReferencia;
    Object.values(db.permissoes).forEach(p => { delete p.ucs; });
    db.versaoBase = 5;
  }
  // 1.2 → 1.3: o cadastro de UCs (lista "ucs") passa a guardar qualquer referência, com tipo
  function migrarV3(db) {
    db.tiposReferencia = tiposReferenciaIniciais();
    db.ucs.forEach(u => { u.tipoRefId = db.tiposReferencia[0].id; });
    db.versaoBase = 4;
  }
  // 1.1 → 1.2: sai o assunto (vai para o início da descrição) e o prazo em dias vira datas
  function migrarV2(db) {
    db.demandas.forEach(d => {
      const t = String(d.titulo || '').trim();
      if (t && !semAcento(d.descricao).startsWith(semAcento(t))) d.descricao = `${t}\n\n${d.descricao || ''}`.trim();
      const fim = d.status === 'CONCLUIDA' && (d.historico || []).filter(h => h.tipo === 'SISTEMA' && /^Demanda concluída/.test(h.texto)).pop();
      d.pedidoEm = d.inicio;
      d.realizadaEm = d.concluidaEm || '';
      d.encerradaEm = d.status === 'CONCLUIDA' ? (fim ? fim.em : `${d.concluidaEm}T15:00:00.000Z`) : '';
      ['titulo', 'inicio', 'concluidaEm', 'prazoQtd', 'prazoUnidade'].forEach(k => delete d[k]);
    });
    db.versaoBase = 3;
  }
  // 1.0 → 1.1: município, pasta, nomenclatura e módulos
  function migrarV1(db) {
    db.municipios = municipiosIniciais();
    db.pastas = pastasIniciais();
    const achaMun = nome => db.municipios.find(m => semAcento(m.nome) === semAcento(nome));
    db.ucs.forEach(u => {
      let m = achaMun(u.municipio);
      if (!m) { m = { id: idFixo('aa01', db.municipios.length), nome: String(u.municipio).toUpperCase(), sigla: '', ativo: true }; db.municipios.push(m); }
      u.municipio = m.nome;
    });
    db.demandas.forEach(d => {
      delete d.prioridade;
      const uc = db.ucs.find(u => d.ucIds.includes(u.id));
      d.municipioId = uc ? achaMun(uc.municipio).id : '';
      d.pastaId = '';
    });
    db.config.nomenclatura = { ...NOMENCLATURA_PADRAO };
    db.config.modulos = { demandasInternas: true };
    db.versaoBase = 2;
  }
  function baseInicial() {
    const anual = (nome, dia, mes, esfera) => ({ id: uid(), nome, regra: 'ANUAL', dia, mes, esfera, ativo: true });
    const pasc = (nome, deslocamento, esfera, ativo) => ({ id: uid(), nome, regra: 'PASCOA', deslocamento, esfera, ativo });
    const tipo = (nome, natureza, prazoQtd, prazoUnidade) => ({ id: uid(), nome, natureza, prazoQtd, prazoUnidade, ativo: true });
    return {
      versaoBase: VERSAO_BASE, rev: 1, ultimaRotina: '', sequencias: {},
      config: {
        marca: { sistema: 'SisDemandas', empresa: 'Minha empresa', cnpj: '', endereco: '', contato: '', cor: '#1d4ed8', logo: '' },
        concessionaria: 'Equatorial Alagoas', prorrogarCorridos: false, diasAviso: 5,
        nomenclatura: { ...NOMENCLATURA_PADRAO }, modulos: { demandasInternas: false }, anexos: anexosPadrao()
      },
      permissoes: JSON.parse(JSON.stringify(PERM_PADRAO)),
      municipios: municipiosIniciais(), pastas: pastasIniciais(), referencias: referenciasIniciais(), motivos: motivosIniciais(),
      setores: [
        { id: uid(), sigla: 'DIP', nome: 'Iluminação Pública', ativo: true },
        { id: uid(), sigla: 'SUP', nome: 'Superintendência', ativo: true },
        { id: uid(), sigla: 'TIS', nome: 'TI & Sistemas', ativo: true },
        { id: uid(), sigla: 'ENG', nome: 'Engenharia e Obras', ativo: true }
      ],
      tipos: [
        tipo('Ligação nova', 'EXTERNA', 10, 'UTEIS'), tipo('Alteração de demanda contratada', 'EXTERNA', 30, 'CORRIDOS'),
        tipo('Aumento de carga', 'EXTERNA', 30, 'CORRIDOS'), tipo('Contestação de fatura', 'EXTERNA', 10, 'UTEIS'),
        tipo('Aferição ou troca de medidor', 'EXTERNA', 30, 'CORRIDOS'), tipo('Deslocamento de poste ou rede', 'EXTERNA', 60, 'CORRIDOS'),
        tipo('Desligamento de unidade', 'EXTERNA', 5, 'UTEIS'), tipo('Falta ou oscilação de energia', 'EXTERNA', 2, 'UTEIS'),
        tipo('Vistoria em campo', 'INTERNA', 5, 'UTEIS'), tipo('Parecer técnico', 'INTERNA', 10, 'UTEIS'),
        tipo('Levantamento de documentos', 'INTERNA', 5, 'UTEIS')
      ],
      feriados: [
        anual('Confraternização Universal', 1, 1, 'Nacional'), pasc('Sexta-feira Santa', -2, 'Nacional', true),
        anual('Tiradentes', 21, 4, 'Nacional'), anual('Dia do Trabalho', 1, 5, 'Nacional'),
        anual('São João', 24, 6, 'Estadual (AL)'), anual('São Pedro', 29, 6, 'Estadual (AL)'),
        anual('Independência do Brasil', 7, 9, 'Nacional'), anual('Emancipação Política de Alagoas', 16, 9, 'Estadual (AL)'),
        anual('Nossa Senhora Aparecida', 12, 10, 'Nacional'), anual('Finados', 2, 11, 'Nacional'),
        anual('Proclamação da República', 15, 11, 'Nacional'), anual('Consciência Negra', 20, 11, 'Nacional'),
        anual('Dia do Evangélico', 30, 11, 'Estadual (AL)'), anual('Natal', 25, 12, 'Nacional'),
        pasc('Carnaval (segunda-feira)', -48, 'Ponto facultativo', false), pasc('Carnaval (terça-feira)', -47, 'Ponto facultativo', false),
        pasc('Corpus Christi', 60, 'Ponto facultativo', false)
      ],
      usuarios: [], demandas: [], vinculos: [], notificacoes: [], anexosPendentes: [], auditoria: []
    };
  }

  // ---------------------------------------------------------------- consultas de autorização
  const pode = (db, u, k) => Boolean(u && u.ativo && db.permissoes[u.perfil] && db.permissoes[u.perfil][k]);
  function podeVer(db, u, d) {
    return pode(db, u, 'ver_todas') || d.criadorId === u.id || d.responsavelId === u.id || (d.setoresIds || []).includes(u.setorId);
  }
  // Atua na demanda quem está no setor atual, é responsável, ou enxerga todos os setores
  const podeAtuar = (db, u, d) => pode(db, u, 'ver_todas') || d.setorId === u.setorId || d.responsavelId === u.id;

  function adminsAtivos(db, trocas) {
    const usuarios = db.usuarios.map(u => (trocas && trocas.usuario && u.id === trocas.usuario.id ? { ...u, ...trocas.usuario } : u))
      .filter(u => !(trocas && trocas.removerId === u.id));
    const perms = (trocas && trocas.permissoes) || db.permissoes;
    return usuarios.filter(u => u.ativo && perms[u.perfil] && perms[u.perfil].config && perms[u.perfil].cadastros).length;
  }

  // ---------------------------------------------------------------- utilidades de gravação
  const achar = (lista, id, nome) => lista.find(x => x.id === id) || falha(`${nome} não encontrado(a). Atualize a tela.`, 'NAO_ENCONTRADO', 404);
  function auditar(c, acao, alvo, detalhe) {
    c.db.auditoria.push({ em: c.agora, userId: c.user ? c.user.id : null, quem: c.user ? c.user.nome : 'Sistema', acao, alvo: alvo || '', detalhe: detalhe || '' });
    if (c.db.auditoria.length > 5000) c.db.auditoria.splice(0, c.db.auditoria.length - 5000);
  }
  function historico(c, d, tipo, txt, extra) {
    const h = { id: uid(), tipo, texto: txt, em: c.agora, userId: c.user ? c.user.id : null, anexos: [], ...(extra || {}) };
    d.historico.push(h);
    d.versao++;
    return h;
  }
  function notificar(c, ids, tipo, d, txt) {
    const alvo = new Set(ids);
    if (c.user) alvo.delete(c.user.id);
    let n = 0;
    alvo.forEach(id => {
      const u = c.db.usuarios.find(x => x.id === id);
      if (!u || !u.ativo || !podeVer(c.db, u, d)) return;
      c.db.notificacoes.push({ id: uid(), userId: id, tipo, demandaId: d.id, texto: txt, em: c.agora, lidaEm: '' });
      n++;
    });
    return n;
  }
  const doSetor = (db, setorId) => db.usuarios.filter(u => u.ativo && u.setorId === setorId).map(u => u.id);
  // Sem assunto, a demanda é identificada por tipo e município
  const rotulo = (db, d) => [db.tipos.find(t => t.id === d.tipoId), db.municipios.find(m => m.id === d.municipioId)].filter(Boolean).map(x => x.nome).join(', ');
  const setorNome = (db, id) => (db.setores.find(s => s.id === id) || {}).nome || '-';

  function demandaVisivel(c, id) {
    const d = c.db.demandas.find(x => x.id === id);
    if (!d || !podeVer(c.db, c.user, d)) falha('Demanda não encontrada.', 'NAO_ENCONTRADO', 404);
    return d;
  }
  function exigir(c, k) { if (!pode(c.db, c.user, k)) falha('Seu perfil não permite esta ação.', 'PERMISSAO', 403); }
  function exigirAtuar(c, d, k) {
    exigir(c, k);
    if (!podeAtuar(c.db, c.user, d)) falha('Esta demanda está em outro setor.', 'PERMISSAO', 403);
  }
  const exigirAberta = d => { if (ENCERRADA.includes(d.status)) falha('Esta demanda já está encerrada. Reabra para alterar.'); };

  function tomarAnexos(c, ids) {
    const lista = Array.isArray(ids) ? ids : [];
    if (lista.length > 20) falha('Envie no máximo 20 anexos por vez.');
    const metas = lista.map(id => c.db.anexosPendentes.find(a => a.id === id && a.userId === c.user.id) || falha('Um dos anexos não foi encontrado. Envie o arquivo de novo.'));
    c.db.anexosPendentes = c.db.anexosPendentes.filter(a => !lista.includes(a.id));
    return metas.map(a => ({ id: a.id, nome: a.nome, tamanho: a.tamanho, tipo: a.tipo, userId: a.userId, em: a.em }));
  }

  // Campos comuns do cadastro e da edição
  function camposDemanda(c, p, atual) {
    const tipo = achar(c.db.tipos, p.tipoId, 'Tipo de demanda');
    if (!tipo.ativo && !(atual && atual.tipoId === tipo.id)) falha('Este tipo de demanda está inativo.');
    const natureza = opcao(p.natureza, { INTERNA: 1, EXTERNA: 1 }, 'Natureza');
    if (natureza === 'INTERNA' && !c.db.config.modulos.demandasInternas && !(atual && atual.natureza === 'INTERNA')) falha('O módulo de demandas internas está desativado.');
    if (tipo.natureza !== 'AMBAS' && tipo.natureza !== natureza) falha(`O tipo "${tipo.nome}" é exclusivo de demandas ${tipo.natureza === 'INTERNA' ? 'internas' : 'externas'}.`);
    const linhas = Array.isArray(p.referencias) ? p.referencias : [];
    if (linhas.length > 50) falha('Inclua no máximo 50 referências por demanda.');
    const referencias = [];
    linhas.forEach(x => {
      const valor = texto(x && x.valor, 'Valor da referência', 200);
      if (!x || !x.refId) falha(`Escolha a referência do valor "${valor}".`);
      const r = achar(c.db.referencias, x.refId, 'Referência');
      if (!valor) falha(`Preencha o valor de "${r.descricao}".`);
      if (!r.ativo && !(atual && atual.referencias.some(y => y.refId === r.id))) falha(`A referência "${r.descricao}" está inativa.`);
      if (!referencias.some(y => y.refId === r.id && y.valor === valor)) referencias.push({ refId: r.id, valor });
    });
    // Demandas da versão 1.0 podem estar sem município ou pasta; as novas não
    const cadastro = (lista, id, nome, campo) => {
      if (!id) { if (atual && !atual[campo]) return ''; falha(`Preencha o campo "${nome}".`); }
      const r = achar(c.db[lista], id, nome);
      if (!r.ativo && !(atual && atual[campo] === id)) falha(`"${r.nome}" está inativo no cadastro.`);
      return id;
    };
    const municipioId = cadastro('municipios', p.municipioId, 'Município', 'municipioId'), pastaId = cadastro('pastas', p.pastaId, 'Pasta', 'pastaId');
    const responsavelId = p.responsavelId || '';
    return {
      descricao: texto(p.descricao, 'Descrição', 8000, true),
      natureza, municipioId, pastaId, tipoId: tipo.id,
      protocolo: natureza === 'EXTERNA' ? texto(p.protocolo, 'Protocolo da concessionária', 60) : '', referencias, responsavelId
    };
  }
  function validarResponsavel(c, id, setorId) {
    if (!id) return;
    const u = achar(c.db.usuarios, id, 'Responsável');
    if (!u.ativo || u.setorId !== setorId) falha('O responsável deve ser um usuário ativo do setor de destino.');
  }
  // As três datas da demanda. O prazo é opcional: pode ainda não ter sido informado
  function datasDe(c, p) {
    const pedidoEm = data(p.pedidoEm, 'Data do pedido', true), vencimento = data(p.vencimento, 'Prazo informado'), realizadaEm = data(p.realizadaEm, 'Data da realização');
    if (pedidoEm > c.hoje) falha('A data do pedido não pode estar no futuro.');
    if (vencimento && vencimento < pedidoEm) falha('O prazo informado não pode ser anterior ao pedido.');
    validarRealizacao(c, realizadaEm, pedidoEm);
    return { pedidoEm, vencimento, realizadaEm };
  }
  function validarRealizacao(c, quando, pedidoEm) {
    if (quando && (quando > c.hoje || quando < pedidoEm)) falha(`A data da realização deve ficar entre ${br(pedidoEm)} e hoje.`);
  }
  /** Confere a senha de quem está usando o sistema, com o mesmo freio do login. */
  async function conferirSenha(c, senha, msg) {
    const chave = 'senha:' + c.user.id, t = c.freio.check(chave);
    if (t.locked) falha(`Muitas tentativas. Aguarde ${Math.ceil(t.retryInMs / 1000)} segundos.`, 'BLOQUEADO', 429);
    const r = await SEC.verifyPassword(String(senha || '').slice(0, 200), c.user.senhaHash);
    if (!r.ok) { c.freio.fail(chave); falha(msg); }
    c.freio.success(chave);
  }
  const br = iso => (iso ? iso.split('-').reverse().join('/') : '-');

  function alcanca(db, de, alvo, visto) {
    if (de === alvo) return true;
    visto = visto || new Set();
    if (visto.has(de)) return false;
    visto.add(de);
    return db.vinculos.some(v => v.tipo === 'DEPENDE' && v.de === de && alcanca(db, v.para, alvo, visto));
  }

  const loginOk = l => /^[a-z0-9][a-z0-9._-]{2,39}$/.test(l);
  async function senhaNova(plain, u) {
    const pol = SEC.validatePasswordPolicy(plain, { login: u.login });
    if (!pol.ok) falha(pol.errors.join(' '));
    if (String(plain).length > 200) falha('A senha aceita no máximo 200 caracteres.');
    return SEC.hashPassword(plain);
  }

  // ---------------------------------------------------------------- ações
  const A = {};

  // Abertas (sem sessão)
  async function criarAdministrador(c, p, senhaTeste) {
    if (c.db.usuarios.length) falha('O sistema já foi configurado.', 'PERMISSAO', 403);
    const login = texto(p.login, 'Login', 40, true).toLowerCase();
    if (!loginOk(login)) falha('Login: use de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado.');
    const setor = achar(c.db.setores, (c.db.setores.find(s => s.sigla === 'DIP') || c.db.setores[0]).id, 'Setor');
    const u = { id: uid(), nome: texto(p.nome, 'Nome', 120, true), login, email: '', cargo: '', setorId: setor.id, perfil: 'administrador', ativo: true, trocarSenha: false, sessao: 1, ultimoAcesso: c.agora, criadoEm: c.agora };
    u.senhaHash = senhaTeste ? await SEC.hashPassword(senhaTeste) : await senhaNova(p.senha, u);
    c.db.config.marca.empresa = texto(p.empresa, 'Empresa ou órgão', 120, true);
    c.db.usuarios.push(u);
    c.user = u;
    auditar(c, 'Configuração inicial', u.login);
    return { userId: u.id };
  }
  A.configurar = async (c, p) => {
    const r = await criarAdministrador(c, p);
    if (p.demonstracao) await carregarDemonstracao(c, p.senha);
    return r;
  };
  // Ambiente de teste: senha fraca de propósito. Só existe no modo local ou com o servidor iniciado com TESTE=1
  const SENHA_TESTE = '123456';
  A.configurarTeste = async c => {
    if (!c.teste) falha('O ambiente de teste não está disponível neste servidor.', 'PERMISSAO', 403);
    const r = await criarAdministrador(c, { nome: 'Administrador (teste)', login: 'admin', empresa: 'Ambiente de teste' }, SENHA_TESTE);
    await carregarDemonstracao(c, SENHA_TESTE);
    const setor = { id: uid(), sigla: 'ADM', nome: 'Administrativo', ativo: true };
    c.db.setores.push(setor);
    for (const nome of ['Leandro', 'Anthony', 'Bruno']) {
      c.db.usuarios.push({ id: uid(), nome, login: nome.toLowerCase(), email: '', cargo: '', setorId: setor.id, perfil: 'operador', ativo: true, trocarSenha: false, sessao: 1, ultimoAcesso: '', criadoEm: c.agora, demo: true, senhaHash: await SEC.hashPassword(SENHA_TESTE) });
    }
    c.db.usuarios.forEach(u => { u.trocarSenha = false; });
    c.db.config.teste = true;
    // Exemplos do Administrativo: os operadores só veem as demandas do próprio setor
    const leandro = c.db.usuarios.find(u => u.login === 'leandro'), exemplo = async (tipo, municipio, descricao, ha, prazo) => {
      const d = await A.criarDemanda({ ...c, user: leandro }, { natureza: 'EXTERNA', tipoId: c.db.tipos.find(t => t.nome === tipo).id, municipioId: c.db.municipios.find(m => m.nome === municipio).id, pastaId: c.db.pastas[0].id, descricao, pedidoEm: PRZ.somaDias(c.hoje, -ha), vencimento: PRZ.somaDias(c.hoje, prazo) });
      c.db.demandas.find(x => x.id === d.id).demo = true;
    };
    await exemplo('Ligação nova', 'ANADIA', 'Pedido de ligação da nova unidade de saúde.', 0, 7);
    await exemplo('Contestação de fatura', 'BATALHA', 'Fatura com valor acima da média dos últimos 12 meses.', 20, -4);
    return r;
  };
  A.login = async (c, p) => {
    const ident = String(p.login || '').trim().toLowerCase().slice(0, 120);
    const senha = String(p.senha || '').slice(0, 200);
    const cand = ident ? c.db.usuarios.filter(u => u.login === ident || (u.email && u.email === ident)) : [];
    const u = cand.length === 1 ? cand[0] : null;
    const chave = u ? u.id : 'x:' + ident; // login e e-mail contam no mesmo bloqueio
    const t = c.freio.check(chave);
    if (t.locked) falha(`Muitas tentativas. Aguarde ${Math.ceil(t.retryInMs / 1000)} segundos.`, 'BLOQUEADO', 429);
    const r = await SEC.verifyPassword(senha, u ? u.senhaHash : '');
    if (!r.ok || !u.ativo) {
      const f = c.freio.fail(chave);
      if (f.lockedNow) auditar(c, 'Login bloqueado por tentativas', u ? u.login : 'login inexistente');
      falha(f.lockedNow ? `Muitas tentativas. Aguarde ${Math.ceil(f.retryInMs / 1000)} segundos.` : 'Login ou senha incorretos.', 'LOGIN', 401);
    }
    c.freio.success(chave);
    if (r.needsRehash) u.senhaHash = await SEC.hashPassword(senha);
    u.ultimoAcesso = c.agora;
    c.user = u;
    auditar(c, 'Entrada no sistema', u.login);
    return { userId: u.id };
  };

  A.trocarSenha = async (c, p) => {
    await conferirSenha(c, p.atual, 'A senha atual não confere.');
    if (p.atual === p.nova) falha('A nova senha deve ser diferente da atual.');
    c.user.senhaHash = await senhaNova(p.nova, c.user);
    c.user.trocarSenha = false;
    c.user.sessao++;
    auditar(c, 'Senha alterada pelo próprio usuário', c.user.login);
    return { userId: c.user.id };
  };

  // Demandas
  A.criarDemanda = async (c, p) => {
    exigir(c, 'demanda_criar');
    const campos = camposDemanda(c, p);
    // Destino e associação existem só nas internas; a externa fica no setor de quem cadastra
    const interna = campos.natureza === 'INTERNA';
    if (!interna) campos.responsavelId = '';
    const setor = achar(c.db.setores, interna ? p.setorId : c.user.setorId, 'Setor de destino');
    if (!setor.ativo) falha('O setor de destino está inativo.');
    validarResponsavel(c, campos.responsavelId, setor.id);
    const datas = datasDe(c, p);
    let origem = null;
    if (interna && p.vinculoId) { origem = demandaVisivel(c, p.vinculoId); opcao(p.vinculoTipo, VINCULOS, 'Associação'); }
    const anexos = tomarAnexos(c, p.anexos);
    const mesmoSetor = setor.id === c.user.setorId;
    const d = {
      id: uid(), codigo: novoCodigo(c.db, campos, setor.id, c.hoje), ...campos, ...datas,
      setorOrigemId: c.user.setorId, setorId: setor.id, setoresIds: [...new Set([c.user.setorId, setor.id])],
      criadorId: c.user.id, criadaEm: c.agora, status: mesmoSetor ? 'ANDAMENTO' : 'ABERTA',
      recebidaEm: mesmoSetor ? c.agora : '', recebidaPorId: mesmoSetor ? c.user.id : '',
      encerradaEm: '', motivoId: '', resultado: '', proximaCobranca: '', anexos, historico: [], versao: 0, avisoAtraso: ''
    };
    historico(c, d, 'SISTEMA', `Demanda cadastrada para o setor ${setor.nome}, ${d.vencimento ? `com prazo em ${br(d.vencimento)}` : 'sem prazo informado'}.`);
    c.db.demandas.push(d);
    if (origem) c.db.vinculos.push({ id: uid(), tipo: p.vinculoTipo, de: d.id, para: origem.id, em: c.agora, userId: c.user.id });
    const n = notificar(c, [...doSetor(c.db, setor.id), d.responsavelId], 'CHEGOU', d, mesmoSetor ? `Nova demanda no seu setor: ${rotulo(c.db, d)}` : `Nova demanda recebida de ${setorNome(c.db, c.user.setorId)}: ${rotulo(c.db, d)}`);
    auditar(c, 'Demanda cadastrada', d.codigo);
    return { id: d.id, codigo: d.codigo, aviso: !mesmoSetor && !n ? `O setor ${setor.nome} não tem usuário ativo para receber o aviso.` : '' };
  };
  A.editarDemanda = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigirAtuarOuCriador(c, d, 'demanda_editar');
    exigirAberta(d);
    if (Number(p.versao) !== d.versao) falha('Outra pessoa alterou esta demanda enquanto você editava. Abra de novo para ver a versão atual.', 'CONFLITO', 409);
    // Município e pasta não mudam depois do cadastro; só podem ser preenchidos em demandas antigas que vieram sem eles
    [['municipioId', 'O município'], ['pastaId', 'A pasta']].forEach(([k, nome]) => { if (d[k] && p[k] !== d[k]) falha(`${nome} não pode mudar depois que a demanda é criada.`); });
    const campos = camposDemanda(c, p, d);
    if (campos.responsavelId !== d.responsavelId) validarResponsavel(c, campos.responsavelId, d.setorId);
    if (campos.natureza === 'INTERNA' && d.status === 'AGUARDANDO') falha('Registre a resposta da concessionária antes de mudar para interna.');
    const nomes = { descricao: 'descrição', natureza: 'natureza', tipoId: 'tipo', municipioId: 'município', pastaId: 'pasta', protocolo: 'protocolo', referencias: 'referências', responsavelId: 'responsável' };
    const mudou = Object.keys(campos).filter(k => JSON.stringify(campos[k]) !== JSON.stringify(d[k]));
    if (!mudou.length) return { id: d.id };
    const antes = { ...d };
    Object.assign(d, campos);
    const det = mudou.map(k => (k === 'protocolo' ? `${nomes[k]} ("${antes[k] || 'vazio'}" → "${d[k] || 'vazio'}")` : nomes[k])).join(', ');
    historico(c, d, 'SISTEMA', `Dados alterados: ${det}.`);
    if (mudou.includes('responsavelId') && d.responsavelId) notificar(c, [d.responsavelId], 'RESPONSAVEL', d, `Você é o responsável por: ${rotulo(c.db, d)}`);
    auditar(c, 'Demanda editada', d.codigo, det);
    return { id: d.id };
  };
  function exigirAtuarOuCriador(c, d, k) {
    exigir(c, k);
    if (!podeAtuar(c.db, c.user, d) && !(d.criadorId === c.user.id && d.status === 'ABERTA')) falha('Esta demanda está em outro setor.', 'PERMISSAO', 403);
  }
  A.confirmarRecebimento = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigir(c, 'demanda_receber');
    if (d.setorId !== c.user.setorId) falha('Só o setor de destino confirma o recebimento.', 'PERMISSAO', 403);
    if (d.status !== 'ABERTA') falha('O recebimento desta demanda já foi confirmado.');
    d.status = 'ANDAMENTO'; d.recebidaEm = c.agora; d.recebidaPorId = c.user.id;
    historico(c, d, 'SISTEMA', `Recebimento confirmado no setor ${setorNome(c.db, d.setorId)}.`);
    c.db.notificacoes.filter(n => n.demandaId === d.id && n.tipo === 'CHEGOU' && n.userId === c.user.id && !n.lidaEm).forEach(n => { n.lidaEm = c.agora; });
    notificar(c, [d.criadorId, d.encaminhadaPorId], 'CONFIRMADA', d, `${setorNome(c.db, d.setorId)} confirmou o recebimento: ${rotulo(c.db, d)}`);
    auditar(c, 'Recebimento confirmado', d.codigo);
    return {};
  };
  A.acompanhar = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigir(c, 'demanda_acompanhar');
    const tipo = opcao(p.tipo, { OBSERVACAO: 1, COBRANCA: 1, RESPOSTA: 1 }, 'Tipo de registro');
    exigirAberta(d);
    const extra = {};
    if (tipo !== 'OBSERVACAO') {
      extra.canal = opcao(p.canal, CANAIS, 'Canal');
      extra.contato = texto(p.contato, 'Contato', 120);
      extra.protocolo = texto(p.protocolo, 'Protocolo', 60);
      extra.data = data(p.data, 'Data do contato', true);
      if (extra.data > c.hoje) falha('A data do contato não pode estar no futuro.');
    }
    const prox = tipo === 'COBRANCA' ? data(p.proximaCobranca, 'Próxima cobrança') : '';
    if (prox && prox <= c.hoje) falha('A próxima cobrança deve ser em uma data futura.');
    const txt = texto(p.texto, tipo === 'COBRANCA' ? 'O que foi cobrado' : tipo === 'RESPOSTA' ? 'Resposta recebida' : 'Observação', 4000, true);
    extra.anexos = tomarAnexos(c, p.anexos);
    extra.proximaCobranca = prox;
    historico(c, d, tipo, txt, extra);
    if (tipo === 'COBRANCA') {
      d.proximaCobranca = prox;
      if (d.natureza === 'EXTERNA' && d.status === 'ANDAMENTO') d.status = 'AGUARDANDO';
    }
    if (tipo === 'RESPOSTA') { d.proximaCobranca = ''; if (d.status === 'AGUARDANDO') d.status = 'ANDAMENTO'; }
    const rot = { OBSERVACAO: 'Nova observação', COBRANCA: 'Cobrança registrada', RESPOSTA: 'Resposta registrada' }[tipo];
    // Cobrança interna avisa o setor inteiro; o restante só quem acompanha
    const alvo = tipo === 'COBRANCA' && d.natureza === 'INTERNA' ? doSetor(c.db, d.setorId) : [];
    notificar(c, [...alvo, d.criadorId, d.responsavelId], tipo, d, `${rot}: ${rotulo(c.db, d)}`);
    return {};
  };
  A.mudarStatus = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigirAtuar(c, d, 'demanda_acompanhar');
    opcao(p.status, { ANDAMENTO: 1, AGUARDANDO: 1 }, 'Status');
    if (!['ANDAMENTO', 'AGUARDANDO'].includes(d.status)) falha('Confirme o recebimento antes de mudar o status.');
    if (p.status === 'AGUARDANDO' && d.natureza !== 'EXTERNA') falha('Só demandas externas aguardam a concessionária.');
    if (p.status === d.status) return {};
    d.status = p.status;
    historico(c, d, 'SISTEMA', `Status alterado para "${STATUS[d.status]}".`);
    return {};
  };
  A.encaminhar = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigirAtuar(c, d, 'demanda_encaminhar');
    exigirAberta(d);
    if (d.natureza !== 'INTERNA') falha('Só demandas internas são encaminhadas a outro setor.');
    const s = achar(c.db.setores, p.setorId, 'Setor');
    if (!s.ativo) falha('O setor escolhido está inativo.');
    if (s.id === d.setorId) falha('A demanda já está neste setor.');
    const motivo = texto(p.motivo, 'Motivo do encaminhamento', 1000, true);
    const de = d.setorId;
    const proprio = s.id === c.user.setorId;
    d.setorId = s.id; d.responsavelId = ''; d.encaminhadaPorId = c.user.id;
    d.setoresIds = [...new Set([...d.setoresIds, s.id])];
    d.status = proprio ? 'ANDAMENTO' : 'ABERTA';
    d.recebidaEm = proprio ? c.agora : ''; d.recebidaPorId = proprio ? c.user.id : '';
    historico(c, d, 'SISTEMA', `Encaminhada de ${setorNome(c.db, de)} para ${s.nome}. Motivo: ${motivo}`);
    const n = notificar(c, doSetor(c.db, s.id), 'CHEGOU', d, `Demanda encaminhada por ${setorNome(c.db, de)}: ${rotulo(c.db, d)}`);
    notificar(c, [d.criadorId].filter(id => !doSetor(c.db, s.id).includes(id)), 'ENCAMINHADA', d, `Encaminhada para ${s.nome}: ${rotulo(c.db, d)}`);
    auditar(c, 'Demanda encaminhada', d.codigo, `${setorNome(c.db, de)} → ${s.nome}`);
    return { aviso: n || proprio ? '' : `O setor ${s.nome} não tem usuário ativo para receber o aviso.` };
  };
  A.alterarDatas = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigirAtuar(c, d, 'demanda_editar');
    exigirAberta(d);
    const novo = datasDe(c, p), nomes = { pedidoEm: 'Data do pedido', vencimento: 'Prazo informado', realizadaEm: 'Data da realização' };
    const mudou = Object.keys(nomes).filter(k => novo[k] !== d[k]);
    if (!mudou.length) falha('As datas são iguais às atuais.');
    let motivo = '';
    if (d.vencimento && mudou.includes('vencimento')) { // informar o primeiro prazo é livre; mudar exige permissão e motivo
      exigir(c, 'demanda_prazo');
      motivo = texto(p.motivo, 'Justificativa', 1000, true);
    }
    const txt = mudou.map(k => `${nomes[k]}: ${d[k] ? br(d[k]) + ' → ' : ''}${novo[k] ? br(novo[k]) : 'sem data'}`).join('; ');
    Object.assign(d, novo);
    if (mudou.includes('vencimento')) d.avisoAtraso = '';
    historico(c, d, 'SISTEMA', `${txt}.${motivo ? ` Justificativa: ${motivo}` : ''}`);
    notificar(c, [d.criadorId, d.responsavelId], 'PRAZO', d, `Datas alteradas em ${rotulo(c.db, d)}`);
    auditar(c, 'Datas alteradas', d.codigo, txt);
    return {};
  };
  A.encerrar = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigirAtuar(c, d, 'demanda_concluir');
    exigirAberta(d);
    if (d.status === 'ABERTA') falha('Confirme o recebimento antes de encerrar.');
    if (!['SIM', 'NAO'].includes(p.atendida)) falha('Responda se a demanda foi atendida.');
    const sim = p.atendida === 'SIM';
    // Não atendida: sem data a informar, o prazo é contado até o dia do encerramento
    const quando = sim ? data(p.realizadaEm, 'Data da realização', true) : c.hoje;
    if (sim) validarRealizacao(c, quando, d.pedidoEm);
    if (!sim && !p.motivoId) falha('Escolha o motivo do encerramento.');
    const motivo = sim ? c.db.motivos.find(m => m.atendida) : achar(c.db.motivos, p.motivoId, 'Motivo do encerramento');
    if (!sim && motivo.atendida) falha(`O motivo "${motivo.descricao}" vale só para demanda atendida.`);
    if (!motivo.ativo) falha(`O motivo "${motivo.descricao}" está inativo.`);
    const res = texto(p.resultado, 'Resultado', 4000);
    const pend = c.db.vinculos.filter(v => v.tipo === 'DEPENDE' && v.de === d.id).map(v => c.db.demandas.find(x => x.id === v.para)).filter(x => x && !ENCERRADA.includes(x.status));
    if (pend.length && !p.forcar) falha(`Esta demanda depende de ${pend.map(x => x.codigo).join(', ')}, ainda em aberto.`, 'DEPENDENCIA', 409);
    const anexos = tomarAnexos(c, p.anexos);
    d.status = 'CONCLUIDA'; d.realizadaEm = quando; d.encerradaEm = c.agora; d.motivoId = motivo.id; d.resultado = res; d.proximaCobranca = '';
    const s = PRZ.situacao(d, c.hoje, c.cal);
    historico(c, d, 'SISTEMA', `Demanda encerrada como ${sim ? `atendida. Data da realização: ${br(quando)}` : `não atendida. Motivo: ${motivo.descricao}. Data: ${br(quando)}`}${s.atraso ? `, com ${s.atraso} dia(s) de atraso` : d.vencimento ? ', dentro do prazo' : ''}.${res ? ` Resultado: ${res}` : ''}${pend.length ? ` (encerrada com ${pend.map(x => x.codigo).join(', ')} em aberto)` : ''}`, { anexos });
    notificar(c, [d.criadorId, d.responsavelId], 'CONCLUIDA', d, `Demanda encerrada: ${rotulo(c.db, d)}`);
    auditar(c, 'Demanda encerrada', d.codigo, motivo.descricao);
    return {};
  };
  A.reabrir = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigirAtuar(c, d, 'demanda_concluir');
    if (!ENCERRADA.includes(d.status)) falha('Esta demanda já está em aberto.');
    if (d.status === 'CANCELADA') exigir(c, 'demanda_cancelar');
    const motivo = texto(p.motivo, 'Motivo', 1000, true);
    await conferirSenha(c, p.senha, 'A senha não confere. A demanda continua encerrada.');
    const antes = d.realizadaEm, atendida = !d.motivoId || c.db.motivos.some(m => m.id === d.motivoId && m.atendida);
    d.status = d.recebidaEm ? 'ANDAMENTO' : 'ABERTA'; d.realizadaEm = ''; d.encerradaEm = ''; d.motivoId = ''; d.resultado = ''; d.avisoAtraso = '';
    historico(c, d, 'SISTEMA', `Demanda reaberta com confirmação de senha. Motivo: ${motivo}${antes && atendida ? ` (a data da realização, ${br(antes)}, foi limpa)` : ''}`);
    notificar(c, [d.criadorId, d.responsavelId], 'REABERTA', d, `Demanda reaberta: ${rotulo(c.db, d)}`);
    auditar(c, 'Demanda reaberta', d.codigo, motivo);
    return {};
  };
  A.cancelar = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigirAtuar(c, d, 'demanda_cancelar');
    exigirAberta(d);
    const motivo = texto(p.motivo, 'Motivo', 1000, true);
    d.status = 'CANCELADA'; d.proximaCobranca = '';
    historico(c, d, 'SISTEMA', `Demanda cancelada. Motivo: ${motivo}`);
    notificar(c, [d.criadorId, d.responsavelId], 'CANCELADA', d, `Demanda cancelada: ${rotulo(c.db, d)}`);
    auditar(c, 'Demanda cancelada', d.codigo, motivo);
    return {};
  };
  A.anexar = async (c, p) => {
    const d = demandaVisivel(c, p.id);
    exigir(c, 'demanda_acompanhar');
    exigirAberta(d);
    const an = tomarAnexos(c, p.anexos);
    if (!an.length) falha('Escolha ao menos um arquivo.');
    d.anexos.push(...an);
    historico(c, d, 'SISTEMA', `Anexo(s) incluído(s): ${an.map(a => a.nome).join(', ')}.`);
    return {};
  };
  A.associar = async (c, p) => {
    exigir(c, 'demanda_editar');
    const a = demandaVisivel(c, p.id), b = demandaVisivel(c, p.outraId);
    const tipo = opcao(p.tipo, VINCULOS, 'Associação');
    if (!podeAtuar(c.db, c.user, a) && a.criadorId !== c.user.id) falha('Esta demanda está em outro setor.', 'PERMISSAO', 403);
    exigirAberta(a);
    if (a.natureza !== 'INTERNA' && b.natureza !== 'INTERNA') falha('A associação precisa ter ao menos uma demanda interna.');
    if (a.id === b.id) falha('Uma demanda não pode ser associada a ela mesma.');
    const de = p.inverso ? b : a, para = p.inverso ? a : b;
    if (c.db.vinculos.some(v => (v.de === a.id && v.para === b.id) || (v.de === b.id && v.para === a.id))) falha('Estas demandas já estão associadas.');
    if (tipo === 'DEPENDE' && alcanca(c.db, para.id, de.id)) falha('Esta dependência criaria um ciclo entre as demandas.');
    c.db.vinculos.push({ id: uid(), tipo, de: de.id, para: para.id, em: c.agora, userId: c.user.id });
    historico(c, de, 'SISTEMA', `Associação: ${VINCULOS[tipo][0].toLowerCase()} ${para.codigo}.`);
    historico(c, para, 'SISTEMA', `Associação: ${VINCULOS[tipo][1].toLowerCase()} ${de.codigo}.`);
    return {};
  };
  A.desassociar = async (c, p) => {
    exigir(c, 'demanda_editar');
    const v = achar(c.db.vinculos, p.id, 'Associação');
    const a = c.db.demandas.find(x => x.id === v.de), b = c.db.demandas.find(x => x.id === v.para);
    if (![a, b].some(d => podeVer(c.db, c.user, d) && (podeAtuar(c.db, c.user, d) || d.criadorId === c.user.id))) falha('Seu perfil não permite esta ação.', 'PERMISSAO', 403);
    if (ENCERRADA.includes(a.status) && ENCERRADA.includes(b.status)) falha('As duas demandas estão encerradas. Reabra uma delas para alterar.');
    c.db.vinculos = c.db.vinculos.filter(x => x.id !== v.id);
    historico(c, a, 'SISTEMA', `Associação com ${b.codigo} removida.`);
    historico(c, b, 'SISTEMA', `Associação com ${a.codigo} removida.`);
    return {};
  };

  A.lerNotificacoes = async (c, p) => {
    c.db.notificacoes.filter(n => n.userId === c.user.id && !n.lidaEm && (!p.id || n.id === p.id) && (!p.demandaId || n.demandaId === p.demandaId)).forEach(n => { n.lidaEm = c.agora; });
    return {};
  };

  // Cadastros base
  A.salvarUsuario = async (c, p) => {
    exigir(c, 'cadastros');
    const login = texto(p.login, 'Login', 40, true).toLowerCase();
    if (!loginOk(login)) falha('Login: use de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado.');
    const email = texto(p.email, 'E-mail', 120).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) falha('Informe um e-mail válido.');
    if (c.db.usuarios.some(u => u.id !== p.id && (u.login === login || u.email === login))) falha('Este login já está em uso.');
    if (email && c.db.usuarios.some(u => u.id !== p.id && (u.email === email || u.login === email))) falha('Este e-mail já está em uso.');
    const reg = {
      nome: texto(p.nome, 'Nome', 120, true), login, email, cargo: texto(p.cargo, 'Cargo', 80),
      setorId: achar(c.db.setores, p.setorId, 'Setor').id, perfil: opcao(p.perfil, PERFIS, 'Perfil'), ativo: p.ativo === true || p.ativo === 'true'
    };
    if (p.id) {
      const u = achar(c.db.usuarios, p.id, 'Usuário');
      if (!adminsAtivos(c.db, { usuario: { id: u.id, ...reg } })) falha('O sistema precisa de ao menos um administrador ativo.');
      if (u.ativo && !reg.ativo || u.perfil !== reg.perfil) u.sessao++;
      Object.assign(u, reg);
      auditar(c, 'Usuário alterado', login, `${PERFIS[u.perfil]}, ${u.ativo ? 'ativo' : 'inativo'}`);
      return { id: u.id, sessaoPropria: u.id === c.user.id };
    }
    const senha = SEC.generatePassword(14);
    const u = { id: uid(), ...reg, trocarSenha: true, sessao: 1, ultimoAcesso: '', criadoEm: c.agora, senhaHash: await SEC.hashPassword(senha) };
    c.db.usuarios.push(u);
    auditar(c, 'Usuário cadastrado', login, PERFIS[u.perfil]);
    return { id: u.id, senhaProvisoria: senha };
  };
  A.redefinirSenha = async (c, p) => {
    exigir(c, 'cadastros');
    const u = achar(c.db.usuarios, p.id, 'Usuário');
    if (u.id === c.user.id) falha('Use "Trocar minha senha" para a sua própria conta.');
    const senha = SEC.generatePassword(14);
    u.senhaHash = await SEC.hashPassword(senha);
    u.trocarSenha = true; u.sessao++;
    c.freio.success(u.id);
    auditar(c, 'Senha redefinida', u.login);
    return { senhaProvisoria: senha };
  };
  A.excluirUsuario = async (c, p) => {
    exigir(c, 'cadastros');
    const u = achar(c.db.usuarios, p.id, 'Usuário');
    if (u.id === c.user.id) falha('Você não pode excluir a própria conta.');
    if (!adminsAtivos(c.db, { removerId: u.id })) falha('O sistema precisa de ao menos um administrador ativo.');
    if (c.db.demandas.some(d => [d.criadorId, d.responsavelId, d.recebidaPorId].includes(u.id) || d.historico.some(h => h.userId === u.id))) falha('Este usuário tem registros em demandas. Inative a conta em vez de excluir, para preservar o histórico.');
    c.db.usuarios = c.db.usuarios.filter(x => x.id !== u.id);
    c.db.notificacoes = c.db.notificacoes.filter(n => n.userId !== u.id);
    auditar(c, 'Usuário excluído', u.login);
    return {};
  };
  A.salvarSetor = async (c, p) => {
    exigir(c, 'cadastros');
    const reg = { sigla: texto(p.sigla, 'Sigla', 10).toUpperCase(), nome: texto(p.nome, 'Nome do setor', 80, true), ativo: p.ativo === true || p.ativo === 'true' };
    if (c.db.setores.some(s => s.id !== p.id && semAcento(s.nome) === semAcento(reg.nome))) falha('Já existe um setor com este nome.');
    if (p.id) {
      const s = achar(c.db.setores, p.id, 'Setor');
      if (!reg.ativo && c.db.demandas.some(d => d.setorId === s.id && !ENCERRADA.includes(d.status))) falha('Este setor tem demandas em aberto. Encaminhe ou conclua antes de inativar.');
      Object.assign(s, reg);
    } else c.db.setores.push({ id: uid(), ...reg });
    auditar(c, 'Setor salvo', reg.nome);
    return {};
  };
  A.salvarTipo = async (c, p) => {
    exigir(c, 'cadastros');
    const reg = {
      nome: texto(p.nome, 'Nome do tipo', 80, true), natureza: opcao(p.natureza, { INTERNA: 1, EXTERNA: 1, AMBAS: 1 }, 'Natureza'),
      prazoQtd: inteiro(p.prazoQtd, 'Prazo padrão', 1, 1000), prazoUnidade: opcao(p.prazoUnidade, { UTEIS: 1, CORRIDOS: 1 }, 'Contagem'), ativo: p.ativo === true || p.ativo === 'true'
    };
    if (c.db.tipos.some(s => s.id !== p.id && semAcento(s.nome) === semAcento(reg.nome))) falha('Já existe um tipo com este nome.');
    if (p.id) Object.assign(achar(c.db.tipos, p.id, 'Tipo'), reg); else c.db.tipos.push({ id: uid(), ...reg });
    auditar(c, 'Tipo de demanda salvo', reg.nome);
    return {};
  };
  A.salvarFeriado = async (c, p) => {
    exigir(c, 'cadastros');
    const ativo = p.ativo === true || p.ativo === 'true';
    const nome = texto(p.nome, 'Nome', 80, true), esfera = texto(p.esfera, 'Esfera', 40);
    if (p.id && p.regra === 'PASCOA') { // móveis: só nome, esfera e uso
      const f = achar(c.db.feriados, p.id, 'Feriado');
      if (f.regra !== 'PASCOA') falha('Regra inválida.');
      Object.assign(f, { nome, esfera, ativo });
    } else {
      const iso = data(p.data, 'Data', true);
      const reg = p.regra === 'DATA' ? { regra: 'DATA', data: iso } : { regra: 'ANUAL', dia: +iso.slice(8), mes: +iso.slice(5, 7) };
      if (p.id) {
        const f = achar(c.db.feriados, p.id, 'Feriado');
        ['data', 'dia', 'mes', 'deslocamento'].forEach(k => delete f[k]);
        Object.assign(f, reg, { nome, esfera, ativo });
      } else c.db.feriados.push({ id: uid(), nome, esfera, ativo, ...reg });
    }
    auditar(c, 'Feriado salvo', nome);
    return {};
  };
  function salvarNomeSigla(c, p, lista, rotulo) {
    exigir(c, 'cadastros');
    const reg = { nome: texto(p.nome, 'Nome', 80, true), sigla: texto(p.sigla, 'Sigla', 6, true).toUpperCase(), ativo: p.ativo === true || p.ativo === 'true' };
    if (!/^[A-Z0-9]+$/.test(reg.sigla)) falha('A sigla aceita só letras sem acento e números.');
    const outros = c.db[lista].filter(x => x.id !== p.id);
    if (outros.some(x => semAcento(x.nome) === semAcento(reg.nome))) falha(`Já existe ${rotulo} com este nome.`);
    if (outros.some(x => x.sigla === reg.sigla)) falha(`A sigla ${reg.sigla} já é usada por "${outros.find(x => x.sigla === reg.sigla).nome}".`);
    if (p.id) {
      Object.assign(achar(c.db[lista], p.id, 'Cadastro'), reg);
    } else c.db[lista].push({ id: uid(), ...reg });
    auditar(c, 'Pasta salva', reg.nome);
    return {};
  }
  /** Devolve o CNPJ só com letras e números, ou null se for inválido. Aceita o formato alfanumérico, em vigor desde julho de 2026. */
  function limparCnpj(v) {
    const c = String(v || '').toUpperCase().replace(/[.\/\s-]/g, '');
    if (!c) return '';
    if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(.)\1+$/.test(c)) return null;
    const dv = n => { let s = 0, p = 2; for (let i = n - 1; i >= 0; i--) { s += (c.charCodeAt(i) - 48) * p; p = p === 9 ? 2 : p + 1; } return s % 11 < 2 ? 0 : 11 - (s % 11); };
    return dv(12) === +c[12] && dv(13) === +c[13] ? c : null;
  }
  const formatarCnpj = c => (c ? c.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5') : '');
  // CNPJ e colunas da planilha MUN (Parceiro, Município, Ativo, Regional), mais a sigla usada em {MUN}
  function dadosMunicipio(c, p, atual) {
    const parceiro = texto(p.parceiro, 'Parceiro', 20);
    if (!/^\d*$/.test(parceiro)) falha('O parceiro aceita só números.');
    const cnpj = limparCnpj(texto(p.cnpj, 'CNPJ', 30));
    if (cnpj === null) falha('CNPJ inválido. Confira os números ou deixe em branco.');
    const reg = { parceiro, cnpj, nome: texto(p.nome, 'Município', 80, true).toUpperCase(), ativo: p.ativo === true || p.ativo === 'true', regional: texto(p.regional, 'Regional', 40).toUpperCase() };
    const outros = c.db.municipios.filter(m => m !== atual);
    if (outros.some(m => chaveMunicipio(m.nome) === chaveMunicipio(reg.nome))) falha(`O município ${reg.nome} já está no cadastro.`);
    const dono = parceiro && outros.find(m => m.parceiro === parceiro);
    if (dono) falha(`O parceiro ${parceiro} já é usado por ${dono.nome}.`);
    const donoCnpj = cnpj && outros.find(m => m.cnpj === cnpj);
    if (donoCnpj) falha(`O CNPJ ${formatarCnpj(cnpj)} já é usado por ${donoCnpj.nome}.`);
    let sigla = texto(p.sigla, 'Sigla', 6).toUpperCase();
    if (sigla && !/^[A-Z0-9]+$/.test(sigla)) falha('A sigla aceita só letras sem acento e números.');
    if (sigla && outros.some(m => m.sigla === sigla)) falha(`A sigla ${sigla} já é usada por ${outros.find(m => m.sigla === sigla).nome}.`);
    if (!sigla) sigla = siglaLivre(outros, reg.nome);
    return { ...reg, sigla };
  }
  A.salvarMunicipio = async (c, p) => {
    exigir(c, 'cadastros');
    const atual = p.id ? achar(c.db.municipios, p.id, 'Município') : null, reg = dadosMunicipio(c, p, atual);
    if (atual) Object.assign(atual, reg); else c.db.municipios.push({ id: uid(), ...reg });
    auditar(c, 'Município salvo', reg.nome);
    return {};
  };
  // Tudo ou nada: qualquer linha inválida interrompe sem gravar. Quem não está na planilha não muda
  A.importarMunicipios = async (c, p) => {
    exigir(c, 'cadastros');
    const linhas = Array.isArray(p.linhas) ? p.linhas : [];
    if (!linhas.length || linhas.length > 2000) falha('A planilha deve ter de 1 a 2.000 municípios.');
    const copia = c.db.municipios.map(m => ({ ...m })), vistos = new Set();
    let novos = 0, atualizados = 0;
    const erro = (i, m) => falha(`Linha ${i + 2}: ${m}`);
    linhas.forEach((l, i) => {
      const nome = texto(l && l.municipio, 'Município', 80), k = chaveMunicipio(nome), parceiro = texto(l && l.parceiro, 'Parceiro', 20), regional = texto(l && l.regional, 'Regional', 40).toUpperCase(), at = semAcento(l && l.ativo);
      if (!k) erro(i, 'falta o município.');
      if (vistos.has(k)) erro(i, `${nome} aparece mais de uma vez.`);
      vistos.add(k);
      if (!/^\d*$/.test(parceiro)) erro(i, `o parceiro de ${nome} deve ter só números.`);
      if (!['sim', 's', 'nao', 'n'].includes(at)) erro(i, `a coluna ATIVO de ${nome} deve ser SIM ou NÃO.`);
      const dados = { parceiro, regional, ativo: at[0] === 's' }, m = copia.find(x => chaveMunicipio(x.nome) === k);
      if (m) { Object.assign(m, dados); atualizados++; } else { copia.push({ id: uid(), cnpj: '', nome: nome.toUpperCase(), sigla: siglaLivre(copia, nome), ...dados }); novos++; }
    });
    const cods = copia.filter(m => m.parceiro).map(m => m.parceiro), rep = cods.find((x, i) => cods.indexOf(x) !== i);
    if (rep) falha(`O parceiro ${rep} ficaria repetido em ${copia.filter(m => m.parceiro === rep).map(m => m.nome).join(' e ')}.`);
    c.db.municipios = copia;
    auditar(c, 'Municípios importados', `${linhas.length} linhas`, `${novos} novos, ${atualizados} atualizados`);
    return { novos, atualizados };
  };
  A.salvarPasta = async (c, p) => salvarNomeSigla(c, p, 'pastas', 'uma pasta');
  // O motivo de demanda atendida é fixo; dos demais, usados quando não foi atendida, um precisa ficar ativo
  const FIXO = 'Este motivo é usado pelo sistema nas demandas atendidas e não pode ser alterado nem excluído.', UM_MOTIVO = 'Deixe ao menos um motivo ativo para encerrar demandas não atendidas.';
  const outroMotivo = (db, id) => db.motivos.some(x => x.id !== id && x.ativo && !x.atendida);
  // Cadastros que têm só descrição e ativo
  function salvarDescricao(c, p, lista, nome, repetido, acao) {
    exigir(c, 'cadastros');
    const reg = { descricao: texto(p.descricao, 'Descrição', 80, true), ativo: p.ativo === true || p.ativo === 'true' };
    if (c.db[lista].some(x => x.id !== p.id && semAcento(x.descricao) === semAcento(reg.descricao))) falha(repetido);
    if (lista === 'motivos') {
      if (c.db.motivos.some(x => x.id === p.id && x.atendida)) falha(FIXO);
      if (!reg.ativo && !outroMotivo(c.db, p.id)) falha(UM_MOTIVO);
      if (!p.id) reg.atendida = false;
    }
    if (p.id) Object.assign(achar(c.db[lista], p.id, nome), reg); else c.db[lista].push({ id: uid(), ...reg });
    auditar(c, acao, reg.descricao);
    return {};
  }
  A.salvarReferencia = async (c, p) => salvarDescricao(c, p, 'referencias', 'Referência', 'Já existe uma referência com esta descrição.', 'Referência salva');
  A.salvarMotivo = async (c, p) => salvarDescricao(c, p, 'motivos', 'Motivo', 'Já existe um motivo com esta descrição.', 'Motivo de encerramento salvo');
  const EXCLUIVEIS = {
    referencias: ['Referência', (db, id) => db.demandas.some(d => d.referencias.some(x => x.refId === id))],
    motivos: ['Motivo', (db, id) => db.demandas.some(d => d.motivoId === id)],
    municipios: ['Município', (db, id) => db.demandas.some(d => d.municipioId === id)],
    pastas: ['Pasta', (db, id) => db.demandas.some(d => d.pastaId === id)],
    setores: ['Setor', (db, id) => db.usuarios.some(u => u.setorId === id) || db.demandas.some(d => d.setoresIds.includes(id))],
    tipos: ['Tipo', (db, id) => db.demandas.some(d => d.tipoId === id)],
    feriados: ['Feriado', () => false]
  };
  A.excluirCadastro = async (c, p) => {
    exigir(c, 'cadastros');
    if (!Object.prototype.hasOwnProperty.call(EXCLUIVEIS, p.lista)) falha('Cadastro inválido.');
    const [nome, emUso] = EXCLUIVEIS[p.lista];
    const r = achar(c.db[p.lista], p.id, nome);
    if (p.lista === 'motivos' && r.atendida) falha(FIXO);
    if (emUso(c.db, r.id)) falha(`${nome} em uso. Inative em vez de excluir.`);
    if (p.lista === 'motivos' && !outroMotivo(c.db, r.id)) falha(UM_MOTIVO);
    c.db[p.lista] = c.db[p.lista].filter(x => x.id !== r.id);
    auditar(c, `${nome} excluído`, r.nome || r.descricao);
    return {};
  };

  // Configurações
  A.salvarConfig = async (c, p) => {
    exigir(c, 'config');
    const cor = /^#[0-9a-fA-F]{6}$/.test(p.cor) ? p.cor : falha('Cor inválida.');
    const m = c.db.config.marca;
    const logo = p.logo === undefined ? m.logo : p.logo === '' ? '' : SEC.sanitizeImageDataUrl(p.logo) || falha('A logomarca deve ser PNG, JPG, GIF ou WEBP.');
    if (logo.length > 1400000) falha('A logomarca deve ter no máximo 1 MB.');
    const marca = { sistema: texto(p.sistema, 'Nome do sistema', 40, true), empresa: texto(p.empresa, 'Empresa', 120, true), cnpj: texto(p.cnpj, 'CNPJ', 20), endereco: texto(p.endereco, 'Endereço', 160), contato: texto(p.contato, 'Contato', 120), cor, logo };
    const novo = { ...c.db.config, marca, concessionaria: texto(p.concessionaria, 'Concessionária', 80, true), prorrogarCorridos: p.prorrogarCorridos === true, diasAviso: inteiro(p.diasAviso, 'Alerta de vencimento', 1, 60) };
    c.db.config = novo;
    auditar(c, 'Configurações alteradas');
    return {};
  };
  A.salvarNomenclatura = async (c, p) => {
    exigir(c, 'config');
    const n = { modelo: texto(p.modelo, 'Padrão', 60, true), digitos: inteiro(p.digitos, 'Dígitos do sequencial', 1, 8), reinicio: opcao(p.reinicio, REINICIOS, 'Reinício') };
    const erro = validarModelo(n.modelo, n.reinicio);
    if (erro) falha(erro);
    const prox = inteiro(p.proximo, 'Próximo número', 1, 99999999);
    c.db.config.nomenclatura = n;
    c.db.sequencias[chaveSeq(n.reinicio, c.hoje)] = prox - 1;
    auditar(c, 'Nomenclatura alterada', n.modelo, `${REINICIOS[n.reinicio]}, próximo número ${prox}`);
    return {};
  };
  A.salvarModulos = async (c, p) => {
    exigir(c, 'config');
    c.db.config.modulos = { demandasInternas: p.demandasInternas === true };
    auditar(c, 'Módulos alterados', 'Demandas internas', p.demandasInternas === true ? 'ativado' : 'desativado');
    return {};
  };
  A.salvarAnexosConfig = async (c, p) => {
    exigir(c, 'config');
    const maxMb = inteiro(p.maxMb, 'Tamanho máximo por arquivo (MB)', 1, TETO_ANEXO_MB), pedidos = Array.isArray(p.tipos) ? p.tipos : [];
    const tipos = Object.keys(TIPOS_ARQ).filter(t => pedidos.includes(t === 'jpeg' ? 'jpg' : t)); // jpg e jpeg são o mesmo formato
    if (!tipos.length) falha('Escolha ao menos um tipo de arquivo.');
    c.db.config.anexos = { maxMb, tipos };
    auditar(c, 'Anexos configurados', `até ${maxMb} MB`, tipos.join(', '));
    return {};
  };
  A.salvarPermissao = async (c, p) => {
    exigir(c, 'config');
    opcao(p.perfil, PERFIS, 'Perfil'); opcao(p.permissao, PERMISSOES, 'Permissão');
    const nova = JSON.parse(JSON.stringify(c.db.permissoes));
    nova[p.perfil][p.permissao] = p.valor === true;
    if (!adminsAtivos(c.db, { permissoes: nova })) falha('Esta mudança deixaria o sistema sem administrador.');
    c.db.permissoes = nova;
    auditar(c, 'Permissão alterada', PERFIS[p.perfil], `${PERMISSOES[p.permissao]}: ${p.valor === true ? 'sim' : 'não'}`);
    return {};
  };
  A.auditoria = async c => { exigir(c, 'config'); return { itens: c.db.auditoria.slice(-500).reverse() }; };
  A.exportarBase = async c => { exigir(c, 'config'); auditar(c, 'Backup exportado'); return { base: c.db }; };
  A.importarBase = async (c, p) => {
    exigir(c, 'config');
    const nova = validarBase(p.base);
    nova.rev = c.db.rev + 1;
    nova.usuarios.forEach(u => { u.sessao = (u.sessao || 1) + 1000; }); // derruba todas as sessões
    Object.keys(c.db).forEach(k => delete c.db[k]);
    Object.assign(c.db, nova);
    auditar(c, 'Base restaurada de backup');
    return { encerrarSessao: true };
  };
  A.removerDemonstracao = async c => {
    exigir(c, 'config');
    const ids = new Set(c.db.demandas.filter(d => d.demo).map(d => d.id));
    c.db.demandas = c.db.demandas.filter(d => !d.demo);
    c.db.vinculos = c.db.vinculos.filter(v => !ids.has(v.de) && !ids.has(v.para));
    c.db.notificacoes = c.db.notificacoes.filter(n => !ids.has(n.demandaId));
    const usado = id => c.db.demandas.some(d => [d.criadorId, d.responsavelId, d.recebidaPorId].includes(id) || d.historico.some(h => h.userId === id));
    c.db.usuarios = c.db.usuarios.filter(u => {
      if (!u.demo || u.id === c.user.id) return true;
      if (!usado(u.id)) return false;
      u.ativo = false; u.sessao++; return true;
    });
    if (!c.db.demandas.length) c.db.sequencias = {};
    auditar(c, 'Dados de demonstração removidos');
    if (c.db.config.teste) { // sai do teste: a senha 123456 deixa de servir para continuar
      delete c.db.config.teste;
      c.db.usuarios.forEach(u => { u.trocarSenha = true; u.sessao++; });
    }
    return {};
  };

  function validarBase(b) {
    if (b && [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].includes(b.versaoBase) && b.permissoes && (b.versaoBase !== 4 || Array.isArray(b.tiposReferencia)) && (b.versaoBase === 1 || (Array.isArray(b.municipios) && b.municipios.every(Boolean))) && (b.versaoBase >= 5 || Array.isArray(b.ucs)) && Array.isArray(b.demandas) && b.demandas.every(d => d && (b.versaoBase >= 5 || Array.isArray(d.ucIds))) && (b.versaoBase >= 5 || b.ucs.every(Boolean)) && ['vinculos', 'notificacoes'].every(l => Array.isArray(b[l])) && b.config) { b = JSON.parse(JSON.stringify(b)); migrar(b); }
    const listas = ['municipios', 'pastas', 'referencias', 'motivos', 'setores', 'tipos', 'feriados', 'usuarios', 'demandas', 'vinculos', 'notificacoes', 'anexosPendentes', 'auditoria'];
    if (!b || typeof b !== 'object' || b.versaoBase !== VERSAO_BASE || listas.some(l => !Array.isArray(b[l])) || !b.config || !b.config.marca || !b.permissoes) falha('Este arquivo não é um backup válido do SisDemandas.');
    const n = JSON.parse(JSON.stringify(b));
    const idOk = s => typeof s === 'string' && /^[0-9a-f]{24}$/.test(s);
    listas.filter(l => l !== 'auditoria').forEach(l => { if (n[l].some(x => !x || !idOk(x.id))) falha('O backup tem registros corrompidos.'); });
    const anexoOk = a => a && idOk(a.id) && typeof a.nome === 'string';
    if (n.demandas.some(d => !Array.isArray(d.historico) || !Array.isArray(d.referencias) || d.referencias.some(x => !x || !idOk(x.refId) || typeof x.valor !== 'string') || !Array.isArray(d.setoresIds) || !Array.isArray(d.anexos) || !PRZ.dataValida(d.pedidoEm) || [d.vencimento, d.realizadaEm].some(x => x !== '' && !PRZ.dataValida(x)) || !STATUS[d.status] || !d.anexos.every(anexoOk) || !d.historico.every(h => Array.isArray(h.anexos) && h.anexos.every(anexoOk)))) falha('O backup tem demandas corrompidas.');
    Object.keys(PERFIS).forEach(k => { n.permissoes[k] = Object.fromEntries(Object.keys(PERMISSOES).map(q => [q, Boolean(n.permissoes[k] && n.permissoes[k][q])])); });
    n.usuarios.forEach(u => { if (!PERFIS[u.perfil] || !SEC.isValidStoredHash(u.senhaHash)) falha('O backup tem usuários corrompidos.'); });
    if (!adminsAtivos(n)) falha('O backup não tem administrador ativo.');
    fixarAtendido(n);
    const nm = n.config.nomenclatura;
    if (!nm || !REINICIOS[nm.reinicio] || !Number.isInteger(nm.digitos) || nm.digitos < 1 || nm.digitos > 8 || typeof nm.modelo !== 'string' || validarModelo(nm.modelo, nm.reinicio)) n.config.nomenclatura = { ...NOMENCLATURA_PADRAO };
    n.config.modulos = { demandasInternas: Boolean(n.config.modulos) && n.config.modulos.demandasInternas === true };
    const ax = n.config.anexos, tiposOk = ax && Array.isArray(ax.tipos) ? Object.keys(TIPOS_ARQ).filter(t => ax.tipos.includes(t)) : [];
    n.config.anexos = tiposOk.length && Number.isInteger(ax.maxMb) && ax.maxMb >= 1 && ax.maxMb <= TETO_ANEXO_MB ? { maxMb: ax.maxMb, tipos: tiposOk } : anexosPadrao();
    n.config.marca.cor = /^#[0-9a-fA-F]{6}$/.test(n.config.marca.cor) ? n.config.marca.cor : '#1d4ed8';
    n.config.marca.logo = SEC.sanitizeImageDataUrl(n.config.marca.logo);
    return n;
  }

  // ---------------------------------------------------------------- rotina diária: avisos de atraso e cobranças do dia
  function rotina(c) {
    if (c.db.ultimaRotina === c.hoje) return false;
    c.db.ultimaRotina = c.hoje;
    c.db.demandas.filter(d => !ENCERRADA.includes(d.status)).forEach(d => {
      const quem = [d.responsavelId, ...(d.responsavelId ? [] : doSetor(c.db, d.setorId)), d.criadorId];
      if (d.vencimento && !d.realizadaEm && d.vencimento < c.hoje && !d.avisoAtraso) {
        d.avisoAtraso = c.hoje;
        notificar(c, quem, 'ATRASO', d, `Prazo vencido em ${br(d.vencimento)}: ${rotulo(c.db, d)}`);
      }
      if (d.proximaCobranca === c.hoje) notificar(c, quem, 'COBRAR', d, `Cobrança agendada para hoje: ${rotulo(c.db, d)}`);
    });
    // Lidas há mais de 90 dias saem da base
    const corte = PRZ.somaDias(c.hoje, -90);
    c.db.notificacoes = c.db.notificacoes.filter(n => !n.lidaEm || n.lidaEm.slice(0, 10) > corte);
    return true;
  }

  // ---------------------------------------------------------------- leitura
  function retrato(db, u, hoje) {
    const usuarioPublico = x => {
      const o = { id: x.id, nome: x.nome, setorId: x.setorId, cargo: x.cargo, perfil: x.perfil, ativo: x.ativo };
      return pode(db, u, 'cadastros') || x.id === u.id ? { ...o, login: x.login, email: x.email, ultimoAcesso: x.ultimoAcesso, trocarSenha: x.trocarSenha, demo: x.demo } : o;
    };
    const eu = usuarioPublico(u);
    if (u.trocarSenha) return { rev: db.rev, hoje, eu, config: db.config, trocarSenha: true };
    const demandas = db.demandas.filter(d => podeVer(db, u, d));
    const vis = new Set(demandas.map(d => d.id));
    const cod = id => (db.demandas.find(d => d.id === id) || {}).codigo || '-';
    return {
      rev: db.rev, hoje, eu, config: db.config, permissoes: db.permissoes,
      proximos: Object.fromEntries(Object.keys(REINICIOS).map(k => [k, proximoSeq(db, k, hoje)])),
      municipios: db.municipios, pastas: db.pastas, referencias: db.referencias, motivos: db.motivos, setores: db.setores, tipos: db.tipos, feriados: db.feriados, usuarios: db.usuarios.map(usuarioPublico), demandas,
      vinculos: db.vinculos.filter(v => vis.has(v.de) || vis.has(v.para)).map(v => ({ ...v, codDe: cod(v.de), codPara: cod(v.para) })),
      notificacoes: db.notificacoes.filter(n => n.userId === u.id).slice(-100).reverse(),
      temDemonstracao: db.demandas.some(d => d.demo)
    };
  }
  const publico = db => ({ configurar: !db.usuarios.length, marca: db.config.marca, internas: db.config.modulos.demandasInternas });

  // ---------------------------------------------------------------- desempenho por usuário
  // A demanda conta para o responsável. Sem responsável, a externa conta para quem cadastrou; a interna fica sem dono
  const donoDe = d => d.responsavelId || (d.natureza === 'EXTERNA' ? d.criadorId : '');
  const realizada = d => Boolean(d.realizadaEm) && d.status !== 'CANCELADA';
  const pendente = d => !d.realizadaEm && !ENCERRADA.includes(d.status);
  const noPeriodo = (dia, de, ate) => (!de || dia >= de) && (!ate || dia <= ate);
  /** Map de id do usuário para os números dele. O período vale para realizados e cobranças; pendentes são os de hoje. */
  function desempenho(demandas, hoje, cal, de, ate) {
    const m = new Map(), linha = id => { if (!m.has(id)) m.set(id, { id, feitas: [], pendentes: [], comPrazo: 0, noPrazo: 0, comAtraso: 0, atrasadas: 0, dias: 0, cobrancas: 0 }); return m.get(id); };
    demandas.forEach(d => {
      const s = PRZ.situacao(d, hoje, cal);
      if (realizada(d) && noPeriodo(d.realizadaEm, de, ate)) {
        const l = linha(donoDe(d)), dias = PRZ.diffDias(d.pedidoEm, d.realizadaEm);
        l.feitas.push({ d, s, dias }); l.dias += dias;
        if (d.vencimento) { l.comPrazo++; if (s.atraso) l.comAtraso++; else l.noPrazo++; }
      } else if (pendente(d)) {
        const l = linha(donoDe(d));
        l.pendentes.push({ d, s }); if (s.cod === 'ATRASADA') l.atrasadas++;
      }
      d.historico.forEach(h => { if (h.tipo === 'COBRANCA' && h.userId && noPeriodo(h.data, de, ate)) linha(h.userId).cobrancas++; });
    });
    return m;
  }

  // ---------------------------------------------------------------- arquivos
  const ascii = (b, i, s) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  const ZIP = b => ascii(b, 0, 'PK'), OLE = b => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0, TXT = b => !b.slice(0, 4096).includes(0);
  const TIPOS_ARQ = {
    pdf: ['application/pdf', b => ascii(b, 0, '%PDF')], png: ['image/png', b => b[0] === 0x89 && ascii(b, 1, 'PNG')],
    jpg: ['image/jpeg', b => b[0] === 0xff && b[1] === 0xd8], jpeg: ['image/jpeg', b => b[0] === 0xff && b[1] === 0xd8],
    webp: ['image/webp', b => ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')],
    docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', ZIP], xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ZIP],
    odt: ['application/vnd.oasis.opendocument.text', ZIP], ods: ['application/vnd.oasis.opendocument.spreadsheet', ZIP], kmz: ['application/vnd.google-earth.kmz', ZIP], zip: ['application/zip', ZIP],
    doc: ['application/msword', OLE], xls: ['application/vnd.ms-excel', OLE], msg: ['application/vnd.ms-outlook', OLE],
    eml: ['message/rfc822', TXT], txt: ['text/plain', TXT], csv: ['text/csv', TXT],
    // Desligados de início
    pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', ZIP], kml: ['application/vnd.google-earth.kml+xml', TXT],
    dwg: ['application/acad', b => ascii(b, 0, 'AC10')], dxf: ['application/dxf', b => TXT(b) || ascii(b, 0, 'AutoCAD Binary DXF')], mp4: ['video/mp4', b => ascii(b, 4, 'ftyp')]
  };
  /** Valida e registra um arquivo enviado; o host grava os bytes em seguida. */
  function registrarArquivo(db, user, nome, bytes, agora) {
    if (!pode(db, user, 'demanda_criar') && !pode(db, user, 'demanda_acompanhar')) falha('Seu perfil não permite enviar anexos.', 'PERMISSAO', 403);
    const n = texto(String(nome || '').split(/[\\/]/).pop().replace(/[<>:"|?*\u0000-\u001f]/g, '_'), 'Nome do arquivo', 180, true);
    const ext = n.includes('.') ? n.split('.').pop().toLowerCase() : '';
    const { maxMb, tipos } = db.config.anexos;
    if (!tipos.includes(ext)) falha(`"${n}": formato não aceito. Use ${tipos.join(', ')}.`);
    if (!bytes.length) falha(`"${n}" está vazio.`);
    if (bytes.length > limiteAnexo(db.config)) falha(`"${n}" passa do limite de ${maxMb} MB.`);
    if (!TIPOS_ARQ[ext][1](bytes)) falha(`O conteúdo de "${n}" não corresponde à extensão .${ext}.`);
    if (db.anexosPendentes.filter(a => a.userId === user.id).length >= 40) falha('Há muitos anexos pendentes. Salve o registro antes de enviar mais.');
    const a = { id: uid(), nome: n, tamanho: bytes.length, tipo: TIPOS_ARQ[ext][0], userId: user.id, em: agora };
    db.anexosPendentes.push(a);
    return a;
  }
  /** Metadados do anexo, se o usuário puder ver a demanda a que ele pertence. */
  function acharArquivo(db, user, id) {
    const pend = db.anexosPendentes.find(a => a.id === id && a.userId === user.id);
    if (pend) return pend;
    for (const d of db.demandas) {
      const a = d.anexos.find(x => x.id === id) || d.historico.flatMap(h => h.anexos).find(x => x.id === id);
      if (a) return podeVer(db, user, d) ? a : null;
    }
    return null;
  }
  const idsArquivos = db => new Set([...db.anexosPendentes, ...db.demandas.flatMap(d => [...d.anexos, ...d.historico.flatMap(h => h.anexos)])].map(a => a.id));
  function limparPendentes(db, ms) {
    const antes = db.anexosPendentes.length;
    db.anexosPendentes = db.anexosPendentes.filter(a => ms - Date.parse(a.em) < 86400000);
    return antes !== db.anexosPendentes.length;
  }

  // ---------------------------------------------------------------- despacho
  const ABERTAS = ['configurar', 'configurarTeste', 'login'];
  const LEITURA = ['auditoria'];
  function contexto(db, user, freio, ms) {
    const hoje = PRZ.hojeISO(ms);
    return { db, user, freio, hoje, agora: new Date(ms).toISOString(), cal: PRZ.calendario(db.feriados) };
  }
  /** Executa uma ação. Devolve { resultado, mudou }. Lança Erro com mensagem para o usuário. */
  async function exec(db, metodo, params, amb) {
    if (!Object.prototype.hasOwnProperty.call(A, metodo)) falha('Ação desconhecida.', 'NAO_ENCONTRADO', 404);
    const user = amb.userId ? db.usuarios.find(u => u.id === amb.userId && u.ativo) : null;
    if (!ABERTAS.includes(metodo)) {
      if (!user) falha('Sua sessão terminou. Entre de novo.', 'SESSAO', 401);
      if (user.trocarSenha && metodo !== 'trocarSenha') falha('Troque a senha provisória para continuar.', 'TROCAR_SENHA', 403);
    }
    const c = contexto(db, user, amb.freio, amb.agora || Date.now());
    c.teste = amb.teste === true;
    const resultado = await A[metodo](c, params && typeof params === 'object' ? params : {});
    const mudou = !LEITURA.includes(metodo);
    if (mudou) db.rev++;
    return { resultado, mudou };
  }
  function rotinaDiaria(db, ms) {
    const c = contexto(db, null, null, ms || Date.now());
    const r = rotina(c);
    if (r) db.rev++;
    return r;
  }

  // ---------------------------------------------------------------- demonstração (datas relativas a hoje, nomes fictícios)
  async function carregarDemonstracao(c, senha) {
    const db = c.db, S = sig => db.setores.find(s => s.sigla === sig).id, T = n => db.tipos.find(t => t.nome === n);
    const mk = async (nome, login, setor, perfil, cargo) => {
      const u = { id: uid(), nome, login, email: '', cargo, setorId: S(setor), perfil, ativo: true, trocarSenha: true, sessao: 1, ultimoAcesso: '', criadoEm: c.agora, demo: true, senhaHash: await SEC.hashPassword(senha) };
      db.usuarios.push(u); return u;
    };
    const [marina, tiago] = await Promise.all([
      mk('Marina Teste', 'marina', 'ENG', 'gestor', 'Gestora de Obras'), mk('Tiago Teste', 'tiago', 'ENG', 'operador', 'Técnico')
    ]);
    const paula = await mk('Paula Teste', 'paula', 'DIP', 'operador', 'Assistente');
    const adm = c.user;
    // Locais de exemplo: cada um vira um conjunto de referências com valor
    const R = d => db.referencias.find(r => r.descricao === d).id;
    const uc = (municipio, pasta, numero, nome, contratada, solicitada) => ({
      municipio, pasta, refs: [['Unidade consumidora', `${numero} - ${nome} (exemplo)`], ['Demanda contratada (kW)', contratada], ['Demanda solicitada (kW)', solicitada]].filter(x => x[1]).map(([r, valor]) => ({ refId: R(r), valor }))
    });
    const u1 = uc('PALMEIRA DOS ÍNDIOS', 'Administração', '900001-1', 'Centro Administrativo', '150', '220'), u2 = uc('DELMIRO GOUVEIA', 'Infraestrutura', '900002-9', 'Praça Central');
    const u3 = uc('PENEDO', 'Infraestrutura', '900003-7', 'Estação de bombeamento', '75', '110'), u4 = uc('PILAR', 'Educação', '900004-5', 'Nova escola municipal', '', '45');
    const proc = { refs: [{ refId: R('Processo administrativo'), valor: 'E:00001.0000000/2026 (exemplo)' }] };
    const cal = c.cal;
    const nova = (o) => {
      const t = T(o.tipo), ini = PRZ.somaDias(c.hoje, -o.ha);
      const q = o.qtd || t.prazoQtd, un = o.un || t.prazoUnidade, em = ini + 'T13:00:00.000Z';
      const d = {
        id: uid(), codigo: novoCodigo(db, { natureza: t.natureza }, S(o.para), c.hoje), descricao: o.desc, natureza: t.natureza, tipoId: t.id, municipioId: db.municipios.find(m => m.nome === o.ucs[0].municipio).id, pastaId: db.pastas.find(x => x.nome === o.ucs[0].pasta).id, protocolo: o.prot || '',
        referencias: o.ucs.flatMap(x => x.refs.map(r => ({ ...r }))), responsavelId: o.resp ? o.resp.id : '', pedidoEm: ini, vencimento: o.semPrazo ? '' : PRZ.vencimento(ini, q, un, cal, {}),
        setorOrigemId: o.de.setorId, setorId: S(o.para), setoresIds: [...new Set([o.de.setorId, S(o.para)])], criadorId: o.de.id, criadaEm: em, status: o.st || 'ANDAMENTO',
        recebidaEm: o.st === 'ABERTA' ? '' : em, recebidaPorId: o.st === 'ABERTA' ? '' : (o.resp || o.de).id, realizadaEm: o.fim !== undefined ? PRZ.somaDias(c.hoje, -o.fim) : '', encerradaEm: o.fim !== undefined ? PRZ.somaDias(c.hoje, -o.fim) + 'T15:00:00.000Z' : '', motivoId: o.mot ? db.motivos.find(m => m.descricao === o.mot).id : '', resultado: o.res || '',
        proximaCobranca: o.prox !== undefined ? PRZ.somaDias(c.hoje, o.prox) : '', anexos: [], historico: [], versao: 1, avisoAtraso: '', demo: true
      };
      d.historico.push({ id: uid(), tipo: 'SISTEMA', texto: `Demanda cadastrada para o setor ${setorNome(db, d.setorId)}, ${d.vencimento ? `com prazo em ${br(d.vencimento)}` : 'sem prazo informado'}.`, em, userId: o.de.id, anexos: [] });
      (o.hist || []).forEach(([tipo, ha, txt, canal, prot]) => {
        const dt = PRZ.somaDias(c.hoje, -ha);
        d.historico.push({ id: uid(), tipo, texto: txt, em: dt + 'T14:00:00.000Z', userId: (o.resp || o.de).id, anexos: [], ...(tipo === 'OBSERVACAO' ? {} : { canal, contato: 'Atendimento corporativo', protocolo: prot || '', data: dt, proximaCobranca: '' }) });
      });
      db.demandas.push(d); return d;
    };
    nova({ tipo: 'Alteração de demanda contratada', ha: 48, desc: 'Solicitar à concessionária o aumento de 150 kW para 220 kW, por causa da climatização do bloco B.', de: adm, para: 'DIP', resp: paula, prot: 'EX-100233', ucs: [u1], st: 'AGUARDANDO', prox: 0, hist: [['COBRANCA', 20, 'Pedido de posição sobre o orçamento de conexão.', 'EMAIL', 'EX-100871'], ['RESPOSTA', 17, 'Concessionária informou que o estudo está em análise.', 'EMAIL'], ['COBRANCA', 6, 'Segunda cobrança: prazo vencido.', 'TELEFONE', 'EX-101420']] });
    nova({ tipo: 'Contestação de fatura', ha: 30, desc: 'Fatura com duas leituras no mesmo período.', de: paula, para: 'DIP', resp: paula, prot: 'EX-100540', ucs: [u2], st: 'AGUARDANDO', prox: 3, hist: [['COBRANCA', 9, 'Reenvio da memória de cálculo e pedido de retificação.', 'PORTAL', 'EX-101200']] });
    nova({ tipo: 'Falta ou oscilação de energia', ha: 16, desc: 'Quedas de tensão que desligam as bombas no fim da tarde.', de: marina, para: 'ENG', resp: tiago, ucs: [u3], hist: [['OBSERVACAO', 8, 'Medição de tensão feita no local e anexada ao processo.']] });
    nova({ tipo: 'Ligação nova', ha: 6, desc: 'Pedido de ligação com carga de 45 kW.', de: adm, para: 'DIP', resp: paula, ucs: [u4, proc] });
    nova({ tipo: 'Aumento de carga', ha: 12, desc: 'Entrada de nova bomba: de 75 kW para 110 kW.', de: marina, para: 'ENG', resp: marina, ucs: [u3], semPrazo: true, prot: 'EX-101002', st: 'AGUARDANDO', prox: 8 });
    nova({ tipo: 'Aferição ou troca de medidor', ha: 60, desc: 'Consumo acima da média histórica.', de: paula, para: 'DIP', resp: paula, ucs: [u2], prot: 'EX-099870', st: 'CONCLUIDA', mot: 'Atendido', fim: 21, res: 'Medidor substituído pela concessionária.', hist: [['COBRANCA', 28, 'Cobrança do agendamento da aferição.', 'TELEFONE', 'EX-100600']] });
    nova({ tipo: 'Ligação nova', ha: 14, desc: 'Ligação provisória para obra na praça.', de: paula, para: 'DIP', resp: paula, ucs: [u2], st: 'CONCLUIDA', mot: 'Negado (Débito)', fim: 9, res: 'A concessionária apontou débito em aberto na unidade.' });
  }

  return { Erro, PERFIS, PERMISSOES, STATUS, CANAIS, VINCULOS, REINICIOS, MARCADORES, validarModelo, montarCodigo, chaveMunicipio, formatarCnpj, migrar, ENCERRADA, TIPOS_ARQ, TETO_ANEXO_MB, limiteAnexo, baseInicial, desempenho, donoDe, realizada, noPeriodo, exec, retrato, publico, pode, podeVer, podeAtuar, rotinaDiaria, registrarArquivo, acharArquivo, idsArquivos, limparPendentes, validarBase, semAcento };
});
