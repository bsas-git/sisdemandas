'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('../js/core/prazos.js'), S = require('../js/core/service.js');
const cal = P.calendario(S.baseInicial().feriados);

test('Páscoa em anos conhecidos', () => {
  assert.equal(P.pascoa(2024), '2024-03-31'); assert.equal(P.pascoa(2025), '2025-04-20'); assert.equal(P.pascoa(2026), '2026-04-05'); assert.equal(P.pascoa(2027), '2027-03-28');
});
test('feriados nacionais e estaduais de Alagoas não são dias úteis', () => {
  ['2026-04-03', '2026-04-21', '2026-06-24', '2026-06-29', '2026-09-16', '2026-11-20', '2026-11-30', '2026-12-25'].forEach(d => assert.equal(cal.util(d), false, d));
  assert.equal(cal.util('2026-02-17'), true, 'Carnaval é facultativo e vem desligado');
});
test('dias úteis pulam fim de semana e feriado; o dia do início não conta', () => {
  assert.equal(P.vencimento('2026-12-23', 1, 'UTEIS', cal), '2026-12-24');
  assert.equal(P.vencimento('2026-12-23', 2, 'UTEIS', cal), '2026-12-28');
  assert.equal(P.vencimento('2026-12-23', 6, 'UTEIS', cal), '2027-01-04'); // 24, 28, 29, 30, 31, 04 (01/01 é feriado)
  assert.equal(P.vencimento('2026-12-26', 1, 'UTEIS', cal), '2026-12-28'); // início no sábado
});
test('dias corridos, com e sem prorrogação para dia útil', () => {
  assert.equal(P.vencimento('2026-12-23', 2, 'CORRIDOS', cal), '2026-12-25');
  assert.equal(P.vencimento('2026-12-23', 2, 'CORRIDOS', cal, { prorrogar: true }), '2026-12-28');
  assert.equal(P.vencimento('2028-02-28', 2, 'CORRIDOS', cal), '2028-03-01');
});
test('situação: atraso até hoje ou até a realização; sem prazo não atrasa', () => {
  const d = { status: 'ANDAMENTO', vencimento: '2026-12-18', realizadaEm: '' }, sit = (o, h) => P.situacao({ ...d, ...o }, h || '2026-12-23', cal);
  assert.deepEqual(sit({}), { cod: 'ATRASADA', atraso: 5, atrasoUteis: 3, restam: 0 });
  assert.equal(sit({}, '2026-12-18').cod, 'VENCE_HOJE'); assert.equal(sit({}, '2026-12-16').restam, 2);
  assert.deepEqual([sit({ realizadaEm: '2026-12-21' }).cod, sit({ realizadaEm: '2026-12-21' }, '2027-02-01').atraso], ['REALIZADA_ATRASO', 3]);
  assert.equal(sit({ realizadaEm: '2026-12-17' }).cod, 'REALIZADA');
  assert.equal(sit({ vencimento: '' }).cod, 'SEM_PRAZO'); assert.equal(sit({ vencimento: '', realizadaEm: '2026-12-17' }).cod, 'REALIZADA');
});
test('"hoje" segue o fuso de Maceió', () => { assert.equal(P.hojeISO(Date.parse('2026-12-24T01:30:00Z')), '2026-12-23'); });
test('datas inválidas são recusadas', () => { ['2026-02-30', '2026-13-01', '', null, '23/12/2026', '1999-01-01'].forEach(d => assert.equal(P.dataValida(d), false)); });
